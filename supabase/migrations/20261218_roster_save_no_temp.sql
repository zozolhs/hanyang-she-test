-- Roster saves without temp-file spills, and less work while the roster row is locked.
--
-- Why: every roster save locks the single roster row. At 10,000 workers (about 8 MB of items)
-- jsonb_array_elements() over the items builds a set larger than work_mem (3.5 MB on Micro), so a
-- save wrote temp files while holding that lock: about 16 MB for a plain save and about 96 MB for a
-- merged save (measured locally at work_mem=3.5MB). Waiting saves then hit the 8 s statement/lock
-- timeout of the API role and fail. Same approach as 20261217_delta_no_temp.sql: address items by
-- position in an in-memory copy.
--
-- 1. she_v24_roster_apply_delta_v2: the base array is read by position instead of being expanded.
--    Same checks, same null fallbacks, same output (verified by qa/roster-save-no-temp-test.sql
--    against the previous definition on fixed and random inputs).
-- 2. she_v24_roster_commit_v2(...,p_merge boolean): when the request is already stale before the
--    row lock is taken (the merge case), the checks that only involve the base snapshot and the
--    incoming change (base lookup, document/user equality with the base, delta validity against the
--    base) run before the row lock. The checks against the current row (uid validity, reorder,
--    overlap with the incoming uids) stay under the lock and use uid arrays instead of joining two
--    full item sets. Accept/reject rules, the write itself (the original 9-argument function), the
--    response and the lock order (actor advisory lock, then row lock) are unchanged.
--
-- The 9-argument function, cas_update_store, staging, read_delta and every grant are unchanged.
-- Rollback: perf-lab/rollback/20261218_roster_save_no_temp_rollback.sql (previous definitions).
begin;

create or replace function public.she_v24_roster_apply_delta_v2(p_base jsonb, p_ops jsonb, p_order jsonb, p_count integer)
 returns jsonb language plpgsql immutable set search_path to ''
as $function$
declare n integer; result jsonb; replacements jsonb; matched integer; unique_base integer; base_valid boolean; replacement_index integer; replacement_uid text;
 b jsonb; len integer; opmap jsonb; positions jsonb; k text; dels integer[]; d integer;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return null;end if;
 if jsonb_array_length(p_base)>20000 or jsonb_array_length(p_ops)>40000 then return null;end if;
 -- The base is read by position from an in-memory copy, and the checks aggregate only a narrow
 -- (index, uid, valid) projection. Expanding the base with jsonb_array_elements(), or sorting whole
 -- items for count(distinct ...), holds the multi-MB array in a set that spills to temp files.
 b:=p_base||'[]'::jsonb; len:=jsonb_array_length(b);
 -- For same-size replacements, index operations once, then traverse the base
 -- in order once. Mixed changes and explicit ordering retain the original path.
 if (p_order is null or p_order='null'::jsonb) and len=p_count and jsonb_array_length(p_ops) between 1 and p_count then
  select jsonb_object_agg(o->>'uid',o->'item') into replacements
  from jsonb_array_elements(p_ops) o
  where jsonb_typeof(o)='object' and o->>'kind'='replace'
    and jsonb_typeof(o->'uid')='string' and length(o->>'uid') between 1 and 100
    and jsonb_typeof(o->'item')='object' and o->'item'->'uid'=o->'uid'
  having count(*)=jsonb_array_length(p_ops) and count(distinct (o->>'uid'))=count(*);
 end if;
 -- A single replacement only needs the matching ordinal. Preserve the full
 -- roster validation before changing an element at its existing position.
 if replacements is not null and jsonb_array_length(p_ops)=1 then
  replacement_uid:=p_ops->0->>'uid';
  select min(i) filter(where u=replacement_uid),count(distinct u),bool_and(v)
    into replacement_index,unique_base,base_valid
    from (select i,e->>'uid' u,jsonb_typeof(e)='object' and jsonb_typeof(e->'uid') is not distinct from 'string'
            and length(e->>'uid') between 1 and 100 v
          from (select i,b->i e from generate_series(0,len-1) i offset 0) s0 offset 0) s;
  if replacement_index is null or base_valid is distinct from true or unique_base<>p_count then return null;end if;
  return jsonb_set(p_base,array[replacement_index::text],p_ops->0->'item',false);
 end if;
 if replacements is not null then
  select count(*) filter (where replacements ? u),count(distinct u),bool_and(v),
         jsonb_object_agg(u,i) filter (where replacements ? u)
    into matched,unique_base,base_valid,positions
    from (select i,e->>'uid' u,jsonb_typeof(e)='object' and jsonb_typeof(e->'uid') is not distinct from 'string'
            and length(e->>'uid') between 1 and 100 v
          from (select i,b->i e from generate_series(0,len-1) i offset 0) s0 offset 0) s;
  if base_valid is distinct from true or unique_base<>p_count or matched<>jsonb_array_length(p_ops)
  then return null;end if;
  if matched<=32 then
   -- Few replacements: set them in place (same array as rebuilding it in order).
   result:=p_base;
   for k in select jsonb_object_keys(replacements) loop
    result:=jsonb_set(result,array[positions->>k],replacements->k,false);
   end loop;
   return result;
  end if;
  select jsonb_agg(coalesce(replacements->(e->>'uid'),e) order by i) into result
    from (select i,b->i e from generate_series(0,len-1) i offset 0) s;
  return result;
 end if;
 select coalesce(bool_or(not v),false) or count(distinct u)<>len into base_valid
   from (select e->>'uid' u,jsonb_typeof(e)='object' and jsonb_typeof(e->'uid') is not distinct from 'string'
           and length(e->>'uid') between 1 and 100 v
         from (select b->i e from generate_series(0,len-1) i offset 0) s0 offset 0) s;
 if base_valid then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
    or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
    or coalesce(o->>'kind','') not in ('add','replace','delete')
    or (o->>'kind'='delete' and o ? 'item')
    or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
      or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
 or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops)o)<>jsonb_array_length(p_ops) then return null;end if;
 if exists(with bu as (select b->i->>'uid' uid from generate_series(0,len-1) i offset 0)
   select 1 from jsonb_array_elements(p_ops)o left join bu on bu.uid=o->>'uid'
   where (o->>'kind'='add' and bu.uid is not null) or (o->>'kind' in ('replace','delete') and bu.uid is null))
 then return null;end if;
 -- Rebuild in original relative order; additions append in operation order.
 -- Ops are unique by uid (checked above), so a uid map replaces the join with the base.
 select jsonb_object_agg(o->>'uid',o) into opmap from jsonb_array_elements(p_ops) o;
 if jsonb_array_length(p_ops)<=32 then
  -- Few ops: replace in place, delete from the highest position down, then append additions.
  select coalesce(jsonb_object_agg(u,i),'{}'::jsonb) into positions
    from (select i,b->i->>'uid' u from generate_series(0,len-1) i offset 0) s where opmap ? u;
  result:=p_base;
  for k in select o->>'uid' from jsonb_array_elements(p_ops) o where o->>'kind'='replace' loop
   result:=jsonb_set(result,array[positions->>k],opmap->k->'item',false);
  end loop;
  select coalesce(array_agg((positions->>(o->>'uid'))::int order by (positions->>(o->>'uid'))::int desc),'{}')
    into dels from jsonb_array_elements(p_ops) o where o->>'kind'='delete';
  foreach d in array dels loop result:=result-d; end loop;
  result:=result||coalesce((select jsonb_agg(o.value->'item' order by o.ord) from jsonb_array_elements(p_ops) with ordinality o(value,ord)
    where o.value->>'kind'='add'),'[]'::jsonb);
  n:=jsonb_array_length(result);
 else
  with merged as (
    select case when op->>'kind'='replace' then op->'item' else e end item,i+1 ord
    from (select i,e,opmap->(e->>'uid') op from (select i,b->i e from generate_series(0,len-1) i offset 0) s) x
    where op->>'kind' is distinct from 'delete'
    union all select o.value->'item',len+o.ord from jsonb_array_elements(p_ops) with ordinality o(value,ord) where o.value->>'kind'='add'
  )
  select count(*),coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into n,result from merged;
 end if;
 if n<>p_count then return null;end if;
 if p_order is not null and p_order<>'null'::jsonb then
  if jsonb_typeof(p_order) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_order)<>n or exists(select 1 from jsonb_array_elements(p_order)x where jsonb_typeof(x)<>'string')
  or (select count(distinct x) from jsonb_array_elements(p_order)x)<>n then return null;end if;
  with ru as (select i,result->i->>'uid' uid from generate_series(0,n-1) i offset 0),
   o as (select value#>>'{}' uid,ord from jsonb_array_elements(p_order) with ordinality e(value,ord))
  select count(*),coalesce(jsonb_agg(result->ru.i order by o.ord),'[]'::jsonb) into n,result from o join ru using(uid);
  if n<>p_count then return null;end if;
 end if;
 return result;
end $function$;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 returns jsonb language plpgsql set search_path to ''
as $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; v_ops jsonb; n integer; total integer; peek timestamptz;
 adds integer; dels integer; merged_count integer; docs jsonb; head jsonb; result jsonb; changed boolean;
 ci jsonb; pi jsonb; pu jsonb[]; cu jsonb[]; bad boolean; locked boolean:=false; base_ok boolean:=false;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 -- Same lock order as the original function: actor advisory lock, then row lock.
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 -- Unlocked peek. A committed revision newer than p_expected never goes back, so the request is
 -- already known to be stale and the base-only checks can run before the row lock. Otherwise the
 -- row is locked first and decided exactly as before (an in-flight save may commit meanwhile).
 select updated_at into peek from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or peek is not distinct from p_expected then
  select * into cur from public.hanyang_safety_store where id='main_v1_roster_master' for update;
  if not found or cur.updated_at is not distinct from p_expected then
   return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
  end if;
  locked:=true;
 end if;
 -- Checks that involve only the base snapshot and the incoming change.
 begin
  if p_batch is not null then
   with parts as materialized (
     select part_index,part_count,ops from public.she_v24_roster_delta_parts
     where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
     order by part_index for update
   )
   select (select count(*) from parts),(select max(part_count) from parts),
    (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
     from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
   into n,total,v_ops;
   if n=0 or n<>total then raise exception using errcode='P0001',message='merge_reject';end if;
  else
   v_ops:=p_ops;
  end if;
  if jsonb_typeof(v_ops) is distinct from 'array' or jsonb_array_length(v_ops)=0 then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Base document: identical lookup to she_v24_roster_read_delta_v2.
  prev:=public.she_v24_history_base('main_v1_roster_master',p_expected);
  if prev is null or jsonb_typeof(prev->'items') is distinct from 'array'
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(prev->'documents')
  or p_users is distinct from prev->'users'
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming ops must be a valid delta of the base, with the client's count.
  if public.she_v24_roster_apply_delta_v2(prev->'items',v_ops,null,p_count) is null then raise exception using errcode='P0001',message='merge_reject';end if;
  pi:=prev->'items';
  pu:=array(select pi->i->'uid' from generate_series(0,jsonb_array_length(pi)-1) i order by i);
  base_ok:=true;
 exception when others then
  -- Savepoint rolled back (staged parts unchanged).
  null;
 end;
 if base_ok then
  if not locked then
   -- Taken outside the exception blocks, as before, so the lock is kept for the final answer.
   select * into cur from public.hanyang_safety_store where id='main_v1_roster_master' for update;
   if not found or cur.updated_at is not distinct from p_expected then base_ok:=false; end if;
  end if;
 end if;
 if base_ok then
  begin
   if jsonb_typeof(cur.items) is distinct from 'array'
   or (prev->'users') is distinct from cur.users or p_users is distinct from cur.users
   or public.she_v24_roster_doc_meta_v2(prev->'documents') is distinct from public.she_v24_roster_doc_meta_v2(cur.documents)
   then raise exception using errcode='P0001',message='merge_reject';end if;
   -- Concurrent delta base -> current (same rules as before): reject invalid current uids, a reorder
   -- or any overlap with the incoming uids. Uid arrays instead of joining two full item sets.
   ci:=cur.items||'[]'::jsonb;
   cu:=array(select ci->i->'uid' from generate_series(0,jsonb_array_length(ci)-1) i order by i);
   select coalesce(bool_or(jsonb_typeof(u) is distinct from 'string'),false) or count(distinct u#>>'{}')<>cardinality(cu)
    into bad from unnest(cu) u;
   if bad then raise exception using errcode='P0001',message='merge_reject';end if;
   with b as (select u#>>'{}' uid,ord from unnest(pu) with ordinality e(u,ord)),
   a as (select u#>>'{}' uid,ord from unnest(cu) with ordinality e(u,ord)),
   diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid)),
   incoming as (select o->>'uid' uid from jsonb_array_elements(v_ops)o)
   select
    coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
     is distinct from coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ao is not null),'[]'::jsonb)
    or exists(select 1 from diff d join incoming i using(uid)
      where (case when d.ao is not null then ci->(d.ao::int-1) end) is distinct from (case when d.bo is not null then pi->(d.bo::int-1) end))
   into changed from diff;
   if changed is not false then raise exception using errcode='P0001',message='merge_reject';end if;
   select count(*) filter(where o->>'kind'='add'),count(*) filter(where o->>'kind'='delete') into adds,dels from jsonb_array_elements(v_ops)o;
   merged_count:=jsonb_array_length(cur.items)+adds-dels;
   -- Current metadata wins; only this commit's audit stamp and the merged count change.
   docs:=cur.documents;
   if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_roster_v1' then
    head:=docs->0;
    if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
    if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
    if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
    docs:=jsonb_set(docs,'{0}',head,false);
   end if;
   if p_batch is not null then
    update public.she_v24_roster_delta_parts set expected_at=cur.updated_at
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected;
   end if;
   result:=public.she_v24_roster_commit_v2(p_actor,p_session,cur.updated_at,docs,cur.users,
    case when p_batch is null then v_ops end,null,merged_count,p_batch);
   if result->>'status' is distinct from 'ok' then raise exception using errcode='P0001',message='merge_reject';end if;
   return result||jsonb_build_object('merged',true,'base_updated_at',p_expected);
  exception when others then
   -- Savepoint rolled back (staged parts unchanged). Same answer as without merge.
   null;
  end;
 end if;
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$;

commit;

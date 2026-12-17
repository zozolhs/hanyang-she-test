-- Rollback for 20261218_roster_save_no_temp.sql: the production definitions before it
-- (md5 of pg_get_functiondef: apply_delta 9be020649500554f8b256b6e902a2154, merge overload d4cf73c0fe08a1dbe8f08df6f295d171).
-- CREATE OR REPLACE keeps the existing grants.
begin;
CREATE OR REPLACE FUNCTION public.she_v24_roster_apply_delta_v2(p_base jsonb, p_ops jsonb, p_order jsonb, p_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare n integer; result jsonb; replacements jsonb; matched integer; unique_base integer; base_valid boolean; replacement_index integer; replacement_uid text;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return null;end if;
 if jsonb_array_length(p_base)>20000 or jsonb_array_length(p_ops)>40000 then return null;end if;
 -- For same-size replacements, index operations once, then traverse the base
 -- in order once. Mixed changes and explicit ordering retain the original path.
 if (p_order is null or p_order='null'::jsonb) and jsonb_array_length(p_base)=p_count and jsonb_array_length(p_ops) between 1 and p_count then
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
  select (min(ord) filter(where b->>'uid'=replacement_uid))::integer-1,
         count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into replacement_index,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if replacement_index is null or base_valid is distinct from true or unique_base<>p_count then return null;end if;
  return jsonb_set(p_base,array[replacement_index::text],p_ops->0->'item',false);
 end if;
 if replacements is not null then
  select jsonb_agg(coalesce(replacements->(b->>'uid'),b) order by ord),
         count(*) filter (where replacements ? (b->>'uid')), count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into result,matched,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if base_valid is distinct from true or unique_base<>p_count or matched<>jsonb_array_length(p_ops)
  then return null;end if;
  return result;
 end if;
 if exists(select 1 from jsonb_array_elements(p_base) b where jsonb_typeof(b) is distinct from 'object' or
    jsonb_typeof(b->'uid') is distinct from 'string' or length(b->>'uid') not between 1 and 100)
 or (select count(distinct b->>'uid') from jsonb_array_elements(p_base)b)<>jsonb_array_length(p_base) then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
    or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
    or coalesce(o->>'kind','') not in ('add','replace','delete')
    or (o->>'kind'='delete' and o ? 'item')
    or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
      or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
 or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops)o)<>jsonb_array_length(p_ops) then return null;end if;
 if exists(with b as (select x->>'uid' uid from jsonb_array_elements(p_base)x)
   select 1 from jsonb_array_elements(p_ops)o left join b on b.uid=o->>'uid'
   where (o->>'kind'='add' and b.uid is not null) or (o->>'kind' in ('replace','delete') and b.uid is null))
 then return null;end if;
 -- Rebuild once in original relative order; additions append in operation order.
 with b as (select value item,ord,value->>'uid' uid from jsonb_array_elements(p_base) with ordinality as e(value,ord)),
 o as (select value op,ord,value->>'uid' uid from jsonb_array_elements(p_ops) with ordinality as e(value,ord)),
 merged as (
   select case when o.op->>'kind'='replace' then o.op->'item' else b.item end item,b.ord
   from b left join o using(uid) where o.op->>'kind' is distinct from 'delete'
   union all select o.op->'item',jsonb_array_length(p_base)+o.ord from o where o.op->>'kind'='add'
 )
 select count(*),coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into n,result from merged;
 if n<>p_count then return null;end if;
 if p_order is not null and p_order<>'null'::jsonb then
  if jsonb_typeof(p_order) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_order)<>n or exists(select 1 from jsonb_array_elements(p_order)x where jsonb_typeof(x)<>'string')
  or (select count(distinct x) from jsonb_array_elements(p_order)x)<>n then return null;end if;
  with b as (select x item,x->>'uid' uid from jsonb_array_elements(result)x),
   o as (select value#>>'{}' uid,ord from jsonb_array_elements(p_order) with ordinality e(value,ord))
  select count(*),coalesce(jsonb_agg(b.item order by o.ord),'[]'::jsonb) into n,result from o join b using(uid);
  if n<>p_count then return null;end if;
 end if;
 return result;
end $function$
;

CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; v_ops jsonb; n integer; total integer;
 adds integer; dels integer; merged_count integer; docs jsonb; head jsonb; result jsonb; changed boolean;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 -- Same lock order as the original function: actor advisory lock, then row lock.
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found or cur.updated_at is not distinct from p_expected then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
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
  if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
  or (prev->'users') is distinct from cur.users or p_users is distinct from cur.users
  or public.she_v24_roster_doc_meta_v2(prev->'documents') is distinct from public.she_v24_roster_doc_meta_v2(cur.documents)
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(prev->'documents')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming ops must be a valid delta of the base, with the client's count.
  if public.she_v24_roster_apply_delta_v2(prev->'items',v_ops,null,p_count) is null then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Concurrent delta base -> current (same diff as read_delta): reject a reorder
  -- or any overlap with the incoming uids.
  if exists(select 1 from jsonb_array_elements(cur.items)x where jsonb_typeof(x->'uid') is distinct from 'string')
  or (select count(distinct x->>'uid') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  with b as (select value item,value->>'uid' uid,ord from jsonb_array_elements(prev->'items') with ordinality e(value,ord)),
  a as (select value item,value->>'uid' uid,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
  diff as (select coalesce(a.uid,b.uid) uid,a.item ai,b.item bi,a.ord ao,b.ord bo from a full join b using(uid)),
  incoming as (select o->>'uid' uid from jsonb_array_elements(v_ops)o)
  select
   coalesce(jsonb_agg(to_jsonb(uid) order by case when bi is null then 1 else 0 end,coalesce(bo,ao)) filter(where ai is not null),'[]'::jsonb)
    is distinct from coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ai is not null),'[]'::jsonb)
   or exists(select 1 from diff d join incoming i using(uid) where d.ai is distinct from d.bi)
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
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$
;
commit;

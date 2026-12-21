-- Rollback for 20261221_roster_rows.sql: back to the single JSON document.
-- Rebuilds the roster array from the rows (current revision), drops the view, renames the base
-- table back to hanyang_safety_store and restores the previous definitions of the five functions
-- the migration replaced (exact production text of 2026-12-21, md5 listed below).
--   she_v24_history_base                     e498bbaa6239afc9723d88e4b5ca4cd0
--   she_v24_prune_store_history              adf366ce7a7585ee0d74094338a98a4c
--   she_v24_roster_commit_v2 (9 arguments)   e7b137e9c5477e896554c58b06e004af
--   she_v24_roster_commit_v2 (p_merge)       3a8c00997d272932709e8e1d49fe01e2
--   she_v24_roster_read_delta_v2             02865db7a423750aaf11f1e7785a9420
-- The row tables are kept (renamed with a _rolled_back suffix) for inspection; drop them later.
-- After a rollback, deltas from revisions made under the row storage are not available, so each
-- browser reads the whole roster once (the normal fallback).
begin;
lock table public.hanyang_safety_store_base in exclusive mode;
create temp table she_v24_roster_rollback on commit drop as
  select she_v24_internal.roster_items_at(null) items;
do $chk$ begin
  if (select items from she_v24_roster_rollback) is null then raise exception 'roster rows could not be rebuilt'; end if;
end $chk$;
drop trigger she_v24_store_history_roster_skip on public.she_v24_store_history;
drop view public.hanyang_safety_store;
alter table public.hanyang_safety_store_base rename to hanyang_safety_store;
update public.hanyang_safety_store set items = (select items from she_v24_roster_rollback) where id = 'main_v1_roster_master';
CREATE OR REPLACE FUNCTION public.she_v24_history_base(p_store text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select h.previous_row from public.she_v24_store_history h
 where h.store_id=p_store and public.she_v24_history_ts(h.previous_row->>'updated_at')=p_base
   and h.history_id>=coalesce((select min(w.history_id) from (select history_id from public.she_v24_store_history
        where store_id=p_store order by history_id desc limit 30) w),0)
 order by h.history_id desc limit 1 $function$

;
CREATE OR REPLACE FUNCTION public.she_v24_prune_store_history(p_keep_days integer DEFAULT 30, p_keep_per_store integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
  if p_keep_days is null or p_keep_per_store is null or p_keep_days < 14 or p_keep_per_store < 30 then
    return jsonb_build_object('status','invalid');
  end if;
  with ranked as (
    select history_id, created_at,
           row_number() over (partition by store_id order by history_id desc) rn
    from public.she_v24_store_history
  )
  delete from public.she_v24_store_history h
  using ranked r
  where h.history_id = r.history_id
    and r.rn > p_keep_per_store
    and r.created_at < clock_timestamp() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  return jsonb_build_object('status','ok','deleted',n,'keep_days',p_keep_days,'keep_per_store',p_keep_per_store);
end $function$

;
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return jsonb_build_object('status','invalid');end if;
 if jsonb_array_length(p_documents)>2000 or jsonb_array_length(p_users)>2000 then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  if p_ops is not null then return jsonb_build_object('status','invalid');end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  -- Single locked snapshot: expiry cleanup cannot remove a checked chunk
  -- between completeness verification and aggregation.
  with parts as materialized (
    select part_index,part_count,ops from public.she_v24_roster_delta_parts
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
    order by part_index for update
  )
  select (select count(*) from parts),(select max(part_count) from parts),
   (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
    from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
  into n,total,p_ops;
  if n=0 or n<>total then return jsonb_build_object('status','incomplete');end if;
 else
  if jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
  if octet_length(p_ops::text)>1400000 then return jsonb_build_object('status','invalid');end if;
 end if;
 select items,updated_at into base_items,base_time from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
 if next_items is null then return jsonb_build_object('status','invalid');end if;
 result:=she_v24_internal.cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $function$

;
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$

;
CREATE OR REPLACE FUNCTION public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
 pi jsonb; ci jsonb; pu jsonb[]; cu jsonb[]; bad boolean;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 prev:=public.she_v24_history_base('main_v1_roster_master',p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>20000 or jsonb_array_length(cur.items)>20000 then return null;end if;
 -- Address items by position in in-memory copies instead of expanding them with jsonb_array_elements():
 -- that set holds the whole multi-MB array and spills to temp files above work_mem. Same checks and output.
 pi:=prev->'items'; ci:=cur.items||'[]'::jsonb;
 pu:=array(select pi->i->'uid' from generate_series(0,jsonb_array_length(pi)-1) i order by i);
 cu:=array(select ci->i->'uid' from generate_series(0,jsonb_array_length(ci)-1) i order by i);
 select coalesce(bool_or(jsonb_typeof(u) is distinct from 'string' or length(u#>>'{}') not between 1 and 100) or count(distinct u#>>'{}')<>cardinality(pu),false) into bad from unnest(pu) u;
 if bad then return null;end if;
 select coalesce(bool_or(jsonb_typeof(u) is distinct from 'string' or length(u#>>'{}') not between 1 and 100) or count(distinct u#>>'{}')<>cardinality(cu),false) into bad from unnest(cu) u;
 if bad then return null;end if;
 with b as (select u#>>'{}' uid,ord from unnest(pu) with ordinality e(u,ord)),
 a as (select u#>>'{}' uid,ord from unnest(cu) with ordinality e(u,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid)),
 d as (select uid,ao,bo,case when ao is not null then ci->(ao::int-1) end ai,case when bo is not null then pi->(bo::int-1) end bi from diff offset 0)
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo))
  filter(where ai is distinct from bi),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ao is not null),'[]'::jsonb)
 into ops,natural_order,target_order from d;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur.updated_at,
 'base_count',jsonb_array_length(pi),'item_count',jsonb_array_length(ci),'ops',ops);
 if natural_order<>target_order then result:=result||jsonb_build_object('order',target_order);end if;
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 return result;
end $function$

;
drop function public.she_v24_roster_snapshot(timestamptz);
drop function public.she_v24_roster_items();
drop function she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamptz);
drop function she_v24_internal.roster_write(jsonb,timestamptz,jsonb,jsonb,uuid);
drop function she_v24_internal.roster_items_at(timestamptz);
drop function she_v24_internal.store_view_write();
drop function she_v24_internal.store_history_roster_skip();
alter table public.she_v24_roster_workers rename to she_v24_roster_workers_rolled_back;
alter table public.she_v24_roster_worker_versions rename to she_v24_roster_worker_versions_rolled_back;
alter table public.she_v24_roster_revisions rename to she_v24_roster_revisions_rolled_back;
notify pgrst, 'reload schema';
commit;

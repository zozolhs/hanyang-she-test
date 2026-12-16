-- Opt-in item-level merge for roster delta v2 commits.
--
-- Adds a 10-argument overload of she_v24_roster_commit_v2 with p_merge boolean.
-- The existing 9-argument function is NOT modified, so callers that do not send
-- p_merge (every current client and edge version) keep byte-identical behaviour.
-- The overload has no default on purpose: a defaulted 10th parameter would make
-- 9-argument calls ambiguous between the two overloads.
--
-- Behaviour of the overload:
--  * p_merge is not true, malformed input, or the row is unchanged since
--    p_expected: delegate to the original 9-argument function with the original
--    arguments (identical result).
--  * otherwise (someone saved since p_expected) the commit is applied on top of
--    the current row only if ALL of these hold; anything else returns exactly
--    what the original function returns for the stale request (status conflict):
--     - the base document at p_expected is available from the same recovery
--       history window that she_v24_roster_read_delta_v2 uses (last 30 rows);
--     - the incoming commit has at least one op and no reorder (p_order null);
--     - the incoming ops are valid against the base and p_count equals the
--       base count + adds - deletes;
--     - the concurrent change (base -> current) did not reorder workers, did
--       not change users, and changed documents only in the volatile audit
--       fields of documents[0] (updatedAt, updatedBy, itemCount) of the roster
--       schema; the incoming documents/users equal the base under the same rule;
--     - no uid of the incoming ops was added, changed or deleted concurrently.
--    The write itself is performed by the original 9-argument function (same
--    CAS, same validation, same recovery history insert, same staging cleanup)
--    with p_expected set to the current revision and p_count recomputed as
--    current count + adds - deletes. documents[0] keeps the current row's
--    metadata with the incoming updatedAt/updatedBy and the merged itemCount.
--    Response: the original result plus merged:true and base_updated_at.
--  * staged (p_batch) commits: the staged parts are re-pointed to the current
--    revision inside a savepoint, so a failed merge rolls them back unchanged.
--
-- Known limit: staging (she_v24_roster_stage_v2) is unchanged and still needs an
-- unchanged row, so a large staged save merges only when the other save lands
-- between the last part and the final commit. Inline saves (< ~900 KB) always qualify.
--
-- Education schedule (store_patch -> she_v24_cas_patch_store) is intentionally not
-- given a merge mode: its changes are addressed by array index (+ key check) with a
-- whole-array item_count guard, the same row is also written by the attendance /
-- confirmation RPCs, completed events carry immutability rules, and several pages
-- write it without a screen-resync handshake. A merge there needs a key-addressed
-- protocol and per-page resync first; until then conflict remains the safe answer.
--
-- Grants: service_role only, same as the existing roster v2 functions.
-- Rollback: drop function public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean);
begin;

create or replace function public.she_v24_roster_doc_meta_v2(p_docs jsonb)
returns jsonb language sql immutable set search_path='' as $fn$
 -- Documents with the volatile audit fields of the roster header removed.
 select case when jsonb_typeof(p_docs)='array' and jsonb_typeof(p_docs->0)='object'
   and p_docs->0->>'__schema'='hanyang_roster_v1'
  then jsonb_set(p_docs,'{0}',(p_docs->0)-'updatedAt'-'updatedBy'-'itemCount',false)
  else p_docs end
$fn$;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid,p_session text,p_expected timestamptz,p_documents jsonb,p_users jsonb,p_ops jsonb,p_order jsonb,p_count integer,p_batch uuid,p_merge boolean)
returns jsonb language plpgsql set search_path='' as $fn$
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
  select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id='main_v1_roster_master' order by history_id desc limit 30)h
  where (h.previous_row->>'updated_at')::timestamptz=p_expected order by history_id desc limit 1;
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
end $fn$;

revoke all on function public.she_v24_roster_doc_meta_v2(jsonb),
 public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) from public,anon,authenticated;
grant execute on function public.she_v24_roster_doc_meta_v2(jsonb),
 public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) to service_role;
commit;

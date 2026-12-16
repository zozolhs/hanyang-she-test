-- Opt-in event-level merge for education schedule store_patch saves.
--
-- Adds an 8-argument overload of she_v24_cas_patch_store with p_merge boolean.
-- The existing 7-argument function is NOT modified, so callers that do not send
-- p_merge (every current client and edge version) keep byte-identical behaviour.
-- The overload has no default on purpose: a defaulted 8th parameter would make
-- 7-argument calls ambiguous between the two overloads.
--
-- Behaviour of the overload:
--  * p_merge is not true, p_id is not main_v1_edu_schedule, malformed input, or
--    the row is unchanged since p_expected_updated_at: delegate to the original
--    7-argument function with the original arguments (identical result).
--  * otherwise (someone saved since the client's revision) the changes are applied
--    on top of the current row only if ALL of these hold; anything else returns
--    exactly what the original function returns for the stale request (conflict):
--     - the base row at p_expected_updated_at is available from the same recovery
--       history window that she_v24_read_store_delta uses (last 30 rows). Every
--       writer of this row (store_put / store_patch / scoped save via
--       she_v24_cas_update_store, confirm education / details / iris, delete
--       completed education) records the replaced row there; a write that does not
--       leaves the base unavailable and the merge is refused;
--     - 1..100 changes, each valid against the base exactly as the original
--       function validates them (index, key, item key, no duplicate index), and
--       p_item_count equals the base item count;
--     - no incoming change touches a finished event: the base item, the current
--       item and the incoming item must all have status other than 'completed',
--       irisProgress other than 'completed', and an empty confirmedAt;
--     - every incoming event id exists exactly once in the current row with an
--       item identical to the base item (so any concurrent edit, attendance /
--       confirmation RPC write, deletion or re-add of that event refuses the merge);
--     - the current row has unique non-empty string ids and the concurrent change
--       did not reorder the events common to base and current (other events may
--       have been added or deleted);
--     - users are unchanged (base = current = incoming) and documents differ only
--       in the volatile audit fields of documents[0] (updatedAt, updatedBy,
--       itemCount) of the hanyang_edu_schedule_v2 header, both concurrently and in
--       the incoming request (so concurrent report edits refuse the merge).
--    The write itself is performed by the original 7-argument function (same CAS,
--    same validation, same history insert, same triggers) with the current
--    revision, each change re-addressed to the event's current index, and
--    p_item_count = current count. documents keep the current row with the
--    incoming updatedAt/updatedBy and itemCount = current count. After the write
--    every incoming event must be stored exactly as sent, otherwise the merge is
--    rolled back. Response: original result plus merged:true and base_updated_at.
--
-- Grants: service_role only, same as the existing function.
-- Rollback: drop function public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean);
--           drop function public.she_v24_edu_doc_meta(jsonb);
begin;

create or replace function public.she_v24_edu_doc_meta(p_docs jsonb)
returns jsonb language sql immutable set search_path='' as $fn$
 -- Documents with the volatile audit fields of the education schedule header removed.
 select case when jsonb_typeof(p_docs)='array' and jsonb_typeof(p_docs->0)='object'
   and p_docs->0->>'__schema'='hanyang_edu_schedule_v2'
  then jsonb_set(p_docs,'{0}',(p_docs->0)-'updatedAt'-'updatedBy'-'itemCount',false)
  else p_docs end
$fn$;

create or replace function public.she_v24_cas_patch_store(p_id text,p_expected_updated_at timestamptz,p_documents jsonb,p_users jsonb,p_changes jsonb,p_item_count integer,p_actor uuid,p_merge boolean)
returns jsonb language plpgsql set search_path='' as $fn$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; base_items jsonb; v_changes jsonb; result jsonb;
 merged_count integer; docs jsonb; head jsonb; refused boolean; stored jsonb;
begin
 if p_merge is not true or p_id is distinct from 'main_v1_edu_schedule' or p_expected_updated_at is null or p_actor is null
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 100
 or p_item_count is null or p_item_count not between 0 and 20000 then
  return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
 end if;
 -- Same row lock as the original function (taken first, so no new lock order).
 select * into cur from public.hanyang_safety_store where id=p_id for update;
 if not found or cur.updated_at is not distinct from p_expected_updated_at then
  return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
 end if;
 begin
  -- Base row: identical lookup to she_v24_read_store_delta.
  select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id=p_id order by history_id desc limit 30)h
  where (h.previous_row->>'updated_at')::timestamptz=p_expected_updated_at order by history_id desc limit 1;
  base_items:=prev->'items';
  if prev is null or jsonb_typeof(base_items) is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
  or jsonb_array_length(base_items)<>p_item_count
  or (prev->'users') is distinct from cur.users or p_users is distinct from cur.users
  or public.she_v24_edu_doc_meta(prev->'documents') is distinct from public.she_v24_edu_doc_meta(cur.documents)
  or public.she_v24_edu_doc_meta(p_documents) is distinct from public.she_v24_edu_doc_meta(prev->'documents')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Base and current ids: objects with unique non-empty string ids.
  if exists(select 1 from jsonb_array_elements(base_items||cur.items)x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'id') is distinct from 'string' or coalesce(x->>'id','')='')
  or (select count(distinct x->>'id') from jsonb_array_elements(base_items)x)<>jsonb_array_length(base_items)
  or (select count(distinct x->>'id') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming changes: valid against the base exactly like the original function.
  if exists(select 1 from jsonb_array_elements(p_changes)c where jsonb_typeof(c) is distinct from 'object'
    or jsonb_typeof(c->'index') is distinct from 'number' or (c->>'index') !~ '^[0-9]{1,5}$'
    or jsonb_typeof(c->'key') is distinct from 'string' or jsonb_typeof(c->'item') is distinct from 'object'
    or jsonb_typeof(c->'item'->'id') is distinct from 'string' or c->'item'->>'id' is distinct from c->>'key')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  if exists(select 1 from jsonb_array_elements(p_changes)c where (c->>'index')::integer>=p_item_count
    or base_items->((c->>'index')::integer)->>'id' is distinct from c->>'key')
  or (select count(distinct (c->>'index')::integer) from jsonb_array_elements(p_changes)c)<>jsonb_array_length(p_changes)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Concurrent change (base -> current): no incoming event changed, added, deleted
  -- or finished; no reorder of the common events.
  with b as (select value item,value->>'id' id,ord from jsonb_array_elements(base_items) with ordinality e(value,ord)),
  a as (select value item,value->>'id' id,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
  inc as (select c->>'key' id,c->'item' item from jsonb_array_elements(p_changes)c),
  common as (select b.id,b.ord bo,a.ord ao from b join a using(id))
  select exists(select 1 from inc left join b using(id) left join a using(id)
     where a.item is null or b.item is null or a.item is distinct from b.item or b.item=inc.item
     or exists(select 1 from (values(b.item),(a.item),(inc.item))v(x)
       where coalesce(v.x->>'status','')='completed' or coalesce(v.x->>'irisProgress','')='completed' or coalesce(v.x->>'confirmedAt','')<>''))
   or coalesce((select jsonb_agg(id order by bo) from common),'[]') is distinct from coalesce((select jsonb_agg(id order by ao) from common),'[]')
  into refused;
  if refused is not false then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Re-address every change to the event's current index.
  select jsonb_agg(jsonb_build_object('index',a.ord-1,'key',c->>'key','item',c->'item') order by a.ord)
  into v_changes from jsonb_array_elements(p_changes)c join jsonb_array_elements(cur.items) with ordinality a(value,ord) on a.value->>'id'=c->>'key';
  merged_count:=jsonb_array_length(cur.items);
  -- Current metadata wins; only this save's audit stamp and the merged count change.
  docs:=cur.documents;
  if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_edu_schedule_v2' then
   head:=docs->0;
   if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
   if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
   if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
   docs:=jsonb_set(docs,'{0}',head,false);
  end if;
  result:=public.she_v24_cas_patch_store(p_id,cur.updated_at,docs,cur.users,v_changes,merged_count,p_actor);
  if result->>'status' is distinct from 'ok' or result->'unchanged'='true'::jsonb then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Triggers must not have altered any merged event.
  select items into stored from public.hanyang_safety_store where id=p_id;
  if exists(select 1 from jsonb_array_elements(v_changes)c where stored->((c->>'index')::integer) is distinct from c->'item')
  or jsonb_array_length(stored)<>merged_count
  then raise exception using errcode='P0001',message='merge_reject';end if;
  return result||jsonb_build_object('merged',true,'base_updated_at',p_expected_updated_at);
 exception when others then
  -- Savepoint rolled back: nothing written. Same answer as without merge.
  null;
 end;
 return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
end $fn$;

revoke all on function public.she_v24_edu_doc_meta(jsonb),
 public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean) from public,anon,authenticated;
grant execute on function public.she_v24_edu_doc_meta(jsonb),
 public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean) to service_role;
commit;

-- 20261217 perf: history base lookup without detoasting every recent full-document snapshot.
-- Behaviour is identical: newest row among the last 30 history rows of the store whose
-- previous_row.updated_at equals the requested base. Only the access path changes.
create or replace function public.she_v24_history_ts(p text)
 returns timestamptz language sql immutable parallel safe set search_path to '' as $$ select p::timestamptz $$;
revoke all on function public.she_v24_history_ts(text) from public, anon, authenticated;
grant execute on function public.she_v24_history_ts(text) to service_role;
create index if not exists she_v24_store_history_base_idx
 on public.she_v24_store_history (store_id, public.she_v24_history_ts(previous_row->>'updated_at'), history_id desc);
create or replace function public.she_v24_history_base(p_store text, p_base timestamptz)
 returns jsonb language sql stable set search_path to '' as $$
 select h.previous_row from public.she_v24_store_history h
 where h.store_id=p_store and public.she_v24_history_ts(h.previous_row->>'updated_at')=p_base
   and h.history_id>=coalesce((select min(w.history_id) from (select history_id from public.she_v24_store_history
        where store_id=p_store order by history_id desc limit 30) w),0)
 order by h.history_id desc limit 1 $$;
revoke all on function public.she_v24_history_base(text,timestamptz) from public, anon, authenticated;
grant execute on function public.she_v24_history_base(text,timestamptz) to service_role;

CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 prev:=public.she_v24_history_base(p_id,p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 select count(*) filter(where b.value->>keyname is null or b.value->>keyname='' or b.value->>keyname is distinct from a.value->>keyname),
 count(*) filter(where a.value is distinct from b.value),
 coalesce(jsonb_agg(jsonb_build_object('index',a.ord-1,'key',a.value->>keyname,'item',a.value) order by a.ord) filter(where a.value is distinct from b.value),'[]'::jsonb)
 into invalid,n,changes
 from jsonb_array_elements(cur.items) with ordinality a(value,ord)
 join jsonb_array_elements(prev->'items') with ordinality b(value,ord) using(ord);
 if invalid>0 or n>100 or (select count(distinct x->>keyname) from jsonb_array_elements(cur.items) x)<>jsonb_array_length(cur.items) then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',jsonb_array_length(cur.items),'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 prev:=public.she_v24_history_base('main_v1_roster_master',p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>20000 or jsonb_array_length(cur.items)>20000 then return null;end if;
 if exists(select 1 from jsonb_array_elements(prev->'items')x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or exists(select 1 from jsonb_array_elements(cur.items)x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or (select count(distinct x->>'uid') from jsonb_array_elements(prev->'items')x)<>jsonb_array_length(prev->'items')
 or (select count(distinct x->>'uid') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items) then return null;end if;
 with b as (select value item,value->>'uid' uid,ord from jsonb_array_elements(prev->'items') with ordinality e(value,ord)),
 a as (select value item,value->>'uid' uid,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.item ai,b.item bi,a.ord ao,b.ord bo from a full join b using(uid))
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo))
  filter(where ai is distinct from bi),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by case when bi is null then 1 else 0 end,coalesce(bo,ao)) filter(where ai is not null),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ai is not null),'[]'::jsonb)
 into ops,natural_order,target_order from diff;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur.updated_at,
 'base_count',jsonb_array_length(prev->'items'),'item_count',jsonb_array_length(cur.items),'ops',ops);
 if natural_order<>target_order then result:=result||jsonb_build_object('order',target_order);end if;
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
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
CREATE OR REPLACE FUNCTION public.she_v24_cas_patch_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_users jsonb, p_changes jsonb, p_item_count integer, p_actor uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  prev:=public.she_v24_history_base(p_id,p_expected_updated_at);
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
end $function$
;

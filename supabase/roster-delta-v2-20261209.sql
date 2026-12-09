-- Additive roster protocol v2. Existing rows and old API functions are untouched.
-- All mutation paths still call the existing CAS + recovery-history transaction.
begin;
create table if not exists public.she_v24_roster_delta_parts (
 actor_id uuid not null, batch_id uuid not null, session_hash text not null,
 expected_at timestamptz not null, part_index integer not null, part_count integer not null,
 ops jsonb not null, op_bytes integer not null, op_count integer not null, expires_at timestamptz not null,
 primary key(actor_id,part_index),
 check(part_count between 1 and 64 and part_index>=0 and part_index<part_count),
 check(jsonb_typeof(ops)='array' and jsonb_array_length(ops) between 1 and 2000),
 check(session_hash ~ '^[a-f0-9]{64}$'),
 check(op_bytes between 1 and 1400000 and op_count between 1 and 2000)
);
create index if not exists she_v24_roster_delta_expiry_idx on public.she_v24_roster_delta_parts(expires_at);
alter table public.she_v24_roster_delta_parts enable row level security;
revoke all on public.she_v24_roster_delta_parts from public,anon,authenticated;
grant select,insert,update,delete on public.she_v24_roster_delta_parts to service_role;

create or replace function public.she_v24_roster_apply_delta_v2(p_base jsonb,p_ops jsonb,p_order jsonb,p_count integer)
returns jsonb language plpgsql immutable set search_path='' as $fn$
declare n integer; result jsonb;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return null;end if;
 if jsonb_array_length(p_base)>10000 or jsonb_array_length(p_ops)>20000 then return null;end if;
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
end $fn$;

create or replace function public.she_v24_roster_stage_v2(p_actor uuid,p_session text,p_batch uuid,p_expected timestamptz,p_index integer,p_total integer,p_ops jsonb)
returns jsonb language plpgsql set search_path='' as $fn$
declare base_time timestamptz; first_part public.she_v24_roster_delta_parts%rowtype; bytes bigint; n bigint; part_bytes integer; part_ops integer;
begin
 if p_actor is null or p_batch is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or p_index is null or p_total is null or p_total not between 1 and 64 or p_index not between 0 and p_total-1
 or jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
 part_bytes:=octet_length(p_ops::text);part_ops:=jsonb_array_length(p_ops);
 if part_ops not between 1 and 2000 or part_bytes>1400000 then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 select updated_at into base_time from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 -- Do not wait for another actor's active final commit. Expired chunks are never eligible for commit.
 delete from public.she_v24_roster_delta_parts p where (p.actor_id,p.part_index) in
 (select q.actor_id,q.part_index from public.she_v24_roster_delta_parts q where q.expires_at<=clock_timestamp() order by q.expires_at limit 128 for update skip locked);
 select * into first_part from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=0;
 if p_index=0 and (not found or first_part.batch_id<>p_batch or first_part.session_hash<>p_session) then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor;
  first_part.batch_id:=p_batch;first_part.session_hash:=p_session;first_part.expected_at:=p_expected;
  first_part.part_count:=p_total;first_part.expires_at:=clock_timestamp()+interval '15 minutes';
 end if;
 if first_part.batch_id is distinct from p_batch or first_part.session_hash is distinct from p_session
 or first_part.expected_at is distinct from p_expected or first_part.part_count is distinct from p_total
 or first_part.expires_at is null or first_part.expires_at<=clock_timestamp() then return jsonb_build_object('status','incomplete');end if;
 if exists(select 1 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=p_index and ops is distinct from p_ops)
 then return jsonb_build_object('status','invalid');end if;
 select coalesce(sum(op_bytes),0),coalesce(sum(op_count),0) into bytes,n
 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index<>p_index;
 if bytes+part_bytes>24000000 or n+part_ops>20000 then return jsonb_build_object('status','invalid');end if;
 insert into public.she_v24_roster_delta_parts(actor_id,batch_id,session_hash,expected_at,part_index,part_count,ops,op_bytes,op_count,expires_at)
 values(p_actor,p_batch,p_session,p_expected,p_index,p_total,p_ops,part_bytes,part_ops,first_part.expires_at) on conflict(actor_id,part_index) do nothing;
 return jsonb_build_object('status','ok','part_index',p_index);
end $fn$;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid,p_session text,p_expected timestamptz,p_documents jsonb,p_users jsonb,p_ops jsonb,p_order jsonb,p_count integer,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $fn$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return jsonb_build_object('status','invalid');end if;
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
 result:=public.she_v24_cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $fn$;

create or replace function public.she_v24_roster_read_delta_v2(p_base timestamptz)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id='main_v1_roster_master' order by history_id desc limit 30)h
 where (h.previous_row->>'updated_at')::timestamptz=p_base order by history_id desc limit 1;
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>10000 or jsonb_array_length(cur.items)>10000 then return null;end if;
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
end $fn$;

revoke all on function public.she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer),
 public.she_v24_roster_stage_v2(uuid,text,uuid,timestamptz,integer,integer,jsonb),
 public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid),
 public.she_v24_roster_read_delta_v2(timestamptz) from public,anon,authenticated;
grant execute on function public.she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer),
 public.she_v24_roster_stage_v2(uuid,text,uuid,timestamptz,integer,integer,jsonb),
 public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid),
 public.she_v24_roster_read_delta_v2(timestamptz) to service_role;
-- Only the owning session can discard its uncommitted staging batch.
create or replace function public.she_v24_roster_abort_v2(p_actor uuid,p_session text,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $fn$
begin
 if p_actor is null or p_batch is null or p_session is null or p_session !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 delete from public.she_v24_roster_delta_parts where actor_id=p_actor and session_hash=p_session and batch_id=p_batch;
 return jsonb_build_object('status','ok');
end $fn$;
revoke all on function public.she_v24_roster_abort_v2(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.she_v24_roster_abort_v2(uuid,text,uuid) to service_role;

commit;

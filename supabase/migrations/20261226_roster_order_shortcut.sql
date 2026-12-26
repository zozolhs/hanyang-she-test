-- 20261226 perf: skip re-comparing the full worker order when it did not change.
-- Shortens the time the roster row stays locked while several people save at once. Same answers.
-- Also: the first read of the changes right after a bulk save (lab: about 9 s for 5,000 of 10,000 workers).
-- Also: a page that missed more than 30 saves gets the changes instead of the whole roster, and its save of
-- an untouched worker is merged instead of being refused. Same-worker conflicts are refused exactly as before.
-- Rollback: supabase/rollback/20261226_roster_order_shortcut_rollback.sql
CREATE OR REPLACE FUNCTION public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
SET enable_nestloop TO off
AS $function$
declare cur_time timestamptz; rb public.she_v24_roster_revisions%rowtype; rc public.she_v24_roster_revisions%rowtype;
 base_order jsonb; cur_order jsonb; base_order_rev timestamptz; cur_order_rev timestamptz; same_order boolean; changed_uids text[]; ops jsonb; natural_order jsonb; result jsonb;
begin
 select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found or p_base is null or cur_time<=p_base then return null;end if;
 -- 20261226 perf: up to 500 later saves (was 30) can still be answered with the changes only.
 -- A stored revision always keeps every worker version since then, so any age is exact.
 select x.* into rb from public.she_v24_roster_revisions x where x.rev=p_base and x.rev<cur_time;
 if not found or (select count(*) from (select 1 from public.she_v24_roster_revisions n where n.rev>p_base limit 501) c)>500 then return null;end if;
 select * into rc from public.she_v24_roster_revisions where rev=cur_time;
 if not found then return null;end if;
 select order_uids,rev into base_order,base_order_rev from public.she_v24_roster_revisions where order_uids is not null and rev<=p_base order by rev desc limit 1;
 select order_uids,rev into cur_order,cur_order_rev from public.she_v24_roster_revisions where order_uids is not null and rev<=cur_time order by rev desc limit 1;
 if base_order is null or cur_order is null or jsonb_array_length(base_order)>20000 or jsonb_array_length(cur_order)>20000 then return null;end if;
 -- 20261226 perf: look each changed worker up once; the old text repeated the lookups for every use.
 -- '(valid_to>...) is true' keeps the lookup on the worker key: right after a bulk save the planner used the
 -- time index instead and read every changed row for every changed worker.
 same_order:=base_order_rev=cur_order_rev;
 select coalesce(array_agg(uid),'{}') into changed_uids from (
   select uid from public.she_v24_roster_workers where valid_from>p_base
   union select uid from public.she_v24_roster_worker_versions where valid_to>p_base) z;
 with b as (select uid,ord from jsonb_array_elements_text(case when same_order then '[]'::jsonb else base_order end) with ordinality e(uid,ord)),
 a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
 p as (select c.uid,a.ord ao,case when same_order then a.ord else b.ord end bo
       from unnest(changed_uids) c(uid) left join a on a.uid=c.uid left join b on b.uid=c.uid
       where a.ord is not null or b.ord is not null),
 d as (select p.uid,p.ao,p.bo,
         case when p.ao is not null then (select w.item from public.she_v24_roster_workers w where w.uid=p.uid) end ai,
         case when p.bo is not null then coalesce(
           (select w.item from public.she_v24_roster_workers w where w.uid=p.uid and w.valid_from<=p_base),
           (select v.item from public.she_v24_roster_worker_versions v where v.uid=p.uid and v.valid_from<=p_base and (v.valid_to>p_base) is true)) end bi
       from p offset 0)
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo),uid)
  filter(where ai is distinct from bi),'[]'::jsonb)
 into ops from d;
 -- 20261226 perf: same stored order row on both sides means nobody was added, removed or moved.
 if same_order then natural_order:=cur_order;
 else
 with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
 a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid))
 select coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
 into natural_order from diff;
 end if;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur_time,
 'base_count',jsonb_array_length(base_order),'item_count',jsonb_array_length(cur_order),'ops',ops);
 if natural_order<>cur_order then result:=result||jsonb_build_object('order',cur_order);end if;
 if rc.documents is distinct from rb.documents then result:=result||jsonb_build_object('documents',rc.documents);end if;
 if rc.users is distinct from rb.users then result:=result||jsonb_build_object('users',rc.users);end if;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur_time timestamptz; rb public.she_v24_roster_revisions%rowtype; rc public.she_v24_roster_revisions%rowtype;
 v_ops jsonb; n integer; total integer; peek timestamptz; adds integer; dels integer; merged_count integer; docs jsonb; head jsonb;
 result jsonb; changed boolean; base_order jsonb; cur_order jsonb; base_order_rev timestamptz; cur_order_rev timestamptz; base_map jsonb; locked boolean:=false; base_ok boolean:=false; bad integer;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 select updated_at into peek from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found or peek is not distinct from p_expected then
  select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
  if not found or cur_time is not distinct from p_expected then
   return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
  end if;
  locked:=true;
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
  if jsonb_typeof(v_ops) is distinct from 'array' or jsonb_array_length(v_ops)=0 or jsonb_array_length(v_ops)>40000
  or p_count>20000 then raise exception using errcode='P0001',message='merge_reject';end if;
  select x.* into rb from public.she_v24_roster_revisions x where x.rev=p_expected and x.rev<(select max(rev) from public.she_v24_roster_revisions);
  if not found or (select count(*) from (select 1 from public.she_v24_roster_revisions n where n.rev>p_expected limit 501) c)>500 then raise exception using errcode='P0001',message='merge_reject';end if;
  select order_uids,rev into base_order,base_order_rev from public.she_v24_roster_revisions where order_uids is not null and rev<=p_expected order by rev desc limit 1;
  if base_order is null or jsonb_array_length(base_order)>20000
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(rb.documents)
  or p_users is distinct from rb.users
  then raise exception using errcode='P0001',message='merge_reject';end if;
  if exists(select 1 from jsonb_array_elements(v_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
  or (select count(distinct o->>'uid') from jsonb_array_elements(v_ops) o)<>jsonb_array_length(v_ops)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- 20261226 perf: keyed lookup; the join compared every change with every worker (seconds for bulk saves).
  if jsonb_array_length(v_ops)<=20 then base_map:=base_order;
  else select coalesce(jsonb_object_agg(uid,true),'{}'::jsonb) into base_map from jsonb_array_elements_text(base_order) e(uid);
  end if;
  select count(*) filter(where case when o->>'kind'='add' then base_map ? (o->>'uid') else not base_map ? (o->>'uid') end),
         count(*) filter(where o->>'kind'='add'),count(*) filter(where o->>'kind'='delete')
    into bad,adds,dels from jsonb_array_elements(v_ops) o;
  if bad>0 or jsonb_array_length(base_order)+adds-dels<>p_count then raise exception using errcode='P0001',message='merge_reject';end if;
  base_ok:=true;
 exception when others then
  null;
 end;
 if base_ok then
  if not locked then
   select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
   if not found or cur_time is not distinct from p_expected then base_ok:=false; end if;
  end if;
 end if;
 if base_ok then
  begin
   select * into rc from public.she_v24_roster_revisions where rev=cur_time;
   select order_uids,rev into cur_order,cur_order_rev from public.she_v24_roster_revisions where order_uids is not null and rev<=cur_time order by rev desc limit 1;
   if rc.rev is null or cur_order is null
   or rb.users is distinct from rc.users or p_users is distinct from rc.users
   or public.she_v24_roster_doc_meta_v2(rb.documents) is distinct from public.she_v24_roster_doc_meta_v2(rc.documents)
   then raise exception using errcode='P0001',message='merge_reject';end if;
   -- 20261226 perf: same stored order row on both sides means nobody was added, removed or moved.
   if base_order_rev=cur_order_rev then changed:=false;
   else
   with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
   a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
   diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid))
   select coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
     is distinct from cur_order
   into changed from diff;
   end if;
   if changed is not false then raise exception using errcode='P0001',message='merge_reject';end if;
   select exists(
     select 1 from jsonb_array_elements(v_ops) o
     where (select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid') is distinct from
           coalesce((select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid' and w.valid_from<=p_expected),
                    (select v.item from public.she_v24_roster_worker_versions v where v.uid=o->>'uid' and v.valid_from<=p_expected and (v.valid_to>p_expected) is true)))
   into changed;
   if changed then raise exception using errcode='P0001',message='merge_reject';end if;
   merged_count:=jsonb_array_length(cur_order)+adds-dels;
   docs:=rc.documents;
   if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_roster_v1' then
    head:=docs->0;
    if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
    if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
    if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
    docs:=jsonb_set(docs,'{0}',head,false);
   end if;
   if p_batch is not null then
    update public.she_v24_roster_delta_parts set expected_at=cur_time
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected;
   end if;
   result:=public.she_v24_roster_commit_v2(p_actor,p_session,cur_time,docs,rc.users,
    case when p_batch is null then v_ops end,null,merged_count,p_batch);
   if result->>'status' is distinct from 'ok' then raise exception using errcode='P0001',message='merge_reject';end if;
   return result||jsonb_build_object('merged',true,'base_updated_at',p_expected);
  exception when others then
   null;
  end;
 end if;
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$;
CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
 pi jsonb; ci jsonb; len integer;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 -- 20261226 perf: she_v24_history_base would refuse this base; say so before assembling the whole roster.
 if p_id='main_v1_roster_master' and not exists(select 1 from (select rev from public.she_v24_roster_revisions order by rev desc offset 1 limit 30) x where x.rev=p_base)
 then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 prev:=public.she_v24_history_base(p_id,p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 -- Compare by position in in-memory copies instead of joining two jsonb_array_elements() sets, which hold
 -- every item and spill to temp files above work_mem. Same checks and output.
 pi:=prev->'items'; ci:=cur.items||'[]'::jsonb; len:=jsonb_array_length(ci);
 select count(*) filter(where b->>keyname is null or b->>keyname='' or b->>keyname is distinct from a->>keyname),
 count(*) filter(where a is distinct from b),
 coalesce(jsonb_agg(jsonb_build_object('index',i,'key',a->>keyname,'item',a) order by i) filter(where a is distinct from b),'[]'::jsonb)
 into invalid,n,changes
 from (select i,ci->i a,pi->i b from generate_series(0,len-1) i offset 0) s;
 if invalid>0 or n>100 or (select count(distinct ci->i->>keyname) from generate_series(0,len-1) i)<>len then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',len,'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$;

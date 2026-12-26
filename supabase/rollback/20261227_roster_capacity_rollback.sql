-- Undo 20261227_roster_capacity.sql. Run supabase/rollback/20261227_roster_list_rollback.sql first: its save function uses the limit below.
-- With more than 20,000 workers stored, the earlier pages can read but not save: reduce the roster first.
CREATE OR REPLACE FUNCTION she_v24_internal.roster_apply_ops(p_ops jsonb, p_count integer, p_documents jsonb, p_users jsonb, p_actor uuid, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur_order jsonb; cur public.she_v24_roster_revisions%rowtype; nops integer; adds integer; dels integer;
  same_items boolean; new_time timestamptz; new_order jsonb;
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or p_count is null or p_count not between 0 and 20000
     or jsonb_array_length(p_ops) > 40000 then
    return null;
  end if;
  select * into cur from public.she_v24_roster_revisions where rev = p_base;
  select order_uids into cur_order from public.she_v24_roster_revisions
  where order_uids is not null and rev <= p_base order by rev desc limit 1;
  if cur.rev is null or cur_order is null or jsonb_array_length(cur_order) > 20000 then
    return jsonb_build_object('fallback', true);
  end if;
  nops := jsonb_array_length(p_ops);
  if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
     or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops) o) <> nops then
    return null;
  end if;
  select count(*) filter (where o->>'kind'='add' and w.uid is not null or o->>'kind' in ('replace','delete') and w.uid is null),
         count(*) filter (where o->>'kind'='add'), count(*) filter (where o->>'kind'='delete'),
         coalesce(bool_and(o->>'kind'='replace' and w.item_md5 = md5((o->'item')::text)), true)
    into nops, adds, dels, same_items
    from jsonb_array_elements(p_ops) o left join public.she_v24_roster_workers w on w.uid = o->>'uid';
  if nops > 0 or jsonb_array_length(cur_order) + adds - dels <> p_count then
    return null;
  end if;
  if same_items and cur.documents = p_documents and cur.users = p_users then
    return jsonb_build_object('status','ok','id','main_v1_roster_master','updated_at',p_base,'unchanged',true);
  end if;
  new_time := greatest(clock_timestamp(), p_base + interval '1 microsecond');
  with o as materialized (
    select x.value op, x.ord, x.value->>'uid' uid, x.value->>'kind' kind from jsonb_array_elements(p_ops) with ordinality x(value, ord)
  ), ch as materialized (
    select o.uid, o.kind, o.op->'item' item, md5((o.op->'item')::text) h from o
    left join public.she_v24_roster_workers w on w.uid = o.uid
    where o.kind = 'delete' or w.item_md5 is distinct from md5((o.op->'item')::text)
  ), ver as (
    insert into public.she_v24_roster_worker_versions (uid, item, valid_from, valid_to)
    select w.uid, w.item, w.valid_from, new_time from public.she_v24_roster_workers w join ch on ch.uid = w.uid
    returning 1
  ), del as (
    delete from public.she_v24_roster_workers w using ch where ch.kind = 'delete' and w.uid = ch.uid returning 1
  ), up as (
    insert into public.she_v24_roster_workers (uid, item, item_md5, valid_from)
    select uid, item, h, new_time from ch where kind <> 'delete'
    on conflict (uid) do update set item = excluded.item, item_md5 = excluded.item_md5, valid_from = excluded.valid_from
    returning 1
  )
  select (select count(*) from ver) + (select count(*) from del) + (select count(*) from up) into nops;
  if adds > 0 or dels > 0 then
    select coalesce(jsonb_agg(to_jsonb(u) order by k), '[]'::jsonb) into new_order from (
      select e.uid u, e.ord k from jsonb_array_elements_text(cur_order) with ordinality e(uid, ord)
      where not exists (select 1 from jsonb_array_elements(p_ops) d where d->>'kind'='delete' and d->>'uid'=e.uid)
      union all
      select x.value->>'uid', 1000000 + x.ord from jsonb_array_elements(p_ops) with ordinality x(value, ord)
      where x.value->>'kind'='add') z;
  end if;
  insert into public.she_v24_roster_revisions (rev, actor_id, documents, users, order_uids, item_count)
  values (new_time, p_actor, p_documents, p_users, new_order, p_count);
  update public.hanyang_safety_store_base set documents = p_documents, users = p_users, updated_at = new_time, items = '[]'::jsonb
   where id = 'main_v1_roster_master';
  return jsonb_build_object('status','ok','id','main_v1_roster_master','updated_at',new_time);
end $function$;
drop function if exists she_v24_internal.roster_max_workers();

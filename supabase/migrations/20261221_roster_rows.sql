-- Roster: one worker = one row.
--
-- Why: the roster lived as one JSON array in hanyang_safety_store.items (id main_v1_roster_master).
-- Every save rewrote the whole array (about 8 MB at 10,000 workers) and every save also copied
-- the whole previous document into she_v24_store_history (another 8 MB), even when one worker
-- changed. After this migration a save writes only the workers that changed, plus one small
-- revision row; history keeps the previous version of each changed worker only.
--
-- How (no caller changes): the table is renamed to hanyang_safety_store_base and a view named
-- hanyang_safety_store takes its place with the same columns. For the roster row the view's
-- items column is assembled from she_v24_roster_workers in the stored order; every other row
-- is passed through unchanged. INSTEAD OF triggers send writes to the base table; a write to
-- the roster row is diffed against the stored workers and only changed workers are written.
-- So every existing function, edge function and screen keeps reading and writing
-- hanyang_safety_store exactly as before (same columns, same values, same row lock order: a
-- SELECT ... FOR UPDATE on the view locks the base row).
--
--   she_v24_roster_workers         current workers (uid, item, md5 of item, valid_from revision)
--   she_v24_roster_worker_versions previous versions of changed or deleted workers [valid_from, valid_to)
--   she_v24_roster_revisions       one row per roster write: documents, users, order (only when changed)
--
-- History: roster saves no longer copy the whole document into she_v24_store_history (a BEFORE
-- INSERT trigger skips roster rows and keeps the actor for the revision row). The document as it
-- was at any kept revision is rebuilt by she_v24_internal.roster_items_at(rev), and
-- she_v24_history_base() returns the same shape for the roster as before (used by the delta reads
-- and the merge save). Retention follows the existing store history rule (newest 50 revisions
-- AND everything younger than 30 days) in she_v24_prune_store_history().
--
-- Rollback: supabase/rollback/20261221_roster_rows_rollback.sql (rebuilds the JSON array from
-- the rows, drops the view and renames the base table back).
begin;

-- 0. Preconditions: the roster row exists and every item is an object with a unique string uid.
do $pre$
declare n integer; bad boolean;
begin
  if to_regclass('public.hanyang_safety_store_base') is not null then
    raise exception 'roster rows migration already applied';
  end if;
  select jsonb_array_length(items) into n from public.hanyang_safety_store where id='main_v1_roster_master';
  if n is null then raise exception 'roster row missing'; end if;
  select coalesce(bool_or(not v),false) or count(distinct u)<>n into bad
  from (select e->>'uid' u, jsonb_typeof(e)='object' and jsonb_typeof(e->'uid')='string'
          and length(e->>'uid') between 1 and 100 v
        from public.hanyang_safety_store s, jsonb_array_elements(s.items) e
        where s.id='main_v1_roster_master') x;
  if bad then raise exception 'roster items without a unique uid: migration aborted'; end if;
end $pre$;

-- 1. Row tables.
create table public.she_v24_roster_workers (
  uid text primary key check (length(uid) between 1 and 100),
  item jsonb not null check (jsonb_typeof(item)='object' and item->>'uid'=uid),
  item_md5 text not null,
  valid_from timestamptz not null
);
create table public.she_v24_roster_worker_versions (
  uid text not null,
  item jsonb not null,
  valid_from timestamptz not null,
  valid_to timestamptz not null check (valid_to > valid_from),
  primary key (uid, valid_from)
);
create index she_v24_roster_worker_versions_to_idx on public.she_v24_roster_worker_versions (valid_to);
create table public.she_v24_roster_revisions (
  rev timestamptz primary key,
  actor_id uuid,
  documents jsonb not null,
  users jsonb not null,
  order_uids jsonb check (order_uids is null or jsonb_typeof(order_uids)='array'),
  item_count integer not null,
  created_at timestamptz not null default clock_timestamp()
);
create index she_v24_roster_revisions_order_idx on public.she_v24_roster_revisions (rev desc) where order_uids is not null;

alter table public.she_v24_roster_workers enable row level security;
alter table public.she_v24_roster_worker_versions enable row level security;
alter table public.she_v24_roster_revisions enable row level security;
revoke all on public.she_v24_roster_workers, public.she_v24_roster_worker_versions, public.she_v24_roster_revisions
  from public, anon, authenticated;
grant select, insert, update, delete on public.she_v24_roster_workers, public.she_v24_roster_worker_versions,
  public.she_v24_roster_revisions to service_role;

-- 2. Seed from the current document (and keep its fingerprint for the postcondition).
create temp table she_v24_roster_rows_check on commit drop as
  select md5(items::text) items_md5, md5(documents::text) docs_md5, md5(users::text) users_md5, updated_at
  from public.hanyang_safety_store where id='main_v1_roster_master';
insert into public.she_v24_roster_workers (uid, item, item_md5, valid_from)
select e->>'uid', e, md5(e::text), s.updated_at
from public.hanyang_safety_store s, jsonb_array_elements(s.items) e
where s.id='main_v1_roster_master';
insert into public.she_v24_roster_revisions (rev, actor_id, documents, users, order_uids, item_count)
select s.updated_at, null, s.documents, s.users,
  coalesce((select jsonb_agg(e->'uid' order by o) from jsonb_array_elements(s.items) with ordinality t(e,o)),'[]'::jsonb),
  jsonb_array_length(s.items)
from public.hanyang_safety_store s where s.id='main_v1_roster_master';

-- 3. Rebuild the roster array at a revision (null = current). Rows are placed by their position in
--    the stored order, so no sort of the multi-MB item set is needed (no temp files on Micro).
create function she_v24_internal.roster_items_at(p_rev timestamptz)
returns jsonb language plpgsql stable set search_path to '' as $fn$
declare o jsonb; n integer; a jsonb[]; r record; filled integer := 0;
begin
  select order_uids into o from public.she_v24_roster_revisions
  where order_uids is not null and (p_rev is null or rev <= p_rev)
  order by rev desc limit 1;
  if o is null then return null; end if;
  n := jsonb_array_length(o);
  if n = 0 then return '[]'::jsonb; end if;
  a := array_fill(null::jsonb, array[n]);
  if p_rev is null then
    for r in select x.ord::integer ord, w.item
             from jsonb_array_elements_text(o) with ordinality x(uid, ord)
             join public.she_v24_roster_workers w on w.uid = x.uid loop
      a[r.ord] := r.item; filled := filled + 1;
    end loop;
  else
    for r in select x.ord::integer ord, v.item
             from jsonb_array_elements_text(o) with ordinality x(uid, ord)
             join (select uid, item from public.she_v24_roster_workers where valid_from <= p_rev
                   union all
                   select uid, item from public.she_v24_roster_worker_versions
                   where valid_from <= p_rev and valid_to > p_rev) v on v.uid = x.uid loop
      a[r.ord] := r.item; filled := filled + 1;
    end loop;
  end if;
  if filled <> n then
    raise exception using errcode = 'XX001', message = 'roster rows do not match the stored order';
  end if;
  return to_jsonb(a);
end $fn$;

-- Current roster array; used by the view. PL/pgSQL on purpose: a non-inlined SQL function keeps
-- its multi-MB result in a tuplestore that spills to a temp file above work_mem.
create function public.she_v24_roster_items()
returns jsonb language plpgsql stable set search_path to '' as $fn$
begin
  return she_v24_internal.roster_items_at(null);
end $fn$;

-- Recovery: the roster document as it was right after revision p_rev (any kept revision).
create function public.she_v24_roster_snapshot(p_rev timestamptz)
returns jsonb language plpgsql stable set search_path to '' as $fn$
declare r public.she_v24_roster_revisions%rowtype; items jsonb;
begin
  select * into r from public.she_v24_roster_revisions where rev = p_rev;
  if not found then return null; end if;
  items := she_v24_internal.roster_items_at(p_rev);
  if items is null then return null; end if;
  return jsonb_build_object('id','main_v1_roster_master','documents',r.documents,'items',items,
                            'users',r.users,'updated_at',r.rev);
end $fn$;

-- 4. Write: diff the incoming array against the stored workers and write only what changed.
--    p_items null = items unchanged (documents/users/revision only).
create function she_v24_internal.roster_write(p_items jsonb, p_rev timestamptz, p_documents jsonb,
                                              p_users jsonb, p_actor uuid)
returns jsonb language plpgsql set search_path to '' as $fn$
declare len integer; bad boolean; new_order jsonb; cur_order jsonb; n_changed integer := 0; n_gone integer := 0;
  item_count integer;
begin
  if p_rev is null or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'roster write needs revision, documents and users';
  end if;
  select order_uids into cur_order from public.she_v24_roster_revisions
  where order_uids is not null order by rev desc limit 1;
  if p_items is null then
    item_count := coalesce(jsonb_array_length(cur_order), 0);
  else
    if jsonb_typeof(p_items) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'roster items must be an array';
    end if;
    len := jsonb_array_length(p_items);
    if len > 20000 then raise exception using errcode = '22023', message = 'roster limit is 20000 workers'; end if;
    -- Narrow (index, uid, valid) projection only: the item set is never expanded into a sort.
    select coalesce(bool_or(not v), false) or count(distinct u) <> len,
           coalesce(jsonb_agg(to_jsonb(u) order by i), '[]'::jsonb)
      into bad, new_order
      from (select i, e->>'uid' u, jsonb_typeof(e) = 'object' and jsonb_typeof(e->'uid') is not distinct from 'string'
                   and length(e->>'uid') between 1 and 100 v
            from (select i, p_items->i e from generate_series(0, len-1) i offset 0) s0 offset 0) s;
    if bad then
      raise exception using errcode = '22023', message = 'every roster item needs a unique uid';
    end if;
    with inc as materialized (
      select i, p_items->i->>'uid' uid, md5((p_items->i)::text) h from generate_series(0, len-1) i
    ), ch as materialized (
      select inc.i, inc.uid, inc.h from inc
      left join public.she_v24_roster_workers w on w.uid = inc.uid
      where w.item_md5 is distinct from inc.h
    ), gone as materialized (
      select w.uid from public.she_v24_roster_workers w
      where not exists (select 1 from inc where inc.uid = w.uid)
    ), ver as (
      insert into public.she_v24_roster_worker_versions (uid, item, valid_from, valid_to)
      select w.uid, w.item, w.valid_from, p_rev from public.she_v24_roster_workers w
      where w.valid_from < p_rev and (w.uid in (select uid from ch) or w.uid in (select uid from gone))
      returning 1
    ), del as (
      delete from public.she_v24_roster_workers w using gone g where w.uid = g.uid returning 1
    ), up as (
      insert into public.she_v24_roster_workers (uid, item, item_md5, valid_from)
      select ch.uid, p_items->ch.i, ch.h, p_rev from ch
      on conflict (uid) do update set item = excluded.item, item_md5 = excluded.item_md5, valid_from = excluded.valid_from
      returning 1
    )
    select (select count(*) from ch), (select count(*) from gone),
           (select count(*) from ver) + (select count(*) from del) + (select count(*) from up)
      into n_changed, n_gone, item_count;
    item_count := len;
  end if;
  insert into public.she_v24_roster_revisions (rev, actor_id, documents, users, order_uids, item_count)
  values (p_rev, p_actor, p_documents, p_users,
          case when p_items is not null and new_order is distinct from cur_order then new_order end, item_count)
  on conflict (rev) do update set
    documents = excluded.documents, users = excluded.users, item_count = excluded.item_count,
    order_uids = coalesce(excluded.order_uids, public.she_v24_roster_revisions.order_uids),
    actor_id = coalesce(excluded.actor_id, public.she_v24_roster_revisions.actor_id);
  return jsonb_build_object('changed', n_changed, 'deleted', n_gone, 'item_count', item_count);
end $fn$;

-- 5. Swap the table for a view with the same name and columns.
alter table public.hanyang_safety_store rename to hanyang_safety_store_base;
create view public.hanyang_safety_store with (security_invoker = true) as
  select b.id, b.documents,
         case when b.id = 'main_v1_roster_master' then coalesce(public.she_v24_roster_items(), b.items) else b.items end as items,
         b.users, b.updated_at
  from public.hanyang_safety_store_base b;
alter view public.hanyang_safety_store alter column documents set default '[]'::jsonb;
alter view public.hanyang_safety_store alter column items set default '[]'::jsonb;
alter view public.hanyang_safety_store alter column users set default '[]'::jsonb;
alter view public.hanyang_safety_store alter column updated_at set default now();
revoke all on public.hanyang_safety_store from public, anon, authenticated;
grant select, insert, update, delete on public.hanyang_safety_store to service_role;

create function she_v24_internal.store_view_write()
returns trigger language plpgsql set search_path to '' as $fn$
declare r public.hanyang_safety_store_base%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.id = 'main_v1_roster_master' then
      raise exception using errcode = '23505', message = 'roster row already exists';
    end if;
    insert into public.hanyang_safety_store_base (id, documents, items, users, updated_at)
    values (new.id, coalesce(new.documents, '[]'::jsonb), coalesce(new.items, '[]'::jsonb),
            coalesce(new.users, '[]'::jsonb), coalesce(new.updated_at, now()))
    returning * into r;
    new.documents := r.documents; new.items := r.items; new.users := r.users; new.updated_at := r.updated_at;
    return new;
  elsif tg_op = 'DELETE' then
    if old.id = 'main_v1_roster_master' then
      raise exception using errcode = '42501', message = 'roster row cannot be deleted';
    end if;
    delete from public.hanyang_safety_store_base where id = old.id;
    if not found then return null; end if;
    return old;
  end if;
  if new.id is distinct from old.id then
    raise exception using errcode = '42501', message = 'store id cannot change';
  end if;
  if old.id <> 'main_v1_roster_master' then
    update public.hanyang_safety_store_base
       set documents = new.documents, items = new.items, users = new.users, updated_at = new.updated_at
     where id = old.id returning * into r;
    if not found then return null; end if;
    new.documents := r.documents; new.items := r.items; new.users := r.users; new.updated_at := r.updated_at;
    return new;
  end if;
  perform 1 from public.hanyang_safety_store_base where id = old.id for update;
  if new.documents is null or new.users is null or new.items is null or new.updated_at is null then
    raise exception using errcode = '23502', message = 'roster columns cannot be null';
  end if;
  perform she_v24_internal.roster_write(
    case when new.items is distinct from old.items then new.items end,
    new.updated_at, new.documents, new.users,
    nullif(current_setting('she.roster_actor', true), '')::uuid);
  update public.hanyang_safety_store_base
     set documents = new.documents, users = new.users, updated_at = new.updated_at, items = '[]'::jsonb
   where id = old.id;
  return new;
end $fn$;
create trigger she_v24_store_view_insert instead of insert on public.hanyang_safety_store
  for each row execute function she_v24_internal.store_view_write();
create trigger she_v24_store_view_update instead of update on public.hanyang_safety_store
  for each row execute function she_v24_internal.store_view_write();
create trigger she_v24_store_view_delete instead of delete on public.hanyang_safety_store
  for each row execute function she_v24_internal.store_view_write();

-- The document copy in the base row is no longer read; the rows are the source of truth.
update public.hanyang_safety_store_base set items = '[]'::jsonb where id = 'main_v1_roster_master';

-- 6. Roster saves stop copying the whole document into she_v24_store_history.
create function she_v24_internal.store_history_roster_skip()
returns trigger language plpgsql set search_path to '' as $fn$
begin
  if new.store_id = 'main_v1_roster_master' then
    perform set_config('she.roster_actor', coalesce(new.actor_id::text, ''), true);
    return null;
  end if;
  return new;
end $fn$;
create trigger she_v24_store_history_roster_skip before insert on public.she_v24_store_history
  for each row execute function she_v24_internal.store_history_roster_skip();

-- 7. Base lookup for the delta reads and the merge save: same shape and the same window (the 30
--    revisions before the current one) as the previous store history lookup.
create or replace function public.she_v24_history_base(p_store text, p_base timestamp with time zone)
 returns jsonb language plpgsql stable set search_path to ''
as $function$
declare r public.she_v24_roster_revisions%rowtype; items jsonb;
begin
 if p_store = 'main_v1_roster_master' then
  select x.* into r from (select * from public.she_v24_roster_revisions order by rev desc offset 1 limit 30) x
  where x.rev = p_base;
  if not found then return null; end if;
  items := she_v24_internal.roster_items_at(p_base);
  if items is null then return null; end if;
  return jsonb_build_object('id',p_store,'documents',r.documents,'items',items,'users',r.users,'updated_at',r.rev);
 end if;
 return (select h.previous_row from public.she_v24_store_history h
  where h.store_id=p_store and public.she_v24_history_ts(h.previous_row->>'updated_at')=p_base
    and h.history_id>=coalesce((select min(w.history_id) from (select history_id from public.she_v24_store_history
         where store_id=p_store order by history_id desc limit 30) w),0)
  order by h.history_id desc limit 1);
end $function$;

-- 8. Retention: same rule as store history (newest p_keep_per_store revisions AND everything younger
--    than p_keep_days days). Versions no kept revision can see are removed with them.
create or replace function public.she_v24_prune_store_history(p_keep_days integer default 30, p_keep_per_store integer default 50)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare n integer; rv integer := 0; vv integer := 0; kept_min timestamptz; carry jsonb;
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
  -- Roster revisions and worker versions.
  perform 1 from public.hanyang_safety_store_base where id = 'main_v1_roster_master' for update;
  select min(rev) into kept_min from (
    select rev, created_at, row_number() over (order by rev desc) rn from public.she_v24_roster_revisions
  ) x where not (x.rn > p_keep_per_store and x.created_at < clock_timestamp() - make_interval(days => p_keep_days));
  if kept_min is not null then
    -- The oldest kept revision must carry its order before older ones go.
    select order_uids into carry from public.she_v24_roster_revisions
    where order_uids is not null and rev <= kept_min order by rev desc limit 1;
    update public.she_v24_roster_revisions set order_uids = carry where rev = kept_min and order_uids is null;
    delete from public.she_v24_roster_revisions where rev < kept_min;
    get diagnostics rv = row_count;
    delete from public.she_v24_roster_worker_versions where valid_to <= kept_min;
    get diagnostics vv = row_count;
  end if;
  return jsonb_build_object('status','ok','deleted',n,'roster_revisions_deleted',rv,'roster_versions_deleted',vv,
                            'keep_days',p_keep_days,'keep_per_store',p_keep_per_store);
end $fn$;
revoke all on function public.she_v24_prune_store_history(integer,integer) from public, anon, authenticated, service_role;


-- 10. Hot paths straight on the rows.
-- 10a. A roster save without an explicit order (the normal save, staged or not) is checked and
--      applied on the rows: same validation as she_v24_roster_apply_delta_v2, same answers as
--      cas_update_store (ok / unchanged / invalid), but only the changed workers are read and
--      written, so the roster row lock is held for milliseconds instead of rebuilding the array.
--      An explicit order (p_order) keeps the previous path through the view.
create function she_v24_internal.roster_apply_ops(p_ops jsonb, p_count integer, p_documents jsonb, p_users jsonb,
                                                  p_actor uuid, p_base timestamptz)
returns jsonb language plpgsql set search_path to '' as $fn$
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
  -- Shape of every operation (identical rules to the general path of apply_delta_v2).
  if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
     or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops) o) <> nops then
    return null;
  end if;
  -- add must be new, replace/delete must exist; replaced items equal to the stored ones change nothing.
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
    -- Original relative order, deletions removed, additions appended in operation order.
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
end $fn$;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid)
 returns jsonb language plpgsql set search_path to ''
as $function$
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
 -- Lock the roster row (same row and order as before), then decide on the rows.
 select updated_at into base_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 if p_order is null or p_order='null'::jsonb then
  result:=she_v24_internal.roster_apply_ops(p_ops,p_count,p_documents,p_users,p_actor,base_time);
  if result is null then return jsonb_build_object('status','invalid');end if;
 end if;
 if result is null or result ? 'fallback' then
  select items into base_items from public.hanyang_safety_store where id='main_v1_roster_master';
  next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
  if next_items is null then return jsonb_build_object('status','invalid');end if;
  result:=she_v24_internal.cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 end if;
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $function$;

-- 10b. Delta read on the rows: only workers changed since the base revision are read; the order
--      comparison uses the two uid lists. Same rules and answer as before (base window = the 30
--      revisions before the current one; null means "read the whole roster").
create or replace function public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 returns jsonb language plpgsql stable set search_path to ''
as $function$
declare cur_time timestamptz; rb public.she_v24_roster_revisions%rowtype; rc public.she_v24_roster_revisions%rowtype;
 base_order jsonb; cur_order jsonb; ops jsonb; natural_order jsonb; result jsonb;
begin
 select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found or p_base is null or cur_time<=p_base then return null;end if;
 select x.* into rb from (select * from public.she_v24_roster_revisions order by rev desc offset 1 limit 30) x where x.rev=p_base;
 if not found then return null;end if;
 select * into rc from public.she_v24_roster_revisions where rev=cur_time;
 if not found then return null;end if;
 select order_uids into base_order from public.she_v24_roster_revisions where order_uids is not null and rev<=p_base order by rev desc limit 1;
 select order_uids into cur_order from public.she_v24_roster_revisions where order_uids is not null and rev<=cur_time order by rev desc limit 1;
 if base_order is null or cur_order is null or jsonb_array_length(base_order)>20000 or jsonb_array_length(cur_order)>20000 then return null;end if;
 with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
 a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
 cand as (select uid from public.she_v24_roster_workers where valid_from>p_base
          union select uid from public.she_v24_roster_worker_versions where valid_to>p_base),
 d as (select c.uid,a.ord ao,b.ord bo,
         case when a.ord is not null then (select w.item from public.she_v24_roster_workers w where w.uid=c.uid) end ai,
         case when b.ord is not null then coalesce(
           (select w.item from public.she_v24_roster_workers w where w.uid=c.uid and w.valid_from<=p_base),
           (select v.item from public.she_v24_roster_worker_versions v where v.uid=c.uid and v.valid_from<=p_base and v.valid_to>p_base)) end bi
       from cand c left join a on a.uid=c.uid left join b on b.uid=c.uid
       where a.ord is not null or b.ord is not null)
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo),uid)
  filter(where ai is distinct from bi),'[]'::jsonb)
 into ops from d;
 with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
 a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid))
 select coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
 into natural_order from diff;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur_time,
 'base_count',jsonb_array_length(base_order),'item_count',jsonb_array_length(cur_order),'ops',ops);
 if natural_order<>cur_order then result:=result||jsonb_build_object('order',cur_order);end if;
 if rc.documents is distinct from rb.documents then result:=result||jsonb_build_object('documents',rc.documents);end if;
 if rc.users is distinct from rb.users then result:=result||jsonb_build_object('users',rc.users);end if;
 return result;
end $function$;

-- 10c. Merge save (p_merge) on the rows. Same decisions as 20261218_roster_save_no_temp.sql: the
--      incoming change must be a valid delta of the base revision with unchanged documents/users;
--      the change base -> current must not reorder and must not touch any incoming worker; then
--      the current documents win (audit stamp and count updated) and the save is committed with
--      the 9-argument function on the current revision. Only the incoming workers and the uid
--      lists are read, instead of rebuilding the base and current arrays under the row lock.
create or replace function public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 returns jsonb language plpgsql set search_path to ''
as $function$
declare cur_time timestamptz; rb public.she_v24_roster_revisions%rowtype; rc public.she_v24_roster_revisions%rowtype;
 v_ops jsonb; n integer; total integer; peek timestamptz; adds integer; dels integer; merged_count integer; docs jsonb; head jsonb;
 result jsonb; changed boolean; base_order jsonb; cur_order jsonb; locked boolean:=false; base_ok boolean:=false; bad integer;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 -- Same lock order as before: actor advisory lock, then row lock.
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 select updated_at into peek from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found or peek is not distinct from p_expected then
  select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
  if not found or cur_time is not distinct from p_expected then
   return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
  end if;
  locked:=true;
 end if;
 -- Checks that involve only the base revision and the incoming change.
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
  -- Base revision: same window as she_v24_history_base (the 30 revisions before the current one).
  select x.* into rb from (select * from public.she_v24_roster_revisions order by rev desc offset 1 limit 30) x where x.rev=p_expected;
  if not found then raise exception using errcode='P0001',message='merge_reject';end if;
  select order_uids into base_order from public.she_v24_roster_revisions where order_uids is not null and rev<=p_expected order by rev desc limit 1;
  if base_order is null or jsonb_array_length(base_order)>20000
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(rb.documents)
  or p_users is distinct from rb.users
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming ops must be a valid delta of the base (apply_delta_v2 rules), with the client's count.
  if exists(select 1 from jsonb_array_elements(v_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
  or (select count(distinct o->>'uid') from jsonb_array_elements(v_ops) o)<>jsonb_array_length(v_ops)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  with b as (select uid from jsonb_array_elements_text(base_order) e(uid))
  select count(*) filter(where o->>'kind'='add' and b.uid is not null or o->>'kind' in ('replace','delete') and b.uid is null),
         count(*) filter(where o->>'kind'='add'),count(*) filter(where o->>'kind'='delete')
    into bad,adds,dels from jsonb_array_elements(v_ops) o left join b on b.uid=o->>'uid';
  if bad>0 or jsonb_array_length(base_order)+adds-dels<>p_count then raise exception using errcode='P0001',message='merge_reject';end if;
  base_ok:=true;
 exception when others then
  -- Savepoint rolled back (staged parts unchanged).
  null;
 end;
 if base_ok then
  if not locked then
   -- Taken outside the exception blocks, as before, so the lock is kept for the final answer.
   select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
   if not found or cur_time is not distinct from p_expected then base_ok:=false; end if;
  end if;
 end if;
 if base_ok then
  begin
   select * into rc from public.she_v24_roster_revisions where rev=cur_time;
   select order_uids into cur_order from public.she_v24_roster_revisions where order_uids is not null and rev<=cur_time order by rev desc limit 1;
   if rc.rev is null or cur_order is null
   or rb.users is distinct from rc.users or p_users is distinct from rc.users
   or public.she_v24_roster_doc_meta_v2(rb.documents) is distinct from public.she_v24_roster_doc_meta_v2(rc.documents)
   then raise exception using errcode='P0001',message='merge_reject';end if;
   -- Concurrent change base -> current: reject a reorder or any change to an incoming worker.
   with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
   a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
   diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid))
   select coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
     is distinct from cur_order
   into changed from diff;
   if changed is not false then raise exception using errcode='P0001',message='merge_reject';end if;
   select exists(
     select 1 from jsonb_array_elements(v_ops) o
     where (select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid') is distinct from
           coalesce((select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid' and w.valid_from<=p_expected),
                    (select v.item from public.she_v24_roster_worker_versions v where v.uid=o->>'uid' and v.valid_from<=p_expected and v.valid_to>p_expected)))
   into changed;
   if changed then raise exception using errcode='P0001',message='merge_reject';end if;
   merged_count:=jsonb_array_length(cur_order)+adds-dels;
   -- Current metadata wins; only this commit's audit stamp and the merged count change.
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
   -- Savepoint rolled back (staged parts unchanged). Same answer as without merge.
   null;
  end;
 end if;
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$;

revoke all on function she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamptz) from public, anon, authenticated;
grant execute on function she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamptz) to service_role;

revoke all on function she_v24_internal.roster_items_at(timestamptz), she_v24_internal.roster_write(jsonb,timestamptz,jsonb,jsonb,uuid),
  she_v24_internal.store_view_write(), she_v24_internal.store_history_roster_skip() from public, anon, authenticated;
grant execute on function she_v24_internal.roster_items_at(timestamptz), she_v24_internal.roster_write(jsonb,timestamptz,jsonb,jsonb,uuid),
  she_v24_internal.store_view_write(), she_v24_internal.store_history_roster_skip() to service_role;
revoke all on function public.she_v24_roster_items(), public.she_v24_roster_snapshot(timestamptz) from public, anon, authenticated;
grant execute on function public.she_v24_roster_items(), public.she_v24_roster_snapshot(timestamptz) to service_role;
grant select, insert, update, delete on public.hanyang_safety_store_base to service_role;

-- 9. Postcondition: the view returns exactly the document that was stored before.
do $post$
begin
  if not exists (select 1 from public.hanyang_safety_store v, she_v24_roster_rows_check c
                 where v.id='main_v1_roster_master' and md5(v.items::text)=c.items_md5
                   and md5(v.documents::text)=c.docs_md5 and md5(v.users::text)=c.users_md5 and v.updated_at=c.updated_at) then
    raise exception 'roster view does not reproduce the stored document: migration aborted';
  end if;
end $post$;

notify pgrst, 'reload schema';
commit;

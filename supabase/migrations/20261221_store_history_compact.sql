-- Store history: keep older recovery snapshots as differences (2026-12-21).
--
-- Every save copies the whole previous document into she_v24_store_history. That is fine at
-- 590 workers (49 KB a copy) but at 10,000 workers one roster copy is about 1.1 MB, and a month
-- of saves would be hundreds of MB. Only the newest 30 copies of each store row are ever read
-- by the application (she_v24_history_base, the delta/merge base lookup, "limit 30").
--
-- This migration keeps the newest KEEP_FULL (32) copies of every store row exactly as they are,
-- and turns older copies into a difference against the next newer copy:
--   {"_compact_v1":true,"_base":<newer history_id>,"id":..,"updated_at":..,
--    "_same":[keys equal to the newer copy], "_items":[[start,len] runs of newer items | {"v":item}],
--    <any other key whose value differs, stored as is>}
-- id and updated_at stay as they are, so she_v24_store_history_base_idx is unchanged.
-- A copy is only replaced after its difference was expanded back and compared equal to the
-- original; otherwise it stays whole. Writers, readers and the retention job are not changed:
-- retention deletes the oldest copies first, and a difference always points to a newer copy,
-- which is never deleted before it.
--
-- Read any copy whole:  select public.she_v24_history_snapshot(<history_id>);
--
-- Rollback (copies stay readable; compacted copies can be restored first if wanted):
--   select cron.unschedule('she-v24-compact-store-history');
--   update public.she_v24_store_history set previous_row=public.she_v24_history_snapshot(history_id)
--     where previous_row ? '_compact_v1';      -- optional: make every copy whole again
--   drop function public.she_v24_compact_store_history(integer,integer);
--   drop function public.she_v24_history_snapshot(bigint);
--   drop function public.she_v24_history_apply(jsonb,jsonb);
--   drop function public.she_v24_history_diff(jsonb,jsonb);

create or replace function public.she_v24_history_diff(p_old jsonb, p_new jsonb)
returns jsonb language plpgsql immutable parallel safe set search_path='' as $fn$
declare
  r jsonb := '{"_compact_v1":true}'::jsonb;
  same jsonb := '[]'::jsonb;
  k text;
  items_diff boolean := jsonb_typeof(p_old->'items')='array' and jsonb_typeof(p_new->'items')='array';
begin
  if jsonb_typeof(p_old) is distinct from 'object' or jsonb_typeof(p_new) is distinct from 'object' then return null; end if;
  for k in select jsonb_object_keys(p_old) loop
    if k like '\_%' then return null; end if;               -- reserved names: never compact
    if k='items' and items_diff then continue; end if;
    if k in ('id','updated_at') or not (p_new ? k) or (p_new->k) is distinct from (p_old->k) then
      r := r || jsonb_build_object(k, p_old->k);
    else
      same := same || to_jsonb(k);
    end if;
  end loop;
  r := r || jsonb_build_object('_same', same);
  if items_diff then
    r := r || jsonb_build_object('_items', (
      with n as (
        select md5(e::text) h, min(o)-1 j from jsonb_array_elements(p_new->'items') with ordinality t(e,o) group by 1
      ), o as (
        select t.o, t.e, n.j from jsonb_array_elements(p_old->'items') with ordinality t(e,o) left join n on n.h=md5(t.e::text)
      ), f as (
        select o, e, j, case when j is null or lag(j) over w is null or j<>lag(j) over w+1 then 1 else 0 end s
        from o window w as (order by o)
      ), g as (
        select o, e, j, sum(s) over (order by o) run from f
      ), runs as (
        select run, case when min(j) is null then jsonb_build_object('v', min(e::text)::jsonb)
                         else jsonb_build_array(min(j), count(*)) end x
        from g group by run
      )
      select coalesce(jsonb_agg(x order by run), '[]'::jsonb) from runs));
  end if;
  return r;
end $fn$;

create or replace function public.she_v24_history_apply(p_compact jsonb, p_new jsonb)
returns jsonb language plpgsql immutable parallel safe set search_path='' as $fn$
declare r jsonb; k text;
begin
  if p_compact is null or not (p_compact ? '_compact_v1') then return p_compact; end if;
  r := p_compact - '_compact_v1' - '_base' - '_same' - '_items';
  for k in select jsonb_array_elements_text(p_compact->'_same') loop
    r := r || jsonb_build_object(k, p_new->k);
  end loop;
  if p_compact ? '_items' then
    r := r || jsonb_build_object('items', (
      select coalesce(jsonb_agg(x order by ro, ri), '[]'::jsonb) from (
        select t.o ro, g.i ri, case when jsonb_typeof(t.e)='array' then p_new->'items'->((t.e->>0)::int+g.i) else t.e->'v' end x
        from jsonb_array_elements(p_compact->'_items') with ordinality t(e,o)
        cross join lateral generate_series(0, case when jsonb_typeof(t.e)='array' then (t.e->>1)::int-1 else 0 end) g(i)
      ) s));
  end if;
  return r;
end $fn$;

create or replace function public.she_v24_history_snapshot(p_history_id bigint)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare row_json jsonb; chain jsonb[] := '{}'; cur bigint := p_history_id; full_json jsonb; i int;
begin
  loop
    select previous_row into row_json from public.she_v24_store_history where history_id=cur;
    if not found then raise exception 'store history % not found (chain from %)', cur, p_history_id; end if;
    if not (row_json ? '_compact_v1') then full_json := row_json; exit; end if;
    chain := chain || row_json;
    cur := (row_json->>'_base')::bigint;
  end loop;
  for i in reverse coalesce(array_length(chain,1),0)..1 loop
    full_json := public.she_v24_history_apply(chain[i], full_json);
  end loop;
  return full_json;
end $fn$;

-- Compacts at most p_max_rows copies per call, newest candidates first within each store row.
create or replace function public.she_v24_compact_store_history(p_keep_full integer default 32, p_max_rows integer default 400)
returns jsonb language plpgsql volatile set search_path='' as $fn$
declare
  s text; c record; newer_full jsonb; cand_full jsonb; d jsonb;
  done integer := 0; kept integer := 0; saved bigint := 0;
begin
  if p_keep_full is null or p_keep_full < 30 or p_max_rows is null or p_max_rows < 1 then
    return jsonb_build_object('status','invalid');
  end if;
  for s in select distinct store_id from public.she_v24_store_history loop
    newer_full := null;
    for c in
      select h.history_id, h.previous_row, x.rn,
             (select n.history_id from public.she_v24_store_history n where n.store_id=s and n.history_id>h.history_id order by n.history_id limit 1) newer_id
      from public.she_v24_store_history h
      join (select history_id, row_number() over (order by history_id desc) rn from public.she_v24_store_history where store_id=s) x using (history_id)
      where h.store_id=s and x.rn>p_keep_full
      order by h.history_id desc
    loop
      exit when done >= p_max_rows;
      if c.previous_row ? '_compact_v1' then newer_full := null; continue; end if;
      if newer_full is null then newer_full := public.she_v24_history_snapshot(c.newer_id); end if;
      cand_full := c.previous_row;
      d := public.she_v24_history_diff(cand_full, newer_full);
      if d is not null then d := d || jsonb_build_object('_base', c.newer_id); end if;
      if d is not null and pg_column_size(d) < pg_column_size(cand_full)
         and public.she_v24_history_apply(d, newer_full) = cand_full then
        update public.she_v24_store_history set previous_row=d where history_id=c.history_id;
        saved := saved + pg_column_size(cand_full) - pg_column_size(d);
        done := done + 1;
      else
        kept := kept + 1;
      end if;
      newer_full := cand_full;   -- full content of this copy, the base of the next older one
    end loop;
    exit when done >= p_max_rows;
  end loop;
  return jsonb_build_object('status','ok','compacted',done,'kept_whole',kept,'bytes_saved',saved,'keep_full',p_keep_full);
end $fn$;

revoke all on function public.she_v24_history_diff(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.she_v24_history_apply(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.she_v24_history_snapshot(bigint) from public, anon, authenticated;
revoke all on function public.she_v24_compact_store_history(integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_history_diff(jsonb,jsonb) to service_role;
grant execute on function public.she_v24_history_apply(jsonb,jsonb) to service_role;
grant execute on function public.she_v24_history_snapshot(bigint) to service_role;

-- 03:45 KST, after the retention job (03:30 KST).
select cron.schedule('she-v24-compact-store-history', '45 18 * * *',
  $job$select public.she_v24_compact_store_history(32, 400)$job$);

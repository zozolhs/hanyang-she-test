-- Local PostgreSQL test for supabase/migrations/20261221_store_history_compact.sql.
-- psql -f qa/store-history-compact-fixture.sql; sed '/create extension/d' supabase/migrations/20261216_store_history_retention.sql | psql
-- psql -f supabase/migrations/20261221_store_history_compact.sql -f qa/store-history-compact-test.sql   (all with -v ON_ERROR_STOP=1)
-- Builds realistic save histories, compacts them, and checks that every copy reads back
-- exactly, that the newest 32 copies are untouched, and that retention keeps chains valid.
\set ON_ERROR_STOP 1
create temp table orig as select history_id, store_id, previous_row from public.she_v24_store_history;
create temp table newest as select history_id, previous_row from (select *, row_number() over (partition by store_id order by history_id desc) rn from public.she_v24_store_history) x where rn<=32;
select public.she_v24_compact_store_history(32, 100000) as first_run \gset
\echo :first_run
select store_id, count(*) filter (where previous_row ? '_compact_v1') compacted, count(*) total, sum(pg_column_size(previous_row)) bytes from public.she_v24_store_history group by 1 order by 1;
do $$
declare bad int; untouched int; compacted int; before_sz bigint; after_sz bigint;
begin
  select count(*) into bad from orig o where public.she_v24_history_snapshot(o.history_id) is distinct from o.previous_row;
  if bad>0 then raise exception 'FAIL: % copies do not read back', bad; end if;
  select count(*) into untouched from newest n join public.she_v24_store_history h using(history_id) where h.previous_row is distinct from n.previous_row;
  if untouched>0 then raise exception 'FAIL: % of the newest 32 copies changed', untouched; end if;
  select count(*) into compacted from public.she_v24_store_history where previous_row ? '_compact_v1';
  if compacted=0 then raise exception 'FAIL: nothing compacted'; end if;
  -- The application's base lookup (newest 30) sees identical rows.
  if exists (select 1 from (select distinct store_id from orig) s, lateral (select previous_row from public.she_v24_store_history where store_id=s.store_id order by history_id desc limit 30) w where w.previous_row ? '_compact_v1') then raise exception 'FAIL: compacted copy inside the newest 30'; end if;
  select sum(pg_column_size(previous_row)) into before_sz from orig;
  select sum(pg_column_size(previous_row)) into after_sz from public.she_v24_store_history;
  raise notice 'PASS round trip: % copies, % compacted, size % -> % bytes', (select count(*) from orig), compacted, before_sz, after_sz;
end $$;
-- Idempotent.
select public.she_v24_compact_store_history(32, 100000)->>'compacted' as second_compacted \gset
\echo second run compacted :second_compacted
do $$ begin if (select count(*) from orig o where public.she_v24_history_snapshot(o.history_id) is distinct from o.previous_row)>0 then raise exception 'FAIL after second run'; end if; raise notice 'PASS idempotent'; end $$;
-- Rolling: more saves arrive, partial runs (small batches), then retention deletes the oldest copies.
do $$
declare cur jsonb; i int;
begin
  for i in 1..45 loop
    select previous_row into cur from orig where store_id='main_v1_roster_master' order by history_id desc limit 1;
    cur := public.she_v24_history_snapshot((select max(history_id) from public.she_v24_store_history where store_id='main_v1_roster_master'));
    cur := jsonb_set(cur, '{items,3,name}', to_jsonb('변경'||i)) || jsonb_build_object('updated_at', (now()+make_interval(secs=>i))::text);
    insert into public.she_v24_store_history(store_id, previous_row, created_at) values ('main_v1_roster_master', cur, now());
    insert into orig select history_id, store_id, previous_row from public.she_v24_store_history where history_id=currval('public.she_v24_store_history_history_id_seq');
  end loop;
end $$;
select public.she_v24_compact_store_history(32, 7)->>'compacted' as partial \gset
\echo partial batch compacted :partial
select public.she_v24_compact_store_history(32, 100000)->>'compacted' as rest \gset
\echo rest compacted :rest
update public.she_v24_store_history set created_at=now()-interval '40 days' where history_id in (select history_id from orig where store_id='main_v1_roster_master' order by history_id limit 60);
select public.she_v24_prune_store_history(30, 50) as pruned \gset
\echo :pruned
do $$
declare bad int;
begin
  with live as materialized (select o.* from orig o join public.she_v24_store_history h using(history_id))
  select count(*) into bad from live o where public.she_v24_history_snapshot(o.history_id) is distinct from o.previous_row;
  if bad>0 then raise exception 'FAIL after rolling saves + retention: %', bad; end if;
  if exists (select 1 from public.she_v24_store_history h where h.previous_row ? '_compact_v1' and not exists (select 1 from public.she_v24_store_history b where b.history_id=(h.previous_row->>'_base')::bigint)) then raise exception 'FAIL: dangling base'; end if;
  raise notice 'PASS rolling saves, partial batches and retention keep every remaining copy readable';
end $$;
-- Guards.
do $$ begin
  if public.she_v24_compact_store_history(10, 5)->>'status'<>'invalid' then raise exception 'FAIL guard'; end if;
  if public.she_v24_history_diff('{"_x":1,"id":"a"}','{"id":"a"}') is not null then raise exception 'FAIL reserved key'; end if;
  if public.she_v24_history_apply('{"id":"a","items":[1]}','{}')<>'{"id":"a","items":[1]}' then raise exception 'FAIL passthrough'; end if;
  raise notice 'PASS guards';
end $$;

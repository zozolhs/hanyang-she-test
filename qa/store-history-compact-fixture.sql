-- Minimal schema + synthetic save histories for qa/store-history-compact-test.sql (local PostgreSQL only).
create schema if not exists cron;
create or replace function cron.schedule(text,text,text) returns bigint language sql as 'select 1::bigint';
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create table public.she_v24_store_history (history_id bigserial primary key, store_id text not null, actor_id uuid, previous_row jsonb not null, created_at timestamptz not null default now());
-- The retention migration (20261216_store_history_retention.sql) is loaded next by the runner,
-- without its 'create extension pg_cron' line (cron.schedule is stubbed above).
-- Roster-like: 600 workers, 120 saves (edits, inserts in the middle, deletes, reorder, documents/users changes).
do $$
declare items jsonb; doc jsonb := '{"note":"v0"}'; i int; k int; ts timestamptz := now()-interval '25 days';
begin
  select jsonb_agg(jsonb_build_object('uid','u'||g,'workerNo','W'||g,'name','근로자'||g,'company','업체'||(g%7),'edu13ho',case when g%3=0 then '2026-04-01 4h' end) order by g) into items from generate_series(1,600) g;
  for i in 1..120 loop
    k := (i*37)%jsonb_array_length(items);
    if i%5=0 then items := jsonb_insert(items, array[k::text], jsonb_build_object('uid','n'||i,'name','신규'||i));
    elsif i%7=0 then items := items - k;
    elsif i%11=0 then items := (select jsonb_agg(e order by o desc) from jsonb_array_elements(items) with ordinality t(e,o));
    elsif i%13=0 then items := items || (items->0);           -- duplicate item
    else items := jsonb_set(items, array[k::text,'phone'], to_jsonb('010-'||i)); end if;
    if i%17=0 then doc := jsonb_build_object('note','v'||i); end if;
    ts := ts + interval '5 hours';
    insert into public.she_v24_store_history(store_id, previous_row, created_at) values ('main_v1_roster_master',
      jsonb_build_object('id','main_v1_roster_master','items',items,'documents',doc,'users',case when i%19=0 then '[]'::jsonb else '[{"id":"a"}]'::jsonb end,'updated_at',ts::text), ts);
  end loop;
  -- Schedule-like (small), one with non-array items, and a risk-like chunk with only 20 copies (nothing to compact).
  for i in 1..60 loop
    insert into public.she_v24_store_history(store_id, previous_row, created_at) values ('main_v1_edu_schedule',
      jsonb_build_object('id','main_v1_edu_schedule','items',(select jsonb_agg(jsonb_build_object('id','s'||g,'date','2026-12-'||(1+(g+i)%28))) from generate_series(1,25) g),'updated_at',(now()-make_interval(hours=>200-i))::text), now()-make_interval(hours=>200-i));
    insert into public.she_v24_store_history(store_id, previous_row, created_at) values ('odd_items',
      jsonb_build_object('id','odd_items','items',case when i%2=0 then 'null'::jsonb else '"x"'::jsonb end,'documents',jsonb_build_object('n',i),'updated_at',(now()-make_interval(hours=>200-i))::text), now()-make_interval(hours=>200-i));
  end loop;
  for i in 1..20 loop
    insert into public.she_v24_store_history(store_id, previous_row) values ('main_v10_chunk_0', jsonb_build_object('id','main_v10_chunk_0','items',(select jsonb_agg(jsonb_build_object('id','r'||g,'v',i)) from generate_series(1,50) g),'updated_at',(now()-make_interval(mins=>100-i))::text));
  end loop;
end $$;

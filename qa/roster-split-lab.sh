#!/usr/bin/env bash
# Isolated database check of the split roster and education reads (20261227_*.sql, 20261228_*.sql): production schema snapshot plus
# every later migration, synthetic workers, then
#   1. server search, sort, filter and counts against the rules in the browser source files,
#   2. saves of changed workers only, against a model of the roster, with parallel writers,
#   3. the headcount limit (roster_max_workers) on both sides,
#   4. rollback: schema and data exactly as before, and the migrations can be applied again.
# Needs a disposable PostgreSQL superuser connection (PGHOST/PGPORT/PGUSER/PGPASSWORD) and the "pg" package (PG_FROM).
set -euo pipefail
cd "$(dirname "$0")/.."
export PGUSER=${PGUSER:-postgres} PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-55432}
P="psql -X -q -v ON_ERROR_STOP=1"; LAB=${LAB_DB:-roster_split_lab}
$P -d postgres -c "drop database if exists $LAB with (force)" -c "create database $LAB"
for r in anon authenticated authenticator supabase_admin; do $P -d postgres -c "do \$\$begin create role $r; exception when duplicate_object then null; end\$\$"; done
$P -d postgres -c "do \$\$begin create role service_role bypassrls; exception when duplicate_object then null; end\$\$"
$P -d $LAB -c "create schema auth; create schema extensions; create schema realtime; create schema storage; create schema cron;
 create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
 create function auth.uid() returns uuid language sql as 'select null::uuid';
 create function auth.role() returns text language sql as 'select null::text';
 create function realtime.topic() returns text language sql as 'select null::text';
 create table realtime.messages(id bigserial, topic text, extension text, payload jsonb);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
 create table cron.job(jobid bigserial, jobname text, schedule text, command text);
 create function cron.schedule(a text,b text,c text) returns bigint language sql as 'insert into cron.job(jobname,schedule,command) values(a,b,c) returning jobid';
 create function cron.unschedule(a text) returns boolean language sql as 'select true';
 grant usage on schema extensions to anon,authenticated,service_role; create extension pgcrypto with schema extensions;"
# The snapshot and older migrations hold Supabase-only objects (realtime policies, cron): those statements may fail here.
loose() { sed -E 's/, ?maintain//Ig;s/maintain, ?//Ig;s/^create extension if not exists pg_cron.*$//' "$1" | psql -X -q -d $LAB >/dev/null 2>&1 || true; }
loose perf-lab/prod-schema-20261217.sql
for f in supabase/migrations/20261217_{delta_no_temp,history_base_lookup,home_summary_cache}.sql supabase/migrations/20261218_*.sql supabase/migrations/20261221_{lint_policy_cleanup,store_history_compact}.sql qa/roster-rows-prod-functions.sql; do loose $f; done
$P -d $LAB -f perf-lab/seed.sql -c "insert into public.she_settings(singleton) values(true) on conflict do nothing" -c "insert into public.she_v24_accounts(login_id,display_name,department,pwd_salt,pwd_hash,pwd_iterations,role,status,permissions) values('lab-super','시험','시험','00112233445566778899aabbccddeeff',repeat('0',64),310000,'super_admin','approved','{}') on conflict do nothing" -c "select lab.seed(${WORKERS:-592},20,25,0,0)" >/dev/null
for f in supabase/migrations/20261221_{roster_rows,security_guard,sync_functions_with_prod}.sql supabase/migrations/20261224_*.sql supabase/migrations/20261226_*.sql; do loose $f; done
# Education values in the form production uses ("2026-11-02 8h").
$P -d $LAB -c "set session_replication_role=replica; update she_v24_roster_workers w set item=n.item,item_md5=md5(n.item::text) from (select uid,regexp_replace(item::text,'\"(\\d+h) \\((\\d{4}-\\d\\d-\\d\\d)\\)\"','\"\\2 \\1\"','g')::jsonb item from she_v24_roster_workers) n where n.uid=w.uid and n.item is distinct from w.item"
schema() { pg_dump -s -d $LAB | grep -vE '^(--|\\|SET |$)' | md5sum; }
content() { psql -X -At -d $LAB -c "select md5(string_agg(uid||item_md5,',' order by uid)) from she_v24_roster_workers" -c "select md5(items::text||documents::text) from hanyang_safety_store where id='main_v1_edu_schedule'" -c "select md5(order_uids::text) from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1"; }
apply() { for f in supabase/migrations/2026122[78]_*.sql; do $P -1 -d $LAB -f $f >/dev/null; done; }
s0=$(schema); d0=$(content)
apply; s1=$(schema)
[ "$(content)" = "$d0" ] || { echo "migration changed stored data"; exit 1; }
for f in supabase/rollback/20261228_theme_photo_limits_rollback.sql supabase/rollback/20261228_site_standard_picture_edits_rollback.sql supabase/rollback/20261228_site_standard_pictures_rollback.sql supabase/rollback/20261228_roster_search_index_rollback.sql supabase/rollback/20261227_roster_list_rollback.sql supabase/rollback/20261227_roster_capacity_rollback.sql; do $P -1 -d $LAB -f $f >/dev/null; done
[ "$(schema)" = "$s0" ] && [ "$(content)" = "$d0" ] || { echo "rollback is not exact"; exit 1; }
apply; apply; [ "$(schema)" = "$s1" ] && [ "$(content)" = "$d0" ] || { echo "applying again differs"; exit 1; }
echo "rollback and re-apply: exact"
export DB=$LAB; psql -X -q -d $LAB -c "vacuum analyze"
node perf-lab/local-stack/roster-list-parity.mjs ${LIST_ROWS:-700} ${LIST_ROUNDS:-60} ${SEED:-7} | tail -4
node perf-lab/local-stack/education-rules-parity.mjs ${EDU_ROWS:-500} ${EDU_ROUNDS:-60} ${SEED:-3} | tail -4
node perf-lab/local-stack/roster-rows-integrity.mjs ${STEPS:-60} 6 | tail -4
# Headcount limit: exactly the limit is accepted, one more is refused and stores nothing.
$P -d $LAB <<'SQL'
do $$
declare a uuid:=(select id from public.she_v24_accounts where login_id='lab-super'); n int:=(select count(*) from public.she_v24_roster_workers); s text:=repeat('b',64); r jsonb; m jsonb:='{"updatedBy":"t","updatedAt":"2027-01-05T00:00:00Z"}';
begin
 execute format('create or replace function she_v24_internal.roster_max_workers() returns integer language sql immutable set search_path='''' as ''select %s''',n+1);
 r:=public.she_v24_roster_commit_rows(a,s,null,'[{"kind":"add","uid":"lim-1","item":{"uid":"lim-1","name":"하나"}},{"kind":"add","uid":"lim-2","item":{"uid":"lim-2","name":"둘"}}]',m);
 if r->>'status'<>'limit' or (select count(*) from public.she_v24_roster_workers)<>n then raise exception 'over the limit: %',r; end if;
 r:=public.she_v24_roster_commit_rows(a,s,null,'[{"kind":"add","uid":"lim-1","item":{"uid":"lim-1","name":"하나"}}]',m);
 if r->>'status'<>'ok' or (select count(*) from public.she_v24_roster_workers)<>n+1 then raise exception 'at the limit: %',r; end if;
end $$;
SQL
echo "headcount limit: ok"

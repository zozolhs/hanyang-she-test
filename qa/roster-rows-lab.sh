#!/usr/bin/env bash
# Isolated lab for 20261221_roster_rows.sql: production schema snapshot + later migrations, seeded
# with 10,000 workers, then (1) answer parity old vs new, (2) rollback check.
# Needs a disposable PostgreSQL superuser connection (PGHOST/PGPORT/PGUSER/PGPASSWORD).
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="psql -X -q -v ON_ERROR_STOP=1"
LAB=${LAB_DB:-roster_rows_lab}
$PSQL -d postgres -c "drop database if exists $LAB" -c "drop database if exists roster_rows_old" -c "drop database if exists roster_rows_new" -c "create database $LAB"
for r in anon authenticated authenticator supabase_admin; do $PSQL -d postgres -c "do \$\$begin create role $r; exception when duplicate_object then null; end\$\$"; done
$PSQL -d postgres -c "do \$\$begin create role service_role bypassrls; exception when duplicate_object then alter role service_role bypassrls; end\$\$"
$PSQL -d $LAB -c "create schema if not exists auth; create schema if not exists extensions;
 create table if not exists auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
 create or replace function auth.uid() returns uuid language sql as 'select null::uuid';
 create or replace function auth.role() returns text language sql as 'select null::text';
 create extension if not exists pgcrypto with schema extensions;"
# The snapshot has Supabase-only objects (realtime policies, cron); those statements are skipped.
psql -X -q -d $LAB -f perf-lab/prod-schema-20261217.sql >/dev/null 2>&1 || true
for f in supabase/migrations/20261217_delta_no_temp.sql supabase/migrations/20261217_history_base_lookup.sql \
         supabase/migrations/20261217_home_summary_cache.sql supabase/migrations/20261218_*.sql \
         supabase/migrations/20261221_lint_policy_cleanup.sql supabase/migrations/20261221_store_history_compact.sql; do
  psql -X -q -d $LAB -f "$f" >/dev/null 2>&1 || true
done
$PSQL -d $LAB -f qa/roster-rows-prod-functions.sql
$PSQL -d $LAB -f perf-lab/seed.sql
$PSQL -d $LAB -c "select lab.seed(10000,800,50,0,0)" >/dev/null
$PSQL -d postgres -c "create database roster_rows_old template $LAB"
$PSQL -d postgres -c "create database roster_rows_new template $LAB"
$PSQL -d roster_rows_new -f supabase/migrations/20261221_roster_rows.sql
PARITY_OLD_DB=roster_rows_old PARITY_NEW_DB=roster_rows_new python3 qa/roster-rows-parity.py
# Rollback restores the document and the exact previous function definitions.
before=$(psql -X -At -d roster_rows_new -c "select md5(items::text) from hanyang_safety_store where id='main_v1_roster_master'")
$PSQL -d roster_rows_new -f supabase/rollback/20261221_roster_rows_rollback.sql
after=$(psql -X -At -d roster_rows_new -c "select md5(items::text)||(select relkind from pg_class where oid='public.hanyang_safety_store'::regclass)::text from hanyang_safety_store where id='main_v1_roster_master'")
[ "$after" = "${before}r" ] || { echo "rollback changed the roster: $before -> $after"; exit 1; }
defs=$(psql -X -At -d roster_rows_new -c "select string_agg(md5(pg_get_functiondef(p.oid)),' ' order by md5(pg_get_functiondef(p.oid))) from pg_proc p where proname in ('she_v24_history_base','she_v24_prune_store_history','she_v24_roster_commit_v2','she_v24_roster_read_delta_v2')")
want="02865db7a423750aaf11f1e7785a9420 3a8c00997d272932709e8e1d49fe01e2 adf366ce7a7585ee0d74094338a98a4c e498bbaa6239afc9723d88e4b5ca4cd0 e7b137e9c5477e896554c58b06e004af"
[ "$defs" = "$want" ] || { echo "rollback definitions differ: $defs"; exit 1; }
echo "roster rows lab: parity and rollback OK"

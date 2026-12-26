#!/bin/bash
# newdb.sh NAME TEMPLATE : copy + this branch's migrations
export PGHOST=/tmp PGPORT=55432 PGUSER=postgres
psql -q -c "drop database if exists $1 with (force)" -c "create database $1 template $2" 2>/dev/null
for f in /home/user/hanyang-she-test/supabase/migrations/20261226_{home_summary_narrow,roster_order_shortcut,statistics_cache,roster_read_full}.sql; do psql -qd $1 -v ON_ERROR_STOP=1 -f $f; done

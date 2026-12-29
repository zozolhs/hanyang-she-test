#!/usr/bin/env bash
# 신규자 신청과 퇴사 요청의 DB 시험. qa/roster-split-lab.sh가 만든 시험 DB(가상 근로자)에 얹어
#   1. 권한, 신청, 등록 규칙 (service_role로)
#   2. 되돌리기: 구조가 처음과 똑같고, 기존 근로자는 그대로인지
# 를 확인한다. 연결은 PGHOST/PGPORT/PGUSER/PGPASSWORD.
set -euo pipefail
cd "$(dirname "$0")/.."
export PGUSER=${PGUSER:-postgres} PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-55432}
SRC=${LAB_DB:-roster_split_lab}; LAB=newcomer_lab; P="psql -X -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists $LAB with (force)" -c "create database $LAB template $SRC"
# 앞 시험이 최대 인원을 일부러 낮춰 두므로 운영 값으로 되돌린다.
$P -d $LAB -c "create or replace function she_v24_internal.roster_max_workers() returns integer language sql immutable set search_path='' as 'select 50000'"
schema() { pg_dump -s -d $LAB | grep -vE '^(--|\\|SET |$)' | md5sum; }
workers() { $P -At -d $LAB -c "select md5(string_agg(uid||item_md5,',' order by uid)) from she_v24_roster_workers where uid not like 'nc-%' and uid not like 'lv-%'"; }
s0=$(schema); w0=$(workers)
$P -1 -d $LAB -f supabase/migrations/20261229_newcomer_requests.sql
for role in anon authenticated; do
  if $P -d $LAB -c "set role $role; select * from public.she_v24_newcomer_people" 2>/dev/null; then echo "$role can read requests"; exit 1; fi
  if $P -d $LAB -c "set role $role; select * from public.she_v24_newcomer_vendors" 2>/dev/null; then echo "$role can read vendors"; exit 1; fi
  if $P -d $LAB -c "set role $role; select public.she_newcomer_public('a','open','b',null,null)" 2>/dev/null; then echo "$role can call the function"; exit 1; fi
done
out=$( (echo 'set role service_role;'; cat qa/newcomer-test.sql) | $P -d $LAB 2>&1 ) || { echo "$out"; exit 1; }
grep -q 'NEWCOMER_DB PASS' <<<"$out" || { echo "$out"; exit 1; }
$P -1 -d $LAB -f supabase/rollback/20261229_newcomer_requests_rollback.sql
[ "$(schema)" = "$s0" ] && [ "$(workers)" = "$w0" ] || { echo "rollback is not exact"; exit 1; }
echo "NEWCOMER_DB PASS, rollback exact"

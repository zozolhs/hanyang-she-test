#!/usr/bin/env bash
# 복원 연습 (가상 데이터, 버리는 PostgreSQL): 백업 -> 사고 -> 복원 -> 대조.
#   1. 전체 복원: 표·함수·권한 정의와 모든 표의 내용이 백업 시점과 같은지
#   2. 일부 복원: 실수로 지운 명단만 백업에서 되살리고, 백업 뒤에 생긴 다른 기록은 남는지
#   3. 복원한 DB에서 qa/restore-check.sql 이 모두 정상인지
# 먼저 qa/roster-split-lab.sh 로 시험 DB(LAB_DB, 기본 roster_split_lab)를 만든다. 운영 DB에는 접속하지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
export PGUSER=${PGUSER:-postgres} PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-55432}
case "$PGHOST" in /*|127.0.0.1|localhost) ;; *) echo "local databases only"; exit 2;; esac
LAB=${LAB_DB:-roster_split_lab}; SRC=${LAB}_drill_src; NEW=${LAB}_drill_new; T=$(mktemp -d); trap 'rm -rf "$T"; dropdb --if-exists -f $SRC; dropdb --if-exists -f $NEW' EXIT
P="psql -X -q -v ON_ERROR_STOP=1"
schema() { pg_dump -s -d "$1" | grep -vE '^(--|\\|SET |$)' | md5sum | cut -c1-32; }
content() { $P -At -d "$1" -c "select format('select %L||%L||count(*)||%L||coalesce(md5(string_agg(md5(t::text),%L order by md5(t::text))),%L) from %I.%I t;',schemaname||'.'||tablename,' ',' ','','-',schemaname,tablename) from pg_tables where schemaname in ('public','she_v24_internal') order by 1" | $P -At -d "$1"; }
dropdb --if-exists -f $SRC; dropdb --if-exists -f $NEW
createdb -T "$LAB" $SRC
content $SRC > $T/before; s0=$(schema $SRC); rows=$(awk '{n+=$2}END{print n}' $T/before)
t0=$(date +%s%N); pg_dump -Fc -d $SRC -f $T/backup.dump; t1=$(date +%s%N)

echo "== 1. 전체 복원"
createdb $NEW; pg_restore --exit-on-error -d $NEW $T/backup.dump; t2=$(date +%s%N)
content $NEW > $T/after; diff $T/before $T/after > $T/diff || { echo "내용이 다름"; head $T/diff; exit 1; }
[ "$(schema $NEW)" = "$s0" ] || { echo "구조가 다름"; exit 1; }
echo "표 $(wc -l < $T/before)개, $rows행 모두 같음. 백업 $(( (t1-t0)/1000000 ))ms, 복원 $(( (t2-t1)/1000000 ))ms, 파일 $(du -h $T/backup.dump | cut -f1)"
$P -At -d $NEW -f qa/restore-check.sql | tee $T/check; ! grep -q '확인 필요' $T/check

echo "== 2. 명단만 되살리기"
roster="she_v24_roster_workers she_v24_roster_revisions she_v24_roster_list"
$P -d $SRC -c "insert into public.she_v24_accounts(login_id,display_name,department,pwd_salt,pwd_hash,pwd_iterations,role,status,permissions) values('after-backup','백업 뒤 기록','시험',repeat('0',32),repeat('0',64),310000,'admin','pending','{}')"
$P -d $SRC -c "set session_replication_role=replica; delete from public.she_v24_roster_workers; delete from public.she_v24_roster_list"
[ "$($P -At -d $SRC -c 'select count(*) from public.she_v24_roster_workers')" = 0 ]
{ echo "begin; set local session_replication_role=replica;"; for t in $roster; do echo "delete from public.$t;"; done
  for t in $roster; do pg_restore -a -t $t -f - $T/backup.dump | grep -vE '^\\(un)?restrict|^SET |set_config'; done
  echo "commit;"; } > $T/roster.sql
$P -d $SRC -f $T/roster.sql >/dev/null
for t in $roster; do grep "^public.$t " $T/before; done > $T/r0; content $SRC > $T/now; for t in $roster; do grep "^public.$t " $T/now; done > $T/r1
diff $T/r0 $T/r1 || { echo "명단이 다름"; exit 1; }
[ "$($P -At -d $SRC -c "select count(*) from public.she_v24_accounts where login_id='after-backup'")" = 1 ] || { echo "백업 뒤 기록이 사라짐"; exit 1; }
$P -At -d $SRC -f qa/restore-check.sql > $T/check2; ! grep '확인 필요' $T/check2
echo "명단 $(awk 'NR==1{print $2}' $T/r1)명 복구, 백업 뒤에 생긴 기록 유지"
echo "PASS restore drill"

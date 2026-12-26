export PGHOST=/tmp PGPORT=55432 PGUSER=postgres
# rl.sh DB TEMPLATE : production-style education values + 20261227 migrations
db=$1; tpl=$2; psql -qc "drop database if exists $db with (force)" -c "create database $db template $tpl" 2>/dev/null
psql -qd $db -v ON_ERROR_STOP=1 <<'S'
set session_replication_role=replica;
update she_v24_roster_workers w set item=n.item,item_md5=md5(n.item::text) from (select uid,regexp_replace(item::text,'"(\d+h) \((\d{4}-\d\d-\d\d)\)"','"\2 \1"','g')::jsonb item from she_v24_roster_workers) n where n.uid=w.uid and n.item is distinct from w.item;
update she_v24_roster_workers w set item=n.item,item_md5=md5(n.item::text) from (select uid,item||jsonb_build_object(k,item->>'eduCommon',o,'') item from (select uid,item,case when item->>'job' in ('관리감독자(협력사)','공사관리자(협력사)') then 'eduCommonSupervisor' else 'eduCommonOther' end k,case when item->>'job' in ('관리감독자(협력사)','공사관리자(협력사)') then 'eduCommonOther' else 'eduCommonSupervisor' end o from she_v24_roster_workers) q) n where n.uid=w.uid and n.item is distinct from w.item;
S
# EVENTS=n: education-shaped roster values and n schedule events (edu-seed.sql)
if [ -n "$EVENTS" ]; then psql -qd $db -v ON_ERROR_STOP=1 -v events=$EVENTS -f ${REPO:-/home/user/hanyang-she-test}/perf-lab/local-stack/edu-seed.sql || exit 1; fi
cd ${REPO:-/home/user/hanyang-she-test}; for f in supabase/migrations/20261227_*.sql; do psql -qd $db -v ON_ERROR_STOP=1 -1 -f $f >/dev/null || exit 1; done
psql -qd $db -c "vacuum analyze"

-- 복원한 데이터베이스가 쓸 수 있는 상태인지 읽기만으로 확인한다 (개인정보는 출력하지 않는다).
-- psql -X -At -v ON_ERROR_STOP=1 -f qa/restore-check.sql   또는 Supabase SQL 편집기에 그대로 붙여 실행
with checks(name, ok) as (values
 ('명단 행과 순서표 인원이 같음', (select count(*) from public.she_v24_roster_workers) = (select jsonb_array_length(order_uids) from public.she_v24_roster_revisions where order_uids is not null order by rev desc limit 1)),
 ('명단 검색표 인원이 같음', (select count(*) from public.she_v24_roster_workers) = (select count(*) from public.she_v24_roster_list)),
 ('명단 내용 지문이 맞음', not exists (select 1 from public.she_v24_roster_workers where item_md5 is distinct from md5(item::text))),
 ('승인된 최고관리자가 있음', exists (select 1 from public.she_v24_accounts where role = 'super_admin' and status = 'approved')),
 ('업무 표가 모두 행 보안 켜짐', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'she\_v24\_%' and not c.relrowsecurity)),
 ('외부 역할이 업무 표를 읽지 못함', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'she\_v24\_%' and has_table_privilege('anon', c.oid, 'select'))),
 ('명단 조회 함수가 동작함', (she_v24_internal.roster_query(jsonb_build_object('today', to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD'), 'limit', 1)) ->> 'status') = 'ok'),
 ('잘못된 색인이 없음', not exists (select 1 from pg_index where not indisvalid)))
select case when ok then '정상' else '확인 필요' end || ' | ' || name from checks order by ok, name;

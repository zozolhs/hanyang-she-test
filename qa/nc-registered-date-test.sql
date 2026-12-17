-- Local check for supabase/migrations/20261218_nc_registered_date.sql (run on a scratch DB with the nonconformity tables; see perf-lab notes).
\pset format unaligned
\set a '''00000000-0000-0000-0000-000000000001'''
create temp table base as select '{"trade":"t","company":"c","location":"","work_name":"","team_leader":"","violator":"v","detector":"d","detector_org":"한양","category":"기타","content":"x","corrective_action":"","work_stopped":false,"penalty":"none","worker_key":""}'::jsonb j;
select 'today', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000001',j) from base;
select 'empty', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000002',j||'{"registered_date":""}') from base;
select 'past', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000003',j||'{"registered_date":"2026-11-03"}') from base;
select 'past2', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000004',j||'{"registered_date":"2026-11-01"}') from base;
select 'retry-same', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000003',j||'{"registered_date":"2026-11-03"}') from base;
select 'retry-otherdate', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000003',j||'{"registered_date":"2026-11-04"}') from base;
select 'future', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000005',j||'{"registered_date":"2099-01-01"}') from base;
select 'bad', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000006',j||'{"registered_date":"2026-02-30"}') from base;
select 'old', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000007',j||'{"registered_date":"2019-12-31"}') from base;
select 'fmt', public.she_v24_nc_create_v2(:a,'10000000-0000-0000-0000-000000000008',j||'{"registered_date":"2026-1-5"}') from base;
select management_no,registered_date,month_key,month_seq from public.she_v24_nonconformities order by created_at;
select * from public.she_v24_nc_month_counter order by 1;

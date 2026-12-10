-- Disposable CI database only, after actual V2, A2 CAS candidate, and scale fixtures.
\set ON_ERROR_STOP on
begin;
set local role service_role;
do $a4$
declare
 actor uuid:='10000000-0000-4000-8000-000000000001'; session text:=repeat('a',64);
 before_row public.hanyang_safety_store%rowtype; after_row public.hanyang_safety_store%rowtype;
 want jsonb; ops jsonb; res jsonb; before_stats jsonb; after_stats jsonb; expected_stats jsonb;
 edu jsonb; health jsonb; accidents jsonb; penalties jsonb; risk jsonb; history_count bigint;
begin
 select * into strict before_row from public.hanyang_safety_store where id='main_v1_roster_master';
 if jsonb_array_length(before_row.items)<>10000 then raise exception 'wrong synthetic roster size';end if;
 select to_jsonb(s) into edu from public.hanyang_safety_store s where id='main_v1_edu_schedule';
 select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) into health from public.she_v24_health_followup_cases x;
 select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) into accidents from public.she_v24_accidents x;
 select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) into penalties from public.she_v24_penalties x;
 select jsonb_agg(to_jsonb(s) order by id) into risk from public.hanyang_safety_store s where id like 'main_v10_%';
 select count(*) into history_count from public.she_v24_store_history;
 before_stats:=public.she_v24_statistics(actor,'2025-11');
 if before_stats->>'code'<>'200' then raise exception 'baseline statistics unavailable';end if;
 -- Edit a linked worker (w1/N1) without altering identity; complete a course field
 -- and update company. Use actual candidate SQL and canonical V2 commit.
 want:=jsonb_set(before_row.items,'{0}',(before_row.items->0)||'{"eduCommon":"2025-11-15 8h","company":"가상변경업체","notes":"A4 synthetic"}');
 ops:=jsonb_build_array(jsonb_build_object('kind','replace','uid','w1','item',want->0));
 res:=public.she_v24_roster_commit_v2(actor,session,before_row.updated_at,before_row.documents,before_row.users,ops,null,10000,null);
 if res->>'status' is distinct from 'ok' then raise exception 'A4 linked roster commit %',res;end if;
 select * into strict after_row from public.hanyang_safety_store where id='main_v1_roster_master';
 if after_row.items is distinct from want or after_row.documents is distinct from before_row.documents or after_row.users is distinct from before_row.users then raise exception 'canonical row parity';end if;
 if (select count(*) from public.she_v24_store_history)<>history_count+1 then raise exception 'history count';end if;
 if public.she_perf_worker_key(after_row.items->0) is distinct from public.she_perf_worker_key(before_row.items->0) then raise exception 'performance worker key changed';end if;
 if (select to_jsonb(s) from public.hanyang_safety_store s where id='main_v1_edu_schedule') is distinct from edu
 or (select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.she_v24_health_followup_cases x) is distinct from health
 or (select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.she_v24_accidents x) is distinct from accidents
 or (select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from public.she_v24_penalties x) is distinct from penalties
 or (select jsonb_agg(to_jsonb(s) order by id) from public.hanyang_safety_store s where id like 'main_v10_%') is distinct from risk
 then raise exception 'unrelated linked data changed';end if;
 after_stats:=public.she_v24_statistics(actor,'2025-11');
 expected_stats:=public.qa_baseline_stats(actor,'2025-11');
 if after_stats is distinct from expected_stats then raise exception 'statistics after commit parity';end if;
 if after_stats->'health' is distinct from before_stats->'health' or after_stats->'performance' is distinct from before_stats->'performance' or ((after_stats->'safety')-'companies'::text) is distinct from ((before_stats->'safety')-'companies'::text) then raise exception 'unrelated statistics changed';end if;
 -- Existing safety company roster includes all named roster employers, even with
 -- zero incidents. A newly introduced employer must appear exactly once with zeros.
 if exists(select 1 from jsonb_array_elements(before_stats#>'{safety,companies}') x where x->>'company'='가상변경업체') then raise exception 'fixture new employer already exists';end if;
 if (select count(*) from jsonb_array_elements(after_stats#>'{safety,companies}') x where x->>'company'='가상변경업체' and x=jsonb_build_object('company','가상변경업체','nonconformity',0,'work_stopped',0,'recurrence',0))<>1
 or (select jsonb_agg(x order by ord) from jsonb_array_elements(after_stats#>'{safety,companies}') with ordinality t(x,ord) where x->>'company'<>'가상변경업체') is distinct from before_stats#>'{safety,companies}'
 or jsonb_array_length(after_stats#>'{safety,companies}')<>jsonb_array_length(before_stats#>'{safety,companies}')+1 then raise exception 'safety employer projection mismatch';end if;
 if (after_stats#>>'{education,courses,eduCommon}')::int<>(before_stats#>>'{education,courses,eduCommon}')::int+1 then raise exception 'education completion count mismatch';end if;
 if after_stats->'education' is not distinct from before_stats->'education' then raise exception 'education statistics did not reflect change';end if;
 -- Old client version must be rejected; no partial write to any linked module.
 res:=public.she_v24_roster_commit_v2(actor,session,before_row.updated_at,before_row.documents,before_row.users,ops,null,10000,null);
 if res->>'status' is distinct from 'conflict' or (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from want then raise exception 'stale linked commit';end if;
 raise notice 'A4_LINKED_SQL_PASS 10000 workers, exact canonical data, unchanged education source/health/accidents/penalties/risk, actual post-write statistics parity, worker identity preserved, stale CAS blocked';
end $a4$;
rollback;

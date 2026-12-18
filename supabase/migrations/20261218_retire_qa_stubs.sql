-- 2026-12 초 권한 QA용으로 만들었다가 닫아 둔 빈 함수 4개 정리.
-- 모두 `select false`만 돌려주는 자리표시 함수이고, 같은 QA용 엣지 함수(410 응답)도 함께 삭제한다.
-- 저장소·엣지 함수 어디에서도 호출하지 않는다 (2026-12-18 확인).
drop function if exists public.she_v24_claim_browser_load_qa(text);
drop function if exists public.she_v24_claim_browser_retest_qa(text);
drop function if exists public.she_v24_claim_final_permission_qa(text);
drop function if exists public.she_v24_claim_isolated_qa(text);

-- 되돌리기 (필요할 때만):
-- create or replace function public.she_v24_claim_isolated_qa(p_run_id text) returns boolean
--   language sql stable set search_path to '' as $f$ select false $f$;
-- revoke all on function public.she_v24_claim_isolated_qa(text) from public, anon, authenticated;
-- grant execute on function public.she_v24_claim_isolated_qa(text) to service_role;
-- (browser_load_qa, browser_retest_qa, final_permission_qa 도 같은 모양. 원문: supabase/live-snapshot/20261216_functions_missing_from_repo.sql)

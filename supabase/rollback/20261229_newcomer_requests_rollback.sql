-- 신규자 교육 신청을 통째로 없앤다. 아직 처리하지 않은 신청도 함께 지워지므로 먼저 담당자 화면에서 확인한다.
-- 이미 연명부에 등록된 사람은 그대로 남는다 (uid가 nc-로 시작). 순서는 docs/operations/NEWCOMER_REMOVE.md.
drop function if exists public.she_newcomer_api(uuid,text,text,jsonb);
drop function if exists public.she_newcomer_public(text,text,text,text,text,jsonb);
drop function if exists public.she_newcomer_purge();
drop table if exists public.she_v24_newcomer_people,public.she_v24_newcomer_batches,public.she_v24_newcomer_links;

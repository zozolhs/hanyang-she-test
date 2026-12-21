-- =====================================================================
-- Functions: make the migrations folder match production.
-- Taken read-only from Supabase project ahmqthuympannqsrszvv on 2026-12-21, after
-- 20261221_roster_rows. Nothing in it changes production: every CREATE OR REPLACE
-- below is byte-identical to the live definition and the grants reproduce the live
-- proacl, so applying it is a no-op.
--
-- Why: rebuilding the functions from supabase/migrations alone (in the order production
-- applied them, then compared with md5(pg_get_functiondef) and proacl of all 133
-- non-extension functions in production) gave 73 identical, and
--   * 41 missing: defined only in the loose files supabase/*.sql (performance, statistics,
--     roster-delta-v2, education-history-index, special-attendance-form, regular-education-link,
--     scale-read-optimization), or only in production (she_admin_set_access, she_my_access,
--     she_v23_*, she_v24_can_access, she_v24_my_access, she_v24_cas_patch_store 7-arg,
--     she_v24_confirm_education_details{,_v2}, she_v24_roster_stage_v2, she_v24_statistics ...);
--   * 13 different: production carries later versions than the repo text
--     (she_v24_allow_login, she_v24_cas_update_store, she_v24_commit_safety_import/snapshot,
--     she_v24_confirm_education, she_v24_delete_safety_document), and the 20261221
--     migrations were applied with the comments inside function bodies removed
--     (roster_rows: prune_store_history, roster_commit_v2 x2, roster_apply_ops, roster_write;
--     store_history_compact: compact_store_history, history_diff). Logic is identical; only
--     the stored text differs, so the md5 differed;
--   * she_v24_read_store_delta: production has the 20261217_delta_no_temp version (applied after
--     20261217_history_base_lookup), but in file-name order history_base_lookup runs last;
--     repeated here so that both orders end with production's text;
--   * 6 more with the right body but grants the repo never set (a rebuild would leave them
--     executable by anon/authenticated; production allows service_role only).
-- With this file, 20261218120000_baseline_functions_not_in_repo.sql and the migrations
-- before it, all 133 functions rebuild with production's md5 and proacl.
--
-- Each block is pg_get_functiondef() output byte for byte (some bodies keep CRLF line
-- endings; .gitattributes marks this file -text), followed by its privileges.
-- Verify against production:
--   python3 scripts/verify-live-snapshot.py supabase/migrations/20261221_sync_functions_with_prod.sql
--   (--expected prod.tsv with the md5 query described in that script; tests/db-baseline-functions.mjs
--   checks the recorded md5s offline)
-- Tables, views and triggers are out of scope (they are not rebuilt from this folder either).
-- =====================================================================
set check_function_bodies = off;

-- BEGIN she_admin_set_access(uuid,text,text,jsonb) md5=7dd6e868b0171efd02451c3d9cca3d7d
CREATE OR REPLACE FUNCTION public.she_admin_set_access(p_user_id uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '최고관리자 전용' USING ERRCODE='42501'; END IF;
 IF p_user_id IS NULL OR p_user_id = (select auth.uid()) OR p_role NOT IN ('worker','admin')
    OR p_status NOT IN ('pending','approved','blocked','rejected')
    OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION '잘못된 권한 변경 요청' USING ERRCODE='22023'; END IF;
 UPDATE public.she_profiles SET
   role=p_role,status=p_status,
   permissions=jsonb_build_object(
      'safety',p_role='admin' AND p_permissions->>'safety'='true',
      'health',p_role='admin' AND p_permissions->>'health'='true',
      'roster',p_role='admin' AND p_permissions->>'roster'='true',
      'education',p_role='admin' AND p_permissions->>'education'='true'),
   updated_at=now()
 WHERE user_id=p_user_id AND role <> 'super_admin';
 IF NOT FOUND THEN RAISE EXCEPTION '대상 계정 없음 또는 최고관리자 계정 보호됨' USING ERRCODE='P0002'; END IF;
END;
$function$
;
revoke all on function public.she_admin_set_access(uuid,text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_admin_set_access(uuid,text,text,jsonb) to service_role;
-- END she_admin_set_access(uuid,text,text,jsonb)

-- BEGIN she_confirm_education_v2(text,text,jsonb) md5=e38544f3ae6c7df452fc94d2e08b954e
CREATE OR REPLACE FUNCTION public.she_confirm_education_v2(p_event_id text, p_expected_updated_at text, p_attendance jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인 필요' USING ERRCODE='42501'; END IF;
  SELECT to_jsonb(public.she_v24_my_access()) INTO v_access;
  IF COALESCE(v_access->>'status','') <> 'approved'
     OR COALESCE((v_access->>'maintenance')::boolean,false) AND v_access->>'role' <> 'super_admin'
     OR NOT (v_access->>'role'='super_admin' OR
        (v_access->>'role'='admin' AND COALESCE((v_access->'permissions'->>'education')::boolean,false)
        AND (COALESCE(auth.jwt()->>'she_id_auth','') <> '1'
          OR COALESCE((v_access->'permissions'->>'education_write')::boolean,false))))
  THEN RAISE EXCEPTION 'EDUCATION 권한 없음' USING ERRCODE='42501'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := COALESCE(p_attendance->>v_key,'attended');
    IF v_state NOT IN ('attended','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태: %',v_state; END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    IF v_state <> 'attended' THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_hours;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;

    -- Sync only the latest attended regular-education date to the roster.
    IF COALESCE(v_event->>'category','') = 'regular' AND COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
      v_field_value := btrim(COALESCE(v_worker->>'eduRegular',''));
      IF v_field_value <> '' AND v_field_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION '기존 정기교육 날짜 형식 오류 (%): %', v_key, v_field_value;
      END IF;
      IF v_field_value = '' THEN
        v_workers := jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_event_date::text),true);
      ELSE
        BEGIN
          v_current_date := v_field_value::date;
        EXCEPTION WHEN datetime_field_overflow THEN
          RAISE EXCEPTION '기존 정기교육 날짜값 오류 (%): %', v_key, v_field_value;
        END;
        IF v_event_date > v_current_date THEN
          v_workers := jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_event_date::text),true);
        END IF;
      END IF;
    END IF;
    v_confirmed:=v_confirmed||to_jsonb(v_key);
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',auth.uid(),
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
revoke all on function public.she_confirm_education_v2(text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_confirm_education_v2(text,text,jsonb) to service_role;
-- END she_confirm_education_v2(text,text,jsonb)

-- BEGIN she_education_roster() md5=56727e231a477be7e21a89166dd85e3a
CREATE OR REPLACE FUNCTION public.she_education_roster()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT she_private.active_user('education') THEN RAISE EXCEPTION '교육 권한 없음' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'uid',w->>'uid','workerNo',w->>'workerNo','name',w->>'name',
   'company',w->>'company','job',w->>'job','process',w->>'process',
   'resignDate',w->>'resignDate',
   'eduCommon',w->>'eduCommon','edu13ho',w->>'edu13ho','edu38ho',w->>'edu38ho',
   'edu4ho',w->>'edu4ho','edu35ho',w->>'edu35ho','eduMsds',w->>'eduMsds',
   'eduCrane',w->>'eduCrane','edu2ho',w->>'edu2ho'
 )),'[]'::jsonb) INTO result
 FROM public.hanyang_safety_store s
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(to_jsonb(s.items),'[]'::jsonb)) AS w
 WHERE s.id='main_v1_roster_master';
 RETURN result;
END;
$function$
;
revoke all on function public.she_education_roster() from public, anon, authenticated, service_role;
grant execute on function public.she_education_roster() to service_role;
-- END she_education_roster()

-- BEGIN she_education_roster_v2() md5=0923ac243757b0d89ab256af12191948
CREATE OR REPLACE FUNCTION public.she_education_roster_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE items jsonb; output jsonb;
BEGIN
 IF NOT public.she_v24_can_access('education',false) THEN RAISE EXCEPTION '교육 연명부 조회 권한 없음' USING ERRCODE='42501'; END IF;
 SELECT coalesce(s.items::jsonb,'[]'::jsonb) INTO items FROM public.hanyang_safety_store s WHERE s.id='main_v1_roster_master';
 IF items IS NULL THEN RETURN '[]'::jsonb; END IF;
 IF jsonb_typeof(items)<>'array' THEN RAISE EXCEPTION '연명부 데이터 오류'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
 'workerNo',w->>'workerNo','uid',coalesce(w->>'uid',w->>'_uid',w->>'id'),
 'name',w->>'name','birth',w->>'birth','company',w->>'company','job',w->>'job',
 'resignDate',w->>'resignDate','samsungStartDate',w->>'samsungStartDate',
 'eduCommon',w->>'eduCommon','edu13ho',w->>'edu13ho','edu38ho',w->>'edu38ho',
 'edu4ho',w->>'edu4ho','edu35ho',w->>'edu35ho','eduClosed',w->>'eduClosed',
 'eduMsds',w->>'eduMsds','edu2ho',w->>'edu2ho','eduCrane',w->>'eduCrane'
 ) ORDER BY ord),'[]'::jsonb) INTO output
 FROM jsonb_array_elements(items) WITH ORDINALITY AS z(w,ord);
 RETURN output;
END $function$
;
revoke all on function public.she_education_roster_v2() from public, anon, authenticated, service_role;
grant execute on function public.she_education_roster_v2() to service_role;
-- END she_education_roster_v2()

-- BEGIN she_list_users() md5=6fc0eb9719470f3362a14b4d60b7dca3
CREATE OR REPLACE FUNCTION public.she_list_users()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '권한 없음' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.user_id,'name',p.display_name,
    'department',p.department,'role',p.role,'status',p.status,
    'permissions',p.permissions,'created_at',p.created_at) ORDER BY p.created_at DESC),'[]'::jsonb)
 INTO result FROM public.she_profiles p;
 RETURN result;
END;
$function$
;
revoke all on function public.she_list_users() from public, anon, authenticated, service_role;
grant execute on function public.she_list_users() to service_role;
-- END she_list_users()

-- BEGIN she_my_access() md5=1f666e66be9df94c0ab457a954f6d25e
CREATE OR REPLACE FUNCTION public.she_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.she_profiles%ROWTYPE; m boolean;
BEGIN
  IF (select auth.uid()) IS NULL THEN RAISE EXCEPTION '로그인 필요' USING ERRCODE='28000'; END IF;
  SELECT * INTO p FROM public.she_profiles WHERE user_id = (select auth.uid());
  SELECT maintenance_mode INTO m FROM public.she_settings WHERE singleton;
  IF NOT FOUND THEN m := false; END IF;
  IF p.user_id IS NULL THEN
    RETURN jsonb_build_object('authenticated',true,'status','pending','role','worker','maintenance',coalesce(m,false));
  END IF;
  RETURN jsonb_build_object('authenticated',true,'id',p.user_id,'name',p.display_name,
    'department',p.department,'role',p.role,'status',p.status,
    'permissions',p.permissions,'maintenance',coalesce(m,false));
END;
$function$
;
revoke all on function public.she_my_access() from public, anon, authenticated, service_role;
grant execute on function public.she_my_access() to service_role;
-- END she_my_access()

-- BEGIN she_perf_allow(uuid,text,boolean) md5=ce38c1329d3ab6e3043b418781c2f7d6
CREATE OR REPLACE FUNCTION public.she_perf_allow(p_actor uuid, p_scope text, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT a.status='approved' AND (a.role='super_admin' OR (a.role IN ('admin','viewer_admin') AND NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE) AND a.permissions->p_scope='true'::jsonb AND (NOT p_write OR (a.role='admin' AND a.permissions->(p_scope||'_write')='true'::jsonb)))) FROM public.she_v24_accounts a WHERE a.id=p_actor),false)
$function$
;
revoke all on function public.she_perf_allow(uuid,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_allow(uuid,text,boolean) to service_role;
-- END she_perf_allow(uuid,text,boolean)

-- BEGIN she_perf_api(uuid,text,jsonb) md5=54acf9f075df0cb3fc8e3c3c71012ab2
CREATE OR REPLACE FUNCTION public.she_perf_api(p_actor uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%rowtype; c public.she_v24_accidents%rowtype; p public.she_v24_penalties%rowtype; h public.she_v24_penalty_holds%rowtype;
 k text; term text; filter text; st text; lev text; note text; typ text; place text; d date; nx date; w jsonb; result jsonb; req uuid; target uuid; off integer; rev bigint; can_a boolean; can_p boolean; can_r boolean; wr_a boolean; wr_p boolean; today date=public.she_perf_today();
BEGIN
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR a.status<>'approved' THEN RETURN jsonb_build_object('code',403); END IF;
 can_a=public.she_perf_allow(p_actor,'accident',false);can_p=public.she_perf_allow(p_actor,'penalty',false);can_r=public.she_perf_allow(p_actor,'roster',false);
 wr_a=public.she_perf_allow(p_actor,'accident',true);wr_p=public.she_perf_allow(p_actor,'penalty',true);
 IF p_action='candidates' THEN
  IF NOT (wr_a OR wr_p OR public.she_perf_allow(p_actor,'nonconformity',true)) THEN RETURN jsonb_build_object('code',403); END IF;
  term=lower(public.she_perf_text(p_data,'search',100,false));
  IF length(term)<2 THEN RETURN jsonb_build_object('code',200,'workers','[]'::jsonb); END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (
   SELECT v.key,x->>'name' name,coalesce(x->>'workerNo','') worker_no,coalesce(x->>'company','') company,coalesce(x->>'process','') trade,btrim(coalesce(x->>'resignDate',''))<>'' resigned
   FROM (SELECT x,public.she_perf_worker_key(x) key,count(*) over (partition by public.she_perf_worker_key(x)) duplicate_count FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master') v
   WHERE v.key IS NOT NULL AND v.duplicate_count=1 AND btrim(coalesce(x->>'name',''))<>'' AND strpos(lower(concat_ws(' ',x->>'name',x->>'workerNo',x->>'company')),term)>0
   ORDER BY x->>'name',x->>'workerNo' LIMIT 50) q;
  RETURN jsonb_build_object('code',200,'workers',result);
 END IF;
 IF p_action='worker_history' THEN
  IF NOT can_r OR NOT(can_a OR can_p) THEN RETURN jsonb_build_object('code',403); END IF;
  k=public.she_perf_text(p_data,'worker_key',180);IF public.she_perf_worker(k) IS NULL THEN RETURN jsonb_build_object('code',404); END IF;
  result=jsonb_build_object('code',200,'accident_allowed',can_a,'penalty_allowed',can_p);
  IF can_a THEN result=result||jsonb_build_object('accidents',(SELECT coalesce(jsonb_agg(q ORDER BY occurred_on DESC,id),'[]'::jsonb) FROM (SELECT id,occurred_on,circumstance FROM public.she_v24_accidents WHERE worker_key=k AND deleted_at IS NULL ORDER BY occurred_on DESC,id LIMIT 200)q)); END IF;
  IF can_p THEN result=result||jsonb_build_object('penalties',public.she_perf_penalty_rows(k,wr_p,true),'held',coalesce((SELECT active FROM public.she_v24_penalty_holds WHERE worker_key=k),false)); END IF;
  RETURN result;
 END IF;
 IF p_action IN ('accident_list','penalty_list') THEN
  IF (p_action='accident_list' AND NOT can_a) OR (p_action='penalty_list' AND NOT can_p) THEN RETURN jsonb_build_object('code',403); END IF;
  term=lower(public.she_perf_text(p_data,'search',100,false));filter=public.she_perf_text(p_data,'filter',30,false);off=coalesce((p_data->>'offset')::integer,0);
  IF off<0 OR off>100000 THEN RETURN jsonb_build_object('code',400);END IF;
  IF p_action='accident_list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT id,worker_key,worker_name,worker_no,company,trade,occurred_on,accident_type,status,next_action,revision FROM public.she_v24_accidents WHERE deleted_at IS NULL AND (filter='' OR filter='all' OR (filter='active' AND status<>'closed') OR status=filter OR (filter='overdue' AND status<>'closed' AND next_action<today)) AND strpos(lower(concat_ws(' ',worker_name,worker_no,company)),term)>0 ORDER BY occurred_on DESC,id LIMIT 31 OFFSET off) q;
  ELSE
   WITH names AS (
    SELECT DISTINCT ON(worker_key) worker_key,worker_name,worker_no,company FROM (
      SELECT worker_key,worker_name,worker_no,company,updated_at dt FROM public.she_v24_penalties WHERE archived_at IS NULL
      UNION ALL SELECT worker_key,worker_name,worker_no,company,designated_at FROM public.she_v24_penalty_holds WHERE active
    )n ORDER BY worker_key,dt DESC
   ), summary AS (
    SELECT n.*,coalesce(ho.active,false) held,max(pe.issued_on) FILTER(WHERE pe.level='1OUT' AND NOT pe.source_cancelled) last1,
     max(pe.issued_on) FILTER(WHERE pe.level='2OUT' AND NOT pe.source_cancelled) last2,
     bool_or(pe.level='1OUT' AND NOT pe.source_cancelled AND (public.she_perf_penalty_expiry(pe) IS NULL OR public.she_perf_penalty_expiry(pe)>today)) has1,
     bool_or(pe.level='2OUT' AND NOT pe.source_cancelled AND pe.issued_on+60>today) has2,
     bool_or(NOT coalesce(ho.active,false) AND public.she_perf_penalty_expiry(pe)<=today) has_expired
    FROM names n LEFT JOIN public.she_v24_penalties pe ON pe.worker_key=n.worker_key AND pe.archived_at IS NULL LEFT JOIN public.she_v24_penalty_holds ho ON ho.worker_key=n.worker_key
    WHERE strpos(lower(concat_ws(' ',n.worker_name,n.worker_no,n.company)),term)>0 GROUP BY n.worker_key,n.worker_name,n.worker_no,n.company,ho.active
   )
   SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT * FROM summary WHERE filter IN ('','all') OR (filter='hold' AND held) OR (filter='1OUT' AND has1) OR (filter='2OUT' AND has2) OR (filter='expired' AND has_expired) ORDER BY held DESC,coalesce(last2,last1) DESC NULLS LAST,worker_key LIMIT 31 OFFSET off)q;
  END IF;
  RETURN jsonb_build_object('code',200,'rows',result,'writable',CASE WHEN p_action='accident_list' THEN wr_a ELSE wr_p END);
 END IF;
 IF p_action='accident_detail' THEN
  IF NOT can_a THEN RETURN jsonb_build_object('code',403);END IF;
  SELECT * INTO c FROM public.she_v24_accidents WHERE id=(p_data->>'id')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
  off=coalesce((p_data->>'offset')::integer,0);IF off<0 OR off>100000 THEN RETURN jsonb_build_object('code',400);END IF;
  RETURN jsonb_build_object('code',200,'record',to_jsonb(c)-'request_id'-'created_by','actions',(SELECT coalesce(jsonb_agg(q),'[]'::jsonb) FROM(SELECT ac.action_on,ac.status,ac.note,ac.next_action,ac.actor_name,ac.created_at FROM public.she_v24_accident_actions ac WHERE ac.accident_id=c.id ORDER BY ac.created_at DESC,ac.id LIMIT 31 OFFSET off)q),'writable',wr_a);
 END IF;
 IF p_action='penalty_detail' THEN
  IF NOT can_p THEN RETURN jsonb_build_object('code',403);END IF;
  k=public.she_perf_text(p_data,'worker_key',180);
  RETURN jsonb_build_object('code',200,'penalties',public.she_perf_penalty_rows(k,wr_p),'hold',(SELECT to_jsonb(hh)-'resolved_by' FROM public.she_v24_penalty_holds hh WHERE worker_key=k),'audit',(SELECT coalesce(jsonb_agg(q),'[]'::jsonb) FROM(SELECT au.event_type,au.note,au.actor_name,au.created_at FROM public.she_v24_penalty_audit au WHERE au.worker_key=k ORDER BY au.created_at DESC LIMIT 50)q),'writable',wr_p);
 END IF;
 IF p_action IN ('accident_create','accident_action','accident_correct','accident_delete') THEN
  IF NOT wr_a THEN RETURN jsonb_build_object('code',403);END IF;
  req=(p_data->>'request_id')::uuid;
  IF req IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(req::text,70412));
  IF p_action='accident_create' THEN
   SELECT * INTO c FROM public.she_v24_accidents WHERE request_id=req;
   IF FOUND THEN RETURN jsonb_build_object('code',CASE WHEN c.created_by=p_actor THEN 200 ELSE 409 END,'id',c.id);END IF;
   k=public.she_perf_text(p_data,'worker_key',180);w=public.she_perf_worker(k);IF w IS NULL THEN RETURN jsonb_build_object('code',400,'error','근로자 식별값 확인 필요');END IF;
   d=public.she_perf_date(p_data,'occurred_on');nx=public.she_perf_date(p_data,'next_action');typ=public.she_perf_text(p_data,'accident_type',80);place=public.she_perf_text(p_data,'location',200,false);note=public.she_perf_text(p_data,'circumstance',5000);
   IF d>today OR nx<d THEN RETURN jsonb_build_object('code',400,'error','발생일 및 조치일 확인');END IF;
   INSERT INTO public.she_v24_accidents(request_id,worker_key,worker_name,worker_no,company,trade,occurred_on,accident_type,location,circumstance,status,next_action,created_by) VALUES(req,k,w->>'name',w->>'worker_no',w->>'company',w->>'trade',d,typ,place,note,'registered',nx,p_actor) RETURNING * INTO c;
   note=public.she_perf_text(p_data,'note',5000,false);IF note='' THEN note='최초 사고 등록';END IF;st='registered';
  ELSE
   target=(p_data->>'id')::uuid;
   IF EXISTS(SELECT 1 FROM public.she_v24_accident_actions WHERE request_id=req AND accident_id=target AND actor_id=p_actor) THEN RETURN jsonb_build_object('code',200,'id',target);END IF;
   SELECT * INTO c FROM public.she_v24_accidents WHERE id=target AND deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
   rev=(p_data->>'revision')::bigint;IF rev IS DISTINCT FROM c.revision THEN RETURN jsonb_build_object('code',409);END IF;
   note=public.she_perf_text(p_data,'note',5000);nx=c.next_action;
   IF p_action='accident_action' THEN
    IF c.status='closed' THEN RETURN jsonb_build_object('code',409,'error','종결된 사고입니다.');END IF;
    st=public.she_perf_text(p_data,'status',30);IF st NOT IN ('action','tracking','closed') THEN RETURN jsonb_build_object('code',400);END IF;
    nx=CASE WHEN st='closed' THEN NULL ELSE public.she_perf_date(p_data,'next_action') END;
    IF nx<today THEN RETURN jsonb_build_object('code',400,'error','다음 조치 예정일 확인');END IF;
    UPDATE public.she_v24_accidents SET status=st,next_action=nx,updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;
   ELSIF p_action='accident_correct' THEN
    d=public.she_perf_date(p_data,'occurred_on');IF d>today OR (c.next_action IS NOT NULL AND c.next_action<d) THEN RETURN jsonb_build_object('code',400);END IF;
    typ=public.she_perf_text(p_data,'accident_type',80);place=public.she_perf_text(p_data,'location',200,false);
    note='기존 발생일: '||c.occurred_on||' / 유형: '||c.accident_type||' / 장소: '||c.location||' / 경위: '||left(c.circumstance,1500)||E'\n정정 사유: '||left(note,2500);
    UPDATE public.she_v24_accidents SET occurred_on=d,accident_type=typ,location=place,circumstance=public.she_perf_text(p_data,'circumstance',5000),updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;st='corrected';
   ELSE UPDATE public.she_v24_accidents SET deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;st='deleted'; END IF;
  END IF;
  INSERT INTO public.she_v24_accident_actions(request_id,accident_id,action_on,status,note,next_action,actor_id,actor_name) VALUES(req,c.id,today,st,note,nx,p_actor,a.display_name);
  RETURN jsonb_build_object('code',200,'id',c.id);
 END IF;
 IF p_action IN ('penalty_create','penalty_correct','penalty_archive','penalty_release') THEN
  IF NOT wr_p THEN RETURN jsonb_build_object('code',403);END IF;
  PERFORM pg_advisory_xact_lock(7041202604);
  IF p_action='penalty_release' THEN
   k=public.she_perf_text(p_data,'worker_key',180);note=public.she_perf_text(p_data,'note',5000);
   UPDATE public.she_v24_penalty_holds SET active=false,resolved_at=clock_timestamp(),resolved_by=p_actor,resolution=note WHERE worker_key=k AND active RETURNING * INTO h;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',409);END IF;
   INSERT INTO public.she_v24_penalty_audit(worker_key,event_type,actor_id,actor_name,note) VALUES(k,'release',p_actor,a.display_name,note);
   RETURN jsonb_build_object('code',200);
  END IF;
  IF p_action='penalty_create' THEN
   req=(p_data->>'request_id')::uuid;IF req IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
   SELECT * INTO p FROM public.she_v24_penalties WHERE request_id=req;
   IF FOUND THEN RETURN jsonb_build_object('code',CASE WHEN p.created_by=p_actor THEN 200 ELSE 409 END,'id',p.id);END IF;
   k=public.she_perf_text(p_data,'worker_key',180);w=public.she_perf_worker(k);IF w IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
   lev=public.she_perf_text(p_data,'level',4);d=public.she_perf_date(p_data,'issued_on');note=public.she_perf_text(p_data,'reason',5000);
   IF lev NOT IN ('1OUT','2OUT') OR d>today THEN RETURN jsonb_build_object('code',400);END IF;
   INSERT INTO public.she_v24_penalties(request_id,worker_key,worker_name,worker_no,company,level,issued_on,reason,created_by) VALUES(req,k,w->>'name',w->>'worker_no',w->>'company',lev,d,note,p_actor) RETURNING * INTO p;
   PERFORM public.she_perf_latch(p.id,p_actor);
  ELSE
   target=(p_data->>'id')::uuid;SELECT * INTO p FROM public.she_v24_penalties WHERE id=target AND archived_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
   IF p_action='penalty_archive' THEN
    IF EXISTS(SELECT 1 FROM public.she_v24_penalty_holds WHERE worker_key=p.worker_key AND active) OR public.she_perf_penalty_expiry(p) IS NULL OR public.she_perf_penalty_expiry(p)>today THEN RETURN jsonb_build_object('code',409,'error','60일 경과 및 지속관리 해제된 이력만 삭제 가능');END IF;
    UPDATE public.she_v24_penalties SET archived_at=clock_timestamp(),archived_by=p_actor,revision=revision+1 WHERE id=p.id;
    INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,actor_name,note) VALUES(p.worker_key,p.id,'archive',p_actor,a.display_name,'60일 경과 이력 삭제');
   ELSE
    IF p.source_id IS NOT NULL OR (p_data->>'revision')::bigint IS DISTINCT FROM p.revision THEN RETURN jsonb_build_object('code',409,'error','원본 부적합 또는 최신 이력에서 수정하세요.');END IF;
    lev=public.she_perf_text(p_data,'level',4);d=public.she_perf_date(p_data,'issued_on');note=public.she_perf_text(p_data,'reason',5000);
    IF lev NOT IN ('1OUT','2OUT') OR d>today THEN RETURN jsonb_build_object('code',400);END IF;
    INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,actor_name,note) VALUES(p.worker_key,p.id,'correction',p_actor,a.display_name,p.level||' '||p.issued_on||' / '||left(p.reason,2000)||E'\n정정: '||public.she_perf_text(p_data,'note',2000));
    UPDATE public.she_v24_penalties SET level=lev,issued_on=d,reason=note,updated_at=clock_timestamp(),revision=revision+1 WHERE id=p.id;
    IF p.level IS DISTINCT FROM lev OR p.issued_on IS DISTINCT FROM d THEN PERFORM public.she_perf_latch(p.id,p_actor);END IF;
   END IF;
  END IF;
  RETURN jsonb_build_object('code',200,'id',p.id);
 END IF;
 RETURN jsonb_build_object('code',400);
END $function$
;
revoke all on function public.she_perf_api(uuid,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_api(uuid,text,jsonb) to service_role;
-- END she_perf_api(uuid,text,jsonb)

-- BEGIN she_perf_date(jsonb,text,boolean) md5=b5d9390b21ee5c29511f40fdea7393cb
CREATE OR REPLACE FUNCTION public.she_perf_date(x jsonb, k text, required boolean DEFAULT true)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE v text; d date;
BEGIN v=public.she_perf_text(x,k,10,required);IF v='' THEN RETURN NULL;END IF;
 IF v!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '날짜 형식 오류'; END IF;
 d=v::date;IF to_char(d,'YYYY-MM-DD')<>v THEN RAISE EXCEPTION '날짜 오류'; END IF; RETURN d;
END $function$
;
revoke all on function public.she_perf_date(jsonb,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_date(jsonb,text,boolean) to service_role;
-- END she_perf_date(jsonb,text,boolean)

-- BEGIN she_perf_latch(uuid,uuid) md5=9e85c1b6e5fc7b64fb4eeee86a33c719
CREATE OR REPLACE FUNCTION public.she_perf_latch(p_id uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE p public.she_v24_penalties%rowtype; changed integer;
BEGIN
 PERFORM pg_advisory_xact_lock(7041202604);
 SELECT * INTO p FROM public.she_v24_penalties WHERE id=p_id;
 IF NOT FOUND OR p.level<>'2OUT' OR p.source_cancelled OR p.archived_at IS NOT NULL THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_penalties q WHERE q.worker_key=p.worker_key AND q.id<>p.id AND q.level='2OUT' AND q.archived_at IS NULL AND NOT q.source_cancelled AND abs(q.issued_on-p.issued_on)<60) THEN RETURN; END IF;
 INSERT INTO public.she_v24_penalty_holds AS h(worker_key,worker_name,worker_no,company,active,designated_at)
 VALUES(p.worker_key,p.worker_name,p.worker_no,p.company,true,clock_timestamp())
 ON CONFLICT(worker_key) DO UPDATE SET worker_name=excluded.worker_name,worker_no=excluded.worker_no,company=excluded.company,active=true,designated_at=excluded.designated_at,resolved_at=NULL,resolved_by=NULL,resolution=NULL WHERE NOT h.active;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed>0 THEN INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,note) VALUES(p.worker_key,p.id,'hold',p_actor,'60일 이내 2OUT 2회 이상'); END IF;
END $function$
;
revoke all on function public.she_perf_latch(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_latch(uuid,uuid) to service_role;
-- END she_perf_latch(uuid,uuid)

-- BEGIN she_perf_nc_before() md5=978de42be0cd0f45ea4f941748896c83
CREATE OR REPLACE FUNCTION public.she_perf_nc_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE w jsonb; n integer; k text;
BEGIN
 IF NEW.penalty NOT IN ('1OUT','2OUT') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND (NEW.penalty,NEW.worker_key,NEW.company,NEW.violator) IS NOT DISTINCT FROM (OLD.penalty,OLD.worker_key,OLD.company,OLD.violator) THEN RETURN NEW; END IF;
 IF coalesce(NEW.worker_key,'')='' THEN
  SELECT count(*),min(public.she_perf_worker_key(x)) INTO n,k FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND btrim(x->>'name')=btrim(NEW.violator) AND btrim(x->>'company')=btrim(NEW.company) AND public.she_perf_worker_key(x) IS NOT NULL;
  IF n<>1 THEN RAISE EXCEPTION '패널티 대상 근로자 고유번호 확인 필요'; END IF;
  NEW.worker_key=k;
 END IF;
 w=public.she_perf_worker(NEW.worker_key);
 IF w IS NULL OR btrim(w->>'name')<>btrim(NEW.violator) OR btrim(w->>'company')<>btrim(NEW.company) THEN RAISE EXCEPTION '패널티 대상 근로자 및 업체 확인 필요'; END IF;
 RETURN NEW;
END $function$
;
revoke all on function public.she_perf_nc_before() from public, anon, authenticated, service_role;
grant execute on function public.she_perf_nc_before() to service_role;
-- END she_perf_nc_before()

-- BEGIN she_perf_nc_sync() md5=8adf591bc6553f83bdd4a1afaedcd9fd
CREATE OR REPLACE FUNCTION public.she_perf_nc_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE p public.she_v24_penalties%rowtype; w jsonb; v_id uuid; v_changed boolean;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.penalty,NEW.worker_key,NEW.registered_date,NEW.content,NEW.violator,NEW.company) IS NOT DISTINCT FROM (OLD.penalty,OLD.worker_key,OLD.registered_date,OLD.content,OLD.violator,OLD.company) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' OR NEW.penalty NOT IN ('1OUT','2OUT') THEN
  IF TG_OP='DELETE' THEN v_id=OLD.id; ELSE v_id=NEW.id; END IF;
  PERFORM pg_advisory_xact_lock(7041202604);
  UPDATE public.she_v24_penalties SET source_cancelled=true,updated_at=clock_timestamp(),revision=revision+1 WHERE source_id=v_id AND NOT source_cancelled AND archived_at IS NULL RETURNING * INTO p;
  IF FOUND THEN INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,note) VALUES(p.worker_key,p.id,'source_cancelled','원본 부적합 취소 또는 삭제 · 이력 보존'); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(7041202604);
 SELECT * INTO p FROM public.she_v24_penalties WHERE source_id=NEW.id;
 IF FOUND AND p.archived_at IS NOT NULL THEN RETURN NEW; END IF;
 -- Don't silently transfer an existing disciplinary record to another worker.
 IF FOUND AND p.worker_key IS DISTINCT FROM NEW.worker_key THEN RAISE EXCEPTION '연동된 패널티 근로자는 변경할 수 없습니다. 원본 정정 절차 필요'; END IF;
 v_changed=NOT FOUND OR p.level IS DISTINCT FROM NEW.penalty OR p.issued_on IS DISTINCT FROM NEW.registered_date OR p.source_cancelled;
 w=public.she_perf_worker(NEW.worker_key);
 IF w IS NULL THEN
  IF p.id IS NOT NULL THEN w=jsonb_build_object('name',p.worker_name,'worker_no',p.worker_no,'company',p.company); ELSE RAISE EXCEPTION '연명부 근로자 확인 필요'; END IF;
 END IF;
 INSERT INTO public.she_v24_penalties AS q(source_id,worker_key,worker_name,worker_no,company,level,issued_on,reason,created_by)
 VALUES(NEW.id,NEW.worker_key,w->>'name',w->>'worker_no',w->>'company',NEW.penalty,NEW.registered_date,NEW.content,NEW.created_by)
 ON CONFLICT(source_id) DO UPDATE SET level=excluded.level,issued_on=excluded.issued_on,reason=excluded.reason,source_cancelled=false,updated_at=clock_timestamp(),revision=q.revision+1
 WHERE q.archived_at IS NULL RETURNING id INTO v_id;
 IF v_changed AND v_id IS NOT NULL THEN PERFORM public.she_perf_latch(v_id,NEW.created_by); END IF;
 RETURN NEW;
END $function$
;
revoke all on function public.she_perf_nc_sync() from public, anon, authenticated, service_role;
grant execute on function public.she_perf_nc_sync() to service_role;
-- END she_perf_nc_sync()

-- BEGIN she_perf_penalty_expiry(she_v24_penalties) md5=e7c73a470b22789ce8742ab29e02f728
CREATE OR REPLACE FUNCTION public.she_perf_penalty_expiry(p she_v24_penalties)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN p.level='2OUT' THEN p.issued_on+60 ELSE
 (SELECT min(q.issued_on)+60 FROM public.she_v24_penalties q WHERE q.worker_key=p.worker_key AND q.level='2OUT' AND NOT q.source_cancelled AND q.issued_on>=p.issued_on AND NOT EXISTS(SELECT 1 FROM public.she_v24_penalties n WHERE n.worker_key=p.worker_key AND n.level='1OUT' AND NOT n.source_cancelled AND n.issued_on>p.issued_on AND n.issued_on<=q.issued_on)) END
$function$
;
revoke all on function public.she_perf_penalty_expiry(she_v24_penalties) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_penalty_expiry(she_v24_penalties) to service_role;
-- END she_perf_penalty_expiry(she_v24_penalties)

-- BEGIN she_perf_penalty_rows(text,boolean,boolean) md5=8ad46269a66b5a2e8fe5cb674e4a00ab
CREATE OR REPLACE FUNCTION public.she_perf_penalty_rows(k text, can_write boolean, compact boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce(jsonb_agg(r ORDER BY issued_on DESC,id),'[]'::jsonb) FROM (
 SELECT p.id,p.issued_on,CASE WHEN compact THEN jsonb_build_object('id',p.id,'level',p.level,'issued_on',p.issued_on,'reason',p.reason,'source_cancelled',p.source_cancelled)
 ELSE to_jsonb(p)-'request_id'-'created_by'-'archived_by'-'archived_at' END ||
 jsonb_build_object('expired_on',public.she_perf_penalty_expiry(p),'held',coalesce(h.active,false),
 'expired',NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false),
 'can_archive',can_write AND NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false)) r
 FROM public.she_v24_penalties p LEFT JOIN public.she_v24_penalty_holds h USING(worker_key)
 WHERE p.worker_key=k AND p.archived_at IS NULL ORDER BY p.issued_on DESC,p.id LIMIT 200
 ) q
$function$
;
revoke all on function public.she_perf_penalty_rows(text,boolean,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_penalty_rows(text,boolean,boolean) to service_role;
-- END she_perf_penalty_rows(text,boolean,boolean)

-- BEGIN she_perf_text(jsonb,text,integer,boolean) md5=e1f99697f9220a3a2f8e17f1e5220295
CREATE OR REPLACE FUNCTION public.she_perf_text(x jsonb, k text, maxlen integer, required boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE v text;
BEGIN
 IF x ? k AND jsonb_typeof(x->k)<>'string' THEN RAISE EXCEPTION '입력 형식 오류'; END IF;
 v=btrim(coalesce(x->>k,''));
 IF length(v)>maxlen OR (required AND v='') THEN RAISE EXCEPTION '필수 항목 또는 글자 수 확인'; END IF;
 RETURN v;
END $function$
;
revoke all on function public.she_perf_text(jsonb,text,integer,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_text(jsonb,text,integer,boolean) to service_role;
-- END she_perf_text(jsonb,text,integer,boolean)

-- BEGIN she_perf_today() md5=631bac70376f3c62d3b01ee2f1631b30
CREATE OR REPLACE FUNCTION public.she_perf_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ SELECT (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date $function$
;
revoke all on function public.she_perf_today() from public, anon, authenticated, service_role;
grant execute on function public.she_perf_today() to service_role;
-- END she_perf_today()

-- BEGIN she_perf_worker(text) md5=c2b4d8fdb53b4b1752cf0d6b4871ed5b
CREATE OR REPLACE FUNCTION public.she_perf_worker(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('key',p_key,'name',w->>'name','worker_no',coalesce(w->>'workerNo',''),'company',coalesce(w->>'company',''),'trade',coalesce(w->>'process',''),'resigned',btrim(coalesce(w->>'resignDate',''))<>'')))->0 ELSE NULL END
 FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) w
 WHERE s.id='main_v1_roster_master' AND public.she_perf_worker_key(w)=p_key AND btrim(coalesce(w->>'name',''))<>''
$function$
;
revoke all on function public.she_perf_worker(text) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_worker(text) to service_role;
-- END she_perf_worker(text)

-- BEGIN she_perf_worker_key(jsonb) md5=0a9ad919dc28c3300565272fa25fb04d
CREATE OR REPLACE FUNCTION public.she_perf_worker_key(w jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN btrim(coalesce(w->>'workerNo',''))<>'' THEN 'worker:'||btrim(w->>'workerNo')
 WHEN btrim(coalesce(w->>'uid',w->>'_uid',w->>'id',''))<>'' THEN 'uid:'||btrim(coalesce(w->>'uid',w->>'_uid',w->>'id','')) END
$function$
;
revoke all on function public.she_perf_worker_key(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_perf_worker_key(jsonb) to service_role;
-- END she_perf_worker_key(jsonb)

-- BEGIN she_set_maintenance(boolean) md5=1ec77bdfb6482cd850cbc38d26c23abf
CREATE OR REPLACE FUNCTION public.she_set_maintenance(p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '최고관리자 전용' USING ERRCODE='42501'; END IF;
 IF p_enabled IS NULL THEN RAISE EXCEPTION '잘못된 요청' USING ERRCODE='22023'; END IF;
 UPDATE public.she_settings SET maintenance_mode=p_enabled,updated_at=now(),updated_by=(select auth.uid())
 WHERE singleton=true;
END;
$function$
;
revoke all on function public.she_set_maintenance(boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_set_maintenance(boolean) to service_role;
-- END she_set_maintenance(boolean)

-- BEGIN she_v23_admin_set_access(uuid,text,text,jsonb) md5=d5a198e487957a5990918a6e46a4bbff
CREATE OR REPLACE FUNCTION public.she_v23_admin_set_access(p_user_id uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE current_user_role text; target_role text; k text; clean jsonb := '{}'::jsonb;
BEGIN
  SELECT role INTO current_user_role FROM public.she_profiles
   WHERE user_id=auth.uid() AND status='approved';
  IF current_user_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION '최고관리자만 권한을 변경할 수 있습니다.' USING ERRCODE='42501';
  END IF;
  IF p_user_id=auth.uid() THEN RAISE EXCEPTION '자신의 역할은 변경할 수 없습니다.'; END IF;
  SELECT role INTO target_role FROM public.she_profiles WHERE user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '가입 계정을 찾을 수 없습니다.'; END IF;
  IF target_role='super_admin' OR p_role='super_admin' THEN
    RAISE EXCEPTION '최고관리자 계정은 이 화면에서 생성·변경할 수 없습니다.';
  END IF;
  IF p_role NOT IN ('worker','admin','viewer_admin') THEN RAISE EXCEPTION '허용되지 않은 역할'; END IF;
  IF p_status NOT IN ('approved','pending','blocked','rejected') THEN RAISE EXCEPTION '허용되지 않은 계정 상태'; END IF;
  IF jsonb_typeof(p_permissions)<>'object' THEN RAISE EXCEPTION '권한 객체 형식 오류'; END IF;
  FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
    IF p_role='worker' THEN clean:=jsonb_set(clean,ARRAY[k],'false'::jsonb);
    ELSE
      IF p_permissions ? k AND jsonb_typeof(p_permissions->k)<>'boolean'
      THEN RAISE EXCEPTION '권한 값이 true/false가 아닙니다: %',k; END IF;
      clean:=jsonb_set(clean,ARRAY[k],to_jsonb(coalesce((p_permissions->>k)::boolean,false)));
    END IF;
  END LOOP;
  UPDATE public.she_profiles SET role=p_role,status=p_status,permissions=clean WHERE user_id=p_user_id;
END $function$
;
revoke all on function public.she_v23_admin_set_access(uuid,text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v23_admin_set_access(uuid,text,text,jsonb) to service_role;
-- END she_v23_admin_set_access(uuid,text,text,jsonb)

-- BEGIN she_v23_can_access(text,boolean) md5=b08a29e21349c152cf89a30d8e470487
CREATE OR REPLACE FUNCTION public.she_v23_can_access(p_module text, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.she_profiles%ROWTYPE; m boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT * INTO p FROM public.she_profiles WHERE user_id=auth.uid();
  IF NOT FOUND OR p.status<>'approved' THEN RETURN false; END IF;
  -- Existing maintenance-mode function is the authoritative setting.
  SELECT coalesce((to_jsonb(public.she_my_access())->>'maintenance')::boolean,false) INTO m;
  IF m AND p.role<>'super_admin' THEN RETURN false; END IF;
  IF p.role='super_admin' THEN RETURN true; END IF;
  IF p_module='safety_view' AND NOT p_write THEN RETURN true; END IF;
  IF p_module NOT IN ('safety','health','roster','education') THEN RETURN false; END IF;
  IF p_write THEN RETURN p.role='admin' AND COALESCE((p.permissions->>p_module)::boolean,false); END IF;
  RETURN p.role IN ('admin','viewer_admin') AND COALESCE((p.permissions->>p_module)::boolean,false);
END $function$
;
revoke all on function public.she_v23_can_access(text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_v23_can_access(text,boolean) to service_role;
-- END she_v23_can_access(text,boolean)

-- BEGIN she_v23_my_access() md5=cb2d3762e1eaa7dec06698101f184bde
CREATE OR REPLACE FUNCTION public.she_v23_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p jsonb; prior jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다.' USING ERRCODE='42501'; END IF;
  SELECT to_jsonb(x) INTO p FROM public.she_profiles AS x WHERE x.user_id=auth.uid();
  IF p IS NULL THEN RAISE EXCEPTION '가입 프로필 또는 관리자 승인이 없습니다.' USING ERRCODE='42501'; END IF;
  -- Legacy server settings retain the maintenance-mode flag.
  SELECT to_jsonb(public.she_my_access()) INTO prior;
  RETURN jsonb_build_object('id',auth.uid(),'name',coalesce(p->>'name',p->>'display_name',''),
    'department',coalesce(p->>'department',''), 'role',p->>'role',
    'status',p->>'status','permissions',coalesce(p->'permissions','{}'::jsonb),
    'maintenance',coalesce((prior->>'maintenance')::boolean,false));
END $function$
;
revoke all on function public.she_v23_my_access() from public, anon, authenticated, service_role;
grant execute on function public.she_v23_my_access() to service_role;
-- END she_v23_my_access()

-- BEGIN she_v24_allow_login(text) md5=2e6ea6631b172d4310071b1386cff5f8
CREATE OR REPLACE FUNCTION public.she_v24_allow_login(p_login_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  period timestamptz := to_timestamp(floor(extract(epoch FROM clock_timestamp()) / 300) * 300);
  count_after integer;
BEGIN
  IF p_login_id IS NULL OR length(p_login_id) NOT BETWEEN 4 AND 32 THEN
    RETURN false;
  END IF;

  -- Global bound also limits CPU-heavy password hashing for arbitrary unknown login IDs.
  INSERT INTO public.she_v24_login_throttle(bucket_key,window_start,attempts,updated_at)
  VALUES ('global',period,1,clock_timestamp())
  ON CONFLICT(bucket_key,window_start) DO UPDATE
    SET attempts=public.she_v24_login_throttle.attempts+1,updated_at=clock_timestamp()
    WHERE public.she_v24_login_throttle.attempts < 600
  RETURNING attempts INTO count_after;
  IF count_after IS NULL THEN RETURN false; END IF;

  count_after := NULL;
  -- Per-login-ID bound; stores only a one-way identifier hash (not the ID itself).
  INSERT INTO public.she_v24_login_throttle(bucket_key,window_start,attempts,updated_at)
  VALUES ('id:'||md5(p_login_id),period,1,clock_timestamp())
  ON CONFLICT(bucket_key,window_start) DO UPDATE
    SET attempts=public.she_v24_login_throttle.attempts+1,updated_at=clock_timestamp()
    WHERE public.she_v24_login_throttle.attempts < CASE
      WHEN EXISTS(SELECT 1 FROM public.she_v24_accounts
        WHERE login_id=p_login_id AND status='approved') THEN 24
      ELSE 12
    END
  RETURNING attempts INTO count_after;

  -- Rare probabilistic cleanup keeps the table bounded without a new scheduler service.
  IF random() < 0.01 THEN
    DELETE FROM public.she_v24_login_throttle
    WHERE window_start < clock_timestamp() - interval '1 hour';
  END IF;
  RETURN count_after IS NOT NULL;
END;
$function$
;
revoke all on function public.she_v24_allow_login(text) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_allow_login(text) to service_role;
-- END she_v24_allow_login(text)

-- BEGIN she_v24_can_access(text,boolean) md5=4297a8422cd1d9d60cc00462bb666f2f
CREATE OR REPLACE FUNCTION public.she_v24_can_access(p_module text, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; maintenance boolean := false; sid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN false; END IF;
 IF coalesce(auth.jwt()->>'she_id_auth','') <> '1' THEN
   RETURN public.she_v23_can_access(p_module,p_write);
 END IF;
 IF coalesce(auth.jwt()->>'she_id_session','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 sid := (auth.jwt()->>'she_id_session')::uuid;
 SELECT x.* INTO a FROM public.she_v24_accounts x
 JOIN public.she_v24_sessions s ON s.account_id=x.id
 WHERE x.id=auth.uid() AND s.id=sid AND s.revoked_at IS NULL AND s.expires_at>now();
 IF NOT FOUND OR a.status<>'approved' THEN RETURN false; END IF;
 SELECT coalesce(max(s.maintenance_mode::int),0)=1 INTO maintenance FROM public.she_settings s;
 IF maintenance AND a.role <> 'super_admin' THEN RETURN false; END IF;
 IF a.role='super_admin' THEN RETURN true; END IF;
 IF p_module='safety_view' THEN
   RETURN NOT p_write AND (a.role='worker' OR (a.role IN ('admin','viewer_admin') AND coalesce((a.permissions->>'safety')::boolean,false)));
 END IF;
 IF p_module NOT IN ('safety','health','roster','education') THEN RETURN false; END IF;
 IF p_write THEN
   RETURN a.role='admin'
     AND coalesce((a.permissions->>p_module)::boolean,false)
     AND coalesce((a.permissions->>(p_module||'_write'))::boolean,false);
 END IF;
 RETURN a.role IN ('admin','viewer_admin') AND coalesce((a.permissions->>p_module)::boolean,false);
END $function$
;
revoke all on function public.she_v24_can_access(text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_can_access(text,boolean) to service_role;
-- END she_v24_can_access(text,boolean)

-- BEGIN she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid) md5=0976ca912679825dc84832ab4b254d15
CREATE OR REPLACE FUNCTION public.she_v24_cas_patch_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_users jsonb, p_changes jsonb, p_item_count integer, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE base_items jsonb; base_time timestamptz; key_name text; change jsonb; idx integer; seen integer[]:=ARRAY[]::integer[]; next_items jsonb;
BEGIN
 IF p_id IS NULL OR p_id NOT IN ('main_v1_roster_master','main_v1_edu_schedule') OR p_expected_updated_at IS NULL OR p_actor IS NULL
 OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array' OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array'
 OR p_item_count IS NULL OR p_item_count NOT BETWEEN 0 AND 20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF jsonb_array_length(p_documents)>2000 OR jsonb_array_length(p_users)>2000 OR jsonb_array_length(p_changes)>100 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT items,updated_at INTO base_items,base_time FROM public.hanyang_safety_store WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF base_time IS DISTINCT FROM p_expected_updated_at THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF jsonb_typeof(base_items) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF jsonb_array_length(base_items)<>p_item_count THEN RETURN jsonb_build_object('status','conflict'); END IF;
 key_name:=CASE WHEN p_id='main_v1_roster_master' THEN 'uid' ELSE 'id' END;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(base_items) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->key_name) IS DISTINCT FROM 'string' OR coalesce(x->>key_name,'')='')
 OR (SELECT count(DISTINCT x->>key_name) FROM jsonb_array_elements(base_items) x)<>p_item_count THEN RETURN jsonb_build_object('status','invalid'); END IF;
 next_items:=base_items;
 FOR change IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
  IF jsonb_typeof(change) IS DISTINCT FROM 'object' OR jsonb_typeof(change->'index') IS DISTINCT FROM 'number' OR (change->>'index') !~ '^[0-9]{1,5}$'
  OR jsonb_typeof(change->'key') IS DISTINCT FROM 'string' OR jsonb_typeof(change->'item') IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  idx:=(change->>'index')::integer;
  IF idx>=p_item_count OR idx=ANY(seen) OR base_items->idx->>key_name IS DISTINCT FROM change->>'key'
  OR change->'item'->>key_name IS DISTINCT FROM change->>'key' OR jsonb_typeof(change->'item'->key_name) IS DISTINCT FROM 'string' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  -- Completed education events with detailed attendance remain immutable.
  IF p_id='main_v1_edu_schedule' AND base_items->idx->>'status'='completed'
   AND jsonb_typeof(base_items->idx->'attendeeDetails')='object' AND base_items->idx->'attendeeDetails'<>'{}'::jsonb
   AND base_items->idx IS DISTINCT FROM change->'item' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  seen:=array_append(seen,idx);
  next_items:=jsonb_set(next_items,ARRAY[idx::text],change->'item',false);
 END LOOP;
 RETURN public.she_v24_cas_update_store(p_id,p_expected_updated_at,p_documents,next_items,p_users,p_actor);
END
$function$
;
revoke all on function public.she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid) to service_role;
-- END she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid)

-- BEGIN she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) md5=d4ca4a72329b25d4cae97474c54d1d27
CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  -- Roster-only defense in depth for legacy service callers.
  IF p_id='main_v1_roster_master' THEN
    IF jsonb_array_length(p_items)>10000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
    -- One expansion of the JSON array; group on UID to retain duplicate detection.
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) x
      GROUP BY x->>'uid'
      HAVING count(*)>1 OR bool_or(
        jsonb_typeof(x) IS DISTINCT FROM 'object'
        OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'
        OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100
      )
    ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  END IF;

  RETURN she_v24_internal.cas_update_store(p_id,p_expected_updated_at,p_documents,p_items,p_users,p_actor);
END;
$function$
;
revoke all on function public.she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) to service_role;
-- END she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid)

-- BEGIN she_v24_commit_safety_import(uuid,uuid) md5=d565883b3b4a892b48f378a338824657
CREATE OR REPLACE FUNCTION public.she_v24_commit_safety_import(p_actor uuid, p_upload_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 part record;
 first_part public.she_v24_safety_import_parts%ROWTYPE;
 expected_part integer := 0;
 input_items jsonb := '[]'::jsonb;
 existing_items jsonb := '[]'::jsonb;
 prepared_items jsonb := '[]'::jsonb;
 kept_items jsonb := '[]'::jsonb;
 final_items jsonb := '[]'::jsonb;
 final_docs jsonb := '[]'::jsonb;
 amended_doc jsonb;
 prior_doc jsonb;
 prior_meta public.hanyang_safety_store%ROWTYPE;
 old_chunk public.hanyang_safety_store%ROWTYPE;
 part_items jsonb;
 effective_mode text;
 replaced_doc_ids text[] := ARRAY[]::text[];
 raw_import_count integer;
 doc_id text;
 doc_title text;
 rev_history jsonb;
 row_id text;
 upload_count integer;
 old_count integer;
 new_total integer;
 new_chunk_count integer;
 old_chunk_count integer;
 persist_chunk_count integer;
 i integer;
 tick timestamptz;
BEGIN
 IF p_actor IS NULL OR p_upload_id IS NULL THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 SELECT * INTO first_part FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id AND part_index=0
   AND created_at>now()-interval '2 hours';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 FOR part IN SELECT * FROM public.she_v24_safety_import_parts
  WHERE actor_id=p_actor AND upload_id=p_upload_id
  ORDER BY part_index
 LOOP
  IF part.part_index <> expected_part OR
    part.part_count <> first_part.part_count OR
    part.base_meta_updated_at <> first_part.base_meta_updated_at OR
    part.import_mode <> first_part.import_mode OR
    part.target_doc_id IS DISTINCT FROM first_part.target_doc_id OR
    part.document <> first_part.document OR
    part.created_at < now()-interval '2 hours' THEN
    RETURN jsonb_build_object('status','incomplete');
  END IF;
  input_items := input_items || part.items;
  expected_part := expected_part+1;
 END LOOP;
 IF expected_part <> first_part.part_count THEN
  RETURN jsonb_build_object('status','incomplete');
 END IF;
 raw_import_count:=jsonb_array_length(input_items);
 upload_count:=raw_import_count;
 IF upload_count<1 OR upload_count>10000 THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(input_items) e(value)
  WHERE jsonb_typeof(e.value) <> 'object'
    OR length(COALESCE(e.value->>'measureText',''))=0
 ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
 -- Lock all risk rows in deterministic order. This coordinates with the
 -- existing CAS batch writer and prevents stale data overwrites.
 PERFORM 1 FROM public.hanyang_safety_store
  WHERE id='main_v10_meta' OR id ~ '^main_v10_chunk_[0-9]+$'
  ORDER BY id FOR UPDATE;
 SELECT * INTO prior_meta FROM public.hanyang_safety_store
  WHERE id='main_v10_meta';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF prior_meta.updated_at IS DISTINCT FROM first_part.base_meta_updated_at THEN
  RETURN jsonb_build_object('status','conflict');
 END IF;
 SELECT COALESCE(jsonb_agg(x.value ORDER BY
   substring(s.id FROM '[0-9]+$')::integer,x.ordinality),'[]'::jsonb)
 INTO existing_items
 FROM public.hanyang_safety_store s
 CROSS JOIN LATERAL jsonb_array_elements(s.items)
   WITH ORDINALITY AS x(value,ordinality)
 WHERE s.id~'^main_v10_chunk_[0-9]+$';
 old_count:=jsonb_array_length(existing_items);
 IF old_count <> COALESCE((prior_meta.items->0->>'totalItems')::integer,-1) THEN
  RETURN jsonb_build_object('status','integrity');
 END IF;
 -- Deduplicate only within one evaluation type and exact task context.
 WITH k AS (
  SELECT e.value,e.ordinality,
   (CASE WHEN btrim(coalesce(e.value->>'sheetName',''))<>'' AND btrim(coalesce(e.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(e.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(e.value->>'sheetName'),btrim(e.value->>'rowNo')) ELSE jsonb_build_array(
    lower(regexp_replace(btrim(coalesce(e.value->>'evalType',first_part.document->>'evalType','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'taskTitle','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'causeObj','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'hazardText','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'measureText','')),'[[:space:]]+',' ','g'))
   ) END)::text AS key
  FROM jsonb_array_elements(input_items) WITH ORDINALITY e(value,ordinality)
 ), unique_rows AS (
  SELECT DISTINCT ON(key) value,ordinality FROM k ORDER BY key,ordinality
 )
 SELECT coalesce(jsonb_agg(value ORDER BY ordinality),'[]'::jsonb)
 INTO input_items FROM unique_rows;
 upload_count:=jsonb_array_length(input_items);
 doc_title:=btrim(coalesce(first_part.document->>'title',''));
 doc_id:=first_part.target_doc_id;
 effective_mode:=first_part.import_mode;
 IF doc_title='' AND doc_id IS NOT NULL THEN
  SELECT d.value->>'title' INTO doc_title FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id LIMIT 1;
 END IF;
 IF coalesce(doc_title,'')='' OR length(doc_title)>220 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF effective_mode='new' THEN
  -- Last uploaded approved version wins within same title/file/category/site.
  SELECT d.value->>'id' INTO doc_id FROM jsonb_array_elements(prior_meta.documents)
   WITH ORDINALITY d(value,ordinality)
   WHERE lower(btrim(coalesce(d.value->>'evalType','')))=lower(btrim(coalesce(first_part.document->>'evalType','')))
     AND lower(btrim(coalesce(d.value->>'areaTag','')))=lower(btrim(coalesce(first_part.document->>'areaTag','')))
     AND (
       lower(btrim(coalesce(d.value->>'title','')))=lower(doc_title)
       OR (coalesce(first_part.document->>'fileName','')<>''
         AND lower(btrim(coalesce(d.value->>'fileName','')))=lower(btrim(first_part.document->>'fileName')))
     )
   ORDER BY d.ordinality LIMIT 1;
  IF doc_id IS NULL THEN
   doc_id:='doc-imp-'||replace(p_upload_id::text,'-','');
   prior_doc:='{}'::jsonb;
  ELSE
   effective_mode:='replace';
   SELECT d.value INTO prior_doc FROM jsonb_array_elements(prior_meta.documents) d(value)
   WHERE d.value->>'id'=doc_id LIMIT 1;
  END IF;
 ELSE
  IF doc_id IS NULL OR length(doc_id)>120 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT d.value INTO prior_doc FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id LIMIT 1;
  IF prior_doc IS NULL THEN
   IF effective_mode='replace' AND jsonb_array_length(prior_meta.documents)=0 THEN
    effective_mode:='new';
    doc_id:='doc-imp-'||replace(p_upload_id::text,'-','');
    prior_doc:='{}'::jsonb;
   ELSE RETURN jsonb_build_object('status','not_found'); END IF;
  END IF;
 END IF;
 IF effective_mode='replace' THEN
  SELECT coalesce(array_agg(d.value->>'id'),ARRAY[]::text[]) INTO replaced_doc_ids
  FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id OR (
   lower(btrim(coalesce(d.value->>'evalType','')))=lower(btrim(coalesce(first_part.document->>'evalType','')))
   AND lower(btrim(coalesce(d.value->>'areaTag','')))=lower(btrim(coalesce(first_part.document->>'areaTag','')))
   AND (
    lower(btrim(coalesce(d.value->>'title','')))=lower(doc_title)
    OR (coalesce(first_part.document->>'fileName','')<>''
     AND lower(btrim(coalesce(d.value->>'fileName','')))=lower(btrim(first_part.document->>'fileName')))
   )
  );
  SELECT count(*) INTO i FROM jsonb_array_elements(existing_items) e(value)
   WHERE e.value->>'docId'=ANY(replaced_doc_ids);
  IF i>=100 AND upload_count<i*0.5
    AND first_part.document->>'confirmLargeReplacement' IS DISTINCT FROM 'true' THEN
   RETURN jsonb_build_object('status','large_replacement','previous_items',i,'new_items',upload_count);
  END IF;
 END IF;
 SELECT COALESCE(jsonb_agg(
  (e.value - 'id' - 'docId' - 'docName') ||
   jsonb_build_object('id','item-imp-'||replace(p_upload_id::text,'-','')||'-'||e.ordinality,
                      'docId',doc_id,'docName',doc_title)
  ORDER BY e.ordinality),'[]'::jsonb)
 INTO prepared_items
 FROM jsonb_array_elements(input_items) WITH ORDINALITY e(value,ordinality);
 IF effective_mode='replace' THEN
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
   INTO kept_items FROM jsonb_array_elements(existing_items) WITH ORDINALITY e(value,ordinality)
   WHERE NOT (coalesce(e.value->>'docId','')=ANY(replaced_doc_ids));
 ELSE kept_items:=existing_items; END IF;

 -- Never append a row that already belongs to this document, category and
 -- task context. Full revision uploads must use replace, not append.
 IF effective_mode='append' AND EXISTS (
   SELECT 1 FROM (
     SELECT DISTINCT (CASE WHEN btrim(coalesce(prev.value->>'sheetName',''))<>'' AND btrim(coalesce(prev.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(prev.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(prev.value->>'sheetName'),btrim(prev.value->>'rowNo')) ELSE jsonb_build_array(lower(regexp_replace(btrim(coalesce(prev.value->>'evalType','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'taskTitle','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'causeObj','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'hazardText','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'measureText','')),'[[:space:]]+',' ','g'))) END) AS k
     FROM jsonb_array_elements(kept_items) prev(value)
     WHERE prev.value->>'docId'=doc_id
   ) old_rows
   JOIN (
     SELECT DISTINCT (CASE WHEN btrim(coalesce(next.value->>'sheetName',''))<>'' AND btrim(coalesce(next.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(next.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(next.value->>'sheetName'),btrim(next.value->>'rowNo')) ELSE jsonb_build_array(lower(regexp_replace(btrim(coalesce(next.value->>'evalType','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'taskTitle','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'causeObj','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'hazardText','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'measureText','')),'[[:space:]]+',' ','g'))) END) AS k
     FROM jsonb_array_elements(prepared_items) next(value)
   ) new_rows USING (k)
 ) THEN
   RETURN jsonb_build_object('status','duplicate');
 END IF;
 final_items := prepared_items || kept_items;
 new_total:=jsonb_array_length(final_items);
 IF old_count>=100 AND new_total < old_count*0.8
  AND NOT (effective_mode='replace' AND first_part.document->>'confirmLargeReplacement'='true') THEN
  RETURN jsonb_build_object('status','mass_loss');
 END IF;
 IF new_total>20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT count(*) INTO i FROM jsonb_array_elements(existing_items) e(value)
  WHERE effective_mode='append' AND e.value->>'docId'=doc_id;
 rev_history := jsonb_build_array(jsonb_build_object(
  'revNo',COALESCE(first_part.document->>'revNo','Rev.1'),
  'revDate',COALESCE(first_part.document->>'revDate',''),
  'fileName',COALESCE(first_part.document->>'fileName',''),
  'note','서버 검증 후 위험성평가 Excel 업로드'
 )) || CASE WHEN jsonb_typeof(prior_doc->'revHistory')='array'
   THEN prior_doc->'revHistory' ELSE '[]'::jsonb END;
 amended_doc := prior_doc || jsonb_build_object(
  'id',doc_id,
  'title',doc_title,
  'evalType',COALESCE(first_part.document->>'evalType','최초 평가'),
  'areaTag',COALESCE(first_part.document->>'areaTag','HANYANG'),
  'fileName',COALESCE(first_part.document->>'fileName',''),
  'revNo',COALESCE(first_part.document->>'revNo','Rev.1'),
  'revDate',COALESCE(first_part.document->>'revDate',''),
  'displayCount', CASE WHEN effective_mode='append'
    THEN i+upload_count ELSE upload_count END,
  'revHistory',rev_history
 );
 IF effective_mode='new' THEN
  final_docs:=jsonb_build_array(amended_doc)||prior_meta.documents;
 ELSIF effective_mode='replace' THEN
  SELECT jsonb_build_array(amended_doc)||
   coalesce(jsonb_agg(d.value ORDER BY d.ordinality),'[]'::jsonb)
   INTO final_docs FROM jsonb_array_elements(prior_meta.documents) WITH ORDINALITY d(value,ordinality)
   WHERE NOT (coalesce(d.value->>'id','')=ANY(replaced_doc_ids));
 ELSE
  SELECT COALESCE(jsonb_agg(
    CASE WHEN d.value->>'id'=doc_id THEN amended_doc ELSE d.value END
    ORDER BY d.ordinality),'[]'::jsonb)
   INTO final_docs FROM jsonb_array_elements(prior_meta.documents) WITH ORDINALITY d(value,ordinality);
 END IF;
 new_chunk_count:=CEIL(new_total::numeric/800)::integer;
 old_chunk_count:=COALESCE((prior_meta.items->0->>'chunkCount')::integer,0);
 persist_chunk_count:=greatest(new_chunk_count,old_chunk_count);
 IF persist_chunk_count<1 OR persist_chunk_count>25 THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 FOR i IN 0..persist_chunk_count-1 LOOP
  row_id:='main_v10_chunk_'||i;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO part_items
    FROM jsonb_array_elements(final_items) WITH ORDINALITY e(value,ordinality)
    WHERE e.ordinality > i*800 AND e.ordinality <= (i+1)*800;
  SELECT * INTO old_chunk FROM public.hanyang_safety_store WHERE id=row_id;
  IF FOUND THEN
   INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES (row_id,p_actor,to_jsonb(old_chunk));
   UPDATE public.hanyang_safety_store SET
    items=part_items,documents='[]'::jsonb,users='[]'::jsonb,
    updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
    WHERE id=row_id;
  ELSE
   INSERT INTO public.hanyang_safety_store(id,documents,items,users,updated_at)
    VALUES(row_id,'[]'::jsonb,part_items,'[]'::jsonb,clock_timestamp());
  END IF;
 END LOOP;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
 VALUES ('main_v10_meta',p_actor,to_jsonb(prior_meta));
 UPDATE public.hanyang_safety_store SET
  documents=final_docs,
  items=jsonb_build_array(prior_meta.items->0 ||
   jsonb_build_object('chunkCount',new_chunk_count,'totalItems',new_total)),
  updated_at=greatest(clock_timestamp(),prior_meta.updated_at+interval '1 microsecond')
 WHERE id='main_v10_meta';
 DELETE FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id;
 RETURN jsonb_build_object('status','ok','doc_id',doc_id,
 'document_title',doc_title,'imported_items',upload_count,
 'source_items',raw_import_count,'duplicates_removed',raw_import_count-upload_count,
 'effective_mode',effective_mode,'replaced_documents',coalesce(array_length(replaced_doc_ids,1),0),
 'total_items',new_total,'document_count',jsonb_array_length(final_docs));
END;
$function$
;
revoke all on function public.she_v24_commit_safety_import(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_commit_safety_import(uuid,uuid) to service_role;
-- END she_v24_commit_safety_import(uuid,uuid)

-- BEGIN she_v24_commit_safety_snapshot(uuid,uuid) md5=f7b76da65d88bbdeb68a60bda3172957
CREATE OR REPLACE FUNCTION public.she_v24_commit_safety_snapshot(p_actor uuid, p_upload_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 first_part public.she_v24_safety_import_parts%ROWTYPE;
 part record;
 meta public.hanyang_safety_store%ROWTYPE;
 old_chunk public.hanyang_safety_store%ROWTYPE;
 new_docs jsonb;
 new_items jsonb := '[]'::jsonb;
 part_items jsonb;
 old_item_count integer;
 new_count integer;
 old_chunk_count integer;
 new_chunk_count integer;
 count_existing integer;
 i integer;
 row_id text;
 part_seq integer := 0;
BEGIN
 SELECT * INTO first_part FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id AND part_index=0
 AND import_mode='snapshot' AND created_at>now()-interval '2 hours';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 FOR part IN SELECT * FROM public.she_v24_safety_import_parts
  WHERE actor_id=p_actor AND upload_id=p_upload_id ORDER BY part_index
 LOOP
  IF part.part_index<>part_seq OR part.part_count<>first_part.part_count
   OR part.base_meta_updated_at<>first_part.base_meta_updated_at
   OR part.import_mode<>'snapshot'
   OR part.document<>first_part.document
   OR part.created_at<now()-interval '2 hours'
  THEN RETURN jsonb_build_object('status','incomplete'); END IF;
  new_items:=new_items||part.items;
  part_seq:=part_seq+1;
 END LOOP;
 IF part_seq<>first_part.part_count THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 new_docs:=first_part.document->'documents';
 IF jsonb_typeof(new_docs)<>'array' OR jsonb_array_length(new_docs)<1 OR
    jsonb_array_length(new_docs)>2000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 new_count:=jsonb_array_length(new_items);
 IF new_count<1 OR new_count>20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;

 -- Do not let manual edits/legacy auto-save reinsert identical rows into
 -- the same document and work category. Separate work names remain separate.
 IF EXISTS (
  SELECT 1 FROM (
   SELECT row_number() OVER (PARTITION BY
    coalesce(x.value->>'docId',''),
    (CASE WHEN btrim(coalesce(x.value->>'sheetName',''))<>'' AND btrim(coalesce(x.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(x.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(x.value->>'sheetName'),btrim(x.value->>'rowNo')) ELSE jsonb_build_array(
    lower(regexp_replace(btrim(coalesce(x.value->>'evalType','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'taskTitle','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'causeObj','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'hazardText','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'measureText','')),'[[:space:]]+',' ','g'))
    ) END)
    ORDER BY x.ordinality) row_rank
   FROM jsonb_array_elements(new_items) WITH ORDINALITY x(value,ordinality)
  ) ranked
  WHERE row_rank>1
 ) THEN RETURN jsonb_build_object('status','duplicate'); END IF;
 PERFORM 1 FROM public.hanyang_safety_store
 WHERE id='main_v10_meta' OR id~'^main_v10_chunk_[0-9]+$'
 ORDER BY id FOR UPDATE;
 SELECT * INTO meta FROM public.hanyang_safety_store WHERE id='main_v10_meta';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF meta.updated_at IS DISTINCT FROM first_part.base_meta_updated_at
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
 old_item_count:=COALESCE((meta.items->0->>'totalItems')::integer,0);
 SELECT COALESCE(SUM(jsonb_array_length(items)),0)::integer INTO count_existing
 FROM public.hanyang_safety_store WHERE id~'^main_v10_chunk_[0-9]+$';
 IF count_existing<>old_item_count
  THEN RETURN jsonb_build_object('status','integrity'); END IF;
 IF old_item_count>=100 AND new_count<old_item_count*0.8
  THEN RETURN jsonb_build_object('status','mass_loss'); END IF;
 -- No existing document may disappear from a general edit/save request.
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(meta.documents) d(value)
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(new_docs) nd(value)
    WHERE nd.value->>'id'=d.value->>'id')
 ) THEN RETURN jsonb_build_object('status','doc_loss'); END IF;
 old_chunk_count:=COALESCE((meta.items->0->>'chunkCount')::integer,0);
 new_chunk_count:=CEIL(new_count::numeric/800)::integer;
 IF greatest(old_chunk_count,new_chunk_count)>25
  THEN RETURN jsonb_build_object('status','invalid'); END IF;
 FOR i IN 0..greatest(old_chunk_count,new_chunk_count)-1 LOOP
  row_id:='main_v10_chunk_'||i;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
  INTO part_items FROM jsonb_array_elements(new_items) WITH ORDINALITY e(value,ordinality)
  WHERE e.ordinality>i*800 AND e.ordinality<=(i+1)*800;
  SELECT * INTO old_chunk FROM public.hanyang_safety_store WHERE id=row_id;
  IF FOUND THEN
    INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES(row_id,p_actor,to_jsonb(old_chunk));
    UPDATE public.hanyang_safety_store SET
       documents='[]'::jsonb,items=part_items,users='[]'::jsonb,
       updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
    WHERE id=row_id;
  ELSE
    INSERT INTO public.hanyang_safety_store(id,documents,items,users,updated_at)
    VALUES(row_id,'[]'::jsonb,part_items,'[]'::jsonb,clock_timestamp());
  END IF;
 END LOOP;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
 VALUES('main_v10_meta',p_actor,to_jsonb(meta));
 UPDATE public.hanyang_safety_store SET documents=new_docs,
 items=jsonb_build_array((meta.items->0)
 ||jsonb_build_object('totalItems',new_count,'chunkCount',new_chunk_count)
 ||CASE WHEN jsonb_typeof(first_part.document->'itemMaps')='object'
  THEN jsonb_build_object('itemMaps',first_part.document->'itemMaps')
  ELSE '{}'::jsonb END
 ||CASE WHEN jsonb_typeof(first_part.document->'docTableMapsV24')='object'
  THEN jsonb_build_object('docTableMapsV24',first_part.document->'docTableMapsV24')
  ELSE '{}'::jsonb END),
 updated_at=greatest(clock_timestamp(),meta.updated_at+interval '1 microsecond')
 WHERE id='main_v10_meta';
 DELETE FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id;
 RETURN jsonb_build_object('status','ok','total_items',new_count,
  'document_count',jsonb_array_length(new_docs));
END;
$function$
;
revoke all on function public.she_v24_commit_safety_snapshot(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_commit_safety_snapshot(uuid,uuid) to service_role;
-- END she_v24_commit_safety_snapshot(uuid,uuid)

-- BEGIN she_v24_compact_store_history(integer,integer) md5=9c9dccf2d6b61f36641b0b929143c7b8
CREATE OR REPLACE FUNCTION public.she_v24_compact_store_history(p_keep_full integer DEFAULT 32, p_max_rows integer DEFAULT 400)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  s text; c record; newer_full jsonb; cand_full jsonb; d jsonb;
  done integer := 0; kept integer := 0; saved bigint := 0;
begin
  if p_keep_full is null or p_keep_full < 30 or p_max_rows is null or p_max_rows < 1 then
    return jsonb_build_object('status','invalid');
  end if;
  for s in select distinct store_id from public.she_v24_store_history loop
    newer_full := null;
    for c in
      select h.history_id, h.previous_row, x.rn,
             (select n.history_id from public.she_v24_store_history n where n.store_id=s and n.history_id>h.history_id order by n.history_id limit 1) newer_id
      from public.she_v24_store_history h
      join (select history_id, row_number() over (order by history_id desc) rn from public.she_v24_store_history where store_id=s) x using (history_id)
      where h.store_id=s and x.rn>p_keep_full
      order by h.history_id desc
    loop
      exit when done >= p_max_rows;
      if c.previous_row ? '_compact_v1' then newer_full := null; continue; end if;
      if newer_full is null then newer_full := public.she_v24_history_snapshot(c.newer_id); end if;
      cand_full := c.previous_row;
      d := public.she_v24_history_diff(cand_full, newer_full);
      if d is not null then d := d || jsonb_build_object('_base', c.newer_id); end if;
      if d is not null and pg_column_size(d) < pg_column_size(cand_full)
         and public.she_v24_history_apply(d, newer_full) = cand_full then
        update public.she_v24_store_history set previous_row=d where history_id=c.history_id;
        saved := saved + pg_column_size(cand_full) - pg_column_size(d);
        done := done + 1;
      else
        kept := kept + 1;
      end if;
      newer_full := cand_full;
    end loop;
    exit when done >= p_max_rows;
  end loop;
  return jsonb_build_object('status','ok','compacted',done,'kept_whole',kept,'bytes_saved',saved,'keep_full',p_keep_full);
end $function$
;
revoke all on function public.she_v24_compact_store_history(integer,integer) from public, anon, authenticated, service_role;
-- END she_v24_compact_store_history(integer,integer)

-- BEGIN she_v24_confirm_education(text,text,uuid,jsonb) md5=4e8794754739e640d16802c2fa879492
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'V24 실행 주체 누락'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := COALESCE(p_attendance->>v_key,'attended');
    IF v_state NOT IN ('attended','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태: %',v_state; END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    IF v_state <> 'attended' THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_hours;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    v_confirmed:=v_confirmed||to_jsonb(v_key);
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
revoke all on function public.she_v24_confirm_education(text,text,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_confirm_education(text,text,uuid,jsonb) to service_role;
-- END she_v24_confirm_education(text,text,uuid,jsonb)

-- BEGIN she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb) md5=d0e168f71c64ab4e91422ee0254e8b3a
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education_details(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_actual numeric;
  v_reason text;
  v_reason_note text;
  v_details jsonb := '{}'::jsonb;
  v_partial integer := 0;
  v_actual_hours jsonb := '{}'::jsonb;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'V24 실행 주체 누락'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  IF p_details IS NULL OR jsonb_typeof(p_details)<>'object' OR p_attendance IS NULL THEN
    RAISE EXCEPTION '개인별 교육정보 형식 오류';
  END IF;
  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_attendance) k WHERE NOT (v_event->'attendeeKeys' ? k)) OR
     EXISTS (SELECT 1 FROM jsonb_object_keys(p_details) k WHERE NOT (v_event->'attendeeKeys' ? k)) THEN
    RAISE EXCEPTION '등록되지 않은 수강자';
  END IF;
  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := p_attendance->>v_key;
    IF v_state IS NULL OR v_state NOT IN ('attended','partial','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태'; END IF;
    v_reason := COALESCE(p_details->v_key->>'reason','');
    v_reason_note := btrim(COALESCE(p_details->v_key->>'note',''));
    IF length(v_reason_note)>250 OR (v_state<>'attended' AND v_reason NOT IN ('personal','company','work','health','no_notice','other')) THEN
      RAISE EXCEPTION '출석 사유 확인 필요';
    END IF;
    IF v_state='partial' THEN
      IF jsonb_typeof(p_details->v_key->'hours') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION '부분 이수 시간 누락'; END IF;
      v_actual := (p_details->v_key->>'hours')::numeric;
      IF v_actual<=0 OR v_actual>=v_hours OR mod(v_actual,0.5)<>0 THEN RAISE EXCEPTION '부분 이수 시간 범위 오류'; END IF;
      v_partial:=v_partial+1;
    ELSIF v_state='attended' THEN
      v_actual:=v_hours;v_reason:='';v_reason_note:='';
    ELSE v_actual:=0;
    END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    v_actual_hours := v_actual_hours || jsonb_build_object(v_key,v_actual);
    IF v_state<>'attended' THEN
      v_details:=v_details||jsonb_build_object(v_key,jsonb_build_object('reason',v_reason,'note',v_reason_note,'hours',v_actual));
    END IF;
    IF v_state NOT IN ('attended','partial') THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_actual;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    IF v_state='attended' THEN v_confirmed:=v_confirmed||to_jsonb(v_key); END IF;
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes,'attendeeActualHours',v_actual_hours,'attendeeDetails',v_details
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'partial',v_partial,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
revoke all on function public.she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb) to service_role;
-- END she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb)

-- BEGIN she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb) md5=b73debbb0499e00685d3aa5e43717909
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education_details_v2(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_actual numeric;
  v_reason text;
  v_reason_note text;
  v_details jsonb := '{}'::jsonb;
  v_partial integer := 0;
  v_actual_hours jsonb := '{}'::jsonb;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF NOT she_permission_v2.education_actor_allowed(p_actor,'education_schedule',true) THEN RAISE EXCEPTION '교육 확정 권한 없음' USING ERRCODE='42501'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  IF p_details IS NULL OR jsonb_typeof(p_details)<>'object' OR p_attendance IS NULL THEN
    RAISE EXCEPTION '개인별 교육정보 형식 오류';
  END IF;
  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_attendance) k WHERE NOT (v_event->'attendeeKeys' ? k)) OR
     EXISTS (SELECT 1 FROM jsonb_object_keys(p_details) k WHERE NOT (v_event->'attendeeKeys' ? k)) THEN
    RAISE EXCEPTION '등록되지 않은 수강자';
  END IF;
  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := p_attendance->>v_key;
    IF v_state IS NULL OR v_state NOT IN ('attended','partial','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태'; END IF;
    v_reason := COALESCE(p_details->v_key->>'reason','');
    v_reason_note := btrim(COALESCE(p_details->v_key->>'note',''));
    IF length(v_reason_note)>250 OR (v_state<>'attended' AND v_reason NOT IN ('personal','company','work','health','no_notice','other')) THEN
      RAISE EXCEPTION '출석 사유 확인 필요';
    END IF;
    IF v_state='partial' THEN
      IF jsonb_typeof(p_details->v_key->'hours') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION '부분 이수 시간 누락'; END IF;
      v_actual := (p_details->v_key->>'hours')::numeric;
      IF v_actual<=0 OR v_actual>=v_hours OR mod(v_actual,0.5)<>0 THEN RAISE EXCEPTION '부분 이수 시간 범위 오류'; END IF;
      v_partial:=v_partial+1;
    ELSIF v_state='attended' THEN
      v_actual:=v_hours;v_reason:='';v_reason_note:='';
    ELSE v_actual:=0;
    END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    v_actual_hours := v_actual_hours || jsonb_build_object(v_key,v_actual);
    IF v_state<>'attended' THEN
      v_details:=v_details||jsonb_build_object(v_key,jsonb_build_object('reason',v_reason,'note',v_reason_note,'hours',v_actual));
    END IF;
    IF v_state NOT IN ('attended','partial') THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_actual;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    IF v_state='attended' THEN v_confirmed:=v_confirmed||to_jsonb(v_key); END IF;
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes,'attendeeActualHours',v_actual_hours,'attendeeDetails',v_details
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'partial',v_partial,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
revoke all on function public.she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb) to service_role;
-- END she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb)

-- BEGIN she_v24_delete_safety_document(uuid,text,text,timestamp with time zone) md5=6832521828edc02397a4b2336743d54c
CREATE OR REPLACE FUNCTION public.she_v24_delete_safety_document(p_actor uuid, p_document_id text, p_expected_title text, p_expected_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  meta public.hanyang_safety_store%ROWTYPE;
  old_chunk public.hanyang_safety_store%ROWTYPE;
  target_document jsonb;
  old_items jsonb := '[]'::jsonb;
  remaining_items jsonb := '[]'::jsonb;
  remaining_docs jsonb := '[]'::jsonb;
  chunk_items jsonb;
  original_total integer;
  remaining_count integer;
  removed_count integer;
  old_chunk_count integer;
  new_chunk_count integer;
  actual_chunk_count integer;
  row_id text;
  i integer;
BEGIN
  IF p_actor IS NULL OR p_document_id IS NULL OR
     length(p_document_id) NOT BETWEEN 1 AND 120 OR
     p_expected_title IS NULL OR length(p_expected_title) NOT BETWEEN 1 AND 220 OR
     p_expected_at IS NULL THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  -- Protect the same lock order used by atomic workbook imports. An
  -- in-progress upload/edit cannot race a confirmed delete.
  PERFORM 1 FROM public.hanyang_safety_store
    WHERE id='main_v10_meta' OR id~'^main_v10_chunk_[0-9]+$'
    ORDER BY id FOR UPDATE;
  SELECT * INTO meta FROM public.hanyang_safety_store
    WHERE id='main_v10_meta';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF meta.updated_at IS DISTINCT FROM p_expected_at THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;
  IF jsonb_typeof(meta.documents) <> 'array' OR
     jsonb_typeof(meta.items) <> 'array' THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  SELECT d.value INTO target_document
    FROM jsonb_array_elements(meta.documents) d(value)
    WHERE d.value->>'id'=p_document_id
    LIMIT 1;
  IF target_document IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF target_document->>'title' IS DISTINCT FROM p_expected_title THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY
     substring(s.id FROM '[0-9]+$')::integer,e.ordinality),'[]'::jsonb)
    INTO old_items
    FROM public.hanyang_safety_store s
    CROSS JOIN LATERAL jsonb_array_elements(s.items)
      WITH ORDINALITY e(value,ordinality)
    WHERE s.id~'^main_v10_chunk_[0-9]+$';
  original_total:=COALESCE((meta.items->0->>'totalItems')::integer,-1);
  IF original_total <> jsonb_array_length(old_items) THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO remaining_items
    FROM jsonb_array_elements(old_items) WITH ORDINALITY e(value,ordinality)
    WHERE e.value->>'docId' IS DISTINCT FROM p_document_id;
  remaining_count:=jsonb_array_length(remaining_items);
  removed_count:=original_total-remaining_count;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO remaining_docs
    FROM jsonb_array_elements(meta.documents) WITH ORDINALITY e(value,ordinality)
    WHERE e.value->>'id' IS DISTINCT FROM p_document_id;
  IF jsonb_array_length(remaining_docs)<>jsonb_array_length(meta.documents)-1 THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  old_chunk_count:=COALESCE((meta.items->0->>'chunkCount')::integer,0);
  new_chunk_count:=CEIL(remaining_count::numeric/800)::integer;
  SELECT count(*) INTO actual_chunk_count FROM public.hanyang_safety_store
    WHERE id~'^main_v10_chunk_[0-9]+$';
  IF actual_chunk_count < old_chunk_count OR old_chunk_count>25 OR
     new_chunk_count>25 THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  -- Validate every required chunk BEFORE making any mutation.
  IF old_chunk_count<0 OR new_chunk_count<0 OR EXISTS(
    SELECT 1 FROM generate_series(0,GREATEST(old_chunk_count,new_chunk_count)-1) g
    WHERE NOT EXISTS(SELECT 1 FROM public.hanyang_safety_store s WHERE s.id='main_v10_chunk_'||g)
  ) THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  -- This is the only route that may intentionally remove a named document.
  -- Every changed row is recorded in the existing rollback history first.
  FOR i IN 0..GREATEST(old_chunk_count,new_chunk_count)-1 LOOP
    row_id:='main_v10_chunk_'||i;
    SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
      INTO chunk_items FROM jsonb_array_elements(remaining_items)
      WITH ORDINALITY e(value,ordinality)
      WHERE e.ordinality>i*800 AND e.ordinality<=(i+1)*800;
    SELECT * INTO old_chunk FROM public.hanyang_safety_store
      WHERE id=row_id;
    IF NOT FOUND THEN RAISE EXCEPTION '위험성평가 저장 조각 누락: 삭제 작업 전체 취소' USING ERRCODE='40001'; END IF;
    INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
      VALUES(row_id,p_actor,to_jsonb(old_chunk));
    UPDATE public.hanyang_safety_store
      SET items=chunk_items,documents='[]'::jsonb,users='[]'::jsonb,
      updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
      WHERE id=row_id;
  END LOOP;
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES('main_v10_meta',p_actor,to_jsonb(meta));
  UPDATE public.hanyang_safety_store
    SET documents=remaining_docs,
    items=jsonb_build_array(meta.items->0 ||
      jsonb_build_object('totalItems',remaining_count,'chunkCount',new_chunk_count)),
    updated_at=greatest(clock_timestamp(),meta.updated_at+interval '1 microsecond')
    WHERE id='main_v10_meta';
  RETURN jsonb_build_object(
    'status','ok','deleted_document_id',p_document_id,
    'deleted_document_title',p_expected_title,
    'deleted_items',removed_count,'total_items',remaining_count,
    'document_count',jsonb_array_length(remaining_docs));
END;
$function$
;
revoke all on function public.she_v24_delete_safety_document(uuid,text,text,timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_delete_safety_document(uuid,text,text,timestamp with time zone) to service_role;
-- END she_v24_delete_safety_document(uuid,text,text,timestamp with time zone)

-- BEGIN she_v24_education_history_page_v1(uuid,text,text,text,text,integer) md5=c119a3d37ff88c550a51dadafa1eb1e9
CREATE OR REPLACE FUNCTION public.she_v24_education_history_page_v1(p_actor uuid, p_worker_key text, p_course_key text DEFAULT NULL::text, p_before_date text DEFAULT NULL::text, p_before_id text DEFAULT NULL::text, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if not she_permission_v2.education_actor_allowed(p_actor,'education_history',false) then return jsonb_build_object('code',403);end if;
 if p_worker_key is null or length(p_worker_key)>200 or p_worker_key !~ '^(worker:|uid:).+' or
   (p_course_key is not null and length(p_course_key)>100) or
   (p_before_date is null)<>(p_before_id is null) or length(p_before_date)>50 or length(p_before_id)>200 or p_limit is null or p_limit not between 1 and 100
 then return jsonb_build_object('code',400);end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.event_date desc,q.event_id desc),'[]'::jsonb) into result
 from (
  select a.event_id,a.event_date,a.course_key,e.title,e.education_batch,e.regular_detail,e.planned_hours,e.confirmed_at,a.outcome,a.actual_hours,a.reason,a.note
  from she_edu_history_v1.attendance a join she_edu_history_v1.events e using(event_id)
  where a.worker_key=p_worker_key and (p_course_key is null or a.course_key=p_course_key)
    and (p_before_date is null or (a.event_date,a.event_id)<(p_before_date,p_before_id))
  order by a.event_date desc,a.event_id desc limit p_limit
 ) q;
 return jsonb_build_object('code',200,'rows',result);
end $function$
;
revoke all on function public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer) to service_role;
-- END she_v24_education_history_page_v1(uuid,text,text,text,text,integer)

-- BEGIN she_v24_history_diff(jsonb,jsonb) md5=1b432f718da11872a05934885708e799
CREATE OR REPLACE FUNCTION public.she_v24_history_diff(p_old jsonb, p_new jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
declare
  r jsonb := '{"_compact_v1":true}'::jsonb;
  same jsonb := '[]'::jsonb;
  k text;
  items_diff boolean := jsonb_typeof(p_old->'items')='array' and jsonb_typeof(p_new->'items')='array';
begin
  if jsonb_typeof(p_old) is distinct from 'object' or jsonb_typeof(p_new) is distinct from 'object' then return null; end if;
  for k in select jsonb_object_keys(p_old) loop
    if k like '\_%' then return null; end if;
    if k='items' and items_diff then continue; end if;
    if k in ('id','updated_at') or not (p_new ? k) or (p_new->k) is distinct from (p_old->k) then
      r := r || jsonb_build_object(k, p_old->k);
    else
      same := same || to_jsonb(k);
    end if;
  end loop;
  r := r || jsonb_build_object('_same', same);
  if items_diff then
    r := r || jsonb_build_object('_items', (
      with n as (
        select md5(e::text) h, min(o)-1 j from jsonb_array_elements(p_new->'items') with ordinality t(e,o) group by 1
      ), o as (
        select t.o, t.e, n.j from jsonb_array_elements(p_old->'items') with ordinality t(e,o) left join n on n.h=md5(t.e::text)
      ), f as (
        select o, e, j, case when j is null or lag(j) over w is null or j<>lag(j) over w+1 then 1 else 0 end s
        from o window w as (order by o)
      ), g as (
        select o, e, j, sum(s) over (order by o) run from f
      ), runs as (
        select run, case when min(j) is null then jsonb_build_object('v', min(e::text)::jsonb)
                         else jsonb_build_array(min(j), count(*)) end x
        from g group by run
      )
      select coalesce(jsonb_agg(x order by run), '[]'::jsonb) from runs));
  end if;
  return r;
end $function$
;
revoke all on function public.she_v24_history_diff(jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_history_diff(jsonb,jsonb) to service_role;
-- END she_v24_history_diff(jsonb,jsonb)

-- BEGIN she_v24_latest_regular_date(text,date) md5=abffb604e8eb5c6289fdb066271d6b7e
CREATE OR REPLACE FUNCTION public.she_v24_latest_regular_date(p_existing text, p_event_date date)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_existing date;
BEGIN
  IF p_event_date IS NULL THEN RETURN p_existing; END IF;
  IF btrim(COALESCE(p_existing,''))='' THEN RETURN to_char(p_event_date,'YYYY-MM-DD'); END IF;
  IF btrim(p_existing) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN p_existing; END IF;
  BEGIN
    v_existing:=btrim(p_existing)::date;
  EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN p_existing;
  END;
  IF p_event_date>v_existing THEN RETURN to_char(p_event_date,'YYYY-MM-DD'); END IF;
  RETURN p_existing;
END;
$function$
;
revoke all on function public.she_v24_latest_regular_date(text,date) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_latest_regular_date(text,date) to service_role;
-- END she_v24_latest_regular_date(text,date)

-- BEGIN she_v24_my_access() md5=936759ecf4cbce59a94bf980ff7243fe
CREATE OR REPLACE FUNCTION public.she_v24_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; maintenance boolean := false; sid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다' USING ERRCODE='42501'; END IF;
 IF coalesce(auth.jwt()->>'she_id_auth','') <> '1' THEN RETURN public.she_v23_my_access(); END IF;
 IF coalesce(auth.jwt()->>'she_id_session','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION '유효하지 않은 로그인 세션' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'she_id_session')::uuid;
 SELECT x.* INTO a FROM public.she_v24_accounts x
 JOIN public.she_v24_sessions s ON s.account_id=x.id
 WHERE x.id=auth.uid() AND s.id=sid AND s.revoked_at IS NULL AND s.expires_at>now();
 IF NOT FOUND THEN RAISE EXCEPTION '로그인 세션 만료 또는 계정 없음' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(s.maintenance_mode::int),0)=1 INTO maintenance FROM public.she_settings s;
 RETURN jsonb_build_object('id',a.id,'name',a.display_name,'department',a.department,
  'role',a.role,'status',a.status,'permissions',a.permissions,'maintenance',maintenance,'login_id',a.login_id);
END $function$
;
revoke all on function public.she_v24_my_access() from public, anon, authenticated, service_role;
grant execute on function public.she_v24_my_access() to service_role;
-- END she_v24_my_access()

-- BEGIN she_v24_preserve_confirmed_attendance_details() md5=81c2ccc9c8f4d7ee17c2630292818e34
CREATE OR REPLACE FUNCTION public.she_v24_preserve_confirmed_attendance_details()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE protected jsonb; permitted_delete text;
BEGIN
 IF jsonb_typeof(OLD.items) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 SELECT coalesce(jsonb_object_agg(e->>'id',e),'{}'::jsonb) INTO protected
 FROM jsonb_array_elements(OLD.items) e
 WHERE e->>'status'='completed' AND coalesce(e->>'kind','education')<>'iris' AND coalesce(e->>'id','')<>'';
 IF protected='{}'::jsonb THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '확정된 교육 이력 보존'; END IF;
 permitted_delete:=current_setting('she.completed_education_delete',true);
 IF EXISTS (
  SELECT 1 FROM jsonb_object_keys(protected) AS k(id)
  LEFT JOIN (
   SELECT e->>'id' AS id,count(*) AS n FROM jsonb_array_elements(NEW.items) e
   WHERE protected ? (e->>'id') GROUP BY e->>'id'
  ) c USING(id)
  WHERE coalesce(c.n,0)<>1 AND NOT (coalesce(c.n,0)=0 AND coalesce(permitted_delete=k.id,false))
 ) THEN RAISE EXCEPTION '확정된 교육 이력 삭제 또는 중복 불가'; END IF;
 SELECT coalesce(jsonb_agg(coalesce(protected->(e->>'id'),e) ORDER BY ord),'[]'::jsonb) INTO NEW.items
 FROM jsonb_array_elements(NEW.items) WITH ORDINALITY AS x(e,ord);
 RETURN NEW;
END $function$
;
revoke all on function public.she_v24_preserve_confirmed_attendance_details() from public, anon, authenticated, service_role;
grant execute on function public.she_v24_preserve_confirmed_attendance_details() to service_role;
-- END she_v24_preserve_confirmed_attendance_details()

-- BEGIN she_v24_prune_store_history(integer,integer) md5=6811a8cd834ca528b4f80dbd0eb3be74
CREATE OR REPLACE FUNCTION public.she_v24_prune_store_history(p_keep_days integer DEFAULT 30, p_keep_per_store integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer; rv integer := 0; vv integer := 0; kept_min timestamptz; carry jsonb;
begin
  if p_keep_days is null or p_keep_per_store is null or p_keep_days < 14 or p_keep_per_store < 30 then
    return jsonb_build_object('status','invalid');
  end if;
  with ranked as (
    select history_id, created_at,
           row_number() over (partition by store_id order by history_id desc) rn
    from public.she_v24_store_history
  )
  delete from public.she_v24_store_history h
  using ranked r
  where h.history_id = r.history_id
    and r.rn > p_keep_per_store
    and r.created_at < clock_timestamp() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  perform 1 from public.hanyang_safety_store_base where id = 'main_v1_roster_master' for update;
  select min(rev) into kept_min from (
    select rev, created_at, row_number() over (order by rev desc) rn from public.she_v24_roster_revisions
  ) x where not (x.rn > p_keep_per_store and x.created_at < clock_timestamp() - make_interval(days => p_keep_days));
  if kept_min is not null then
    select order_uids into carry from public.she_v24_roster_revisions
    where order_uids is not null and rev <= kept_min order by rev desc limit 1;
    update public.she_v24_roster_revisions set order_uids = carry where rev = kept_min and order_uids is null;
    delete from public.she_v24_roster_revisions where rev < kept_min;
    get diagnostics rv = row_count;
    delete from public.she_v24_roster_worker_versions where valid_to <= kept_min;
    get diagnostics vv = row_count;
  end if;
  return jsonb_build_object('status','ok','deleted',n,'roster_revisions_deleted',rv,'roster_versions_deleted',vv,
                            'keep_days',p_keep_days,'keep_per_store',p_keep_per_store);
end $function$
;
revoke all on function public.she_v24_prune_store_history(integer,integer) from public, anon, authenticated, service_role;
-- END she_v24_prune_store_history(integer,integer)

-- BEGIN she_v24_read_store_delta(text,timestamp with time zone) md5=96cd4df0c6f9995def9bf6564f6fcc0e
CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
 pi jsonb; ci jsonb; len integer;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 prev:=public.she_v24_history_base(p_id,p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 -- Compare by position in in-memory copies instead of joining two jsonb_array_elements() sets, which hold
 -- every item and spill to temp files above work_mem. Same checks and output.
 pi:=prev->'items'; ci:=cur.items||'[]'::jsonb; len:=jsonb_array_length(ci);
 select count(*) filter(where b->>keyname is null or b->>keyname='' or b->>keyname is distinct from a->>keyname),
 count(*) filter(where a is distinct from b),
 coalesce(jsonb_agg(jsonb_build_object('index',i,'key',a->>keyname,'item',a) order by i) filter(where a is distinct from b),'[]'::jsonb)
 into invalid,n,changes
 from (select i,ci->i a,pi->i b from generate_series(0,len-1) i offset 0) s;
 if invalid>0 or n>100 or (select count(distinct ci->i->>keyname) from generate_series(0,len-1) i)<>len then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',len,'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$
;
revoke all on function public.she_v24_read_store_delta(text,timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_read_store_delta(text,timestamp with time zone) to service_role;
-- END she_v24_read_store_delta(text,timestamp with time zone)

-- BEGIN she_v24_risk_batch_conditional(text[],jsonb) md5=49fa83054906d0b07499d13efbb62bf5
CREATE OR REPLACE FUNCTION public.she_v24_risk_batch_conditional(p_ids text[], p_versions jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
SELECT jsonb_build_object(
 'rows',coalesce(jsonb_agg(jsonb_build_object('id',id,'documents',documents,'items',items,'users',users,'updated_at',updated_at)) FILTER(WHERE NOT same),'[]'::jsonb),
 'not_modified',coalesce(jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at)) FILTER(WHERE same),'[]'::jsonb))
FROM (
 SELECT r.id,r.documents,r.items,r.users,r.updated_at,
   coalesce(p_versions->>r.id = (to_jsonb(r.updated_at)#>>'{}'),false) AS same
 FROM public.hanyang_safety_store r
 WHERE r.id=ANY(p_ids)
 AND cardinality(p_ids) BETWEEN 1 AND 30
 AND NOT EXISTS(SELECT 1 FROM unnest(p_ids) i WHERE i IS NULL OR i !~ '^main_v10_(meta|chunk_[0-9]+)$')
 AND jsonb_typeof(p_versions)='object'
) matched
$function$
;
revoke all on function public.she_v24_risk_batch_conditional(text[],jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_risk_batch_conditional(text[],jsonb) to service_role;
-- END she_v24_risk_batch_conditional(text[],jsonb)

-- BEGIN she_v24_roster_abort_v2(uuid,text,uuid) md5=1d938e7c214221f43e92d6177b1bf5b1
CREATE OR REPLACE FUNCTION public.she_v24_roster_abort_v2(p_actor uuid, p_session text, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if p_actor is null or p_batch is null or p_session is null or p_session !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 delete from public.she_v24_roster_delta_parts where actor_id=p_actor and session_hash=p_session and batch_id=p_batch;
 return jsonb_build_object('status','ok');
end $function$
;
revoke all on function public.she_v24_roster_abort_v2(uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_abort_v2(uuid,text,uuid) to service_role;
-- END she_v24_roster_abort_v2(uuid,text,uuid)

-- BEGIN she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid) md5=91a6a0e1ec4a717e4b7082a3bd900f3c
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return jsonb_build_object('status','invalid');end if;
 if jsonb_array_length(p_documents)>2000 or jsonb_array_length(p_users)>2000 then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  if p_ops is not null then return jsonb_build_object('status','invalid');end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  with parts as materialized (
    select part_index,part_count,ops from public.she_v24_roster_delta_parts
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
    order by part_index for update
  )
  select (select count(*) from parts),(select max(part_count) from parts),
   (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
    from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
  into n,total,p_ops;
  if n=0 or n<>total then return jsonb_build_object('status','incomplete');end if;
 else
  if jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
  if octet_length(p_ops::text)>1400000 then return jsonb_build_object('status','invalid');end if;
 end if;
 select updated_at into base_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 if p_order is null or p_order='null'::jsonb then
  result:=she_v24_internal.roster_apply_ops(p_ops,p_count,p_documents,p_users,p_actor,base_time);
  if result is null then return jsonb_build_object('status','invalid');end if;
 end if;
 if result is null or result ? 'fallback' then
  select items into base_items from public.hanyang_safety_store where id='main_v1_roster_master';
  next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
  if next_items is null then return jsonb_build_object('status','invalid');end if;
  result:=she_v24_internal.cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 end if;
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $function$
;
revoke all on function public.she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid) to service_role;
-- END she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid)

-- BEGIN she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) md5=fb6daed7113bafb7f2feae7c03850c7f
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur_time timestamptz; rb public.she_v24_roster_revisions%rowtype; rc public.she_v24_roster_revisions%rowtype;
 v_ops jsonb; n integer; total integer; peek timestamptz; adds integer; dels integer; merged_count integer; docs jsonb; head jsonb;
 result jsonb; changed boolean; base_order jsonb; cur_order jsonb; locked boolean:=false; base_ok boolean:=false; bad integer;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 select updated_at into peek from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found or peek is not distinct from p_expected then
  select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
  if not found or cur_time is not distinct from p_expected then
   return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
  end if;
  locked:=true;
 end if;
 begin
  if p_batch is not null then
   with parts as materialized (
     select part_index,part_count,ops from public.she_v24_roster_delta_parts
     where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
     order by part_index for update
   )
   select (select count(*) from parts),(select max(part_count) from parts),
    (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
     from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
   into n,total,v_ops;
   if n=0 or n<>total then raise exception using errcode='P0001',message='merge_reject';end if;
  else
   v_ops:=p_ops;
  end if;
  if jsonb_typeof(v_ops) is distinct from 'array' or jsonb_array_length(v_ops)=0 or jsonb_array_length(v_ops)>40000
  or p_count>20000 then raise exception using errcode='P0001',message='merge_reject';end if;
  select x.* into rb from (select * from public.she_v24_roster_revisions order by rev desc offset 1 limit 30) x where x.rev=p_expected;
  if not found then raise exception using errcode='P0001',message='merge_reject';end if;
  select order_uids into base_order from public.she_v24_roster_revisions where order_uids is not null and rev<=p_expected order by rev desc limit 1;
  if base_order is null or jsonb_array_length(base_order)>20000
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(rb.documents)
  or p_users is distinct from rb.users
  then raise exception using errcode='P0001',message='merge_reject';end if;
  if exists(select 1 from jsonb_array_elements(v_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
  or (select count(distinct o->>'uid') from jsonb_array_elements(v_ops) o)<>jsonb_array_length(v_ops)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  with b as (select uid from jsonb_array_elements_text(base_order) e(uid))
  select count(*) filter(where o->>'kind'='add' and b.uid is not null or o->>'kind' in ('replace','delete') and b.uid is null),
         count(*) filter(where o->>'kind'='add'),count(*) filter(where o->>'kind'='delete')
    into bad,adds,dels from jsonb_array_elements(v_ops) o left join b on b.uid=o->>'uid';
  if bad>0 or jsonb_array_length(base_order)+adds-dels<>p_count then raise exception using errcode='P0001',message='merge_reject';end if;
  base_ok:=true;
 exception when others then
  null;
 end;
 if base_ok then
  if not locked then
   select updated_at into cur_time from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
   if not found or cur_time is not distinct from p_expected then base_ok:=false; end if;
  end if;
 end if;
 if base_ok then
  begin
   select * into rc from public.she_v24_roster_revisions where rev=cur_time;
   select order_uids into cur_order from public.she_v24_roster_revisions where order_uids is not null and rev<=cur_time order by rev desc limit 1;
   if rc.rev is null or cur_order is null
   or rb.users is distinct from rc.users or p_users is distinct from rc.users
   or public.she_v24_roster_doc_meta_v2(rb.documents) is distinct from public.she_v24_roster_doc_meta_v2(rc.documents)
   then raise exception using errcode='P0001',message='merge_reject';end if;
   with b as (select uid,ord from jsonb_array_elements_text(base_order) with ordinality e(uid,ord)),
   a as (select uid,ord from jsonb_array_elements_text(cur_order) with ordinality e(uid,ord)),
   diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid))
   select coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb)
     is distinct from cur_order
   into changed from diff;
   if changed is not false then raise exception using errcode='P0001',message='merge_reject';end if;
   select exists(
     select 1 from jsonb_array_elements(v_ops) o
     where (select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid') is distinct from
           coalesce((select w.item from public.she_v24_roster_workers w where w.uid=o->>'uid' and w.valid_from<=p_expected),
                    (select v.item from public.she_v24_roster_worker_versions v where v.uid=o->>'uid' and v.valid_from<=p_expected and v.valid_to>p_expected)))
   into changed;
   if changed then raise exception using errcode='P0001',message='merge_reject';end if;
   merged_count:=jsonb_array_length(cur_order)+adds-dels;
   docs:=rc.documents;
   if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_roster_v1' then
    head:=docs->0;
    if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
    if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
    if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
    docs:=jsonb_set(docs,'{0}',head,false);
   end if;
   if p_batch is not null then
    update public.she_v24_roster_delta_parts set expected_at=cur_time
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected;
   end if;
   result:=public.she_v24_roster_commit_v2(p_actor,p_session,cur_time,docs,rc.users,
    case when p_batch is null then v_ops end,null,merged_count,p_batch);
   if result->>'status' is distinct from 'ok' then raise exception using errcode='P0001',message='merge_reject';end if;
   return result||jsonb_build_object('merged',true,'base_updated_at',p_expected);
  exception when others then
   null;
  end;
 end if;
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$
;
revoke all on function public.she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) to service_role;
-- END she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean)

-- BEGIN she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb) md5=08bd625d2ef56b4a6815cb1ba1a18f6d
CREATE OR REPLACE FUNCTION public.she_v24_roster_stage_v2(p_actor uuid, p_session text, p_batch uuid, p_expected timestamp with time zone, p_index integer, p_total integer, p_ops jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare base_time timestamptz; first_part public.she_v24_roster_delta_parts%rowtype; bytes bigint; n bigint; part_bytes integer; part_ops integer;
begin
 if p_actor is null or p_batch is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or p_index is null or p_total is null or p_total not between 1 and 64 or p_index not between 0 and p_total-1
 or jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
 part_bytes:=octet_length(p_ops::text);part_ops:=jsonb_array_length(p_ops);
 if part_ops not between 1 and 2000 or part_bytes>1400000 then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 select updated_at into base_time from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 -- Do not wait for another actor's active final commit. Expired chunks are never eligible for commit.
 delete from public.she_v24_roster_delta_parts p where (p.actor_id,p.part_index) in
 (select q.actor_id,q.part_index from public.she_v24_roster_delta_parts q where q.expires_at<=clock_timestamp() order by q.expires_at limit 128 for update skip locked);
 select * into first_part from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=0;
 if p_index=0 and (not found or first_part.batch_id<>p_batch or first_part.session_hash<>p_session) then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor;
  first_part.batch_id:=p_batch;first_part.session_hash:=p_session;first_part.expected_at:=p_expected;
  first_part.part_count:=p_total;first_part.expires_at:=clock_timestamp()+interval '15 minutes';
 end if;
 if first_part.batch_id is distinct from p_batch or first_part.session_hash is distinct from p_session
 or first_part.expected_at is distinct from p_expected or first_part.part_count is distinct from p_total
 or first_part.expires_at is null or first_part.expires_at<=clock_timestamp() then return jsonb_build_object('status','incomplete');end if;
 if exists(select 1 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=p_index and ops is distinct from p_ops)
 then return jsonb_build_object('status','invalid');end if;
 select coalesce(sum(op_bytes),0),coalesce(sum(op_count),0) into bytes,n
 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index<>p_index;
 if bytes+part_bytes>24000000 or n+part_ops>40000 then return jsonb_build_object('status','invalid');end if;
 insert into public.she_v24_roster_delta_parts(actor_id,batch_id,session_hash,expected_at,part_index,part_count,ops,op_bytes,op_count,expires_at)
 values(p_actor,p_batch,p_session,p_expected,p_index,p_total,p_ops,part_bytes,part_ops,first_part.expires_at) on conflict(actor_id,part_index) do nothing;
 return jsonb_build_object('status','ok','part_index',p_index);
end $function$
;
revoke all on function public.she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb) to service_role;
-- END she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb)

-- BEGIN she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone) md5=473ab5a6dabfe7639df4ee6e5bd3129d
CREATE OR REPLACE FUNCTION public.she_v24_set_user_permission_v2(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb, p_expected_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; result jsonb;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_expected_updated_at is null or not she_permission_v2.validate(p_role,p_permissions) or p_status is null or p_status not in ('approved','blocked','pending','rejected') then return jsonb_build_object('code',400); end if;
 select * into a from public.she_v24_accounts where id=p_target for update;
 if not found or a.role='super_admin' then return jsonb_build_object('code',403); end if;
 if a.updated_at is distinct from p_expected_updated_at then return jsonb_build_object('code',409); end if;
 -- Until dependent gateways and UI have been verified, no newly delegated access is accepted.
 if exists(select 1 from unnest(array['nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty']) m where (case when m in ('health_followup','education_schedule','education_iris','education_history','education_regular','education_reports') then p_permissions ? m else p_permissions->m='true'::jsonb end) and not exists(select 1 from she_permission_v2.release_state s where s.module_id=m and s.enabled)) then return jsonb_build_object('code',423,'reason','gateway_activation_pending'); end if;
 result:=public.she_v24_set_user_audited_v2_internal(p_actor,p_target,p_role,p_status,p_permissions);
 if result->>'code'<>'200' then return result; end if;
 select * into a from public.she_v24_accounts where id=p_target;
 return jsonb_build_object('code',200,'verified',a.role=p_role and a.status=p_status and a.permissions=p_permissions,'updated_at',a.updated_at);
end $function$
;
revoke all on function public.she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone) to service_role;
-- END she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone)

-- BEGIN she_v24_special_form_v1(text,text) md5=78211319ece098fcbb413a14634ecfa3
CREATE OR REPLACE FUNCTION public.she_v24_special_form_v1(p_hash text, p_template text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare auth_result jsonb; a jsonb; raw bytea; stored bytea;
begin
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('code',401);end if;
 auth_result:=public.she_v24_gateway_auth(p_hash);
 if coalesce(auth_result->>'code','')<>'200' then return jsonb_build_object('code',coalesce((auth_result->>'code')::int,503));end if;
 a:=auth_result->'account';
 if not coalesce(a->>'role'='super_admin' or
   (a->>'role' in ('admin','viewer_admin') and a->'permissions'->'roster'='true'::jsonb),false)
   or not she_permission_v2.education_actor_allowed((a->>'id')::uuid,'education_schedule',false)
 then return jsonb_build_object('code',403);end if;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 if stored is not null then return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));end if;
 if p_template is null then return jsonb_build_object('code',200,'template',null);end if;
 -- Registration accepts the one known original only, regardless of caller.
 if length(p_template)<>46648 or p_template !~ '^[A-Za-z0-9+/]+={0,2}$' then return jsonb_build_object('code',400);end if;
 begin raw:=decode(p_template,'base64');exception when others then return jsonb_build_object('code',400);end;
 if octet_length(raw)<>34984 or encode(sha256(raw),'hex')<>'95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc' then return jsonb_build_object('code',400);end if;
 insert into she_edu_form_private.special_form(id,original_bytes) values(1,raw) on conflict(id) do nothing;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));
end $function$
;
revoke all on function public.she_v24_special_form_v1(text,text) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_special_form_v1(text,text) to service_role;
-- END she_v24_special_form_v1(text,text)

-- BEGIN she_v24_statistics(uuid,text) md5=bcd472f085795214b503877fac762469
CREATE OR REPLACE FUNCTION public.she_v24_statistics(p_actor uuid, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE first_day date; next_day date; today date=(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date; r jsonb; ev jsonb; edu jsonb; roster jsonb; safety jsonb; health jsonb; perf jsonb; roster_companies text[];
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_month IS NULL OR p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RETURN jsonb_build_object('code',400); END IF;
 first_day=(p_month||'-01')::date; next_day=(first_day+interval '1 month')::date;
 IF first_day>today THEN RETURN jsonb_build_object('code',400);END IF;
 SELECT jsonb_build_object('new_cases',count(*) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'new_workers',count(DISTINCT worker_uid) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'closed_cases',count(*) FILTER(WHERE closed_on>=first_day AND closed_on<next_day),'active_cases',count(*) FILTER(WHERE status NOT IN ('entered','closed')),'findings_available',false) INTO health FROM public.she_v24_health_followup_cases;
 SELECT jsonb_build_object('accident_cases',(SELECT count(*) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'accident_workers',(SELECT count(DISTINCT worker_key) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'penalty_cases',count(*),'penalty_workers',count(DISTINCT worker_key),'out1_cases',count(*) FILTER(WHERE level='1OUT'),'out1_workers',count(DISTINCT worker_key) FILTER(WHERE level='1OUT'),'out2_cases',count(*) FILTER(WHERE level='2OUT'),'out2_workers',count(DISTINCT worker_key) FILTER(WHERE level='2OUT')) INTO perf FROM public.she_v24_penalties WHERE NOT source_cancelled AND issued_on>=first_day AND issued_on<next_day;
 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(r)='array' THEN
 -- Extract only report inputs once. Company discovery includes unnamed and duplicate rows.
 WITH projected AS MATERIALIZED (
   SELECT ord, btrim(coalesce(x->>'name',''))<>'' AS named,
          coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) AS k,
          btrim(x->>'company') AS company, btrim(coalesce(x->>'resignDate','')) AS resigned,
          x->>'rehireDate' AS rehired, x->>'samsungStartDate' AS entered,
          ARRAY[btrim(coalesce(x->>'eduCommon','')),
                btrim(coalesce(x->>'edu13ho','')),
                btrim(coalesce(x->>'edu38ho','')),
                btrim(coalesce(x->>'edu4ho','')),
                btrim(coalesce(x->>'edu35ho','')),
                btrim(coalesce(x->>'eduClosed','')),
                btrim(coalesce(x->>'edu2ho','')),
                btrim(coalesce(x->>'eduCrane',''))] AS courses
   FROM jsonb_array_elements(r) WITH ORDINALITY t(x,ord)
 ), workers AS (
   SELECT DISTINCT ON(k) k,company,resigned,rehired,entered,courses
   FROM projected WHERE named ORDER BY k,ord
 ), active AS (SELECT * FROM workers WHERE resigned=''),
 -- Resolve each distinct display value once. Keep one narrow outcome row per worker.
 passed_values AS MATERIALIZED (
   SELECT coalesce(jsonb_object_agg(value,true) FILTER (WHERE
     coalesce(((regexp_match(value, '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric >= 8,false)), '{}'::jsonb) passed
   FROM (SELECT DISTINCT v AS value FROM (SELECT DISTINCT courses FROM active) combinations CROSS JOIN LATERAL unnest(courses) AS c(v)) distinct_values
 ), course_flags AS (
   SELECT coalesce(company,'') AS company,
   passed ? courses[1] f0,
   passed ? courses[2] f1,
   passed ? courses[3] f2,
   passed ? courses[4] f3,
   passed ? courses[5] f4,
   passed ? courses[6] f5,
   passed ? courses[7] f6,
   passed ? courses[8] f7
   FROM active CROSS JOIN passed_values
 ), progress AS MATERIALIZED (
   SELECT *, (f0 AND f1 AND f2 AND f3 AND f4) done FROM course_flags
 ),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE entered ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(entered,7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE rehired ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(rehired,7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE resigned ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(resigned,7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT count(*) FROM progress WHERE done),'five_incomplete',(SELECT count(*) FROM progress WHERE NOT done),'five_scope',(SELECT jsonb_build_object('target',count(*),'complete',count(*) FILTER(WHERE done),'incomplete',count(*) FILTER(WHERE NOT done),'unassigned',count(*) FILTER(WHERE company='')) FROM progress WHERE company<>'한양이엔지'),'five_course_counts',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4)) END FROM progress WHERE company<>'한양이엔지'),'courses',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4),'eduClosed',count(*) FILTER (WHERE f5),'edu2ho',count(*) FILTER (WHERE f6),'eduCrane',count(*) FILTER (WHERE f7)) END FROM progress),'companies',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.total DESC,c.company),'[]'::jsonb) FROM (SELECT company,count(*) total,count(*) FILTER(WHERE done) done FROM progress WHERE company<>'' AND company<>'한양이엔지' GROUP BY company) c),'company_unassigned',(SELECT count(*) FROM active WHERE coalesce(company,'')=''),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END),
 (SELECT array_agg(DISTINCT company) FROM projected)
 INTO roster,edu,roster_companies;
 END IF;
 SELECT jsonb_build_object('nonconformity',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day),'work_stopped',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day AND work_stopped),'recurrence',(SELECT count(*) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day)) INTO safety;
 WITH names AS (SELECT unnest(roster_companies) AS company UNION SELECT btrim(company) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day UNION SELECT btrim(company) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day), nc AS (SELECT btrim(company) company,count(*) nonconformity,count(*) FILTER(WHERE work_stopped) work_stopped FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day GROUP BY btrim(company)), rp AS (SELECT btrim(company) company,count(*) recurrence FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day GROUP BY btrim(company))
 SELECT safety||jsonb_build_object('companies',coalesce(jsonb_agg(jsonb_build_object('company',n.company,'nonconformity',coalesce(nc.nonconformity,0),'work_stopped',coalesce(nc.work_stopped,0),'recurrence',coalesce(rp.recurrence,0)) ORDER BY coalesce(nc.nonconformity,0) DESC,n.company) FILTER(WHERE n.company<>'' AND n.company<>'한양이엔지'),'[]'::jsonb),'unassigned_recurrence',coalesce(max(rp.recurrence) FILTER(WHERE n.company=''),0),'unassigned_nonconformity',coalesce(max(nc.nonconformity) FILTER(WHERE n.company=''),0)) INTO safety FROM names n LEFT JOIN nc USING(company) LEFT JOIN rp USING(company);
 RETURN jsonb_build_object('code',200,'month',p_month,'as_of',today,'safety',safety,'health',health,'roster',roster,'education',edu,'performance',perf);
END $function$
;
revoke all on function public.she_v24_statistics(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_statistics(uuid,text) to service_role;
-- END she_v24_statistics(uuid,text)

-- BEGIN she_edu_history_v1.number_or_null(jsonb) md5=a78d86b9a222e6ee873c0709e13ccf07
CREATE OR REPLACE FUNCTION she_edu_history_v1.number_or_null(v jsonb)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when jsonb_typeof(v)='number' then
   case when (v#>>'{}')::numeric between 0 and 24 then (v#>>'{}')::numeric end end
$function$
;
revoke all on function she_edu_history_v1.number_or_null(jsonb) from public, anon, authenticated, service_role;
grant execute on function she_edu_history_v1.number_or_null(jsonb) to service_role;
-- END she_edu_history_v1.number_or_null(jsonb)

-- BEGIN she_edu_history_v1.source_changed() md5=668ecb44d89d39709665e97883ecb131
CREATE OR REPLACE FUNCTION she_edu_history_v1.source_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='DELETE' then perform she_edu_history_v1.sync(old.items,'[]'::jsonb); return old;
 elsif tg_op='INSERT' then perform she_edu_history_v1.sync('[]'::jsonb,new.items); return new;
 else perform she_edu_history_v1.sync(old.items,new.items); return new; end if;
end $function$
;
revoke all on function she_edu_history_v1.source_changed() from public, anon, authenticated, service_role;
grant execute on function she_edu_history_v1.source_changed() to service_role;
-- END she_edu_history_v1.source_changed()

-- BEGIN she_edu_history_v1.sync(jsonb,jsonb) md5=06a6b0c4bbe554d080286879eaf8a331
CREATE OR REPLACE FUNCTION she_edu_history_v1.sync(old_items jsonb, new_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec record; e jsonb; event_course text; event_day text;
begin
 -- Detoast the two input arrays once. Compare event IDs and positions using
 -- small scalar projections, never materialize full completed-event JSON in CTEs.
 -- The only attendee arrays expanded below belong to changed completed events.
 old_items:=case when jsonb_typeof(old_items)='array' then old_items||'[]'::jsonb else '[]'::jsonb end;
 new_items:=case when jsonb_typeof(new_items)='array' then new_items||'[]'::jsonb else '[]'::jsonb end;
 -- Fast path: a routine registration or scheduled edit has no completed-event
 -- changes. Compare only completed education using PostgreSQL's native JSON
 -- path engine; avoid building per-event tuples or expanding participants.
 old_items:=jsonb_path_query_array(old_items,'$[*] ? (@.status == "completed" && (!exists(@.kind) || @.kind == null || @.kind == "education"))');
 new_items:=jsonb_path_query_array(new_items,'$[*] ? (@.status == "completed" && (!exists(@.kind) || @.kind == null || @.kind == "education"))');
 if old_items=new_items then return; end if;
 for rec in
 with previous as materialized (
  select old_items#>>array[i::text,'id'] as id,i as idx
  from generate_series(0,jsonb_array_length(old_items)-1) i
  where old_items#>>array[i::text,'status']='completed'
    and coalesce(old_items#>>array[i::text,'kind'],'education')='education'
    and coalesce(old_items#>>array[i::text,'id'],'')<>''
 ), incoming as materialized (
  select new_items#>>array[i::text,'id'] as id,i as idx
  from generate_series(0,jsonb_array_length(new_items)-1) i
  where new_items#>>array[i::text,'status']='completed'
    and coalesce(new_items#>>array[i::text,'kind'],'education')='education'
    and coalesce(new_items#>>array[i::text,'id'],'')<>''
 )
 select coalesce(i.id,p.id) id, new_items->i.idx item
 from previous p full join incoming i using(id)
 where p.idx is null or i.idx is null or old_items->p.idx is distinct from new_items->i.idx
 loop
  -- Replacement is scoped to one changed event; FK removes its former projection.
  delete from she_edu_history_v1.events where event_id=rec.id;
  e:=rec.item;
  if e is null then continue; end if;
  event_course:=coalesce(e->>'courseKey','');
  event_day:=coalesce(e->>'date','');
  insert into she_edu_history_v1.events(event_id,event_date,course_key,title,education_batch,regular_detail,planned_hours,confirmed_at)
  values(rec.id,event_day,event_course,coalesce(e->>'title',''),coalesce(e->>'educationBatch',''),
    coalesce(e->>'regularDetail',''),she_edu_history_v1.number_or_null(e->'hours'),nullif(e->>'confirmedAt',''));
  insert into she_edu_history_v1.attendance(event_id,worker_key,course_key,event_date,outcome,actual_hours,reason,note)
  select rec.id,k,event_course,event_day,s,
    case when s='attended' then coalesce(she_edu_history_v1.number_or_null(e->'attendeeActualHours'->k),she_edu_history_v1.number_or_null(e->'hours'))
         when s='partial' then coalesce(she_edu_history_v1.number_or_null(e->'attendeeActualHours'->k),she_edu_history_v1.number_or_null(e->'attendeeDetails'->k->'hours'))
         when s in ('absent','cancelled','postponed') then 0 else null end,
    nullif(e->'attendeeDetails'->k->>'reason',''),nullif(e->'attendeeDetails'->k->>'note','')
  from (
   select keys.k,case when e->'attendeeOutcomes'->>k in ('attended','partial','absent','cancelled','postponed') then e->'attendeeOutcomes'->>k
                 when confirmed.k is not null then 'attended' else 'unknown' end s
   from (
    select distinct v as k
    from jsonb_array_elements_text(case when jsonb_typeof(e->'attendeeKeys')='array' then e->'attendeeKeys' else '[]'::jsonb end) v
    where v like 'worker:%' or v like 'uid:%'
   ) keys
   left join (
    select distinct v as k from jsonb_array_elements_text(case when jsonb_typeof(e->'confirmedKeys')='array' then e->'confirmedKeys' else '[]'::jsonb end) v
   ) confirmed using(k)
  ) rows;
 end loop;
end $function$
;
revoke all on function she_edu_history_v1.sync(jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function she_edu_history_v1.sync(jsonb,jsonb) to service_role;
-- END she_edu_history_v1.sync(jsonb,jsonb)

-- BEGIN she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean) md5=212e68923a20a3ed9ae1b6dd6b2bb2b0
CREATE OR REPLACE FUNCTION she_permission_v2.module_allowed(p_role text, p_status text, p_permissions jsonb, p_module text, p_write boolean, p_maintenance boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select coalesce(case
 when p_status is distinct from 'approved' or p_write is null or p_module not in ('nonconformity','recurrence','accident','penalty') then false
 when p_role='super_admin' then true
 when p_maintenance is distinct from false then false
 when p_role not in ('admin','viewer_admin') then false
 when p_permissions->p_module is distinct from 'true'::jsonb then false
 when p_write then p_role='admin' and p_permissions->(p_module||'_write')='true'::jsonb
 else true end,false)
$function$
;
revoke all on function she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean) from public, anon, authenticated, service_role;
grant execute on function she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean) to service_role;
-- END she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean)

-- BEGIN she_permission_v2.validate(text,jsonb) md5=5110f2face4b187dacc3e56f8a0c89aa
CREATE OR REPLACE FUNCTION she_permission_v2.validate(p_role text, p_permissions jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare k text; allowed text[]:=array['safety','health','roster','education','nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty'];
begin
 if p_role is null or p_role not in ('worker','admin','viewer_admin') or jsonb_typeof(p_permissions) is distinct from 'object' then return false; end if;
 if exists(select 1 from jsonb_object_keys(p_permissions) x(key) where not (x.key=any(allowed) or x.key=any(array(select m||'_write' from unnest(allowed) m)))) then return false; end if;
 if p_permissions ?| array['education_schedule','education_iris','education_history','education_regular','education_reports'] then
   if p_permissions->'education' is distinct from 'false'::jsonb or p_permissions->'education_write' is distinct from 'false'::jsonb then return false;end if;
   if not (p_permissions ?& array['education_schedule','education_iris','education_history','education_regular','education_reports']) then return false;end if;
 end if;
 foreach k in array allowed loop
   if k in ('education_schedule','education_iris','education_history','education_regular','education_reports') and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue;end if;
   if k in ('education_history','education_regular') and p_permissions->(k||'_write')='true'::jsonb then return false;end if;
   if k in ('accident','penalty') and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue; end if;
   if k='health_followup' and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue; end if;
   if jsonb_typeof(p_permissions->k) is distinct from 'boolean' or jsonb_typeof(p_permissions->(k||'_write')) is distinct from 'boolean' then return false; end if;
   if p_permissions->(k||'_write')='true'::jsonb and (p_role<>'admin' or p_permissions->k<>'true'::jsonb) then return false; end if;
   if k in ('nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty') and p_permissions->k='true'::jsonb and p_role not in ('admin','viewer_admin') then return false; end if;
 end loop;
 return true;
end $function$
;
revoke all on function she_permission_v2.validate(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function she_permission_v2.validate(text,jsonb) to service_role;
-- END she_permission_v2.validate(text,jsonb)

-- BEGIN she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamp with time zone) md5=9a3a841c45bc40465f8abd9adad09e1f
CREATE OR REPLACE FUNCTION she_v24_internal.roster_apply_ops(p_ops jsonb, p_count integer, p_documents jsonb, p_users jsonb, p_actor uuid, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur_order jsonb; cur public.she_v24_roster_revisions%rowtype; nops integer; adds integer; dels integer;
  same_items boolean; new_time timestamptz; new_order jsonb;
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or p_count is null or p_count not between 0 and 20000
     or jsonb_array_length(p_ops) > 40000 then
    return null;
  end if;
  select * into cur from public.she_v24_roster_revisions where rev = p_base;
  select order_uids into cur_order from public.she_v24_roster_revisions
  where order_uids is not null and rev <= p_base order by rev desc limit 1;
  if cur.rev is null or cur_order is null or jsonb_array_length(cur_order) > 20000 then
    return jsonb_build_object('fallback', true);
  end if;
  nops := jsonb_array_length(p_ops);
  if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
      or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
      or coalesce(o->>'kind','') not in ('add','replace','delete')
      or (o->>'kind'='delete' and o ? 'item')
      or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
        or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
     or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops) o) <> nops then
    return null;
  end if;
  select count(*) filter (where o->>'kind'='add' and w.uid is not null or o->>'kind' in ('replace','delete') and w.uid is null),
         count(*) filter (where o->>'kind'='add'), count(*) filter (where o->>'kind'='delete'),
         coalesce(bool_and(o->>'kind'='replace' and w.item_md5 = md5((o->'item')::text)), true)
    into nops, adds, dels, same_items
    from jsonb_array_elements(p_ops) o left join public.she_v24_roster_workers w on w.uid = o->>'uid';
  if nops > 0 or jsonb_array_length(cur_order) + adds - dels <> p_count then
    return null;
  end if;
  if same_items and cur.documents = p_documents and cur.users = p_users then
    return jsonb_build_object('status','ok','id','main_v1_roster_master','updated_at',p_base,'unchanged',true);
  end if;
  new_time := greatest(clock_timestamp(), p_base + interval '1 microsecond');
  with o as materialized (
    select x.value op, x.ord, x.value->>'uid' uid, x.value->>'kind' kind from jsonb_array_elements(p_ops) with ordinality x(value, ord)
  ), ch as materialized (
    select o.uid, o.kind, o.op->'item' item, md5((o.op->'item')::text) h from o
    left join public.she_v24_roster_workers w on w.uid = o.uid
    where o.kind = 'delete' or w.item_md5 is distinct from md5((o.op->'item')::text)
  ), ver as (
    insert into public.she_v24_roster_worker_versions (uid, item, valid_from, valid_to)
    select w.uid, w.item, w.valid_from, new_time from public.she_v24_roster_workers w join ch on ch.uid = w.uid
    returning 1
  ), del as (
    delete from public.she_v24_roster_workers w using ch where ch.kind = 'delete' and w.uid = ch.uid returning 1
  ), up as (
    insert into public.she_v24_roster_workers (uid, item, item_md5, valid_from)
    select uid, item, h, new_time from ch where kind <> 'delete'
    on conflict (uid) do update set item = excluded.item, item_md5 = excluded.item_md5, valid_from = excluded.valid_from
    returning 1
  )
  select (select count(*) from ver) + (select count(*) from del) + (select count(*) from up) into nops;
  if adds > 0 or dels > 0 then
    select coalesce(jsonb_agg(to_jsonb(u) order by k), '[]'::jsonb) into new_order from (
      select e.uid u, e.ord k from jsonb_array_elements_text(cur_order) with ordinality e(uid, ord)
      where not exists (select 1 from jsonb_array_elements(p_ops) d where d->>'kind'='delete' and d->>'uid'=e.uid)
      union all
      select x.value->>'uid', 1000000 + x.ord from jsonb_array_elements(p_ops) with ordinality x(value, ord)
      where x.value->>'kind'='add') z;
  end if;
  insert into public.she_v24_roster_revisions (rev, actor_id, documents, users, order_uids, item_count)
  values (new_time, p_actor, p_documents, p_users, new_order, p_count);
  update public.hanyang_safety_store_base set documents = p_documents, users = p_users, updated_at = new_time, items = '[]'::jsonb
   where id = 'main_v1_roster_master';
  return jsonb_build_object('status','ok','id','main_v1_roster_master','updated_at',new_time);
end $function$
;
revoke all on function she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamp with time zone) to service_role;
-- END she_v24_internal.roster_apply_ops(jsonb,integer,jsonb,jsonb,uuid,timestamp with time zone)

-- BEGIN she_v24_internal.roster_write(jsonb,timestamp with time zone,jsonb,jsonb,uuid) md5=293d9e45482d594eb81e226ae32f5c15
CREATE OR REPLACE FUNCTION she_v24_internal.roster_write(p_items jsonb, p_rev timestamp with time zone, p_documents jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare len integer; bad boolean; new_order jsonb; cur_order jsonb; n_changed integer := 0; n_gone integer := 0;
  item_count integer;
begin
  if p_rev is null or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'roster write needs revision, documents and users';
  end if;
  select order_uids into cur_order from public.she_v24_roster_revisions
  where order_uids is not null order by rev desc limit 1;
  if p_items is null then
    item_count := coalesce(jsonb_array_length(cur_order), 0);
  else
    if jsonb_typeof(p_items) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'roster items must be an array';
    end if;
    len := jsonb_array_length(p_items);
    if len > 20000 then raise exception using errcode = '22023', message = 'roster limit is 20000 workers'; end if;
    select coalesce(bool_or(not v), false) or count(distinct u) <> len,
           coalesce(jsonb_agg(to_jsonb(u) order by i), '[]'::jsonb)
      into bad, new_order
      from (select i, e->>'uid' u, jsonb_typeof(e) = 'object' and jsonb_typeof(e->'uid') is not distinct from 'string'
                   and length(e->>'uid') between 1 and 100 v
            from (select i, p_items->i e from generate_series(0, len-1) i offset 0) s0 offset 0) s;
    if bad then
      raise exception using errcode = '22023', message = 'every roster item needs a unique uid';
    end if;
    with inc as materialized (
      select i, p_items->i->>'uid' uid, md5((p_items->i)::text) h from generate_series(0, len-1) i
    ), ch as materialized (
      select inc.i, inc.uid, inc.h from inc
      left join public.she_v24_roster_workers w on w.uid = inc.uid
      where w.item_md5 is distinct from inc.h
    ), gone as materialized (
      select w.uid from public.she_v24_roster_workers w
      where not exists (select 1 from inc where inc.uid = w.uid)
    ), ver as (
      insert into public.she_v24_roster_worker_versions (uid, item, valid_from, valid_to)
      select w.uid, w.item, w.valid_from, p_rev from public.she_v24_roster_workers w
      where w.valid_from < p_rev and (w.uid in (select uid from ch) or w.uid in (select uid from gone))
      returning 1
    ), del as (
      delete from public.she_v24_roster_workers w using gone g where w.uid = g.uid returning 1
    ), up as (
      insert into public.she_v24_roster_workers (uid, item, item_md5, valid_from)
      select ch.uid, p_items->ch.i, ch.h, p_rev from ch
      on conflict (uid) do update set item = excluded.item, item_md5 = excluded.item_md5, valid_from = excluded.valid_from
      returning 1
    )
    select (select count(*) from ch), (select count(*) from gone),
           (select count(*) from ver) + (select count(*) from del) + (select count(*) from up)
      into n_changed, n_gone, item_count;
    item_count := len;
  end if;
  insert into public.she_v24_roster_revisions (rev, actor_id, documents, users, order_uids, item_count)
  values (p_rev, p_actor, p_documents, p_users,
          case when p_items is not null and new_order is distinct from cur_order then new_order end, item_count)
  on conflict (rev) do update set
    documents = excluded.documents, users = excluded.users, item_count = excluded.item_count,
    order_uids = coalesce(excluded.order_uids, public.she_v24_roster_revisions.order_uids),
    actor_id = coalesce(excluded.actor_id, public.she_v24_roster_revisions.actor_id);
  return jsonb_build_object('changed', n_changed, 'deleted', n_gone, 'item_count', item_count);
end $function$
;
revoke all on function she_v24_internal.roster_write(jsonb,timestamp with time zone,jsonb,jsonb,uuid) from public, anon, authenticated, service_role;
grant execute on function she_v24_internal.roster_write(jsonb,timestamp with time zone,jsonb,jsonb,uuid) to service_role;
-- END she_v24_internal.roster_write(jsonb,timestamp with time zone,jsonb,jsonb,uuid)

-- Privileges only (body already matches production).
-- she_v24_issue_single_session(uuid,text,text,uuid): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_issue_single_session(uuid,text,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_issue_single_session(uuid,text,text,uuid) to service_role;
-- she_v24_nc_create_v2(uuid,uuid,jsonb): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_nc_create_v2(uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_nc_create_v2(uuid,uuid,jsonb) to service_role;
-- she_v24_nc_update_v2(uuid,uuid,bigint,jsonb): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_nc_update_v2(uuid,uuid,bigint,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_nc_update_v2(uuid,uuid,bigint,jsonb) to service_role;
-- she_v24_read_store_delta(text,timestamp with time zone): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_read_store_delta(text,timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_read_store_delta(text,timestamp with time zone) to service_role;
-- she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer) to service_role;
-- she_v24_roster_read_delta_v2(timestamp with time zone): {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} -> {postgres=X/postgres,service_role=X/postgres}
revoke all on function public.she_v24_roster_read_delta_v2(timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.she_v24_roster_read_delta_v2(timestamp with time zone) to service_role;

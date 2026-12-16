-- =====================================================================
-- Production function snapshot (Supabase project ahmqthuympannqsrszvv)
-- Taken: 2026-12-16
--
-- THIS IS A SNAPSHOT, NOT A MIGRATION. Do not run it blindly against any
-- database: it records what production contained on the date above for 34
-- public.she_v24_* functions that had no definition anywhere in this repo.
-- Applying it would overwrite whatever definition a target database has.
--
-- How it was produced (read-only):
--   select p.oid::regprocedure::text sig,
--          md5(pg_get_functiondef(p.oid)) h,
--          pg_get_functiondef(p.oid) def,
--          p.proacl
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = any(array[...]);
-- Each definition below is pg_get_functiondef() output, byte for byte
-- (one function, she_v24_record_failed_login, contains CRLF line endings in
-- its body; they are kept on purpose). Functions appear in proname order.
--
-- Privileges: every one of the 34 functions had
--   proacl = {postgres=X/postgres,service_role=X/postgres}
-- (owner postgres). The revoke/grant pair after each definition reproduces
-- that ACL exactly: nothing for PUBLIC, anon or authenticated; EXECUTE for
-- service_role; the owner keeps its implicit privilege.
--
-- Verification:
--   Each function sits between
--     -- BEGIN <regprocedure signature> md5=<md5 of pg_get_functiondef>
--     -- END <regprocedure signature>
--   The definition text is everything after the BEGIN line up to (not
--   including) the line holding only ';'. Run
--     python3 scripts/verify-live-snapshot.py
--   to recompute md5(definition) and compare with the recorded value, and
--   compare the printed list with production:
--     select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid))
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public' and p.proname like 'she_v24_%' order by 1;
--   On 2026-12-16 all 34 matched production.
-- =====================================================================

-- BEGIN she_v24_claim_browser_load_qa(text) md5=80819ae73e0de323c7d5c45cdb131b6e
CREATE OR REPLACE FUNCTION public.she_v24_claim_browser_load_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
revoke all on function public.she_v24_claim_browser_load_qa(text) from public, anon, authenticated;
grant execute on function public.she_v24_claim_browser_load_qa(text) to service_role;
-- END she_v24_claim_browser_load_qa(text)

-- BEGIN she_v24_claim_browser_retest_qa(text) md5=f26e48266743f9e4dca432ef11be369c
CREATE OR REPLACE FUNCTION public.she_v24_claim_browser_retest_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
revoke all on function public.she_v24_claim_browser_retest_qa(text) from public, anon, authenticated;
grant execute on function public.she_v24_claim_browser_retest_qa(text) to service_role;
-- END she_v24_claim_browser_retest_qa(text)

-- BEGIN she_v24_claim_final_permission_qa(text) md5=f346b0b8821fbe4a31f089042d5d5c67
CREATE OR REPLACE FUNCTION public.she_v24_claim_final_permission_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
revoke all on function public.she_v24_claim_final_permission_qa(text) from public, anon, authenticated;
grant execute on function public.she_v24_claim_final_permission_qa(text) to service_role;
-- END she_v24_claim_final_permission_qa(text)

-- BEGIN she_v24_claim_isolated_qa(text) md5=9ec9aa9da030c0aea9d828a7c4330810
CREATE OR REPLACE FUNCTION public.she_v24_claim_isolated_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
revoke all on function public.she_v24_claim_isolated_qa(text) from public, anon, authenticated;
grant execute on function public.she_v24_claim_isolated_qa(text) to service_role;
-- END she_v24_claim_isolated_qa(text)

-- BEGIN she_v24_community_search(text,text,integer) md5=2aeea962cfdd05c754a4ed3a04d1110b
CREATE OR REPLACE FUNCTION public.she_v24_community_search(p_board text, p_search text, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with filtered as (select id,board,category,title,author_name,status,pinned,views,created_at,version from public.she_v24_community_posts where board=p_board and deleted_at is null and (strpos(lower(title),lower(p_search))>0 or strpos(lower(body),lower(p_search))>0)),
 paged as (select * from filtered order by pinned desc,created_at desc,id offset greatest(0,p_offset) limit 20)
 select jsonb_build_object('posts',coalesce((select jsonb_agg(to_jsonb(paged) order by pinned desc,created_at desc,id) from paged),'[]'::jsonb),'total',(select count(*) from filtered)); $function$
;
revoke all on function public.she_v24_community_search(text,text,integer) from public, anon, authenticated;
grant execute on function public.she_v24_community_search(text,text,integer) to service_role;
-- END she_v24_community_search(text,text,integer)

-- BEGIN she_v24_community_view(uuid,text) md5=d805adc0690ab7e9582dc3ad9e6f5d85
CREATE OR REPLACE FUNCTION public.she_v24_community_view(p_id uuid, p_board text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ update public.she_v24_community_posts set views=views+1 where id=p_id and board=p_board and deleted_at is null; $function$
;
revoke all on function public.she_v24_community_view(uuid,text) from public, anon, authenticated;
grant execute on function public.she_v24_community_view(uuid,text) to service_role;
-- END she_v24_community_view(uuid,text)

-- BEGIN she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb) md5=8f0718e91d83a6554c61856afaafeca2
CREATE OR REPLACE FUNCTION public.she_v24_confirm_iris(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid, p_outcomes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; sched public.hanyang_safety_store%ROWTYPE; roster public.hanyang_safety_store%ROWTYPE;
 ev jsonb; workers jsonb; events jsonb; idx integer; wi integer; n integer; k text; outcome text; w jsonb; uid text; seen text[]:=ARRAY[]::text[];
 day date; today date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date; ts timestamptz;
 completed jsonb:='[]'::jsonb; public_outcomes jsonb:='{}'::jsonb;
 done_count integer:=0; absent_count integer:=0; bp_count integer:=0; preserved integer:=0;
 hc public.she_v24_health_followup_cases%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT (a.role='super_admin' OR (a.role='admin' AND coalesce((a.permissions->>'education')::boolean,false) AND coalesce((a.permissions->>'education_write')::boolean,false))) THEN RAISE EXCEPTION '홍채 확정 권한 없음' USING ERRCODE='42501'; END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF length(coalesce(p_event_id,'')) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR jsonb_typeof(p_outcomes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '확정 요청 오류'; END IF;
 SELECT * INTO sched FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND OR sched.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION '일정 변경됨'; END IF;
 SELECT * INTO roster FROM public.hanyang_safety_store WHERE id='main_v1_roster_master' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '연명부 없음'; END IF;
 events:=sched.items;workers:=roster.items;
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR jsonb_typeof(workers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '데이터 형식 오류'; END IF;
 SELECT count(*),min((ord-1)::integer) INTO n,idx FROM jsonb_array_elements(events) WITH ORDINALITY x(e,ord) WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RAISE EXCEPTION '일정 식별 불가'; END IF;
 ev:=events->idx;
 IF ev->>'kind' IS DISTINCT FROM 'iris' OR coalesce(ev->>'irisProgress','') NOT IN ('scheduled','ongoing') OR coalesce(ev->>'status','')<>'scheduled' OR coalesce(ev->>'confirmedAt','')<>'' THEN RAISE EXCEPTION '확정 가능한 홍채 일정 아님'; END IF;
 IF coalesce(ev->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '일정 날짜 오류'; END IF;
 day:=(ev->>'date')::date;
 IF day>today THEN RAISE EXCEPTION '미래 일정 확정 불가'; END IF;
 IF jsonb_typeof(ev->'attendeeKeys') IS DISTINCT FROM 'array' OR jsonb_array_length(ev->'attendeeKeys') NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION '대상자 오류'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_outcomes))<>jsonb_array_length(ev->'attendeeKeys') OR
 (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(ev->'attendeeKeys'))<>jsonb_array_length(ev->'attendeeKeys') THEN RAISE EXCEPTION '대상자별 결과 필요'; END IF;
 FOR k IN SELECT jsonb_array_elements_text(ev->'attendeeKeys') LOOP
   outcome:=p_outcomes->>k;
   IF outcome IS NULL OR outcome NOT IN ('done','absent','bp') THEN RAISE EXCEPTION '등록 결과 또는 취소 사유 확인 필요'; END IF;
   IF outcome='absent' THEN absent_count:=absent_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'absent');CONTINUE; END IF;
   IF k NOT LIKE 'worker:%' AND k NOT LIKE 'uid:%' THEN RAISE EXCEPTION '근로자 식별 오류'; END IF;
   SELECT count(*),min((ord-1)::integer) INTO n,wi FROM jsonb_array_elements(workers) WITH ORDINALITY x(v,ord)
   WHERE CASE WHEN k LIKE 'worker:%' THEN v->>'workerNo'=substring(k from 8) ELSE coalesce(v->>'uid',v->>'_uid',v->>'id')=substring(k from 5) END;
   IF n<>1 THEN RAISE EXCEPTION '근로자 식별 불가 또는 중복'; END IF;
   w:=workers->wi;uid:=w->>'uid';
   IF length(coalesce(uid,'')) NOT BETWEEN 1 AND 100 OR uid=ANY(seen) OR (SELECT count(*) FROM jsonb_array_elements(workers) v WHERE v->>'uid'=uid)<>1 THEN RAISE EXCEPTION '근로자 고유번호 확인 필요'; END IF;
   seen:=array_append(seen,uid);
   IF coalesce(btrim(w->>'resignDate'),'')<>'' OR coalesce(btrim(w->>'name'),'')='' OR EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) f WHERE coalesce((regexp_match(coalesce(w->>f,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8) THEN RAISE EXCEPTION '재직 및 필수 5종 이수 확인 필요'; END IF;
   IF outcome='done' THEN
     SELECT * INTO hc FROM public.she_v24_health_followup_cases WHERE worker_uid=uid AND closed_on IS NULL FOR UPDATE;
     IF FOUND AND hc.status<>'cleared' THEN RAISE EXCEPTION '입사 가능 확인이 필요한 대상자 포함'; END IF;
     IF coalesce(btrim(w->>'samsungStartDate'),'')='' THEN
       workers:=jsonb_set(workers,ARRAY[wi::text,'samsungStartDate'],to_jsonb(day::text),true);done_count:=done_count+1;
     ELSE preserved:=preserved+1; END IF;
     completed:=completed||jsonb_build_array(k);public_outcomes:=public_outcomes||jsonb_build_object(k,'attended');
   ELSE
     IF coalesce(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '이미 물산입사일이 있는 대상자는 혈압취소 등록 불가'; END IF;
     INSERT INTO public.she_v24_health_followup_cases AS c(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
     VALUES(uid,coalesce(w->>'workerNo',''),w->>'name',coalesce(w->>'company',''),day,day,'bp','hold',today,p_actor)
     ON CONFLICT(worker_uid) WHERE closed_on IS NULL DO UPDATE SET
       status=CASE WHEN c.status='cleared' THEN 'hold' ELSE c.status END,
       next_action=CASE WHEN c.status='cleared' THEN today ELSE coalesce(c.next_action,today) END,
       version=c.version+1,updated_at=clock_timestamp()
     RETURNING * INTO hc;
     INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note)
     VALUES(hc.id,p_actor,today,hc.status,hc.next_action,'홍채등록 혈압취소 (일정일: '||day::text||')');
     bp_count:=bp_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'cancelled');
   END IF;
 END LOOP;
 ts:=greatest(clock_timestamp(),sched.updated_at+interval '1 microsecond',roster.updated_at+interval '1 microsecond');
 ev:=ev||jsonb_build_object('status','completed','irisProgress','completed','confirmedAt',ts,'confirmedBy',p_actor,'confirmedKeys',completed,'attendeeOutcomes',public_outcomes);
 events:=jsonb_set(events,ARRAY[idx::text],ev,false);
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(sched.id,p_actor,to_jsonb(sched));
 IF done_count>0 THEN
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(roster.id,p_actor,to_jsonb(roster));
  UPDATE public.hanyang_safety_store SET items=workers,updated_at=ts WHERE id=roster.id;
 END IF;
 PERFORM set_config('she.iris_confirm_event',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=events,updated_at=ts WHERE id=sched.id;
 PERFORM set_config('she.iris_confirm_event','',true);
 RETURN jsonb_build_object('status','completed','added',done_count,'preserved',preserved,'absent',absent_count,'bp',bp_count);
END $function$
;
revoke all on function public.she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb) to service_role;
-- END she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb)

-- BEGIN she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb) md5=10114cfc1f9d02e71828515aac3e4832
CREATE OR REPLACE FUNCTION public.she_v24_confirm_iris_v2(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid, p_outcomes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; sched public.hanyang_safety_store%ROWTYPE; roster public.hanyang_safety_store%ROWTYPE;
 ev jsonb; workers jsonb; events jsonb; idx integer; wi integer; n integer; k text; outcome text; w jsonb; uid text; seen text[]:=ARRAY[]::text[];
 day date; today date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date; ts timestamptz;
 completed jsonb:='[]'::jsonb; public_outcomes jsonb:='{}'::jsonb;
 done_count integer:=0; absent_count integer:=0; bp_count integer:=0; preserved integer:=0;
 hc public.she_v24_health_followup_cases%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT she_permission_v2.education_allowed(a.role,a.status,a.permissions,'education_iris',true) THEN RAISE EXCEPTION '홍채 확정 권한 없음' USING ERRCODE='42501'; END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF length(coalesce(p_event_id,'')) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR jsonb_typeof(p_outcomes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '확정 요청 오류'; END IF;
 SELECT * INTO sched FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND OR sched.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION '일정 변경됨'; END IF;
 SELECT * INTO roster FROM public.hanyang_safety_store WHERE id='main_v1_roster_master' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '연명부 없음'; END IF;
 events:=sched.items;workers:=roster.items;
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR jsonb_typeof(workers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '데이터 형식 오류'; END IF;
 SELECT count(*),min((ord-1)::integer) INTO n,idx FROM jsonb_array_elements(events) WITH ORDINALITY x(e,ord) WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RAISE EXCEPTION '일정 식별 불가'; END IF;
 ev:=events->idx;
 IF ev->>'kind' IS DISTINCT FROM 'iris' OR coalesce(ev->>'irisProgress','') NOT IN ('scheduled','ongoing') OR coalesce(ev->>'status','')<>'scheduled' OR coalesce(ev->>'confirmedAt','')<>'' THEN RAISE EXCEPTION '확정 가능한 홍채 일정 아님'; END IF;
 IF coalesce(ev->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '일정 날짜 오류'; END IF;
 day:=(ev->>'date')::date;
 IF day>today THEN RAISE EXCEPTION '미래 일정 확정 불가'; END IF;
 IF jsonb_typeof(ev->'attendeeKeys') IS DISTINCT FROM 'array' OR jsonb_array_length(ev->'attendeeKeys') NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION '대상자 오류'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_outcomes))<>jsonb_array_length(ev->'attendeeKeys') OR
 (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(ev->'attendeeKeys'))<>jsonb_array_length(ev->'attendeeKeys') THEN RAISE EXCEPTION '대상자별 결과 필요'; END IF;
 FOR k IN SELECT jsonb_array_elements_text(ev->'attendeeKeys') LOOP
   outcome:=p_outcomes->>k;
   IF outcome IS NULL OR outcome NOT IN ('done','absent','bp') THEN RAISE EXCEPTION '등록 결과 또는 취소 사유 확인 필요'; END IF;
   IF outcome='absent' THEN absent_count:=absent_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'absent');CONTINUE; END IF;
   IF k NOT LIKE 'worker:%' AND k NOT LIKE 'uid:%' THEN RAISE EXCEPTION '근로자 식별 오류'; END IF;
   SELECT count(*),min((ord-1)::integer) INTO n,wi FROM jsonb_array_elements(workers) WITH ORDINALITY x(v,ord)
   WHERE CASE WHEN k LIKE 'worker:%' THEN v->>'workerNo'=substring(k from 8) ELSE coalesce(v->>'uid',v->>'_uid',v->>'id')=substring(k from 5) END;
   IF n<>1 THEN RAISE EXCEPTION '근로자 식별 불가 또는 중복'; END IF;
   w:=workers->wi;uid:=w->>'uid';
   IF length(coalesce(uid,'')) NOT BETWEEN 1 AND 100 OR uid=ANY(seen) OR (SELECT count(*) FROM jsonb_array_elements(workers) v WHERE v->>'uid'=uid)<>1 THEN RAISE EXCEPTION '근로자 고유번호 확인 필요'; END IF;
   seen:=array_append(seen,uid);
   IF coalesce(btrim(w->>'resignDate'),'')<>'' OR coalesce(btrim(w->>'name'),'')='' OR EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) f WHERE coalesce((regexp_match(coalesce(w->>f,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8) THEN RAISE EXCEPTION '재직 및 필수 5종 이수 확인 필요'; END IF;
   IF outcome='done' THEN
     SELECT * INTO hc FROM public.she_v24_health_followup_cases WHERE worker_uid=uid AND closed_on IS NULL FOR UPDATE;
     IF FOUND AND hc.status<>'cleared' THEN RAISE EXCEPTION '입사 가능 확인이 필요한 대상자 포함'; END IF;
     IF coalesce(btrim(w->>'samsungStartDate'),'')='' THEN
       workers:=jsonb_set(workers,ARRAY[wi::text,'samsungStartDate'],to_jsonb(day::text),true);done_count:=done_count+1;
     ELSE preserved:=preserved+1; END IF;
     completed:=completed||jsonb_build_array(k);public_outcomes:=public_outcomes||jsonb_build_object(k,'attended');
   ELSE
     IF coalesce(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '이미 물산입사일이 있는 대상자는 혈압취소 등록 불가'; END IF;
     INSERT INTO public.she_v24_health_followup_cases AS c(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
     VALUES(uid,coalesce(w->>'workerNo',''),w->>'name',coalesce(w->>'company',''),day,day,'bp','hold',today,p_actor)
     ON CONFLICT(worker_uid) WHERE closed_on IS NULL DO UPDATE SET
       status=CASE WHEN c.status='cleared' THEN 'hold' ELSE c.status END,
       next_action=CASE WHEN c.status='cleared' THEN today ELSE coalesce(c.next_action,today) END,
       version=c.version+1,updated_at=clock_timestamp()
     RETURNING * INTO hc;
     INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note)
     VALUES(hc.id,p_actor,today,hc.status,hc.next_action,'홍채등록 혈압취소 (일정일: '||day::text||')');
     bp_count:=bp_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'cancelled');
   END IF;
 END LOOP;
 ts:=greatest(clock_timestamp(),sched.updated_at+interval '1 microsecond',roster.updated_at+interval '1 microsecond');
 ev:=ev||jsonb_build_object('status','completed','irisProgress','completed','confirmedAt',ts,'confirmedBy',p_actor,'confirmedKeys',completed,'attendeeOutcomes',public_outcomes);
 events:=jsonb_set(events,ARRAY[idx::text],ev,false);
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(sched.id,p_actor,to_jsonb(sched));
 IF done_count>0 THEN
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(roster.id,p_actor,to_jsonb(roster));
  UPDATE public.hanyang_safety_store SET items=workers,updated_at=ts WHERE id=roster.id;
 END IF;
 PERFORM set_config('she.iris_confirm_event',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=events,updated_at=ts WHERE id=sched.id;
 PERFORM set_config('she.iris_confirm_event','',true);
 RETURN jsonb_build_object('status','completed','added',done_count,'preserved',preserved,'absent',absent_count,'bp',bp_count);
END $function$
;
revoke all on function public.she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb) to service_role;
-- END she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb)

-- BEGIN she_v24_connected_accounts() md5=0956d38185d5d785eed2ae9af8e7a6ca
CREATE OR REPLACE FUNCTION public.she_v24_connected_accounts()
 RETURNS TABLE(account_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select distinct s.account_id from public.she_v24_sessions s
  join public.she_v24_accounts a on a.id=s.account_id
  where s.revoked_at is null and s.expires_at>now()
    and s.last_activity_at>now()-interval '1 hour'
    and s.last_presence_at>now()-interval '4 minutes'
    and a.status='approved';
$function$
;
revoke all on function public.she_v24_connected_accounts() from public, anon, authenticated;
grant execute on function public.she_v24_connected_accounts() to service_role;
-- END she_v24_connected_accounts()

-- BEGIN she_v24_delete_completed_education(text,timestamp with time zone,uuid) md5=b6c6c7bf9650bb2ad1785b070f99e04f
CREATE OR REPLACE FUNCTION public.she_v24_delete_completed_education(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE prior public.hanyang_safety_store%ROWTYPE; target jsonb; n integer; remaining jsonb; reports jsonb; new_time timestamptz;
BEGIN
 IF p_event_id IS NULL OR length(p_event_id) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR p_actor IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF NOT EXISTS (SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved' FOR SHARE) THEN RETURN jsonb_build_object('status','forbidden'); END IF;
 SELECT * INTO prior FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF prior.updated_at IS DISTINCT FROM p_expected_updated_at THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF jsonb_typeof(prior.items) IS DISTINCT FROM 'array' OR jsonb_typeof(prior.documents) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT count(*) INTO n FROM jsonb_array_elements(prior.items) e WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RETURN jsonb_build_object('status',CASE WHEN n=0 THEN 'not_found' ELSE 'invalid' END); END IF;
 SELECT e INTO target FROM jsonb_array_elements(prior.items) e WHERE e->>'id'=p_event_id;
 IF target->>'status' IS DISTINCT FROM 'completed' OR coalesce(target->>'kind','education') NOT IN ('education','iris') THEN RETURN jsonb_build_object('status','invalid'); END IF;
 reports:=coalesce(prior.documents->0->'reports','[]'::jsonb);
 IF jsonb_typeof(reports) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(reports) r WHERE r->'eventIds' ? p_event_id) THEN RETURN jsonb_build_object('status','linked_report'); END IF;
 SELECT coalesce(jsonb_agg(e ORDER BY ord),'[]'::jsonb) INTO remaining FROM jsonb_array_elements(prior.items) WITH ORDINALITY x(e,ord) WHERE e->>'id' IS DISTINCT FROM p_event_id;
 IF jsonb_array_length(remaining)<>jsonb_array_length(prior.items)-1 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES (prior.id,p_actor,to_jsonb(prior));
 PERFORM set_config('she.completed_education_delete',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=remaining,
 documents=CASE WHEN jsonb_typeof(prior.documents->0)='object' THEN jsonb_set(prior.documents,'{0}',(prior.documents->0)||jsonb_build_object('itemCount',jsonb_array_length(remaining),'updatedAt',clock_timestamp()),false) ELSE prior.documents END,
 updated_at=greatest(clock_timestamp(),prior.updated_at+interval '1 microsecond') WHERE id=prior.id RETURNING updated_at INTO new_time;
 PERFORM set_config('she.completed_education_delete','',true);
 RETURN jsonb_build_object('status','ok','event_id',p_event_id,'updated_at',new_time);
END $function$
;
revoke all on function public.she_v24_delete_completed_education(text,timestamp with time zone,uuid) from public, anon, authenticated;
grant execute on function public.she_v24_delete_completed_education(text,timestamp with time zone,uuid) to service_role;
-- END she_v24_delete_completed_education(text,timestamp with time zone,uuid)

-- BEGIN she_v24_delete_health_case(uuid,bigint,uuid) md5=5e30b90dff2eb7ad9af3ac4baf94bb7c
CREATE OR REPLACE FUNCTION public.she_v24_delete_health_case(p_case_id uuid, p_expected_version bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE c public.she_v24_health_followup_cases%ROWTYPE; n integer;
BEGIN
 IF p_case_id IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR p_actor IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved' FOR SHARE) THEN RETURN jsonb_build_object('status','forbidden'); END IF;
 SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF c.version IS DISTINCT FROM p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
 DELETE FROM public.she_v24_health_followup_actions WHERE case_id=c.id;
 GET DIAGNOSTICS n=ROW_COUNT;
 DELETE FROM public.she_v24_health_followup_cases WHERE id=c.id;
 RETURN jsonb_build_object('status','ok','case_id',p_case_id,'actions_removed',n);
END $function$
;
revoke all on function public.she_v24_delete_health_case(uuid,bigint,uuid) from public, anon, authenticated;
grant execute on function public.she_v24_delete_health_case(uuid,bigint,uuid) to service_role;
-- END she_v24_delete_health_case(uuid,bigint,uuid)

-- BEGIN she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone) md5=b0fd694e271c0b8690f6bb85d6544326
CREATE OR REPLACE FUNCTION public.she_v24_education_projection_conditional_v2(p_actor uuid, p_scope text, p_if_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; stamp timestamptz;
begin
 select * into a from public.she_v24_accounts where id=p_actor;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,false) then return jsonb_build_object('code',403);end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('code',503);end if;
 select updated_at into stamp from public.hanyang_safety_store where id='main_v1_edu_schedule';
 if not found then return jsonb_build_object('code',404);end if;
 if p_if_updated_at is not null and stamp=p_if_updated_at then return jsonb_build_object('code',200,'not_modified',true,'updated_at',stamp);end if;
 return public.she_v24_education_projection_v2(p_actor,p_scope);
end $function$
;
revoke all on function public.she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone) from public, anon, authenticated;
grant execute on function public.she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone) to service_role;
-- END she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone)

-- BEGIN she_v24_education_projection_v2(uuid,text) md5=887ed3b9e8b0b6124d9df44d1ad351a4
CREATE OR REPLACE FUNCTION public.she_v24_education_projection_v2(p_actor uuid, p_scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; r public.hanyang_safety_store%rowtype;
begin
 select * into a from public.she_v24_accounts where id=p_actor;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,false) then return jsonb_build_object('code',403);end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('code',503);end if;
 select * into r from public.hanyang_safety_store where id='main_v1_edu_schedule';
 if not found then return jsonb_build_object('code',404);end if;
 return jsonb_build_object('code',200,'updated_at',r.updated_at,'data',she_permission_v2.education_projection(p_scope,r.items::jsonb,r.documents::jsonb));
end $function$
;
revoke all on function public.she_v24_education_projection_v2(uuid,text) from public, anon, authenticated;
grant execute on function public.she_v24_education_projection_v2(uuid,text) to service_role;
-- END she_v24_education_projection_v2(uuid,text)

-- BEGIN she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb) md5=a948c67d5bfff3de1b426062d26082b3
CREATE OR REPLACE FUNCTION public.she_v24_education_save_scoped_v2(p_actor uuid, p_scope text, p_expected timestamp with time zone, p_values jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.hanyang_safety_store%rowtype; old_items jsonb; old_docs jsonb; kept jsonb; merged jsonb; docs jsonb; n integer; next_items jsonb; result jsonb;
begin
 if p_scope not in ('education_schedule','education_iris','education_reports') or p_expected is null or jsonb_typeof(p_values) is distinct from 'array' or jsonb_array_length(p_values)>10000 then return jsonb_build_object('code',400);end if;
 if not she_permission_v2.education_actor_allowed(p_actor,p_scope,true) then return jsonb_build_object('code',403);end if;
 select * into r from public.hanyang_safety_store where id='main_v1_edu_schedule' for update;
 if not found then return jsonb_build_object('code',404);end if;
 if r.updated_at is distinct from p_expected then return jsonb_build_object('code',409);end if;
 old_items:=r.items::jsonb;old_docs:=r.documents::jsonb;
 if jsonb_typeof(old_items) is distinct from 'array' or jsonb_typeof(old_docs->0) is distinct from 'object' then return jsonb_build_object('code',409);end if;
 if exists(select 1 from jsonb_array_elements(old_items) v where jsonb_typeof(v)<>'object' or nullif(v->>'id','') is null) or (select count(distinct v->>'id') from jsonb_array_elements(old_items) v)<>jsonb_array_length(old_items) then return jsonb_build_object('code',409);end if;
 if exists(select 1 from jsonb_array_elements(p_values) v where jsonb_typeof(v)<>'object' or nullif(v->>'id','') is null or length(v->>'id')>150) or (select count(distinct v->>'id') from jsonb_array_elements(p_values) v)<>jsonb_array_length(p_values) then return jsonb_build_object('code',400);end if;
 if p_scope='education_reports' then
  if exists(select 1 from jsonb_array_elements(p_values) v where nullif(btrim(v->>'title'),'') is null or length(v->>'title')>150 or jsonb_typeof(v->'eventIds') is distinct from 'array' or jsonb_array_length(v->'eventIds')<1) then return jsonb_build_object('code',400);end if;
  if exists(select 1 from jsonb_array_elements(p_values) v cross join lateral jsonb_array_elements_text(v->'eventIds') e(id) where not exists(select 1 from jsonb_array_elements(old_items) x where x->>'id'=e.id and coalesce(x->>'kind','education')='education' and x->>'status'='completed')) then return jsonb_build_object('code',409);end if;
  docs:=jsonb_set(old_docs,'{0,reports}',p_values,true);next_items:=old_items;
 else
  if exists(select 1 from jsonb_array_elements(p_values) v where (case when p_scope='education_iris' then v->>'kind' is distinct from 'iris' else v->>'kind' is distinct from 'education' end) or coalesce(v->>'status','') not in ('scheduled','cancelled') or coalesce(v->>'confirmedAt','')<>'' or coalesce(v->>'confirmedBy','')<>'' or (v->'confirmedKeys' is not null and v->'confirmedKeys'<>'null'::jsonb and v->'confirmedKeys'<>'[]'::jsonb) or (p_scope='education_iris' and coalesce(v->>'irisProgress','') not in ('scheduled','ongoing','cancelled'))) then return jsonb_build_object('code',400);end if;
  select coalesce(jsonb_agg(v order by ord),'[]'::jsonb) into kept from jsonb_array_elements(old_items) with ordinality x(v,ord) where not (coalesce(v->>'status','') in ('scheduled','cancelled') and (case when p_scope='education_iris' then coalesce(v->>'kind','education')='iris' else coalesce(v->>'kind','education')='education' end));
  if exists(select 1 from jsonb_array_elements(kept) v join jsonb_array_elements(p_values) w on v->>'id'=w->>'id') then return jsonb_build_object('code',403);end if;
  -- Preserve the order of existing rows and all inaccessible rows. New rows append.
  select coalesce(jsonb_agg(coalesce(newrow.v,oldrow.v) order by oldrow.ord),'[]'::jsonb) into merged from jsonb_array_elements(old_items) with ordinality oldrow(v,ord)
  left join jsonb_array_elements(p_values) newrow(v) on newrow.v->>'id'=oldrow.v->>'id'
  where newrow.v is not null or exists(select 1 from jsonb_array_elements(kept) k where k->>'id'=oldrow.v->>'id');
  select merged||coalesce(jsonb_agg(v order by ord),'[]'::jsonb) into next_items from jsonb_array_elements(p_values) with ordinality x(v,ord) where not exists(select 1 from jsonb_array_elements(old_items) old where old->>'id'=v->>'id');
  -- Do not remove any report-referenced event, even if malformed legacy data.
  if exists(select 1 from jsonb_array_elements(coalesce(old_docs->0->'reports','[]'::jsonb)) rep cross join lateral jsonb_array_elements_text(coalesce(rep->'eventIds','[]'::jsonb)) e(id) where exists(select 1 from jsonb_array_elements(old_items) v where v->>'id'=e.id) and not exists(select 1 from jsonb_array_elements(next_items) v where v->>'id'=e.id)) then return jsonb_build_object('code',409);end if;
  docs:=jsonb_set(old_docs,'{0,itemCount}',to_jsonb(jsonb_array_length(next_items)),true);
 end if;
 result:=public.she_v24_cas_update_store(r.id,p_expected,docs,next_items,r.users::jsonb,p_actor);
 return jsonb_build_object('code',case result->>'status' when 'ok' then 200 when 'conflict' then 409 else 400 end,'status',result->>'status','updated_at',result->'updated_at','unchanged',result->'unchanged');
end $function$
;
revoke all on function public.she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb) to service_role;
-- END she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb)

-- BEGIN she_v24_guard_iris_completion() md5=6077c1e6a1426cc41c8bc0d8e1c67d6b
CREATE OR REPLACE FUNCTION public.she_v24_guard_iris_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE ev jsonb; prev jsonb; k text; n integer; allowed text:=current_setting('she.iris_confirm_event',true);
BEGIN
 IF jsonb_typeof(OLD.items) IS DISTINCT FROM 'array' OR jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 FOR ev IN SELECT e FROM jsonb_array_elements(OLD.items) e WHERE e->>'kind'='iris' AND e->>'status'='completed' LOOP
  k:=ev->>'id';
  SELECT count(*) INTO n FROM jsonb_array_elements(NEW.items) e WHERE e->>'id'=k;
  IF n=0 AND current_setting('she.completed_education_delete',true)=k THEN CONTINUE; END IF;
  IF n<>1 THEN RAISE EXCEPTION '확정된 홍채 이력 삭제 또는 중복 불가'; END IF;
  SELECT jsonb_agg(CASE WHEN e->>'id'=k THEN ev ELSE e END ORDER BY ord) INTO NEW.items FROM jsonb_array_elements(NEW.items) WITH ORDINALITY x(e,ord);
 END LOOP;
 FOR ev IN SELECT e FROM jsonb_array_elements(NEW.items) e WHERE e->>'kind'='iris' AND (e->>'status'='completed' OR e->>'irisProgress'='completed' OR coalesce(e->>'confirmedAt','')<>'') LOOP
  k:=ev->>'id';
  SELECT e INTO prev FROM jsonb_array_elements(OLD.items) e WHERE e->>'id'=k LIMIT 1;
  IF coalesce(allowed,'')<>coalesce(k,'') AND NOT (coalesce(prev->>'kind','')='iris' AND coalesce(prev->>'status','')='completed' AND coalesce(prev->>'confirmedAt','')=coalesce(ev->>'confirmedAt','')) THEN RAISE EXCEPTION '홍채 완료는 전용 확정 기능으로만 처리'; END IF;
 END LOOP;
 RETURN NEW;
END $function$
;
revoke all on function public.she_v24_guard_iris_completion() from public, anon, authenticated;
grant execute on function public.she_v24_guard_iris_completion() to service_role;
-- END she_v24_guard_iris_completion()

-- BEGIN she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text) md5=89d61943f574365f77f163383e0324dc
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_append(p_actor uuid, p_case_id uuid, p_expected_version bigint, p_worker_uid text, p_planned_entry date, p_opened_on date, p_reason text, p_status text, p_next_action date, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 a public.she_v24_accounts%ROWTYPE;
 c public.she_v24_health_followup_cases%ROWTYPE;
 w jsonb;
 n integer;
 d date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 entry_text text;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved';
 IF NOT FOUND OR NOT (a.role='super_admin' OR (a.role='admin' AND COALESCE((a.permissions->>'health')::boolean,false) AND COALESCE((a.permissions->>'health_write')::boolean,false))) THEN
   RAISE EXCEPTION '보건관리 권한 없음' USING ERRCODE='42501';
 END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('hold','retest','results','cleared','entered','closed') OR length(COALESCE(p_note,''))>1000 THEN RAISE EXCEPTION '관리 정보 오류'; END IF;
 IF p_status NOT IN ('entered','closed') AND (p_next_action IS NULL OR p_next_action<d) THEN RAISE EXCEPTION '다음 조치 예정일 확인 필요'; END IF;
 IF p_case_id IS NULL THEN
   IF p_status IN ('entered','closed') OR p_reason IS NULL OR p_reason NOT IN ('bp','retest','doctor','treatment','result','other') OR p_planned_entry IS NULL OR p_opened_on IS NULL OR p_opened_on>d OR p_planned_entry>p_opened_on OR length(COALESCE(p_worker_uid,'')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '신규 관리 정보 확인 필요'; END IF;
   SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
   SELECT x INTO w FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF COALESCE(btrim(w->>'name'),'')='' OR COALESCE(btrim(w->>'resignDate'),'')<>'' OR COALESCE(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '입사 대기 재직자만 등록 가능'; END IF;
   -- The registration page is limited to workers who completed all mandatory five courses.
   IF EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) AS k
      WHERE COALESCE((regexp_match(COALESCE(w->>k,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8)
   THEN RAISE EXCEPTION '필수 5종 교육 미완료'; END IF;
   INSERT INTO public.she_v24_health_followup_cases(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
   VALUES(p_worker_uid,COALESCE(w->>'workerNo',''),w->>'name',COALESCE(w->>'company',''),p_planned_entry,p_opened_on,p_reason,p_status,p_next_action,p_actor) RETURNING * INTO c;
 ELSE
   SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
   IF NOT FOUND OR c.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION '다른 담당자가 먼저 수정했습니다'; END IF;
   IF c.closed_on IS NOT NULL THEN RAISE EXCEPTION '종결된 관리 건 수정 불가'; END IF;
   IF p_status='entered' THEN
      SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
      SELECT x->>'samsungStartDate' INTO entry_text FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF COALESCE(entry_text,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR entry_text::date>d OR entry_text::date<c.opened_on THEN RAISE EXCEPTION '실제 물산입사일 확인 필요'; END IF;
   END IF;
   IF length(btrim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION '조치 이력을 입력하세요'; END IF;
   UPDATE public.she_v24_health_followup_cases SET status=p_status,next_action=CASE WHEN p_status IN ('entered','closed') THEN NULL ELSE p_next_action END,
     closed_on=CASE WHEN p_status='entered' THEN entry_text::date WHEN p_status='closed' THEN d ELSE NULL END,version=version+1,updated_at=clock_timestamp()
     WHERE id=c.id RETURNING * INTO c;
 END IF;
 INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note) VALUES(c.id,p_actor,d,c.status,c.next_action,COALESCE(p_note,''));
 RETURN jsonb_build_object('id',c.id,'version',c.version,'status',c.status);
END;$function$
;
revoke all on function public.she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text) from public, anon, authenticated;
grant execute on function public.she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text) to service_role;
-- END she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text)

-- BEGIN she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text) md5=018aba4957684f2871faf9327dc75c0e
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_append_v2(p_actor uuid, p_case_id uuid, p_expected_version bigint, p_worker_uid text, p_planned_entry date, p_opened_on date, p_reason text, p_status text, p_next_action date, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 a public.she_v24_accounts%ROWTYPE;
 c public.she_v24_health_followup_cases%ROWTYPE;
 w jsonb;
 n integer;
 d date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 entry_text text;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT she_permission_v2.followup_allowed(a.role,a.status,a.permissions,true) THEN
   RAISE EXCEPTION '보건관리 권한 없음' USING ERRCODE='42501';
 END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('hold','retest','results','cleared','entered','closed') OR length(COALESCE(p_note,''))>1000 THEN RAISE EXCEPTION '관리 정보 오류'; END IF;
 IF p_status NOT IN ('entered','closed') AND (p_next_action IS NULL OR p_next_action<d) THEN RAISE EXCEPTION '다음 조치 예정일 확인 필요'; END IF;
 IF p_case_id IS NULL THEN
   IF p_status IN ('entered','closed') OR p_reason IS NULL OR p_reason NOT IN ('bp','retest','doctor','treatment','result','other') OR p_planned_entry IS NULL OR p_opened_on IS NULL OR p_opened_on>d OR p_planned_entry>p_opened_on OR length(COALESCE(p_worker_uid,'')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '신규 관리 정보 확인 필요'; END IF;
   SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
   SELECT x INTO w FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF COALESCE(btrim(w->>'name'),'')='' OR COALESCE(btrim(w->>'resignDate'),'')<>'' OR COALESCE(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '입사 대기 재직자만 등록 가능'; END IF;
   -- The registration page is limited to workers who completed all mandatory five courses.
   IF EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) AS k
      WHERE COALESCE((regexp_match(COALESCE(w->>k,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8)
   THEN RAISE EXCEPTION '필수 5종 교육 미완료'; END IF;
   INSERT INTO public.she_v24_health_followup_cases(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
   VALUES(p_worker_uid,COALESCE(w->>'workerNo',''),w->>'name',COALESCE(w->>'company',''),p_planned_entry,p_opened_on,p_reason,p_status,p_next_action,p_actor) RETURNING * INTO c;
 ELSE
   SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
   IF NOT FOUND OR c.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION '다른 담당자가 먼저 수정했습니다'; END IF;
   IF c.closed_on IS NOT NULL THEN RAISE EXCEPTION '종결된 관리 건 수정 불가'; END IF;
   IF p_status='entered' THEN
      SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
      SELECT x->>'samsungStartDate' INTO entry_text FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF COALESCE(entry_text,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR entry_text::date>d OR entry_text::date<c.opened_on THEN RAISE EXCEPTION '실제 물산입사일 확인 필요'; END IF;
   END IF;
   IF length(btrim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION '조치 이력을 입력하세요'; END IF;
   UPDATE public.she_v24_health_followup_cases SET status=p_status,next_action=CASE WHEN p_status IN ('entered','closed') THEN NULL ELSE p_next_action END,
     closed_on=CASE WHEN p_status='entered' THEN entry_text::date WHEN p_status='closed' THEN d ELSE NULL END,version=version+1,updated_at=clock_timestamp()
     WHERE id=c.id RETURNING * INTO c;
 END IF;
 INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note) VALUES(c.id,p_actor,d,c.status,c.next_action,COALESCE(p_note,''));
 RETURN jsonb_build_object('id',c.id,'version',c.version,'status',c.status);
END;$function$
;
revoke all on function public.she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text) from public, anon, authenticated;
grant execute on function public.she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text) to service_role;
-- END she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text)

-- BEGIN she_v24_health_followup_list(integer,boolean,text,text) md5=225835977c076c970304eb1c9fa45f33
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_list(p_offset integer, p_active boolean, p_search text, p_filter text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
WITH clock AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d),
scoped AS (
 SELECT c.id,c.worker_uid,c.worker_no,c.worker_name,c.company,c.planned_entry,c.opened_on,c.reason,c.status,c.next_action,c.closed_on,c.version,c.updated_at,
 greatest(0,coalesce(c.closed_on,clock.d)-c.planned_entry) AS delay_days,clock.d
 FROM public.she_v24_health_followup_cases c CROSS JOIN clock WHERE NOT coalesce(p_active,false) OR c.closed_on IS NULL
),
filtered AS (
 SELECT * FROM scoped WHERE
 (coalesce(btrim(p_search),'')='' OR strpos(lower(worker_name||' '||worker_no||' '||company),lower(btrim(p_search)))>0)
 AND (coalesce(p_filter,'')='' OR
  CASE p_filter WHEN 'due' THEN closed_on IS NULL AND next_action BETWEEN d AND d+7
  WHEN 'overdue' THEN closed_on IS NULL AND next_action<d
  WHEN 'long' THEN closed_on IS NULL AND delay_days>=14
  ELSE status=p_filter END)
),
paged AS (
 SELECT id,worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,closed_on,version,updated_at,delay_days
 FROM filtered ORDER BY (closed_on IS NULL) DESC,next_action ASC NULLS LAST,delay_days DESC,updated_at DESC,id
 OFFSET greatest(0,least(coalesce(p_offset,0),1000000)) LIMIT 200
)
SELECT jsonb_build_object(
 'cases',coalesce((SELECT jsonb_agg(to_jsonb(paged)) FROM paged),'[]'::jsonb),
 'total',(SELECT count(*) FROM filtered),
 'scopeTotal',(SELECT count(*) FROM scoped),
 'due',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND next_action BETWEEN d AND d+7),
 'overdue',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND next_action<d),
 'longDelay',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND delay_days>=14))
$function$
;
revoke all on function public.she_v24_health_followup_list(integer,boolean,text,text) from public, anon, authenticated;
grant execute on function public.she_v24_health_followup_list(integer,boolean,text,text) to service_role;
-- END she_v24_health_followup_list(integer,boolean,text,text)

-- BEGIN she_v24_nc_create(uuid,uuid,jsonb) md5=09c0dac0f98ae3764f32cd0df519fb3b
CREATE OR REPLACE FUNCTION public.she_v24_nc_create(p_actor uuid, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date; m text; n bigint; rec public.she_v24_nonconformities%rowtype;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,71244));
 select * into rec from public.she_v24_nonconformities where request_id=p_request;
 if found then
  if rec.created_by<>p_actor then return jsonb_build_object('code',409); end if;
  if (rec.trade,rec.company,rec.location,rec.work_name,rec.team_leader,rec.violator,rec.detector,rec.detector_org,rec.category,rec.content,rec.corrective_action,rec.work_stopped,rec.penalty) is distinct from
     (p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty') then return jsonb_build_object('code',409); end if;
  return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',true);
 end if;
 if exists(select 1 from public.she_v24_nc_change_log where deleted_request_id=p_request) then return jsonb_build_object('code',409); end if;
 d:=(clock_timestamp() at time zone 'Asia/Seoul')::date; m:=to_char(d,'YYYYMM');
 insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m,1)
 on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by)
 values(p_request,to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end,d,m,n,p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',p_actor)
 returning * into rec;
 return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',false);
end $function$
;
revoke all on function public.she_v24_nc_create(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_nc_create(uuid,uuid,jsonb) to service_role;
-- END she_v24_nc_create(uuid,uuid,jsonb)

-- BEGIN she_v24_nc_delete(uuid,uuid,bigint) md5=ca7e8770d140b8298efe84d275713da1
CREATE OR REPLACE FUNCTION public.she_v24_nc_delete(p_actor uuid, p_id uuid, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype; shifted public.she_v24_nonconformities%rowtype; m text; new_no text; moved integer:=0;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_revision is null then return jsonb_build_object('code',400); end if;
 select month_key into m from public.she_v24_nonconformities where id=p_id;
 if not found then return jsonb_build_object('code',404); end if;
 perform 1 from public.she_v24_nc_month_counter where month_key=m for update;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,deleted_request_id) values(rec.id,p_actor,'delete',rec.management_no,rec.request_id);
 delete from public.she_v24_nonconformities where id=p_id;
 for shifted in select * from public.she_v24_nonconformities where month_key=m and month_seq>rec.month_seq order by month_seq asc for update loop
  new_no:=to_char(shifted.registered_date,'YYYYMMDD')||'-'||case when shifted.month_seq-1<10 then '0'||(shifted.month_seq-1)::text else (shifted.month_seq-1)::text end;
  update public.she_v24_nonconformities set month_seq=shifted.month_seq-1,management_no=new_no,revision=revision+1 where id=shifted.id;
  insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(shifted.id,p_actor,'renumber',shifted.management_no,new_no);
  moved:=moved+1;
 end loop;
 update public.she_v24_nc_month_counter set last_seq=coalesce((select max(month_seq) from public.she_v24_nonconformities where month_key=m),0) where month_key=m;
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no,'renumbered',moved);
end $function$
;
revoke all on function public.she_v24_nc_delete(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.she_v24_nc_delete(uuid,uuid,bigint) to service_role;
-- END she_v24_nc_delete(uuid,uuid,bigint)

-- BEGIN she_v24_nc_list(text,text,integer) md5=f0b155ef6c089fd253885869112505e5
CREATE OR REPLACE FUNCTION public.she_v24_nc_list(p_month text, p_search text, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
with month_rows as (select * from public.she_v24_nonconformities where month_key=p_month),
filtered as (select * from month_rows where coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',management_no,company,trade,location,work_name,violator,detector,category)),lower(p_search))>0),
paged as (select id,management_no,registered_date,month_seq,trade,company,location,work_name,violator,category,(btrim(corrective_action)<>'') as action_entered,work_stopped,penalty from filtered order by month_seq desc offset greatest(p_offset,0) limit 30)
select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(paged) order by month_seq desc) from paged),'[]'::jsonb),'total',(select count(*) from filtered),'counts',(select jsonb_build_object('all',count(*),'action_entered',count(*) filter(where btrim(corrective_action)<>''),'action_missing',count(*) filter(where btrim(corrective_action)=''),'stopped',count(*) filter(where work_stopped)) from month_rows))
$function$
;
revoke all on function public.she_v24_nc_list(text,text,integer) from public, anon, authenticated;
grant execute on function public.she_v24_nc_list(text,text,integer) to service_role;
-- END she_v24_nc_list(text,text,integer)

-- BEGIN she_v24_nc_update(uuid,uuid,bigint,jsonb) md5=9524fb4532860292c34e018e0f664ecb
CREATE OR REPLACE FUNCTION public.she_v24_nc_update(p_actor uuid, p_id uuid, p_revision bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_revision is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 update public.she_v24_nonconformities set trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',revision=revision+1 where id=p_id;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,rec.management_no);
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no);
end $function$
;
revoke all on function public.she_v24_nc_update(uuid,uuid,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_nc_update(uuid,uuid,bigint,jsonb) to service_role;
-- END she_v24_nc_update(uuid,uuid,bigint,jsonb)

-- BEGIN she_v24_read_store_delta(text,timestamp with time zone) md5=40c9061cbc9d119986fdfbaaa2cb0357
CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id=p_id order by history_id desc limit 30) h
 where (h.previous_row->>'updated_at')::timestamptz=p_base order by history_id desc limit 1;
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 select count(*) filter(where b.value->>keyname is null or b.value->>keyname='' or b.value->>keyname is distinct from a.value->>keyname),
 count(*) filter(where a.value is distinct from b.value),
 coalesce(jsonb_agg(jsonb_build_object('index',a.ord-1,'key',a.value->>keyname,'item',a.value) order by a.ord) filter(where a.value is distinct from b.value),'[]'::jsonb)
 into invalid,n,changes
 from jsonb_array_elements(cur.items) with ordinality a(value,ord)
 join jsonb_array_elements(prev->'items') with ordinality b(value,ord) using(ord);
 if invalid>0 or n>100 or (select count(distinct x->>keyname) from jsonb_array_elements(cur.items) x)<>jsonb_array_length(cur.items) then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',jsonb_array_length(cur.items),'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$
;
revoke all on function public.she_v24_read_store_delta(text,timestamp with time zone) from public, anon, authenticated;
grant execute on function public.she_v24_read_store_delta(text,timestamp with time zone) to service_role;
-- END she_v24_read_store_delta(text,timestamp with time zone)

-- BEGIN she_v24_realtime_probe(text) md5=5f7224107f8686f23c83d865c4365950
CREATE OR REPLACE FUNCTION public.she_v24_realtime_probe(p_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare sid uuid; topic text; allowed integer; t timestamptz:=clock_timestamp();
begin
 if (public.she_v24_gateway_auth(p_hash)->>'code') is distinct from '200' then return null; end if;
 select id,she_realtime_private.topic_for_hash(refresh_hash) into sid,topic from public.she_v24_sessions where refresh_hash=p_hash and revoked_at is null;
 if sid is null then return null; end if;
 insert into she_realtime_private.probe_limits(session_id,window_start,attempts) values(sid,t,1)
 on conflict(session_id) do update set window_start=case when she_realtime_private.probe_limits.window_start<t-interval '1 minute' then t else she_realtime_private.probe_limits.window_start end,
 attempts=case when she_realtime_private.probe_limits.window_start<t-interval '1 minute' then 1 else she_realtime_private.probe_limits.attempts+1 end
 where she_realtime_private.probe_limits.window_start<t-interval '1 minute' or she_realtime_private.probe_limits.attempts<8
 returning attempts into allowed;
 if allowed is null then return null; end if;
 return topic;
end
$function$
;
revoke all on function public.she_v24_realtime_probe(text) from public, anon, authenticated;
grant execute on function public.she_v24_realtime_probe(text) to service_role;
-- END she_v24_realtime_probe(text)

-- BEGIN she_v24_record_failed_login(uuid) md5=17f2010e4d82d0cc30bbdbf1bd79294d
CREATE OR REPLACE FUNCTION public.she_v24_record_failed_login(p_account_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.she_v24_accounts
  SET failed_attempts = CASE
        WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
        ELSE least(failed_attempts + 1, 10)
      END,
      locked_until = CASE
        WHEN (CASE
          WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
          ELSE failed_attempts + 1 END) >= 5
          THEN now() + interval '15 minutes'
        ELSE NULL
      END,
      updated_at = now()
  WHERE id = p_account_id;
END;
$function$
;
revoke all on function public.she_v24_record_failed_login(uuid) from public, anon, authenticated;
grant execute on function public.she_v24_record_failed_login(uuid) to service_role;
-- END she_v24_record_failed_login(uuid)

-- BEGIN she_v24_set_user_audited(uuid,uuid,text,text,jsonb) md5=8e7d443f0574f948c8df55ec527cd014
CREATE OR REPLACE FUNCTION public.she_v24_set_user_audited(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE old_role text; old_status text; old_permissions jsonb; k text; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_role IS NULL OR p_role NOT IN ('worker','admin','viewer_admin') OR p_status IS NULL OR p_status NOT IN ('pending','approved','blocked','rejected') OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
  IF jsonb_typeof(p_permissions->k) IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_permissions->(k||'_write')) IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('code',400); END IF;
  IF (p_permissions->>(k||'_write'))::boolean AND (p_role<>'admin' OR NOT (p_permissions->>k)::boolean) THEN RETURN jsonb_build_object('code',400); END IF;
 END LOOP;
 SELECT role,status,permissions INTO old_role,old_status,old_permissions FROM public.she_v24_accounts WHERE id=p_target FOR UPDATE;
 IF NOT FOUND OR old_role='super_admin' THEN RETURN jsonb_build_object('code',403); END IF;
 IF EXISTS(select 1 from jsonb_object_keys(old_permissions) j(k) where j.k not in ('safety','safety_write','health','health_write','roster','roster_write','education','education_write')) THEN RETURN jsonb_build_object('code',409); END IF;
 UPDATE public.she_v24_accounts SET role=p_role,status=p_status,permissions=p_permissions,updated_at=now() WHERE id=p_target AND role<>'super_admin';
 IF p_status<>'approved' THEN UPDATE public.she_v24_sessions SET revoked_at=now() WHERE account_id=p_target AND revoked_at IS NULL; END IF;
 IF old_role IS DISTINCT FROM p_role OR old_status IS DISTINCT FROM p_status OR old_permissions IS DISTINCT FROM p_permissions THEN
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES(p_actor,p_target,'permission_change','info',jsonb_build_object('before',jsonb_build_object('role',old_role,'status',old_status,'permissions',old_permissions),'after',jsonb_build_object('role',p_role,'status',p_status,'permissions',p_permissions)));
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change' AND created_at>=now()-interval '5 minutes' LIMIT 30) q;
  IF n>=30 AND NOT EXISTS(SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change_burst' AND created_at>=now()-interval '5 minutes') THEN
   INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details) VALUES(p_actor,'permission_change_burst','warning',jsonb_build_object('changes_at_least',n,'window_minutes',5));
  END IF;
 END IF;
 RETURN jsonb_build_object('code',200);
END
$function$
;
revoke all on function public.she_v24_set_user_audited(uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_set_user_audited(uuid,uuid,text,text,jsonb) to service_role;
-- END she_v24_set_user_audited(uuid,uuid,text,text,jsonb)

-- BEGIN she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb) md5=4db827c9a89dfa59536972e2d457558a
CREATE OR REPLACE FUNCTION public.she_v24_set_user_audited_v2_internal(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE old_role text; old_status text; old_permissions jsonb; k text; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_role IS NULL OR p_role NOT IN ('worker','admin','viewer_admin') OR p_status IS NULL OR p_status NOT IN ('pending','approved','blocked','rejected') OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
  IF jsonb_typeof(p_permissions->k) IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_permissions->(k||'_write')) IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('code',400); END IF;
  IF (p_permissions->>(k||'_write'))::boolean AND (p_role<>'admin' OR NOT (p_permissions->>k)::boolean) THEN RETURN jsonb_build_object('code',400); END IF;
 END LOOP;
 SELECT role,status,permissions INTO old_role,old_status,old_permissions FROM public.she_v24_accounts WHERE id=p_target FOR UPDATE;
 IF NOT FOUND OR old_role='super_admin' THEN RETURN jsonb_build_object('code',403); END IF;
 UPDATE public.she_v24_accounts SET role=p_role,status=p_status,permissions=p_permissions,updated_at=now() WHERE id=p_target AND role<>'super_admin';
 IF p_status<>'approved' THEN UPDATE public.she_v24_sessions SET revoked_at=now() WHERE account_id=p_target AND revoked_at IS NULL; END IF;
 IF old_role IS DISTINCT FROM p_role OR old_status IS DISTINCT FROM p_status OR old_permissions IS DISTINCT FROM p_permissions THEN
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES(p_actor,p_target,'permission_change','info',jsonb_build_object('before',jsonb_build_object('role',old_role,'status',old_status,'permissions',old_permissions),'after',jsonb_build_object('role',p_role,'status',p_status,'permissions',p_permissions)));
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change' AND created_at>=now()-interval '5 minutes' LIMIT 30) q;
  IF n>=30 AND NOT EXISTS(SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change_burst' AND created_at>=now()-interval '5 minutes') THEN
   INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details) VALUES(p_actor,'permission_change_burst','warning',jsonb_build_object('changes_at_least',n,'window_minutes',5));
  END IF;
 END IF;
 RETURN jsonb_build_object('code',200);
END
$function$
;
revoke all on function public.she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb) to service_role;
-- END she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb)

-- BEGIN she_v24_settings_approve(uuid,uuid,text,text,text) md5=e3f12de00275085e4f6c8b59a8f2f717
CREATE OR REPLACE FUNCTION public.she_v24_settings_approve(p_actor uuid, p_target uuid, p_department text, p_rank text, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a record; result jsonb; perms jsonb;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_status is null or p_status not in ('approved','rejected') then return jsonb_build_object('code',400); end if;
 select role,status,permissions into a from public.she_v24_accounts where id=p_target for update;
 if not found or a.role='super_admin' or a.status<>'pending' then return jsonb_build_object('code',409); end if;
 if p_status='approved' and (p_rank is null or p_rank not in ('선임','책임','수석') or p_department is null or char_length(btrim(p_department)) not between 1 and 100) then return jsonb_build_object('code',400); end if;
 select jsonb_object_agg(k,false) into perms from unnest(array['safety','safety_write','health','health_write','roster','roster_write','education','education_write']) k;
 result:=public.she_v24_set_user_audited(p_actor,p_target,'worker',p_status,perms);
 if (result->>'code')::int<>200 then return result; end if;
 if p_status='approved' then update public.she_v24_accounts set department=btrim(p_department),job_rank=p_rank,updated_at=now() where id=p_target; end if;
 return jsonb_build_object('code',200);
end $function$
;
revoke all on function public.she_v24_settings_approve(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.she_v24_settings_approve(uuid,uuid,text,text,text) to service_role;
-- END she_v24_settings_approve(uuid,uuid,text,text,text)

-- BEGIN she_v24_settings_maintenance(uuid,boolean) md5=41b0032510848afe9e5d66bf1efe29c8
CREATE OR REPLACE FUNCTION public.she_v24_settings_maintenance(p_actor uuid, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer:=0;
begin
 if p_enabled is null or not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 update public.she_settings set maintenance_mode=p_enabled,updated_by=p_actor,updated_at=now() where singleton=true;
 if not found then return jsonb_build_object('code',503); end if;
 if p_enabled then
 update public.she_v24_sessions s set revoked_at=now() from public.she_v24_accounts a where s.account_id=a.id and a.role<>'super_admin' and s.revoked_at is null;
 get diagnostics n=row_count;
 end if;
 return jsonb_build_object('code',200,'enabled',p_enabled,'revoked_count',n);
end $function$
;
revoke all on function public.she_v24_settings_maintenance(uuid,boolean) from public, anon, authenticated;
grant execute on function public.she_v24_settings_maintenance(uuid,boolean) to service_role;
-- END she_v24_settings_maintenance(uuid,boolean)

-- BEGIN she_v24_settings_profile_edit(uuid,uuid,text,text,text,text) md5=d83d286d35b9d1d54ff586e1a1e8cf72
CREATE OR REPLACE FUNCTION public.she_v24_settings_profile_edit(p_actor uuid, p_target uuid, p_department text, p_rank text, p_expected_department text, p_expected_rank text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_rank is null or p_rank not in ('선임','책임','수석') or p_department is null or char_length(btrim(p_department)) not between 1 and 100 then return jsonb_build_object('code',400); end if;
 update public.she_v24_accounts set department=btrim(p_department),job_rank=p_rank,updated_at=now() where id=p_target and status='approved' and coalesce(department,'')=coalesce(p_expected_department,'') and coalesce(job_rank,'')=coalesce(p_expected_rank,'');
 get diagnostics n=row_count;
 if n<>1 then return jsonb_build_object('code',409); end if;
 return jsonb_build_object('code',200);
end $function$
;
revoke all on function public.she_v24_settings_profile_edit(uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.she_v24_settings_profile_edit(uuid,uuid,text,text,text,text) to service_role;
-- END she_v24_settings_profile_edit(uuid,uuid,text,text,text,text)

-- BEGIN she_v24_site_standards_search(text,text) md5=edbfdf177f1955e508b00cc191b61bd9
CREATE OR REPLACE FUNCTION public.she_v24_site_standards_search(p_search text, p_category text)
 RETURNS TABLE(document_no text, category text, title text, revision text, revision_date date, printed_page integer, pdf_page integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select s.document_no,s.category,s.title,s.revision,s.revision_date,s.printed_page,s.pdf_page
from public.she_v24_site_standards s
where (coalesce(p_category,'')='' or s.category=p_category)
and (coalesce(p_search,'')='' or strpos(lower(regexp_replace(concat_ws(' ',s.document_no,s.title,s.body),'\s','','g')),lower(regexp_replace(p_search,'\s','','g')))>0)
order by s.printed_page
$function$
;
revoke all on function public.she_v24_site_standards_search(text,text) from public, anon, authenticated;
grant execute on function public.she_v24_site_standards_search(text,text) to service_role;
-- END she_v24_site_standards_search(text,text)

-- BEGIN she_v24_sync_targets(text[],uuid) md5=4c42836ccc429698c7c2bf4cd622826e
CREATE OR REPLACE FUNCTION public.she_v24_sync_targets(p_areas text[], p_account uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select coalesce(jsonb_agg(jsonb_build_object('topic',t.topic,'keys',t.keys)),'[]'::jsonb) from (
 select she_realtime_private.topic_for_hash(s.refresh_hash) topic, array['permission']::text[] keys
 from public.she_v24_sessions s
 where p_account is not null and s.account_id=p_account and s.expires_at>statement_timestamp()
 and (s.revoked_at is null or s.revoked_at>statement_timestamp()-interval '2 minutes')
 union all
 select she_realtime_private.topic_for_hash(s.refresh_hash)||':'||w.scope, k.keys
 from she_realtime_private.sync_watch w join public.she_v24_sessions s on s.id=w.session_id
 join public.she_v24_accounts a on a.id=s.account_id
 cross join lateral (select array_remove(array[
 case when w.scope='safety' and 'safety'=any(p_areas) then 'safety' end,
 case when w.scope='roster' and 'roster'=any(p_areas) then 'roster' end,
 case when w.scope='roster' and 'health'=any(p_areas) and (a.role='super_admin' or a.permissions->'health'='true'::jsonb) then 'roster_flags' end,
 case when w.scope='education' and 'education'=any(p_areas) then 'education_schedule' end,
 case when w.scope='education' and ('roster'=any(p_areas) or 'health'=any(p_areas)) then 'education_roster' end,
 case when w.scope='health_followup' and 'health'=any(p_areas) then 'health_list' end,
 case when w.scope='health_followup' and ('roster'=any(p_areas) or 'health'=any(p_areas)) then 'health_candidates' end
 ],null) keys) k
 where p_account is null and s.revoked_at is null and s.expires_at>statement_timestamp()
 and s.last_activity_at>statement_timestamp()-interval '1 hour' and a.status='approved'
 and (a.role='super_admin' or not exists(select 1 from public.she_settings where maintenance_mode is true))
 and she_realtime_private.scope_allowed(a.role,a.permissions,w.scope) and cardinality(k.keys)>0
) t
$function$
;
revoke all on function public.she_v24_sync_targets(text[],uuid) from public, anon, authenticated;
grant execute on function public.she_v24_sync_targets(text[],uuid) to service_role;
-- END she_v24_sync_targets(text[],uuid)

-- BEGIN she_v24_sync_watch(text,text) md5=4ae524d3c91d62c9d6bcf3575113739f
CREATE OR REPLACE FUNCTION public.she_v24_sync_watch(p_hash text, p_scope text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare sid uuid; topic text;
begin
 if p_scope not in ('safety','roster','education','health_followup') then return null; end if;
 if (public.she_v24_gateway_auth(p_hash)->>'code') is distinct from '200' then return null; end if;
 select s.id,she_realtime_private.topic_for_hash(s.refresh_hash)||':'||p_scope into sid,topic
 from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
 where s.refresh_hash=p_hash and s.revoked_at is null and a.status='approved'
 and she_realtime_private.scope_allowed(a.role,a.permissions,p_scope);
 if sid is null then return null; end if;
 insert into she_realtime_private.sync_watch(session_id,scope) values(sid,p_scope) on conflict do nothing;
 return topic;
end
$function$
;
revoke all on function public.she_v24_sync_watch(text,text) from public, anon, authenticated;
grant execute on function public.she_v24_sync_watch(text,text) to service_role;
-- END she_v24_sync_watch(text,text)

-- BEGIN she_v24_touch_presence(uuid,integer) md5=e9361f09833eec7be791482578b6dbb1
CREATE OR REPLACE FUNCTION public.she_v24_touch_presence(p_session_id uuid, p_activity_age_ms integer)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz := clock_timestamp(); a timestamptz; s public.she_v24_sessions%rowtype;
begin
  select * into s from public.she_v24_sessions where id=p_session_id for update;
  if not found or s.revoked_at is not null or s.expires_at<=t or (s.last_activity_at is not null and s.last_activity_at<=t-interval '1 hour') then return null; end if;
  if p_activity_age_ms is null or p_activity_age_ms<0 or p_activity_age_ms>=3600000 then return null; end if;
  a := t - p_activity_age_ms * interval '1 millisecond';
  -- Only keep current state; a delayed tab cannot move activity backwards.
  a := greatest(coalesce(s.last_activity_at,s.created_at),a);
  if s.last_presence_at is null or s.last_presence_at<=t-interval '45 seconds' or a>=coalesce(s.last_activity_at,s.created_at)+interval '45 seconds' then
    update public.she_v24_sessions set last_presence_at=t,last_activity_at=a where id=p_session_id;
  end if;
  return a;
end $function$
;
revoke all on function public.she_v24_touch_presence(uuid,integer) from public, anon, authenticated;
grant execute on function public.she_v24_touch_presence(uuid,integer) to service_role;
-- END she_v24_touch_presence(uuid,integer)


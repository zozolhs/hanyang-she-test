-- Execute only in a transaction that is rolled back. No lasting test records.
DO $test$
DECLARE a uuid; k text; w jsonb; t date=public.she_perf_today(); r jsonb; p1 uuid; p2 uuid; p3 uuid; old uuid; nc uuid; request_id uuid; cid uuid; rev bigint; key2 text;
BEGIN
 SELECT id INTO a FROM public.she_v24_accounts WHERE role='super_admin' AND status='approved' LIMIT 1;
 IF a IS NULL THEN RAISE EXCEPTION 'No approved super admin for test';END IF;
 SELECT public.she_perf_worker_key(x) INTO k FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND btrim(coalesce(x->>'company',''))<>'' AND public.she_perf_worker(public.she_perf_worker_key(x)) IS NOT NULL LIMIT 1;
 IF k IS NULL THEN RAISE EXCEPTION 'No stable roster key for test';END IF;
 w=public.she_perf_worker(k);
 r=public.she_perf_api(gen_random_uuid(),'accident_list','{}');IF r->>'code'<>'403' THEN RAISE EXCEPTION 'Unknown actor accepted';END IF;
 r=public.she_perf_api(a,'candidates',jsonb_build_object('search',left(w->>'name',100)));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Candidate failure';END IF;
 r=public.she_perf_api(a,'accident_create',jsonb_build_object('request_id',gen_random_uuid(),'worker_key',k,'occurred_on',to_char(t-3,'YYYY-MM-DD'),'next_action',to_char(t,'YYYY-MM-DD'),'accident_type','검증용','location','검증용','circumstance','검증용 이력','note','최초 확인'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Accident create %',r;END IF;cid=(r->>'id')::uuid;
 r=public.she_perf_api(a,'accident_list',jsonb_build_object('filter','active'));IF r->>'code'<>'200' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'rows') j WHERE j->>'id'=cid::text) THEN RAISE EXCEPTION 'Accident list failure';END IF;
 r=public.she_perf_api(a,'accident_action',jsonb_build_object('request_id',gen_random_uuid(),'id',cid,'revision',1,'status','tracking','next_action',to_char(t+1,'YYYY-MM-DD'),'note','추적 조치'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Accident append failure';END IF;
 r=public.she_perf_api(a,'accident_action',jsonb_build_object('request_id',gen_random_uuid(),'id',cid,'revision',1,'status','closed','note','잘못된 버전'));IF r->>'code'<>'409' THEN RAISE EXCEPTION 'Stale revision accepted';END IF;
 r=public.she_perf_api(a,'accident_action',jsonb_build_object('request_id',gen_random_uuid(),'id',cid,'revision',2,'status','closed','note','종결'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Close failure';END IF;
 r=public.she_perf_api(a,'accident_detail',jsonb_build_object('id',cid));IF r->'record'->>'status'<>'closed' OR jsonb_array_length(r->'actions')<>3 THEN RAISE EXCEPTION 'History preservation failure';END IF;
 r=public.she_perf_api(a,'penalty_create',jsonb_build_object('request_id',gen_random_uuid(),'worker_key',k,'level','2OUT','issued_on',to_char(t-60,'YYYY-MM-DD'),'reason','경계 검증'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Penalty old create %',r;END IF;old=(r->>'id')::uuid;
 r=public.she_perf_api(a,'penalty_create',jsonb_build_object('request_id',gen_random_uuid(),'worker_key',k,'level','2OUT','issued_on',to_char(t,'YYYY-MM-DD'),'reason','새 패널티'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Penalty create failure';END IF;p1=(r->>'id')::uuid;
 IF EXISTS(SELECT 1 FROM public.she_v24_penalty_holds WHERE worker_key=k AND active) THEN RAISE EXCEPTION '60-day boundary failed';END IF;
 r=public.she_perf_api(a,'penalty_archive',jsonb_build_object('id',p1));IF r->>'code'<>'409' THEN RAISE EXCEPTION 'Active penalty archive allowed';END IF;
 r=public.she_perf_api(a,'penalty_archive',jsonb_build_object('id',old));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Expired penalty archive denied';END IF;
 request_id=gen_random_uuid();
 r=public.she_perf_api(a,'penalty_create',jsonb_build_object('request_id',request_id,'worker_key',k,'level','2OUT','issued_on',to_char(t-59,'YYYY-MM-DD'),'reason','중복 2OUT'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Second penalty failure';END IF;p2=(r->>'id')::uuid;
 r=public.she_perf_api(a,'penalty_create',jsonb_build_object('request_id',request_id,'worker_key',k,'level','2OUT','issued_on',to_char(t-59,'YYYY-MM-DD'),'reason','중복 2OUT'));IF r->>'id'<>p2::text THEN RAISE EXCEPTION 'Retry not idempotent';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_penalty_holds WHERE worker_key=k AND active) THEN RAISE EXCEPTION 'Hold not latched';END IF;
 UPDATE public.she_v24_penalties SET issued_on=t-120 WHERE id IN (p1,p2);
 r=public.she_perf_api(a,'penalty_detail',jsonb_build_object('worker_key',k));IF r->'hold'->>'active'<>'true' OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'penalties') j WHERE j->>'can_archive'='true') THEN RAISE EXCEPTION 'Hold lost after expiry';END IF;
 r=public.she_perf_api(a,'penalty_list',jsonb_build_object('filter','hold'));IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'rows') j WHERE j->>'worker_key'=k AND j->>'held'='true') THEN RAISE EXCEPTION 'Hold list missing';END IF;
 r=public.she_perf_api(a,'worker_history',jsonb_build_object('worker_key',k));IF r->>'held'<>'true' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'accidents') j WHERE j->>'id'=cid::text) THEN RAISE EXCEPTION 'Roster history failure';END IF;
 r=public.she_perf_api(a,'penalty_archive',jsonb_build_object('id',p1));IF r->>'code'<>'409' THEN RAISE EXCEPTION 'Held record archive allowed';END IF;
 r=public.she_perf_api(a,'penalty_release',jsonb_build_object('worker_key',k,'note','관리자 검증 조치'));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Release failed';END IF;
 r=public.she_perf_api(a,'penalty_archive',jsonb_build_object('id',p1));IF r->>'code'<>'200' THEN RAISE EXCEPTION 'Archive after release failed';END IF;
 -- Exact linked NC identity; one source yields one penalty even on retry.
 request_id=gen_random_uuid();
 r=public.she_v24_nc_create_v2(a,request_id,jsonb_build_object('trade',coalesce(nullif(w->>'trade',''),'검증'),'company',w->>'company','location','','work_name','','team_leader','','violator',w->>'name','detector','검증','detector_org','한양','category','기타','content','검증용 부적합','corrective_action','','work_stopped',false,'penalty','1OUT','worker_key',k));
 IF r->>'code'<>'200' THEN RAISE EXCEPTION 'NC create failure %',r;END IF;nc=(r->>'id')::uuid;
 IF (SELECT count(*) FROM public.she_v24_penalties WHERE source_id=nc AND worker_key=k AND level='1OUT')<>1 THEN RAISE EXCEPTION 'NC link missing';END IF;
 r=public.she_v24_nc_create_v2(a,request_id,jsonb_build_object('trade',coalesce(nullif(w->>'trade',''),'검증'),'company',w->>'company','location','','work_name','','team_leader','','violator',w->>'name','detector','검증','detector_org','한양','category','기타','content','검증용 부적합','corrective_action','','work_stopped',false,'penalty','1OUT','worker_key',k));
 IF r->>'duplicate'<>'true' OR (SELECT count(*) FROM public.she_v24_penalties WHERE source_id=nc)<>1 THEN RAISE EXCEPTION 'NC duplicate failure';END IF;
 UPDATE public.she_v24_nonconformities SET penalty='2OUT' WHERE id=nc;
 IF (SELECT count(*) FROM public.she_v24_penalties WHERE source_id=nc AND level='2OUT')<>1 THEN RAISE EXCEPTION 'NC update sync failure';END IF;
 UPDATE public.she_v24_nonconformities SET penalty='none' WHERE id=nc;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_penalties WHERE source_id=nc AND source_cancelled) THEN RAISE EXCEPTION 'NC cancellation failed';END IF;
 -- No public/anonymous table or routine access.
 IF has_table_privilege('anon','public.she_v24_penalties','SELECT') OR has_table_privilege('authenticated','public.she_v24_accidents','SELECT') OR has_function_privilege('anon','public.she_perf_api(uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.she_perf_api(uuid,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Public access detected';END IF;
 RAISE NOTICE 'PERFORMANCE_DB_REGRESSION_PASS';
END $test$;

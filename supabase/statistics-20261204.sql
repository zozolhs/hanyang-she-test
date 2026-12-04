-- Read-only aggregate gateway. No individual records leave the server.
CREATE OR REPLACE FUNCTION public.she_v24_statistics(p_actor uuid,p_month text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE first_day date; next_day date; today date=(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date; r jsonb; ev jsonb; edu jsonb; roster jsonb; safety jsonb; health jsonb; perf jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND role='super_admin') THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_month IS NULL OR p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RETURN jsonb_build_object('code',400); END IF;
 first_day=(p_month||'-01')::date; next_day=(first_day+interval '1 month')::date;
 IF first_day>today THEN RETURN jsonb_build_object('code',400);END IF;
 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(r)='array' THEN
 WITH raw AS (
 SELECT x,coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) k,ord
 FROM jsonb_array_elements(r) WITH ORDINALITY AS t(x,ord) WHERE btrim(coalesce(x->>'name',''))<>''
 ), workers AS (SELECT DISTINCT ON(k) k,x FROM raw ORDER BY k,ord),
 active AS(SELECT * FROM workers WHERE btrim(coalesce(x->>'resignDate',''))=''),
 courses AS(SELECT k,field,coalesce(((regexp_match(btrim(coalesce(x->>field,'')), '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric>=8,false) done
 FROM active CROSS JOIN unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane']) field),
 complete AS(SELECT k,bool_and(done) FILTER(WHERE field IN ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho')) done FROM courses GROUP BY k),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE x->>'samsungStartDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'samsungStartDate',7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE x->>'rehireDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'rehireDate',7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE btrim(coalesce(x->>'resignDate','')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(btrim(x->>'resignDate'),7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT count(*) FROM complete WHERE done),'five_incomplete',(SELECT count(*) FROM complete WHERE NOT done),'courses',(SELECT coalesce(jsonb_object_agg(field,n),'{}'::jsonb) FROM(SELECT field,count(*) FILTER(WHERE done) n FROM courses GROUP BY field) z),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END)
 INTO roster,edu;
 END IF;
 SELECT jsonb_build_object('nonconformity',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day),'work_stopped',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day AND work_stopped),'recurrence',(SELECT count(*) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day)) INTO safety;
 SELECT jsonb_build_object('new_cases',count(*) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'new_workers',count(DISTINCT worker_uid) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'closed_cases',count(*) FILTER(WHERE closed_on>=first_day AND closed_on<next_day),'active_cases',count(*) FILTER(WHERE status NOT IN ('entered','closed')),'findings_available',false) INTO health FROM public.she_v24_health_followup_cases;
 SELECT jsonb_build_object('accident_cases',(SELECT count(*) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'accident_workers',(SELECT count(DISTINCT worker_key) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'penalty_cases',count(*),'penalty_workers',count(DISTINCT worker_key),'out1_cases',count(*) FILTER(WHERE level='1OUT'),'out1_workers',count(DISTINCT worker_key) FILTER(WHERE level='1OUT'),'out2_cases',count(*) FILTER(WHERE level='2OUT'),'out2_workers',count(DISTINCT worker_key) FILTER(WHERE level='2OUT')) INTO perf FROM public.she_v24_penalties WHERE NOT source_cancelled AND issued_on>=first_day AND issued_on<next_day;
 RETURN jsonb_build_object('code',200,'month',p_month,'as_of',today,'safety',safety,'health',health,'roster',roster,'education',edu,'performance',perf);
END $$;
REVOKE ALL ON FUNCTION public.she_v24_statistics(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_statistics(uuid,text) TO service_role;

-- Read-only performance functions. Preserve input validation, ACLs and response schema.
begin;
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
CREATE OR REPLACE FUNCTION public.she_v24_statistics(p_actor uuid, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE first_day date; next_day date; today date=(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date; r jsonb; ev jsonb; edu jsonb; roster jsonb; safety jsonb; health jsonb; perf jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_month IS NULL OR p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RETURN jsonb_build_object('code',400); END IF;
 first_day=(p_month||'-01')::date; next_day=(first_day+interval '1 month')::date;
 IF first_day>today THEN RETURN jsonb_build_object('code',400);END IF;
 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(r)='array' THEN
 WITH raw AS (
 SELECT jsonb_build_object('resignDate',x->'resignDate','rehireDate',x->'rehireDate','samsungStartDate',x->'samsungStartDate','company',x->'company','eduCommon',x->'eduCommon','edu13ho',x->'edu13ho','edu38ho',x->'edu38ho','edu4ho',x->'edu4ho','edu35ho',x->'edu35ho','eduClosed',x->'eduClosed','edu2ho',x->'edu2ho','eduCrane',x->'eduCrane') x,coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) k,ord
 FROM jsonb_array_elements(r) WITH ORDINALITY AS t(x,ord) WHERE btrim(coalesce(x->>'name',''))<>''
 ), workers AS (SELECT DISTINCT ON(k) k,x FROM raw ORDER BY k,ord),
 active AS(SELECT * FROM workers WHERE btrim(coalesce(x->>'resignDate',''))=''),
 -- Resolve each distinct display value once. Keep one narrow outcome row per worker.
 passed_values AS MATERIALIZED (
   SELECT coalesce(jsonb_object_agg(value,true) FILTER (WHERE
     coalesce(((regexp_match(value, '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric >= 8,false)), '{}'::jsonb) passed
   FROM (SELECT DISTINCT btrim(coalesce(x->>field,'')) value FROM active CROSS JOIN
         unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane']) field) distinct_values
 ), course_flags AS (
   SELECT btrim(coalesce(x->>'company','')) company,
   passed ? btrim(coalesce(x->>'eduCommon','')) f0,
   passed ? btrim(coalesce(x->>'edu13ho','')) f1,
   passed ? btrim(coalesce(x->>'edu38ho','')) f2,
   passed ? btrim(coalesce(x->>'edu4ho','')) f3,
   passed ? btrim(coalesce(x->>'edu35ho','')) f4,
   passed ? btrim(coalesce(x->>'eduClosed','')) f5,
   passed ? btrim(coalesce(x->>'edu2ho','')) f6,
   passed ? btrim(coalesce(x->>'eduCrane','')) f7
   FROM active CROSS JOIN passed_values
 ), progress AS MATERIALIZED (
   SELECT *, (f0 AND f1 AND f2 AND f3 AND f4) done FROM course_flags
 ),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE x->>'samsungStartDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'samsungStartDate',7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE x->>'rehireDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'rehireDate',7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE btrim(coalesce(x->>'resignDate','')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(btrim(x->>'resignDate'),7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT count(*) FROM progress WHERE done),'five_incomplete',(SELECT count(*) FROM progress WHERE NOT done),'five_scope',(SELECT jsonb_build_object('target',count(*),'complete',count(*) FILTER(WHERE done),'incomplete',count(*) FILTER(WHERE NOT done),'unassigned',count(*) FILTER(WHERE company='')) FROM progress WHERE company<>'한양이엔지'),'five_course_counts',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4)) END FROM progress WHERE company<>'한양이엔지'),'courses',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4),'eduClosed',count(*) FILTER (WHERE f5),'edu2ho',count(*) FILTER (WHERE f6),'eduCrane',count(*) FILTER (WHERE f7)) END FROM progress),'companies',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.total DESC,c.company),'[]'::jsonb) FROM (SELECT company,count(*) total,count(*) FILTER(WHERE done) done FROM progress WHERE company<>'' AND company<>'한양이엔지' GROUP BY company) c),'company_unassigned',(SELECT count(*) FROM active WHERE btrim(coalesce(x->>'company',''))=''),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END)
 INTO roster,edu;
 END IF;
 SELECT jsonb_build_object('nonconformity',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day),'work_stopped',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day AND work_stopped),'recurrence',(SELECT count(*) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day)) INTO safety;
 WITH names AS (SELECT DISTINCT btrim(x->>'company') company FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r)='array' THEN r ELSE '[]'::jsonb END) x UNION SELECT btrim(company) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day UNION SELECT btrim(company) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day), nc AS (SELECT btrim(company) company,count(*) nonconformity,count(*) FILTER(WHERE work_stopped) work_stopped FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day GROUP BY btrim(company)), rp AS (SELECT btrim(company) company,count(*) recurrence FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day GROUP BY btrim(company))
 SELECT safety||jsonb_build_object('companies',coalesce(jsonb_agg(jsonb_build_object('company',n.company,'nonconformity',coalesce(nc.nonconformity,0),'work_stopped',coalesce(nc.work_stopped,0),'recurrence',coalesce(rp.recurrence,0)) ORDER BY coalesce(nc.nonconformity,0) DESC,n.company) FILTER(WHERE n.company<>'' AND n.company<>'한양이엔지'),'[]'::jsonb),'unassigned_recurrence',coalesce(max(rp.recurrence) FILTER(WHERE n.company=''),0),'unassigned_nonconformity',coalesce(max(nc.nonconformity) FILTER(WHERE n.company=''),0)) INTO safety FROM names n LEFT JOIN nc USING(company) LEFT JOIN rp USING(company);
 SELECT jsonb_build_object('new_cases',count(*) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'new_workers',count(DISTINCT worker_uid) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'closed_cases',count(*) FILTER(WHERE closed_on>=first_day AND closed_on<next_day),'active_cases',count(*) FILTER(WHERE status NOT IN ('entered','closed')),'findings_available',false) INTO health FROM public.she_v24_health_followup_cases;
 SELECT jsonb_build_object('accident_cases',(SELECT count(*) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'accident_workers',(SELECT count(DISTINCT worker_key) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'penalty_cases',count(*),'penalty_workers',count(DISTINCT worker_key),'out1_cases',count(*) FILTER(WHERE level='1OUT'),'out1_workers',count(DISTINCT worker_key) FILTER(WHERE level='1OUT'),'out2_cases',count(*) FILTER(WHERE level='2OUT'),'out2_workers',count(DISTINCT worker_key) FILTER(WHERE level='2OUT')) INTO perf FROM public.she_v24_penalties WHERE NOT source_cancelled AND issued_on>=first_day AND issued_on<next_day;
 RETURN jsonb_build_object('code',200,'month',p_month,'as_of',today,'safety',safety,'health',health,'roster',roster,'education',edu,'performance',perf);
END $function$
;
revoke all on function public.she_v24_risk_batch_conditional(text[],jsonb),public.she_v24_statistics(uuid,text) from public,anon,authenticated;
grant execute on function public.she_v24_risk_batch_conditional(text[],jsonb),public.she_v24_statistics(uuid,text) to service_role;
commit;

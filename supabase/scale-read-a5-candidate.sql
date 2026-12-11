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
 -- Workers with identical education inputs and company contribute identical
 -- course outcomes. Keep their exact multiplicity for all reported counts.
 profiles AS MATERIALIZED (
   SELECT row_number() over () k, company, fields, n FROM (
     SELECT btrim(coalesce(x->>'company','')) company,
            x - ARRAY['company','resignDate','rehireDate','samsungStartDate'] fields,
            count(*) n FROM active GROUP BY 1,2
   ) groups
 ),
 course_values AS MATERIALIZED (SELECT k,field,btrim(coalesce(fields->>field,'')) value FROM profiles CROSS JOIN unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane']) field),
 course_parsed AS MATERIALIZED (SELECT value,coalesce(((regexp_match(value, '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric>=8,false) done FROM (SELECT DISTINCT value FROM course_values) d),
 courses AS (SELECT v.k,v.field,p.done FROM course_values v JOIN course_parsed p USING(value)),
 complete AS(SELECT k,bool_and(done) FILTER(WHERE field IN ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho')) done FROM courses GROUP BY k),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE x->>'samsungStartDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'samsungStartDate',7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE x->>'rehireDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'rehireDate',7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE btrim(coalesce(x->>'resignDate','')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(btrim(x->>'resignDate'),7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT coalesce(sum(n),0) FROM complete JOIN profiles USING(k) WHERE done),'five_incomplete',(SELECT coalesce(sum(n),0) FROM complete JOIN profiles USING(k) WHERE NOT done),'five_scope',(SELECT jsonb_build_object('target',coalesce(sum(n),0),'complete',coalesce(sum(n) FILTER(WHERE c.done),0),'incomplete',coalesce(sum(n) FILTER(WHERE NOT c.done),0),'unassigned',coalesce(sum(n) FILTER(WHERE company=''),0)) FROM profiles JOIN complete c USING(k) WHERE company<>'한양이엔지'),'five_course_counts',(SELECT coalesce(jsonb_object_agg(field,n),'{}'::jsonb) FROM(SELECT c.field,coalesce(sum(p.n) FILTER(WHERE c.done),0) n FROM courses c JOIN profiles p USING(k) WHERE c.field IN ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho') AND p.company<>'한양이엔지' GROUP BY c.field) z),'courses',(SELECT coalesce(jsonb_object_agg(field,n),'{}'::jsonb) FROM(SELECT field,coalesce(sum(p.n) FILTER(WHERE done),0) n FROM courses JOIN profiles p USING(k) GROUP BY field) z),'companies',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.total DESC,c.company),'[]'::jsonb) FROM (SELECT company,sum(n) total,coalesce(sum(n) FILTER(WHERE c.done),0) done FROM profiles JOIN complete c USING(k) WHERE company<>'' AND company<>'한양이엔지' GROUP BY company) c),'company_unassigned',(SELECT count(*) FROM active WHERE btrim(coalesce(x->>'company',''))=''),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END)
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

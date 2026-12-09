-- Isolated QA only. Source functions are the exact pre-update definitions.
create table public.she_v24_accounts(id uuid primary key,status text,role text);
create table public.she_settings(maintenance_mode boolean);
create table public.she_v24_nonconformities(registered_date date,work_stopped boolean,company text);
create table public.she_v24_recurrence_documents(status text,incident_date date,company text);
create table public.she_v24_health_followup_cases(worker_uid text,opened_on date,closed_on date,status text);
create table public.she_v24_accidents(worker_key text,occurred_on date,deleted_at timestamptz);
create table public.she_v24_penalties(worker_key text,issued_on date,level text,source_cancelled boolean);
grant select,insert,update,delete on public.she_v24_accounts,public.she_settings,public.she_v24_nonconformities,public.she_v24_recurrence_documents,public.she_v24_health_followup_cases,public.she_v24_accidents,public.she_v24_penalties to service_role;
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
CREATE OR REPLACE FUNCTION public.qa_baseline_risk(p_ids text[], p_versions jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
WITH matched AS (
 SELECT r.id,r.documents,r.items,r.users,r.updated_at,
   coalesce(p_versions->>r.id = (to_jsonb(r.updated_at)#>>'{}'),false) AS same
 FROM public.hanyang_safety_store r
 WHERE r.id=ANY(p_ids)
 AND cardinality(p_ids) BETWEEN 1 AND 30
 AND NOT EXISTS(SELECT 1 FROM unnest(p_ids) i WHERE i IS NULL OR i !~ '^main_v10_(meta|chunk_[0-9]+)$')
 AND jsonb_typeof(p_versions)='object'
)
SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(matched)-'same') FROM matched WHERE NOT same),'[]'::jsonb),
 'not_modified',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at)) FROM matched WHERE same),'[]'::jsonb))
$function$
;
CREATE OR REPLACE FUNCTION public.qa_baseline_stats(p_actor uuid, p_month text)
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
 SELECT x,coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) k,ord
 FROM jsonb_array_elements(r) WITH ORDINALITY AS t(x,ord) WHERE btrim(coalesce(x->>'name',''))<>''
 ), workers AS (SELECT DISTINCT ON(k) k,x FROM raw ORDER BY k,ord),
 active AS(SELECT * FROM workers WHERE btrim(coalesce(x->>'resignDate',''))=''),
 courses AS(SELECT k,field,coalesce(((regexp_match(btrim(coalesce(x->>field,'')), '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric>=8,false) done
 FROM active CROSS JOIN unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane']) field),
 complete AS(SELECT k,bool_and(done) FILTER(WHERE field IN ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho')) done FROM courses GROUP BY k),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE x->>'samsungStartDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'samsungStartDate',7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE x->>'rehireDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(x->>'rehireDate',7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE btrim(coalesce(x->>'resignDate','')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(btrim(x->>'resignDate'),7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT count(*) FROM complete WHERE done),'five_incomplete',(SELECT count(*) FROM complete WHERE NOT done),'five_scope',(SELECT jsonb_build_object('target',count(*),'complete',count(*) FILTER(WHERE c.done),'incomplete',count(*) FILTER(WHERE NOT c.done),'unassigned',count(*) FILTER(WHERE btrim(coalesce(a.x->>'company',''))='')) FROM active a JOIN complete c USING(k) WHERE btrim(coalesce(a.x->>'company',''))<>'한양이엔지'),'five_course_counts',(SELECT coalesce(jsonb_object_agg(field,n),'{}'::jsonb) FROM(SELECT c.field,count(*) FILTER(WHERE c.done) n FROM courses c JOIN active a USING(k) WHERE c.field IN ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho') AND btrim(coalesce(a.x->>'company',''))<>'한양이엔지' GROUP BY c.field) z),'courses',(SELECT coalesce(jsonb_object_agg(field,n),'{}'::jsonb) FROM(SELECT field,count(*) FILTER(WHERE done) n FROM courses GROUP BY field) z),'companies',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.total DESC,c.company),'[]'::jsonb) FROM (SELECT btrim(a.x->>'company') company,count(*) total,count(*) FILTER(WHERE c.done) done FROM active a JOIN complete c USING(k) WHERE btrim(coalesce(a.x->>'company',''))<>'' AND btrim(a.x->>'company')<>'한양이엔지' GROUP BY btrim(a.x->>'company')) c),'company_unassigned',(SELECT count(*) FROM active WHERE btrim(coalesce(x->>'company',''))=''),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END)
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
insert into public.she_v24_accounts values('10000000-0000-4000-8000-000000000001','approved','super_admin'),('10000000-0000-4000-8000-000000000002','approved','admin'),('10000000-0000-4000-8000-000000000003','pending','admin');
insert into public.she_settings values(false);
update public.hanyang_safety_store set items=(select jsonb_agg(jsonb_build_object(
 'uid','w'||g,'workerNo',case when g%71=0 then '' when g%83=0 then 'N'||(g-1) else 'N'||g end,'name',case when g%91=0 then '' else '가상'||g end,
 'company',case when g%13=0 then '한양이엔지' when g%17=0 then '' else ' 업체'||g%25||' ' end,
 'resignDate',case when g%9=0 then '2025-11-03' else '' end,'rehireDate',case when g%18=0 then '2025-11-04' else '' end,
 'samsungStartDate',case when g%3=0 then '2025-11-01' else '' end,
 'eduCommon',case when g%3=0 then '2025-11-01 8h' else '' end,'edu13ho',case when g%5=0 then '2025-11-01 10h' else '2025-11-01 2h' end,
 'edu38ho','2025-11-01 8h','edu4ho','2025-11-01 8h','edu35ho',case when g%7=0 then '2025-11-01 7.5h' else '2025-11-01 8h' end,
 'eduClosed',case when g%11=0 then 'invalid' else '2025-11-01 1h' end,'edu2ho','2025-11-01 8H','eduCrane','2025-11-01 8h',
 'notes',repeat('x',600),'employmentHistory',jsonb_build_array(jsonb_build_object('source','manual','previous',jsonb_build_object('company','old')))) order by g) from generate_series(1,10000)g),updated_at='2026-12-09 00:00:00+00' where id='main_v1_roster_master';
insert into public.hanyang_safety_store values('main_v1_edu_schedule','[]','[{"kind":"education","category":"regular","status":"completed","date":"2025-11-10","confirmedAt":"2025-11-10","confirmedKeys":["worker:N1","worker:N2","worker:N1"]},{"kind":"education","category":"regular","status":"scheduled","date":"2025-11-10","confirmedKeys":["worker:N3"]}]','[]','2026-12-09 00:00:00+00');
insert into public.she_v24_nonconformities select '2025-11-01'::date+(g%30),g%3=0,case when g%7=0 then '' when g%9=0 then '한양이엔지' else '업체'||g%25 end from generate_series(1,500)g;
insert into public.she_v24_recurrence_documents select case when g%3=0 then 'draft' else 'ready' end,'2025-11-01'::date+(g%30),'업체'||g%25 from generate_series(1,80)g;
insert into public.she_v24_health_followup_cases select 'w'||g,'2025-11-01'::date+(g%30),case when g%3=0 then '2025-11-20'::date end,case when g%3=0 then 'closed' else 'active' end from generate_series(1,200)g;
insert into public.she_v24_accidents select 'worker:N'||g,'2025-11-01'::date+(g%30),case when g%7=0 then now() end from generate_series(1,50)g;
insert into public.she_v24_penalties select 'worker:N'||g%60,'2025-11-01'::date+(g%30),case when g%2=0 then '1OUT' else '2OUT' end,g%7=0 from generate_series(1,120)g;
insert into public.hanyang_safety_store
 select 'main_v10_chunk_'||g,'[]', (select jsonb_agg(jsonb_build_object('id','r'||g||'-'||j,'measureText',repeat(md5((g*1000+j)::text),23),'riskText','가상 위험','category','가상 작업') order by j) from generate_series(1,800)j),'[]','2026-12-09 00:00:00+00' from generate_series(0,14)g;

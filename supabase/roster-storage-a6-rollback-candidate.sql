-- Candidate rollback ONLY after explicit operational approval; tested in disposable CI.
-- Preflight must confirm schema did not preexist and live function definitions match expected.
-- Restore original public functions and original grants before removing the private helper.
BEGIN;
CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  prior jsonb;
  previous_time timestamptz;
  new_time timestamptz;
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  SELECT to_jsonb(r) INTO prior
  FROM public.hanyang_safety_store r
  WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;
  previous_time := (prior->>'updated_at')::timestamptz;
  IF previous_time IS DISTINCT FROM p_expected_updated_at THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;

  -- Preserve optimistic concurrency checks even for a no-op.
  -- A byte-equivalent logical state needs no new revision or recovery copy.
  IF prior->'documents' = p_documents AND prior->'items' = p_items AND prior->'users' = p_users THEN
    RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',previous_time,'unchanged',true);
  END IF;

  INSERT INTO public.she_v24_store_history (store_id, actor_id, previous_row)
    VALUES (p_id, p_actor, prior);

  UPDATE public.hanyang_safety_store SET
    documents = p_documents,
    items = p_items,
    users = p_users,
    updated_at = greatest(clock_timestamp(), previous_time + interval '1 microsecond')
  WHERE id = p_id RETURNING updated_at INTO new_time;

  RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',new_time);
END;
$function$
;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid,p_session text,p_expected timestamptz,p_documents jsonb,p_users jsonb,p_ops jsonb,p_order jsonb,p_count integer,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $fn$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return jsonb_build_object('status','invalid');end if;
 if jsonb_array_length(p_documents)>2000 or jsonb_array_length(p_users)>2000 then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  if p_ops is not null then return jsonb_build_object('status','invalid');end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  -- Single locked snapshot: expiry cleanup cannot remove a checked chunk
  -- between completeness verification and aggregation.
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
 select items,updated_at into base_items,base_time from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
 if next_items is null then return jsonb_build_object('status','invalid');end if;
 result:=public.she_v24_cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $fn$;


REVOKE ALL ON FUNCTION public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid), public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid), public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid) TO service_role;
DROP FUNCTION she_v24_internal.cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid);
-- Restore the public read functions before removing their private dependency.
-- Older A6 candidates have no private report helper and retain their original rollback.
DO $a5_read_rollback$
BEGIN
 IF to_regprocedure('she_v24_internal.stats_report_a5(uuid,text)') IS NOT NULL THEN
   EXECUTE $prior_risk$CREATE OR REPLACE FUNCTION public.she_v24_risk_batch_conditional(p_ids text[], p_versions jsonb)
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
;$prior_risk$;
   EXECUTE $prior_stats$CREATE OR REPLACE FUNCTION public.she_v24_statistics(p_actor uuid, p_month text)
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
 course_values AS MATERIALIZED (SELECT k,field,btrim(coalesce(x->>field,'')) value FROM active CROSS JOIN unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane']) field),
 course_parsed AS MATERIALIZED (SELECT value,coalesce(((regexp_match(value, '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric>=8,false) done FROM (SELECT DISTINCT value FROM course_values) d),
 courses AS (SELECT v.k,v.field,p.done FROM course_values v JOIN course_parsed p USING(value)),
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
;$prior_stats$;
   DROP FUNCTION she_v24_internal.stats_report_a5(uuid,text);
 END IF;
END
$a5_read_rollback$;
DROP SCHEMA she_v24_internal RESTRICT;
create or replace function public.she_v24_roster_apply_delta_v2(p_base jsonb,p_ops jsonb,p_order jsonb,p_count integer)
returns jsonb language plpgsql immutable set search_path='' as $fn$
declare n integer; result jsonb;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return null;end if;
 if jsonb_array_length(p_base)>10000 or jsonb_array_length(p_ops)>20000 then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_base) b where jsonb_typeof(b) is distinct from 'object' or
    jsonb_typeof(b->'uid') is distinct from 'string' or length(b->>'uid') not between 1 and 100)
 or (select count(distinct b->>'uid') from jsonb_array_elements(p_base)b)<>jsonb_array_length(p_base) then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
    or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
    or coalesce(o->>'kind','') not in ('add','replace','delete')
    or (o->>'kind'='delete' and o ? 'item')
    or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
      or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
 or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops)o)<>jsonb_array_length(p_ops) then return null;end if;
 if exists(with b as (select x->>'uid' uid from jsonb_array_elements(p_base)x)
   select 1 from jsonb_array_elements(p_ops)o left join b on b.uid=o->>'uid'
   where (o->>'kind'='add' and b.uid is not null) or (o->>'kind' in ('replace','delete') and b.uid is null))
 then return null;end if;
 -- Rebuild once in original relative order; additions append in operation order.
 with b as (select value item,ord,value->>'uid' uid from jsonb_array_elements(p_base) with ordinality as e(value,ord)),
 o as (select value op,ord,value->>'uid' uid from jsonb_array_elements(p_ops) with ordinality as e(value,ord)),
 merged as (
   select case when o.op->>'kind'='replace' then o.op->'item' else b.item end item,b.ord
   from b left join o using(uid) where o.op->>'kind' is distinct from 'delete'
   union all select o.op->'item',jsonb_array_length(p_base)+o.ord from o where o.op->>'kind'='add'
 )
 select count(*),coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into n,result from merged;
 if n<>p_count then return null;end if;
 if p_order is not null and p_order<>'null'::jsonb then
  if jsonb_typeof(p_order) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_order)<>n or exists(select 1 from jsonb_array_elements(p_order)x where jsonb_typeof(x)<>'string')
  or (select count(distinct x) from jsonb_array_elements(p_order)x)<>n then return null;end if;
  with b as (select x item,x->>'uid' uid from jsonb_array_elements(result)x),
   o as (select value#>>'{}' uid,ord from jsonb_array_elements(p_order) with ordinality e(value,ord))
  select count(*),coalesce(jsonb_agg(b.item order by o.ord),'[]'::jsonb) into n,result from o join b using(uid);
  if n<>p_count then return null;end if;
 end if;
 return result;
end $fn$;
COMMIT;

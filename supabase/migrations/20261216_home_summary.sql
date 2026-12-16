-- Main screen (index.html) dashboard: one lightweight, read-only summary.
--
-- * Counts and short lists only. No worker names, numbers, phones or birthdates leave
--   the database; the only text values are company names, course labels and
--   education schedule titles/times (already shown to every approved account in the
--   education calendar).
-- * Same result for every approved account (person's decision 2026-12-16: general
--   workers do not use the platform, so no per-module gating for these numbers).
--   The edge function caches it briefly, so concurrent users share one computation.
-- * Rules mirror the existing screens so numbers match:
--     active workers      = she_v24_statistics roster.active (named, deduplicated by
--                           she_perf_worker_key, no resignDate)
--     regular incomplete  = statistics "미이수" (active - confirmed regular this month)
--     expiring            = roster-dashboard-core.js parseEducation/recordState
--                           (started, under 8h, due = date + 2 calendar months,
--                           due within the next 7 days; eduCrane skipped for 용접공)
--     health targets      = statistics health.active_cases rule (status not entered/closed)
--     month accidents     = statistics performance.accident_cases rule
-- * STABLE, no writes. Execute granted to service_role only (edge function).
-- Rollback: DROP FUNCTION public.she_v24_home_summary(uuid);

CREATE OR REPLACE FUNCTION public.she_v24_home_summary(p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
 today date := (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 month_text text := to_char((statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date,'YYYY-MM');
 first_day date := date_trunc('month',(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date)::date;
 next_day date;
 r jsonb; ev jsonb;
 roster jsonb := NULL; edu jsonb := NULL; perf jsonb; health jsonb; sched jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN
  RETURN jsonb_build_object('code',403);
 END IF;
 next_day := (first_day + interval '1 month')::date;

 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(ev)<>'array' OR ev IS NULL THEN ev := NULL; END IF;

 -- Today's schedule (education calendar). Attendee counts only.
 WITH e AS (
  SELECT x, ord FROM jsonb_array_elements(coalesce(ev,'[]'::jsonb)) WITH ORDINALITY t(x,ord)
  WHERE jsonb_typeof(x)='object' AND x->>'date'=to_char(today,'YYYY-MM-DD') AND coalesce(x->>'status','')<>'cancelled'
 )
 SELECT jsonb_build_object(
  'today', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'time', left(coalesce(x->>'startTime',''),5),
      'title', left(coalesce(nullif(btrim(x->>'title'),''),'교육'),60),
      'count', CASE WHEN jsonb_typeof(x->'attendeeKeys')='array' THEN jsonb_array_length(x->'attendeeKeys') ELSE 0 END)
     ORDER BY coalesce(x->>'startTime',''), ord) FROM (SELECT * FROM e ORDER BY coalesce(x->>'startTime',''), ord LIMIT 8) z),'[]'::jsonb),
  'today_count', (SELECT count(DISTINCT k) FROM e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(x->'attendeeKeys')='array' THEN x->'attendeeKeys' ELSE '[]'::jsonb END) k
                  WHERE coalesce(x->>'kind','education')='education'),
  'today_sessions', (SELECT count(*) FROM e WHERE coalesce(x->>'kind','education')='education'))
 INTO sched;

 IF jsonb_typeof(r)='array' THEN
  WITH projected AS MATERIALIZED (
   SELECT ord, btrim(coalesce(x->>'name',''))<>'' AS named,
          coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) AS k,
          coalesce(btrim(x->>'company'),'') AS company,
          btrim(coalesce(x->>'resignDate','')) AS resigned,
          regexp_replace(normalize(coalesce(x->>'job',''),NFKC),'[[:space:]\u00a0\u200b-\u200d\u2060\ufeff]','','g') AS job,
          x
   FROM jsonb_array_elements(r) WITH ORDINALITY t(x,ord)
   WHERE jsonb_typeof(x)='object'
  ), workers AS (
   SELECT DISTINCT ON(k) k, company, resigned, job, x FROM projected WHERE named ORDER BY k, ord
  ), active AS MATERIALIZED (SELECT * FROM workers WHERE resigned=''),
  regular AS (
   SELECT DISTINCT key FROM jsonb_array_elements(coalesce(ev,'[]'::jsonb)) e
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key
   WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed'
     AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=month_text
  ), not_regular AS (
   SELECT a.company FROM active a WHERE NOT EXISTS (SELECT 1 FROM regular g WHERE g.key=a.k)
  ), courses(ckey, label, pos) AS (
   VALUES ('eduCommon','공통교육',1),('edu13ho','13호(운반)',2),('edu38ho','38호(화재)',3),('edu4ho','4호',4),
          ('edu35ho','35호',5),('eduClosed','밀폐',6),('edu2ho','2호(용접)',7),('eduCrane','크레인',8)
  ), raw AS (
   SELECT a.k, c.label, c.pos, btrim(coalesce(a.x->>c.ckey,'')) AS v
   FROM active a CROSS JOIN courses c
   WHERE NOT (c.ckey='eduCrane' AND a.job='용접공')
  ), parsed AS (
   SELECT k, label, pos,
          (regexp_match(v,'(?:^|[^0-9A-Za-z_])([0-9]{4}-[0-9]{2}-[0-9]{2})(?:$|[^0-9A-Za-z_])'))[1] AS d,
          coalesce(((regexp_match(v,'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric,0) AS hours
   FROM raw WHERE v<>''
  ), due AS (
   SELECT k, label, pos, (CASE WHEN pg_input_is_valid(d,'date') THEN d::date END + interval '2 months')::date AS due_on
   FROM parsed WHERE d IS NOT NULL AND hours<8 AND pg_input_is_valid(d,'date')
  ), soon AS (
   SELECT k, label, pos, due_on - today AS days FROM due WHERE due_on>today AND due_on<=today+7
  )
  SELECT
   jsonb_build_object('active',(SELECT count(*) FROM active),'total',(SELECT count(*) FROM workers)),
   jsonb_build_object(
    'regular_available', ev IS NOT NULL,
    'regular_incomplete', CASE WHEN ev IS NULL THEN NULL ELSE (SELECT count(*) FROM not_regular) END,
    'regular_companies', CASE WHEN ev IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('company',company,'count',n) ORDER BY n DESC, company)
        FROM (SELECT nullif(company,'') company, count(*) n FROM not_regular GROUP BY 1 ORDER BY 2 DESC, 1 NULLS LAST LIMIT 4) z),'[]'::jsonb) END,
    'expiring_count',(SELECT count(DISTINCT k) FROM soon),
    'expiring',coalesce((SELECT jsonb_agg(jsonb_build_object('course',label,'days',days,'count',n) ORDER BY days, pos)
        FROM (SELECT label, pos, min(days) days, count(DISTINCT k) n FROM soon GROUP BY label, pos ORDER BY 3, 2 LIMIT 4) z),'[]'::jsonb))
  INTO roster, edu;
 END IF;

 edu := coalesce(edu, jsonb_build_object('regular_available',false,'regular_incomplete',NULL,'regular_companies','[]'::jsonb,'expiring_count',NULL,'expiring','[]'::jsonb)) || sched;

 SELECT jsonb_build_object('month_accidents',count(*)) INTO perf
 FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day;

 SELECT jsonb_build_object(
   'active_cases',(SELECT count(DISTINCT worker_uid) FROM public.she_v24_health_followup_cases WHERE status NOT IN ('entered','closed')),
   'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('label',s.label,'count',g.n) ORDER BY s.pos)
      FROM (VALUES ('hold','입사 보류',1),('retest','재검진·재측정',2),('results','결과 대기',3),('cleared','입사 가능 확인',4)) s(status,label,pos)
      JOIN (SELECT status, count(DISTINCT worker_uid) n FROM public.she_v24_health_followup_cases GROUP BY status) g ON g.status=s.status),'[]'::jsonb))
 INTO health;

 RETURN jsonb_build_object('code',200,'as_of',to_char(today,'YYYY-MM-DD'),
   'generated_at',to_char(statement_timestamp() AT TIME ZONE 'Asia/Seoul','HH24:MI'),
   'roster',roster,'education',edu,'performance',perf,'health',health);
END $function$;

REVOKE ALL ON FUNCTION public.she_v24_home_summary(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.she_v24_home_summary(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_home_summary(uuid) TO service_role;

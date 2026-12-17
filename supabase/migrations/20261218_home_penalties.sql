-- Main screen (index.html) dashboard: "패널티 대상자" panel (replaces 정기교육 미이수자).
--
-- * Lists workers who are currently penalty targets, with 업체명 · 공종 · 이름 and the
--   current stage (1OUT / 2OUT) plus the 지속관리(hold) flag.
-- * Same rule as 실적 > 패널티관리 (she_perf_api 'penalty_list'):
--     has1 = a live 1OUT whose expiry (she_perf_penalty_expiry) is empty or after today
--     has2 = a live 2OUT issued within the last 60 days
--     held = active row in she_v24_penalty_holds
--   live = not archived and not source-cancelled. Stage = 2OUT when has2, otherwise 1OUT.
-- * Person's rules (2026-12-18): a 2OUT leaves the list once its 60 days have passed, and
--   resigned workers (roster resignDate set) are never listed. So a worker is listed only
--   while has1 or has2; the 지속관리 hold is shown as a flag but does not keep a worker
--   on the list by itself.
-- * Worker names leave the database, so this is gated on the penalty read permission
--   (she_perf_allow(actor,'penalty',false)), unlike the count-only home summary.
-- * 공종: the linked 부적합 record's trade (latest), else the roster 'process' value.
--   The roster is scanned once for the listed workers (name prefilter first).
-- * STABLE, no writes. Execute granted to service_role only (edge function).
-- Rollback: DROP FUNCTION public.she_v24_home_penalties(uuid); DROP FUNCTION public.she_v24_home_penalties_list(date);

CREATE OR REPLACE FUNCTION public.she_v24_home_penalties(p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
 today date := public.she_perf_today();
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN
  RETURN jsonb_build_object('code',403);
 END IF;
 IF NOT public.she_perf_allow(p_actor,'penalty',false) THEN
  RETURN jsonb_build_object('code',200,'allowed',false);
 END IF;

 RETURN public.she_v24_home_penalties_list(today);
END $function$;

-- The list itself (plain CTEs, no temp tables). Called only by she_v24_home_penalties.
CREATE OR REPLACE FUNCTION public.she_v24_home_penalties_list(p_today date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
 WITH live AS (
  SELECT p.worker_key, p.level, p.issued_on, p.id, p.source_id, public.she_perf_penalty_expiry(p) AS exp
  FROM public.she_v24_penalties p WHERE p.archived_at IS NULL AND NOT p.source_cancelled
 ), per AS (
  SELECT worker_key,
   bool_or(level='2OUT' AND issued_on+60>p_today) AS has2,
   bool_or(level='1OUT' AND (exp IS NULL OR exp>p_today)) AS has1,
   max(issued_on) AS last_on
  FROM live GROUP BY worker_key
 ), holds AS (
  SELECT worker_key FROM public.she_v24_penalty_holds WHERE active
 ), targets AS (
  SELECT p.worker_key, h.worker_key IS NOT NULL AS held, p.has1, p.has2, p.last_on
  FROM per p LEFT JOIN holds h ON h.worker_key=p.worker_key
  WHERE p.has1 OR p.has2
 ), names AS (
  SELECT DISTINCT ON(worker_key) worker_key, worker_name, company FROM (
   SELECT worker_key, worker_name, company, updated_at dt FROM public.she_v24_penalties WHERE archived_at IS NULL AND worker_key IN (SELECT worker_key FROM targets)
   UNION ALL SELECT worker_key, worker_name, company, designated_at FROM public.she_v24_penalty_holds WHERE active AND worker_key IN (SELECT worker_key FROM targets)
  ) n ORDER BY worker_key, dt DESC
 ), nc_trade AS (
  SELECT DISTINCT ON(l.worker_key) l.worker_key, btrim(n.trade) AS trade
  FROM live l JOIN public.she_v24_nonconformities n ON n.id=l.source_id
  WHERE l.worker_key IN (SELECT worker_key FROM targets) AND btrim(coalesce(n.trade,''))<>''
  ORDER BY l.worker_key, l.issued_on DESC, l.id
 ), base AS (
  SELECT t.*, coalesce(nm.worker_name,'') AS worker_name, coalesce(nm.company,'') AS company, nt.trade
  FROM targets t LEFT JOIN names nm USING(worker_key) LEFT JOIN nc_trade nt USING(worker_key)
 ), roster_trade AS (
  -- Listed workers only; the name prefilter keeps the key function off most rows.
  -- Same key/dedup rule as the dashboard (first named roster row per key).
  SELECT DISTINCT ON(k) k AS worker_key, nullif(btrim(coalesce(x->>'process','')),'') AS trade,
         btrim(coalesce(x->>'resignDate',''))<>'' AS resigned
  FROM public.hanyang_safety_store s
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN EXISTS(SELECT 1 FROM base) AND jsonb_typeof(s.items)='array' THEN s.items ELSE '[]'::jsonb END) WITH ORDINALITY t(x,ord)
  CROSS JOIN LATERAL (SELECT public.she_perf_worker_key(x) AS k) kk
  WHERE s.id='main_v1_roster_master'
    AND btrim(coalesce(x->>'name','')) IN (SELECT btrim(worker_name) FROM base)
    AND kk.k IN (SELECT worker_key FROM base)
  ORDER BY k, ord
 ), rows AS (
  SELECT b.*, coalesce(b.trade, rt.trade, '') AS trade_out,
         CASE WHEN b.has2 THEN '2OUT' ELSE '1OUT' END AS stage
  FROM base b LEFT JOIN roster_trade rt USING(worker_key)
  WHERE NOT coalesce(rt.resigned,false)
 )
 SELECT jsonb_build_object('code',200,'allowed',true,
  'total',(SELECT count(*) FROM rows),
  'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'name',left(worker_name,40),'company',left(company,60),'trade',left(trade_out,60),'level',stage,'held',held)
     ORDER BY held DESC, stage DESC, last_on DESC NULLS LAST, worker_name, worker_key)
   FROM (SELECT * FROM rows ORDER BY held DESC, stage DESC, last_on DESC NULLS LAST, worker_name, worker_key LIMIT 50) z),'[]'::jsonb))
$function$;

REVOKE ALL ON FUNCTION public.she_v24_home_penalties(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.she_v24_home_penalties(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_home_penalties(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.she_v24_home_penalties_list(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.she_v24_home_penalties_list(date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_home_penalties_list(date) TO service_role;

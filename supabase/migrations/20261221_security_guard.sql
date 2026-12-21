-- 12~15단계 보안 강화 (2026-12-21)
--  * 개발자 도구 단축키 감지 → 서버가 실제 계정을 확인해 approved→blocked 전환, 모든 세션 종료
--  * 본인(지정 계정 ID) 예외, 최고관리자 잠금 방지, 차단 이력 + 복구/유지 결정
--  * 수동 IP/대역 차단, 국가 단위 허용 목록 (기본: 꺼짐), 지정 계정 예외
-- 기존 로그인·승인·업무 권한·데이터는 바꾸지 않는다. 새 표/함수는 service_role 전용.
-- 되돌리기: 파일 끝 주석의 ROLLBACK 참고.
BEGIN;

-- 1. 정책 (1행)
CREATE TABLE IF NOT EXISTS public.she_v24_security_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  devtools_guard boolean NOT NULL DEFAULT true,
  devtools_action text NOT NULL DEFAULT 'block' CHECK (devtools_action IN ('block','record')),
  ip_guard boolean NOT NULL DEFAULT true,
  allowed_countries text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (cardinality(allowed_countries) <= 50),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.she_v24_security_policy(singleton) VALUES (true) ON CONFLICT DO NOTHING;

-- 2. 예외 계정 (역할이 아니라 고유 계정 ID 기준)
CREATE TABLE IF NOT EXISTS public.she_v24_security_exempt (
  account_id uuid PRIMARY KEY REFERENCES public.she_v24_accounts(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- 배포 시점의 유일한 최고관리자(사용자 본인) 계정 ID를 예외로 등록한다.
-- 이후 새로 생기는 최고관리자는 자동으로 예외가 되지 않는다.
INSERT INTO public.she_v24_security_exempt(account_id,note)
SELECT id,'owner' FROM public.she_v24_accounts
 WHERE role='super_admin' AND status='approved'
   AND (SELECT count(*) FROM public.she_v24_accounts WHERE role='super_admin')=1
ON CONFLICT DO NOTHING;

-- 3. 보안 차단·의심 이력
CREATE TABLE IF NOT EXISTS public.she_v24_security_incidents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('devtools_block','devtools_suspect','devtools_protected','network_denied')),
  account_id uuid REFERENCES public.she_v24_accounts(id) ON DELETE SET NULL,
  login_id text,
  detected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ip text CHECK (ip IS NULL OR char_length(ip) <= 45),
  country text CHECK (country IS NULL OR country ~ '^[A-Z0-9]{2}$'),
  module text CHECK (module IS NULL OR module ~ '^[a-z0-9_.-]{1,60}$'),
  signal text NOT NULL CHECK (signal ~ '^[a-z0-9_]{1,40}$'),
  confidence text NOT NULL CHECK (confidence IN ('high','low')),
  detect_count integer NOT NULL DEFAULT 1 CHECK (detect_count >= 1),
  prev_status text,
  new_status text,
  logout_result text CHECK (logout_result IS NULL OR char_length(logout_result) <= 40),
  review_result text CHECK (review_result IS NULL OR review_result IN ('restored','kept','deleted')),
  reviewed_at timestamptz,
  reviewed_by uuid
);
CREATE INDEX IF NOT EXISTS she_v24_sec_incidents_time ON public.she_v24_security_incidents(detected_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS she_v24_sec_incidents_dedup ON public.she_v24_security_incidents(account_id, kind, signal, last_seen_at DESC);

-- 4. IP / 대역 차단
CREATE TABLE IF NOT EXISTS public.she_v24_ip_blocks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cidr cidr NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 100),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid
);
CREATE INDEX IF NOT EXISTS she_v24_ip_blocks_active ON public.she_v24_ip_blocks(id) WHERE revoked_at IS NULL;

ALTER TABLE public.she_v24_security_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_security_exempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_security_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_ip_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.she_v24_security_policy, public.she_v24_security_exempt,
  public.she_v24_security_incidents, public.she_v24_ip_blocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.she_v24_security_policy, public.she_v24_security_exempt,
  public.she_v24_security_incidents, public.she_v24_ip_blocks TO service_role;

-- 기존 보안 이벤트 표에 새 이벤트 종류 추가 (기존 종류 유지)
ALTER TABLE public.she_v24_security_events DROP CONSTRAINT IF EXISTS she_v24_security_events_event_type_check;
ALTER TABLE public.she_v24_security_events ADD CONSTRAINT she_v24_security_events_event_type_check
  CHECK (event_type IN ('permission_change','permission_change_burst','sensitive_read_burst',
    'permission_denied_burst','duplicate_login_replaced',
    'devtools_auto_block','security_block_review','security_policy_change','ip_block_change'));

-- 5. 보조 함수
CREATE OR REPLACE FUNCTION public.she_v24_try_inet(p text)
RETURNS inet LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $f$
BEGIN
  IF p IS NULL OR char_length(p) > 45 OR p !~ '^[0-9a-fA-F:.]+$' THEN RETURN NULL; END IF;
  RETURN p::inet;
EXCEPTION WHEN others THEN RETURN NULL;
END $f$;

-- 계정이 이 네트워크에서 접속할 수 있는지. 예외 계정은 항상 허용.
-- 반환: NULL(허용) 또는 'ip_blocked' / 'country_blocked'
CREATE OR REPLACE FUNCTION public.she_v24_network_denial(p_account uuid, p_ip text, p_country text)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $f$
WITH pol AS (SELECT ip_guard, allowed_countries FROM public.she_v24_security_policy WHERE singleton),
     ip AS (SELECT public.she_v24_try_inet(p_ip) v)
SELECT CASE
  WHEN p_account IS NOT NULL AND EXISTS(SELECT 1 FROM public.she_v24_security_exempt WHERE account_id=p_account) THEN NULL
  WHEN NOT coalesce((SELECT ip_guard FROM pol), false) THEN NULL
  WHEN (SELECT v FROM ip) IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.she_v24_ip_blocks b
     WHERE b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > statement_timestamp())
       AND (SELECT v FROM ip) <<= b.cidr) THEN 'ip_blocked'
  WHEN cardinality(coalesce((SELECT allowed_countries FROM pol), '{}')) > 0
   AND p_country ~ '^[A-Z]{2}$' AND p_country <> 'XX' AND p_country <> 'T1'
   AND NOT (p_country = ANY(coalesce((SELECT allowed_countries FROM pol),'{}'::text[]))) THEN 'country_blocked'
  ELSE NULL END
$f$;

-- 업무 API 인증 (기존 she_v24_gateway_auth + 네트워크 검사). 기존 함수는 되돌리기용으로 유지.
CREATE OR REPLACE FUNCTION public.she_v24_gateway_auth_net(p_hash text, p_ip text, p_country text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
WITH base AS (SELECT public.she_v24_gateway_auth(p_hash) r)
SELECT CASE
  WHEN (SELECT (r->>'code')::int FROM base) = 200
   AND public.she_v24_network_denial(((SELECT r FROM base)->'account'->>'id')::uuid, p_ip, p_country) IS NOT NULL
  THEN jsonb_build_object('code',403,'network',true)
  ELSE (SELECT r FROM base) END
$f$;

CREATE OR REPLACE FUNCTION public.she_v24_auth_context_net(p_hash text, p_ip text, p_country text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
WITH base AS (SELECT public.she_v24_auth_context(p_hash) r)
SELECT CASE
  WHEN (SELECT (r->>'code')::int FROM base) = 200
   AND public.she_v24_network_denial(((SELECT r FROM base)->'account'->>'id')::uuid, p_ip, p_country) IS NOT NULL
  THEN jsonb_build_object('code',403,'network',true)
  ELSE (SELECT r FROM base) END
$f$;

-- 화면이 단축키를 막을지 결정할 때 쓰는 정책 (서버가 최종 판단하므로 화면 변조로 예외를 얻지 못함)
CREATE OR REPLACE FUNCTION public.she_v24_devtools_policy(p_account uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
SELECT jsonb_build_object(
  'enabled', coalesce((SELECT devtools_guard FROM public.she_v24_security_policy WHERE singleton), false),
  'action', coalesce((SELECT devtools_action FROM public.she_v24_security_policy WHERE singleton), 'record'),
  'exempt', EXISTS(SELECT 1 FROM public.she_v24_security_exempt WHERE account_id=p_account))
$f$;

-- 6. 개발자 도구 감지 신고 처리 (계정·세션은 서버가 토큰으로 확인한 값만 받는다)
CREATE OR REPLACE FUNCTION public.she_v24_report_devtools(
  p_account uuid, p_session uuid, p_signal text, p_confidence text,
  p_module text, p_ip text, p_country text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE
  acc record; pol record; revoked integer := 0; inc_id bigint;
  now_at timestamptz := clock_timestamp();
  v_module text := CASE WHEN p_module ~ '^[a-z0-9_.-]{1,60}$' THEN p_module END;
  v_ip text := host(public.she_v24_try_inet(p_ip));
  v_country text := CASE WHEN p_country ~ '^[A-Z0-9]{2}$' THEN p_country END;
BEGIN
  IF p_account IS NULL OR p_session IS NULL OR p_signal !~ '^[a-z0-9_]{1,40}$'
     OR p_confidence NOT IN ('high','low') THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  SELECT id, login_id, role, status INTO acc FROM public.she_v24_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND OR acc.status <> 'approved' THEN RETURN jsonb_build_object('status','forbidden'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_sessions WHERE id=p_session AND account_id=p_account
                 AND revoked_at IS NULL AND expires_at>now_at) THEN
    RETURN jsonb_build_object('status','invalid_session');
  END IF;
  IF EXISTS(SELECT 1 FROM public.she_v24_security_exempt WHERE account_id=p_account) THEN
    RETURN jsonb_build_object('status','exempt');
  END IF;
  SELECT devtools_guard, devtools_action INTO pol FROM public.she_v24_security_policy WHERE singleton;
  IF NOT coalesce(pol.devtools_guard,false) THEN RETURN jsonb_build_object('status','disabled'); END IF;

  IF p_confidence='high' AND pol.devtools_action='block' AND acc.role <> 'super_admin' THEN
    UPDATE public.she_v24_accounts SET status='blocked', updated_at=now_at WHERE id=p_account;
    UPDATE public.she_v24_sessions SET revoked_at=now_at WHERE account_id=p_account AND revoked_at IS NULL;
    GET DIAGNOSTICS revoked = ROW_COUNT;
    INSERT INTO public.she_v24_security_incidents(kind,account_id,login_id,ip,country,module,signal,confidence,
      prev_status,new_status,logout_result)
    VALUES ('devtools_block',p_account,acc.login_id,v_ip,v_country,v_module,p_signal,'high',
      'approved','blocked','sessions_revoked:'||revoked)
    RETURNING id INTO inc_id;
    INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
    VALUES (NULL,p_account,'devtools_auto_block','warning',
      jsonb_build_object('incident',inc_id,'signal',p_signal,'module',v_module,'ip',v_ip,
        'before','approved','after','blocked','sessions_revoked',revoked));
    RETURN jsonb_build_object('status','blocked','incident',inc_id,'sessions_revoked',revoked);
  END IF;

  -- 기록만: 같은 계정·신호는 10분 안에 한 줄로 합친다.
  UPDATE public.she_v24_security_incidents
     SET detect_count=detect_count+1, last_seen_at=now_at
   WHERE id=(SELECT id FROM public.she_v24_security_incidents
              WHERE account_id=p_account AND signal=p_signal
                AND kind IN ('devtools_suspect','devtools_protected')
                AND last_seen_at > now_at - interval '10 minutes'
              ORDER BY last_seen_at DESC LIMIT 1)
  RETURNING id INTO inc_id;
  IF inc_id IS NULL THEN
    INSERT INTO public.she_v24_security_incidents(kind,account_id,login_id,ip,country,module,signal,confidence)
    VALUES (CASE WHEN p_confidence='high' AND acc.role='super_admin' THEN 'devtools_protected' ELSE 'devtools_suspect' END,
      p_account,acc.login_id,v_ip,v_country,v_module,p_signal,p_confidence)
    RETURNING id INTO inc_id;
  END IF;
  -- 이력 크기 제한: 기록 전용 행은 180일 보관 (차단 행은 보관)
  IF random() < 0.01 THEN
    DELETE FROM public.she_v24_security_incidents
     WHERE kind IN ('devtools_suspect','network_denied') AND last_seen_at < now_at - interval '180 days';
  END IF;
  RETURN jsonb_build_object('status','recorded','incident',inc_id);
END $f$;

-- 네트워크 거부 기록 (같은 IP·계정 10분 단위 합침)
CREATE OR REPLACE FUNCTION public.she_v24_record_network_denial(
  p_account uuid, p_ip text, p_country text, p_reason text, p_module text)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE v_ip text := host(public.she_v24_try_inet(p_ip)); n bigint; now_at timestamptz := clock_timestamp();
BEGIN
  IF p_reason NOT IN ('ip_blocked','country_blocked') THEN RETURN; END IF;
  UPDATE public.she_v24_security_incidents SET detect_count=detect_count+1, last_seen_at=now_at
   WHERE id=(SELECT id FROM public.she_v24_security_incidents
              WHERE kind='network_denied' AND signal=p_reason AND account_id IS NOT DISTINCT FROM p_account
                AND ip IS NOT DISTINCT FROM v_ip AND last_seen_at > now_at - interval '10 minutes'
              ORDER BY last_seen_at DESC LIMIT 1)
  RETURNING id INTO n;
  IF n IS NULL THEN
    INSERT INTO public.she_v24_security_incidents(kind,account_id,login_id,ip,country,module,signal,confidence)
    SELECT 'network_denied',p_account,(SELECT login_id FROM public.she_v24_accounts WHERE id=p_account),v_ip,
      CASE WHEN p_country ~ '^[A-Z0-9]{2}$' THEN p_country END,
      CASE WHEN p_module ~ '^[a-z0-9_.-]{1,60}$' THEN p_module END,p_reason,'high';
  END IF;
END $f$;

-- 7. 최고관리자: 차단 검토 (복구 / 유지). 역할·업무 권한은 건드리지 않는다.
CREATE OR REPLACE FUNCTION public.she_v24_security_review(p_actor uuid, p_incident bigint, p_decision text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE inc record; acc record; now_at timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN
    RETURN jsonb_build_object('code',403); END IF;
  IF p_decision NOT IN ('restore','keep') THEN RETURN jsonb_build_object('code',400); END IF;
  SELECT * INTO inc FROM public.she_v24_security_incidents WHERE id=p_incident AND kind='devtools_block' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('code',404); END IF;
  IF inc.review_result IN ('restored','deleted') THEN RETURN jsonb_build_object('code',409); END IF;
  IF inc.account_id IS NULL THEN
    UPDATE public.she_v24_security_incidents SET review_result='deleted', reviewed_at=now_at, reviewed_by=p_actor WHERE id=p_incident;
    RETURN jsonb_build_object('code',409,'deleted',true);
  END IF;
  SELECT id, status, role INTO acc FROM public.she_v24_accounts WHERE id=inc.account_id FOR UPDATE;
  IF p_decision='restore' THEN
    IF acc.status <> 'blocked' THEN RETURN jsonb_build_object('code',409,'status',acc.status); END IF;
    UPDATE public.she_v24_accounts SET status='approved', updated_at=now_at WHERE id=inc.account_id AND status='blocked';
  END IF;
  UPDATE public.she_v24_security_incidents
     SET review_result=CASE WHEN p_decision='restore' THEN 'restored' ELSE 'kept' END,
         reviewed_at=now_at, reviewed_by=p_actor
   WHERE id=p_incident;
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES (p_actor,inc.account_id,'security_block_review','info',
    jsonb_build_object('incident',p_incident,'decision',p_decision,
      'after',CASE WHEN p_decision='restore' THEN 'approved' ELSE acc.status END));
  RETURN jsonb_build_object('code',200,'account_id',inc.account_id);
END $f$;

-- 8. 최고관리자: 정책 변경
CREATE OR REPLACE FUNCTION public.she_v24_set_security_policy(
  p_actor uuid, p_devtools_guard boolean, p_devtools_action text, p_ip_guard boolean,
  p_allowed_countries text[], p_actor_country text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE old record; c text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN
    RETURN jsonb_build_object('code',403); END IF;
  IF p_devtools_guard IS NULL OR p_ip_guard IS NULL OR p_devtools_action NOT IN ('block','record')
     OR p_allowed_countries IS NULL OR cardinality(p_allowed_countries) > 50 THEN
    RETURN jsonb_build_object('code',400); END IF;
  FOREACH c IN ARRAY p_allowed_countries LOOP
    IF c IS NULL OR c !~ '^[A-Z]{2}$' THEN RETURN jsonb_build_object('code',400); END IF;
  END LOOP;
  -- 잠금 방지: 예외가 아닌 관리자가 자기 국가를 빼는 설정은 거부
  IF cardinality(p_allowed_countries) > 0
     AND NOT EXISTS(SELECT 1 FROM public.she_v24_security_exempt WHERE account_id=p_actor)
     AND (p_actor_country IS NULL OR NOT (p_actor_country = ANY(p_allowed_countries))) THEN
    RETURN jsonb_build_object('code',409,'reason','self_country');
  END IF;
  SELECT * INTO old FROM public.she_v24_security_policy WHERE singleton FOR UPDATE;
  UPDATE public.she_v24_security_policy
     SET devtools_guard=p_devtools_guard, devtools_action=p_devtools_action, ip_guard=p_ip_guard,
         allowed_countries=(SELECT coalesce(array_agg(DISTINCT x ORDER BY x),'{}') FROM unnest(p_allowed_countries) x),
         updated_at=now(), updated_by=p_actor
   WHERE singleton;
  INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details)
  VALUES (p_actor,'security_policy_change','info',jsonb_build_object(
    'before',jsonb_build_object('devtools_guard',old.devtools_guard,'devtools_action',old.devtools_action,'ip_guard',old.ip_guard,'allowed_countries',old.allowed_countries),
    'after',jsonb_build_object('devtools_guard',p_devtools_guard,'devtools_action',p_devtools_action,'ip_guard',p_ip_guard,'allowed_countries',p_allowed_countries)));
  RETURN jsonb_build_object('code',200);
END $f$;

-- 9. 최고관리자: IP 차단 추가 / 해제
CREATE OR REPLACE FUNCTION public.she_v24_ip_block_add(
  p_actor uuid, p_cidr text, p_reason text, p_minutes integer, p_actor_ip text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE net cidr; new_id bigint; me inet := public.she_v24_try_inet(p_actor_ip);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN
    RETURN jsonb_build_object('code',403); END IF;
  IF p_cidr IS NULL OR char_length(p_cidr) > 50 OR p_cidr !~ '^[0-9a-fA-F:.]+(/[0-9]{1,3})?$'
     OR char_length(coalesce(p_reason,'')) > 100
     OR (p_minutes IS NOT NULL AND (p_minutes < 5 OR p_minutes > 525600)) THEN
    RETURN jsonb_build_object('code',400); END IF;
  BEGIN net := p_cidr::cidr; EXCEPTION WHEN others THEN RETURN jsonb_build_object('code',400); END;
  -- 너무 넓은 대역(IPv4 /16, IPv6 /32보다 넓음)은 대량 오차단 위험으로 거부
  IF (family(net)=4 AND masklen(net) < 16) OR (family(net)=6 AND masklen(net) < 32) THEN
    RETURN jsonb_build_object('code',400,'reason','too_broad'); END IF;
  -- 잠금 방지: 지금 접속한 IP가 포함되면 거부
  IF me IS NOT NULL AND me <<= net THEN RETURN jsonb_build_object('code',409,'reason','self_ip'); END IF;
  IF (SELECT count(*) FROM public.she_v24_ip_blocks WHERE revoked_at IS NULL) >= 500 THEN
    RETURN jsonb_build_object('code',409,'reason','limit'); END IF;
  INSERT INTO public.she_v24_ip_blocks(cidr,reason,created_by,expires_at)
  VALUES (net,coalesce(p_reason,''),p_actor,CASE WHEN p_minutes IS NULL THEN NULL ELSE now()+make_interval(mins=>p_minutes) END)
  RETURNING id INTO new_id;
  INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details)
  VALUES (p_actor,'ip_block_change','info',jsonb_build_object('op','add','id',new_id,'cidr',net::text,'minutes',p_minutes));
  RETURN jsonb_build_object('code',200,'id',new_id);
END $f$;

CREATE OR REPLACE FUNCTION public.she_v24_ip_block_remove(p_actor uuid, p_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $f$
DECLARE net cidr;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN
    RETURN jsonb_build_object('code',403); END IF;
  UPDATE public.she_v24_ip_blocks SET revoked_at=now(), revoked_by=p_actor
   WHERE id=p_id AND revoked_at IS NULL RETURNING cidr INTO net;
  IF net IS NULL THEN RETURN jsonb_build_object('code',404); END IF;
  INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details)
  VALUES (p_actor,'ip_block_change','info',jsonb_build_object('op','remove','id',p_id,'cidr',net::text));
  RETURN jsonb_build_object('code',200);
END $f$;

-- 10. 최고관리자 화면용 조회 (한 번에)
CREATE OR REPLACE FUNCTION public.she_v24_security_overview()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
SELECT jsonb_build_object(
  'policy',(SELECT to_jsonb(p) - 'singleton' FROM public.she_v24_security_policy p WHERE singleton),
  'exempt',(SELECT coalesce(jsonb_agg(jsonb_build_object('account_id',e.account_id,'login_id',a.login_id,'name',a.display_name,'note',e.note)),'[]')
             FROM public.she_v24_security_exempt e JOIN public.she_v24_accounts a ON a.id=e.account_id),
  'ip_blocks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'cidr',cidr::text,'reason',reason,'created_at',created_at,'expires_at',expires_at) ORDER BY id DESC),'[]')
             FROM public.she_v24_ip_blocks WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())),
  'incidents',(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.detected_at DESC, i.id DESC),'[]') FROM (
     SELECT i.id,i.kind,i.account_id,i.login_id,a.display_name AS name,a.status AS current_status,i.detected_at,i.last_seen_at,
            i.ip,i.country,i.module,i.signal,i.confidence,i.detect_count,i.prev_status,i.new_status,i.logout_result,
            i.review_result,i.reviewed_at,i.reviewed_by
       FROM public.she_v24_security_incidents i LEFT JOIN public.she_v24_accounts a ON a.id=i.account_id
      ORDER BY i.detected_at DESC, i.id DESC LIMIT 300) i))
$f$;

DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.she_v24_try_inet(text)',
    'public.she_v24_network_denial(uuid,text,text)',
    'public.she_v24_gateway_auth_net(text,text,text)',
    'public.she_v24_auth_context_net(text,text,text)',
    'public.she_v24_devtools_policy(uuid)',
    'public.she_v24_report_devtools(uuid,uuid,text,text,text,text,text)',
    'public.she_v24_record_network_denial(uuid,text,text,text,text)',
    'public.she_v24_security_review(uuid,bigint,text)',
    'public.she_v24_set_security_policy(uuid,boolean,text,boolean,text[],text)',
    'public.she_v24_ip_block_add(uuid,text,text,integer,text)',
    'public.she_v24_ip_block_remove(uuid,bigint)',
    'public.she_v24_security_overview()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $g$;
GRANT USAGE, SELECT ON SEQUENCE public.she_v24_security_incidents_id_seq, public.she_v24_ip_blocks_id_seq TO service_role;

COMMIT;

-- 긴급 복구 (Supabase SQL 편집기, 최고관리자 본인이 직접):
--   UPDATE public.she_v24_security_policy SET devtools_guard=false, ip_guard=false WHERE singleton;
--   UPDATE public.she_v24_accounts SET status='approved' WHERE id='<계정 ID>' AND status='blocked';
-- ROLLBACK (업무 데이터 영향 없음):
--   Edge 함수를 이전 버전으로 재배포한 뒤
--   DROP FUNCTION public.she_v24_security_overview(), public.she_v24_ip_block_remove(uuid,bigint),
--     public.she_v24_ip_block_add(uuid,text,text,integer,text),
--     public.she_v24_set_security_policy(uuid,boolean,text,boolean,text[],text),
--     public.she_v24_security_review(uuid,bigint,text), public.she_v24_record_network_denial(uuid,text,text,text,text),
--     public.she_v24_report_devtools(uuid,uuid,text,text,text,text,text), public.she_v24_devtools_policy(uuid),
--     public.she_v24_auth_context_net(text,text,text), public.she_v24_gateway_auth_net(text,text,text),
--     public.she_v24_network_denial(uuid,text,text), public.she_v24_try_inet(text);
--   (이력 표 she_v24_security_incidents 는 보관 권장)

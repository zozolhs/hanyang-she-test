-- 로그인 2단계 확인: 비밀번호 + 구글 OTP(TOTP) (2026-12-30)
--  * 정책 1행. enabled=false 로 만들어지므로 이 파일만 적용해서는 로그인이 바뀌지 않는다.
--  * 필수 대상(scope): optional 원하는 사람만 / editors 최고관리자+연명부 수정 권한자 / all 전원
--  * OTP 비밀값은 Edge 함수가 SHE_V24_OTP_KEY로 암호화한 값만 저장한다. 비상 코드·기기 표시는 해시만 저장한다.
--  * 업체 계정(신규자 신청)은 she_v24_accounts가 아니므로 대상이 아니다.
-- 표/함수는 service_role 전용. 되돌리기: supabase/rollback/20261230_otp_login_rollback.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.she_v24_otp_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  scope text NOT NULL DEFAULT 'editors' CHECK (scope IN ('optional','editors','all')),
  trust_days integer NOT NULL DEFAULT 30 CHECK (trust_days IN (0,7,30)),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.she_v24_otp_policy(singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.she_v24_otp (
  account_id uuid PRIMARY KEY REFERENCES public.she_v24_accounts(id) ON DELETE CASCADE,
  secret_enc text CHECK (char_length(secret_enc) <= 200),
  enrolled_at timestamptz,
  last_step bigint NOT NULL DEFAULT 0,          -- 한 번 쓴 번호는 다시 쓸 수 없다
  pending_enc text CHECK (char_length(pending_enc) <= 200),
  pending_at timestamptz,
  pass_hash text CHECK (pass_hash ~ '^[0-9a-f]{64}$'), -- OTP 통과 뒤 중복 접속 확인까지 이어 주는 10분짜리 표
  pass_expires_at timestamptz,
  CHECK ((secret_enc IS NULL) = (enrolled_at IS NULL))
);
CREATE TABLE IF NOT EXISTS public.she_v24_otp_backup (
  account_id uuid NOT NULL REFERENCES public.she_v24_otp(account_id) ON DELETE CASCADE,
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  used_at timestamptz,
  PRIMARY KEY (account_id, code_hash)
);
CREATE TABLE IF NOT EXISTS public.she_v24_otp_devices (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL REFERENCES public.she_v24_otp(account_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS she_v24_otp_devices_account ON public.she_v24_otp_devices(account_id, created_at DESC);

ALTER TABLE public.she_v24_otp_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_otp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_otp_backup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_otp_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.she_v24_otp_policy, public.she_v24_otp, public.she_v24_otp_backup, public.she_v24_otp_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.she_v24_otp_policy, public.she_v24_otp, public.she_v24_otp_backup, public.she_v24_otp_devices TO service_role;

ALTER TABLE public.she_v24_security_events DROP CONSTRAINT IF EXISTS she_v24_security_events_event_type_check;
ALTER TABLE public.she_v24_security_events ADD CONSTRAINT she_v24_security_events_event_type_check
  CHECK (event_type IN ('permission_change','permission_change_burst','sensitive_read_burst',
    'permission_denied_burst','duplicate_login_replaced','devtools_auto_block','security_block_review',
    'security_policy_change','ip_block_change',
    'otp_enrolled','otp_removed','otp_backup_used','otp_policy_change'));

-- 필수 대상 판단은 여기 한 곳에서만 한다.
CREATE OR REPLACE FUNCTION public.she_v24_otp_required(p_scope text, p_role text, p_permissions jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $f$
  SELECT CASE p_scope WHEN 'all' THEN true WHEN 'editors' THEN
    p_role='super_admin' OR (p_role='admin' AND coalesce(p_permissions->>'roster_write','')='true') ELSE false END
$f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_state(p_account uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
  SELECT jsonb_build_object('enabled',p.enabled,'scope',p.scope,'trust_days',p.trust_days,
    'required',p.enabled AND public.she_v24_otp_required(p.scope,a.role,a.permissions),
    'enrolled',o.secret_enc IS NOT NULL,'enrolled_at',o.enrolled_at,'secret',o.secret_enc,
    'pending',CASE WHEN o.pending_at > now()-interval '15 minutes' THEN o.pending_enc END,
    'backup_left',(SELECT count(*) FROM public.she_v24_otp_backup b WHERE b.account_id=a.id AND b.used_at IS NULL),
    'devices',(SELECT count(*) FROM public.she_v24_otp_devices d WHERE d.account_id=a.id AND d.created_at > now()-make_interval(days=>p.trust_days)))
  FROM public.she_v24_accounts a CROSS JOIN public.she_v24_otp_policy p LEFT JOIN public.she_v24_otp o ON o.account_id=a.id
  WHERE a.id=p_account
$f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_begin(p_account uuid, p_secret text)
RETURNS boolean LANGUAGE sql SET search_path = '' AS $f$
  INSERT INTO public.she_v24_otp(account_id,pending_enc,pending_at) VALUES (p_account,p_secret,now())
  ON CONFLICT (account_id) DO UPDATE SET pending_enc=excluded.pending_enc, pending_at=excluded.pending_at
  RETURNING true
$f$;

-- 새 OTP를 켠다. 등록 중이던 값(p_pending)이 그대로일 때만 바뀐다. 예전 비상 코드와 기억된 기기는 지운다.
CREATE OR REPLACE FUNCTION public.she_v24_otp_confirm(p_account uuid, p_pending text, p_step bigint, p_codes text[])
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $f$
DECLARE replaced boolean;
BEGIN
  SELECT secret_enc IS NOT NULL INTO replaced FROM public.she_v24_otp
   WHERE account_id=p_account AND pending_enc=p_pending AND pending_at > now()-interval '15 minutes' FOR UPDATE;
  IF NOT FOUND OR cardinality(p_codes) <> 8 THEN RETURN false; END IF;
  UPDATE public.she_v24_otp SET secret_enc=pending_enc, enrolled_at=now(), last_step=p_step, pending_enc=NULL, pending_at=NULL,
    pass_hash=NULL, pass_expires_at=NULL WHERE account_id=p_account;
  DELETE FROM public.she_v24_otp_devices WHERE account_id=p_account;
  DELETE FROM public.she_v24_otp_backup WHERE account_id=p_account;
  INSERT INTO public.she_v24_otp_backup(account_id,code_hash) SELECT p_account, c FROM unnest(p_codes) c;
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES (p_account,p_account,'otp_enrolled','info',jsonb_build_object('replaced',replaced));
  RETURN true;
END $f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_set_codes(p_account uuid, p_codes text[])
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $f$
BEGIN
  PERFORM 1 FROM public.she_v24_otp WHERE account_id=p_account AND secret_enc IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR cardinality(p_codes) <> 8 THEN RETURN false; END IF;
  DELETE FROM public.she_v24_otp_backup WHERE account_id=p_account;
  INSERT INTO public.she_v24_otp_backup(account_id,code_hash) SELECT p_account, c FROM unnest(p_codes) c;
  RETURN true;
END $f$;

-- 번호(p_step) 또는 비상 코드(p_backup)를 한 번만 쓴다. 틀리면 로그인 실패 횟수에 더해 5회째 15분 잠근다.
CREATE OR REPLACE FUNCTION public.she_v24_otp_use(p_account uuid, p_step bigint, p_backup text)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $f$
DECLARE locked timestamptz; ok boolean := false;
BEGIN
  SELECT locked_until INTO locked FROM public.she_v24_accounts WHERE id=p_account FOR UPDATE;
  IF NOT FOUND THEN RETURN 'bad'; END IF;
  IF locked > now() THEN RETURN 'locked'; END IF;
  IF p_step IS NOT NULL THEN
    UPDATE public.she_v24_otp SET last_step=p_step WHERE account_id=p_account AND secret_enc IS NOT NULL AND last_step < p_step;
    IF NOT FOUND THEN RETURN 'replay'; END IF;
    RETURN 'ok';
  ELSIF p_backup IS NOT NULL THEN
    UPDATE public.she_v24_otp_backup SET used_at=now() WHERE account_id=p_account AND code_hash=p_backup AND used_at IS NULL;
    IF FOUND THEN
      INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
      VALUES (p_account,p_account,'otp_backup_used','warning',jsonb_build_object('left',
        (SELECT count(*) FROM public.she_v24_otp_backup WHERE account_id=p_account AND used_at IS NULL)));
      RETURN 'ok';
    END IF;
  END IF;
  PERFORM public.she_v24_record_failed_login(p_account);
  RETURN 'bad';
END $f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_pass_set(p_account uuid, p_hash text)
RETURNS void LANGUAGE sql SET search_path = '' AS $f$
  UPDATE public.she_v24_otp SET pass_hash=p_hash, pass_expires_at=CASE WHEN p_hash IS NULL THEN NULL ELSE now()+interval '10 minutes' END WHERE account_id=p_account
$f$;
CREATE OR REPLACE FUNCTION public.she_v24_otp_pass_ok(p_account uuid, p_hash text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $f$
  SELECT EXISTS(SELECT 1 FROM public.she_v24_otp WHERE account_id=p_account AND secret_enc IS NOT NULL AND pass_hash=p_hash AND pass_expires_at > now())
$f$;

-- 기억된 기기: 기간은 등록한 날부터 세고, 정책의 일수를 줄이면 바로 적용된다. 계정마다 최근 5대.
CREATE OR REPLACE FUNCTION public.she_v24_otp_device_add(p_account uuid, p_hash text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $f$
BEGIN
  IF (SELECT trust_days FROM public.she_v24_otp_policy) = 0 THEN RETURN false; END IF;
  INSERT INTO public.she_v24_otp_devices(token_hash,account_id) SELECT p_hash, account_id FROM public.she_v24_otp WHERE account_id=p_account AND secret_enc IS NOT NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM public.she_v24_otp_devices WHERE account_id=p_account AND token_hash NOT IN
    (SELECT token_hash FROM public.she_v24_otp_devices WHERE account_id=p_account ORDER BY created_at DESC, token_hash LIMIT 5);
  RETURN true;
END $f$;
CREATE OR REPLACE FUNCTION public.she_v24_otp_device_ok(p_account uuid, p_hash text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $f$
BEGIN
  UPDATE public.she_v24_otp_devices d SET last_used_at=now() FROM public.she_v24_otp_policy p
   WHERE d.account_id=p_account AND d.token_hash=p_hash AND d.created_at > now()-make_interval(days=>p.trust_days);
  RETURN FOUND;
END $f$;
CREATE OR REPLACE FUNCTION public.she_v24_otp_forget_devices(p_account uuid)
RETURNS integer LANGUAGE sql SET search_path = '' AS $f$
  WITH d AS (DELETE FROM public.she_v24_otp_devices WHERE account_id=p_account RETURNING 1) SELECT count(*)::int FROM d
$f$;

-- 본인이 끄거나 최고관리자가 초기화한다. 초기화하면 그 계정의 접속도 끊는다.
CREATE OR REPLACE FUNCTION public.she_v24_otp_remove(p_actor uuid, p_target uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $f$
DECLARE n integer := 0;
BEGIN
  IF p_actor<>p_target AND NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN
    RETURN jsonb_build_object('code',403); END IF;
  DELETE FROM public.she_v24_otp WHERE account_id=p_target AND secret_enc IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('code',404); END IF;
  IF p_actor<>p_target THEN
    UPDATE public.she_v24_sessions SET revoked_at=clock_timestamp() WHERE account_id=p_target AND revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES (p_actor,p_target,'otp_removed','warning',jsonb_build_object('by',CASE WHEN p_actor=p_target THEN 'self' ELSE 'admin' END,'sessions_revoked',n));
  RETURN jsonb_build_object('code',200,'sessions_revoked',n);
END $f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_set_policy(p_actor uuid, p_enabled boolean, p_scope text, p_trust_days integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $f$
DECLARE old jsonb; cur jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
  IF p_enabled IS NULL OR p_scope IS NULL OR p_scope NOT IN ('optional','editors','all') OR p_trust_days IS NULL OR p_trust_days NOT IN (0,7,30) THEN RETURN jsonb_build_object('code',400); END IF;
  SELECT jsonb_build_object('enabled',enabled,'scope',scope,'trust_days',trust_days) INTO old FROM public.she_v24_otp_policy FOR UPDATE;
  UPDATE public.she_v24_otp_policy SET enabled=p_enabled, scope=p_scope, trust_days=p_trust_days, updated_at=now(), updated_by=p_actor;
  cur := jsonb_build_object('enabled',p_enabled,'scope',p_scope,'trust_days',p_trust_days);
  IF old IS DISTINCT FROM cur THEN
    INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
    VALUES (p_actor,NULL,'otp_policy_change','warning',jsonb_build_object('before',old,'after',cur));
  END IF;
  RETURN jsonb_build_object('code',200);
END $f$;

CREATE OR REPLACE FUNCTION public.she_v24_otp_overview()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $f$
  SELECT jsonb_build_object('enabled',p.enabled,'scope',p.scope,'trust_days',p.trust_days,'accounts',
    (SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'login_id',a.login_id,'name',a.display_name,'department',a.department,'role',a.role,
        'editor',public.she_v24_otp_required('editors',a.role,a.permissions),
        'enrolled_at',o.enrolled_at,
        'backup_left',(SELECT count(*) FROM public.she_v24_otp_backup b WHERE b.account_id=a.id AND b.used_at IS NULL),
        'devices',(SELECT count(*) FROM public.she_v24_otp_devices d WHERE d.account_id=a.id AND d.created_at > now()-make_interval(days=>p.trust_days)))
        ORDER BY public.she_v24_otp_required('editors',a.role,a.permissions) DESC, a.display_name),'[]')
     FROM public.she_v24_accounts a LEFT JOIN public.she_v24_otp o ON o.account_id=a.id WHERE a.status='approved'))
  FROM public.she_v24_otp_policy p
$f$;

DO $g$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'she\_v24\_otp\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $g$;

COMMIT;

-- 긴급 해제 (최고관리자도 못 들어올 때, Supabase SQL 편집기에서):
--   전체 끄기:  UPDATE public.she_v24_otp_policy SET enabled=false;
--   한 명 초기화: DELETE FROM public.she_v24_otp WHERE account_id=(SELECT id FROM public.she_v24_accounts WHERE login_id='아이디');

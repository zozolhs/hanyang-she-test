-- 운영 API 연결은 safeupdate가 켜져 있어 WHERE 없는 UPDATE를 거부한다. OTP 설정 저장 문장에 조건을 붙인다. 하는 일은 같다.
CREATE OR REPLACE FUNCTION public.she_v24_otp_set_policy(p_actor uuid, p_enabled boolean, p_scope text, p_trust_days integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $f$
DECLARE old jsonb; cur jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
  IF p_enabled IS NULL OR p_scope IS NULL OR p_scope NOT IN ('optional','editors','all') OR p_trust_days IS NULL OR p_trust_days NOT IN (0,7,30) THEN RETURN jsonb_build_object('code',400); END IF;
  SELECT jsonb_build_object('enabled',enabled,'scope',scope,'trust_days',trust_days) INTO old FROM public.she_v24_otp_policy FOR UPDATE;
  UPDATE public.she_v24_otp_policy SET enabled=p_enabled, scope=p_scope, trust_days=p_trust_days, updated_at=now(), updated_by=p_actor WHERE singleton;
  cur := jsonb_build_object('enabled',p_enabled,'scope',p_scope,'trust_days',p_trust_days);
  IF old IS DISTINCT FROM cur THEN
    INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
    VALUES (p_actor,NULL,'otp_policy_change','warning',jsonb_build_object('before',old,'after',cur));
  END IF;
  RETURN jsonb_build_object('code',200);
END $f$;

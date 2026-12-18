-- she-v24-auth used three sequential PostgREST reads per authenticated request
-- (session, account, she_settings) and the `me` action read she_settings again.
-- This returns the same decision in one round trip. Rules are identical to the
-- edge function's requireAccount and to she_v24_gateway_auth:
--   401: no live session (not revoked, not expired, active within 1 hour)
--        cacheable=true only when no unrevoked, unexpired session has this hash
--   403: account missing or not approved
--   503: maintenance on and account is not super_admin
--   200: session + account (+ maintenance flag)
create or replace function public.she_v24_auth_context(p_hash text)
returns jsonb language sql stable security invoker set search_path='' as $fn$
with s as (
  select id, account_id, last_activity_at from public.she_v24_sessions
  where refresh_hash = p_hash and revoked_at is null
    and expires_at > statement_timestamp()
    and last_activity_at > statement_timestamp() - interval '1 hour'
  limit 1
), a as (
  select x.id, x.login_id, x.display_name, x.department, x.role, x.status, x.permissions
  from public.she_v24_accounts x join s on x.id = s.account_id
), m as (
  select exists(select 1 from public.she_settings where maintenance_mode is true) as active
)
select case
  when not exists(select 1 from s) then jsonb_build_object('code',401,'cacheable',
    not exists(select 1 from public.she_v24_sessions where refresh_hash = p_hash and revoked_at is null and expires_at > statement_timestamp()))
  when not exists(select 1 from a where status = 'approved') then jsonb_build_object('code',403)
  when (select active from m) and not exists(select 1 from a where role = 'super_admin') then jsonb_build_object('code',503)
  else jsonb_build_object('code',200,
    'session',(select jsonb_build_object('id',id,'account_id',account_id,'last_activity_at',last_activity_at) from s),
    'account',(select to_jsonb(a) from a),
    'maintenance',(select active from m))
end
$fn$;
revoke all on function public.she_v24_auth_context(text) from public, anon, authenticated;
grant execute on function public.she_v24_auth_context(text) to service_role;

-- Rollback:
--   drop function if exists public.she_v24_auth_context(text);
--   (and redeploy the previous she-v24-auth, which does not call it)

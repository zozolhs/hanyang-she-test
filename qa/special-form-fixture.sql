-- Isolated QA fixture: test session outcomes and permission scope. No production sessions.
create schema she_permission_v2;
grant usage on schema she_permission_v2 to service_role;
create function public.she_v24_gateway_auth(p_hash text) returns jsonb language sql as $$
 select case p_hash
 when repeat('a',64) then '{"code":200,"account":{"id":"00000000-0000-0000-0000-000000000001","role":"super_admin","permissions":{}}}'::jsonb
 when repeat('b',64) then '{"code":200,"account":{"id":"00000000-0000-0000-0000-000000000002","role":"viewer_admin","permissions":{"roster":true}}}'::jsonb
 when repeat('c',64) then '{"code":200,"account":{"id":"00000000-0000-0000-0000-000000000003","role":"viewer_admin","permissions":{"education_schedule":true}}}'::jsonb
 when repeat('d',64) then '{"code":200,"account":{"id":"00000000-0000-0000-0000-000000000004","role":"admin","permissions":{"roster":true}}}'::jsonb
 when repeat('e',64) then '{"code":503}'::jsonb
 when repeat('f',64) then '{"code":403}'::jsonb
 else '{"code":401}'::jsonb end
$$;
create function she_permission_v2.education_actor_allowed(p_actor uuid,p_scope text,p_write boolean) returns boolean language sql as $$
 select p_actor in ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003') and p_scope='education_schedule' and not p_write
$$;

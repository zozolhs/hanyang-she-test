-- Isolated only: actual permission functions copied from production definitions.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.hanyang_safety_store(id text primary key,items jsonb not null,updated_at timestamptz not null default now());
create table public.she_v24_accounts(id uuid primary key,role text,status text,permissions jsonb);
create table public.she_settings(maintenance_mode boolean);
create schema she_permission_v2;
create function she_permission_v2.education_allowed(p_role text,p_status text,p_permissions jsonb,p_scope text,p_write boolean)
returns boolean language sql immutable set search_path='' as $$
select coalesce(case
 when p_status is distinct from 'approved' or p_write is null or (p_scope is null or p_scope not in ('education_schedule','education_iris','education_history','education_regular','education_reports')) then false
 when p_write and p_scope in ('education_history','education_regular') then false
 when p_role='super_admin' then true
 when p_role not in ('admin','viewer_admin') then false
 when p_permissions ?| array['education_schedule','education_iris','education_history','education_regular','education_reports'] then
 p_permissions->p_scope='true'::jsonb and (not p_write or (p_role='admin' and p_permissions->(p_scope||'_write')='true'::jsonb))
 else p_permissions->'education'='true'::jsonb and (not p_write or (p_role='admin' and p_permissions->'education_write'='true'::jsonb)) end,false)
$$;
create function she_permission_v2.education_actor_allowed(p_actor uuid,p_scope text,p_write boolean)
returns boolean language plpgsql set search_path='' as $$
declare a public.she_v24_accounts%rowtype;
begin
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,p_write) then return false;end if;
 return a.role='super_admin' or not exists(select 1 from public.she_settings where maintenance_mode is true);
end $$;
grant usage on schema she_permission_v2 to service_role;
grant select,update on public.she_v24_accounts to service_role;
grant select on public.she_settings to service_role;
grant select,insert,update,delete on public.hanyang_safety_store to service_role;
insert into public.she_v24_accounts values
 ('00000000-0000-0000-0000-000000000001','super_admin','approved','{}'),
 ('00000000-0000-0000-0000-000000000002','viewer_admin','approved','{"education_history":true}'),
 ('00000000-0000-0000-0000-000000000003','viewer_admin','approved','{"education_schedule":true}'),
 ('00000000-0000-0000-0000-000000000004','admin','blocked','{"education_history":true}');
insert into public.hanyang_safety_store(id,items) values ('main_v1_edu_schedule','[
 {"id":"e1","kind":"education","date":"2026-12-09","title":"공통교육","courseKey":"eduCommon","hours":4,"status":"completed","attendeeKeys":["worker:1","worker:1","worker:2","uid:3","uid:4","worker:5"],"confirmedKeys":["worker:1"],"attendeeOutcomes":{"worker:1":"attended","worker:2":"absent","uid:3":"partial","uid:4":"absent"},"attendeeActualHours":{"worker:1":4,"uid:3":2},"attendeeDetails":{"worker:2":{"reason":"no_notice","note":"사전 연락 없음"},"uid:3":{"reason":"personal","hours":2},"uid:4":{"reason":"personal"}}},
 {"id":"e2","kind":"education","date":"2026-12-10","courseKey":"eduCommon","hours":4,"status":"scheduled","attendeeKeys":["worker:1"]},
 {"id":"iris","kind":"iris","status":"completed","attendeeKeys":["worker:1"]},
 {"id":"legacy","kind":"education","date":"2026-12-08","courseKey":"eduCommon","status":"completed","hours":8,"attendeeKeys":["worker:1"],"confirmedKeys":["worker:1"]}
 ]');

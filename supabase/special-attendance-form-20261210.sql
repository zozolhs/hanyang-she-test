-- One immutable, SHA-pinned blank Word template. No attendance data is accepted.
begin;
create schema she_edu_form_private;
revoke all on schema she_edu_form_private from public,anon,authenticated;
grant usage on schema she_edu_form_private to service_role;
create table she_edu_form_private.special_form(
  id integer primary key check(id=1),
  original_bytes bytea not null check(octet_length(original_bytes)=34984 and encode(sha256(original_bytes),'hex')='95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc'),
  registered_at timestamptz not null default now()
);
alter table she_edu_form_private.special_form enable row level security;
revoke all on she_edu_form_private.special_form from public,anon,authenticated;
grant select,insert on she_edu_form_private.special_form to service_role;
create function public.she_v24_special_form_v1(p_hash text,p_template text default null)
returns jsonb language plpgsql set search_path='' as $$
declare auth_result jsonb; a jsonb; raw bytea; stored bytea;
begin
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('code',401);end if;
 auth_result:=public.she_v24_gateway_auth(p_hash);
 if coalesce(auth_result->>'code','')<>'200' then return jsonb_build_object('code',coalesce((auth_result->>'code')::int,503));end if;
 a:=auth_result->'account';
 if not coalesce(a->>'role'='super_admin' or
   (a->>'role' in ('admin','viewer_admin') and a->'permissions'->'roster'='true'::jsonb),false)
   or not she_permission_v2.education_actor_allowed((a->>'id')::uuid,'education_schedule',false)
 then return jsonb_build_object('code',403);end if;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 if stored is not null then return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));end if;
 if p_template is null then return jsonb_build_object('code',200,'template',null);end if;
 -- Registration accepts the one known original only, regardless of caller.
 if length(p_template)<>46648 or p_template !~ '^[A-Za-z0-9+/]+={0,2}$' then return jsonb_build_object('code',400);end if;
 begin raw:=decode(p_template,'base64');exception when others then return jsonb_build_object('code',400);end;
 if octet_length(raw)<>34984 or encode(sha256(raw),'hex')<>'95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc' then return jsonb_build_object('code',400);end if;
 insert into she_edu_form_private.special_form(id,original_bytes) values(1,raw) on conflict(id) do nothing;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));
end $$;
revoke all on function public.she_v24_special_form_v1(text,text) from public,anon,authenticated;
grant execute on function public.she_v24_special_form_v1(text,text) to service_role;
commit;

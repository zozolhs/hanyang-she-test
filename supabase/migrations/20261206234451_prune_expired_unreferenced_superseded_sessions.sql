CREATE OR REPLACE FUNCTION public.she_v24_issue_single_session(p_account_id uuid, p_verified_password_hash text, p_refresh_hash text, p_expected_session uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; s public.she_v24_sessions%rowtype; n public.she_v24_sessions%rowtype; at_time timestamptz; old_count integer;
begin
 if p_refresh_hash is null or p_refresh_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
 select * into a from public.she_v24_accounts where id=p_account_id for update;
 at_time:=clock_timestamp();
 if not found or a.status<>'approved' or a.pwd_hash is distinct from p_verified_password_hash or (a.locked_until is not null and a.locked_until>at_time) then return jsonb_build_object('status','forbidden'); end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('status','maintenance'); end if;
 select * into s from public.she_v24_sessions where account_id=a.id and revoked_at is null for update;
 at_time:=clock_timestamp();
 if s.id is not null and s.expires_at>at_time and s.last_activity_at>at_time-interval '1 hour' and s.id is distinct from p_expected_session then
  return jsonb_build_object('status','duplicate','session_id',s.id);
 end if;
 old_count:=0;
 if s.id is not null then
  if s.expires_at>at_time and s.last_activity_at>at_time-interval '1 hour' then old_count:=1; end if;
  update public.she_v24_sessions set revoked_at=at_time where id=s.id and revoked_at is null;
 end if;
 insert into public.she_v24_sessions(account_id,refresh_hash,expires_at,last_activity_at,last_presence_at)
 values(a.id,p_refresh_hash,at_time+interval '8 hours',at_time,at_time) returning * into n;
 update public.she_v24_accounts set failed_attempts=0,locked_until=null where id=a.id;
 if old_count>0 then insert into public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
 values(a.id,a.id,'duplicate_login_replaced','warning',jsonb_build_object('revoked_count',old_count,'reason','confirmed_takeover')); end if;
 -- Preserve authentication and security-linked sessions. Only expired superseded rows are eligible.
 begin
  delete from public.she_v24_sessions old where old.account_id=a.id and old.id<>n.id and old.expires_at<=clock_timestamp()
 and not exists(select 1 from public.she_v24_mobile_export_incidents i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.probe_limits i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.sync_watch i where i.session_id=old.id);
 exception when others then
  raise warning 'EHS expired session housekeeping deferred';
 end;
 return jsonb_build_object('status','issued','replaced_topic',case when old_count>0 then she_realtime_private.topic_for_hash(s.refresh_hash) else null end,'session_id',n.id,'expires_at',n.expires_at,'last_activity_at',n.last_activity_at,
 'account',jsonb_build_object('id',a.id,'login_id',a.login_id,'name',a.display_name,'department',a.department,'role',a.role,'status',a.status,'permissions',a.permissions));
end
$function$;
with latest as (select distinct on(account_id) id,account_id from public.she_v24_sessions order by account_id,greatest(last_activity_at,created_at) desc,created_at desc,id desc)
delete from public.she_v24_sessions old using latest where old.account_id=latest.account_id and old.id<>latest.id and old.expires_at<=clock_timestamp()
 and not exists(select 1 from public.she_v24_mobile_export_incidents i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.probe_limits i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.sync_watch i where i.session_id=old.id);

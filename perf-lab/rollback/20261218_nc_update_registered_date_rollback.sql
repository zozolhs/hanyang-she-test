-- Rollback for supabase/migrations/20261218_nc_update_registered_date.sql: production definition before it
-- (md5 of pg_get_functiondef 5c0373a88b50a215e9fff063cb5a2130). Updates no longer change the registered date;
-- dates and management numbers already changed through the new function stay as they are.
begin;
CREATE OR REPLACE FUNCTION public.she_v24_nc_update_v2(p_actor uuid, p_id uuid, p_revision bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_revision is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 update public.she_v24_nonconformities set trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',worker_key=CASE WHEN p_data ? 'worker_key' THEN NULLIF(p_data->>'worker_key','') ELSE worker_key END,revision=revision+1 where id=p_id;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,rec.management_no);
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no);
end $function$;
commit;

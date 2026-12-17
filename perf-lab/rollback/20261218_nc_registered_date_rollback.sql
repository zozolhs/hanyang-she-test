-- Rollback for supabase/migrations/20261218_nc_registered_date.sql: production definition before it
-- (md5 of pg_get_functiondef 45e0138c7ce920b2f8bd521ac1955418). Registration falls back to today only.
begin;
CREATE OR REPLACE FUNCTION public.she_v24_nc_create_v2(p_actor uuid, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date; m text; n bigint; rec public.she_v24_nonconformities%rowtype;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,71244));
 select * into rec from public.she_v24_nonconformities where request_id=p_request;
 if found then
  if rec.created_by<>p_actor then return jsonb_build_object('code',409); end if;
  if (rec.trade,rec.company,rec.location,rec.work_name,rec.team_leader,rec.violator,rec.detector,rec.detector_org,rec.category,rec.content,rec.corrective_action,rec.work_stopped,rec.penalty,CASE WHEN coalesce(p_data->>'worker_key','')='' THEN '' ELSE COALESCE(rec.worker_key,'') END) is distinct from
     (p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',COALESCE(p_data->>'worker_key','')) then return jsonb_build_object('code',409); end if;
  return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',true);
 end if;
 if exists(select 1 from public.she_v24_nc_change_log where deleted_request_id=p_request) then return jsonb_build_object('code',409); end if;
 d:=(clock_timestamp() at time zone 'Asia/Seoul')::date; m:=to_char(d,'YYYYMM');
 insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m,1)
 on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by,worker_key)
 values(p_request,to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end,d,m,n,p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',p_actor,NULLIF(p_data->>'worker_key',''))
 returning * into rec;
 return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',false);
end $function$;
commit;

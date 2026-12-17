-- 부적합 등록일 직접 지정.
--
-- she_v24_nc_create_v2 now reads an optional p_data->>'registered_date' (YYYY-MM-DD).
-- - Missing or empty: today in Asia/Seoul, exactly as before (old clients keep working).
-- - Given: must be a real date between 2020-01-01 and today (Asia/Seoul); otherwise code 400.
-- The management number keeps the existing rule: registered date + that month's running number
-- (she_v24_nc_month_counter of the chosen month), so a back-dated record gets the next number
-- of its own month. A retry of the same request with a different date is rejected (409) like any
-- other changed field.
--
-- Rollback: perf-lab/rollback/20261218_nc_registered_date_rollback.sql
-- (previous production md5 of pg_get_functiondef: 45e0138c7ce920b2f8bd521ac1955418).
-- CREATE OR REPLACE keeps the existing grants (postgres, service_role).
begin;
CREATE OR REPLACE FUNCTION public.she_v24_nc_create_v2(p_actor uuid, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date; today date; raw text; m text; n bigint; rec public.she_v24_nonconformities%rowtype;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 today:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
 raw:=coalesce(btrim(p_data->>'registered_date'),'');
 if raw='' then d:=today;
 else
  if raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('code',400); end if;
  begin d:=raw::date; exception when others then return jsonb_build_object('code',400); end;
  if to_char(d,'YYYY-MM-DD')<>raw or d<date '2020-01-01' or d>today then return jsonb_build_object('code',400); end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,71244));
 select * into rec from public.she_v24_nonconformities where request_id=p_request;
 if found then
  if rec.created_by<>p_actor then return jsonb_build_object('code',409); end if;
  if raw<>'' and rec.registered_date<>d then return jsonb_build_object('code',409); end if;
  if (rec.trade,rec.company,rec.location,rec.work_name,rec.team_leader,rec.violator,rec.detector,rec.detector_org,rec.category,rec.content,rec.corrective_action,rec.work_stopped,rec.penalty,CASE WHEN coalesce(p_data->>'worker_key','')='' THEN '' ELSE COALESCE(rec.worker_key,'') END) is distinct from
     (p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',COALESCE(p_data->>'worker_key','')) then return jsonb_build_object('code',409); end if;
  return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',true);
 end if;
 if exists(select 1 from public.she_v24_nc_change_log where deleted_request_id=p_request) then return jsonb_build_object('code',409); end if;
 m:=to_char(d,'YYYYMM');
 insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m,1)
 on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by,worker_key)
 values(p_request,to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end,d,m,n,p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',p_actor,NULLIF(p_data->>'worker_key',''))
 returning * into rec;
 return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',false);
end $function$;
commit;

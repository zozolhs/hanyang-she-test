-- 등록된 부적합의 등록일 수정.
--
-- she_v24_nc_update_v2 now reads an optional p_data->>'registered_date' (YYYY-MM-DD).
-- - Missing, empty or the same date: exactly the previous update (old cached clients keep working).
-- - Given: must be a real date between 2020-01-01 and today (Asia/Seoul); otherwise code 400.
-- The management number follows the date, as the table checks require
-- (management_no = registered_date YYYYMMDD + '-' + month_seq, month_key = YYYYMM of the date):
-- - Same month: only the date part changes, the running number stays (20261215-03 -> 20261210-03).
-- - Another month: the record takes the next number of the new month, and the later records of the
--   old month move up by one, exactly like she_v24_nc_delete renumbers ('renumber' change log rows).
--   An old month left empty loses its counter row, so its next record starts again at -01.
-- Linked 1OUT/2OUT penalties follow the new date through the existing she_perf_nc_sync trigger.
-- Lock order matches she_v24_nc_delete: month counter rows (sorted) first, then the record.
--
-- Rollback: perf-lab/rollback/20261218_nc_update_registered_date_rollback.sql
-- (previous production md5 of pg_get_functiondef: 5c0373a88b50a215e9fff063cb5a2130).
-- CREATE OR REPLACE keeps the existing grants (postgres, service_role).
begin;
CREATE OR REPLACE FUNCTION public.she_v24_nc_update_v2(p_actor uuid, p_id uuid, p_revision bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype; shifted public.she_v24_nonconformities%rowtype;
 raw text; d date; today date; m_old text; m_new text; n bigint; new_no text; shifted_no text; moved integer:=0;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_revision is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 raw:=coalesce(btrim(p_data->>'registered_date'),'');
 if raw<>'' then
  today:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
  if raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('code',400); end if;
  begin d:=raw::date; exception when others then return jsonb_build_object('code',400); end;
  if to_char(d,'YYYY-MM-DD')<>raw or d<date '2020-01-01' or d>today then return jsonb_build_object('code',400); end if;
  select month_key into m_old from public.she_v24_nonconformities where id=p_id;
  if not found then return jsonb_build_object('code',404); end if;
  m_new:=to_char(d,'YYYYMM');
  perform 1 from public.she_v24_nc_month_counter where month_key in (m_old,m_new) order by month_key for update;
 end if;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 if d is null or d=rec.registered_date then
  update public.she_v24_nonconformities set trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',worker_key=CASE WHEN p_data ? 'worker_key' THEN NULLIF(p_data->>'worker_key','') ELSE worker_key END,revision=revision+1 where id=p_id;
  insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,rec.management_no);
  return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no);
 end if;
 -- The record may have been renumbered or moved after the unlocked month lookup.
 if rec.month_key<>m_old then return jsonb_build_object('code',409); end if;
 if m_new=rec.month_key then n:=rec.month_seq;
 else
  insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m_new,1)
  on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 end if;
 new_no:=to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end;
 update public.she_v24_nonconformities set registered_date=d,month_key=m_new,month_seq=n,management_no=new_no,trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',worker_key=CASE WHEN p_data ? 'worker_key' THEN NULLIF(p_data->>'worker_key','') ELSE worker_key END,revision=revision+1 where id=p_id;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,new_no);
 if m_new<>rec.month_key then
  for shifted in select * from public.she_v24_nonconformities where month_key=rec.month_key and month_seq>rec.month_seq order by month_seq asc for update loop
   shifted_no:=to_char(shifted.registered_date,'YYYYMMDD')||'-'||case when shifted.month_seq-1<10 then '0'||(shifted.month_seq-1)::text else (shifted.month_seq-1)::text end;
   update public.she_v24_nonconformities set month_seq=shifted.month_seq-1,management_no=shifted_no,revision=revision+1 where id=shifted.id;
   insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(shifted.id,p_actor,'renumber',shifted.management_no,shifted_no);
   moved:=moved+1;
  end loop;
  if exists(select 1 from public.she_v24_nonconformities where month_key=rec.month_key) then
   update public.she_v24_nc_month_counter set last_seq=(select max(month_seq) from public.she_v24_nonconformities where month_key=rec.month_key) where month_key=rec.month_key;
  else
   delete from public.she_v24_nc_month_counter where month_key=rec.month_key;
  end if;
 end if;
 return jsonb_build_object('code',200,'id',p_id,'management_no',new_no,'old_management_no',rec.management_no,'renumbered',moved);
end $function$;
commit;

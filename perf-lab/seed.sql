-- perf-lab synthetic data generator. Runs ONLY on the throwaway preview branch.
-- All names/phones/ids are synthetic. Shapes and byte sizes mirror production keys.
create schema if not exists lab;
revoke all on schema lab from public, anon, authenticated;

create or replace function lab.pick(arr text[], n int) returns text language sql immutable as
$$ select arr[1 + (abs(n) % array_length(arr,1))] $$;

create or replace function lab.uid(seed text) returns text language sql immutable as
$$ select (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12)) from (select md5(seed) h) x $$;

create or replace function lab.seed(p_workers int, p_risk int, p_events int, p_nc int, p_health int)
returns jsonb language plpgsql set search_path='' as $$
declare
 fam text[]:=array['김','이','박','최','정','강','조','윤','장','임','한','오','서','신','권','황','안','송','류','홍'];
 giv text[]:=array['민준','서연','도윤','지우','하준','서윤','예준','지호','수아','현우','지민','건우','유진','준서','다은','태윤','은서','시우','하은','동현'];
 comp text[]:=array['한양건설','대림ENG','삼원전기','동아설비','신성배관','우리철강','한빛도장','세진기계','태양전력','미래토건','현대비계','대성용접'];
 jobs text[]:=array['배관공','전기공','용접공','비계공','도장공','철근공','형틀목공','신호수','장비운전원','보통인부','설비공','타일공'];
 procs text[]:=array['배관','전기','건축','토목','설비','기계','도장','철골'];
 edu text[]:=array['8h (2026-11-02)','8h (2026-10-15)','4h (2026-09-20)','','8h (2026-12-01)'];
 hz text[]:=array['고소작업 중 추락','중량물 인양 중 낙하','회전체 협착','용접 불티 화재','개구부 추락','전동공구 감전','밀폐공간 질식','자재 전도'];
 ms text[]:=array['안전대 체결 및 안전난간 설치 확인, 작업 전 TBM 실시','인양 반경 출입통제 및 신호수 배치, 슬링 점검','방호덮개 설치 및 정비 시 전원 차단 LOTO 적용','불티 비산방지포 설치, 소화기 비치 및 화기감시자 배치'];
 roster jsonb; risk jsonb; chunk int; chunks int; ev jsonb; i int; t0 timestamptz:=clock_timestamp();
begin
 perform setseed(0.42);
 -- 1) roster master: one JSON document (production layout)
 select jsonb_agg(jsonb_build_object(
  'uid',lab.uid('w'||g),'workerNo',lpad(g::text,9,'0'),'name',lab.pick(fam,g*7)||lab.pick(giv,g*13),
  'birth',to_char(date '1960-01-01'+(g*37%14000),'YYMMDD'),'blood',lab.pick(array['A+','B+','O+','AB+'],g)||' 형',
  'company',lab.pick(comp,g*3),'job',lab.pick(jobs,g*5),'process',lab.pick(procs,g*11),
  'phone','010-'||lpad((g*7919%10000)::text,4,'0')||'-'||lpad((g*104729%10000)::text,4,'0'),'phoneModel',lab.pick(array['갤럭시','아이폰',''],g),
  'gender',lab.pick(array['남','남','여'],g),'notes',lab.pick(array['','','신규','반장'],g),
  'edu13ho',lab.pick(edu,g),'edu2ho','','edu35ho',lab.pick(edu,g+1),'edu38ho',lab.pick(edu,g+2),'edu4ho',lab.pick(edu,g+3),
  'eduCommon',lab.pick(edu,g+4),'eduCommonOther','2026-11-02','eduCommonSupervisor','','eduCrane','','eduMsds',lab.pick(edu,g+2),
  'eduRegular','','eduClosed','','educationBatch','','educationStartDate',to_char(date '2026-01-01'+(g%340),'YYYY-MM-DD'),
  'educationType',lab.pick(array['신규','정기','변경'],g),'employeeId','','experienceUnder1','','qualificationStatus','',
  'rehireDate','','resignDate',case when g%9=0 then to_char(date '2026-06-01'+(g%180),'YYYY-MM-DD') else '' end,
  'samsungStartDate',case when g%4=0 then '' else to_char(date '2025-01-01'+(g%600),'YYYY-MM-DD') end)
  || case when g%40=0 then jsonb_build_object('employmentHistory',jsonb_build_array(jsonb_build_object('company',lab.pick(comp,g),'from','2025-03-01','to','2025-09-30','job',lab.pick(jobs,g),'reason','계약 만료'))) else '{}'::jsonb end
 order by g) into roster from generate_series(1,p_workers) g;
 insert into public.hanyang_safety_store(id,documents,items,users,updated_at) values('main_v1_roster_master',
  jsonb_build_array(jsonb_build_object('__schema','hanyang_roster_v1','itemCount',p_workers,'updatedAt',now()::text,'updatedBy','perf-lab',
   'expiryRule','incomplete_and_education_date_plus_2_calendar_months','completeRule','at_least_8h',
   'educationKeys',jsonb_build_array('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane','eduCommonSupervisor','eduCommonOther','eduMsds'))),
  coalesce(roster,'[]'),'[]',clock_timestamp())
 on conflict(id) do update set documents=excluded.documents,items=excluded.items,updated_at=excluded.updated_at;

 -- 2) risk assessment: meta + chunks of 800 (production layout)
 delete from public.hanyang_safety_store where id like 'main_v10_chunk_%';
 chunks:=greatest(1,ceil(p_risk/800.0)::int);
 for chunk in 0..chunks-1 loop
  select jsonb_agg(jsonb_build_object('id','risk-'||g||'-'||md5(g::text),'docId','DOC-2026-'||lpad((g/400)::text,6,'0'),
   'docName','위험성평가 '||(g/400),'areaTag',lab.pick(array['FAB동','유틸리티동','지원동','옥외'],g/400),'evalType',lab.pick(array['정기평가','수시평가','최초평가'],g/400),
   'approvalDate','2026-'||lpad((1+g%12)::text,2,'0')||'-15','causeObj',lab.pick(array['비계','크레인','용접기','사다리','고소작업대'],g),
   'duplicateInfo','','excelSourceParts',jsonb_build_object('sheet','Sheet'||(g%5),'row',g%300,'cols',jsonb_build_array('B','C','D','F','H')),
   'fileName','위험성평가_'||lab.pick(comp,g/400)||'_'||(g/400)||'_rev'||(g%3)||'.xlsx','hazardText',lab.pick(hz,g),
   'itemNo','R-'||lpad(g::text,7,'0'),'measureText',lab.pick(ms,g)||'. '||lab.pick(ms,g+1)||'. '||lab.pick(ms,g+2)||'. '||lab.pick(ms,g+3),'pageNo','p.'||(g%40),'revInfo','Rev.'||(g%3)||' 2026',
   'rowNo',((g%400)+1)::text||'행','sheetName','Sheet'||(g%5),'taskTitle',lab.pick(jobs,g)||' 작업','sourceSerialNo',g%500) order by g)
  into risk from generate_series(chunk*800+1, least(p_risk,(chunk+1)*800)) g;
  insert into public.hanyang_safety_store(id,documents,items,users,updated_at) values('main_v10_chunk_'||chunk,'[]',coalesce(risk,'[]'),'[]',clock_timestamp());
 end loop;
 insert into public.hanyang_safety_store(id,documents,items,users,updated_at) values('main_v10_meta',
  (select jsonb_agg(jsonb_build_object('id','DOC-2026-'||lpad(d::text,6,'0'),'revNo',d%3,'title','위험성평가 '||d,'areaTag','FAB동','revDate','2026-11-01','evalType','정기평가','fileName','위험성평가_'||d||'.xlsx','revHistory','[]'::jsonb,'displayCount',400)) from generate_series(0,(p_risk-1)/400) d),
  jsonb_build_array(jsonb_build_object('__v10Meta',true,'chunkCount',chunks,'totalItems',p_risk)),'[]',clock_timestamp())
 on conflict(id) do update set documents=excluded.documents,items=excluded.items,updated_at=excluded.updated_at;

 -- 3) education schedule: events referencing roster uids (triggers build the history index)
 select jsonb_agg(e order by n) into ev from (
  select n, jsonb_build_object('id','edu-'||lab.uid('e'||n),'date',to_char(date '2026-01-05'+(n%350),'YYYY-MM-DD'),
   'title',lab.pick(array['신규자 교육','정기 안전교육','관리감독자 교육','MSDS 교육','특별교육(13호)'],n),'courseKey',lab.pick(array['eduCommon','eduRegular','eduCommonSupervisor','eduMsds','edu13ho'],n),
   'category','안전교육','kind','education','educationBatch','','hours',8,'startTime','08:00','endTime','17:00','instructor','강사'||(n%9),'location','교육장 '||(n%3+1),'notes','',
   'status',case when n%10<7 then 'completed' else 'scheduled' end,'irisGuide','','irisProgress','not_started','eventTextColor','#1f2937',
   'createdAt',now()::text,'confirmedAt',case when n%10<7 then now()::text else '' end,'confirmedBy','','confirmedKeys',null,'guests','[]'::jsonb,
   'attendeeKeys',(select jsonb_agg('uid:'||lab.uid('w'||(1+((n*31+k*7)%p_workers)))) from generate_series(1,5+n%36) k),
   'attendeeOutcomes',case when n%10<7 then (select jsonb_object_agg('uid:'||lab.uid('w'||(1+((n*31+k*7)%p_workers))),case when k%15=0 then 'absent' else 'attended' end) from generate_series(1,5+n%36) k) else '{}'::jsonb end,
   'attendeeActualHours','{}'::jsonb,'attendeeDetails','{}'::jsonb) e
  from generate_series(1,p_events) n) s;
 delete from public.hanyang_safety_store where id='main_v1_edu_schedule';
 insert into public.hanyang_safety_store(id,documents,items,users,updated_at) values('main_v1_edu_schedule',
  jsonb_build_array(jsonb_build_object('__schema','hanyang_edu_schedule_v2','itemCount',p_events,'updatedAt',now()::text,'updatedBy','perf-lab','reports','[]'::jsonb,'attendeeFormat','attendeeKeys:[worker:workerNo|uid:uid],guests:[name]')),
  coalesce(ev,'[]'),'[]',clock_timestamp())
 on conflict(id) do update set documents=excluded.documents,items=excluded.items,updated_at=excluded.updated_at;

 -- 4) nonconformities and 5) health follow-up cases (row tables)
 delete from public.she_v24_nonconformities where created_by in (select id from public.she_v24_accounts where login_id like 'lab%');
 delete from public.she_v24_nc_month_counter;
 insert into public.she_v24_nc_month_counter(month_key,last_seq) select to_char(date '2026-01-01'+m*interval '1 month','YYYYMM'),(p_nc/12)+1 from generate_series(0,11) m;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by,worker_key)
 select gen_random_uuid(), to_char(d,'YYYYMMDD')||'-'||case when seq<10 then '0'||seq else seq::text end, d, to_char(d,'YYYYMM'), seq,
  lab.pick(procs,n),lab.pick(comp,n),'FAB동 '||(n%9)||'층','배관 설치','반장'||(n%20),lab.pick(fam,n)||lab.pick(giv,n*3),'감시자'||(n%7),
  lab.pick(array['시공사','한양','생명지킴이'],n),lab.pick(array['추락/떨어짐','충돌/부딪힘','낙하/맞음','화재','감전'],n),'안전대 미체결 상태로 고소작업 진행','즉시 작업중지 후 안전교육 실시',n%5=0,'none',
  (select id from public.she_v24_accounts where login_id='lab-super' limit 1), 'uid:'||lab.uid('w'||(1+n%p_workers))
 from (select n, (date '2026-01-01'+((n-1)%12)*interval '1 month')::date + ((n-1)/12%28) d, ((n-1)/12)+1 seq from generate_series(1,p_nc) n) x;
 delete from public.she_v24_health_followup_cases where owner_id in (select id from public.she_v24_accounts where login_id like 'lab%');
 insert into public.she_v24_health_followup_cases(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
 select lab.uid('w'||(1+n*17%p_workers)),lpad((1+n*17%p_workers)::text,9,'0'),'근로자'||n,lab.pick(comp,n),date '2026-12-20',date '2026-12-01',lab.pick(array['bp','retest','doctor','treatment','result','other'],n),lab.pick(array['hold','retest','results'],n),date '2026-12-24',
  (select id from public.she_v24_accounts where login_id='lab-super' limit 1) from generate_series(1,p_health) n;
 analyze public.hanyang_safety_store; analyze public.she_v24_nonconformities; analyze public.she_v24_health_followup_cases;
 return jsonb_build_object('workers',p_workers,'risk',p_risk,'chunks',chunks,'events',p_events,'nc',p_nc,'health',p_health,
  'edu_history_attendance',(select count(*) from she_edu_history_v1.attendance),'ms',round(extract(epoch from clock_timestamp()-t0)*1000),
  'roster_bytes',(select octet_length(items::text) from public.hanyang_safety_store where id='main_v1_roster_master'),
  'db_size',pg_size_pretty(pg_database_size(current_database())));
end $$;
revoke all on all functions in schema lab from public, anon, authenticated;

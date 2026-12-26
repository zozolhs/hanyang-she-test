-- Education-shaped lab data, the same for the same template: psql -v events=60 -f edu-seed.sql (before the 20261227 migrations)
set session_replication_role=replica;
create temp table h as select w.uid,row_number() over (order by o.n) n,abs(hashtext(w.uid||'a'))%100 a,abs(hashtext(w.uid||'b'))%100 b,abs(hashtext(w.uid||'c'))%100 c from (select uid,1 x from public.she_v24_roster_workers) w
 join (select u uid,n from public.she_v24_roster_revisions r,jsonb_array_elements_text(r.order_uids) with ordinality z(u,n) where r.rev=(select max(rev) from public.she_v24_roster_revisions)) o on o.uid=w.uid;
create function pg_temp.edu(k text,done boolean) returns text language sql as $f$
 select case when done then (current_date-(abs(hashtext(k))%60))::text||' '||(array['8h','8h','10h','16h'])[1+abs(hashtext(k))%4]
  else (array['','',(current_date-5)::text||' 4h',(current_date-58)::text||' 4h',(current_date-40)::text||' 2.5h',(current_date-80)::text||' 4h',(current_date-10)::text||' 8h'])[1+abs(hashtext(k))%7] end $f$;
update public.she_v24_roster_workers w set item=n.item,item_md5=md5(n.item::text) from (
 select w.uid,w.item||jsonb_build_object('eduCommon',pg_temp.edu(h.uid||'1',a<55),'edu13ho',pg_temp.edu(h.uid||'2',a<55),'edu38ho',pg_temp.edu(h.uid||'3',a<55),'edu4ho',pg_temp.edu(h.uid||'4',a<55),'edu35ho',pg_temp.edu(h.uid||'5',a<55),
  'eduClosed',pg_temp.edu(h.uid||'6',b<20),'edu2ho',pg_temp.edu(h.uid||'7',b<10),'eduCrane',pg_temp.edu(h.uid||'8',b<10),
  'samsungStartDate',case when b<45 then '' else '2026-0'||(1+b%9)||'-1'||(b%10) end,'resignDate',case when c<11 then '2026-11-0'||(1+c%9) else '' end,
  'workerNo',case when h.n%16=3 then '' when h.n in (40,41) then '77770001' else lpad(h.n::text,8,'0') end)||jsonb_build_object('job',case when b%12=0 then '용접공' else w.item->>'job' end) item
 from public.she_v24_roster_workers w join h on h.uid=w.uid) n where n.uid=w.uid;
delete from public.she_v24_health_followup_cases;
insert into public.she_v24_health_followup_cases(id,worker_uid,worker_name,planned_entry,opened_on,reason,status,owner_id)
 select md5(uid)::uuid,uid,'점검',current_date,current_date,'bp','hold',(select id from public.she_v24_accounts order by id limit 1) from h where a<55 and b<45 and n%9=0;
create temp table ev as select i,current_date+20-((i*365.0/greatest(60,:events))::integer%700) d,i%7=5 iris,abs(hashtext(i||'x')) x from generate_series(1,:events) i;
create temp table evk as select ev.i,jsonb_agg(k order by nn) keys from ev cross join lateral (select case when w.item->>'workerNo'<>'' then 'worker:'||(w.item->>'workerNo') else 'uid:'||w.uid end k,h.n nn
  from h join public.she_v24_roster_workers w on w.uid=h.uid where (h.n+ev.x)%(select greatest(20,count(*)/25) from h)=0 and (not ev.iris or (h.a<55 and h.b<45 and h.c>=11 and h.n%9<>0) )) s group by ev.i;
create temp table evi as select ev.i,ev.d,jsonb_build_object('id','lab-ev-'||ev.i,'kind',case when iris then 'iris' else 'education' end,'title',case when iris then '홍채등록' else (array['신규자 교육','정기 안전교육','특별교육','화재 예방 교육'])[1+x%4] end,'educationBatch',case when not iris and x%4<>1 then (1+x%12)||'차' else '' end)
  ||case when iris then '{}'::jsonb else jsonb_build_object('eventTextColor','#1f2937') end
  ||case when not iris and x%4=1 then jsonb_build_object('regularDetail','worker') else '{}'::jsonb end
  ||jsonb_build_object('category',case when iris then 'other' else (array['new','regular','special','other'])[1+x%4] end,
  'status',case when d>=current_date-14 then 'scheduled' when x%11=0 then 'cancelled' else 'completed' end,
  'irisProgress',case when not iris then 'scheduled' when d>=current_date-14 then 'scheduled' when x%11=0 then 'cancelled' else 'completed' end,
  'date',d::text,'startTime',(array['09:00','13:00','09:00'])[1+x%3],'endTime',(array['11:00','15:00','15:00'])[1+x%3],'hours',case when iris then 0 when x%3=2 then 4 else 2 end,'location',(array['교육장 1','교육장 2',''])[1+x%3],
  'instructor',case when iris then '' else '강사' end,'irisGuide',case when iris then '인솔' else '' end,'courseKey',case when iris then '' else (array['eduCommon','eduRegular','edu13ho','edu38ho'])[1+x%4] end,
  'attendeeKeys',coalesce(evk.keys,'[]'::jsonb),'attendeeOutcomes','{}'::jsonb,'attendeeActualHours','{}'::jsonb,'attendeeDetails','{}'::jsonb,'confirmedKeys',null,'confirmedAt','','confirmedBy','','guests',case when not iris and x%9=0 then '["외부 강사"]'::jsonb else '[]'::jsonb end,'notes','','createdAt','2026-01-01T00:00:00.000Z') e
 from ev left join evk on evk.i=ev.i;
update evi set e=e||jsonb_build_object('confirmedAt','2026-12-01T00:00:00.000Z','confirmedBy','lab','confirmedKeys',(select coalesce(jsonb_agg(k order by n) filter(where n%7<>0),'[]'::jsonb) from jsonb_array_elements(e->'attendeeKeys') with ordinality z(k,n)),
  'attendeeOutcomes',(select coalesce(jsonb_object_agg(k#>>'{}',case when n%7=0 then case when n%2=0 or e->>'kind'='iris' then 'absent' else 'partial' end else 'attended' end),'{}'::jsonb) from jsonb_array_elements(e->'attendeeKeys') with ordinality z(k,n)),
  'attendeeActualHours',(select coalesce(jsonb_object_agg(k#>>'{}',case when n%7=0 then case when n%2=0 or e->>'kind'='iris' then 0 else 1 end else (e->>'hours')::numeric end),'{}'::jsonb) from jsonb_array_elements(e->'attendeeKeys') with ordinality z(k,n)),
  'attendeeDetails',(select coalesce(jsonb_object_agg(k#>>'{}',jsonb_build_object('reason','work','note','시험','hours',case when n%2=0 then 0 else 1 end)),'{}'::jsonb) from jsonb_array_elements(e->'attendeeKeys') with ordinality z(k,n) where n%7=0 and e->>'kind'<>'iris')) where e->>'status'='completed';
update public.hanyang_safety_store_base set items=(select jsonb_agg(e order by d,e->>'startTime',i) from evi),
 documents=jsonb_build_array((documents->0)||jsonb_build_object('reports',(select jsonb_agg(jsonb_build_object('id','rep-'||g,'title','결과 보고 '||g,'eventIds',(select jsonb_agg(e->>'id' order by i) from (select * from evi where e->>'status'='completed' and e->>'kind'='education' order by i offset (g-1)*4 limit 5) z),
  'memo','메모','notes','{}'::jsonb,'updatedBy','lab','updatedAt','2026-12-01T00:00:00.000Z','createdAt','2026-12-01T00:00:00.000Z')) from generate_series(1,2) g),'itemCount',(select count(*) from evi)))
 where id='main_v1_edu_schedule';

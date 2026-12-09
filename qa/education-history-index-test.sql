\set ON_ERROR_STOP on
do $$begin
 if (select count(*) from she_edu_history_v1.events)<>2 or (select count(*) from she_edu_history_v1.attendance)<>6 then raise exception 'backfill or dedup failed';end if;
 if (select actual_hours from she_edu_history_v1.attendance where event_id='e1' and worker_key='uid:3')<>2 then raise exception 'partial';end if;
 if (select outcome from she_edu_history_v1.attendance where event_id='e1' and worker_key='worker:5')<>'unknown' then raise exception 'ambiguous legacy';end if;
 if (select reason from she_edu_history_v1.attendance where event_id='e1' and worker_key='worker:2')<>'no_notice' then raise exception 'absence reason';end if;
 if (select count(*) from she_edu_history_v1.attendance where reason='no_notice' and outcome='absent')<>1 then raise exception 'no notice classification';end if;
 if has_schema_privilege('anon','she_edu_history_v1','USAGE') or has_schema_privilege('authenticated','she_edu_history_v1','USAGE') or has_function_privilege('anon','public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer)','EXECUTE') or has_function_privilege('authenticated','public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer)','EXECUTE') then raise exception 'client privilege leak';end if;
end $$;
set role service_role;
do $$declare res jsonb;begin
 res:=public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000002','worker:1','eduCommon',null,null,1);
 if res->>'code'<>'200' or res#>>'{rows,0,event_id}'<>'e1' then raise exception 'page 1 %',res;end if;
 res:=public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000002','worker:1','eduCommon','2026-12-09','e1',1);
 if res#>>'{rows,0,event_id}'<>'legacy' then raise exception 'page 2 %',res;end if;
 if public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000003','worker:1')->>'code'<>'403' or public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000004','worker:1')->>'code'<>'403' then raise exception 'permission denial';end if;
 if public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000002','worker:1',null,null,null,101)->>'code'<>'400' then raise exception 'limit';end if;
end $$;
-- A scheduled edit must not rewrite completed rows.
create temp table before_change as select event_id,worker_key,xmin::text as x from she_edu_history_v1.attendance;
update public.hanyang_safety_store set items=jsonb_set(items,'{1,title}','"edited"') where id='main_v1_edu_schedule';
do $$begin if exists(select 1 from she_edu_history_v1.attendance a join before_change b using(event_id,worker_key) where a.xmin::text<>b.x) then raise exception 'unchanged projection rewritten';end if;end $$;
-- Completion, duplicate submission, rollback, and deletion.
update public.hanyang_safety_store set items=jsonb_set(jsonb_set(items,'{1,status}','"completed"'),'{1,attendeeOutcomes}','{"worker:1":"attended"}') where id='main_v1_edu_schedule';
do $$begin if (select count(*) from she_edu_history_v1.attendance)<>7 then raise exception 'completion';end if;end $$;
update public.hanyang_safety_store set items=items where id='main_v1_edu_schedule';
-- Existing guard must preserve a completed event even when the incoming JSON changes it.
update public.hanyang_safety_store set items=jsonb_set(items,'{0,title}','"tampered"') where id='main_v1_edu_schedule';
do $$begin
 if (select items->0->>'title' from public.hanyang_safety_store where id='main_v1_edu_schedule')<>'공통교육' then raise exception 'completed data overwritten';end if;
 begin
  update public.hanyang_safety_store set items=items-1 where id='main_v1_edu_schedule';
  raise exception 'unguarded delete';
 exception when raise_exception then if sqlerrm<>'확정된 교육 이력 삭제 또는 중복 불가' then raise;end if;end;
 begin
  update public.hanyang_safety_store set items=items||jsonb_build_array(items->0) where id='main_v1_edu_schedule';
  raise exception 'unguarded duplicate';
 exception when raise_exception then if sqlerrm<>'확정된 교육 이력 삭제 또는 중복 불가' then raise;end if;end;
end $$;
begin;
select set_config('she.completed_education_delete','e2',true);
update public.hanyang_safety_store set items=items-1 where id='main_v1_edu_schedule';
do $$begin if exists(select 1 from she_edu_history_v1.events where event_id='e2') then raise exception 'delete';end if;end $$;
rollback;
do $$begin if not exists(select 1 from she_edu_history_v1.events where event_id='e2') then raise exception 'rollback';end if;end $$;
begin;
select set_config('she.completed_education_delete','e2',true);
update public.hanyang_safety_store set items=items-1 where id='main_v1_edu_schedule';
commit;
do $$begin if exists(select 1 from she_edu_history_v1.attendance where event_id='e2') then raise exception 'cascade';end if;end $$;
reset role;
insert into public.she_settings values(true);
set role service_role;
do $$begin if public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000002','worker:1')->>'code'<>'403' then raise exception 'maintenance gate';end if;end $$;
reset role;
delete from public.she_settings;
\echo PASS transactional backfill, dedup, partial hours, unknown legacy, no-notice separation, unchanged update, completion/delete/rollback, scope and maintenance gates

-- Synthetic long-history scale test. Same canonical JSON and projection, 10k workers x 100 records each.
\timing on
insert into public.hanyang_safety_store(id,items)
select 'qa_scale_source',jsonb_agg(event order by n) from (
 select n,jsonb_build_object('id','scale-'||n,'kind','education','status','completed','courseKey','eduCommon','title','Synthetic course','date',(date '2021-01-01'+n)::text,'hours',4,'attendeeKeys',keys,'confirmedKeys',keys) event
 from generate_series(1,1000) n cross join lateral (
  select jsonb_agg('worker:'||((n-1)%10*1000+k)) keys from generate_series(1,1000) k
 ) g
) q;
-- Exercise actual production projection code on the million-row source, but only in isolated database.
select she_edu_history_v1.sync('[]',items) from public.hanyang_safety_store where id='qa_scale_source';
analyze she_edu_history_v1.attendance;
analyze she_edu_history_v1.events;
do $$begin
 if (select count(*) from she_edu_history_v1.attendance where event_id like 'scale-%')<>1000000 then raise exception 'scale count';end if;
 if (select count(*) from she_edu_history_v1.attendance where event_id like 'scale-%' and worker_key='worker:10000')<>100 then raise exception 'scale worker count';end if;
end $$;
explain (analyze,buffers) select x->>'id' from public.hanyang_safety_store s cross join lateral jsonb_array_elements(s.items) x where s.id='qa_scale_source' and x->>'courseKey'='eduCommon' and x->'attendeeKeys' ? 'worker:10000' order by x->>'date' desc limit 50;
explain (analyze,buffers) select event_id,event_date from she_edu_history_v1.attendance where worker_key='worker:10000' and course_key='eduCommon' order by event_date desc,event_id desc limit 50;
select pg_size_pretty(pg_total_relation_size('she_edu_history_v1.attendance')) as synthetic_attendance_size, pg_size_pretty(pg_total_relation_size('she_edu_history_v1.events')) as synthetic_events_size;
-- Measure additional write-path scan when a single scheduled event is added.
-- No existing completed participant arrays should be expanded or reinserted.
explain (analyze,buffers) select she_edu_history_v1.sync(items,items||'[{"id":"qa-scheduled-extra","kind":"education","status":"scheduled","attendeeKeys":[]}]'::jsonb) from public.hanyang_safety_store where id='qa_scale_source';
do $$begin
 if (select count(*) from she_edu_history_v1.attendance where event_id like 'scale-%')<>1000000 then raise exception 'scale scheduled edit changed history';end if;
 if exists(select 1 from she_edu_history_v1.events where event_id='qa-scheduled-extra') then raise exception 'scheduled event indexed';end if;
end $$;
\echo PASS 1,000,000 derived attendance rows and indexed worker lookup; large scheduled-only delta

-- Compare actual previous BEFORE guard against optimized guard plus new AFTER index.
create table qa_old_guard(items jsonb);
create table qa_new_guard(items jsonb);
create trigger old_guard before update on qa_old_guard for each row execute function public.qa_original_education_guard();
create trigger new_guard before update on qa_new_guard for each row execute function public.she_v24_preserve_confirmed_attendance_details();
create trigger new_index after update on qa_new_guard for each row execute function she_edu_history_v1.source_changed();
insert into qa_old_guard select jsonb_agg(x) from public.hanyang_safety_store s cross join lateral jsonb_array_elements(s.items) with ordinality z(x,ord) where s.id='qa_scale_source' and ord<=100;
insert into qa_new_guard select items from qa_old_guard;
\echo OLD_GUARD_100K
explain (analyze,buffers) update qa_old_guard set items=items||'[{"id":"scheduled-extra","status":"scheduled"}]'::jsonb;
\echo NEW_GUARD_AND_INDEX_100K
explain (analyze,buffers) update qa_new_guard set items=items||'[{"id":"scheduled-extra","status":"scheduled"}]'::jsonb;
do $$begin if (select items from qa_old_guard) is distinct from (select items from qa_new_guard) then raise exception 'guard parity';end if;end $$;
\echo PASS original and optimized confirmed guard exact JSON equality at 100,000 attendance entries

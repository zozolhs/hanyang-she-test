-- Opt-in education schedule event merge (store_patch p_merge) regression.
-- Runs after qa/roster-delta-v2-fixture.sql, qa/edu-schedule-merge-fixture.sql and
-- supabase/migrations/20261216_edu_schedule_merge.sql on an isolated database.
reset role;
delete from public.she_v24_store_history where store_id='main_v1_edu_schedule';
delete from public.hanyang_safety_store where id='main_v1_edu_schedule';
insert into public.she_v24_accounts values('10000000-0000-4000-8000-0000000000a1','super_admin','approved') on conflict do nothing;
-- Stand-in for the attendance confirmation RPCs: same write pattern as
-- she_v24_confirm_education_details_v2 (history row, items, updated_at bump).
create or replace function pg_temp.confirm_event(p_id text,p_actor uuid) returns timestamptz language plpgsql as $f$
declare s public.hanyang_safety_store%rowtype; ts timestamptz;
begin
 select * into s from public.hanyang_safety_store where id='main_v1_edu_schedule' for update;
 insert into public.she_v24_store_history(store_id,actor_id,previous_row) values(s.id,p_actor,to_jsonb(s));
 ts:=greatest(clock_timestamp(),s.updated_at+interval '1 microsecond');
 update public.hanyang_safety_store set updated_at=ts,items=(select jsonb_agg(case when e->>'id'=p_id
   then e||jsonb_build_object('status','completed','confirmedAt','2026-12-16T09:00:00Z','confirmedBy','QA','attendeeDetails',jsonb_build_object('worker:1',jsonb_build_object('outcome','attended')))
   else e end order by o) from jsonb_array_elements(s.items) with ordinality x(e,o)) where id=s.id;
 return ts;
end $f$;
create or replace function pg_temp.snap() returns jsonb language sql as $f$
 select jsonb_build_object('row',(select to_jsonb(s) from public.hanyang_safety_store s where id='main_v1_edu_schedule'),
  'history',(select count(*) from public.she_v24_store_history where store_id='main_v1_edu_schedule'))
$f$;
grant execute on all functions in schema pg_temp to service_role;
set role service_role;
do $test$
declare
 sid text:='main_v1_edu_schedule';
 a uuid:='10000000-0000-4000-8000-0000000000a1'; b uuid:='10000000-0000-4000-8000-0000000000b2';
 docs jsonb:='[{"__schema":"hanyang_edu_schedule_v2","reports":[],"itemCount":6,"updatedAt":"2026-12-16T00:00:00Z","updatedBy":"base","attendeeFormat":"x"}]';
 ev jsonb; t0 timestamptz:='2026-12-16 00:00:00+00'; t1 timestamptz; t2 timestamptz; t3 timestamptz; base timestamptz;
 r jsonb; r7 jsonb; s jsonb; cur jsonb; da jsonb; db jsonb; n integer;
begin
 ev:=jsonb_build_array(
  '{"id":"e1","kind":"education","title":"1","status":"scheduled","date":"2026-12-20"}'::jsonb,
  '{"id":"e2","kind":"education","title":"2","status":"scheduled","date":"2026-12-21"}'::jsonb,
  '{"id":"e3","kind":"education","title":"3","status":"scheduled","date":"2026-12-22"}'::jsonb,
  '{"id":"e4","kind":"education","title":"4","status":"scheduled","date":"2026-12-10"}'::jsonb,
  '{"id":"e5","kind":"education","title":"5","status":"completed","confirmedAt":"2026-12-01","attendeeDetails":{"worker:1":{"outcome":"attended"}}}'::jsonb,
  '{"id":"e6","kind":"education","title":"6","status":"completed","confirmedAt":"2026-12-02"}'::jsonb);
 insert into public.hanyang_safety_store values(sid,docs,ev,'[]',t0);
 da:=jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:09Z","updatedBy":"A"}');
 db:=jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:05Z","updatedBy":"B"}');

 -- 1. No concurrent change: exactly the original function's answer, no merged flag.
 r:=public.she_v24_cas_patch_store(sid,t0,da,'[]',jsonb_build_array(jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1a"}')),6,a,true);
 if r->>'status'<>'ok' or r ? 'merged' or r ? 'base_updated_at' then raise exception '1 fast path %',r;end if;
 t1:=(r->>'updated_at')::timestamptz;
 select items into ev from public.hanyang_safety_store where id='main_v1_edu_schedule';

 -- 2. B saves e2. A (still on t1) saves e3: 7-arg and p_merge false stay a conflict, unchanged.
 r:=public.she_v24_cas_patch_store(sid,t1,db,'[]',jsonb_build_array(jsonb_build_object('index',1,'key','e2','item',ev->1||'{"title":"2B"}')),6,b);
 if r->>'status'<>'ok' then raise exception '2 B %',r;end if;
 t2:=(r->>'updated_at')::timestamptz;
 s:=pg_temp.snap();
 r7:=public.she_v24_cas_patch_store(sid,t1,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3A"}')),6,a);
 r:=public.she_v24_cas_patch_store(sid,t1,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3A"}')),6,a,false);
 if r7 is distinct from '{"status":"conflict"}'::jsonb or r is distinct from r7 or pg_temp.snap() is distinct from s then raise exception '2 p_merge false changed behaviour % %',r,r7;end if;

 -- 3. Disjoint events merge.
 r:=public.she_v24_cas_patch_store(sid,t1,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3A"}')),6,a,true);
 if r->>'status'<>'ok' or r->'merged' is distinct from 'true' or (r->>'base_updated_at')::timestamptz<>t1 or (r->>'updated_at')::timestamptz<=t2 then raise exception '3 merge failed %',r;end if;
 t3:=(r->>'updated_at')::timestamptz;
 select to_jsonb(x) into cur from public.hanyang_safety_store x where x.id='main_v1_edu_schedule';
 if cur->'items'->1->>'title'<>'2B' or cur->'items'->2->>'title'<>'3A' or cur->'items'->0->>'title'<>'1a'
 or cur->'items'->3<>ev->3 or cur->'items'->4<>ev->4 or cur->'items'->5<>ev->5 or jsonb_array_length(cur->'items')<>6 then raise exception '3 merged items wrong %',cur->'items';end if;
 if cur->'documents'->0->>'updatedBy'<>'A' or cur->'documents'->0->>'updatedAt'<>'2026-12-16T00:00:09Z' or cur->'documents'->0->>'itemCount'<>'6'
 or public.she_v24_edu_doc_meta(cur->'documents') is distinct from public.she_v24_edu_doc_meta(docs) then raise exception '3 documents wrong %',cur->'documents';end if;
 if pg_temp.snap()->'history'<>to_jsonb((s->>'history')::integer+1)
 or (select (previous_row->>'updated_at')::timestamptz from public.she_v24_store_history where store_id=sid order by history_id desc limit 1)<>t2 then raise exception '3 history wrong';end if;
 -- Clients re-read through the existing delta path: both e2 and e3 come back.
 if (select jsonb_agg(c->>'key' order by c->>'key') from jsonb_array_elements(public.she_v24_read_store_delta(sid,t1)->'changes')c) is distinct from '["e2","e3"]'
 then raise exception '3 read delta wrong %',public.she_v24_read_store_delta(sid,t1);end if;
 -- Retry of the same stale save must not apply twice.
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,t1,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3A"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '3 duplicate merge accepted %',r;end if;

 -- 4. Same event: B edits e1, A (stale) edits e1 -> conflict, nothing written.
 select items into ev from public.hanyang_safety_store where id='main_v1_edu_schedule'; base:=t3;
 r:=public.she_v24_cas_patch_store(sid,base,db,'[]',jsonb_build_array(jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1B"}')),6,b);
 if r->>'status'<>'ok' then raise exception '4 B %',r;end if;
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1A"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '4 same event merged %',r;end if;
 -- Same event among several changes: whole save refused.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',1,'key','e2','item',ev->1||'{"title":"2A"}'),jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1A"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '4 partial merge %',r;end if;

 -- 5. Attendance confirmation is a concurrent change of that event.
 select (s->'row'->>'updated_at')::timestamptz,s->'row'->'items' into base,ev;
 reset role; t2:=pg_temp.confirm_event('e4',b); set role service_role;
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',3,'key','e4','item',ev->3||'{"title":"4A"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '5 confirmed event merged %',r;end if;
 -- ...but not of other events: A's stale edit of e2 merges and e4 stays confirmed.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',1,'key','e2','item',ev->1||'{"title":"2A"}')),6,a,true);
 if r->'merged' is distinct from 'true' then raise exception '5 disjoint after confirm %',r;end if;
 select items into cur from public.hanyang_safety_store where id='main_v1_edu_schedule';
 if cur->3->>'status'<>'completed' or cur->3->'attendeeDetails' is null or cur->1->>'title'<>'2A' then raise exception '5 confirm lost %',cur;end if;

 -- 6. Completed events are never modified by a merge.
 select (x.updated_at),x.items into base,ev from public.hanyang_safety_store x where x.id='main_v1_edu_schedule';
 r:=public.she_v24_cas_patch_store(sid,base,db,'[]',jsonb_build_array(jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1C"}')),6,b);
 s:=pg_temp.snap();
 -- e6: completed without details (original would accept and the trigger would revert silently).
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',5,'key','e6','item',ev->5||'{"title":"6A"}')),6,a,true);
 r7:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',5,'key','e6','item',ev->5||'{"title":"6A"}')),6,a);
 if r is distinct from r7 or r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '6 completed e6 merged %',r;end if;
 -- e5: completed with attendance details.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',4,'key','e5','item',ev->4||'{"title":"5A"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '6 completed e5 merged %',r;end if;
 -- Incoming item that marks an event finished.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"status":"completed"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '6 completing merge %',r;end if;
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"confirmedAt":"x"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '6 confirmedAt merge %',r;end if;

 -- 7. Count mismatch against the base -> conflict.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3X"}')),7,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '7 count mismatch merged %',r;end if;
 -- Wrong key at index / invalid change -> conflict, same as the original for a stale request.
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',1,'key','e3','item',ev->2||'{"title":"3X"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '7 wrong index merged %',r;end if;
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3X"}'),jsonb_build_object('index',2,'key','e3','item',ev->2)),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '7 duplicate index merged %',r;end if;

 -- 8. Concurrent delete of a completed event (real RPC): count recomputed, disjoint edit merges.
 r:=public.she_v24_delete_completed_education('e6',(s->'row'->>'updated_at')::timestamptz,a);
 if r->>'status'<>'ok' then raise exception '8 delete %',r;end if;
 base:=(s->'row'->>'updated_at')::timestamptz; ev:=s->'row'->'items';
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3D"}')),6,a,true);
 if r->'merged' is distinct from 'true' then raise exception '8 merge after delete %',r;end if;
 select to_jsonb(x) into cur from public.hanyang_safety_store x where x.id='main_v1_edu_schedule';
 if jsonb_array_length(cur->'items')<>5 or cur->'documents'->0->>'itemCount'<>'5' or cur->'items'->2->>'title'<>'3D' then raise exception '8 count wrong %',cur;end if;
 -- Edit of the deleted event -> conflict.
 select x.updated_at into t1 from public.hanyang_safety_store x where x.id='main_v1_edu_schedule'; s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',5,'key','e6','item',ev->5)),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '8 deleted event merged %',r;end if;

 -- 9. Concurrent add (full save) of another event merges; concurrent report edit refuses.
 base:=t1; ev:=s->'row'->'items';
 r:=public.she_v24_cas_update_store(sid,base,jsonb_set(db,'{0,itemCount}','6'),ev||'[{"id":"e7","kind":"education","status":"scheduled"}]','[]',b);
 if r->>'status'<>'ok' then raise exception '9 add %',r;end if;
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',0,'key','e1','item',ev->0||'{"title":"1E"}')),5,a,true);
 if r->'merged' is distinct from 'true' then raise exception '9 merge after add %',r;end if;
 select to_jsonb(x) into cur from public.hanyang_safety_store x where x.id='main_v1_edu_schedule';
 if jsonb_array_length(cur->'items')<>6 or cur->'documents'->0->>'itemCount'<>'6' or cur->'items'->-1->>'id'<>'e7' or cur->'items'->0->>'title'<>'1E' then raise exception '9 add merge wrong %',cur;end if;
 base:=(cur->>'updated_at')::timestamptz; ev:=cur->'items';
 r:=public.she_v24_cas_update_store(sid,base,jsonb_set(cur->'documents','{0,reports}','[{"title":"r"}]'),ev,'[]',b);
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,da,'[]',jsonb_build_array(jsonb_build_object('index',1,'key','e2','item',ev->1||'{"title":"2R"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '9 report change merged %',r;end if;

 -- 10. Concurrent reorder, users change and missing base history refuse the merge.
 base:=(s->'row'->>'updated_at')::timestamptz; ev:=s->'row'->'items'; cur:=s->'row'->'documents';
 r:=public.she_v24_cas_update_store(sid,base,cur,jsonb_build_array(ev->1,ev->0,ev->2,ev->3,ev->4,ev->5),'[]',b);
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,cur,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3O"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '10 reorder merged %',r;end if;
 base:=(s->'row'->>'updated_at')::timestamptz; ev:=s->'row'->'items'; cur:=s->'row'->'documents';
 r:=public.she_v24_cas_update_store(sid,base,cur,ev,'[{"id":"u"}]',b);
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,cur,'[]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3U"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '10 users change merged %',r;end if;
 base:=(s->'row'->>'updated_at')::timestamptz; ev:=s->'row'->'items'; cur:=s->'row'->'documents';
 r:=public.she_v24_cas_patch_store(sid,base,cur,'[{"id":"u"}]',jsonb_build_array(jsonb_build_object('index',0,'key',ev->0->>'id','item',ev->0||'{"title":"H"}')),6,b);
 if r->>'status'<>'ok' then raise exception '10 B %',r;end if;
 reset role; delete from public.she_v24_store_history where store_id='main_v1_edu_schedule'; set role service_role;
 s:=pg_temp.snap();
 r:=public.she_v24_cas_patch_store(sid,base,cur,'[{"id":"u"}]',jsonb_build_array(jsonb_build_object('index',2,'key','e3','item',ev->2||'{"title":"3H"}')),6,a,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or pg_temp.snap() is distinct from s then raise exception '10 no base merged %',r;end if;

 -- 11. Pass-through: other row ids and malformed input give the original answer.
 r:=public.she_v24_cas_patch_store('main_v1_roster_master',t0,'[]','[]','[]',0,a,true);
 r7:=public.she_v24_cas_patch_store('main_v1_roster_master',t0,'[]','[]','[]',0,a);
 if r is distinct from r7 then raise exception '11 roster pass-through % %',r,r7;end if;
 r:=public.she_v24_cas_patch_store(sid,(s->'row'->>'updated_at')::timestamptz,cur,'[{"id":"u"}]','[{"index":0}]',6,a,true);
 r7:=public.she_v24_cas_patch_store(sid,(s->'row'->>'updated_at')::timestamptz,cur,'[{"id":"u"}]','[{"index":0}]',6,a);
 if r is distinct from r7 or r->>'status'<>'invalid' then raise exception '11 invalid pass-through % %',r,r7;end if;
end $test$;
-- Grants: service_role only.
do $g$ begin
 if has_function_privilege('authenticated','public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean)','execute')
 or has_function_privilege('anon','public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean)','execute')
 or not has_function_privilege('service_role','public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid,boolean)','execute')
 then raise exception 'grants wrong';end if;
end $g$;
select 'edu schedule merge SQL tests passed';

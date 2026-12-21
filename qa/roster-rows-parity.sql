-- Roster one-row-per-worker parity scenario (20261221_roster_rows.sql).
-- Run the same script on a database WITHOUT the migration and on one WITH it, both seeded with
-- the same data (perf-lab/seed.sql lab.seed(...)). qa/roster-rows-parity.py runs both and compares
-- every recorded answer after replacing timestamps by their order of appearance.
-- Every call runs as service_role, like the edge functions.
reset role;
drop table if exists public.qa_out;
create table public.qa_out(step serial, label text, val jsonb);
grant all on public.qa_out to service_role;
grant usage on sequence public.qa_out_step_seq to service_role;
insert into public.she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,role,status,permissions)
values('10000000-0000-4000-8000-0000000000a1','qa-super','QA','x','x','super_admin','approved','{"health":true,"roster":true,"safety":true,"education":true}')
on conflict do nothing;
insert into public.she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,role,status,permissions)
values('10000000-0000-4000-8000-0000000000b2','qa-admin','QA2','x','x','admin','approved',
 '{"health":true,"roster":true,"safety":true,"education":true,"roster_write":true,"education_write":true,"education_schedule":true,"education_schedule_write":true}')
on conflict do nothing;
set role service_role;
do $test$
declare
 a uuid:='10000000-0000-4000-8000-0000000000a1'; sa text:=repeat('a',64); sb text:=repeat('b',64);
 batch uuid:='20000000-0000-4000-8000-0000000000c3';
 items jsonb; docs jsonb; users jsonb; t timestamptz; t0 timestamptz; revs timestamptz[]:='{}'; r jsonb; ev jsonb; i integer; ordr jsonb;
 procedure_out text;
begin
 select id into a from public.she_v24_accounts where role='super_admin';
 select s.items,s.documents,s.users,s.updated_at into items,docs,users,t from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 t0:=t; revs:=revs||t;
 insert into public.qa_out(label,val) values('initial',jsonb_build_object('md5',md5(items::text),'n',jsonb_array_length(items),'docs',docs,'t',t));

 -- 1. one replace (fast path)
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->5->>'uid','item',(items->5)||'{"name":"교체1"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit replace',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 2. structural: delete, replace, add
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(
   jsonb_build_object('kind','delete','uid',items->0->>'uid'),
   jsonb_build_object('kind','replace','uid',items->100->>'uid','item',(items->100)||'{"company":"변경업체"}'),
   jsonb_build_object('kind','add','uid','qa-new-1','item',(items->1)||'{"uid":"qa-new-1","name":"신규1"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit structural',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 3. explicit order: move the last 50 to the front
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 select jsonb_agg(u order by k) into ordr from (
   select items->g->'uid' u, case when g>=jsonb_array_length(items)-50 then g-jsonb_array_length(items) else g end k
   from generate_series(0,jsonb_array_length(items)-1) g) z;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->7->>'uid','item',(items->7)||'{"name":"순서변경"}')),ordr,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit order',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 3b. another plain replace so the next merge has a real concurrent change
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->8->>'uid','item',(items->8)||'{"name":"동시변경"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit replace 2',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 3c. unchanged save (same item, same documents) and invalid saves
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->8->>'uid','item',items->8)),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit unchanged',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,'[]',null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit empty ops',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,'[{"kind":"delete","uid":"missing"}]',null,jsonb_array_length(items)-1,null);
 insert into public.qa_out(label,val) values('invalid delete missing',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','add','uid',items->2->>'uid','item',items->2)),null,jsonb_array_length(items)+1,null);
 insert into public.qa_out(label,val) values('invalid add existing',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->2->>'uid','item',(items->2)||'{"uid":"other"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('invalid replace uid',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->2->>'uid','item',(items->2)||'{"name":"x"}')),null,jsonb_array_length(items)+1,null);
 insert into public.qa_out(label,val) values('invalid count',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','delete','uid',items->2->>'uid'),jsonb_build_object('kind','delete','uid',items->2->>'uid')),null,jsonb_array_length(items)-1,null);
 insert into public.qa_out(label,val) values('invalid duplicate',r);
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','delete','uid',items->2->>'uid','item',items->2)),null,jsonb_array_length(items)-1,null);
 insert into public.qa_out(label,val) values('invalid delete with item',r);
 -- 3d. documents-only change, then adds/deletes in one save, then delete+re-add of the same uid
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs||'[{"note":"문서만"}]',users,'[]',null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit documents only',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(
   jsonb_build_object('kind','add','uid','qa-new-2','item',(items->3)||'{"uid":"qa-new-2"}'),
   jsonb_build_object('kind','delete','uid',items->50->>'uid'),
   jsonb_build_object('kind','add','uid','qa-new-3','item',(items->4)||'{"uid":"qa-new-3"}'),
   jsonb_build_object('kind','delete','uid',items->51->>'uid')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit adds+deletes',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','add','uid',items->50->>'uid','item',(items->50)||'{"name":"재입사"}')),null,jsonb_array_length(items)+1,null);
 insert into public.qa_out(label,val) values('commit re-add',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','delete','uid','qa-new-2')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit delete new',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 4. stale without merge -> conflict
 r:=public.she_v24_roster_commit_v2(a,sa,revs[2],docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->9->>'uid','item',(items->9)||'{"name":"stale"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('stale conflict',r);
 -- 5. merge disjoint (base = revs[3])
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(a,sb,revs[4],docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->200->>'uid','item',(items->200)||'{"name":"병합"}')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge disjoint',r); if r->>'status'='ok' then t:=(r->>'updated_at')::timestamptz; revs:=revs||t; end if;
 -- 6. merge overlapping (worker changed in step 3) -> conflict
 r:=public.she_v24_roster_commit_v2(a,sb,revs[4],docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->8->>'uid','item',(items->7)||'{"name":"겹침"}')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge overlap',r);
 -- 6b. more merge cases: concurrent add then a stale merge with add+delete; stale merge with changed
 --     documents meta; stale merge with a batch; stale merge after a concurrent reorder.
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','add','uid','qa-conc-1','item',(items->5)||'{"uid":"qa-conc-1"}')),null,jsonb_array_length(items)+1,null);
 insert into public.qa_out(label,val) values('concurrent add',r); revs:=revs||(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_commit_v2(a,sb,t,docs,users,jsonb_build_array(
   jsonb_build_object('kind','add','uid','qa-merge-add','item',(items->6)||'{"uid":"qa-merge-add"}'),
   jsonb_build_object('kind','delete','uid',items->300->>'uid')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge add+delete',r);
 if r->>'status'='ok' then t:=(r->>'updated_at')::timestamptz; revs:=revs||t; end if;
 r:=public.she_v24_roster_commit_v2(a,sb,revs[array_length(revs,1)-1],jsonb_set(docs,'{0}',(docs->0)||'{"educationKeys":["x"]}'),users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->400->>'uid','item',(items->400)||'{"name":"메타"}')),null,jsonb_array_length(items)+1,null,true);
 insert into public.qa_out(label,val) values('merge docs meta changed',r);
 -- batch merge: stage on the current revision, another save lands, then the batch commits stale
 select s.items,s.updated_at into items,t from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 for i in 0..1 loop
  r:=public.she_v24_roster_stage_v2(a,sb,'20000000-0000-4000-8000-0000000000d4',t,i,2,(select jsonb_agg(jsonb_build_object('kind','replace','uid',items->g->>'uid','item',(items->g)||jsonb_build_object('notes','병합배치'||g))) from generate_series(3000+i*100,3000+i*100+99) g));
  insert into public.qa_out(label,val) values('merge stage '||i,r);
 end loop;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->9->>'uid','item',(items->9)||'{"name":"사이"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit between',r); revs:=revs||(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_commit_v2(a,sb,t,docs,users,null,null,jsonb_array_length(items),'20000000-0000-4000-8000-0000000000d4',true);
 insert into public.qa_out(label,val) values('merge batch',r);
 select s.items,s.updated_at into items,t from public.hanyang_safety_store s where s.id='main_v1_roster_master'; revs:=revs||t;
 -- reorder lands, then a stale merge must be refused
 select jsonb_agg(u order by k) into ordr from (select items->g->'uid' u, -g k from generate_series(0,jsonb_array_length(items)-1) g) z;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,'[]',ordr,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit reverse order',r);
 r:=public.she_v24_roster_commit_v2(a,sb,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->500->>'uid','item',(items->500)||'{"name":"순서뒤"}')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge after reorder',r);
 select s.items,s.updated_at into items,t from public.hanyang_safety_store s where s.id='main_v1_roster_master'; revs:=revs||t;
 -- plain disjoint merge on top
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->600->>'uid','item',(items->600)||'{"name":"A"}')),null,jsonb_array_length(items),null);
 insert into public.qa_out(label,val) values('commit A',r); revs:=revs||(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_commit_v2(a,sb,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->601->>'uid','item',(items->601)||'{"name":"B"}')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge B disjoint',r);
 r:=public.she_v24_roster_commit_v2(a,sb,t,docs,users,jsonb_build_array(jsonb_build_object('kind','replace','uid',items->600->>'uid','item',(items->600)||'{"name":"C"}')),null,jsonb_array_length(items),null,true);
 insert into public.qa_out(label,val) values('merge C overlap',r);
 select s.updated_at into t from public.hanyang_safety_store s where s.id='main_v1_roster_master'; revs:=revs||t;
 -- 7. staged batch: 3 parts of replaces + adds
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 for i in 0..2 loop
  r:=public.she_v24_roster_stage_v2(a,sa,batch,t,i,3,(select jsonb_agg(jsonb_build_object('kind','replace','uid',items->g->>'uid','item',(items->g)||jsonb_build_object('notes','배치'||g))) from generate_series(1000+i*500,1000+i*500+499) g));
  insert into public.qa_out(label,val) values('stage '||i,r);
 end loop;
 r:=public.she_v24_roster_commit_v2(a,sa,t,docs,users,null,null,jsonb_array_length(items),batch);
 insert into public.qa_out(label,val) values('commit batch',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 -- 8. full put (store_put)
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_cas_update_store('main_v1_roster_master',t,docs||'[{"extra":1}]',jsonb_set(items,'{3}',(items->3)||'{"name":"전체저장"}') - 4,users,a);
 insert into public.qa_out(label,val) values('cas_update_store',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 select s.documents into docs from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 -- 9. no-op full put
 select s.items into items from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 r:=public.she_v24_cas_update_store('main_v1_roster_master',t,docs,items,users,a);
 insert into public.qa_out(label,val) values('cas_update_store noop',r);
 -- 10. patch (store_patch)
 r:=public.she_v24_cas_patch_store('main_v1_roster_master',t,docs,users,jsonb_build_array(jsonb_build_object('index',20,'key',items->20->>'uid','item',(items->20)||'{"name":"패치"}')),jsonb_array_length(items),a);
 insert into public.qa_out(label,val) values('cas_patch_store',r); t:=(r->>'updated_at')::timestamptz; revs:=revs||t;
 r:=public.she_v24_cas_patch_store('main_v1_roster_master',t,docs,users,jsonb_build_array(jsonb_build_object('index',21,'key',items->21->>'uid','item',(items->21)||'{"name":"패치2"}')),jsonb_array_length(items),a,true);
 insert into public.qa_out(label,val) values('cas_patch_store merge',r); if r->>'status'='ok' then t:=(r->>'updated_at')::timestamptz; revs:=revs||t; end if;
 -- 11. education confirmation (writes roster education fields)
 select jsonb_agg(e order by e->>'date') into ev from public.hanyang_safety_store s, jsonb_array_elements(s.items) e
  where s.id='main_v1_edu_schedule' and e->>'status'='scheduled' and e->>'courseKey'='edu13ho';
 insert into public.qa_out(label,val) values('events',jsonb_build_object('n',jsonb_array_length(ev),'k0',jsonb_array_length(ev->0->'attendeeKeys'),'k1',jsonb_array_length(ev->1->'attendeeKeys')));
 r:=public.she_v24_confirm_education_details_v2(ev->0->>'id',(select updated_at::text from public.hanyang_safety_store where id='main_v1_edu_schedule'),a,
   (select jsonb_object_agg(k,case when coalesce(w->>'resignDate','')='' then 'attended' else 'absent' end) from jsonb_array_elements_text(ev->0->'attendeeKeys') k left join lateral (select x w from public.hanyang_safety_store r, jsonb_array_elements(r.items) x where r.id='main_v1_roster_master' and 'uid:'||(x->>'uid')=k limit 1) q on true),
   coalesce((select jsonb_object_agg(k,'{"reason":"personal"}'::jsonb) from jsonb_array_elements_text(ev->0->'attendeeKeys') k join lateral (select x w from public.hanyang_safety_store r, jsonb_array_elements(r.items) x where r.id='main_v1_roster_master' and 'uid:'||(x->>'uid')=k limit 1) q on true where coalesce(w->>'resignDate','')<>''),'{}'::jsonb));
 insert into public.qa_out(label,val) values('confirm_education_details_v2',r);
 r:=public.she_v24_confirm_education(ev->1->>'id',(select updated_at::text from public.hanyang_safety_store where id='main_v1_edu_schedule'),a,
   (select jsonb_object_agg(k,case when coalesce(w->>'resignDate','')='' then 'attended' else 'absent' end) from jsonb_array_elements_text(ev->1->'attendeeKeys') k left join lateral (select x w from public.hanyang_safety_store r, jsonb_array_elements(r.items) x where r.id='main_v1_roster_master' and 'uid:'||(x->>'uid')=k limit 1) q on true));
 insert into public.qa_out(label,val) values('confirm_education',r);
 select s.updated_at into t from public.hanyang_safety_store s where s.id='main_v1_roster_master'; revs:=revs||t;
 -- 11b. delete a completed education event (schedule row through the view, base row triggers)
 r:=public.she_v24_delete_completed_education(ev->0->>'id',(select updated_at from public.hanyang_safety_store where id='main_v1_edu_schedule'),a);
 insert into public.qa_out(label,val) values('delete_completed_education',r);
 -- 11c. a completed event with details cannot be rewritten (base row trigger keeps it)
 r:=public.she_v24_cas_patch_store('main_v1_edu_schedule',(select updated_at from public.hanyang_safety_store where id='main_v1_edu_schedule'),
   (select documents from public.hanyang_safety_store where id='main_v1_edu_schedule'),'[]',
   (select jsonb_build_array(jsonb_build_object('index',o-1,'key',e->>'id','item',e||'{"title":"변경"}')) from public.hanyang_safety_store s, jsonb_array_elements(s.items) with ordinality x(e,o) where s.id='main_v1_edu_schedule' and e->>'id'=ev->1->>'id'),
   (select jsonb_array_length(z.items) from public.hanyang_safety_store z where z.id='main_v1_edu_schedule'),a);
 insert into public.qa_out(label,val) values('patch completed event',r);
 -- 12. reads
 insert into public.qa_out(label,val) select 'final roster',jsonb_build_object('md5',md5(s.items::text),'n',jsonb_array_length(s.items),'docs',s.documents,'users',s.users,'t',s.updated_at,
   'edu',(select jsonb_agg(s.items->g) from generate_series(8,35) g)) from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 insert into public.qa_out(label,val) select 'final schedule md5 (timestamps masked)',to_jsonb(md5(regexp_replace(s.items::text,'\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:\d{2})?|Z)?','TS','g'))) from public.hanyang_safety_store s where s.id='main_v1_edu_schedule';
 for i in 1..array_length(revs,1) loop
  r:=public.she_v24_roster_read_delta_v2(revs[i]);
  insert into public.qa_out(label,val) values('read_delta_v2 base '||i,case when r is null then null else r-'ops'||jsonb_build_object('ops_md5',(select md5(jsonb_agg(o order by o->>'uid')::text) from jsonb_array_elements(r->'ops') o),'adds_in_order',(select jsonb_agg(o->'uid' order by n) from jsonb_array_elements(r->'ops') with ordinality x(o,n) where o->>'kind'='add'),'ops_n',jsonb_array_length(r->'ops')) end);
  r:=public.she_v24_read_store_delta('main_v1_roster_master',revs[i]);
  insert into public.qa_out(label,val) values('read_store_delta base '||i,r);
  r:=public.she_v24_history_base('main_v1_roster_master',revs[i]);
  insert into public.qa_out(label,val) values('history_base '||i,case when r is null then null else jsonb_build_object('items_md5',md5((r->'items')::text),'documents',r->'documents','users',r->'users','updated_at',r->'updated_at','id',r->'id') end);
 end loop;
 insert into public.qa_out(label,val) values('home_summary',public.she_v24_home_summary(a)-'generated_at');
 insert into public.qa_out(label,val) values('statistics',public.she_v24_statistics(a,'2026-12'));
 insert into public.qa_out(label,val) values('education_projection_v2 md5',to_jsonb(md5(regexp_replace(public.she_v24_education_projection_v2(a,'education_schedule')::text,'\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:\d{2})?|Z)?','TS','g'))));
end $test$;
reset role;
select coalesce(jsonb_agg(jsonb_build_array(step,label,val) order by step),'[]') from public.qa_out;

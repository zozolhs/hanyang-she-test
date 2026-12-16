-- Opt-in roster item merge (p_merge) regression. Runs after qa/roster-delta-v2-test.sql
-- on the isolated CI database; resets the roster row and history first.
reset role;
truncate public.she_v24_store_history;
delete from public.she_v24_roster_delta_parts;
delete from public.hanyang_safety_store where id='main_v1_roster_master';
set role service_role;
do $test$
declare
 a uuid:='10000000-0000-4000-8000-0000000000a1'; b uuid:='10000000-0000-4000-8000-0000000000b2';
 sa text:=repeat('a',64); sb text:=repeat('b',64); batch uuid:='20000000-0000-4000-8000-0000000000c3';
 docs jsonb:='[{"__schema":"hanyang_roster_v1","itemCount":10000,"updatedAt":"2026-12-16T00:00:00Z","updatedBy":"base","educationKeys":["eduCommon"]}]';
 orig jsonb; t0 timestamptz:='2026-12-16 00:00:00+00'; t1 timestamptz; t2 timestamptz; r jsonb; r2 jsonb; cur jsonb; ops jsonb; part jsonb;
 h bigint; snap jsonb; t timestamptz; ms_normal numeric:=0; ms_merge numeric:=0; i integer;
 item jsonb;
begin
 select jsonb_agg(jsonb_build_object('uid','u'||g,'workerNo','N'||g,'name','가상'||g,'company','업체'||g%12,'notes',repeat('x',500),'eduCommon','2026-12-01 4h') order by g)
 into orig from generate_series(1,10000)g;
 insert into public.hanyang_safety_store values('main_v1_roster_master',docs,orig,'[]',t0);

 -- 1. Fast path: no concurrent change -> exactly the original function's answer (no merged flag).
 r:=public.she_v24_roster_commit_v2(a,sa,t0,docs,'[]','[]',null,10000,null,true);
 if r is distinct from jsonb_build_object('status','ok','id','main_v1_roster_master','updated_at',t0,'unchanged',true) then raise exception 'fast path differs %',r;end if;

 -- 2. Disjoint merge: B edits u10 and adds b1; A (still on t0) edits u20, deletes u30, adds a1.
 r:=public.she_v24_roster_commit_v2(b,sb,t0,jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:05Z","updatedBy":"B","itemCount":10001}'),'[]',
   jsonb_build_array(jsonb_build_object('kind','replace','uid','u10','item',(orig->9)||'{"eduCommon":"B 8h"}'),
                     jsonb_build_object('kind','add','uid','b1','item',(orig->0)||'{"uid":"b1","name":"B신규"}')),null,10001,null);
 if r->>'status'<>'ok' then raise exception 'B commit %',r;end if;
 t1:=(r->>'updated_at')::timestamptz;
 select count(*) into h from public.she_v24_store_history;
 ops:=jsonb_build_array(jsonb_build_object('kind','replace','uid','u20','item',(orig->19)||'{"eduCommon":"A 8h"}'),
   jsonb_build_object('kind','delete','uid','u30'),
   jsonb_build_object('kind','add','uid','a1','item',(orig->0)||'{"uid":"a1","name":"A신규"}'));
 -- p_merge false and the 9-argument call stay a plain conflict.
 r:=public.she_v24_roster_commit_v2(a,sa,t0,jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:09Z","updatedBy":"A"}'),'[]',ops,null,10000,null,false);
 r2:=public.she_v24_roster_commit_v2(a,sa,t0,jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:09Z","updatedBy":"A"}'),'[]',ops,null,10000,null);
 if r is distinct from '{"status":"conflict"}'::jsonb or r2 is distinct from r then raise exception 'p_merge false changed behaviour % %',r,r2;end if;
 r:=public.she_v24_roster_commit_v2(a,sa,t0,jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:09Z","updatedBy":"A"}'),'[]',ops,null,10000,null,true);
 if r->>'status'<>'ok' or r->'merged' is distinct from 'true' or (r->>'base_updated_at')::timestamptz<>t0 or (r->>'updated_at')::timestamptz<=t1 then raise exception 'merge failed %',r;end if;
 t2:=(r->>'updated_at')::timestamptz;
 select to_jsonb(s) into cur from public.hanyang_safety_store s where id='main_v1_roster_master';
 if jsonb_array_length(cur->'items')<>10001
 or (select x->>'eduCommon' from jsonb_array_elements(cur->'items')x where x->>'uid'='u10')<>'B 8h'
 or (select x->>'eduCommon' from jsonb_array_elements(cur->'items')x where x->>'uid'='u20')<>'A 8h'
 or exists(select 1 from jsonb_array_elements(cur->'items')x where x->>'uid'='u30')
 or cur->'items'->-2->>'uid'<>'b1' or cur->'items'->-1->>'uid'<>'a1'
 or (cur->'items'->0)<>(orig->0)
 then raise exception 'merged items wrong';end if;
 if cur->'documents'->0->>'itemCount'<>'10001' or cur->'documents'->0->>'updatedBy'<>'A' or cur->'documents'->0->>'updatedAt'<>'2026-12-16T00:00:09Z'
 or public.she_v24_roster_doc_meta_v2(cur->'documents') is distinct from public.she_v24_roster_doc_meta_v2(docs) then raise exception 'merged documents wrong %',cur->'documents';end if;
 if (select count(*) from public.she_v24_store_history)<>h+1
 or (select (previous_row->>'updated_at')::timestamptz from public.she_v24_store_history order by history_id desc limit 1)<>t1 then raise exception 'merge history wrong';end if;
 -- Clients re-read through the existing delta path: both bases reproduce the server row.
 if public.she_v24_roster_apply_delta_v2(orig,public.she_v24_roster_read_delta_v2(t0)->'ops',public.she_v24_roster_read_delta_v2(t0)->'order',10001) is distinct from cur->'items'
 then raise exception 'read delta from t0 does not reproduce merged row';end if;
 -- A retry of the same (already merged) commit must not apply twice.
 r:=public.she_v24_roster_commit_v2(a,sa,t0,jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-16T00:00:09Z","updatedBy":"A"}'),'[]',ops,null,10000,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'duplicate merge accepted %',r;end if;

 -- Conflict cases: each must leave row and history untouched.
 snap:=cur; select count(*) into h from public.she_v24_store_history;
 -- 3. same uid edited by both (B commits u40 at t2, A edits u40 from t2).
 r:=public.she_v24_roster_commit_v2(b,sb,t2,cur->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u40','item',(orig->39)||'{"name":"B"}')),null,10001,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master'; h:=h+1;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u40','item',(orig->39)||'{"name":"A"}')),null,10001,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'same uid merged %',r;end if;
 -- 4. delete vs edit of the same uid, both directions.
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]','[{"kind":"delete","uid":"u40"}]',null,10000,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'delete vs edit merged %',r;end if;
 r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[]','[{"kind":"delete","uid":"u50"}]',null,10000,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master'; h:=h+1;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u50','item',(orig->49)||'{"name":"A"}')),null,10001,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'edit vs delete merged %',r;end if;
 -- 5. incoming reorder.
 select jsonb_agg(x->>'uid' order by ord desc) into part from jsonb_array_elements(snap->'items') with ordinality e(x,ord) where x->>'uid'<>'u60';
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]','[{"kind":"delete","uid":"u60"}]',part,9999,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'incoming reorder merged %',r;end if;
 -- 6. client count mismatch (base count 10001 - 1 delete is 10000, client says 10001).
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]','[{"kind":"delete","uid":"u60"}]',null,10001,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'count mismatch merged %',r;end if;
 -- 7. incoming non-volatile documents change / users change.
 r:=public.she_v24_roster_commit_v2(a,sa,t1,jsonb_set(cur->'documents','{0,educationKeys}','["changed"]'),'[]','[{"kind":"delete","uid":"u60"}]',null,10000,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'incoming documents change merged %',r;end if;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[{"id":"x"}]','[{"kind":"delete","uid":"u60"}]',null,10000,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'incoming users change merged %',r;end if;
 if (select to_jsonb(s) from public.hanyang_safety_store s where id='main_v1_roster_master') is distinct from snap
 or (select count(*) from public.she_v24_store_history)<>h then raise exception 'rejected merge changed state';end if;
 -- Sanity: the same delete from t1 merges when nothing else blocks it (proves the cases above were rejected for their reason).
 r:=public.she_v24_roster_commit_v2(a,sa,t1,cur->'documents','[]','[{"kind":"delete","uid":"u60"}]',null,10000,null,true);
 if r->'merged' is distinct from 'true' then raise exception 'control merge failed %',r;end if;
 t2:=(r->>'updated_at')::timestamptz; select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master'; h:=h+1;
 -- 8. concurrent documents (non-volatile) and users changes block merges.
 r:=public.she_v24_roster_commit_v2(b,sb,t2,jsonb_set(snap->'documents','{0,educationKeys}','["B"]'),'[]','[]',null,9999,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; h:=h+1;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]','[{"kind":"delete","uid":"u70"}]',null,9998,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'concurrent documents change merged %',r;end if;
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[{"id":"B"}]','[]',null,9999,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; h:=h+1;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]','[{"kind":"delete","uid":"u70"}]',null,9998,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'concurrent users change merged %',r;end if;
 r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[]','[]',null,9999,null);
 t2:=(r->>'updated_at')::timestamptz; h:=h+1;
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 -- 9. concurrent reorder blocks a disjoint merge.
 select jsonb_agg(x->>'uid' order by ord desc) into part from jsonb_array_elements(snap->'items') with ordinality e(x,ord);
 r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[]','[]',part,9999,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; h:=h+1;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]','[{"kind":"delete","uid":"u70"}]',null,9998,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'concurrent reorder merged %',r;end if;
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 -- 10. history missing for the base revision.
 r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u80','item',(orig->79)||'{"name":"B"}')),null,9999,null);
 t1:=t2; t2:=(r->>'updated_at')::timestamptz; h:=h+1;
 reset role;
 create temporary table hist_backup as select * from public.she_v24_store_history where (previous_row->>'updated_at')::timestamptz=t1;
 delete from public.she_v24_store_history where (previous_row->>'updated_at')::timestamptz=t1;
 set role service_role;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]','[{"kind":"delete","uid":"u70"}]',null,9998,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'merge without history %',r;end if;
 reset role;
 insert into public.she_v24_store_history overriding system value select * from hist_backup; drop table hist_backup;
 set role service_role;
 -- History older than the 30-row window is treated as missing.
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 for i in 1..30 loop
  r:=public.she_v24_roster_commit_v2(b,sb,t2,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u90','item',(orig->89)||jsonb_build_object('name','B'||i))),null,9999,null);
  t2:=(r->>'updated_at')::timestamptz;
 end loop;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]','[{"kind":"delete","uid":"u70"}]',null,9998,null,true);
 if r is distinct from '{"status":"conflict"}'::jsonb then raise exception 'merge beyond history window %',r;end if;

 -- 11. Staged (batched) commit merges; a rejected staged merge keeps its parts intact.
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 select jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid','item',x||'{"eduCommon":"bulk 8h"}') order by ord) into ops
 from jsonb_array_elements(snap->'items') with ordinality e(x,ord) where ord between 1001 and 3000;
 for i in 0..1 loop
  select jsonb_agg(x order by ord) into part from jsonb_array_elements(ops) with ordinality e(x,ord) where ord>i*1000 and ord<=(i+1)*1000;
  r:=public.she_v24_roster_stage_v2(a,sa,batch,t2,i,2,part);
  if r->>'status'<>'ok' then raise exception 'stage %',r;end if;
 end loop;
 t1:=t2;
 -- B touches a uid inside the staged range -> rejected, parts untouched.
 r:=public.she_v24_roster_commit_v2(b,sb,t1,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid',ops->0->>'uid','item',(ops->0->'item')||'{"name":"B"}')),null,9999,null);
 t2:=(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]',null,null,9999,batch,true);
 if r is distinct from '{"status":"conflict"}'::jsonb or (select count(*) from public.she_v24_roster_delta_parts where actor_id=a and expected_at=t1)<>2 then raise exception 'overlapping staged merge %',r;end if;
 -- Undo B's overlap with a disjoint fixture instead: restage on a fresh baseline.
 perform public.she_v24_roster_abort_v2(a,sa,batch);
 select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
 select jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid','item',x||'{"eduCommon":"bulk 8h"}') order by ord) into ops
 from jsonb_array_elements(snap->'items') with ordinality e(x,ord) where ord between 1001 and 3000;
 for i in 0..1 loop
  select jsonb_agg(x order by ord) into part from jsonb_array_elements(ops) with ordinality e(x,ord) where ord>i*1000 and ord<=(i+1)*1000;
  r:=public.she_v24_roster_stage_v2(a,sa,batch,t2,i,2,part);
  if r->>'status'<>'ok' then raise exception 'restage %',r;end if;
 end loop;
 t1:=t2;
 r:=public.she_v24_roster_commit_v2(b,sb,t1,snap->'documents','[]','[{"kind":"delete","uid":"u5"}]',null,9998,null);
 t2:=(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]',null,null,9999,batch,true);
 if r->'merged' is distinct from 'true' or exists(select 1 from public.she_v24_roster_delta_parts where actor_id=a) then raise exception 'staged merge failed %',r;end if;
 select to_jsonb(s) into cur from public.hanyang_safety_store s where id='main_v1_roster_master';
 if jsonb_array_length(cur->'items')<>9998 or exists(select 1 from jsonb_array_elements(cur->'items')x where x->>'uid'='u5')
 or (select count(*) from jsonb_array_elements(cur->'items')x where x->>'eduCommon'='bulk 8h')<>2000 then raise exception 'staged merge content wrong';end if;
 t2:=(r->>'updated_at')::timestamptz;

 -- 12. Timing at 10k rows: one-worker edit, normal commit vs merged commit (5 rounds each).
 for i in 1..5 loop
  select to_jsonb(s) into snap from public.hanyang_safety_store s where id='main_v1_roster_master';
  item:=(snap->'items'->(100+i))||jsonb_build_object('eduCommon','normal '||i);
  t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(a,sa,t2,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid',item->>'uid','item',item)),null,9998,null);
  ms_normal:=ms_normal+extract(epoch from clock_timestamp()-t)*1000;
  if r->>'status'<>'ok' then raise exception 'normal timing commit %',r;end if;
  t1:=(r->>'updated_at')::timestamptz;
  r:=public.she_v24_roster_commit_v2(b,sb,t1,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','u'||(5000+i),'item',(orig->(4999+i))||'{"name":"B"}')),null,9998,null);
  t2:=(r->>'updated_at')::timestamptz;
  item:=(snap->'items'->(200+i))||jsonb_build_object('eduCommon','merge '||i);
  t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(a,sa,t1,snap->'documents','[]',jsonb_build_array(jsonb_build_object('kind','replace','uid',item->>'uid','item',item)),null,9998,null,true);
  ms_merge:=ms_merge+extract(epoch from clock_timestamp()-t)*1000;
  if r->'merged' is distinct from 'true' then raise exception 'merge timing commit %',r;end if;
  t2:=(r->>'updated_at')::timestamptz;
 end loop;
 raise notice '10k one-edit commit avg ms: normal=% merged=%',round(ms_normal/5,1),round(ms_merge/5,1);
 raise notice 'PASS roster item merge: disjoint merge, same-uid/delete-edit/reorder/documents/users/count/history conflicts, p_merge false parity, staged merge, retry safety';
end $test$;
reset role;
do $security$
begin
 if has_function_privilege('anon','public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean)','EXECUTE')
 or has_function_privilege('authenticated','public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean)','EXECUTE')
 or has_function_privilege('anon','public.she_v24_roster_doc_meta_v2(jsonb)','EXECUTE')
 or not has_function_privilege('service_role','public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean)','EXECUTE')
 or (select proacl::text from pg_proc where oid='public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean)'::regprocedure)
    is distinct from (select proacl::text from pg_proc where oid='public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)'::regprocedure)
 then raise exception 'merge overload privileges differ from the original';end if;
 raise notice 'PASS merge overload service-only privileges equal the original function';
end $security$;

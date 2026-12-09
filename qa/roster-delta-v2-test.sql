
set role service_role;
do $test$
declare
 actor uuid:='10000000-0000-4000-8000-000000000001';other_actor uuid:='10000000-0000-4000-8000-000000000002';
 batch uuid:='20000000-0000-4000-8000-000000000001';session text:=repeat('a',64);other_session text:=repeat('b',64);
 v timestamptz:='2026-12-09 00:00:00+00'; v2 timestamptz; v3 timestamptz;
 orig jsonb; want jsonb; actual jsonb; d jsonb; ops jsonb; part jsonb; r jsonb;
 docs jsonb:='[{"__schema":"hanyang_roster_v1","itemCount":10000}]'; n integer; before_history bigint; t timestamptz;
begin
 select jsonb_agg(jsonb_build_object('uid','u'||g,'workerNo','N'||g,'name','가상'||g,'company','업체'||g%12,'notes',repeat('x',500),'eduCommon','2026-12-01 4h','employmentHistory',jsonb_build_array(jsonb_build_object('source','manual','previous',jsonb_build_object('company','가상')))) order by g) into orig from generate_series(1,10000)g;
 insert into public.hanyang_safety_store values('main_v1_roster_master',docs,orig,'[]',v);
 ops:=jsonb_build_array(jsonb_build_object('kind','delete','uid','u1'),
 jsonb_build_object('kind','replace','uid','u5000','item',(orig->4999)||'{"eduCommon":"2026-12-09 8h"}'),
 jsonb_build_object('kind','add','uid','u10001','item',(orig->0)||'{"uid":"u10001","workerNo":"N10001"}'));
 want:=public.she_v24_roster_apply_delta_v2(orig,ops,null,10000);
 if want is null or want->0->>'uid'<>'u2' or want->4998->>'eduCommon'<>'2026-12-09 8h' or want->9999->>'uid'<>'u10001' then raise exception 'bad structural reconstruction';end if;
 t:=clock_timestamp();
 r:=public.she_v24_roster_commit_v2(actor,session,v,docs,'[]',ops,null,10000,null);
 raise notice '10k structural CAS SQL duration ms=%',extract(epoch from clock_timestamp()-t)*1000;
 if r->>'status' is distinct from 'ok' then raise exception 'structural commit failed %',r;end if;
 v2:=(r->>'updated_at')::timestamptz;
 select items into actual from public.hanyang_safety_store where id='main_v1_roster_master';
 if actual is distinct from want or (select previous_row->'items' from public.she_v24_store_history order by history_id desc limit 1) is distinct from orig then raise exception 'atomic state or recovery history mismatch';end if;
 d:=public.she_v24_roster_read_delta_v2(v);
 if d is null or jsonb_array_length(d->'ops')<>3 or public.she_v24_roster_apply_delta_v2(orig,d->'ops',d->'order',10000) is distinct from want then raise exception 'structural read parity';end if;
 select count(*) into before_history from public.she_v24_store_history;
 r:=public.she_v24_roster_commit_v2(actor,session,v,docs,'[]',ops,null,10000,null);
 if r->>'status' is distinct from 'conflict' then raise exception 'stale write accepted';end if;
 for part in select value from jsonb_array_elements('[ [{"kind":"delete","uid":"missing"}], [{"kind":"add","uid":"u2","item":{"uid":"u2"}}], [{"kind":"replace","uid":"u2","item":{"uid":"wrong"}}], [{"kind":"delete","uid":"u2"},{"kind":"delete","uid":"u2"}], [{"kind":"delete","uid":"u2","item":null}], [{"kind":"unknown","uid":"u2"}] ]') loop
  r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]',part,null,10000,null);
  if r->>'status' is distinct from 'invalid' then raise exception 'invalid op accepted %',part;end if;
 end loop;
 r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]','[]','["u2"]',10000,null);
 if r->>'status' is distinct from 'invalid' then raise exception 'invalid order accepted';end if;
 r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]','[]',null,9999,null);
 if r->>'status' is distinct from 'invalid' then raise exception 'wrong count accepted';end if;
 r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]','[]',null,10000,null);
 if r->>'unchanged' is distinct from 'true' or (select count(*) from public.she_v24_store_history)<>before_history then raise exception 'noop changed history';end if;
 select jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid','item',x||'{"eduCommon":"2026-12-09 8h"}') order by ord)
 into ops from jsonb_array_elements(want) with ordinality e(x,ord);
 for n in 0..9 loop
  select jsonb_agg(x order by ord) into part from jsonb_array_elements(ops) with ordinality e(x,ord) where ord>n*1000 and ord<=(n+1)*1000;
  r:=public.she_v24_roster_stage_v2(actor,session,batch,v2,n,10,part);
  if r->>'status' is distinct from 'ok' then raise exception 'stage failed part %: %',n,r;end if;
  if n=0 then
   r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]',null,null,10000,batch);
   if r->>'status' is distinct from 'incomplete' then raise exception 'partial upload committed';end if;
   r:=public.she_v24_roster_stage_v2(actor,other_session,batch,v2,1,10,part);
   if r->>'status' is distinct from 'incomplete' then raise exception 'foreign session accepted';end if;
   r:=public.she_v24_roster_stage_v2(actor,session,batch,v2,0,10,part);
   if r->>'status' is distinct from 'ok' then raise exception 'identical stage rejected';end if;
   r:=public.she_v24_roster_stage_v2(actor,session,batch,v2,0,10,'[{"kind":"delete","uid":"u2"}]');
   if r->>'status' is distinct from 'invalid' then raise exception 'conflicting duplicate stage accepted';end if;
  end if;
 end loop;
 if (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from want then raise exception 'uncommitted data visible';end if;
 r:=public.she_v24_roster_commit_v2(other_actor,session,v2,docs,'[]',null,null,10000,batch);
 if r->>'status' is distinct from 'incomplete' then raise exception 'other actor committed';end if;
 r:=public.she_v24_roster_commit_v2(actor,other_session,v2,docs,'[]',null,null,10000,batch);
 if r->>'status' is distinct from 'incomplete' then raise exception 'other session committed';end if;
 actual:=public.she_v24_roster_apply_delta_v2(want,ops,null,10000);
 t:=clock_timestamp();r:=public.she_v24_roster_commit_v2(actor,session,v2,docs,'[]',null,null,10000,batch);
 raise notice '10k bulk atomic commit SQL duration ms=%',extract(epoch from clock_timestamp()-t)*1000;
 if r->>'status' is distinct from 'ok' or (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from actual
 or exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor) then raise exception 'bulk commit/cleanup mismatch';end if;
 v3:=(r->>'updated_at')::timestamptz;
 d:=public.she_v24_roster_read_delta_v2(v2);
 if public.she_v24_roster_apply_delta_v2(want,d->'ops',d->'order',10000) is distinct from actual then raise exception 'bulk read parity';end if;
 select jsonb_agg(x->>'uid' order by ord desc) into part from jsonb_array_elements(actual) with ordinality e(x,ord);
 want:=public.she_v24_roster_apply_delta_v2(actual,'[]',part,10000);
 r:=public.she_v24_roster_commit_v2(actor,session,v3,docs,'[]','[]',part,10000,null);
 if r->>'status' is distinct from 'ok' or (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from want then raise exception 'reorder failure';end if;
 d:=public.she_v24_roster_read_delta_v2(v3);
 if not (d ? 'order') or public.she_v24_roster_apply_delta_v2(actual,d->'ops',d->'order',10000) is distinct from want then raise exception 'reorder read parity';end if;
 if public.she_v24_roster_read_delta_v2('2020-01-01') is not null then raise exception 'unknown baseline accepted';end if;
 v3:=(r->>'updated_at')::timestamptz;
 r:=public.she_v24_roster_stage_v2(actor,session,batch,v3,0,2,'[{"kind":"delete","uid":"u2"}]');
 if r->>'status' is distinct from 'ok' then raise exception 'expiry fixture stage';end if;
 update public.she_v24_roster_delta_parts set expires_at=clock_timestamp()-interval '1 second' where actor_id=actor;
 r:=public.she_v24_roster_commit_v2(actor,session,v3,docs,'[]',null,null,9999,batch);
 if r->>'status' is distinct from 'incomplete' then raise exception 'expired batch accepted';end if;
 r:=public.she_v24_roster_stage_v2(actor,session,batch,v3,0,1,'[{"kind":"delete","uid":"u2"}]');
 if r->>'status' is distinct from 'ok' then raise exception 'abort fixture stage failed';end if;
 perform public.she_v24_roster_abort_v2(actor,other_session,batch);
 if not exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor) then raise exception 'foreign session aborted';end if;
 perform public.she_v24_roster_abort_v2(other_actor,session,batch);
 if not exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor) then raise exception 'foreign actor aborted';end if;
 perform public.she_v24_roster_abort_v2(actor,session,batch);
 if exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor) then raise exception 'own abort did not clean';end if;
 r:=public.she_v24_roster_stage_v2(actor,session,batch,v3,0,1,'[{"kind":"delete","uid":"u2"}]');
 if r->>'status' is distinct from 'ok' then raise exception 'fresh stage after expiry failed';end if;
 r:=public.she_v24_roster_commit_v2(actor,session,v3,docs,'[]',null,null,9999,batch);
 if r->>'status' is distinct from 'ok' then raise exception 'fresh staged commit failed';end if;
 raise notice 'PASS SQL 10000 rows structural changes, exact order and history, bulk staging, expiry, isolation, stale/invalid/no-op guards';
end $test$;
reset role;
do $security$
begin
 if has_table_privilege('anon','public.she_v24_roster_delta_parts','SELECT') or has_table_privilege('authenticated','public.she_v24_roster_delta_parts','INSERT')
 or has_function_privilege('anon','public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.she_v24_roster_read_delta_v2(timestamptz)','EXECUTE')
 or not (select relrowsecurity from pg_class where oid='public.she_v24_roster_delta_parts'::regclass) then raise exception 'privacy grants failure';end if;
 raise notice 'PASS new staging table RLS, service-only RPC privileges';
end $security$;

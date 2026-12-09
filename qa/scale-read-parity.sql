
set role service_role;
set work_mem='3500kB';
do $compare$
declare a uuid:='10000000-0000-4000-8000-000000000001'; b jsonb; n jsonb; m text; t timestamptz; old_ms numeric; new_ms numeric; ids text[]; versions jsonb; i integer;
begin
 foreach m in array array['2025-11','2025-12','bad','2099-01'] loop
  b:=public.qa_baseline_stats(a,m);n:=public.she_v24_statistics(a,m);
  if b is distinct from n then raise exception 'stats parity failed %',m;end if;
 end loop;
 if public.qa_baseline_stats('10000000-0000-4000-8000-000000000003','2025-11') is distinct from public.she_v24_statistics('10000000-0000-4000-8000-000000000003','2025-11') then raise exception 'unauthorized stats parity';end if;
 update public.she_settings set maintenance_mode=true;
 if public.qa_baseline_stats('10000000-0000-4000-8000-000000000002','2025-11') is distinct from public.she_v24_statistics('10000000-0000-4000-8000-000000000002','2025-11') then raise exception 'maintenance parity';end if;
 update public.she_settings set maintenance_mode=false;
 for i in 1..3 loop
  t:=clock_timestamp();b:=public.qa_baseline_stats(a,'2025-11');old_ms:=extract(epoch from clock_timestamp()-t)*1000;
  t:=clock_timestamp();n:=public.she_v24_statistics(a,'2025-11');new_ms:=extract(epoch from clock_timestamp()-t)*1000;
  if b is distinct from n then raise exception 'stats benchmark parity';end if;
  raise notice 'STATS_BENCH old_ms=% new_ms=%',old_ms,new_ms;
 end loop;
 ids:=array(select 'main_v10_chunk_'||g from generate_series(0,14)g);
 for i in 0..2 loop
  versions:=case i when 0 then '{}'::jsonb when 1 then (select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store where id=any(ids)) else (select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store where id=any(ids) and id<>'main_v10_chunk_1') end;
  t:=clock_timestamp();b:=public.qa_baseline_risk(ids,versions);old_ms:=extract(epoch from clock_timestamp()-t)*1000;
  t:=clock_timestamp();n:=public.she_v24_risk_batch_conditional(ids,versions);new_ms:=extract(epoch from clock_timestamp()-t)*1000;
  if (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(b->'rows')x) is distinct from (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(n->'rows')x)
  or (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(b->'not_modified')x) is distinct from (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(n->'not_modified')x) then raise exception 'risk parity failure %',i;end if;
  raise notice 'RISK_BENCH mode=% old_ms=% new_ms=%',i,old_ms,new_ms;
 end loop;
 if public.qa_baseline_risk(array['main_v1_roster_master'],'{}') is distinct from public.she_v24_risk_batch_conditional(array['main_v1_roster_master'],'{}') then raise exception 'risk scope regression';end if;
 raise notice 'PASS exact statistics JSON and risk cold/unchanged/mixed parity at 10000 roster + 12000 risk rows';
end $compare$;
reset role;

-- Equal SQL function boundaries; alternate order to reduce warm-cache bias.
set role service_role;
set work_mem='3500kB';
do $bench$
declare ids text[]; vers jsonb; v jsonb; mode int; i int; a jsonb; b jsonb; t timestamptz; oldms numeric; newms numeric;
begin
 ids:=array(select 'main_v10_chunk_'||g from generate_series(0,14)g);
 select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') into vers from public.hanyang_safety_store where id=any(ids);
 for mode in 0..2 loop
  v:=case mode when 0 then '{}'::jsonb when 1 then vers else vers-'main_v10_chunk_1' end;
  for i in 0..6 loop
   if i%2=0 then
    t:=clock_timestamp();a:=public.qa_baseline_risk(ids,v);oldms:=extract(epoch from clock_timestamp()-t)*1000;
    t:=clock_timestamp();b:=public.she_v24_risk_batch_conditional(ids,v);newms:=extract(epoch from clock_timestamp()-t)*1000;
   else
    t:=clock_timestamp();b:=public.she_v24_risk_batch_conditional(ids,v);newms:=extract(epoch from clock_timestamp()-t)*1000;
    t:=clock_timestamp();a:=public.qa_baseline_risk(ids,v);oldms:=extract(epoch from clock_timestamp()-t)*1000;
   end if;
   if (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(a->'rows')x) is distinct from (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(b->'rows')x)
   or (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(a->'not_modified')x) is distinct from (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(b->'not_modified')x) then raise exception 'extended risk parity';end if;
   if i>0 then raise notice 'EXT_RISK mode=% trial=% old_ms=% new_ms=%',mode,i,oldms,newms;end if;
  end loop;
 end loop;
end $bench$;
reset role;
-- Accumulated synthetic module records, rolled back even in the disposable DB.
begin;
set local role service_role;
set local work_mem='3500kB';
insert into public.she_v24_nonconformities select '2024-01-01'::date+(g%730),g%3=0,'업체'||g%25 from generate_series(1,12000)g;
insert into public.she_v24_recurrence_documents select 'ready','2024-01-01'::date+(g%730),'업체'||g%25 from generate_series(1,2400)g;
insert into public.she_v24_health_followup_cases select 'w'||(g%10000+1),'2024-01-01'::date+(g%730),null,'active' from generate_series(1,4800)g;
insert into public.she_v24_accidents select 'worker:N'||(g%10000+1),'2024-01-01'::date+(g%730),null from generate_series(1,1200)g;
insert into public.she_v24_penalties select 'worker:N'||(g%10000+1),'2024-01-01'::date+(g%730),case when g%2=0 then '1OUT' else '2OUT' end,false from generate_series(1,2880)g;
do $long$
declare m text; a uuid:='10000000-0000-4000-8000-000000000001'; b jsonb; n jsonb; t timestamptz; oldms numeric; newms numeric;
begin
 foreach m in array array['2024-01','2024-12','2025-11','2025-12'] loop
  t:=clock_timestamp();b:=public.qa_baseline_stats(a,m);oldms:=extract(epoch from clock_timestamp()-t)*1000;
  t:=clock_timestamp();n:=public.she_v24_statistics(a,m);newms:=extract(epoch from clock_timestamp()-t)*1000;
  if b is distinct from n or n->>'code'<>'200' then raise exception 'long history stats parity %',m;end if;
  raise notice 'EXT_HISTORY month=% old_ms=% new_ms=%',m,oldms,newms;
 end loop;
 raise notice 'PASS 23280 additional synthetic rows over 24 months, 5 modules, 10000 roster; exact statistics parity';
end $long$;
rollback;

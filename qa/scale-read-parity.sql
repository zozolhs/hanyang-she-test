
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

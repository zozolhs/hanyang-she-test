-- Isolated 10k fixture only. Roll back all synthetic distribution changes.
begin;
set local role service_role;
set local work_mem='3500kB';
do $test$
declare original jsonb; candidate jsonb; items_before jsonb; scenario text; t timestamptz; old_ms numeric; new_ms numeric; idx integer; old_samples numeric[]; new_samples numeric[];
begin
 select items into strict items_before from public.hanyang_safety_store where id='main_v1_roster_master';
 if jsonb_array_length(items_before)<>10000 then raise exception 'wrong distribution fixture'; end if;
 foreach scenario in array array['empty','heterogeneous','unlisted-companies','typical','unique'] loop
   update public.hanyang_safety_store set items=case scenario
    when 'typical' then items_before
    when 'empty' then '[]'::jsonb
    when 'unlisted-companies' then '[{"name":"","company":"unnamed-only"},{"workerNo":"s","name":"First","company":"first-company"},{"workerNo":"s","name":"Second","company":"duplicate-only"},{"uid":"odd","name":"Odd","company":["x"],"eduCommon":{"legacy":"8h"}},null]'::jsonb
    when 'heterogeneous' then '[{"uid":"a","workerNo":"A","name":"A","company":null,"eduCommon":null},{"uid":"b","workerNo":"A","name":"B","company":" A ","eduCommon":"bad"},{"uid":"c","name":"C","company":"한양이엔지","eduCommon":{}},{"uid":"d","name":"D","company":"","eduCommon":[]},{"uid":"e","name":"E","company":" A ","eduCommon":"8h"},{"uid":"f","name":"F","company":" A ","eduCommon":"8h"}]'::jsonb
    else (select jsonb_agg(x||jsonb_build_object('eduCommon','record-'||ord||' 8h') order by ord)
            from jsonb_array_elements(items_before) with ordinality e(x,ord)) end
    where id='main_v1_roster_master';
   old_samples:='{}'; new_samples:='{}';
   for idx in 0..30 loop
    if idx%2=0 then
      t:=clock_timestamp();
      original:=public.qa_astra_stats('10000000-0000-4000-8000-000000000001','2025-11');
      old_ms:=extract(epoch from clock_timestamp()-t)*1000;
    end if;
    t:=clock_timestamp();
    candidate:=public.she_v24_statistics('10000000-0000-4000-8000-000000000001','2025-11');
    new_ms:=extract(epoch from clock_timestamp()-t)*1000;
    if idx%2=1 then
      t:=clock_timestamp();
      original:=public.qa_astra_stats('10000000-0000-4000-8000-000000000001','2025-11');
      old_ms:=extract(epoch from clock_timestamp()-t)*1000;
    end if;
    if candidate is distinct from original then raise exception 'distribution mismatch %',scenario; end if;
    if idx>0 then
      old_samples:=array_append(old_samples,old_ms);
      new_samples:=array_append(new_samples,new_ms);
    end if;
   end loop;
   raise notice 'A5_DISTRIBUTION % parity 30/30, p50/p95/p99 original % candidate %',scenario,
    (select percentile_disc(array[0.5,0.95,0.99]) within group (order by x) from unnest(old_samples) x),
    (select percentile_disc(array[0.5,0.95,0.99]) within group (order by x) from unnest(new_samples) x);
 end loop;
end $test$;
rollback;

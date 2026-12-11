begin;
set local role service_role;
do $$
declare ids text[]:=array(select 'main_v10_chunk_'||g from generate_series(0,14) g);
 versions jsonb; v jsonb; a jsonb; b jsonb; t timestamptz; i int; mode text; old numeric[]; candidate numeric[];
begin
 select jsonb_object_agg(id,to_jsonb(updated_at)) into versions from public.hanyang_safety_store where id=any(ids);
 foreach mode in array array['warm','mixed','cold','invalid-value'] loop
   v:=case mode when 'warm' then versions when 'mixed' then versions-'main_v10_chunk_1' when 'cold' then '{}'::jsonb
       else versions||'{"main_v10_chunk_1":{"v":"bad"}}'::jsonb end;
   old:='{}';candidate:='{}';
   for i in 0..120 loop
     if i%2=0 then
       t:=clock_timestamp();a:=public.qa_astra_risk(ids,v);old:=array_append(old,extract(epoch from clock_timestamp()-t)*1000);
     end if;
     t:=clock_timestamp();b:=public.she_v24_risk_batch_conditional(ids,v);candidate:=array_append(candidate,extract(epoch from clock_timestamp()-t)*1000);
     if i%2=1 then
       t:=clock_timestamp();a:=public.qa_astra_risk(ids,v);old:=array_append(old,extract(epoch from clock_timestamp()-t)*1000);
     end if;
     if a is distinct from b then raise exception 'risk JSON parity %',mode;end if;
   end loop;
   raise notice 'RISK_DETAIL % reference % trial %',mode,
    (select percentile_disc(array[0.5,0.95,0.99]) within group(order by x) from unnest(old)x),
    (select percentile_disc(array[0.5,0.95,0.99]) within group(order by x) from unnest(candidate)x);
 end loop;
end $$;
rollback;

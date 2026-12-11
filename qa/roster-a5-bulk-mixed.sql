-- Synthetic QA clone. Stage one independent real batch per concurrent writer.
set role service_role;
do $$
declare
  roster public.hanyang_safety_store%rowtype;
  writer integer;
  result jsonb;
  part record;
begin
  select * into strict roster from public.hanyang_safety_store where id='main_v1_roster_master';
  if jsonb_array_length(roster.items) <> 10000 then raise exception 'expected 10k roster'; end if;
  for writer in 0..1 loop
    for part in
      select (ord-1)/500 as idx, jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid',
             'item',x||jsonb_build_object('notes','writer-'||writer)) order by ord) as ops
      from jsonb_array_elements(roster.items) with ordinality e(x,ord)
      group by (ord-1)/500 order by idx
    loop
      result := public.she_v24_roster_stage_v2(
        ('10000000-0000-4000-8000-'||lpad((writer+1)::text,12,'0'))::uuid,
        repeat('a',64),('20000000-0000-4000-8000-'||lpad((writer+1)::text,12,'0'))::uuid,
        roster.updated_at,part.idx::int,20,part.ops);
      if result->>'status' is distinct from 'ok' then raise exception 'stage failed %',result; end if;
    end loop;
  end loop;
end $$;

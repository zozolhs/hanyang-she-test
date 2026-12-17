-- Equivalence of 20261218_roster_save_no_temp.sql with the definitions it replaces.
-- Runs on the isolated CI database after qa/roster-item-merge-test.sql. Before this file the CI step
-- loads perf-lab/rollback/20261218_roster_save_no_temp_rollback.sql into schema qa_prev
-- (public.she_v24_roster_ -> qa_prev.she_v24_roster_), i.e. the previous apply_delta and merge overload.
reset role;
create schema if not exists qa_prev;
do $copy$
begin
 -- Unchanged functions the previous definitions call, copied so qa_prev is a closed set.
 execute replace(pg_get_functiondef('public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)'::regprocedure),'public.she_v24_roster_','qa_prev.she_v24_roster_');
 execute replace(pg_get_functiondef('public.she_v24_roster_doc_meta_v2(jsonb)'::regprocedure),'public.she_v24_roster_','qa_prev.she_v24_roster_');
end $copy$;
grant usage on schema qa_prev to service_role;
grant execute on all functions in schema qa_prev to service_role;

-- A. apply_delta: random valid and invalid inputs, identical output (including null).
do $a$
declare k integer; base jsonb; ops jsonb; ord jsonb; cnt integer; o jsonb; e jsonb; r1 jsonb; r2 jsonb; c integer:=0; nonnull integer:=0; wide integer:=0;
 uids text[]; kind text; j integer; u text; res jsonb;
begin
 perform setseed(0.18);
 for c in 1..6000 loop
  -- every third case is wide enough to take the many-ops paths (more than 32 ops)
  k:=case when c%3=0 then floor(random()*90)::int else floor(random()*14)::int end;
  select coalesce(jsonb_agg(jsonb_build_object('uid','u'||g,'name','n'||g,'v',g) order by g),'[]') into base from generate_series(1,k) g;
  -- occasionally corrupt the base
  if random()<0.08 and k>0 then
   j:=floor(random()*k)::int;
   e:=(array[jsonb_build_object('name','x'),jsonb_build_object('uid',5),'"s"'::jsonb,jsonb_build_object('uid','u1'),jsonb_build_object('uid',repeat('z',101)),jsonb_build_object('uid','')])[1+floor(random()*6)::int];
   base:=jsonb_set(base,array[j::text],e,false);
  end if;
  ops:='[]';
  for j in 1..(case when c%3=0 then floor(random()*60)::int else floor(random()*5)::int end) loop
   kind:=(array['replace','replace','add','delete','bogus'])[1+floor(random()*(case when c%3=0 and random()<0.99 then 4 else 5 end))::int];
   if c%3=0 and kind in ('replace','delete') and j>k then kind:='add'; end if;
   u:=case when kind='add' and (c%3=0 or random()<0.8) then 'a'||(case when c%3=0 then j else floor(random()*4)::int end) else 'u'||(case when c%3=0 and random()<0.99 then j else 1+floor(random()*greatest(k,1))::int end) end;
   o:=case kind when 'delete' then jsonb_build_object('kind','delete','uid',u)
     else jsonb_build_object('kind',kind,'uid',u,'item',jsonb_build_object('uid',u,'name','new'||j)) end;
   if random()<(case when c%3=0 then 0.002 else 0.05 end) then o:=o||jsonb_build_object('item',jsonb_build_object('uid','other')); end if;
   if random()<(case when c%3=0 then 0.001 else 0.03 end) then o:='1'::jsonb; end if;
   ops:=ops||jsonb_build_array(o);
  end loop;
  -- count: usually the consistent one
  select k+count(*) filter(where x->>'kind'='add')-count(*) filter(where x->>'kind'='delete') into cnt from jsonb_array_elements(ops) x;
  if random()<0.15 then cnt:=cnt+(array[-1,1,-2])[1+floor(random()*3)::int]; end if;
  if cnt<0 then cnt:=0; end if;
  ord:=null;
  if random()<0.3 then
   res:=qa_prev.she_v24_roster_apply_delta_v2(base,ops,null,cnt);
   if res is not null and jsonb_array_length(res)>0 then
    select jsonb_agg(x->'uid' order by random()) into ord from jsonb_array_elements(res) x;
    if random()<0.2 then ord:=ord||'["u1"]'; end if;
    if random()<0.1 then ord:=jsonb_set(ord,'{0}','7'); end if;
   end if;
  elsif random()<0.05 then ord:='null';
  end if;
  r1:=qa_prev.she_v24_roster_apply_delta_v2(base,ops,ord,cnt);
  r2:=public.she_v24_roster_apply_delta_v2(base,ops,ord,cnt);
  if r1 is distinct from r2 then raise exception 'apply_delta differs base=% ops=% ord=% cnt=% old=% new=%',base,ops,ord,cnt,r1,r2; end if;
  if r1 is not null then nonnull:=nonnull+1; if jsonb_array_length(ops)>32 then wide:=wide+1; end if; end if;
 end loop;
 if nonnull<1200 or wide<100 then raise exception 'too few accepted cases % (more than 32 ops: %)',nonnull,wide; end if;
 -- Large inputs: 10,000 items, single/multi replace, mixed, reorder.
 select jsonb_agg(jsonb_build_object('uid','w'||g,'name','n'||g,'notes',repeat('x',300)) order by g) into base from generate_series(1,10000) g;
 for c in 1..4 loop
  ops:=case c
   when 1 then jsonb_build_array(jsonb_build_object('kind','replace','uid','w7777','item',jsonb_build_object('uid','w7777','name','r')))
   when 2 then (select jsonb_agg(jsonb_build_object('kind','replace','uid','w'||g,'item',jsonb_build_object('uid','w'||g,'name','m'))) from generate_series(1,10000,97) g)
   else (select jsonb_agg(x) from (select jsonb_build_object('kind','delete','uid','w'||g) x from generate_series(5,9000,301) g
        union all select jsonb_build_object('kind','add','uid','n'||g,'item',jsonb_build_object('uid','n'||g)) from generate_series(1,40) g) s) end;
  select 10000+count(*) filter(where x->>'kind'='add')-count(*) filter(where x->>'kind'='delete') into cnt from jsonb_array_elements(ops) x;
  ord:=null;
  if c=4 then select jsonb_agg(x->'uid' order by md5(x->>'uid')) into ord from jsonb_array_elements(qa_prev.she_v24_roster_apply_delta_v2(base,ops,null,cnt)) x; end if;
  r1:=qa_prev.she_v24_roster_apply_delta_v2(base,ops,ord,cnt); r2:=public.she_v24_roster_apply_delta_v2(base,ops,ord,cnt);
  if r1 is null or r1 is distinct from r2 then raise exception 'large apply_delta case % differs or null',c; end if;
 end loop;
 raise notice 'PASS apply_delta equivalence: 6000 random cases (% accepted, % with more than 32 ops) and 4 x 10k cases',nonnull,wide;
end $a$;

-- B. Merge overload: the same random concurrent scenarios through the previous and the new
-- definition give the same answer and the same stored row and history.
do $b$
declare a uuid:='10000000-0000-4000-8000-0000000000a1'; b uuid:='10000000-0000-4000-8000-0000000000b2'; sa text:=repeat('a',64);
 docs jsonb:='[{"__schema":"hanyang_roster_v1","itemCount":400,"updatedAt":"2026-12-18T00:00:00Z","updatedBy":"base","educationKeys":["eduCommon"]}]';
 orig jsonb; t0 timestamptz:='2026-12-18 00:00:00+00'; r jsonb; c integer; bops jsonb; aops jsonb; adocs jsonb; ausers jsonb; acnt integer; bcnt integer;
 bdocs jsonb; busers jsonb; bord jsonb; aexp timestamptz; res jsonb[]; rows jsonb[]; v integer; out_r jsonb; out_row jsonb; merged integer:=0; conflicts integer:=0;
 j integer; u text; kinds text;
begin
 perform setseed(0.27);
 select jsonb_agg(jsonb_build_object('uid','u'||g,'name','가상'||g,'notes',repeat('x',50)) order by g) into orig from generate_series(1,400) g;
 for c in 1..250 loop
  -- reset row and history
  delete from public.she_v24_store_history; delete from public.hanyang_safety_store where id='main_v1_roster_master';
  insert into public.hanyang_safety_store values('main_v1_roster_master',docs,orig,'[]',t0);
  -- concurrent change by B
  bops:='[]'; bcnt:=400; bord:=null; bdocs:=jsonb_set(docs,'{0}',docs->0||'{"updatedAt":"2026-12-18T00:00:05Z","updatedBy":"B"}'); busers:='[]';
  for j in 1..1+floor(random()*3)::int loop
   u:='u'||(1+floor(random()*40))::int;
   if bops @> jsonb_build_array(jsonb_build_object('uid',u)) then continue; end if;
   kinds:=(array['replace','replace','delete','add'])[1+floor(random()*4)::int];
   if kinds='add' then u:='b'||j; bops:=bops||jsonb_build_array(jsonb_build_object('kind','add','uid',u,'item',jsonb_build_object('uid',u,'name','B'))); bcnt:=bcnt+1;
   elsif kinds='delete' then bops:=bops||jsonb_build_array(jsonb_build_object('kind','delete','uid',u)); bcnt:=bcnt-1;
   else bops:=bops||jsonb_build_array(jsonb_build_object('kind','replace','uid',u,'item',jsonb_build_object('uid',u,'name','B'||c))); end if;
  end loop;
  if random()<0.08 then select jsonb_agg(x->'uid' order by case when x->>'uid'='u2' then 0 else 1 end, ord) into bord
    from jsonb_array_elements(qa_prev.she_v24_roster_apply_delta_v2(orig,bops,null,bcnt)) with ordinality e(x,ord); end if;
  if random()<0.06 then bdocs:=jsonb_set(bdocs,'{0,educationKeys}','["eduCommon","edu2ho"]'); end if;
  if random()<0.04 then busers:='[{"id":"x"}]'; end if;
  if bdocs->0 ? 'itemCount' then bdocs:=jsonb_set(bdocs,'{0,itemCount}',to_jsonb(bcnt)); end if;
  r:=qa_prev.she_v24_roster_commit_v2(b,sa,t0,bdocs,busers,bops,bord,bcnt,null);
  if r->>'status'<>'ok' then raise exception 'scenario % B commit %',c,r; end if;
  -- A's request, on the old base t0 (or occasionally the current revision)
  aops:='[]'; acnt:=400;
  for j in 1..floor(random()*3)::int loop
   u:='u'||(1+floor(random()*60))::int;
   if aops @> jsonb_build_array(jsonb_build_object('uid',u)) then continue; end if;
   kinds:=(array['replace','replace','delete','add'])[1+floor(random()*4)::int];
   if kinds='add' then u:=(array['a'||j,'b1'])[1+floor(random()*2)::int]; aops:=aops||jsonb_build_array(jsonb_build_object('kind','add','uid',u,'item',jsonb_build_object('uid',u,'name','A'))); acnt:=acnt+1;
   elsif kinds='delete' then aops:=aops||jsonb_build_array(jsonb_build_object('kind','delete','uid',u)); acnt:=acnt-1;
   else aops:=aops||jsonb_build_array(jsonb_build_object('kind','replace','uid',u,'item',jsonb_build_object('uid',u,'name','A'||c))); end if;
  end loop;
  if random()<0.05 then acnt:=acnt+1; end if;
  adocs:=jsonb_set(docs,'{0}',docs->0||jsonb_build_object('updatedAt','2026-12-18T00:00:09Z','updatedBy','A','itemCount',acnt));
  if random()<0.05 then adocs:=jsonb_set(adocs,'{0,educationKeys}','[]'); end if;
  ausers:=case when random()<0.04 then '[{"id":"y"}]'::jsonb else '[]'::jsonb end;
  aexp:=case when random()<0.1 then (select updated_at from public.hanyang_safety_store where id='main_v1_roster_master') else t0 end;
  res:='{}'; rows:='{}';
  for v in 1..2 loop
   begin
    if v=1 then out_r:=qa_prev.she_v24_roster_commit_v2(a,sa,aexp,adocs,ausers,aops,null,acnt,null,true);
    else out_r:=public.she_v24_roster_commit_v2(a,sa,aexp,adocs,ausers,aops,null,acnt,null,true); end if;
    select jsonb_build_object('documents',documents,'items',items,'users',users,
      'history',(select jsonb_agg(previous_row-'updated_at' order by history_id) from public.she_v24_store_history),
      'history_times',(select jsonb_agg(previous_row->'updated_at' order by history_id) from public.she_v24_store_history))
     into out_row from public.hanyang_safety_store where id='main_v1_roster_master';
    res:=res||(out_r-'updated_at'); rows:=rows||out_row;
    raise exception using errcode='P0001',message='qa_rollback';
   exception when sqlstate 'P0001' then
    if sqlerrm<>'qa_rollback' then raise; end if;
   end;
  end loop;
  if res[1] is distinct from res[2] or rows[1] is distinct from rows[2] then
   raise exception 'scenario % differs: B=% A ops=% exp=% old=% new=% rows_equal=%',c,bops,aops,aexp,res[1],res[2],rows[1] is not distinct from rows[2];
  end if;
  if res[1]->>'merged'='true' then merged:=merged+1; elsif res[1]->>'status'='conflict' then conflicts:=conflicts+1; end if;
 end loop;
 if merged<60 or conflicts<30 then raise exception 'scenario mix too narrow merged=% conflicts=%',merged,conflicts; end if;
 raise notice 'PASS merge overload equivalence: 250 random scenarios, % merged, % conflict, rest other',merged,conflicts;
end $b$;
drop schema qa_prev cascade;

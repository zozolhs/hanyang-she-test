-- Local equivalence check (PG16, 20k synthetic roster). Needs the *_new copies from the migration body.
set work_mem='3500kB';
begin;
alter table public.hanyang_safety_store disable trigger user;
create or replace function pg_temp.rc(sid text, name text, prev_items jsonb, cur_items jsonb, prev_docs jsonb default '[]', cur_docs jsonb default '[]', prev_users jsonb default '[]', cur_users jsonb default '[]') returns text language plpgsql as $$
declare base timestamptz := '2026-11-01T00:00:00Z'; a jsonb; b jsonb;
begin
  update public.hanyang_safety_store set items=cur_items, documents=cur_docs, users=cur_users, updated_at='2026-12-20T00:00:00Z' where id=sid;
  insert into public.she_v24_store_history(store_id,actor_id,previous_row) values(sid,'00000000-0000-0000-0000-000000000001',
     jsonb_build_object('id',sid,'items',prev_items,'documents',prev_docs,'users',prev_users,'updated_at',to_jsonb(base)));
  a := public.she_v24_read_store_delta(sid,base); b := public.she_v24_read_store_delta_new(sid,base);
  if a is distinct from b then raise exception 'MISMATCH % % : % vs %', sid, name, left(a::text,300), left(b::text,300); end if;
  return sid||' '||name||': '||coalesce('changes='||jsonb_array_length(a->'changes'),'null')||' exact';
end $$;
create temp table out(line text);
do $$
declare r jsonb := (select jsonb_agg(e order by o) from public.hanyang_safety_store, jsonb_array_elements(items) with ordinality x(e,o) where id='main_v1_roster_master' and o<=9000);
 e jsonb := (select items from public.hanyang_safety_store where id='main_v1_edu_schedule'); sid text; p jsonb; k text; s int; c jsonb; n int;
begin
 foreach sid in array array['main_v1_roster_master','main_v1_edu_schedule'] loop
  p := case when sid like '%roster%' then r else e end; k := case when sid like '%roster%' then 'uid' else 'id' end; n:=jsonb_array_length(p);
  insert into out values (pg_temp.rc(sid,'identical',p,p));
  insert into out values (pg_temp.rc(sid,'edit 1',p,jsonb_set(p,array['3','zz'],'"x"')));
  insert into out values (pg_temp.rc(sid,'edit 100',p,(select jsonb_agg(case when o<=100 then x||'{"zz":1}' else x end order by o) from jsonb_array_elements(p) with ordinality t(x,o))));
  insert into out values (pg_temp.rc(sid,'edit 101',p,(select jsonb_agg(case when o<=101 then x||'{"zz":1}' else x end order by o) from jsonb_array_elements(p) with ordinality t(x,o))));
  insert into out values (pg_temp.rc(sid,'length differs',p,p||jsonb_build_array(jsonb_build_object(k,'new'))));
  insert into out values (pg_temp.rc(sid,'swap',p,jsonb_set(jsonb_set(p,'{1}',p->2),'{2}',p->1)));
  insert into out values (pg_temp.rc(sid,'key changed',p,jsonb_set(p,array['4',k],'"other"')));
  insert into out values (pg_temp.rc(sid,'prev key empty',jsonb_set(p,array['4',k],'""'),p));
  insert into out values (pg_temp.rc(sid,'prev key missing',jsonb_set(p,'{4}',(p->4)-k),p));
  insert into out values (pg_temp.rc(sid,'dup key cur',jsonb_set(p,array['4',k],p->5->k),jsonb_set(p,array['4',k],p->5->k)));
  insert into out values (pg_temp.rc(sid,'numeric key same',jsonb_set(p,array['4',k],'7'),jsonb_set(p,array['4',k],'7')));
  insert into out values (pg_temp.rc(sid,'docs change',p,p,'[]','[{"a":1}]'));
  insert into out values (pg_temp.rc(sid,'users change',p,p,'[]','[]','[]','[1]'));
  insert into out values (pg_temp.rc(sid,'empty',  '[]','[]'));
  insert into out values (pg_temp.rc(sid,'small edit','[{"uid":"a","id":"a"},{"uid":"b","id":"b"}]','[{"uid":"a","id":"a","v":1},{"uid":"b","id":"b"}]'));
  insert into out values (pg_temp.rc(sid,'non-object',  '["x"]','["y"]'));
  for s in 1..10 loop perform setseed(s/50.0);
   c := (select jsonb_agg(case when random()<0.004 then x||jsonb_build_object('rnd',s) else x end order by o) from jsonb_array_elements(p) with ordinality t(x,o));
   insert into out values (pg_temp.rc(sid,'random '||s,p,c)); end loop;
 end loop;
end $$;
select line from out;
rollback;

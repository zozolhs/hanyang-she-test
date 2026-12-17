-- Local equivalence check (PG16, 20k synthetic roster). Needs the *_new copies from the migration body.
set work_mem='3500kB';
create or replace function pg_temp.norm(r jsonb) returns jsonb language sql as $$
  -- ops order may only differ among entries with the same position key (unspecified in the original sort);
  -- compare ops as a set plus the relative order of adds, which is what clients depend on.
  select case when r is null then null else (r - 'ops') || jsonb_build_object('ops_set',
     (select jsonb_agg(o order by o::text) from jsonb_array_elements(r->'ops') o),
     'adds_order',(select jsonb_agg(o->'uid' order by n) from jsonb_array_elements(r->'ops') with ordinality e(o,n) where o->>'kind'='add')) end $$;
create or replace function pg_temp.runcase(name text, prev_items jsonb, cur_items jsonb, prev_docs jsonb default '[]', cur_docs jsonb default '[]', prev_users jsonb default '[]', cur_users jsonb default '[]') returns text language plpgsql as $$
declare base timestamptz := '2026-11-01T00:00:00Z'; a jsonb; b jsonb; exact boolean;
begin
  update public.hanyang_safety_store set items=cur_items, documents=cur_docs, users=cur_users, updated_at='2026-12-20T00:00:00Z' where id='main_v1_roster_master';
  insert into public.she_v24_store_history(store_id,actor_id,previous_row) values('main_v1_roster_master','00000000-0000-0000-0000-000000000001',
     jsonb_build_object('id','main_v1_roster_master','items',prev_items,'documents',prev_docs,'users',prev_users,'updated_at',to_jsonb(base)));
  a := public.she_v24_roster_read_delta_v2(base); b := public.she_v24_roster_read_delta_v2_new(base);
  exact := a is not distinct from b;
  if not exact and pg_temp.norm(a) is distinct from pg_temp.norm(b) then raise exception 'MISMATCH % : % vs %', name, left(a::text,300), left(b::text,300); end if;
  return name||': '||case when a is null then 'null' else 'ops='||jsonb_array_length(a->'ops')||case when a?'order' then ' +order' else '' end||case when a?'documents' then ' +docs' else '' end||case when a?'users' then ' +users' else '' end end
     ||case when exact then ' exact' else ' equal-modulo-tie' end;
end $$;
begin;
create temp table base20k as select (select jsonb_agg(e order by o) from jsonb_array_elements(items) with ordinality x(e,o) where o<=19950) items from public.hanyang_safety_store where id='main_v1_roster_master';
create temp table out(line text);
do $$
declare p jsonb := (select items from base20k); c jsonb; s int; n int; small jsonb;
begin
 n := jsonb_array_length(p);
 small := (select jsonb_agg(jsonb_build_object('uid','u'||i,'name','n'||i)) from generate_series(1,6) i);
 insert into out values (pg_temp.runcase('identical 20k', p, p));
 insert into out values (pg_temp.runcase('edit one 20k', p, jsonb_set(p,'{100,name}','"x"')));
 insert into out values (pg_temp.runcase('add 3 at end', p, p || '[{"uid":"new1"},{"uid":"new2"},{"uid":"new3"}]'));
 insert into out values (pg_temp.runcase('add in middle', p, jsonb_insert(p,'{500}','{"uid":"mid1","a":1}')));
 insert into out values (pg_temp.runcase('delete 2', p, (p - 10) - 4000));
 insert into out values (pg_temp.runcase('swap two', p, jsonb_set(jsonb_set(p,'{5}',p->7),'{7}',p->5)));
 insert into out values (pg_temp.runcase('delete+add same pos', small, jsonb_set(small,'{2}','{"uid":"zz"}')));
 insert into out values (pg_temp.runcase('mixed small', small, '[{"uid":"u6"},{"uid":"u2","name":"changed"},{"uid":"a1"},{"uid":"u1","name":"n1"},{"uid":"a2"}]'));
 insert into out values (pg_temp.runcase('dup uid cur', small, small || '[{"uid":"u1"}]'));
 insert into out values (pg_temp.runcase('dup uid prev', small || '[{"uid":"u1"}]', small));
 insert into out values (pg_temp.runcase('numeric uid', small, small || '[{"uid":5}]'));
 insert into out values (pg_temp.runcase('missing uid', small, small || '[{"x":5}]'));
 insert into out values (pg_temp.runcase('empty uid', small, small || '[{"uid":""}]'));
 insert into out values (pg_temp.runcase('long uid', small, small || jsonb_build_array(jsonb_build_object('uid',repeat('a',101)))));
 insert into out values (pg_temp.runcase('uid 100 chars', small, small || jsonb_build_array(jsonb_build_object('uid',repeat('a',100)))));
 insert into out values (pg_temp.runcase('non-object element', small, small || '["str"]'));
 insert into out values (pg_temp.runcase('null element', small, small || '[null]'));
 insert into out values (pg_temp.runcase('empty both', '[]', '[]'));
 insert into out values (pg_temp.runcase('empty prev', '[]', small));
 insert into out values (pg_temp.runcase('empty cur', small, '[]'));
 insert into out values (pg_temp.runcase('docs+users change', small, small, '[]', '[{"d":1}]', '[]', '[{"u":1}]'));
 insert into out values (pg_temp.runcase('over 20000', p, p || '[{"uid":"o1"}]'));
 insert into out values (pg_temp.runcase('prev not array', '{}', small));
 insert into out values (pg_temp.runcase('unicode uids', '[{"uid":"가"},{"uid":"나"}]', '[{"uid":"나"},{"uid":"가","v":1},{"uid":"다"}]'));
 for s in 1..25 loop
   perform setseed(s/100.0);
   c := (select jsonb_agg(e order by k) from (
          select case when random()<0.05 then jsonb_set(e,'{name}',to_jsonb('r'||s)) else e end e, case when random()<0.02 then random()*n else o end k
          from jsonb_array_elements(p) with ordinality x(e,o) where random()>0.01
          union all select jsonb_build_object('uid','rnd'||s||'_'||g), random()*n from generate_series(1,(s*7)%50) g) z);
   insert into out values (pg_temp.runcase('random '||s, p, c));
 end loop;
end $$;
select line from out;
rollback;

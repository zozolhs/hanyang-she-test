-- 20261226 perf: read the whole roster as ready-made JSON text instead of assembling one large jsonb first.
-- Same rows, order and values as the hanyang_safety_store view; about half the database time.
-- The store function falls back to the view when this returns null. Rollback: drop function public.she_v24_roster_read_full();
create or replace function public.she_v24_roster_read_full() returns json language plpgsql stable set search_path to '' as $f$
declare b record; o jsonb; items json; n integer; found_n integer;
begin
 select id,documents,users,updated_at into b from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return null; end if;
 select order_uids into o from public.she_v24_roster_revisions where order_uids is not null order by rev desc limit 1;
 if o is null or jsonb_typeof(o)<>'array' then return null; end if;
 n:=jsonb_array_length(o);
 if n=0 then items:='[]'::json;
 else
  select json_agg(i),count(i) into items,found_n
  from (select (select w.item from public.she_v24_roster_workers w where w.uid=e.uid) i from jsonb_array_elements_text(o) with ordinality e(uid,ord) offset 0) x;
  if found_n<>n then raise exception using errcode='XX001',message='roster rows do not match the stored order'; end if;
 end if;
 return json_build_object('id',b.id,'documents',b.documents,'items',items,'users',b.users,'updated_at',b.updated_at,'count',n);
end $f$;
revoke all on function public.she_v24_roster_read_full() from public, anon, authenticated;
grant execute on function public.she_v24_roster_read_full() to service_role;

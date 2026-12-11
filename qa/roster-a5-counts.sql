begin;
do $$
begin
 if has_function_privilege('anon','public.she_v24_roster_counts_v1()','execute')
 or has_function_privilege('authenticated','public.she_v24_roster_counts_v1()','execute')
 or (select prosecdef from pg_proc where oid='public.she_v24_roster_counts_v1()'::regprocedure)
 then raise exception 'counts ACL or execution mode changed'; end if;
end $$;
set local role service_role;
do $$
declare result jsonb; expected jsonb;
begin
 select jsonb_build_object('id',s.id,'updated_at',s.updated_at,'documents_count',jsonb_array_length(s.documents),
   'items_count',jsonb_array_length(s.items),'users_count',jsonb_array_length(s.users))
 into expected from public.hanyang_safety_store s where s.id='main_v1_roster_master';
 result:=public.she_v24_roster_counts_v1();
 if result is distinct from expected or result->>'items_count' is distinct from '10000' then raise exception 'valid counts mismatch';end if;
 raise notice 'COUNT_PAYLOAD_BYTES full_row=% counts=%',
   (select octet_length(to_jsonb(s)::text) from public.hanyang_safety_store s where s.id='main_v1_roster_master'),octet_length(result::text);
 update public.hanyang_safety_store set users='{}' where id='main_v1_roster_master';
 if public.she_v24_roster_counts_v1() is distinct from '{"invalid":true}'::jsonb then raise exception 'invalid shape accepted';end if;
 delete from public.hanyang_safety_store where id='main_v1_roster_master';
 if public.she_v24_roster_counts_v1() is not null then raise exception 'missing row accepted';end if;
end $$;
rollback;

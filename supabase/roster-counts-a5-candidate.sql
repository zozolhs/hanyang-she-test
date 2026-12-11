-- QA read-only summary for the full-permission store_counts endpoint.
begin;
set local search_path='';
create or replace function public.she_v24_roster_counts_v1()
returns jsonb language sql stable set search_path='' begin atomic
  select case when jsonb_typeof(s.documents)='array' and jsonb_typeof(s.items)='array' and jsonb_typeof(s.users)='array'
    then jsonb_build_object('id',s.id,'updated_at',s.updated_at,'documents_count',jsonb_array_length(s.documents),
                            'items_count',jsonb_array_length(s.items),'users_count',jsonb_array_length(s.users))
    else '{"invalid":true}'::jsonb end
  from public.hanyang_safety_store s where s.id='main_v1_roster_master';
end;
revoke all on function public.she_v24_roster_counts_v1() from public,anon,authenticated;
grant execute on function public.she_v24_roster_counts_v1() to service_role;
commit;

create or replace function public.she_v24_admin_access_snapshot()
returns table(account_id uuid, display_name text, department text, online boolean, last_access_at timestamptz)
language sql stable security invoker set search_path = ''
as $function$
 select a.id,a.display_name,a.department,
 coalesce(bool_or(s.revoked_at is null and s.expires_at>now()
  and s.last_activity_at>now()-interval '1 hour'
  and s.last_presence_at>now()-interval '4 minutes'),false),
 max(greatest(s.last_activity_at,s.created_at))
 from public.she_v24_accounts a
 left join public.she_v24_sessions s on s.account_id=a.id
 where a.status='approved'
 group by a.id,a.display_name,a.department
 order by 4 desc,5 desc nulls last,a.display_name,a.id;
$function$;
revoke all on function public.she_v24_admin_access_snapshot() from public,anon,authenticated;
grant execute on function public.she_v24_admin_access_snapshot() to service_role;

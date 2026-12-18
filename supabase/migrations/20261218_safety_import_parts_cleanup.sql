-- Risk-assessment Excel split upload: staging parts are removed only when the
-- final commit succeeds, so an interrupted upload stayed forever (300 rows / 8 MB
-- from 2026-11-23..25 found on 2026-12-18). This migration:
--   1. purges staging parts older than 24 hours, hourly (pg_cron);
--   2. limits each account to 3 unfinished uploads at a time (other upload ids),
--      so one account cannot keep filling the database with abandoned parts.
-- Committed documents in hanyang_safety_store are never touched.

create or replace function public.she_v24_prune_safety_import_parts(p_older_than_hours integer default 24)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare n integer;
begin
  if p_older_than_hours is null or p_older_than_hours < 6 then
    return jsonb_build_object('status','invalid');
  end if;
  delete from public.she_v24_safety_import_parts
  where created_at < clock_timestamp() - make_interval(hours => p_older_than_hours);
  get diagnostics n = row_count;
  return jsonb_build_object('status','ok','deleted',n,'older_than_hours',p_older_than_hours);
end $fn$;
revoke all on function public.she_v24_prune_safety_import_parts(integer) from public, anon, authenticated, service_role;

create or replace function public.she_v24_safety_import_quota()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare other_uploads integer;
begin
  select count(distinct p.upload_id) into other_uploads
  from public.she_v24_safety_import_parts p
  where p.actor_id = new.actor_id and p.upload_id <> new.upload_id;
  if other_uploads >= 3 then
    raise exception 'she_v24_import_quota' using errcode = 'P0001';
  end if;
  return new;
end $fn$;
revoke all on function public.she_v24_safety_import_quota() from public, anon, authenticated;

drop trigger if exists she_v24_safety_import_quota on public.she_v24_safety_import_parts;
create trigger she_v24_safety_import_quota
  before insert on public.she_v24_safety_import_parts
  for each row execute function public.she_v24_safety_import_quota();

-- Hourly at :15. Runs as the database owner.
create extension if not exists pg_cron;
select cron.schedule('she-v24-prune-safety-import-parts', '15 * * * *',
  $job$select public.she_v24_prune_safety_import_parts(24)$job$);

-- Rollback:
--   select cron.unschedule('she-v24-prune-safety-import-parts');
--   drop trigger if exists she_v24_safety_import_quota on public.she_v24_safety_import_parts;
--   drop function if exists public.she_v24_safety_import_quota();
--   drop function if exists public.she_v24_prune_safety_import_parts(integer);

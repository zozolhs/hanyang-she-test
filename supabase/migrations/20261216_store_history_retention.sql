-- Bounded recovery history. Keeps, for every store row, the newest 50 snapshots
-- AND every snapshot younger than 30 days. Only rows failing BOTH rules are removed.
-- The roster delta reader uses the newest 30 snapshots, so 50 is a safe floor.
-- Minimums are enforced in the function (>=14 days, >=30 rows) so a mistaken call
-- cannot wipe recent recovery points. Business rows in hanyang_safety_store are untouched.
create or replace function public.she_v24_prune_store_history(p_keep_days integer default 30, p_keep_per_store integer default 50)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare n integer;
begin
  if p_keep_days is null or p_keep_per_store is null or p_keep_days < 14 or p_keep_per_store < 30 then
    return jsonb_build_object('status','invalid');
  end if;
  with ranked as (
    select history_id, created_at,
           row_number() over (partition by store_id order by history_id desc) rn
    from public.she_v24_store_history
  )
  delete from public.she_v24_store_history h
  using ranked r
  where h.history_id = r.history_id
    and r.rn > p_keep_per_store
    and r.created_at < clock_timestamp() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  return jsonb_build_object('status','ok','deleted',n,'keep_days',p_keep_days,'keep_per_store',p_keep_per_store);
end $fn$;
revoke all on function public.she_v24_prune_store_history(integer,integer) from public, anon, authenticated, service_role;

-- Daily at 03:30 KST (18:30 UTC). Runs as the database owner, not as a client role.
create extension if not exists pg_cron;
select cron.schedule('she-v24-prune-store-history', '30 18 * * *',
  $job$select public.she_v24_prune_store_history(30, 50)$job$);

-- Rollback:
--   select cron.unschedule('she-v24-prune-store-history');
--   drop function public.she_v24_prune_store_history(integer,integer);

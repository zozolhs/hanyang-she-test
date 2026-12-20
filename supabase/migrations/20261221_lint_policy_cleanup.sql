-- Database advisor warnings (2026-12-21). Behaviour is unchanged; only how policies are evaluated.
-- Both tables are legacy V23 tables read by Edge Functions as service_role (RLS does not apply to it);
-- these policies only matter for direct "authenticated" access, which the site does not use.
--
-- 1. she_profiles: auth.uid() was re-evaluated for every row (lint 0003 auth_rls_initplan).
alter policy she_v23_profiles_read on public.she_profiles
  using ((user_id = (select auth.uid())) or public.she_v24_can_access('admin'::text, false));
-- 2. she_settings: SELECT was covered by two permissive policies (read + the FOR ALL write policy;
--    lint 0006). The write policy now covers only INSERT/UPDATE/DELETE, with the same condition.
drop policy she_v23_settings_write on public.she_settings;
create policy she_v23_settings_insert on public.she_settings for insert to authenticated
  with check (public.she_v24_can_access('admin'::text, true));
create policy she_v23_settings_update on public.she_settings for update to authenticated
  using (public.she_v24_can_access('admin'::text, true)) with check (public.she_v24_can_access('admin'::text, true));
create policy she_v23_settings_delete on public.she_settings for delete to authenticated
  using (public.she_v24_can_access('admin'::text, true));
-- Not changed on purpose: the 6 "unused" indexes are on tables with 0-1 rows today
-- (library notices, roster delta parts, mobile export incidents, health follow-up); they are
-- what those tables' queries need once they hold data, and together take about 80 kB.
--
-- Rollback:
--   alter policy she_v23_profiles_read on public.she_profiles using ((user_id = auth.uid()) or public.she_v24_can_access('admin'::text, false));
--   drop policy she_v23_settings_insert on public.she_settings; drop policy she_v23_settings_update on public.she_settings;
--   drop policy she_v23_settings_delete on public.she_settings;
--   create policy she_v23_settings_write on public.she_settings for all to authenticated
--     using (public.she_v24_can_access('admin'::text, true)) with check (public.she_v24_can_access('admin'::text, true));

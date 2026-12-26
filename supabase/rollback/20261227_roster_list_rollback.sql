-- Undo 20261227_roster_list_education.sql and 20261227_roster_list.sql. Removes only what they added; roster rows and the schedule are not touched.
drop trigger if exists she_v24_education_events_sync on public.hanyang_safety_store_base;
drop function if exists public.she_v24_education_people(jsonb,boolean),public.she_v24_education_schedule(jsonb),public.she_v24_education_commit_events(uuid,jsonb);
drop function if exists she_v24_internal.edu_people(jsonb,boolean),she_v24_internal.edu_facets(date),she_v24_internal.edu_regular(text),she_v24_internal.edu_worker(jsonb,boolean,boolean),
 she_v24_internal.edu_held(),she_v24_internal.edu_clean(text),she_v24_internal.edu_events_changed(),she_v24_internal.edu_events_sync(jsonb,timestamptz),she_v24_internal.edu_light(jsonb);
drop table if exists public.she_v24_education_facets,public.she_v24_education_events,public.she_v24_education_events_state;
drop trigger if exists she_v24_roster_list_ins on public.she_v24_roster_workers;
drop trigger if exists she_v24_roster_list_upd on public.she_v24_roster_workers;
drop trigger if exists she_v24_roster_list_del on public.she_v24_roster_workers;
drop trigger if exists she_v24_roster_list_ord on public.she_v24_roster_revisions;
drop function if exists public.she_v24_roster_query(jsonb),public.she_v24_roster_rows(jsonb),public.she_v24_roster_match(jsonb),
 public.she_v24_roster_commit_rows(uuid,text,uuid,jsonb,jsonb),public.she_v24_roster_stage_rows(uuid,text,uuid,integer,integer,jsonb);
drop function if exists she_v24_internal.roster_query(jsonb),she_v24_internal.roster_facets(date,jsonb,text[]),she_v24_internal.roster_overlay(jsonb),
 she_v24_internal.roster_list_upsert(),she_v24_internal.roster_list_delete(),she_v24_internal.roster_list_reorder(),she_v24_internal.roster_list_order(jsonb),she_v24_internal.roster_derive(jsonb);
drop table if exists public.she_v24_roster_facets,public.she_v24_roster_list;
drop function if exists she_v24_internal.edu_hour_keys(),she_v24_internal.edu_hours(text),she_v24_internal.edu_done(text),she_v24_internal.edu_due(text),she_v24_internal.js_date(text),
 she_v24_internal.js_fold(text),she_v24_internal.js_nospace(text),she_v24_internal.js_trim(text),she_v24_internal.js_ws();
drop collation if exists she_v24_internal.ko_text,she_v24_internal.ko_number;

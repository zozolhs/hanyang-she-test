-- Removes 일일테마점검. This deletes every saved check sheet: export the month PPTX files first.
-- The private bucket she-theme-private must be emptied and deleted from the Storage page.
drop function if exists public.she_theme_api(uuid,text,jsonb);
drop function if exists public.she_theme_items(jsonb,integer);
drop table if exists public.she_v24_theme_photos,public.she_v24_theme_checks,public.she_v24_theme_forms;

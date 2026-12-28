-- 현장기준 > OPS: text that repeats the redrawn pictures 2026-12-28
-- The body keeps the labels that stood next to the photos of the original sheet. With the redrawn
-- pictures below it the same words appear twice. The body itself is not changed: this column only
-- tells the page which lines to leave out ("") or show differently while the pictures are there.
--   {"length": <characters of body>, "lines": {"<line>": "<text or empty>"}, "tables": {"<start line>": "<text after the table>"}}
-- "length" must match the body, so a later revision of the text is always shown whole.
-- Rollback: supabase/rollback/20261228_site_standard_picture_edits_rollback.sql
alter table public.she_v24_site_standards add column if not exists picture_edits jsonb
 check(picture_edits is null or jsonb_typeof(picture_edits)='object');

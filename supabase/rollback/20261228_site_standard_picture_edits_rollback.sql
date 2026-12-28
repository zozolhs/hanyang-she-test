-- Shows the whole text again. Deploy the edge function without picture_edits first.
alter table public.she_v24_site_standards drop column if exists picture_edits;

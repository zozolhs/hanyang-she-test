-- 현장기준 > OPS pictures 2026-12-28
-- * Redrawn reference pictures for each standard. The pictures and captions themselves are not in
--   this public repository; they are loaded into the table separately.
-- * The only reader is the edge function she-v24-site-standards (service_role), which returns them
--   to approved accounts together with the text of one standard.
-- * tags: labels, leader lines and marks drawn by the page over the picture (positions in %).
-- Rollback: supabase/rollback/20261228_site_standard_pictures_rollback.sql
create table if not exists public.she_v24_site_standard_pictures(
 document_no text not null references public.she_v24_site_standards(document_no) on update cascade on delete cascade,
 seq smallint not null check(seq between 1 and 40),
 caption text not null check(char_length(btrim(caption)) between 1 and 100),
 tags jsonb not null default '[]' check(jsonb_typeof(tags)='array' and jsonb_array_length(tags)<=20),
 image text not null check(char_length(image)<=200000 and image ~ '^data:image/webp;base64,[A-Za-z0-9+/]+=*$'),
 updated_at timestamptz not null default now(),
 primary key(document_no,seq)
);
alter table public.she_v24_site_standard_pictures enable row level security;
revoke all on public.she_v24_site_standard_pictures from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.she_v24_site_standard_pictures to service_role;

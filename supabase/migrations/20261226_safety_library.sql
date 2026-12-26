-- 현장기준 > 안전자료실 (safety pictures, stored as compressed images) 2026-12-26
-- * Every approved account may view; only the super admin adds, edits or deletes. The check is made
--   in the edge function she-v24-safety-library, the only caller (service_role).
-- * The picture lives in a private bucket under its row id; the row keeps a small list picture so
--   opening the list never downloads the pictures themselves.
-- Rollback: supabase/rollback/20261226_safety_library_rollback.sql
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('she-safety-library-private','she-safety-library-private',false,5242880,
 array['image/avif','image/webp','image/jpeg','image/png'])
on conflict(id) do nothing;

create table public.she_v24_safety_library(
 id uuid primary key,
 title text not null check(char_length(btrim(title)) between 1 and 200),
 doc_date date not null,
 mime text not null check(mime in('image/avif','image/webp','image/jpeg','image/png')),
 width integer not null check(width between 1 and 16000),
 height integer not null check(height between 1 and 16000),
 file_size integer not null check(file_size between 1 and 5242880),
 source_size bigint not null check(source_size>0),
 thumb text not null check(char_length(thumb)<=60000 and thumb ~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$'),
 revision bigint not null default 1,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index she_safety_library_date on public.she_v24_safety_library(doc_date desc,created_at desc,id);
alter table public.she_v24_safety_library enable row level security;
revoke all on public.she_v24_safety_library from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.she_v24_safety_library to service_role;

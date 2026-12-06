insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('she-law-private','she-law-private',false,5242880,array['application/octet-stream']) on conflict(id) do nothing;

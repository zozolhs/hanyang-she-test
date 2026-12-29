-- 구글 드라이브 백업 제거. 드라이브에 이미 저장된 파일은 그대로 남는다.
drop function public.she_backup_run(text,text,jsonb);
drop function public.she_backup_admin(uuid,text,jsonb);
drop schema she_backup_private cascade;

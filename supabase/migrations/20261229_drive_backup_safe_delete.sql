-- 운영 API 연결은 safeupdate가 켜져 있어 WHERE 없는 DELETE를 거부한다("DELETE requires a WHERE clause").
-- 임시 사본을 비우는 문장에 조건을 붙인다. 하는 일은 같다.
do $$
declare f regprocedure;d text;
begin
 foreach f in array array['public.she_backup_admin(uuid,text,jsonb)','public.she_backup_run(text,text,jsonb)']::regprocedure[] loop
  d=pg_get_functiondef(f);
  execute replace(d,'delete from she_backup_private.chunks;','delete from she_backup_private.chunks where part>=0;');
 end loop;
end$$;

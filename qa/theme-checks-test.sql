-- 일일테마점검 rules, on the database built by qa/security-guard-setup.sh plus 20261224_theme_checks.sql.
-- Runs as service_role (what the edge function uses) and rolls back.
\set ON_ERROR_STOP 1
begin;
insert into public.she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,role,status,permissions) values
('00000000-0000-0000-0000-0000000000a1','themewriter','작성','s','h','admin','approved','{"penalty":true,"penalty_write":true}'),
('00000000-0000-0000-0000-0000000000a2','themereader','열람','s','h','viewer_admin','approved','{"accident":true}');
set local role service_role;
do $$
declare o uuid='00000000-0000-0000-0000-000000000001';noperm uuid='00000000-0000-0000-0000-000000000002';w uuid='00000000-0000-0000-0000-0000000000a1';v uuid='00000000-0000-0000-0000-0000000000a2';
 f uuid=gen_random_uuid();rq uuid=gen_random_uuid();r jsonb;s jsonb;i uuid;d text=to_char(public.she_perf_today(),'YYYY-MM-DD');mon text=to_char(public.she_perf_today(),'YYYY-MM');
 one jsonb='{"title":"T","items":[{"no":"1","text":"a"},{"no":"","text":"b"}]}';form jsonb;its jsonb='[{"t":3,"g":2,"b":1,"n":" x "},{"t":null,"n":""}]';ph uuid;k integer;
begin
 form=jsonb_build_object('mon',one,'tue',one,'wed',one,'thu',one,'fri',one);
 assert (public.she_theme_api(gen_random_uuid(),'list','{}')->>'code')='403','unknown actor';
 assert (public.she_theme_api(noperm,'list',jsonb_build_object('month',mon))->>'code')='403','no permission';
 assert (public.she_theme_api(v,'list','{"month":"2026-13"}')->>'code')='400','bad month';
 assert (public.she_theme_api(w,'form_add',jsonb_build_object('id',f,'forms',form,'file_name','a.pptx','file_size',10))->>'code')='403','form admin only';
 assert (public.she_theme_api(o,'form_add',jsonb_build_object('id',f,'forms',form-'fri','file_name','a.pptx','file_size',10))->>'code')='400','five days';
 assert (public.she_theme_api(o,'form_add',jsonb_build_object('id',f,'forms',form,'file_name','a.pptx','file_size',10))->>'code')='200','form';
 s=jsonb_build_object('request_id',rq,'form_id',f,'theme','mon','check_from',d,'check_to',d,'trade',' 배관 ','team','1팀','inspector','점검','items',its);
 assert (public.she_theme_api(v,'save',s)->>'code')='403','viewer write';
 r=public.she_theme_api(w,'save',s);assert r->>'code'='200','save '||r::text;i=(r->>'id')::uuid;
 r=public.she_theme_api(w,'save',s);assert r->>'id'=i::text and (r->>'repeated')::boolean,'same request twice';
 assert public.she_theme_api(o,'save',s)->>'code'='409','request of another account';
 assert (select count(*) from public.she_v24_theme_checks)=1,'one row';
 r=public.she_theme_api(v,'list',jsonb_build_object('month',mon));
 assert jsonb_array_length(r->'rows')=1 and (r->>'writable')::boolean is false and r->'rows'->0->'items'->0->>'n'='x' and jsonb_array_length(r->'forms')=1,'list';
 assert r->'rows'->0->>'trade'='배관' and r->'rows'->0->>'team'='1팀','trade and team';
 assert public.she_theme_api(w,'save',s||jsonb_build_object('id',i,'revision',9))->>'code'='409','stale';
 assert public.she_theme_api(w,'save',s||jsonb_build_object('id',i,'revision',1,'inspector','둘'))->>'revision'='2','update';
 begin perform public.she_theme_api(w,'save',s||jsonb_build_object('request_id',gen_random_uuid(),'items','[]'::jsonb));raise exception 'accepted' using errcode='XX000';exception when raise_exception then null;end;
 begin perform public.she_theme_api(w,'save',s||jsonb_build_object('request_id',gen_random_uuid(),'items','[{"t":-1},{}]'::jsonb));raise exception 'accepted' using errcode='XX000';exception when raise_exception then null;end;
 assert public.she_theme_api(w,'save',s||jsonb_build_object('request_id',gen_random_uuid(),'check_from','2099-01-01','check_to','2099-01-01'))->>'code'='400','future';
 for k in 1..3 loop ph=gen_random_uuid();
  assert public.she_theme_api(w,'photo_add',jsonb_build_object('id',ph,'check_id',i,'kind','before','width',10,'height',10,'file_size',5))->>'code'='200','photo';end loop;
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','before'))->>'code'='409','fourth photo';
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','after'))->>'code'='200','other side';
 assert public.she_theme_api(v,'photo_view',jsonb_build_object('id',ph))->>'check_id'=i::text,'view photo';
 assert public.she_theme_api(v,'photo_delete',jsonb_build_object('id',ph))->>'code'='403','viewer photo delete';
 assert public.she_theme_api(w,'photo_delete',jsonb_build_object('id',ph))->>'code'='200','photo delete';
 assert jsonb_array_length(public.she_theme_api(v,'list',jsonb_build_object('month',mon))->'rows'->0->'photos')=2,'photos listed';
 assert public.she_theme_api(w,'delete',jsonb_build_object('id',i,'revision',2))->>'code'='200','delete';
 assert jsonb_array_length(public.she_theme_api(v,'list',jsonb_build_object('month',mon))->'rows')=0,'gone';
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','after'))->>'code'='404','deleted sheet';
end$$;
reset role;
do $$begin assert not has_table_privilege('anon','public.she_v24_theme_checks','select') and not has_function_privilege('authenticated','public.she_theme_api(uuid,text,jsonb)','execute'),'closed to browsers';end$$;
rollback;
\echo THEME_CHECKS_DB PASS

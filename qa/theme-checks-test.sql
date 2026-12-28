-- 일일테마점검 rules, on the database built by qa/security-guard-setup.sh plus 20261224_theme_checks.sql and 20261224_theme_checks_team_weekly.sql.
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
 for k in 1..8 loop ph=gen_random_uuid();
  assert public.she_theme_api(w,'photo_add',jsonb_build_object('id',ph,'check_id',i,'kind','before','width',10,'height',10,'file_size',5))->>'code'='200','photo';end loop;
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','before'))->>'code'='409','ninth photo';
 for k in 1..6 loop assert public.she_theme_api(w,'photo_add',jsonb_build_object('id',gen_random_uuid(),'check_id',i,'kind','after','width',10,'height',10,'file_size',5))->>'code'='200','after photo';end loop;
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','after'))->>'code'='409','seventh after photo';
 delete from public.she_v24_theme_photos where check_id=i and kind='after';
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','after'))->>'code'='200','other side';
 assert public.she_theme_api(v,'photo_view',jsonb_build_object('id',ph))->>'check_id'=i::text,'view photo';
 assert public.she_theme_api(v,'photo_delete',jsonb_build_object('id',ph))->>'code'='403','viewer photo delete';
 assert public.she_theme_api(w,'photo_delete',jsonb_build_object('id',ph))->>'code'='200','photo delete';
 assert jsonb_array_length(public.she_theme_api(v,'list',jsonb_build_object('month',mon))->'rows'->0->'photos')=7,'photos listed';
 assert public.she_theme_api(w,'delete',jsonb_build_object('id',i,'revision',2))->>'code'='200','delete';
 assert jsonb_array_length(public.she_theme_api(v,'list',jsonb_build_object('month',mon))->'rows')=0,'gone';
 assert public.she_theme_api(w,'photo_check',jsonb_build_object('check_id',i,'kind','after'))->>'code'='404','deleted sheet';
 -- Import: add, repeat, change; a screen edit of the item rows survives; one bad row stores nothing.
 one=jsonb_build_object('no','T-1','check_from',d,'kind','일일','theme_name','T','trade','A','zone','1F','team','X','inspector','','teams',2,'good',1,'bad',1,'summary','s','remark','','form_id',f,'theme','mon','items',its);
 its=jsonb_build_array(jsonb_build_object('no','I-1','issue_date',d,'kind','일일','content','c','status','종결','photo','X'));
 assert public.she_theme_api(v,'import',jsonb_build_object('checks',jsonb_build_array(one),'issues',its))->>'code'='403','viewer import';
 r=public.she_theme_api(w,'import',jsonb_build_object('checks',jsonb_build_array(one,one||'{"no":"T-2","kind":"주간","theme":null}'),'issues',its));
 assert r->'checks'->>'added'='2' and r->'issues'->>'added'='1','import '||r::text;
 r=public.she_theme_api(w,'import',jsonb_build_object('checks',jsonb_build_array(one),'issues',its));assert r->'checks'->>'same'='1' and r->'issues'->>'same'='1','same '||r::text;
 r=public.she_theme_api(v,'list',jsonb_build_object('month',mon));i=(select (x->>'id')::uuid from jsonb_array_elements(r->'rows') x where x->>'no'='T-1');
 assert (r->'stats'->'checks'->0->>'teams')::integer>0 and jsonb_array_length(r->'issues')=1 and jsonb_array_length(r->'rows')=2,'stats';
 assert public.she_theme_api(w,'save',one||jsonb_build_object('id',i,'revision',1,'check_to',d,'inspector','점검','items','[{"t":9},{}]'::jsonb))->>'code'='200','edit imported';
 r=public.she_theme_api(w,'import',jsonb_build_object('checks',jsonb_build_array(one||'{"zone":"2F"}'),'issues','[]'::jsonb));assert r->'checks'->>'changed'='1','changed';
 assert (select items->0->>'t'='9' and zone='2F' from public.she_v24_theme_checks where id=i),'screen edit kept';
 begin perform public.she_theme_api(w,'import',jsonb_build_object('checks',jsonb_build_array(one||'{"no":"T-3"}',one||'{"no":"T-4","teams":5}'),'issues','[]'::jsonb));raise exception 'accepted' using errcode='XX000';exception when check_violation then null;end;
 assert not exists(select 1 from public.she_v24_theme_checks where no='T-3'),'all or nothing';
 -- 불량팀: stored, kept by a blank sheet cell or an older page, changed by a written one; item rows gain "w" only when written.
 r=public.she_theme_api(w,'import',jsonb_build_object('checks','[]'::jsonb,'issues',jsonb_build_array(its->0||'{"bad_team":"가팀"}')));assert r->'issues'->>'changed'='1','team added';
 r=public.she_theme_api(w,'import',jsonb_build_object('checks','[]'::jsonb,'issues',its));assert r->'issues'->>'same'='1','blank keeps the team';
 assert (select bad_team='가팀' from public.she_v24_theme_issues where no='I-1'),'team kept';
 assert public.she_theme_api(w,'issue_save',its->0||jsonb_build_object('id',(select id from public.she_v24_theme_issues where no='I-1'),'revision',2))->>'code'='200' and (select bad_team='가팀' from public.she_v24_theme_issues where no='I-1'),'older page keeps the team';
 assert public.she_theme_api(w,'issue_save',its->0||jsonb_build_object('id',(select id from public.she_v24_theme_issues where no='I-1'),'revision',3,'bad_team',''))->>'code'='200','clear team';
 assert (select bad_team='' from public.she_v24_theme_issues where no='I-1'),'cleared on screen';
 assert public.she_theme_items('[{"t":1,"w":" 가팀 "},{"w":""}]',2)='[{"t":1,"g":null,"b":null,"n":"","w":"가팀"},{"t":null,"g":null,"b":null,"n":""}]','item team';
 -- Weekly sheets: only with their own form, never in place of the daily one.
 assert public.she_theme_api(o,'form_add',jsonb_build_object('id',gen_random_uuid(),'forms','{"w2":{"title":"W","items":[{"text":"a"}]}}'::jsonb,'file_name','w.pptx','file_size',10))->>'code'='400','weekly keys start at w1';
 assert public.she_theme_api(o,'form_add',jsonb_build_object('id',gen_random_uuid(),'forms',form||'{"x":{"title":"W","items":[{"text":"a"}]}}','file_name','w.pptx','file_size',10))->>'code'='400','unknown key';
 assert public.she_theme_api(o,'form_add',jsonb_build_object('id',gen_random_uuid(),'forms',(form-'tue')||'{"w1":{"title":"W","items":[{"text":"a"}]}}','file_name','w.pptx','file_size',10))->>'code'='400','days are all or none';
 ph=gen_random_uuid();assert public.she_theme_api(o,'form_add',jsonb_build_object('id',ph,'forms','{"w1":{"title":"W","items":[{"text":"a"}]}}'::jsonb,'file_name','w.pptx','file_size',10))->>'code'='200','weekly form';
 assert jsonb_array_length(public.she_theme_api(v,'list','{"month":"2020-01"}')->'forms')=2,'newest daily and weekly listed';
 assert public.she_theme_api(w,'save',s||jsonb_build_object('request_id',gen_random_uuid(),'form_id',ph,'theme','mon'))->>'code'='400','day of a weekly form';
 r=public.she_theme_api(w,'save',s||jsonb_build_object('request_id',gen_random_uuid(),'form_id',ph,'theme','w1','items','[{"t":2,"g":1,"b":1,"n":"x","w":"나팀"}]'::jsonb));
 assert (select kind='주간' and theme='w1' and items->0->>'w'='나팀' from public.she_v24_theme_checks where id=(r->>'id')::uuid),'weekly sheet';
 r=public.she_theme_api(w,'delete',jsonb_build_object('id',r->>'id','revision',1));
 r=public.she_theme_api(w,'import',jsonb_build_object('checks',jsonb_build_array(one||jsonb_build_object('no','T-W','kind','주간','form_id',ph,'theme','w1','items','[{"t":2}]'::jsonb)),'issues','[]'::jsonb));assert r->'checks'->>'added'='1','weekly import';
 update public.she_v24_theme_checks set deleted_at=now() where no='T-W';
 r=public.she_theme_api(w,'issue_save',jsonb_build_object('request_id',gen_random_uuid(),'issue_date',d,'content','x','status','접수'));assert r->>'code'='200','issue';
 assert public.she_theme_api(v,'issue_delete',r)->>'code'='403' and public.she_theme_api(w,'issue_delete',r||'{"revision":9}')->>'code'='409' and public.she_theme_api(w,'issue_delete',r)->>'code'='200','issue delete';
 -- Sheet key: super admin only, one active key, import only, deleted rows stay deleted, revoked key refused.
 assert public.she_theme_api(w,'link_create',jsonb_build_object('key_hash',repeat('a',64)))->>'code'='403','link admin';
 assert public.she_theme_api(o,'link_create',jsonb_build_object('key_hash',repeat('a',64)))->>'code'='200' and public.she_theme_api(o,'link_create',jsonb_build_object('key_hash',repeat('b',64)))->>'code'='200','link';
 assert public.she_theme_sync(repeat('a',64),'context')->>'code'='401' and public.she_theme_sync(repeat('b',64),'context')->'form'->>'id'=f::text and public.she_theme_sync(repeat('b',64),'list','{"month":"2026-12"}')->>'code'='400','key scope';
 update public.she_v24_theme_checks set deleted_at=now() where no='T-2';
 r=public.she_theme_sync(repeat('b',64),'import',jsonb_build_object('checks',jsonb_build_array(one||'{"no":"T-2"}',one||'{"no":"T-5"}'),'issues',its,'problems','["p"]'::jsonb));assert r->'checks'->>'added'='1' and r->'checks'->>'same'='1','sync '||r::text;
 assert public.she_theme_api(o,'link_status')->'link'->'last_result'->'problems'->>0='p' and public.she_theme_api(v,'link_status')->>'code'='403','link status';
 assert public.she_theme_api(o,'link_revoke')->>'code'='200' and public.she_theme_sync(repeat('b',64),'import',jsonb_build_object('checks','[]'::jsonb,'issues','[]'::jsonb))->>'code'='401','revoked';
 r=(select jsonb_build_object('id',id) from public.she_v24_theme_issues where no like 'EHS불합리-%' limit 1);
 assert (select no~'^EHS불합리-[0-9]{6}-001$' from public.she_v24_theme_issues where id=(r->>'id')::uuid),'issue no';
end$$;
reset role;
do $$begin assert not has_table_privilege('anon','public.she_v24_theme_checks','select') and not has_function_privilege('authenticated','public.she_theme_api(uuid,text,jsonb)','execute'),'closed to browsers';end$$;
rollback;
\echo THEME_CHECKS_DB PASS

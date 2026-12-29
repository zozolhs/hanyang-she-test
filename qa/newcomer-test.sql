-- 신규자 신청과 퇴사 요청: 권한, 신청 제한, 연명부 등록, 중복 방지. qa/newcomer-lab.sh가 실행한다.
do $$
declare owner uuid:=(select id from public.she_v24_accounts where login_id='lab-super'); viewer uuid:=gen_random_uuid(); editor uuid:=gen_random_uuid(); nobody uuid:=gen_random_uuid();
 s text:=repeat('c',64); src text:=repeat('d',64); k text:='abcdefghijklmnopqrstuv'; k2 text:='ABCDEFGHIJKLMNOPQRSTUV'; r jsonb; before int; before_md5 text; ids uuid[]; q uuid:=gen_random_uuid(); one jsonb; two jsonb; existing record; i int; item jsonb; today text; src2 text;
begin
 insert into public.she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,pwd_iterations,role,status,permissions) values
  (viewer,'nc-viewer','열람','00112233445566778899aabbccddeeff',repeat('0',64),310000,'viewer_admin','approved','{"roster":true,"roster_write":true}'),
  (editor,'nc-editor','담당','00112233445566778899aabbccddeeff',repeat('0',64),310000,'admin','approved','{"roster":true,"roster_write":true}'),
  (nobody,'nc-nobody','교육','00112233445566778899aabbccddeeff',repeat('0',64),310000,'admin','approved','{"education":true,"education_write":true}');
 select count(*),md5(string_agg(uid||item_md5,',' order by uid)) into before,before_md5 from public.she_v24_roster_workers;
 one:='{"name":"가상하나","birth":"900101","gender":"남","blood":"A(+) 형","educationType":"수료","company":"시험업체","job":"배관공","educationBatch":"1차","educationStartDate":"2027-01-04","samsungStartDate":"","phone":"01000000001","phoneModel":"삼성","rehire":"X","experienceUnder1":"O","helmet":"흰색","vest":"L","shoes":"265","qualificationStatus":"","notes":""}';
 two:=one||'{"name":"가상 둘","birth":"010203"}';

 -- 권한: 연명부 권한이 없으면 볼 수 없고, 열람 관리자는 바꿀 수 없다.
 if public.she_newcomer_api(nobody,s,'list','{"kind":"join"}')->>'code'<>'403' then raise exception 'no roster permission must not read';end if;
 r:=public.she_newcomer_api(viewer,s,'list','{"kind":"join"}');
 if r->>'code'<>'200' or (r->>'writable')::boolean or r->'link'<>'null'::jsonb then raise exception 'viewer: %',r;end if;
 foreach item in array array['"approve"','"reject"','"link_create"','"link_revoke"']::jsonb[] loop
  if public.she_newcomer_api(viewer,s,item#>>'{}',jsonb_build_object('kind','join','key',k,'ids',jsonb_build_array(q)))->>'code'<>'403' then raise exception 'viewer may not %',item;end if;end loop;

 -- 주소가 없거나 틀리면 신청할 수 없다. 새 주소를 만들면 옛 주소는 닫힌다.
 if public.she_newcomer_public(k,'open',src,null,null)->>'code'<>'404' then raise exception 'no link yet';end if;
 perform public.she_newcomer_api(editor,s,'link_create',jsonb_build_object('key',k));
 if public.she_newcomer_public(k,'open',src,null,null)<>'{"code":200}'::jsonb then raise exception 'open answers only 200';end if;
 perform public.she_newcomer_api(editor,s,'link_create',jsonb_build_object('key',k2));
 if public.she_newcomer_public(k,'open',src,null,null)->>'code'<>'404' then raise exception 'old link must close';end if;

 -- 신청: 다시 보내도 한 번만 들어가고 연명부는 그대로다.
 r:=jsonb_build_object('kind','join','request_id',q,'company','시험업체','manager','담당','phone','01000000000','people',jsonb_build_array(one,two));
 if public.she_newcomer_public(k2,'submit',src,null,null,r)<>'{"code":200,"people":2}'::jsonb then raise exception 'submit';end if;
 if (public.she_newcomer_public(k2,'submit',src,null,null,r)->>'repeated')::boolean is not true then raise exception 'repeat';end if;
 if (select count(*) from public.she_v24_newcomer_people)<>2 then raise exception 'stored twice';end if;
 if (select md5(string_agg(uid||item_md5,',' order by uid)) from public.she_v24_roster_workers)<>before_md5 then raise exception 'submit changed the roster';end if;

 -- 등록: 연명부 맨 뒤에 추가되고 기존 사람은 그대로, 두 번 누르면 거절.
 select array_agg(id order by no) into ids from public.she_v24_newcomer_people;
 r:=public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',to_jsonb(ids)));
 if r<>'{"code":200,"count":2}'::jsonb then raise exception 'approve: %',r;end if;
 if (select count(*) from public.she_v24_roster_workers)<>before+2 or (select md5(string_agg(uid||item_md5,',' order by uid)) from public.she_v24_roster_workers where uid not like 'nc-%')<>before_md5 then raise exception 'existing workers changed';end if;
 select w.item into item from public.she_v24_roster_workers w where uid='nc-'||ids[1];
 if item->>'name'<>'가상하나' or item->>'educationBatch'<>'1차' or item->>'phone'<>'01000000001' or item ? 'helmet' or item ? 'rehire' or (select count(*) from jsonb_object_keys(item))<>33 then raise exception 'roster item: %',item;end if;
 if (select bad from public.she_v24_roster_list where uid='nc-'||ids[1]) is not null then raise exception 'row is not savable in the roster screen';end if;
 if (select array_agg(uid order by ord desc) from (select uid,ord from public.she_v24_roster_list order by ord desc limit 2) z)<>array['nc-'||ids[2],'nc-'||ids[1]] then raise exception 'order';end if;
 if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',to_jsonb(ids)))->>'code'<>'409' then raise exception 'approve twice';end if;

 -- 명단에 있는 사람과 중복 신청은 표시되고 등록되지 않는다. 신청 화면에는 알려 주지 않는다.
 q:=gen_random_uuid();
 r:=public.she_newcomer_public(k2,'submit',src,null,null,jsonb_build_object('kind','join','request_id',q,'company','시험업체','manager','담당','phone','01000000000','people',jsonb_build_array(one,one||'{"name":"가상셋"}',one||'{"name":"가상 셋"}')));
 if r<>'{"code":200,"people":3}'::jsonb then raise exception 'public answer leaks: %',r;end if;
 r:=public.she_newcomer_api(editor,s,'list','{"kind":"join"}');
 if (select string_agg(x->'match'->>'state',',' order by (x->>'no')::int) from jsonb_array_elements(r->'pending') x)<>'here,twice,twice' then raise exception 'flags: %',r->'pending';end if;
 select array_agg(id order by no) into ids from public.she_v24_newcomer_people where batch_id=q;
 if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[1])))->>'code'<>'409' then raise exception 'existing person';end if;
 if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[2],ids[3])))->>'code'<>'409' then raise exception 'same person twice';end if;
 if public.she_newcomer_api(editor,s,'reject',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[1]),'reason',' '))->>'code'<>'400' then raise exception 'reason needed';end if;
 if public.she_newcomer_api(editor,s,'reject',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[1],ids[3]),'reason','중복'))->>'code'<>'200' then raise exception 'reject';end if;
 if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[2])))->>'code'<>'200' then raise exception 'remaining one';end if;
 if (select count(*) from public.she_v24_roster_workers)<>before+3 then raise exception 'count after';end if;

 -- 퇴사 요청: 이름과 생년월일이 맞는 재직자만 승인되고, 퇴사일자와 이력만 바뀐다.
 today:=to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD');
 r:=public.she_v24_roster_commit_rows(owner,s,null,(select jsonb_agg(jsonb_build_object('kind','add','uid',x->>'uid','item',x)) from jsonb_array_elements(jsonb_build_array(
  one-'rehire'||'{"uid":"lv-1","name":"퇴사하나","workerNo":"26000001","company":"(주) 시험업체","notes":"그대로"}',
  one-'rehire'||'{"uid":"lv-2","name":"퇴사둘","workerNo":"26000002","company":"다른업체"}',
  one-'rehire'||'{"uid":"lv-3","name":"동명","workerNo":"26000003"}',one-'rehire'||'{"uid":"lv-4","name":"동명","workerNo":"26000004"}',
  one-'rehire'||'{"uid":"lv-5","name":"이미퇴사","resignDate":"2026-01-05"}',
  one-'rehire'||'{"uid":"lv-6","name":"재입사","resignDate":"2026-01-05","rehireDate":"2026-03-01","employmentHistory":[{"type":"rehire","previous":{},"next":{}}]}')) x),'{}');
 if r->>'status'<>'ok' then raise exception 'seed leave: %',r;end if;
 select md5(string_agg(uid||item_md5,',' order by uid)) into before_md5 from public.she_v24_roster_workers where uid<>all(array['lv-1','lv-2','lv-3','lv-6']);
 q:=gen_random_uuid();
 r:=public.she_newcomer_public(k2,'submit',src,null,null,jsonb_build_object('kind','leave','request_id',q,'company','시험업체','manager','담당','phone','01000000000','people',(select jsonb_agg(jsonb_build_object('name',v[1],'birth',v[2],'workerNo',v[3],'leaveDate',v[4],'phone','')) from (values
  (array['퇴사하나','900101','26000001','2026-12-01']),(array['퇴사둘','900101','26999999','2026-12-01']),(array['동명','900101','26000003','2026-12-01']),(array['동명 ','900101','','2026-12-01']),
  (array['이미퇴사','900101','','2026-12-01']),(array['재입사','900101','','2026-02-01']),(array['없는사람','900101','','2026-12-01']),(array['오타','900101','26000002','2026-12-01']),(array['퇴사둘','900101','','2026-12-02'])) t(v))));
 if r<>'{"code":200,"people":9}'::jsonb then raise exception 'leave answer: %',r;end if;
 r:=public.she_newcomer_api(editor,s,'list','{"kind":"leave"}');
 if (select string_agg(x->'match'->>'state',',' order by (x->>'no')::int) from jsonb_array_elements(r->'pending') x)<>'ok,twice,twice,many,resigned,before,none,name,twice' then raise exception 'leave states: %',(select string_agg(x->'match'->>'state',',' order by (x->>'no')::int) from jsonb_array_elements(r->'pending') x);end if;
 if (r->'waiting'->>'leave')::int<>9 or r->'pending'->0->'match' ? 'uid' then raise exception 'leave list: %',r->'waiting';end if;
 if public.she_newcomer_api(viewer,s,'approve',jsonb_build_object('kind','leave','ids',jsonb_build_array(q)))->>'code'<>'403' then raise exception 'viewer leave';end if;
 select array_agg(id order by no) into ids from public.she_v24_newcomer_people where batch_id=q;
 foreach i in array array[2,3,4,5,6,7,8] loop
  if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','leave','ids',jsonb_build_array(ids[1],ids[i])))->>'code'<>'409' then raise exception 'must refuse %',i;end if;end loop;
 if public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','join','ids',jsonb_build_array(ids[1])))->>'code'<>'409' then raise exception 'leave request as newcomer';end if;
 if public.she_newcomer_api(editor,s,'reject',jsonb_build_object('kind','leave','ids',jsonb_build_array(ids[4],ids[9]),'reason','중복'))->>'code'<>'200' then raise exception 'reject leave';end if;
 update public.she_v24_newcomer_people set data=data||'{"leaveDate":"2026-12-05"}' where id=ids[6];
 select string_agg(x->'match'->>'state',',' order by (x->>'no')::int) into src2 from jsonb_array_elements(public.she_newcomer_api(editor,s,'list','{"kind":"leave"}')->'pending') x;
 if src2<>'ok,number,ok,resigned,ok,none,name' then raise exception 'leave states 2: %',src2;end if;
 update public.she_v24_newcomer_people set data=data||'{"workerNo":""}' where id=ids[2];
 if public.she_newcomer_leave(ids[2],(select data from public.she_v24_newcomer_people where id=ids[2]),(select person_key from public.she_v24_newcomer_people where id=ids[2]),'시험업체')->>'state'<>'company' then raise exception 'other company';end if;
 if public.she_newcomer_leave(ids[1],jsonb_build_object('workerNo','','leaveDate','2099-01-01'),(select person_key from public.she_v24_newcomer_people where id=ids[1]),'시험업체')->>'state'<>'early' then raise exception 'future';end if;
 r:=public.she_newcomer_api(editor,s,'approve',jsonb_build_object('kind','leave','ids',jsonb_build_array(ids[1],ids[2],ids[3],ids[6])));
 if r<>'{"code":200,"count":4}'::jsonb then raise exception 'approve leave: %',r;end if;
 select w.item into item from public.she_v24_roster_workers w where uid='lv-1';
 if item-'resignDate'-'employmentHistory'<>one-'rehire'||'{"uid":"lv-1","name":"퇴사하나","workerNo":"26000001","company":"(주) 시험업체","notes":"그대로"}' or item->>'resignDate'<>'2026-12-01'
  or item->'employmentHistory'<>jsonb_build_array(jsonb_build_object('type','resign','source','manual','field','resignDate','recordedOn',today,'previous',jsonb_build_object('company','(주) 시험업체','process','','job','배관공','resignDate','','rehireDate',''),
   'next',jsonb_build_object('company','(주) 시험업체','process','','job','배관공','resignDate','2026-12-01','rehireDate',''))) then raise exception 'leave item: %',item;end if;
 if (select jsonb_array_length(w.item->'employmentHistory') from public.she_v24_roster_workers w where uid='lv-6')<>2 or not (select resigned_always from public.she_v24_roster_list where uid='lv-6') then raise exception 'history kept';end if;
 if (select w.item ? 'employmentHistory' from public.she_v24_roster_workers w where uid='lv-4') or exists(select 1 from public.she_v24_roster_list where uid like 'lv-%' and bad is not null) then raise exception 'other rows';end if;
 if (select md5(string_agg(uid||item_md5,',' order by uid)) from public.she_v24_roster_workers where uid<>all(array['lv-1','lv-2','lv-3','lv-6']))<>before_md5 then raise exception 'leave changed other workers';end if;
 if public.she_newcomer_api(editor,s,'reject',jsonb_build_object('kind','leave','ids',jsonb_build_array(ids[5],ids[7],ids[8]),'reason','확인'))->>'code'<>'200' then raise exception 'reject rest';end if;
 before:=before+6;

 -- 한 곳에서 1시간 30번까지. 다른 곳은 영향이 없다.
 for i in 1..27 loop perform public.she_newcomer_public(k2,'submit',src,null,null,jsonb_build_object('kind','join','request_id',gen_random_uuid(),'company','가','manager','나','phone','0310000000','people',jsonb_build_array(one)));end loop;
 r:=jsonb_build_object('kind','join','request_id',gen_random_uuid(),'company','가','manager','나','phone','0310000000','people',jsonb_build_array(one));
 if public.she_newcomer_public(k2,'submit',src,null,null,r)->>'code'<>'429' then raise exception 'rate limit';end if;
 if public.she_newcomer_public(k2,'submit',repeat('e',64),null,null,r)->>'code'<>'200' then raise exception 'other source';end if;

 -- 90일이 지난 처리 기록만 지워지고 등록 대기와 연명부는 남는다.
 update public.she_v24_newcomer_people set decided_at=now()-interval '91 days' where status<>'pending';
 update public.she_v24_newcomer_batches set created_at=now()-interval '92 days';
 r:=public.she_newcomer_api(owner,s,'list','{"kind":"join"}');
 if r->'done'<>'[]'::jsonb or jsonb_array_length(r->'pending')<>28 or (select count(*) from public.she_v24_roster_workers)<>before+3 or (select count(*) from public.she_v24_newcomer_batches)<>28 then raise exception 'purge';end if;

 -- 신청 그만 받기
 perform public.she_newcomer_api(editor,s,'link_revoke');
 if public.she_newcomer_public(k2,'submit',repeat('e',64),null,null,r)->>'code'<>'404' then raise exception 'closed link';end if;
 raise notice 'NEWCOMER_DB PASS';
end $$;

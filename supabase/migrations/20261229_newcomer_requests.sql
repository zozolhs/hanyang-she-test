-- 신규자 신청과 퇴사 요청 (2026-12-29). 업체가 업체 계정으로 신청을 넣고, 담당자가 확인하면 연명부에 반영된다.
-- * kind: join = 신규자 신청(연명부에 추가), leave = 퇴사 요청(연명부의 그 사람에게 퇴사일자와 이력을 넣음).
-- * 새 표 5개와 함수 5개만 만든다. 기존 표와 함수는 바꾸지 않는다.
-- * 업체 계정은 EHS 계정(she_v24_accounts)과 다른 표에 있어 EHS에는 로그인할 수 없다. 할 수 있는 일은 신청 넣기와 자기 업체가 넣은
--   신청의 이름·결과·반려 사유 보기뿐이다. 연명부나 다른 업체의 신청을 읽는 길은 없고, 명단에 이미 있는지도 알려 주지 않는다.
-- * 업체 계정 하나에 로그인은 한 곳만 된다(로그인 값이 업체마다 한 칸). 비밀번호는 서버가 만들고 해시만 남긴다.
-- * 연명부 추가는 연명부 화면과 같은 저장 함수(she_v24_roster_commit_rows)를 쓴다. 신규자 등록은 이미 있는 사람을 덮어쓰지 않고,
--   퇴사 승인은 퇴사일자와 입퇴사 이력만 바꾼다.
-- * 처리한 신청은 90일 뒤 지운다.
-- Rollback: supabase/rollback/20261229_newcomer_requests_rollback.sql
-- 업체 이름 비교: (주)·㈜·주식회사, 띄어쓰기, 대소문자는 같은 것으로 본다.
create function public.she_newcomer_firm(p text) returns text language sql immutable security invoker set search_path='' as $$
 select regexp_replace(lower(normalize(coalesce(p,''),nfkc)),'\(주\)|주식회사|\s','','g')
$$;

create table public.she_v24_newcomer_settings(
 one boolean primary key default true check(one),
 accepting boolean not null default true
);
insert into public.she_v24_newcomer_settings default values;
create table public.she_v24_newcomer_vendors(
 id uuid primary key default gen_random_uuid(),
 company text not null check(length(company) between 1 and 60),
 -- 로그인 아이디로 쓰는 업체명 (she_newcomer_firm)
 firm text not null unique check(firm<>''),
 pwd_salt text not null check(pwd_salt ~ '^[0-9a-f]{32}$'),
 pwd_hash text not null check(pwd_hash ~ '^[0-9a-f]{64}$'),
 pwd_iterations integer not null check(pwd_iterations>=310000),
 active boolean not null default true,
 session_id uuid,
 session_hash text unique check(session_hash ~ '^[0-9a-f]{64}$'),
 session_until timestamptz,
 last_login_at timestamptz,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 check((session_hash is null)=(session_id is null) and (session_hash is null)=(session_until is null)),
 check(active or session_hash is null)
);
-- 로그인 시도 기록. 업체명과 접속 주소는 되돌릴 수 없게 바꾼 값이고 1시간 뒤 지운다.
create table public.she_v24_newcomer_tries(bucket text not null,at timestamptz not null default now());
create index she_newcomer_tries_bucket on public.she_v24_newcomer_tries(bucket,at);
create index she_newcomer_tries_at on public.she_v24_newcomer_tries(at);
create table public.she_v24_newcomer_batches(
 id uuid primary key,
 vendor_id uuid not null references public.she_v24_newcomer_vendors(id),
 kind text not null check(kind in('join','leave')),
 company text not null check(length(company) between 1 and 60),
 manager text not null check(length(manager) between 1 and 40),
 phone text not null check(phone ~ '^0[0-9]{8,10}$'),
 people_count integer not null check(people_count between 1 and 200),
 created_at timestamptz not null default now()
);
create index she_newcomer_batches_vendor on public.she_v24_newcomer_batches(vendor_id,created_at);
create table public.she_v24_newcomer_people(
 id uuid primary key default gen_random_uuid(),
 batch_id uuid not null references public.she_v24_newcomer_batches(id) on delete cascade,
 no integer not null check(no between 1 and 200),
 data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<6000 and data->>'name'<>'' and data->>'birth' ~ '^[0-9]{6}$'),
 -- 연명부와 같은 규칙의 이름|생년월일 (she_v24_roster_list.person_key)
 person_key text collate "C" not null,
 status text not null default 'pending' check(status in('pending','approved','rejected')),
 reason text not null default '' check(length(reason)<=200),
 decided_by uuid,
 decided_at timestamptz,
 unique(batch_id,no),
 check((status='pending')=(decided_at is null))
);
create index she_newcomer_people_pending on public.she_v24_newcomer_people(person_key) where status='pending';
create index she_newcomer_people_decided on public.she_v24_newcomer_people(decided_at) where status<>'pending';

create function public.she_newcomer_purge() returns void language sql security invoker set search_path='' as $$
 delete from public.she_v24_newcomer_people where status<>'pending' and decided_at<now()-interval '90 days';
 delete from public.she_v24_newcomer_batches b where b.created_at<now()-interval '1 day' and not exists(select 1 from public.she_v24_newcomer_people p where p.batch_id=b.id);
$$;

-- 퇴사 요청 한 건이 연명부의 누구인지 찾고, 그대로 반영해도 되는지 본다. 이름과 생년월일이 맞아야 하고,
-- 같은 사람이 여러 줄이면 근로번호로 가린다. state가 ok, number, company일 때만 승인할 수 있다.
create function public.she_newcomer_leave(p_id uuid,p_data jsonb,p_key text,p_company text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare v_no text; v_today date:=(now() at time zone 'Asia/Seoul')::date; v_leave date:=(p_data->>'leaveDate')::date; n integer; w record; st text; rehire date;
begin
 v_no:=(she_v24_internal.roster_derive(jsonb_build_object('uid','-','workerNo',p_data->>'workerNo'))).number_key;
 select count(*) into n from public.she_v24_roster_list where person_key<>'' and person_key=p_key;
 if n=0 then
  select l.uid,l.company,l.job,l.e_number no into w from public.she_v24_roster_list l where v_no<>'' and l.number_key=v_no limit 1;
  if not found then return jsonb_build_object('state','none');end if;
  return jsonb_build_object('state','name','company',w.company,'job',w.job,'workerNo',w.no);
 end if;
 if n>1 and (select count(*) from public.she_v24_roster_list where person_key=p_key and number_key=v_no and v_no<>'')<>1 then return jsonb_build_object('state','many');end if;
 select l.uid,l.company,l.job,l.e_number no,l.number_key,l.resigned_always or coalesce(l.rehire_after>v_today,false) resigned,r.item->>'resignDate' resign,r.item->>'rehireDate' back into w
 from public.she_v24_roster_list l join public.she_v24_roster_workers r on r.uid=l.uid where l.person_key=p_key and (n=1 or l.number_key=v_no);
 rehire:=she_v24_internal.js_date(she_v24_internal.js_trim(coalesce(w.back,'')));
 st:=case when w.resigned then 'resigned'
  when v_leave>v_today then 'early'
  when rehire is not null and v_leave<=rehire then 'before'
  when exists(select 1 from public.she_v24_newcomer_people o join public.she_v24_newcomer_batches b on b.id=o.batch_id where b.kind='leave' and o.status='pending' and o.person_key=p_key and o.id<>p_id) then 'twice'
  when v_no<>'' and w.number_key<>'' and v_no<>w.number_key then 'number'
  when public.she_newcomer_firm(w.company)<>public.she_newcomer_firm(p_company) then 'company'
  else 'ok' end;
 return jsonb_build_object('state',st,'uid',w.uid,'company',w.company,'job',w.job,'workerNo',w.no,'resignDate',coalesce(w.resign,''),'rehireDate',coalesce(w.back,''));
end $$;

-- 업체 화면. p_session은 업체 로그인 값의 해시, p_source는 접속 주소를 되돌릴 수 없게 바꾼 값이다.
create function public.she_newcomer_public(p_session text,p_action text,p_source text,p_ip text,p_country text,p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v public.she_v24_newcomer_vendors%rowtype; v_id uuid; v_old public.she_v24_newcomer_batches%rowtype; n integer; k text; r jsonb;
begin
 if public.she_v24_network_denial(null,p_ip,p_country) is not null then return jsonb_build_object('code',403);end if;
 if not exists(select 1 from public.she_v24_newcomer_settings where accepting) then return jsonb_build_object('code',404);end if;

 -- 로그인 1: 비밀번호를 맞춰 보기 전에 횟수부터 센다. 없는 업체도 똑같이 세고 똑같이 답한다.
 if p_action='login_start' then
  k:='n:'||md5(public.she_newcomer_firm(p_data->>'company'));
  perform pg_advisory_xact_lock(hashtextextended('she_newcomer_login',0));
  delete from public.she_v24_newcomer_tries where at<now()-interval '1 hour';
  if (select count(*) from public.she_v24_newcomer_tries where bucket=k and at>now()-interval '10 minutes')>=10
   or (select count(*) from public.she_v24_newcomer_tries where bucket='s:'||p_source and at>now()-interval '10 minutes')>=30 then return jsonb_build_object('code',429);end if;
  insert into public.she_v24_newcomer_tries(bucket) values(k),('s:'||p_source);
  select * into v from public.she_v24_newcomer_vendors where firm=public.she_newcomer_firm(p_data->>'company');
  return jsonb_build_object('code',200,'vendor',case when v.id is not null then jsonb_build_object('id',v.id,'salt',v.pwd_salt,'hash',v.pwd_hash,'iterations',v.pwd_iterations) end);
 -- 로그인 2: 비밀번호가 맞은 뒤에만 부른다. 이미 로그인한 곳이 있으면 그 로그인을 지목해야 바꿀 수 있다.
 elsif p_action='login_finish' then
  select * into v from public.she_v24_newcomer_vendors where id=(p_data->>'id')::uuid for update;
  if not found or v.pwd_hash is distinct from p_data->>'hash' then return jsonb_build_object('code',401);end if;
  if not v.active then return jsonb_build_object('code',409);end if;
  if v.session_until>now() and v.session_id is distinct from (p_data->>'replace')::uuid then return jsonb_build_object('code',200,'duplicate',v.session_id);end if;
  update public.she_v24_newcomer_vendors set session_id=gen_random_uuid(),session_hash=p_session,session_until=now()+interval '30 days',last_login_at=now() where id=v.id;
  return jsonb_build_object('code',200,'company',v.company);
 elsif p_action='logout' then
  update public.she_v24_newcomer_vendors set session_id=null,session_hash=null,session_until=null where session_hash=p_session;
  return jsonb_build_object('code',200);
 end if;

 select * into v from public.she_v24_newcomer_vendors where session_hash=p_session and session_until>now() and active for share;
 if not found then return jsonb_build_object('code',401);end if;
 if p_action='open' then return jsonb_build_object('code',200,'company',v.company);end if;
 -- 자기 업체가 넣은 신청. 생년월일, 연락처, 처리한 사람은 돌려주지 않는다.
 if p_action='mine' then
  perform public.she_newcomer_purge();
  select coalesce(jsonb_agg(q.x order by q.at desc),'[]'::jsonb) into r from (
   select b.created_at at,jsonb_build_object('no',upper(left(b.id::text,8)),'kind',b.kind,'created_at',b.created_at,
    'people',(select jsonb_agg(jsonb_build_object('name',p.data->>'name','status',p.status,'reason',p.reason) order by p.no) from public.she_v24_newcomer_people p where p.batch_id=b.id)) x
   from public.she_v24_newcomer_batches b where b.vendor_id=v.id and exists(select 1 from public.she_v24_newcomer_people p where p.batch_id=b.id) order by b.created_at desc limit 50) q;
  return jsonb_build_object('code',200,'batches',r);
 end if;
 if p_action<>'submit' or jsonb_typeof(p_data->'people') is distinct from 'array' then return jsonb_build_object('code',400);end if;
 v_id:=(p_data->>'request_id')::uuid;n:=jsonb_array_length(p_data->'people');
 if v_id is null or n not between 1 and 200 or coalesce(p_data->>'kind','') not in('join','leave') then return jsonb_build_object('code',400);end if;
 perform pg_advisory_xact_lock(hashtextextended('she_newcomer_submit',0));
 -- 응답을 못 받아 다시 보낸 같은 신청은 한 번만 들어간다.
 select * into v_old from public.she_v24_newcomer_batches where id=v_id;
 if found then
  if v_old.vendor_id<>v.id then return jsonb_build_object('code',400);end if;
  return jsonb_build_object('code',200,'people',v_old.people_count,'repeated',true);
 end if;
 if (select count(*) from public.she_v24_newcomer_batches where vendor_id=v.id and created_at>now()-interval '1 hour')>=30
  or (select count(*) from public.she_v24_newcomer_people where status='pending')+n>3000 then return jsonb_build_object('code',429);end if;
 insert into public.she_v24_newcomer_batches(id,vendor_id,kind,company,manager,phone,people_count)
 values(v_id,v.id,p_data->>'kind',v.company,p_data->>'manager',p_data->>'phone',n);
 insert into public.she_v24_newcomer_people(batch_id,no,data,person_key)
 select v_id,x.ord,x.value,(she_v24_internal.roster_derive(jsonb_build_object('uid','-','name',x.value->>'name','birth',x.value->>'birth'))).person_key
 from jsonb_array_elements(p_data->'people') with ordinality x(value,ord);
 return jsonb_build_object('code',200,'people',n);
end $$;

-- 담당자 화면. 보기는 연명부 권한, 등록·반려·업체 계정 관리는 연명부 수정 권한.
create function public.she_newcomer_api(p_actor uuid,p_session text,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.she_v24_accounts%rowtype; can_w boolean; v jsonb; w jsonb; ids uuid[]; ops jsonb; res jsonb; n integer; blank jsonb; v_kind text:=p_data->>'kind'; v_day text:=to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD');
begin
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or a.status<>'approved' or not(a.role='super_admin' or (a.role in('admin','viewer_admin') and coalesce(a.permissions->'roster'='true'::jsonb,false))) then return jsonb_build_object('code',403);end if;
 can_w:=a.role='super_admin' or (a.role='admin' and coalesce(a.permissions->'roster_write'='true'::jsonb,false));

 if p_action in('list','approve','reject') and coalesce(v_kind,'') not in('join','leave') then return jsonb_build_object('code',400);end if;
 if p_action='list' then
  perform public.she_newcomer_purge();
  select coalesce(jsonb_agg(q.x order by q.at,q.batch_id,q.no),'[]'::jsonb) into v from (
   select b.created_at at,p.batch_id,p.no,jsonb_build_object('id',p.id,'batch',p.batch_id,'no',p.no,'data',p.data,'company',b.company,'manager',b.manager,'phone',b.phone,'created_at',b.created_at,
    'match',case when b.kind='leave' then public.she_newcomer_leave(p.id,p.data,p.person_key,b.company)-'uid' else jsonb_build_object('state',case
     when exists(select 1 from public.she_v24_roster_list l where l.person_key<>'' and l.person_key=p.person_key) then 'here'
     when exists(select 1 from public.she_v24_newcomer_people o join public.she_v24_newcomer_batches c on c.id=o.batch_id where c.kind='join' and o.status='pending' and o.person_key=p.person_key and o.id<>p.id) then 'twice'
     when public.she_newcomer_firm(p.data->>'company')<>public.she_newcomer_firm(b.company) then 'company'
     else 'ok' end) end) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.status='pending' and b.kind=v_kind order by b.created_at,p.batch_id,p.no limit 1000) q;
  select coalesce(jsonb_agg(q.x order by q.at desc,q.no),'[]'::jsonb) into w from (
   select p.decided_at at,p.no,jsonb_build_object('id',p.id,'no',p.no,'data',p.data,'company',b.company,'manager',b.manager,'phone',b.phone,'created_at',b.created_at,
    'status',p.status,'reason',p.reason,'decided_at',p.decided_at,'decided_by',coalesce(d.display_name,'')) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id left join public.she_v24_accounts d on d.id=p.decided_by
   where p.status<>'pending' and b.kind=v_kind order by p.decided_at desc,p.no limit 500) q;
  return jsonb_build_object('code',200,'writable',can_w,'pending',v,'done',w,'waiting',(select jsonb_build_object('join',count(*) filter(where b.kind='join'),'leave',count(*) filter(where b.kind='leave')) from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.status='pending'));
 end if;
 if not can_w then return jsonb_build_object('code',403);end if;

 if p_action='vendors' then
  -- 연명부에 재직자가 있는데 계정이 없는 업체도 함께 준다.
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'company',company,'active',active,'last_login_at',last_login_at,'signed_in',coalesce(session_until>now(),false)) order by active desc,company),'[]'::jsonb) into v from public.she_v24_newcomer_vendors;
  select coalesce(jsonb_agg(jsonb_build_object('company',q.company,'people',q.n) order by q.n desc,q.company),'[]'::jsonb) into w from (
   select mode() within group(order by btrim(l.company)) company,count(*) n from public.she_v24_roster_list l where not l.resigned_always and length(btrim(l.company)) between 1 and 60
    and public.she_newcomer_firm(l.company)<>'' and not exists(select 1 from public.she_v24_newcomer_vendors x where x.firm=public.she_newcomer_firm(l.company)) group by public.she_newcomer_firm(l.company)) q;
  return jsonb_build_object('code',200,'accepting',(select accepting from public.she_v24_newcomer_settings),'vendors',v,'missing',w);
 elsif p_action='vendor_create' then
  if public.she_newcomer_firm(p_data->>'company')='' or length(btrim(p_data->>'company'))>60 then return jsonb_build_object('code',400,'error','업체명을 60자 안으로 적어 주세요.');end if;
  if (select count(*) from public.she_v24_newcomer_vendors)>=500 then return jsonb_build_object('code',409,'error','업체 계정은 500개까지 만들 수 있습니다.');end if;
  insert into public.she_v24_newcomer_vendors(company,firm,pwd_salt,pwd_hash,pwd_iterations,created_by,updated_by)
  values(btrim(p_data->>'company'),public.she_newcomer_firm(p_data->>'company'),p_data->>'salt',p_data->>'hash',(p_data->>'iterations')::integer,p_actor,p_actor) on conflict(firm) do nothing;
  if not found then return jsonb_build_object('code',409,'error','이미 계정이 있는 업체입니다.');end if;
  return jsonb_build_object('code',200,'company',btrim(p_data->>'company'));
 elsif p_action in('vendor_reset','vendor_close','vendor_reopen') then
  -- 어느 쪽이든 지금 로그인한 기기는 바로 로그아웃된다.
  update public.she_v24_newcomer_vendors x set session_id=null,session_hash=null,session_until=null,updated_by=p_actor,updated_at=now(),
   active=case p_action when 'vendor_close' then false when 'vendor_reopen' then true else x.active end,
   pwd_salt=case when p_action='vendor_reset' then p_data->>'salt' else x.pwd_salt end,pwd_hash=case when p_action='vendor_reset' then p_data->>'hash' else x.pwd_hash end,
   pwd_iterations=case when p_action='vendor_reset' then (p_data->>'iterations')::integer else x.pwd_iterations end
  where x.id=(p_data->>'id')::uuid returning jsonb_build_object('code',200,'company',x.company) into v;
  return coalesce(v,jsonb_build_object('code',409,'error','없는 업체 계정입니다. 새로고침해 주세요.'));
 elsif p_action in('accept_on','accept_off') then
  update public.she_v24_newcomer_settings set accepting=(p_action='accept_on');
  return jsonb_build_object('code',200);
 elsif p_action not in('approve','reject') then return jsonb_build_object('code',400);end if;

 if jsonb_typeof(p_data->'ids') is distinct from 'array' then return jsonb_build_object('code',400);end if;
 select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(p_data->'ids') x;
 n:=coalesce(cardinality(ids),0);
 if n not between 1 and 200 then return jsonb_build_object('code',400);end if;
 -- 두 담당자가 동시에 처리해도 한 번만 되도록 먼저 연명부, 그다음 신청을 잠근다.
 if p_action='approve' then perform 1 from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;end if;
 perform 1 from public.she_v24_newcomer_people where id=any(ids) and status='pending' order by id for update;
 if (select count(*) from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.id=any(ids) and p.status='pending' and b.kind=v_kind)<>n then
  return jsonb_build_object('code',409,'error','이미 처리된 신청이 있습니다. 새로고침한 뒤 다시 해 주세요.');end if;

 if p_action='reject' then
  if length(coalesce(btrim(p_data->>'reason'),'')) not between 1 and 200 then return jsonb_build_object('code',400,'error','사유를 200자 안으로 적어 주세요.');end if;
  update public.she_v24_newcomer_people set status='rejected',reason=btrim(p_data->>'reason'),decided_by=p_actor,decided_at=now() where id=any(ids);
  return jsonb_build_object('code',200,'count',n);
 end if;

 if v_kind='join' then
 if exists(select 1 from public.she_v24_newcomer_people p join public.she_v24_roster_list l on l.person_key=p.person_key where p.id=any(ids) and p.person_key<>'') then
  return jsonb_build_object('code',409,'error','명단에 이미 있는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 등록해 주세요.');end if;
 if (select count(distinct person_key) from public.she_v24_newcomer_people where id=any(ids))<>n then
  return jsonb_build_object('code',409,'error','같은 사람이 두 번 선택되었습니다. 한 건만 등록하고 나머지는 반려해 주세요.');end if;
 select jsonb_object_agg(k,'') into blank from unnest(array['workerNo','name','birth','gender','blood','educationType','process','company','job','educationBatch','educationStartDate','samsungStartDate','phone','phoneModel',
  'eduCommon','eduCommonSupervisor','eduCommonOther','edu13ho','edu38ho','eduMsds','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed','eduRegular','rehireDate','resignDate','experienceUnder1','qualificationStatus','notes','employeeId']) k;
 -- uid가 nc-로 시작하는 사람은 이 화면으로 들어온 사람이다. 재입사여부와 안전용품은 연명부에 칸이 없어 신청 기록에만 남는다.
 select jsonb_agg(jsonb_build_object('kind','add','uid','nc-'||p.id,'item',blank||(p.data-array['rehire','helmet','vest','shoes'])||jsonb_build_object('uid','nc-'||p.id)) order by b.created_at,p.batch_id,p.no)
 into ops from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.id=any(ids);
 else
  -- 연명부 화면에서 퇴사일자를 직접 적을 때와 같은 이력을 남긴다 (rosterManualEmploymentPlan). 나머지 칸은 그대로 둔다.
  with m as materialized (select p.data->>'leaveDate' leave,public.she_newcomer_leave(p.id,p.data,p.person_key,b.company) x from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.id=any(ids)),
  s as (select m.leave,m.x,r.uid,r.valid_from,r.item,jsonb_build_object('company',coalesce(r.item->>'company',''),'process',coalesce(r.item->>'process',''),'job',coalesce(r.item->>'job',''),
    'resignDate',btrim(coalesce(r.item->>'resignDate','')),'rehireDate',btrim(coalesce(r.item->>'rehireDate',''))) old
   from m left join public.she_v24_roster_workers r on r.uid=m.x->>'uid')
  select case when bool_and(s.uid is not null and s.x->>'state' in('ok','number','company')) then jsonb_agg(jsonb_build_object('kind','replace','uid',s.uid,'at',to_jsonb(s.valid_from),'item',s.item||jsonb_build_object('resignDate',s.leave,
    'employmentHistory',case when jsonb_typeof(s.item->'employmentHistory')='array' then s.item->'employmentHistory' else '[]'::jsonb end||jsonb_build_object('type','resign','source','manual','field','resignDate','recordedOn',v_day,'previous',s.old,'next',s.old||jsonb_build_object('resignDate',s.leave))))) end
  into ops from s;
  if ops is null then return jsonb_build_object('code',409,'error','지금은 퇴사 처리할 수 없는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 다시 해 주세요.');end if;
 end if;
 res:=public.she_v24_roster_commit_rows(p_actor,p_session,null,ops,jsonb_build_object('updatedBy',a.display_name,'updatedAt',to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
 if res->>'status'='bad_row' then return jsonb_build_object('code',409,'error','연명부 '||(res->>'no')||'번째 사람'||(res->>'reason')||'. 연명부에서 먼저 고쳐 주세요.');end if;
 if res->>'status'='limit' then return jsonb_build_object('code',409,'error','연명부 최대 인원을 넘습니다.');end if;
 if res->>'status' is distinct from 'ok' then return jsonb_build_object('code',409,'error','연명부에 반영하지 못했습니다. 새로고침한 뒤 다시 해 주세요.');end if;
 update public.she_v24_newcomer_people set status='approved',decided_by=p_actor,decided_at=now() where id=any(ids);
 return jsonb_build_object('code',200,'count',n);
end $$;

alter table public.she_v24_newcomer_settings enable row level security;
alter table public.she_v24_newcomer_vendors enable row level security;
alter table public.she_v24_newcomer_tries enable row level security;
alter table public.she_v24_newcomer_batches enable row level security;
alter table public.she_v24_newcomer_people enable row level security;
revoke all on public.she_v24_newcomer_settings,public.she_v24_newcomer_vendors,public.she_v24_newcomer_tries,public.she_v24_newcomer_batches,public.she_v24_newcomer_people from public,anon,authenticated;
grant select,insert,update,delete on public.she_v24_newcomer_settings,public.she_v24_newcomer_vendors,public.she_v24_newcomer_tries,public.she_v24_newcomer_batches,public.she_v24_newcomer_people to service_role;
revoke all on function public.she_newcomer_firm(text),public.she_newcomer_purge(),public.she_newcomer_leave(uuid,jsonb,text,text),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.she_newcomer_firm(text),public.she_newcomer_purge(),public.she_newcomer_leave(uuid,jsonb,text,text),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) to service_role;

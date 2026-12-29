-- 신규자 신청과 퇴사 요청 (2026-12-29). 업체가 로그인 없이 신청을 넣고, 담당자가 확인하면 연명부에 반영된다.
-- * kind: join = 신규자 신청(연명부에 추가), leave = 퇴사 요청(연명부의 그 사람에게 퇴사일자와 이력을 넣음).
-- * 새 표 3개와 함수 4개만 만든다. 기존 표와 함수는 바꾸지 않는다.
-- * 신청 화면은 넣기만 할 수 있다. 연명부나 다른 신청을 읽는 길은 없고, 명단에 이미 있는지도 알려 주지 않는다.
-- * 연명부 추가는 연명부 화면과 같은 저장 함수(she_v24_roster_commit_rows)를 쓴다. 신규자 등록은 이미 있는 사람을 덮어쓰지 않고,
--   퇴사 승인은 퇴사일자와 입퇴사 이력만 바꾼다.
-- * 처리한 신청은 90일 뒤 지운다.
-- Rollback: supabase/rollback/20261229_newcomer_requests_rollback.sql
create table public.she_v24_newcomer_links(
 id uuid primary key default gen_random_uuid(),
 -- 업체에 나눠 주는 주소의 일부라 다시 보여 줄 수 있게 그대로 둔다. 이 값으로는 신청을 넣을 수만 있다.
 key text not null unique check(key ~ '^[A-Za-z0-9_-]{22}$'),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 revoked_by uuid,
 revoked_at timestamptz
);
create unique index she_newcomer_one_link on public.she_v24_newcomer_links((true)) where revoked_at is null;
create table public.she_v24_newcomer_batches(
 id uuid primary key,
 link_id uuid not null references public.she_v24_newcomer_links(id),
 kind text not null check(kind in('join','leave')),
 company text not null check(length(company) between 1 and 60),
 manager text not null check(length(manager) between 1 and 40),
 phone text not null check(phone ~ '^0[0-9]{8,10}$'),
 people_count integer not null check(people_count between 1 and 200),
 source text not null check(length(source)=64),
 created_at timestamptz not null default now()
);
create index she_newcomer_batches_source on public.she_v24_newcomer_batches(source,created_at);
create index she_newcomer_batches_link on public.she_v24_newcomer_batches(link_id);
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
  when regexp_replace(lower(normalize(w.company,nfkc)),'\(주\)|주식회사|\s','','g')<>regexp_replace(lower(normalize(p_company,nfkc)),'\(주\)|주식회사|\s','','g') then 'company'
  else 'ok' end;
 return jsonb_build_object('state',st,'uid',w.uid,'company',w.company,'job',w.job,'workerNo',w.no,'resignDate',coalesce(w.resign,''),'rehireDate',coalesce(w.back,''));
end $$;

-- 로그인 없는 신청 화면. p_source는 접속 주소를 되돌릴 수 없게 바꾼 값이다.
create function public.she_newcomer_public(p_key text,p_action text,p_source text,p_ip text,p_country text,p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v_link uuid; v_id uuid; v_old public.she_v24_newcomer_batches%rowtype; n integer;
begin
 if public.she_v24_network_denial(null,p_ip,p_country) is not null then return jsonb_build_object('code',403);end if;
 select id into v_link from public.she_v24_newcomer_links where key=p_key and revoked_at is null for share;
 if not found then return jsonb_build_object('code',404);end if;
 if p_action='open' then return jsonb_build_object('code',200);end if;
 if p_action<>'submit' or jsonb_typeof(p_data->'people') is distinct from 'array' then return jsonb_build_object('code',400);end if;
 v_id:=(p_data->>'request_id')::uuid;n:=jsonb_array_length(p_data->'people');
 if v_id is null or n not between 1 and 200 or coalesce(p_data->>'kind','') not in('join','leave') then return jsonb_build_object('code',400);end if;
 perform pg_advisory_xact_lock(hashtextextended('she_newcomer_submit',0));
 -- 응답을 못 받아 다시 보낸 같은 신청은 한 번만 들어간다.
 select * into v_old from public.she_v24_newcomer_batches where id=v_id;
 if found then
  if v_old.source<>p_source then return jsonb_build_object('code',400);end if;
  return jsonb_build_object('code',200,'people',v_old.people_count,'repeated',true);
 end if;
 if (select count(*) from public.she_v24_newcomer_batches where source=p_source and created_at>now()-interval '1 hour')>=30
  or (select count(*) from public.she_v24_newcomer_people where status='pending')+n>3000 then return jsonb_build_object('code',429);end if;
 insert into public.she_v24_newcomer_batches(id,link_id,kind,company,manager,phone,people_count,source)
 values(v_id,v_link,p_data->>'kind',p_data->>'company',p_data->>'manager',p_data->>'phone',n,p_source);
 insert into public.she_v24_newcomer_people(batch_id,no,data,person_key)
 select v_id,x.ord,x.value,(she_v24_internal.roster_derive(jsonb_build_object('uid','-','name',x.value->>'name','birth',x.value->>'birth'))).person_key
 from jsonb_array_elements(p_data->'people') with ordinality x(value,ord);
 return jsonb_build_object('code',200,'people',n);
end $$;

-- 담당자 화면. 보기는 연명부 권한, 등록·반려·주소 관리는 연명부 수정 권한.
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
     else 'ok' end) end) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.status='pending' and b.kind=v_kind order by b.created_at,p.batch_id,p.no limit 1000) q;
  select coalesce(jsonb_agg(q.x order by q.at desc,q.no),'[]'::jsonb) into w from (
   select p.decided_at at,p.no,jsonb_build_object('id',p.id,'no',p.no,'data',p.data,'company',b.company,'manager',b.manager,'phone',b.phone,'created_at',b.created_at,
    'status',p.status,'reason',p.reason,'decided_at',p.decided_at,'decided_by',coalesce(d.display_name,'')) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id left join public.she_v24_accounts d on d.id=p.decided_by
   where p.status<>'pending' and b.kind=v_kind order by p.decided_at desc,p.no limit 500) q;
  return jsonb_build_object('code',200,'writable',can_w,'pending',v,'done',w,'waiting',(select jsonb_build_object('join',count(*) filter(where b.kind='join'),'leave',count(*) filter(where b.kind='leave')) from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.status='pending'),
   'link',case when can_w then (select jsonb_build_object('key',key,'created_at',created_at) from public.she_v24_newcomer_links where revoked_at is null) end);
 end if;
 if not can_w then return jsonb_build_object('code',403);end if;

 if p_action='link_create' then
  update public.she_v24_newcomer_links set revoked_at=now(),revoked_by=p_actor where revoked_at is null;
  insert into public.she_v24_newcomer_links(key,created_by) values(p_data->>'key',p_actor);
  return jsonb_build_object('code',200);
 elsif p_action='link_revoke' then
  update public.she_v24_newcomer_links set revoked_at=now(),revoked_by=p_actor where revoked_at is null;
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

alter table public.she_v24_newcomer_links enable row level security;
alter table public.she_v24_newcomer_batches enable row level security;
alter table public.she_v24_newcomer_people enable row level security;
revoke all on public.she_v24_newcomer_links,public.she_v24_newcomer_batches,public.she_v24_newcomer_people from public,anon,authenticated;
grant select,insert,update,delete on public.she_v24_newcomer_links,public.she_v24_newcomer_batches,public.she_v24_newcomer_people to service_role;
revoke all on function public.she_newcomer_purge(),public.she_newcomer_leave(uuid,jsonb,text,text),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.she_newcomer_purge(),public.she_newcomer_leave(uuid,jsonb,text,text),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) to service_role;

-- 신규자 교육 신청 (2026-12-29). 업체가 로그인 없이 신청을 넣고, 담당자가 확인하면 연명부에 추가된다.
-- * 새 표 3개와 함수 3개만 만든다. 기존 표와 함수는 바꾸지 않는다.
-- * 신청 화면은 넣기만 할 수 있다. 연명부나 다른 신청을 읽는 길은 없고, 명단에 이미 있는지도 알려 주지 않는다.
-- * 연명부 추가는 연명부 화면과 같은 저장 함수(she_v24_roster_commit_rows)를 쓴다. 이미 있는 사람은 덮어쓰지 않는다.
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
 if v_id is null or n not between 1 and 200 then return jsonb_build_object('code',400);end if;
 perform pg_advisory_xact_lock(hashtextextended('she_newcomer_submit',0));
 -- 응답을 못 받아 다시 보낸 같은 신청은 한 번만 들어간다.
 select * into v_old from public.she_v24_newcomer_batches where id=v_id;
 if found then
  if v_old.source<>p_source then return jsonb_build_object('code',400);end if;
  return jsonb_build_object('code',200,'people',v_old.people_count,'repeated',true);
 end if;
 if (select count(*) from public.she_v24_newcomer_batches where source=p_source and created_at>now()-interval '1 hour')>=30
  or (select count(*) from public.she_v24_newcomer_people where status='pending')+n>3000 then return jsonb_build_object('code',429);end if;
 insert into public.she_v24_newcomer_batches(id,link_id,company,manager,phone,people_count,source)
 values(v_id,v_link,p_data->>'company',p_data->>'manager',p_data->>'phone',n,p_source);
 insert into public.she_v24_newcomer_people(batch_id,no,data,person_key)
 select v_id,x.ord,x.value,(she_v24_internal.roster_derive(jsonb_build_object('uid','-','name',x.value->>'name','birth',x.value->>'birth'))).person_key
 from jsonb_array_elements(p_data->'people') with ordinality x(value,ord);
 return jsonb_build_object('code',200,'people',n);
end $$;

-- 담당자 화면. 보기는 연명부 권한, 등록·반려·주소 관리는 연명부 수정 권한.
create function public.she_newcomer_api(p_actor uuid,p_session text,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.she_v24_accounts%rowtype; can_w boolean; v jsonb; w jsonb; ids uuid[]; ops jsonb; res jsonb; n integer; blank jsonb;
begin
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or a.status<>'approved' or not(a.role='super_admin' or (a.role in('admin','viewer_admin') and coalesce(a.permissions->'roster'='true'::jsonb,false))) then return jsonb_build_object('code',403);end if;
 can_w:=a.role='super_admin' or (a.role='admin' and coalesce(a.permissions->'roster_write'='true'::jsonb,false));

 if p_action='list' then
  perform public.she_newcomer_purge();
  select coalesce(jsonb_agg(q.x order by q.at,q.batch_id,q.no),'[]'::jsonb) into v from (
   select b.created_at at,p.batch_id,p.no,jsonb_build_object('id',p.id,'batch',p.batch_id,'no',p.no,'data',p.data,'company',b.company,'manager',b.manager,'phone',b.phone,'created_at',b.created_at,
    'in_roster',exists(select 1 from public.she_v24_roster_list l where l.person_key<>'' and l.person_key=p.person_key),
    'twice',exists(select 1 from public.she_v24_newcomer_people o where o.status='pending' and o.person_key=p.person_key and o.id<>p.id)) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.status='pending' order by b.created_at,p.batch_id,p.no limit 1000) q;
  select coalesce(jsonb_agg(q.x order by q.at desc,q.no),'[]'::jsonb) into w from (
   select p.decided_at at,p.no,jsonb_build_object('id',p.id,'no',p.no,'data',p.data,'company',b.company,'manager',b.manager,'phone',b.phone,'created_at',b.created_at,
    'status',p.status,'reason',p.reason,'decided_at',p.decided_at,'decided_by',coalesce(d.display_name,'')) x
   from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id left join public.she_v24_accounts d on d.id=p.decided_by
   where p.status<>'pending' order by p.decided_at desc,p.no limit 500) q;
  return jsonb_build_object('code',200,'writable',can_w,'pending',v,'done',w,'pending_total',(select count(*) from public.she_v24_newcomer_people where status='pending'),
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
 if (select count(*) from public.she_v24_newcomer_people where id=any(ids) and status='pending')<>n then
  return jsonb_build_object('code',409,'error','이미 처리된 신청이 있습니다. 새로고침한 뒤 다시 해 주세요.');end if;

 if p_action='reject' then
  if length(coalesce(btrim(p_data->>'reason'),'')) not between 1 and 200 then return jsonb_build_object('code',400,'error','사유를 200자 안으로 적어 주세요.');end if;
  update public.she_v24_newcomer_people set status='rejected',reason=btrim(p_data->>'reason'),decided_by=p_actor,decided_at=now() where id=any(ids);
  return jsonb_build_object('code',200,'count',n);
 end if;

 if exists(select 1 from public.she_v24_newcomer_people p join public.she_v24_roster_list l on l.person_key=p.person_key where p.id=any(ids) and p.person_key<>'') then
  return jsonb_build_object('code',409,'error','명단에 이미 있는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 등록해 주세요.');end if;
 if (select count(distinct person_key) from public.she_v24_newcomer_people where id=any(ids))<>n then
  return jsonb_build_object('code',409,'error','같은 사람이 두 번 선택되었습니다. 한 건만 등록하고 나머지는 반려해 주세요.');end if;
 select jsonb_object_agg(k,'') into blank from unnest(array['workerNo','name','birth','gender','blood','educationType','process','company','job','educationBatch','educationStartDate','samsungStartDate','phone','phoneModel',
  'eduCommon','eduCommonSupervisor','eduCommonOther','edu13ho','edu38ho','eduMsds','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed','eduRegular','rehireDate','resignDate','experienceUnder1','qualificationStatus','notes','employeeId']) k;
 -- uid가 nc-로 시작하는 사람은 이 화면으로 들어온 사람이다. 재입사여부와 안전용품은 연명부에 칸이 없어 신청 기록에만 남는다.
 select jsonb_agg(jsonb_build_object('kind','add','uid','nc-'||p.id,'item',blank||(p.data-array['rehire','helmet','vest','shoes'])||jsonb_build_object('uid','nc-'||p.id)) order by b.created_at,p.batch_id,p.no)
 into ops from public.she_v24_newcomer_people p join public.she_v24_newcomer_batches b on b.id=p.batch_id where p.id=any(ids);
 res:=public.she_v24_roster_commit_rows(p_actor,p_session,null,ops,jsonb_build_object('updatedBy',a.display_name,'updatedAt',to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
 if res->>'status'='bad_row' then return jsonb_build_object('code',409,'error','연명부 '||(res->>'no')||'번째 사람'||(res->>'reason')||'. 연명부에서 먼저 고쳐 주세요.');end if;
 if res->>'status'='limit' then return jsonb_build_object('code',409,'error','연명부 최대 인원을 넘습니다.');end if;
 if res->>'status' is distinct from 'ok' then return jsonb_build_object('code',409,'error','연명부에 등록하지 못했습니다. 새로고침한 뒤 다시 해 주세요.');end if;
 update public.she_v24_newcomer_people set status='approved',decided_by=p_actor,decided_at=now() where id=any(ids);
 return jsonb_build_object('code',200,'count',n);
end $$;

alter table public.she_v24_newcomer_links enable row level security;
alter table public.she_v24_newcomer_batches enable row level security;
alter table public.she_v24_newcomer_people enable row level security;
revoke all on public.she_v24_newcomer_links,public.she_v24_newcomer_batches,public.she_v24_newcomer_people from public,anon,authenticated;
grant select,insert,update,delete on public.she_v24_newcomer_links,public.she_v24_newcomer_batches,public.she_v24_newcomer_people to service_role;
revoke all on function public.she_newcomer_purge(),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.she_newcomer_purge(),public.she_newcomer_public(text,text,text,text,text,jsonb),public.she_newcomer_api(uuid,text,text,jsonb) to service_role;

-- 실적 > 일일테마점검 (월~금 체크시트) 2026-12-24
-- * The form itself (theme titles, check items, the PPTX file) is company-confidential and this
--   repository is public, so no form text is stored here: the super admin registers the PPTX in
--   the page, and it is kept in a private bucket plus she_v24_theme_forms.
-- * Permissions reuse 실적: view = accident or penalty view, write = accident or penalty write.
-- * Everything goes through she_theme_api (service_role only, called by she-v24-theme).
-- Rollback: supabase/rollback/20261224_theme_checks_rollback.sql
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('she-theme-private','she-theme-private',false,5242880,
 array['image/jpeg','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict(id) do nothing;

create table public.she_v24_theme_forms(
 id uuid primary key,
 version integer generated always as identity unique,
 forms jsonb not null check(jsonb_typeof(forms)='object'),
 file_name text not null check(length(file_name) between 1 and 250),
 file_size integer not null check(file_size>0),
 created_by uuid not null,
 created_at timestamptz not null default now()
);
create table public.she_v24_theme_checks(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 form_id uuid not null references public.she_v24_theme_forms(id),
 theme text not null check(theme in('mon','tue','wed','thu','fri')),
 check_from date not null,
 check_to date not null,
 trade text not null default '' check(length(trade)<=30),
 team text not null default '' check(length(team)<=30),
 inspector text not null check(length(inspector) between 1 and 60),
 items jsonb not null check(jsonb_typeof(items)='array'),
 revision bigint not null default 1,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 deleted_by uuid,
 deleted_at timestamptz,
 check(check_to>=check_from and check_to<=check_from+31)
);
create index she_theme_checks_from on public.she_v24_theme_checks(check_from,id) where deleted_at is null;
create index she_theme_checks_form on public.she_v24_theme_checks(form_id);
create table public.she_v24_theme_photos(
 id uuid primary key,
 check_id uuid not null references public.she_v24_theme_checks(id),
 kind text not null check(kind in('before','after')),
 width integer not null check(width between 1 and 4000),
 height integer not null check(height between 1 and 4000),
 file_size integer not null check(file_size>0),
 created_by uuid not null,
 created_at timestamptz not null default now()
);
create index she_theme_photos_check on public.she_v24_theme_photos(check_id,kind,created_at);

alter table public.she_v24_theme_forms enable row level security;
alter table public.she_v24_theme_checks enable row level security;
alter table public.she_v24_theme_photos enable row level security;
revoke all on public.she_v24_theme_forms,public.she_v24_theme_checks,public.she_v24_theme_photos from public,anon,authenticated,service_role;
grant select,insert on public.she_v24_theme_forms to service_role;
grant select,insert,update on public.she_v24_theme_checks to service_role;
grant select,insert,delete on public.she_v24_theme_photos to service_role;

-- One item row: {"t":점검수,"g":양호,"b":불량,"n":불합리 내용 및 조치 결과}; empty cells are null / "".
create function public.she_theme_items(v jsonb,n integer) returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare r jsonb;k text;o jsonb;result jsonb='[]'::jsonb;
begin
 if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v)<>n then raise exception 'items' using errcode='P0001';end if;
 for r in select x from jsonb_array_elements(v) x loop
  if jsonb_typeof(r) is distinct from 'object' then raise exception 'item' using errcode='P0001';end if;
  o='{}'::jsonb;
  foreach k in array array['t','g','b'] loop
   if coalesce(jsonb_typeof(r->k),'null')='null' then o=o||jsonb_build_object(k,null);
   elsif jsonb_typeof(r->k)='number' and (r->>k)~'^[0-9]{1,4}$' then o=o||jsonb_build_object(k,(r->>k)::integer);
   else raise exception 'count' using errcode='P0001';end if;
  end loop;
  if coalesce(jsonb_typeof(r->'n'),'null') not in('null','string') or length(coalesce(r->>'n',''))>200 then raise exception 'note' using errcode='P0001';end if;
  result=result||jsonb_build_array(o||jsonb_build_object('n',btrim(regexp_replace(coalesce(r->>'n',''),'[[:cntrl:]]+',' ','g'))));
 end loop;
 return result;
end$$;

create function public.she_theme_api(p_actor uuid,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.she_v24_accounts%rowtype;c public.she_v24_theme_checks%rowtype;f public.she_v24_theme_forms%rowtype;p public.she_v24_theme_photos%rowtype;
 can_w boolean;m date;d1 date;d2 date;th text;who text;tr text;tm text;req uuid;v jsonb;result jsonb;n integer;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400);end if;
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or a.status<>'approved' then return jsonb_build_object('code',403);end if;
 if not(public.she_perf_allow(p_actor,'accident',false) or public.she_perf_allow(p_actor,'penalty',false)) then return jsonb_build_object('code',403);end if;
 can_w=public.she_perf_allow(p_actor,'accident',true) or public.she_perf_allow(p_actor,'penalty',true);

 if p_action='list' then
  if coalesce(p_data->>'month','')!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' then return jsonb_build_object('code',400);end if;
  m=((p_data->>'month')||'-01')::date;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'form_id',q.form_id,'theme',q.theme,'check_from',q.check_from,'check_to',q.check_to,'trade',q.trade,'team',q.team,'inspector',q.inspector,'items',q.items,'revision',q.revision,'updated_at',q.updated_at,
    'photos',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'kind',h.kind,'width',h.width,'height',h.height) order by h.created_at,h.id),'[]'::jsonb) from public.she_v24_theme_photos h where h.check_id=q.id))
    order by q.check_from,q.theme_no,q.created_at,q.id),'[]'::jsonb) into result
  from (select t.*,array_position(array['mon','tue','wed','thu','fri'],t.theme) theme_no from public.she_v24_theme_checks t
        where t.deleted_at is null and t.check_from>=m and t.check_from<(m+interval '1 month')::date
        order by t.check_from,t.id limit 300) q;
  -- The newest form (for new sheets) and every form the listed sheets were written on.
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'forms',x.forms,'file_name',x.file_name,'created_at',x.created_at) order by x.version desc),'[]'::jsonb) into v
  from public.she_v24_theme_forms x where x.version=(select max(version) from public.she_v24_theme_forms)
   or x.id in(select t.form_id from public.she_v24_theme_checks t where t.deleted_at is null and t.check_from>=m and t.check_from<(m+interval '1 month')::date);
  return jsonb_build_object('code',200,'rows',result,'forms',v,'writable',can_w,'form_admin',a.role='super_admin');
 end if;

 if p_action='form_view' then
  select * into f from public.she_v24_theme_forms where id=(p_data->>'id')::uuid;
  if not found then return jsonb_build_object('code',404);end if;
  return jsonb_build_object('code',200,'id',f.id);
 end if;
 if p_action='photo_view' then
  select h.* into p from public.she_v24_theme_photos h join public.she_v24_theme_checks t on t.id=h.check_id and t.deleted_at is null where h.id=(p_data->>'id')::uuid;
  if not found then return jsonb_build_object('code',404);end if;
  return jsonb_build_object('code',200,'id',p.id,'check_id',p.check_id);
 end if;

 if p_action='form_add' then
  if a.role<>'super_admin' then return jsonb_build_object('code',403);end if;
  v=p_data->'forms';
  if jsonb_typeof(v) is distinct from 'object' or length(v::text)>60000 then return jsonb_build_object('code',400);end if;
  foreach th in array array['mon','tue','wed','thu','fri'] loop
   if jsonb_typeof(v->th) is distinct from 'object' or jsonb_typeof(v->th->'items') is distinct from 'array' then return jsonb_build_object('code',400,'error','월~금 5장의 양식을 확인하세요.');end if;
   n=jsonb_array_length(v->th->'items');
   if n<1 or n>40 then return jsonb_build_object('code',400,'error','점검 항목 수를 확인하세요.');end if;
  end loop;
  insert into public.she_v24_theme_forms(id,forms,file_name,file_size,created_by)
  values((p_data->>'id')::uuid,v,left(p_data->>'file_name',250),(p_data->>'file_size')::integer,p_actor) returning * into f;
  return jsonb_build_object('code',200,'id',f.id,'version',f.version);
 end if;

 if not can_w then return jsonb_build_object('code',403);end if;

 if p_action='save' then
  if coalesce(p_data->>'check_from','')!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or coalesce(p_data->>'check_to','')!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('code',400,'error','점검일을 확인하세요.');end if;
  d1=(p_data->>'check_from')::date;d2=(p_data->>'check_to')::date;
  if d1>public.she_perf_today() then return jsonb_build_object('code',400,'error','점검일은 오늘까지 선택할 수 있습니다.');end if;
  if d2<d1 or d2>d1+31 then return jsonb_build_object('code',400,'error','점검기간을 확인하세요.');end if;
  tr=coalesce(public.she_perf_text(p_data,'trade',30,false),'');tm=coalesce(public.she_perf_text(p_data,'team',30,false),'');who=public.she_perf_text(p_data,'inspector',60,true);
  if coalesce(p_data->>'id','')='' then
   req=(p_data->>'request_id')::uuid;th=p_data->>'theme';
   if req is null or th is null or th not in('mon','tue','wed','thu','fri') then return jsonb_build_object('code',400);end if;
   -- Same request sent twice (lost response): return the first result.
   perform pg_advisory_xact_lock(hashtextextended('she_theme:'||req::text,0));
   select * into c from public.she_v24_theme_checks where request_id=req;
   if found then
    if c.created_by<>p_actor then return jsonb_build_object('code',409);end if;
    return jsonb_build_object('code',200,'id',c.id,'revision',c.revision,'repeated',true);
   end if;
   select * into f from public.she_v24_theme_forms where id=(p_data->>'form_id')::uuid;
   if not found then return jsonb_build_object('code',404,'error','등록된 양식이 없습니다.');end if;
   v=public.she_theme_items(p_data->'items',jsonb_array_length(f.forms->th->'items'));
   insert into public.she_v24_theme_checks(request_id,form_id,theme,check_from,check_to,trade,team,inspector,items,created_by,updated_by)
   values(req,f.id,th,d1,d2,tr,tm,who,v,p_actor,p_actor) returning * into c;
  else
   select * into c from public.she_v24_theme_checks where id=(p_data->>'id')::uuid and deleted_at is null for update;
   if not found then return jsonb_build_object('code',404,'error','점검표가 없습니다. 목록을 새로고침하세요.');end if;
   if c.revision is distinct from (p_data->>'revision')::bigint then return jsonb_build_object('code',409,'error','다른 사용자가 먼저 수정했습니다. 목록을 새로고침한 뒤 다시 입력하세요.');end if;
   select * into f from public.she_v24_theme_forms where id=c.form_id;
   v=public.she_theme_items(p_data->'items',jsonb_array_length(f.forms->c.theme->'items'));
   update public.she_v24_theme_checks set check_from=d1,check_to=d2,trade=tr,team=tm,inspector=who,items=v,revision=revision+1,updated_by=p_actor,updated_at=now() where id=c.id returning * into c;
  end if;
  return jsonb_build_object('code',200,'id',c.id,'revision',c.revision);
 end if;

 if p_action='delete' then
  select * into c from public.she_v24_theme_checks where id=(p_data->>'id')::uuid and deleted_at is null for update;
  if not found then return jsonb_build_object('code',404);end if;
  if c.revision is distinct from (p_data->>'revision')::bigint then return jsonb_build_object('code',409,'error','다른 사용자가 먼저 수정했습니다. 목록을 새로고침하세요.');end if;
  update public.she_v24_theme_checks set deleted_at=now(),deleted_by=p_actor,revision=revision+1 where id=c.id;
  return jsonb_build_object('code',200,'id',c.id);
 end if;

 if p_action in('photo_check','photo_add') then
  if coalesce(p_data->>'kind','') not in('before','after') then return jsonb_build_object('code',400);end if;
  select * into c from public.she_v24_theme_checks where id=(p_data->>'check_id')::uuid and deleted_at is null for update;
  if not found then return jsonb_build_object('code',404,'error','점검표를 먼저 저장하세요.');end if;
  select count(*) into n from public.she_v24_theme_photos where check_id=c.id and kind=p_data->>'kind';
  if n>=3 then return jsonb_build_object('code',409,'error','사진은 칸마다 3장까지 넣을 수 있습니다.');end if;
  if p_action='photo_add' then
   insert into public.she_v24_theme_photos(id,check_id,kind,width,height,file_size,created_by)
   values((p_data->>'id')::uuid,c.id,p_data->>'kind',(p_data->>'width')::integer,(p_data->>'height')::integer,(p_data->>'file_size')::integer,p_actor);
  end if;
  return jsonb_build_object('code',200,'check_id',c.id);
 end if;
 if p_action='photo_delete' then
  delete from public.she_v24_theme_photos h using public.she_v24_theme_checks t where h.id=(p_data->>'id')::uuid and t.id=h.check_id and t.deleted_at is null returning h.* into p;
  if not found then return jsonb_build_object('code',404);end if;
  return jsonb_build_object('code',200,'id',p.id,'check_id',p.check_id);
 end if;
 return jsonb_build_object('code',400);
end$$;
revoke all on function public.she_theme_items(jsonb,integer),public.she_theme_api(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.she_theme_items(jsonb,integer),public.she_theme_api(uuid,text,jsonb) to service_role;

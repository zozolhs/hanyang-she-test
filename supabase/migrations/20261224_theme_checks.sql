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
 -- 관리번호. Rows from the 실적 sheet keep the sheet's number; rows made on screen get EHS-YYYYMM-NNN.
 no text not null check(length(no) between 1 and 60),
 kind text not null default '일일' check(kind in('일일','주간')),
 theme_name text not null default '' check(length(theme_name)<=100),
 -- Weekly themes and rows imported before a form exists have no check sheet.
 form_id uuid references public.she_v24_theme_forms(id),
 theme text check(theme in('mon','tue','wed','thu','fri')),
 check_from date not null,
 check_to date not null,
 trade text not null default '' check(length(trade)<=60),
 zone text not null default '' check(length(zone)<=200),
 team text not null default '' check(length(team)<=200),
 inspector text not null check(length(inspector)<=60),
 -- 점검수 · 양호 · 불량 of the sheet count teams, not check items.
 teams integer check(teams between 0 and 9999),
 good integer check(good between 0 and 9999),
 bad integer check(bad between 0 and 9999),
 summary text not null default '' check(length(summary)<=1000),
 remark text not null default '' check(length(remark)<=1000),
 items jsonb not null check(jsonb_typeof(items)='array'),
 -- Set by a save on screen: a later sheet import then leaves the item rows alone.
 items_edited boolean not null default false,
 revision bigint not null default 1,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 deleted_by uuid,
 deleted_at timestamptz,
 check(check_to>=check_from and check_to<=check_from+31),
 check((form_id is null)=(theme is null)),
 check(teams is null or teams=coalesce(good,0)+coalesce(bad,0))
);
create unique index she_theme_checks_no on public.she_v24_theme_checks(no) where deleted_at is null;
create index she_theme_checks_from on public.she_v24_theme_checks(check_from,id) where deleted_at is null;
create index she_theme_checks_form on public.she_v24_theme_checks(form_id);
create table public.she_v24_theme_issues(
 id uuid primary key default gen_random_uuid(),
 request_id uuid unique,
 no text not null check(length(no) between 1 and 60),
 issue_date date not null,
 kind text not null default '일일' check(kind in('일일','주간')),
 theme_name text not null default '' check(length(theme_name)<=100),
 trade text not null default '' check(length(trade)<=60),
 place text not null default '' check(length(place)<=200),
 finder text not null default '' check(length(finder)<=60),
 org text not null default '' check(length(org)<=60),
 content text not null check(length(content) between 1 and 1000),
 measure text not null default '' check(length(measure)<=1000),
 status text not null check(status in('접수','조치중','종결')),
 manager text not null default '' check(length(manager)<=60),
 photo text not null default '' check(length(photo)<=10),
 remark text not null default '' check(length(remark)<=1000),
 revision bigint not null default 1,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 deleted_by uuid,
 deleted_at timestamptz
);
create unique index she_theme_issues_no on public.she_v24_theme_issues(no) where deleted_at is null;
create index she_theme_issues_date on public.she_v24_theme_issues(issue_date,id) where deleted_at is null;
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

-- The key a Google Sheet uses to send its rows. Only the SHA-256 is kept; one key is active at a time.
create table public.she_v24_theme_links(
 id uuid primary key default gen_random_uuid(),
 key_hash text not null unique check(key_hash~'^[0-9a-f]{64}$'),
 created_by uuid not null references public.she_v24_accounts(id),
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 last_at timestamptz,
 last_result jsonb
);
create unique index she_theme_links_active on public.she_v24_theme_links((true)) where revoked_at is null;
create index she_theme_links_by on public.she_v24_theme_links(created_by);
alter table public.she_v24_theme_links enable row level security;

alter table public.she_v24_theme_forms enable row level security;
alter table public.she_v24_theme_checks enable row level security;
alter table public.she_v24_theme_photos enable row level security;
alter table public.she_v24_theme_issues enable row level security;
revoke all on public.she_v24_theme_forms,public.she_v24_theme_checks,public.she_v24_theme_issues,public.she_v24_theme_photos,public.she_v24_theme_links from public,anon,authenticated,service_role;
grant select,insert on public.she_v24_theme_forms to service_role;
grant select,insert,update on public.she_v24_theme_checks,public.she_v24_theme_issues,public.she_v24_theme_links to service_role;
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

create function public.she_theme_count(v jsonb,k text) returns integer language plpgsql immutable security invoker set search_path='' as $$
begin
 if coalesce(jsonb_typeof(v->k),'null')='null' then return null;end if;
 if jsonb_typeof(v->k)='number' and (v->>k)~'^[0-9]{1,4}$' then return (v->>k)::integer;end if;
 raise exception 'count' using errcode='P0001';
end$$;
-- A real calendar day from 2020 up to today; anything else is refused.
create function public.she_theme_day(v jsonb,k text) returns date language plpgsql stable security invoker set search_path='' as $$
declare d date;
begin
 if coalesce(v->>k,'')!~'^20[2-9][0-9]-[0-9]{2}-[0-9]{2}$' then raise exception 'date' using errcode='P0001';end if;
 d=(v->>k)::date;if d>public.she_perf_today() then raise exception 'future' using errcode='P0001';end if;return d;
end$$;
-- Next number for rows made on screen. The prefix differs from the sheet's, so an import never hits them.
create function public.she_theme_next(p_prefix text,p_day date,p_issue boolean) returns text language plpgsql volatile security invoker set search_path='' as $$
declare h text=p_prefix||'-'||to_char(p_day,'YYYYMM')||'-';n integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('she_theme_no:'||h,0));
 if p_issue then select max(substr(no,length(h)+1)::integer) into n from public.she_v24_theme_issues where starts_with(no,h) and substr(no,length(h)+1)~'^[0-9]{1,6}$';
 else select max(substr(no,length(h)+1)::integer) into n from public.she_v24_theme_checks where starts_with(no,h) and substr(no,length(h)+1)~'^[0-9]{1,6}$';end if;
 n=coalesce(n,0)+1;return h||lpad(n::text,greatest(3,length(n::text)),'0');
end$$;

create function public.she_theme_api(p_actor uuid,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.she_v24_accounts%rowtype;c public.she_v24_theme_checks%rowtype;f public.she_v24_theme_forms%rowtype;p public.she_v24_theme_photos%rowtype;
 can_w boolean;m date;d1 date;d2 date;th text;who text;tr text;tm text;req uuid;v jsonb;result jsonb;n integer;
 i public.she_v24_theme_issues%rowtype;x jsonb;w jsonb;st jsonb;c2 public.she_v24_theme_checks%rowtype;i2 public.she_v24_theme_issues%rowtype;added integer=0;changed integer=0;same integer=0;auto boolean=coalesce(p_data->>'auto','')='true';
begin
 if jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400);end if;
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or a.status<>'approved' then return jsonb_build_object('code',403);end if;
 if not(public.she_perf_allow(p_actor,'accident',false) or public.she_perf_allow(p_actor,'penalty',false)) then return jsonb_build_object('code',403);end if;
 can_w=public.she_perf_allow(p_actor,'accident',true) or public.she_perf_allow(p_actor,'penalty',true);

 if p_action='list' then
  if coalesce(p_data->>'month','')!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' then return jsonb_build_object('code',400);end if;
  m=((p_data->>'month')||'-01')::date;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'no',q.no,'kind',q.kind,'theme_name',q.theme_name,'zone',q.zone,'teams',q.teams,'good',q.good,'bad',q.bad,'summary',q.summary,'remark',q.remark,'form_id',q.form_id,'theme',q.theme,'check_from',q.check_from,'check_to',q.check_to,'trade',q.trade,'team',q.team,'inspector',q.inspector,'items',q.items,'revision',q.revision,'updated_at',q.updated_at,
    'photos',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'kind',h.kind,'width',h.width,'height',h.height) order by h.created_at,h.id),'[]'::jsonb) from public.she_v24_theme_photos h where h.check_id=q.id))
    order by q.check_from,q.theme_no,q.no collate "C",q.id),'[]'::jsonb) into result
  from (select t.*,array_position(array['mon','tue','wed','thu','fri'],t.theme) theme_no from public.she_v24_theme_checks t
        where t.deleted_at is null and t.check_from>=m and t.check_from<(m+interval '1 month')::date
        order by t.check_from,t.id limit 1000) q;
  -- The newest form (for new sheets) and every form the listed sheets were written on.
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'version',x.version,'forms',x.forms,'file_name',x.file_name,'created_at',x.created_at) order by x.version desc),'[]'::jsonb) into v
  from public.she_v24_theme_forms x where x.version=(select max(version) from public.she_v24_theme_forms)
   or x.id in(select t.form_id from public.she_v24_theme_checks t where t.deleted_at is null and t.check_from>=m and t.check_from<(m+interval '1 month')::date);
  select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'no',t.no,'issue_date',t.issue_date,'kind',t.kind,'theme_name',t.theme_name,'trade',t.trade,'place',t.place,'finder',t.finder,'org',t.org,'content',t.content,'measure',t.measure,'status',t.status,'manager',t.manager,'photo',t.photo,'remark',t.remark,'revision',t.revision) order by t.issue_date,t.no collate "C",t.id),'[]'::jsonb) into w
  from (select * from public.she_v24_theme_issues t0 where t0.deleted_at is null and t0.issue_date>=m and t0.issue_date<(m+interval '1 month')::date order by t0.issue_date,t0.id limit 1000) t;
  -- Totals of every month: the dashboard needs the year and the running total.
  select jsonb_build_object(
   'checks',(select coalesce(jsonb_agg(jsonb_build_object('m',g.m,'kind',g.kind,'theme',g.theme_name,'trade',g.trade,'n',g.n,'teams',g.teams,'bad',g.bad)),'[]'::jsonb) from
    (select to_char(t.check_from,'YYYY-MM') m,t.kind,t.theme_name,t.trade,count(*) n,coalesce(sum(t.teams),0) teams,coalesce(sum(t.bad),0) bad from public.she_v24_theme_checks t where t.deleted_at is null group by 1,2,3,4) g),
   'issues',(select coalesce(jsonb_agg(jsonb_build_object('m',g.m,'status',g.status,'n',g.n)),'[]'::jsonb) from
    (select to_char(t.issue_date,'YYYY-MM') m,t.status,count(*) n from public.she_v24_theme_issues t where t.deleted_at is null group by 1,2) g)) into st;
  return jsonb_build_object('code',200,'rows',result,'issues',w,'stats',st,'forms',v,'writable',can_w,'form_admin',a.role='super_admin');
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

 if p_action in('link_status','link_create','link_revoke') then
  if a.role<>'super_admin' then return jsonb_build_object('code',403);end if;
  perform pg_advisory_xact_lock(hashtextextended('she_theme_link',0));
  if p_action<>'link_status' then update public.she_v24_theme_links set revoked_at=now() where revoked_at is null;end if;
  if p_action='link_create' then insert into public.she_v24_theme_links(key_hash,created_by) values(p_data->>'key_hash',p_actor);end if;
  return jsonb_build_object('code',200,'link',(select jsonb_build_object('created_at',l.created_at,'last_at',l.last_at,'last_result',l.last_result) from public.she_v24_theme_links l where l.revoked_at is null));
 end if;

 if not can_w then return jsonb_build_object('code',403);end if;

 if p_action='save' then
  if coalesce(p_data->>'check_from','')!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or coalesce(p_data->>'check_to','')!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('code',400,'error','점검일을 확인하세요.');end if;
  d1=(p_data->>'check_from')::date;d2=(p_data->>'check_to')::date;
  if d1>public.she_perf_today() then return jsonb_build_object('code',400,'error','점검일은 오늘까지 선택할 수 있습니다.');end if;
  if d2<d1 or d2>d1+31 then return jsonb_build_object('code',400,'error','점검기간을 확인하세요.');end if;
  tr=public.she_perf_text(p_data,'trade',60,false);tm=public.she_perf_text(p_data,'team',200,false);who=public.she_perf_text(p_data,'inspector',60,true);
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
   insert into public.she_v24_theme_checks(request_id,no,theme_name,form_id,theme,check_from,check_to,trade,zone,team,inspector,teams,good,bad,summary,remark,items,items_edited,created_by,updated_by)
   values(req,public.she_theme_next('EHS',d1,false),public.she_perf_text(p_data,'theme_name',100,false),f.id,th,d1,d2,tr,public.she_perf_text(p_data,'zone',200,false),tm,who,
    public.she_theme_count(p_data,'teams'),public.she_theme_count(p_data,'good'),public.she_theme_count(p_data,'bad'),public.she_perf_text(p_data,'summary',1000,false),public.she_perf_text(p_data,'remark',1000,false),v,true,p_actor,p_actor) returning * into c;
  else
   select * into c from public.she_v24_theme_checks where id=(p_data->>'id')::uuid and deleted_at is null for update;
   if not found then return jsonb_build_object('code',404,'error','점검표가 없습니다. 목록을 새로고침하세요.');end if;
   if c.revision is distinct from (p_data->>'revision')::bigint then return jsonb_build_object('code',409,'error','다른 사용자가 먼저 수정했습니다. 목록을 새로고침한 뒤 다시 입력하세요.');end if;
   if c.form_id is null then v='[]'::jsonb;
   else select * into f from public.she_v24_theme_forms where id=c.form_id;v=public.she_theme_items(p_data->'items',jsonb_array_length(f.forms->c.theme->'items'));end if;
   update public.she_v24_theme_checks set check_from=d1,check_to=d2,trade=tr,zone=public.she_perf_text(p_data,'zone',200,false),team=tm,inspector=who,
    teams=public.she_theme_count(p_data,'teams'),good=public.she_theme_count(p_data,'good'),bad=public.she_theme_count(p_data,'bad'),summary=public.she_perf_text(p_data,'summary',1000,false),remark=public.she_perf_text(p_data,'remark',1000,false),items_edited=items_edited or items is distinct from v,items=v,revision=revision+1,updated_by=p_actor,updated_at=now() where id=c.id returning * into c;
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

 if p_action='issue_save' then
  i.issue_date=public.she_theme_day(p_data,'issue_date');i.kind=coalesce(p_data->>'kind','일일');i.theme_name=public.she_perf_text(p_data,'theme_name',100,false);i.trade=public.she_perf_text(p_data,'trade',60,false);
  i.place=public.she_perf_text(p_data,'place',200,false);i.finder=public.she_perf_text(p_data,'finder',60,false);i.org=public.she_perf_text(p_data,'org',60,false);i.content=public.she_perf_text(p_data,'content',1000,true);
  i.measure=public.she_perf_text(p_data,'measure',1000,false);i.status=p_data->>'status';i.manager=public.she_perf_text(p_data,'manager',60,false);i.remark=public.she_perf_text(p_data,'remark',1000,false);
  if coalesce(p_data->>'id','')='' then
   req=(p_data->>'request_id')::uuid;if req is null then return jsonb_build_object('code',400);end if;
   perform pg_advisory_xact_lock(hashtextextended('she_theme:'||req::text,0));
   select * into i2 from public.she_v24_theme_issues where request_id=req;
   if found then if i2.created_by<>p_actor then return jsonb_build_object('code',409);end if;return jsonb_build_object('code',200,'id',i2.id,'revision',i2.revision,'repeated',true);end if;
   insert into public.she_v24_theme_issues(request_id,no,issue_date,kind,theme_name,trade,place,finder,org,content,measure,status,manager,remark,created_by,updated_by)
   values(req,public.she_theme_next('EHS불합리',i.issue_date,true),i.issue_date,i.kind,i.theme_name,i.trade,i.place,i.finder,i.org,i.content,i.measure,i.status,i.manager,i.remark,p_actor,p_actor) returning * into i2;
  else
   select * into i2 from public.she_v24_theme_issues where id=(p_data->>'id')::uuid and deleted_at is null for update;
   if not found then return jsonb_build_object('code',404);end if;
   if i2.revision is distinct from (p_data->>'revision')::bigint then return jsonb_build_object('code',409,'error','다른 사용자가 먼저 수정했습니다. 목록을 새로고침한 뒤 다시 입력하세요.');end if;
   update public.she_v24_theme_issues set issue_date=i.issue_date,kind=i.kind,theme_name=i.theme_name,trade=i.trade,place=i.place,finder=i.finder,org=i.org,content=i.content,measure=i.measure,status=i.status,manager=i.manager,remark=i.remark,revision=revision+1,updated_by=p_actor,updated_at=now() where id=i2.id returning * into i2;
  end if;
  return jsonb_build_object('code',200,'id',i2.id,'revision',i2.revision);
 end if;
 if p_action='issue_delete' then
  select * into i2 from public.she_v24_theme_issues where id=(p_data->>'id')::uuid and deleted_at is null for update;
  if not found then return jsonb_build_object('code',404);end if;
  if i2.revision is distinct from (p_data->>'revision')::bigint then return jsonb_build_object('code',409,'error','다른 사용자가 먼저 수정했습니다. 목록을 새로고침하세요.');end if;
  update public.she_v24_theme_issues set deleted_at=now(),deleted_by=p_actor,revision=revision+1 where id=i2.id;
  return jsonb_build_object('code',200,'id',i2.id);
 end if;

 -- One file of the 실적 · 불합리 sheets, all or nothing. A known 관리번호 is updated, a new one added;
 -- photos, and item rows edited on screen, are kept. Rows missing from the file are never deleted.
 -- auto (Google Sheet): a row deleted on screen is not brought back; importing a file does bring it back.
 if p_action='import' then
  if jsonb_typeof(p_data->'checks') is distinct from 'array' or jsonb_typeof(p_data->'issues') is distinct from 'array' or jsonb_array_length(p_data->'checks')>2000 or jsonb_array_length(p_data->'issues')>2000 then return jsonb_build_object('code',400);end if;
  perform pg_advisory_xact_lock(hashtextextended('she_theme_import',0));
  for x in select e from jsonb_array_elements(p_data->'checks') e loop
   c2=null;c2.no=public.she_perf_text(x,'no',60,true);c2.check_from=public.she_theme_day(x,'check_from');c2.kind=x->>'kind';c2.theme_name=public.she_perf_text(x,'theme_name',100,false);
   c2.trade=public.she_perf_text(x,'trade',60,false);c2.zone=public.she_perf_text(x,'zone',200,false);c2.team=public.she_perf_text(x,'team',200,false);c2.inspector=public.she_perf_text(x,'inspector',60,false);
   c2.teams=public.she_theme_count(x,'teams');c2.good=public.she_theme_count(x,'good');c2.bad=public.she_theme_count(x,'bad');c2.summary=public.she_perf_text(x,'summary',1000,false);c2.remark=public.she_perf_text(x,'remark',1000,false);
   c2.theme=nullif(x->>'theme','');c2.form_id=case when c2.theme is null then null else (x->>'form_id')::uuid end;c2.items='[]'::jsonb;
   if c2.theme is not null then
    select * into f from public.she_v24_theme_forms where id=c2.form_id;
    if not found or f.forms->c2.theme is null then return jsonb_build_object('code',400,'error','양식이 바뀌었습니다. 새로고침한 뒤 다시 가져오세요.');end if;
    c2.items=public.she_theme_items(x->'items',jsonb_array_length(f.forms->c2.theme->'items'));
   end if;
   select * into c from public.she_v24_theme_checks where no=c2.no and deleted_at is null for update;
   if not found and auto and exists(select 1 from public.she_v24_theme_checks where no=c2.no) then same=same+1;
   elsif not found then
    insert into public.she_v24_theme_checks(request_id,no,kind,theme_name,form_id,theme,check_from,check_to,trade,zone,team,inspector,teams,good,bad,summary,remark,items,created_by,updated_by)
    values(gen_random_uuid(),c2.no,c2.kind,c2.theme_name,c2.form_id,c2.theme,c2.check_from,c2.check_from,c2.trade,c2.zone,c2.team,c2.inspector,c2.teams,c2.good,c2.bad,c2.summary,c2.remark,c2.items,p_actor,p_actor);added=added+1;
   else
    if c.items_edited or (c.theme is not null and c2.theme is null) then c2.form_id=c.form_id;c2.theme=c.theme;c2.items=c.items;end if;
    if (c.kind,c.theme_name,c.form_id,c.theme,c.check_from,c.trade,c.zone,c.team,c.inspector,c.teams,c.good,c.bad,c.summary,c.remark,c.items) is not distinct from (c2.kind,c2.theme_name,c2.form_id,c2.theme,c2.check_from,c2.trade,c2.zone,c2.team,c2.inspector,c2.teams,c2.good,c2.bad,c2.summary,c2.remark,c2.items) then same=same+1;
    else
     update public.she_v24_theme_checks set kind=c2.kind,theme_name=c2.theme_name,form_id=c2.form_id,theme=c2.theme,check_to=case when check_from=c2.check_from then check_to else c2.check_from end,check_from=c2.check_from,trade=c2.trade,zone=c2.zone,team=c2.team,inspector=c2.inspector,teams=c2.teams,good=c2.good,bad=c2.bad,summary=c2.summary,remark=c2.remark,items=c2.items,revision=revision+1,updated_by=p_actor,updated_at=now() where id=c.id;changed=changed+1;
    end if;
   end if;
  end loop;
  v=jsonb_build_object('added',added,'changed',changed,'same',same);added=0;changed=0;same=0;
  for x in select e from jsonb_array_elements(p_data->'issues') e loop
   i=null;i.no=public.she_perf_text(x,'no',60,true);i.issue_date=public.she_theme_day(x,'issue_date');i.kind=x->>'kind';i.theme_name=public.she_perf_text(x,'theme_name',100,false);i.trade=public.she_perf_text(x,'trade',60,false);
   i.place=public.she_perf_text(x,'place',200,false);i.finder=public.she_perf_text(x,'finder',60,false);i.org=public.she_perf_text(x,'org',60,false);i.content=public.she_perf_text(x,'content',1000,true);i.measure=public.she_perf_text(x,'measure',1000,false);
   i.status=x->>'status';i.manager=public.she_perf_text(x,'manager',60,false);i.photo=public.she_perf_text(x,'photo',10,false);i.remark=public.she_perf_text(x,'remark',1000,false);
   select * into i2 from public.she_v24_theme_issues where no=i.no and deleted_at is null for update;
   if not found and auto and exists(select 1 from public.she_v24_theme_issues where no=i.no) then same=same+1;
   elsif not found then
    insert into public.she_v24_theme_issues(no,issue_date,kind,theme_name,trade,place,finder,org,content,measure,status,manager,photo,remark,created_by,updated_by)
    values(i.no,i.issue_date,i.kind,i.theme_name,i.trade,i.place,i.finder,i.org,i.content,i.measure,i.status,i.manager,i.photo,i.remark,p_actor,p_actor);added=added+1;
   elsif (i2.issue_date,i2.kind,i2.theme_name,i2.trade,i2.place,i2.finder,i2.org,i2.content,i2.measure,i2.status,i2.manager,i2.photo,i2.remark) is not distinct from (i.issue_date,i.kind,i.theme_name,i.trade,i.place,i.finder,i.org,i.content,i.measure,i.status,i.manager,i.photo,i.remark) then same=same+1;
   else update public.she_v24_theme_issues set issue_date=i.issue_date,kind=i.kind,theme_name=i.theme_name,trade=i.trade,place=i.place,finder=i.finder,org=i.org,content=i.content,measure=i.measure,status=i.status,manager=i.manager,photo=i.photo,remark=i.remark,revision=revision+1,updated_by=p_actor,updated_at=now() where id=i2.id;changed=changed+1;
   end if;
  end loop;
  return jsonb_build_object('code',200,'checks',v,'issues',jsonb_build_object('added',added,'changed',changed,'same',same));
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
-- What the sheet's key may do: read the form's item texts for placing findings, and import. Nothing else.
create function public.she_theme_sync(p_hash text,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.she_v24_theme_links%rowtype;f jsonb;r jsonb;
begin
 select * into l from public.she_v24_theme_links where key_hash=p_hash and revoked_at is null;
 if not found or not exists(select 1 from public.she_v24_accounts a where a.id=l.created_by and a.status='approved' and a.role='super_admin') then return jsonb_build_object('code',401);end if;
 if p_action='context' then
  select jsonb_build_object('id',x.id,'forms',x.forms) into f from public.she_v24_theme_forms x order by x.version desc limit 1;
  return jsonb_build_object('code',200,'form',f,'today',to_char(public.she_perf_today(),'YYYY-MM-DD'));
 end if;
 if p_action='import' then
  r=public.she_theme_api(l.created_by,'import',jsonb_build_object('checks',p_data->'checks','issues',p_data->'issues','auto',true));
  if r->>'code'='200' then update public.she_v24_theme_links set last_at=now(),last_result=jsonb_build_object('checks',r->'checks','issues',r->'issues','problems',coalesce(p_data->'problems','[]'::jsonb)) where id=l.id;end if;
  return r;
 end if;
 return jsonb_build_object('code',400);
end$$;
revoke all on function public.she_theme_sync(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.she_theme_sync(text,text,jsonb) to service_role;
revoke all on function public.she_theme_items(jsonb,integer),public.she_theme_count(jsonb,text),public.she_theme_day(jsonb,text),public.she_theme_next(text,date,boolean),public.she_theme_api(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.she_theme_items(jsonb,integer),public.she_theme_count(jsonb,text),public.she_theme_day(jsonb,text),public.she_theme_next(text,date,boolean),public.she_theme_api(uuid,text,jsonb) to service_role;

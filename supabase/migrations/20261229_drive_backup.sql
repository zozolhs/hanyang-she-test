-- 구글 드라이브 이중 백업. 훈님 구글 계정의 Apps Script(drive-backup.gs)가 매일 새벽 she-v24-backup 을 불러 가져간다.
-- 여기서는 한 시점의 모든 업무 표를 조각으로 나눠 두기만 하고, 잠그는 일은 Edge Function이 공개키로 한다.
-- 푸는 열쇠(복구 열쇠)는 서버에 없다. 연결 키가 새더라도 잠긴 파일만 받을 수 있다.
create schema she_backup_private;
revoke all on schema she_backup_private from public;
create table she_backup_private.links(
 id uuid primary key default gen_random_uuid(),
 key_hash text not null unique check(key_hash~'^[0-9a-f]{64}$'),
 public_key text not null check(length(public_key) between 300 and 1200),
 created_by uuid not null references public.she_v24_accounts(id) on delete cascade,
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 run_id uuid, run_at timestamptz, run_day date, run_count integer not null default 0,
 last_at timestamptz, last_result jsonb,
 error_at timestamptz, error_text text
);
create unique index she_backup_links_active on she_backup_private.links((true)) where revoked_at is null;
create index she_backup_links_by on she_backup_private.links(created_by);
-- 백업하는 몇 분 동안만 쓰는 임시 사본. WAL에 남기지 않고 끝나면 비운다.
create unlogged table she_backup_private.chunks(part integer not null, seq bigint not null, line text not null, primary key(part,seq));
alter table she_backup_private.links enable row level security;
alter table she_backup_private.chunks enable row level security;
revoke all on all tables in schema she_backup_private from public,anon,authenticated,service_role;

-- 표 목록을 고정하지 않으므로 앞으로 생기는 업무 표도 저절로 들어간다.
create function she_backup_private.snapshot_sql() returns text language sql stable set search_path='' as $$
 select string_agg(format('select %s::int o,%L::text t,to_jsonb(x) r from %I.%I x%s',o,s||'.'||t,s,t,
   -- 변경 이력은 표의 대부분을 차지하므로 매일 최근 이틀치만 담는다(매일 백업이 이어지면 빈 날이 없다).
   case when s||'.'||t='public.she_v24_store_history' then ' where x.created_at>now()-interval ''2 days''' else '' end),' union all ' order by o)
 from (select n.nspname s,c.relname t,row_number() over(order by n.nspname,c.relname) o
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where c.relkind='r' and (n.nspname='public' or n.nspname like 'she\_%' or (n.nspname,c.relname) in(('supabase_migrations','schema_migrations'),('cron','job'),('storage','buckets'),('storage','objects'),('auth','users')))
   and n.nspname not in('she_backup_private','she_realtime_private')
   -- 로그인 세션, 시도 횟수, 올리다 만 조각: 되살릴 필요가 없다.
   and c.relname not in('she_v24_sessions','she_v24_login_throttle','she_v24_signup_throttle','she_v24_roster_delta_parts','she_v24_safety_import_parts')) q
$$;

create function public.she_backup_admin(p_actor uuid,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.she_v24_accounts a where a.id=p_actor and a.status='approved' and a.role='super_admin') then return jsonb_build_object('code',403);end if;
 if p_action not in('status','create','revoke') then return jsonb_build_object('code',400);end if;
 if p_action<>'status' then
  perform pg_advisory_xact_lock(hashtextextended('she_backup',0));
  update she_backup_private.links set revoked_at=now() where revoked_at is null;
  delete from she_backup_private.chunks;
 end if;
 if p_action='create' then insert into she_backup_private.links(key_hash,public_key,created_by) values(p_data->>'key_hash',p_data->>'public_key',p_actor);end if;
 return jsonb_build_object('code',200,'link',(select jsonb_build_object('created_at',l.created_at,'last_at',l.last_at,'last_result',l.last_result,'error_at',l.error_at,'error',l.error_text) from she_backup_private.links l where l.revoked_at is null));
end$$;

create function public.she_backup_run(p_hash text,p_action text,p_data jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='140s' as $$
declare l she_backup_private.links%rowtype;m jsonb;f jsonb;n integer;today date:=(now() at time zone 'Asia/Seoul')::date;s text;
begin
 select * into l from she_backup_private.links where key_hash=p_hash and revoked_at is null;
 if not found or not exists(select 1 from public.she_v24_accounts a where a.id=l.created_by and a.status='approved' and a.role='super_admin') then return jsonb_build_object('code',401);end if;

 if p_action='start' then
  if not pg_try_advisory_xact_lock(hashtextextended('she_backup',0)) then return jsonb_build_object('code',409,'error','다른 백업이 진행 중입니다.');end if;
  if l.run_day=today and l.run_count>=20 then return jsonb_build_object('code',429,'error','오늘 백업 횟수(20회)를 넘었습니다.');end if;
  delete from she_backup_private.chunks;
  -- 한 문장으로 모든 표를 읽으므로 표끼리 시점이 어긋나지 않는다.
  execute format($q$insert into she_backup_private.chunks(part,seq,line)
   select 1+(sum(octet_length(line)) over(order by seq)/3000000)::int,seq,line from
    (select row_number() over(order by q.o) seq,'{"t":'||to_json(q.t)::text||',"r":'||q.r::text||'}' line from (%s) q) z$q$,she_backup_private.snapshot_sql());
  select max(part) into n from she_backup_private.chunks;
  select jsonb_agg(jsonb_build_object('id',x.r->>'id','key',(x.r->>'id')||'_'||left(md5(coalesce(x.r->>'version','')||coalesce(x.r->>'updated_at','')),12),'bucket',x.r->>'bucket_id','name',x.r->>'name','size',x.r->'metadata'->'size','type',x.r->'metadata'->>'mimetype') order by x.r->>'id') into f
   from (select (c.line::jsonb)->'r' r from she_backup_private.chunks c where c.line like '{"t":"storage.objects",%') x where (x.r->'metadata') is not null and jsonb_typeof(x.r->'metadata')='object';
  l.run_id=gen_random_uuid();
  m=jsonb_build_object('format',1,'run',l.run_id,'at',now(),'parts',n,
   'tables',(select jsonb_object_agg(t,c) from (select substring(line from '^\{"t":"([^"]+)"') t,count(*) c from she_backup_private.chunks group by 1) z),
   'sha256',(select jsonb_agg(h order by part) from (select part,encode(sha256(convert_to(string_agg(line,E'\n' order by seq),'UTF8')),'hex') h from she_backup_private.chunks group by part) z),
   'files',coalesce(f,'[]'::jsonb));
  insert into she_backup_private.chunks values(0,0,m::text);
  update she_backup_private.links set run_id=l.run_id,run_at=now(),run_day=today,run_count=case when run_day=today then run_count+1 else 1 end where id=l.id;
  return jsonb_build_object('code',200,'run',l.run_id,'parts',n,'rows',(select count(*)-1 from she_backup_private.chunks),
   'files',(select coalesce(jsonb_agg(jsonb_build_object('id',e->'id','key',e->'key','size',e->'size')),'[]'::jsonb) from jsonb_array_elements(coalesce(f,'[]'::jsonb)) e));
 end if;
 if p_action='part' then
  if l.run_id is distinct from (p_data->>'run')::uuid then return jsonb_build_object('code',409,'error','백업을 처음부터 다시 시작해야 합니다.');end if;
  select string_agg(line,E'\n' order by seq) into s from she_backup_private.chunks where part=(p_data->>'part')::int;
  if s is null then return jsonb_build_object('code',404,'error','없는 조각입니다.');end if;
  return jsonb_build_object('code',200,'text',s,'public_key',l.public_key);
 end if;
 if p_action='file' then
  select jsonb_build_object('code',200,'bucket',o.bucket_id,'name',o.name,'public_key',l.public_key) into m from storage.objects o where o.id=(p_data->>'id')::uuid;
  return coalesce(m,jsonb_build_object('code',404,'error','삭제된 첨부 파일입니다.'));
 end if;
 if p_action='finish' then
  delete from she_backup_private.chunks;
  update she_backup_private.links set last_at=now(),error_at=null,error_text=null,
   last_result=jsonb_build_object('rows',(p_data->>'rows')::int,'bytes',(p_data->>'bytes')::bigint,'files',(p_data->>'files')::int,'files_left',(p_data->>'files_left')::int,'kept',(p_data->>'kept')::int) where id=l.id;
  return jsonb_build_object('code',200);
 end if;
 if p_action='fail' then
  delete from she_backup_private.chunks;
  update she_backup_private.links set error_at=now(),error_text=left(p_data->>'error',300) where id=l.id;
  return jsonb_build_object('code',200);
 end if;
 return jsonb_build_object('code',400);
end$$;
revoke all on function she_backup_private.snapshot_sql() from public,anon,authenticated,service_role;
revoke all on function public.she_backup_admin(uuid,text,jsonb),public.she_backup_run(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.she_backup_admin(uuid,text,jsonb),public.she_backup_run(text,text,jsonb) to service_role;

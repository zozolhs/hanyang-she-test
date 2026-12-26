-- 20261227 structure: education screens read what they show instead of the whole roster and schedule.
-- Needs 20261227_roster_list.sql. The schedule row stays the only source of truth for events; the event table below
-- is derived from it by a trigger in the same transaction. The rules are copies of education-dashboard-core.js,
-- education-workflow.js, education-dashboard-lookup.js and education-monthly-quickview.js.
-- Rollback: supabase/rollback/20261227_roster_list_rollback.sql

-- localeCompare(…,'ko') and Intl.Collator('ko',{numeric:true}): equal strings stay equal, so the next rule decides.
do $c$ begin
 if not exists(select 1 from pg_collation c join pg_namespace n on n.oid=c.collnamespace where n.nspname='she_v24_internal' and collname='ko_text') then
  create collation she_v24_internal.ko_text (provider=icu,locale='ko',deterministic=false);
  create collation she_v24_internal.ko_number (provider=icu,locale='ko-u-kn-true',deterministic=false);
 end if;
end $c$;

create table if not exists public.she_v24_education_events(
 id text collate "C" primary key, ord integer not null, date text collate "C" not null,
 heavy boolean not null,   -- the light copy leaves something out
 light jsonb not null, item jsonb not null, item_md5 text not null
);
create table if not exists public.she_v24_education_events_state(
 one boolean primary key default true check(one), rev timestamptz not null, usable boolean not null, count integer not null, bytes bigint not null
);
-- Counts of one roster version, schedule version and day (no worker data).
create table if not exists public.she_v24_education_facets(rev timestamptz not null, sched timestamptz not null, day date not null, facets jsonb not null, primary key(rev,sched,day));
alter table public.she_v24_education_events enable row level security;
alter table public.she_v24_education_events_state enable row level security;
alter table public.she_v24_education_facets enable row level security;
revoke all on public.she_v24_education_events, public.she_v24_education_events_state, public.she_v24_education_facets from public, anon, authenticated;
grant select,insert,update,delete on public.she_v24_education_events, public.she_v24_education_events_state, public.she_v24_education_facets to service_role;
create index if not exists she_v24_education_events_date_idx on public.she_v24_education_events(date);

-- Lists of people are left out of the light copy; "people" is the number of different registered people.
create or replace function she_v24_internal.edu_light(p jsonb) returns jsonb language sql immutable parallel safe set search_path to '' as $f$
 select (p - array['attendeeKeys','participantKeys','attendees','attendeeOutcomes','attendeeActualHours','attendeeDetails','confirmedKeys'])
  ||jsonb_build_object('people',case when jsonb_typeof(coalesce(p->'attendeeKeys',p->'participantKeys',p->'attendees'))='array'
     then (select count(distinct case jsonb_typeof(k) when 'string' then k#>>'{}' else coalesce(nullif(k->>'key',''),k->>'uid') end) filter(where coalesce(case jsonb_typeof(k) when 'string' then k#>>'{}' else coalesce(nullif(k->>'key',''),k->>'uid') end,'')<>'')
      from jsonb_array_elements(coalesce(p->'attendeeKeys',p->'participantKeys',p->'attendees')) k) else 0 end)
$f$;
create or replace function she_v24_internal.edu_events_sync(p_items jsonb,p_rev timestamptz) returns void language plpgsql set search_path to '' as $f$
declare ok boolean;
begin
 ok:=jsonb_typeof(p_items)='array' and jsonb_array_length(p_items)>0;
 if ok then
  select count(*)=count(distinct e->>'id') filter(where jsonb_typeof(e)='object' and jsonb_typeof(e->'id')='string' and e->>'id'<>'') into ok from jsonb_array_elements(p_items) e;
 end if;
 if not ok then
  delete from public.she_v24_education_events;
 else
  delete from public.she_v24_education_events t where not exists(select 1 from jsonb_array_elements(p_items) e where e->>'id'=t.id);
  insert into public.she_v24_education_events as t(id,ord,date,heavy,light,item,item_md5)
  select x.id,x.n,x.d,true,she_v24_internal.edu_light(x.e),x.e,x.m from (
   select e->>'id' id,n::integer n,e,coalesce(nullif(e->>'date',''),e->>'educationDate','') d,md5(e::text) m from jsonb_array_elements(p_items) with ordinality q(e,n)) x
   left join public.she_v24_education_events c on c.id=x.id where c.id is null or c.item_md5<>x.m
  on conflict(id) do update set ord=excluded.ord,date=excluded.date,light=excluded.light,item=excluded.item,item_md5=excluded.item_md5;
  update public.she_v24_education_events t set ord=x.n from (select e->>'id' id,n::integer n from jsonb_array_elements(p_items) with ordinality q(e,n)) x where t.id=x.id and t.ord<>x.n;
 end if;
 insert into public.she_v24_education_events_state as s(one,rev,usable,count,bytes)
  values(true,p_rev,ok,case when jsonb_typeof(p_items)='array' then jsonb_array_length(p_items) else 0 end,octet_length(p_items::text))
  on conflict(one) do update set rev=excluded.rev,usable=excluded.usable,count=excluded.count,bytes=excluded.bytes;
end $f$;
create or replace function she_v24_internal.edu_events_changed() returns trigger language plpgsql set search_path to '' as $f$
begin
 if tg_op='UPDATE' and new.items is not distinct from old.items then
  update public.she_v24_education_events_state set rev=new.updated_at;
 else perform she_v24_internal.edu_events_sync(new.items,new.updated_at);end if;
 return null;
end $f$;
create or replace trigger she_v24_education_events_sync after insert or update on public.hanyang_safety_store_base for each row
 when (new.id='main_v1_edu_schedule') execute function she_v24_internal.edu_events_changed();
lock table public.hanyang_safety_store_base in share row exclusive mode;
select she_v24_internal.edu_events_sync(items,updated_at) from public.hanyang_safety_store_base where id='main_v1_edu_schedule';

-- People whose iris registration is held by health management: only the decision is ever sent, never the reason.
create or replace function she_v24_internal.edu_held() returns text[] language sql stable set search_path to '' as $f$
 select coalesce(array_agg(distinct worker_uid::text order by worker_uid::text),'{}') from public.she_v24_health_followup_cases where closed_on is null and status<>'cleared' $f$;
-- The same field allowlist as the whole education roster read.
create or replace function she_v24_internal.edu_worker(p jsonb,p_birth boolean,p_iris boolean) returns jsonb language sql immutable set search_path to '' as $f$
 select coalesce((select jsonb_object_agg(k,p->k) from unnest(array['uid','workerNo','name','company','job','resignDate','samsungStartDate','eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane']
  ||case when p_birth then array['birth'] else '{}'::text[] end) k where p ? k),'{}'::jsonb)||jsonb_build_object('irisEligible',p_iris) $f$;

-- People confirmed in a completed regular course of a month ('all' = every month).
create or replace function she_v24_internal.edu_regular(p_month text) returns table(key text,date text) language sql stable set search_path to '' as $f$
 select k#>>'{}',max(v.date) from public.she_v24_education_events v cross join lateral jsonb_array_elements(v.item->'confirmedKeys') k
 where coalesce(v.item->>'kind','')<>'iris' and v.item->>'category'='regular' and v.item->>'status'='completed' and coalesce(v.item->>'confirmedAt','')<>''
  and jsonb_typeof(v.item->'confirmedKeys')='array' and jsonb_typeof(k)='string' and she_v24_internal.js_date(v.date) is not null
  and she_v24_internal.js_trim(coalesce(nullif(v.item->>'title',''),v.item->>'name',''))<>''
  and (p_month='all' or left(v.date,8)=p_month||'-') group by 1 $f$;

create or replace function she_v24_internal.edu_facets(p_day date) returns jsonb language sql stable set search_path to '' as $f$
 with live as materialized (select l.uid,l.e_key,l.ord,l.e_done,row_number() over (partition by l.e_key order by l.ord) k from public.she_v24_roster_list l where l.e_named and not l.e_resigned),
 idx as materialized (select e_key,e_done from live where k=1),
 months as (select m.month,count(distinct m.key) n from (select left(v.date,7) as month,k#>>'{}' as key from public.she_v24_education_events v cross join lateral jsonb_array_elements(v.item->'confirmedKeys') k
   where coalesce(v.item->>'kind','')<>'iris' and v.item->>'category'='regular' and v.item->>'status'='completed' and coalesce(v.item->>'confirmedAt','')<>'' and jsonb_typeof(v.item->'confirmedKeys')='array'
    and jsonb_typeof(k)='string' and she_v24_internal.js_date(v.date) is not null and she_v24_internal.js_trim(coalesce(nullif(v.item->>'title',''),v.item->>'name',''))<>'') m join idx on idx.e_key=m.key group by 1)
 select jsonb_build_object('total',count(*),'active',count(*) filter(where not e_resigned),'completed',count(*) filter(where e_done),'expired',count(*) filter(where e_due_min<=p_day),
  'index',(select count(*) from idx),'incomplete',(select count(*) from idx where not e_done),
  'shadow',(select coalesce(jsonb_agg(uid),'[]'::jsonb) from live where k>1),
  'months',(select coalesce(jsonb_object_agg(month,n),'{}'::jsonb) from months),
  'regular_all',(select count(*) from she_v24_internal.edu_regular('all') a join idx on idx.e_key=a.key),
  'companies',(select coalesce(jsonb_agg(jsonb_build_object('company',c,'total',t,'completed',d,'expired',x) order by o),'[]'::jsonb) from
    (select case when e_company='' then '업체 미입력' else e_company end c,count(*) t,count(*) filter(where e_done) d,count(*) filter(where e_due_min<=p_day) x,min(ord) o from public.she_v24_roster_list group by 1) q))
 from public.she_v24_roster_list $f$;

create or replace function she_v24_internal.edu_clean(v text) returns text language sql immutable parallel safe set search_path to '' as $f$
 select lower(translate(she_v24_internal.js_nospace(normalize(v,NFKC)),E'\u200B\u200C\u200D','') collate "und-x-icu") $f$;

-- One request of an education screen. p_birth: the caller may read birth dates (roster permission), decided by the edge function.
create or replace function she_v24_internal.edu_people(p jsonb,p_birth boolean) returns jsonb language plpgsql stable set search_path to '' as $f$
declare v_rev timestamptz; v_sched timestamptz; v_day date; mode text:=p->>'mode'; held text[]; v_view text; f jsonb; fresh boolean:=false; shadow text[]; out_ jsonb;
 q text:=coalesce(p->>'search',''); course text:=coalesce(p->>'course',''); iris boolean:=p->>'kind'='iris'; keys text[]; v_lim integer; v_page integer; v_size integer; n bigint; n2 bigint; rows_ jsonb; ci integer; v_due text; v_status text; v_month text; v_first date;
 a_no text[]; a_name text[]; a_birth text[]; a_comp text[];
begin
 select updated_at into v_rev from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 if exists(select 1 from public.she_v24_education_events_state where not usable and count>0) then return jsonb_build_object('status','invalid');end if; -- unknown schedule format: the screen reads everything as before
 select rev into v_sched from public.she_v24_education_events_state where usable;
 v_day:=she_v24_internal.js_date(p->>'today');
 if v_day is null then return jsonb_build_object('status','invalid');end if;
 held:=she_v24_internal.edu_held();
 v_view:=md5(array_to_string(held,E'\u0001'))||case when p_birth then ':b' else ':r' end;
 if mode='overview' and p->>'if_view'=v_view and p ? 'if_updated_at' and (p->>'if_updated_at')::timestamptz=v_rev and p->>'if_day'=v_day::text
  and (p->>'if_schedule')::timestamptz is not distinct from v_sched and p->'by_company' is distinct from 'true'::jsonb then
  return jsonb_build_object('status','unchanged','updated_at',v_rev,'view',v_view);end if;
 select x.facets into f from public.she_v24_education_facets x where x.rev=v_rev and x.sched=coalesce(v_sched,'epoch'::timestamptz) and x.day=v_day;
 if f is null then f:=she_v24_internal.edu_facets(v_day);fresh:=true;end if;
 select coalesce(array_agg(x),'{}') into shadow from jsonb_array_elements_text(f->'shadow') x;
 out_:=jsonb_build_object('status','ok','updated_at',v_rev,'view',v_view,'schedule',v_sched)||case when fresh then jsonb_build_object('facets_fresh',f) else '{}'::jsonb end;

 if mode='overview' then
  return out_||jsonb_build_object('facets',f-'shadow'-case when p->'by_company'='true'::jsonb then 'shadow' else 'companies' end);
 elsif mode='keys' then
  -- every row of the asked people, in roster order (a number used twice returns both rows)
  if jsonb_typeof(p->'keys') is distinct from 'array' or jsonb_array_length(p->'keys')>2000 then return jsonb_build_object('status','invalid');end if;
  select coalesce(array_agg(distinct x),'{}') into keys from jsonb_array_elements_text(p->'keys') x;
  select coalesce(jsonb_agg(jsonb_build_object('ord',l.ord,'worker',she_v24_internal.edu_worker(w.item,p_birth,l.e_done and l.e_no_iris and not l.e_resigned and l.uid<>all(held))) order by l.ord),'[]'::jsonb) into rows_
  from public.she_v24_roster_list l join public.she_v24_roster_workers w on w.uid=l.uid where l.e_key=any(keys);
  return out_||jsonb_build_object('rows',rows_);
 elsif mode='window' then
  -- participantWindow(): the first matches in roster order and their number. The screen puts the selected people first
  -- itself: at most as many of these rows as are selected can be left out, so they always fill the list.
  v_lim:=least(200,greatest(1,coalesce((p->>'limit')::integer,55)));
  with m as materialized (select l.uid,l.ord from public.she_v24_roster_list l
    where l.e_named and not l.e_resigned and l.uid<>all(shadow) and (q='' or strpos(l.e_search,q)>0) and (not iris or (l.e_done and l.e_five and l.e_no_iris and l.uid<>all(held)))),
  pick as (select m.*,l.e_done and l.e_no_iris and l.uid<>all(held) ok from (select * from m order by ord limit v_lim) m join public.she_v24_roster_list l on l.uid=m.uid)
  select (select count(*) from m),(select coalesce(jsonb_agg(jsonb_build_object('ord',pick.ord,'worker',she_v24_internal.edu_worker(w.item,p_birth,pick.ok)) order by pick.ord),'[]'::jsonb) from pick join public.she_v24_roster_workers w on w.uid=pick.uid) into n,rows_;
  return out_||jsonb_build_object('count',n,'rows',rows_);
 elsif mode='select' then
  select coalesce(jsonb_agg(l.e_key order by l.ord),'[]'::jsonb) into rows_ from public.she_v24_roster_list l where l.e_named and not l.e_resigned and l.uid<>all(shadow)
   and (q='' or strpos(l.e_search,q)>0) and not (course='eduCrane' and l.e_welder);
  return out_||jsonb_build_object('keys',rows_);
 elsif mode='suggest' then
  if course='eduRegular' then
   select coalesce(jsonb_agg(l.e_key order by l.ord),'[]'::jsonb) into rows_ from public.she_v24_roster_list l where l.e_named and not l.e_resigned and l.uid<>all(shadow)
    and not exists(select 1 from she_v24_internal.edu_regular(p->>'month') r where r.key=l.e_key);
  else
   ci:=array_position(array['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane'],course);
   if ci is null then return jsonb_build_object('status','invalid');end if;
   select coalesce(jsonb_agg(l.e_key order by l.ord),'[]'::jsonb) into rows_ from public.she_v24_roster_list l where l.e_named and not l.e_resigned and l.uid<>all(shadow) and not (ci=8 and l.e_welder)
    and (l.e_dues[ci]<=v_day+7 or (l.e_dues[ci] is null and not (select she_v24_internal.edu_done(w.item->>course) from public.she_v24_roster_workers w where w.uid=l.uid)));
  end if;
  return out_||jsonb_build_object('keys',rows_);
 elsif mode in ('history','iris','scoped','month') then
  v_size:=case mode when 'scoped' then 25 when 'month' then 50 else 35 end;v_page:=greatest(0,coalesce((p->>'page')::integer,0));
  v_status:=coalesce(p->>'status','all');v_due:=coalesce(p->>'due','all');v_month:=coalesce(p->>'month','');
  with reg as materialized (select r.key,r.date from she_v24_internal.edu_regular(v_month) r where mode='month'),
  m as materialized (select l.uid,l.ord,l.e_resigned,l.e_company,l.e_number,l.e_name,l.company,l.e_done and l.e_no_iris and not l.e_resigned and l.uid<>all(held) ok,reg.date reg_date,due.d due,
    case when mode='month' then (select coalesce(nullif(w.item->>'workerNo',''),'—') from public.she_v24_roster_workers w where w.uid=l.uid) end shown_no -- as written, spaces included
   from public.she_v24_roster_list l left join reg on reg.key=l.e_key
   left join lateral (select min(d) d from unnest(l.e_dues) with ordinality u(d,i) where v_due<>'all' and mode='history' and d is not null and not (i=8 and l.e_welder) and not l.e_resigned
     and case v_due when 'expired' then d<=v_day when 'week' then d>v_day and d<=v_day+7 when 'month1' then d>v_day and d<=(v_day+interval '1 month')::date when 'month2' then d>v_day and d<=(v_day+interval '2 months')::date else d>v_day end) due on true
   where case mode
    when 'history' then (v_status<>'active' or not l.e_resigned) and (v_status<>'resigned' or l.e_resigned) and (v_status<>'complete' or l.e_done) and (v_status<>'incomplete' or not l.e_done)
     and (q='' or strpos(l.e_lookup,q)>0 or (p_birth and strpos(l.e_birth,q)>0)) and (v_due='all' or due.d is not null)
    when 'iris' then not l.e_resigned and l.e_no_iris and l.e_done and l.uid<>all(held) and (q='' or strpos(l.e_lookup,q)>0 or (p_birth and strpos(l.e_birth,q)>0))
    when 'scoped' then q='' or strpos(lower(l.e_name collate "und-x-icu"),q)>0 or strpos(lower(l.e_company collate "und-x-icu"),q)>0 or strpos(lower(l.job collate "und-x-icu"),q)>0 or strpos(lower(l.e_number collate "und-x-icu"),q)>0
    else l.e_named and not l.e_resigned and l.uid<>all(shadow) and (v_status<>'completed' or reg.date is not null) and (v_status<>'pending' or reg.date is null)
     and (q='' or strpos(l.e_lookup,q)>0 or (p_birth and strpos(l.e_birth,q)>0) or (q='—' and (l.e_number='' or l.company='' or not p_birth or l.e_birth=''))) end),
  c as (select count(*) total from m),
  pg as (select least(v_page,greatest(0,(c.total-1)/v_size)::integer) page from c),
  o as (select m.*,row_number() over (order by case when mode='history' then due end nulls first,case when mode='history' then e_resigned end nulls first,case when mode='month' then reg_date is not null end nulls first,
     case mode when 'scoped' then '' when 'month' then case when company='' then '—' else company end else e_company end collate she_v24_internal.ko_text,
     case mode when 'scoped' then '' when 'month' then shown_no else e_number end collate she_v24_internal.ko_number,
     case mode when 'iris' then e_name else '' end collate she_v24_internal.ko_text,ord) k from m),
  z as (select o.* from o,pg where o.k>pg.page*v_size and o.k<=(pg.page+1)*v_size)
  select (select total from c),(select page from pg),(select coalesce(jsonb_agg(she_v24_internal.edu_worker(w.item,p_birth,z.ok)||case when z.reg_date is null then '{}'::jsonb else jsonb_build_object('regular',z.reg_date) end order by z.k),'[]'::jsonb) from z join public.she_v24_roster_workers w on w.uid=z.uid),(select min(due) from m)
  into n,v_page,rows_,v_first;
  out_:=out_||jsonb_build_object('first_due',v_first,'matched',n,'page',v_page,'rows',rows_,'total',f->'total','active',f->'active','index',f->'index');
  if mode='iris' then
   select count(*) into n2 from public.she_v24_roster_list l where not l.e_resigned and l.e_no_iris and l.e_done and l.uid<>all(held);out_:=out_||jsonb_build_object('all',n2);
  elsif mode='month' then out_:=out_||jsonb_build_object('done',coalesce((f->'months'->>v_month)::bigint,0));
  end if;
  return out_;
 elsif mode='match' then
  -- every worker an uploaded row can match: the same number, or two equal details of name, birth date and company
  select coalesce(array_agg(x),'{}') into a_no from jsonb_array_elements_text(p->'numbers') x where x<>'';
  select coalesce(array_agg(x),'{}') into a_name from jsonb_array_elements_text(p->'names') x where x<>'';
  select coalesce(array_agg(x),'{}') into a_birth from jsonb_array_elements_text(p->'births') x where x<>'' and p_birth;
  select coalesce(array_agg(x),'{}') into a_comp from jsonb_array_elements_text(p->'companies') x where x<>'';
  if greatest(cardinality(a_no),cardinality(a_name),cardinality(a_birth),cardinality(a_comp))>2000 then return jsonb_build_object('status','invalid');end if;
  with k as materialized (select l.uid,l.ord,l.e_key,regexp_replace(l.e_number,'[^0-9]','','g') no,she_v24_internal.edu_clean(l.e_name) nm,regexp_replace(l.e_birth,'[^0-9]','','g') b,
     regexp_replace(she_v24_internal.edu_clean(l.company),'(\(주\)|㈜|주식회사|\(유\)|유한회사)','','g') co,l.e_done and l.e_no_iris and not l.e_resigned and l.uid<>all(held) ok from public.she_v24_roster_list l),
  v as (select uid,ord,ok,e_key,length(no) between 1 and 8 and lpad(no,8,'0')=any(a_no) hit,(nm=any(a_name))::integer+((case when length(b)=8 and b ~ '^(19|20)' then substr(b,3) when length(b)=6 then b else '' end)=any(a_birth))::integer+(co=any(a_comp))::integer votes from k),
  t as (select uid,ord,ok,hit,sum(votes) over (partition by e_key) votes from v) -- the screen counts per person key, also when two rows share it
  select coalesce(jsonb_agg(jsonb_build_object('ord',t.ord,'worker',she_v24_internal.edu_worker(w.item,p_birth,t.ok)) order by t.ord),'[]'::jsonb) into rows_ from t join public.she_v24_roster_workers w on w.uid=t.uid where t.hit or t.votes>=2;
  return out_||jsonb_build_object('rows',rows_);
 end if;
 return jsonb_build_object('status','invalid');
end $f$;
create or replace function public.she_v24_education_people(p jsonb,p_birth boolean) returns jsonb language plpgsql set search_path to '' as $f$
declare r jsonb;
begin
 r:=she_v24_internal.edu_people(p,p_birth is true);
 if r ? 'facets_fresh' then
  insert into public.she_v24_education_facets(rev,sched,day,facets) values((r->>'updated_at')::timestamptz,coalesce((r->>'schedule')::timestamptz,'epoch'::timestamptz),she_v24_internal.js_date(p->>'today'),r->'facets_fresh') on conflict do nothing;
  delete from public.she_v24_education_facets where rev<(r->>'updated_at')::timestamptz or sched<(r->>'schedule')::timestamptz or day<she_v24_internal.js_date(p->>'today')-2;
  r:=r-'facets_fresh';
 end if;
 return r;
end $f$;

-- The schedule: every event, with the people lists only for the asked period, open work and the newest events.
-- A small schedule is sent whole (p.whole_below bytes), because one answer is then the cheapest way.
create or replace function public.she_v24_education_schedule(p jsonb) returns jsonb language plpgsql stable set search_path to '' as $f$
declare b record; st public.she_v24_education_events_state%rowtype; whole boolean; ids text[]; rows_ jsonb;
begin
 select updated_at,documents into b from public.hanyang_safety_store_base where id='main_v1_edu_schedule';
 if not found then return jsonb_build_object('status','not_found');end if;
 select * into st from public.she_v24_education_events_state;
 if not found or not st.usable or st.rev<>b.updated_at then return jsonb_build_object('status','whole','updated_at',b.updated_at);end if;
 if jsonb_typeof(p->'ids')='array' then
  if jsonb_array_length(p->'ids')>500 then return jsonb_build_object('status','invalid');end if;
  select array_agg(x) into ids from jsonb_array_elements_text(p->'ids') x;
  select coalesce(jsonb_agg(jsonb_build_object('stamp',e.item_md5,'item',e.item) order by e.ord),'[]'::jsonb) into rows_ from public.she_v24_education_events e where e.id=any(coalesce(ids,'{}'));
  return jsonb_build_object('status','ok','updated_at',b.updated_at,'events',rows_);
 end if;
 if p ? 'if_updated_at' and (p->>'if_updated_at')::timestamptz=b.updated_at then return jsonb_build_object('status','unchanged','updated_at',b.updated_at);end if;
 whole:=st.bytes<coalesce((p->>'whole_below')::bigint,0);
 with n as (select id,row_number() over (order by date desc,ord desc) k from public.she_v24_education_events)
 select coalesce(jsonb_agg(case when whole or e.date between coalesce(p->>'from','') and coalesce(p->>'to','') or n.k<=30
    or (coalesce(e.light->>'status','scheduled') not in ('completed','cancelled') and coalesce(e.light->>'irisProgress','')<>'completed')
   then jsonb_build_object('stamp',e.item_md5,'item',e.item) else jsonb_build_object('stamp',e.item_md5,'light',e.light) end order by e.ord),'[]'::jsonb) into rows_
 from public.she_v24_education_events e join n on n.id=e.id;
 return jsonb_build_object('status','ok','updated_at',b.updated_at,'documents',b.documents,'reports_stamp',md5(coalesce(b.documents->0->'reports','[]'::jsonb)::text),'events',rows_);
end $f$;

-- Save of changed events only. Each one names the stored text it was based on (stamp); an event somebody else changed or
-- removed since refuses the whole save. Events that are not named are never touched, loaded or not.
create or replace function public.she_v24_education_commit_events(p_actor uuid,p jsonb) returns jsonb language plpgsql set search_path to '' as $f$
declare cur public.hanyang_safety_store_base%rowtype; bad jsonb; v_items jsonb; v_docs jsonb; head jsonb; res jsonb; v_ops jsonb:=p->'ops'; changed boolean;
begin
 if p_actor is null or jsonb_typeof(v_ops) is distinct from 'array' or jsonb_array_length(v_ops)>500 or jsonb_typeof(p->'meta') is distinct from 'object' or octet_length((p->'meta')::text)>1000000
  or (jsonb_array_length(v_ops)=0 and not (p->'meta' ? 'reports'))
  or exists(select 1 from jsonb_array_elements(v_ops) o where jsonb_typeof(o) is distinct from 'object' or jsonb_typeof(o->'id') is distinct from 'string' or length(o->>'id') not between 1 and 150
   or (o ? 'item' and (jsonb_typeof(o->'item') is distinct from 'object' or o->'item'->>'id' is distinct from o->>'id' or o->'item' ? 'people'))
   or (not o ? 'item' and coalesce(o->>'stamp','')='') or coalesce(o->>'stamp','') !~ '^([0-9a-f]{32})?$')
  or (select count(distinct o->>'id') from jsonb_array_elements(v_ops) o)<>jsonb_array_length(v_ops) then return jsonb_build_object('status','invalid');end if;
 select * into cur from public.hanyang_safety_store_base where id='main_v1_edu_schedule' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if not exists(select 1 from public.she_v24_education_events_state where usable and rev=cur.updated_at) and jsonb_array_length(cur.items)>0 then return jsonb_build_object('status','whole');end if;
 select coalesce(jsonb_agg(o->>'id'),'[]'::jsonb) into bad from jsonb_array_elements(v_ops) o left join public.she_v24_education_events e on e.id=o->>'id'
  where case when not o ? 'item' then e.id is not null and e.item_md5<>o->>'stamp'
   when md5((o->'item')::text)=e.item_md5 then false when coalesce(o->>'stamp','')='' then e.id is not null else e.id is null or e.item_md5<>o->>'stamp' end;
 head:=case when jsonb_typeof(cur.documents->0)='object' then cur.documents->0 else '{}'::jsonb end;
 if p->'meta' ? 'reports' and md5(coalesce(head->'reports','[]'::jsonb)::text)<>coalesce(p->'meta'->>'reports_stamp','') and coalesce(head->'reports','[]'::jsonb) is distinct from p->'meta'->'reports' then bad:=bad||'"reports"'::jsonb;end if;
 if bad<>'[]'::jsonb then return jsonb_build_object('status','conflict','updated_at',cur.updated_at,'ids',bad);end if;
 with o as (select value,ordinality n from jsonb_array_elements(v_ops) with ordinality),
 a as (select coalesce(o.value->'item',c.e) e,c.n from jsonb_array_elements(cur.items) with ordinality c(e,n) left join o on o.value->>'id'=c.e->>'id' where o.value is null or o.value ? 'item'
  union all select o.value->'item',1000000+o.n from o where o.value ? 'item' and not exists(select 1 from jsonb_array_elements(cur.items) c where c->>'id'=o.value->>'id'))
 select coalesce(jsonb_agg(e order by coalesce(nullif(e->>'date',''),e->>'educationDate',''),coalesce(nullif(e->>'startTime',''),nullif(e->>'start',''),'09:00'),
   she_v24_internal.js_trim(coalesce(nullif(e->>'title',''),e->>'name','')) collate she_v24_internal.ko_text,n),'[]'::jsonb) into v_items from a;
 changed:=v_items is distinct from cur.items or (p->'meta' ? 'reports' and coalesce(head->'reports','[]'::jsonb) is distinct from p->'meta'->'reports');
 if not changed then return jsonb_build_object('status','ok','updated_at',cur.updated_at,'unchanged',true,'base',cur.updated_at);end if;
 v_docs:=jsonb_build_array(head||((p->'meta')-'reports_stamp')||jsonb_build_object('__schema','hanyang_edu_schedule_v2','itemCount',jsonb_array_length(v_items)))||coalesce((select jsonb_agg(d order by n) from jsonb_array_elements(cur.documents) with ordinality x(d,n) where n>1),'[]'::jsonb);
 res:=public.she_v24_cas_update_store('main_v1_edu_schedule',cur.updated_at,v_docs,v_items,cur.users,p_actor);
 return res||jsonb_build_object('base',cur.updated_at,'documents',v_docs,'reports_stamp',md5(coalesce(v_docs->0->'reports','[]'::jsonb)::text),'stamps',(select coalesce(jsonb_object_agg(e.id,e.item_md5),'{}'::jsonb) from public.she_v24_education_events e join jsonb_array_elements(v_ops) o on o->>'id'=e.id));
end $f$;

do $g$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='public' and p.proname in ('she_v24_education_people','she_v24_education_schedule','she_v24_education_commit_events'))
   or (n.nspname='she_v24_internal' and p.proname in ('edu_light','edu_events_sync','edu_events_changed','edu_held','edu_worker','edu_regular','edu_facets','edu_clean','edu_people')) loop
  execute format('revoke all on function %s from public',f);
  if exists(select 1 from pg_roles where rolname='anon') then execute format('revoke all on function %s from anon, authenticated',f);end if;
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $g$;

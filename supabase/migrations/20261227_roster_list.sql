-- 20261227 structure: one narrow, searchable row per worker beside the roster rows.
-- The roster rows (she_v24_roster_workers) stay the only source of truth; this table is derived from them by
-- triggers in the same transaction, so every existing save path keeps working and keeps it current.
-- It lets the server search, filter, sort and count the whole roster without reading the roster JSON.
-- The rules are copies of the browser rules in roster-dashboard-core.js, roster-smart-view.js and
-- education-dashboard-core.js and are compared with them by qa/roster-list-parity.mjs.
-- Rollback: supabase/rollback/20261227_roster_list_rollback.sql (drops only what this file adds).

-- JavaScript String.prototype.trim / \s characters.
create or replace function she_v24_internal.js_ws() returns text language sql immutable parallel safe set search_path to ''
as $f$ select E'\t\n\u000B\f\r \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF' $f$;
create or replace function she_v24_internal.js_trim(v text) returns text language sql immutable parallel safe
as $f$ select btrim(v, E'\t\n\u000B\f\r \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') $f$;
create or replace function she_v24_internal.js_nospace(v text) returns text language sql immutable parallel safe
as $f$ select translate(v, E'\t\n\u000B\f\r \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF', '') $f$;
-- NFKC + toLowerCase (ICU root rules, the same special cases as the browser).
create or replace function she_v24_internal.js_fold(v text) returns text language sql immutable parallel safe
as $f$ select lower(normalize(v, NFKC) collate "und-x-icu") $f$;
-- strictDate(): exact YYYY-MM-DD, real calendar day, year 100 or later (JavaScript maps 0-99 to 1900-1999).
create or replace function she_v24_internal.js_date(v text) returns date language plpgsql immutable parallel safe set search_path to ''
as $f$
declare y integer; m integer; d integer;
begin
 if v is null or v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
 y:=substr(v,1,4)::integer; m:=substr(v,6,2)::integer; d:=substr(v,9,2)::integer;
 if y<100 or m not between 1 and 12 or d<1 or d>31 then return null; end if;
 if d>28 and d>extract(day from (make_date(y,m,1)+interval '1 month'-interval '1 day'))::integer then return null; end if;
 return make_date(y,m,d);
end $f$;
-- parseEducation()/educationState(): incomplete course with a date falls due two calendar months later (else null).
create or replace function she_v24_internal.edu_due(v text) returns date language plpgsql immutable parallel safe set search_path to ''
as $f$
declare h text; d date;
begin
 if v is null or v='' then return null; end if;
 h:=(regexp_match(v,E'(?:^|[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF])([0-9]+(?:[.][0-9]+)?)[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*[hH](?![A-Za-z0-9_])'))[1];
 if h is not null and h::numeric>=8 then return null; end if;
 d:=she_v24_internal.js_date((regexp_match(v,'(?<![A-Za-z0-9_])([0-9]{4}-[0-9]{2}-[0-9]{2})(?![A-Za-z0-9_])'))[1]);
 return (d+interval '2 months')::date;
end $f$;
create or replace function she_v24_internal.edu_done(v text) returns boolean language plpgsql immutable parallel safe set search_path to ''
as $f$
begin
 if v is null or v='' then return false; end if;
 return coalesce(((regexp_match(v,E'(?:^|[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF])([0-9]+(?:[.][0-9]+)?)[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*[hH](?![A-Za-z0-9_])'))[1])::numeric>=8,false);
end $f$;
-- hasValidEducationEntry()/matchesEducationHours(): hours of an exact "YYYY-MM-DD Nh" entry (else null).
create or replace function she_v24_internal.edu_hours(v text) returns numeric language plpgsql immutable parallel safe set search_path to ''
as $f$
declare m text[];
begin
 if v is null or v='' then return null; end if;
 m:=regexp_match(she_v24_internal.js_trim(v),E'^([0-9]{4}-[0-9]{2}-[0-9]{2})[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+([0-9]+(?:[.][0-9]+)?)[hH]$');
 if m is null or she_v24_internal.js_date(m[1]) is null or m[2]::numeric<=0 then return null; end if;
 return m[2]::numeric;
end $f$;

create table if not exists public.she_v24_roster_list(
 uid text primary key,
 ord bigint,
 company text collate "C" not null, job text collate "C" not null, process text collate "C" not null,
 batch text collate "C",              -- rosterBatchValue(): '8차', '' = blank, null = not a batch
 batch_sort integer,                  -- number used by the batch column sort
 welder boolean not null,
 resigned_always boolean not null,    -- resigned whatever the day is
 rehire_after date,                   -- resigned only until this rehire day (null when resigned_always or never resigned)
 no_iris boolean not null,            -- no iris registration date
 five_done boolean not null,          -- the five required courses are complete (normalized values)
 hours numeric[] not null,            -- exact hours by course, order of she_v24_internal.edu_hour_keys()
 dues date[] not null,                -- due days of incomplete courses
 due_min date,
 sort_supervisor date, sort_other date, sort_iris date,
 bad text,                            -- why the browser refuses to save this row (null when it is fine)
 number_key text collate "C" not null, person_key text collate "C" not null,
 search text collate "C" not null, smart text collate "C" not null,
 -- education screens read the stored item, not the normalized one
 e_key text collate "C" not null, e_named boolean not null, e_resigned boolean not null,
 e_company text collate "C" not null, e_number text collate "C" not null, e_name text collate "C" not null,
 e_five boolean not null, e_done boolean not null, e_welder boolean not null,
 e_dues date[] not null, e_due_min date,
 e_no_iris boolean not null,
 e_search text collate "C" not null,  -- name, company, worker number, job (lower case, one space between)
 e_lookup text collate "C" not null,  -- worker number, name, company (NFKC lower case, \u0001 between)
 e_birth text collate "C" not null
);
alter table public.she_v24_roster_list enable row level security;
revoke all on public.she_v24_roster_list from public, anon, authenticated;
grant select, insert, update, delete on public.she_v24_roster_list to service_role;

create or replace function she_v24_internal.edu_hour_keys() returns text[] language sql immutable parallel safe
as $f$ select array['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane','eduCommonSupervisor','eduCommonOther','eduMsds'] $f$;

-- One worker item -> its list row (ord is filled by the order trigger).
create or replace function she_v24_internal.roster_derive(p jsonb) returns public.she_v24_roster_list
language plpgsql immutable set search_path to '' as $f$
declare r public.she_v24_roster_list; job_key text; canonical text; sup text; oth text; common text; phone text; pd text; m text[];
 resign text; rehire text; dr date; dh date; k text; v text; vals text[]; i integer; d date; no text; nm text; b text; raw text; e_company_raw text;
begin
 r.uid:=p->>'uid';
 r.company:=coalesce(p->>'company','');r.job:=coalesce(p->>'job','');r.process:=coalesce(p->>'process','');
 -- normalizeRecord(): the canonical common course belongs to the role of the job
 job_key:=translate(she_v24_internal.js_nospace(normalize(r.job,NFKC)),E'\u200B\u200C\u200D','');
 canonical:=she_v24_internal.js_trim(coalesce(p->>'eduCommon',''));
 sup:=coalesce(p->>'eduCommonSupervisor','');oth:=coalesce(p->>'eduCommonOther','');
 if job_key in ('관리감독자(협력사)','공사관리자(협력사)') then
  if job_key='공사관리자(협력사)' and canonical<>'' and she_v24_internal.js_trim(sup)='' and she_v24_internal.js_trim(oth)=canonical then sup:=canonical;oth:='';end if;
  if p ? 'eduCommon' then sup:=canonical;end if;
  common:=she_v24_internal.js_trim(sup);
 else
  if p ? 'eduCommon' then oth:=canonical;end if;
  common:=she_v24_internal.js_trim(oth);
 end if;
 r.welder:=translate(job_key,E'\u2060','')='용접공';
 raw:=she_v24_internal.js_trim(normalize(coalesce(p->>'educationBatch',''),NFKC));
 if raw='' then r.batch:='';
 else
  m:=regexp_match(raw,E'^([1-9][0-9]{0,3})(?:[\\t\\n\\v\\f\\r \u1680\u2028\u2029\uFEFF]*차(?:[\\t\\n\\v\\f\\r \u1680\u2028\u2029\uFEFF]*수)?)?$');
  r.batch:=case when m is null then null else m[1]||'차' end;
 end if;
 m:=regexp_match(normalize(she_v24_internal.js_trim(coalesce(p->>'educationBatch','')),NFKC),E'^([1-9][0-9]{0,3})[\\t\\n\\v\\f\\r \u1680\u2028\u2029\uFEFF]*차?$');
 r.batch_sort:=m[1]::integer;
 -- rosterCurrentlyResigned()
 resign:=she_v24_internal.js_trim(coalesce(p->>'resignDate',''));rehire:=she_v24_internal.js_trim(coalesce(p->>'rehireDate',''));
 dr:=she_v24_internal.js_date(resign);dh:=she_v24_internal.js_date(rehire);
 r.resigned_always:=resign<>'' and (dr is null or dh is null or dh<=dr);
 r.rehire_after:=case when resign<>'' and not r.resigned_always then dh end;
 v:=she_v24_internal.js_trim(coalesce(p->>'samsungStartDate',''));
 r.no_iris:=v='';r.sort_iris:=she_v24_internal.js_date(v);
 r.sort_supervisor:=she_v24_internal.js_date((regexp_match(sup,'(?<![A-Za-z0-9_])([0-9]{4}-[0-9]{2}-[0-9]{2})(?![A-Za-z0-9_])'))[1]);
 r.sort_other:=she_v24_internal.js_date((regexp_match(oth,'(?<![A-Za-z0-9_])([0-9]{4}-[0-9]{2}-[0-9]{2})(?![A-Za-z0-9_])'))[1]);
 vals:=array[common,coalesce(p->>'edu13ho',''),coalesce(p->>'edu38ho',''),coalesce(p->>'edu4ho',''),coalesce(p->>'edu35ho',''),
  coalesce(p->>'eduClosed',''),coalesce(p->>'edu2ho',''),coalesce(p->>'eduCrane',''),sup,oth,coalesce(p->>'eduMsds','')];
 r.dues:='{}';r.hours:=array_fill(null::numeric,array[11]);r.five_done:=true;
 for i in 1..11 loop
  if vals[i]<>'' then r.hours[i]:=she_v24_internal.edu_hours(vals[i]);end if;
  if i<=5 and r.five_done and not she_v24_internal.edu_done(vals[i]) then r.five_done:=false;end if;
  if i<=8 and vals[i]<>'' and not (i=8 and r.welder) then
   d:=she_v24_internal.edu_due(vals[i]);
   if d is not null and not d=any(r.dues) then r.dues:=r.dues||d;end if;
  end if;
 end loop;
 select min(x) into r.due_min from unnest(r.dues) x;
 -- validateRecordsForSave()
 if r.batch is null then r.bad:='의 차수 형식 오류';end if;
 for i in 1..11 loop
  exit when r.bad is not null;
  v:=she_v24_internal.js_trim(vals[i]);
  if v<>'' and r.hours[i] is null then r.bad:='의 교육 입력 형식이 올바르지 않습니다: '||v;end if;
 end loop;
 foreach k in array array['resignDate','rehireDate','samsungStartDate','educationStartDate','eduRegular'] loop
  exit when r.bad is not null;
  v:=she_v24_internal.js_trim(coalesce(p->>k,''));
  if v<>'' and she_v24_internal.js_date(v) is null then r.bad:='의 날짜를 확인해 주세요: '||v;end if;
 end loop;
 -- rosterIdentity()
 no:=upper(translate(she_v24_internal.js_nospace(normalize(coalesce(p->>'workerNo',''),NFKC)),'-','') collate "und-x-icu");
 r.number_key:=case when no='' then '' else 'N:'||no end;
 nm:=lower(she_v24_internal.js_nospace(normalize(coalesce(p->>'name',''),NFKC)) collate "und-x-icu");
 b:=regexp_replace(coalesce(p->>'birth',''),'[^0-9]','','g');
 b:=case length(b) when 8 then substr(b,3) when 6 then b else '' end;
 r.person_key:=case when nm='' or b='' then '' else 'P:'||nm||'|'||b end;
 -- recordSearchText()
 phone:=coalesce(p->>'phone','');
 m:=regexp_match(she_v24_internal.js_trim(phone),'^(01[016789])-?([0-9]{4})-?([0-9]{4})$');
 pd:=case when m is null then phone else m[1]||'-'||m[2]||'-'||m[3] end;
 r.search:=she_v24_internal.js_fold(concat_ws(E'\u0001',coalesce(p->>'workerNo',''),coalesce(p->>'name',''),coalesce(p->>'birth',''),coalesce(p->>'gender',''),coalesce(p->>'blood',''),
  coalesce(p->>'educationType',''),r.process,r.company,r.job,coalesce(p->>'educationBatch',''),coalesce(p->>'educationStartDate',''),coalesce(p->>'samsungStartDate',''),phone,coalesce(p->>'phoneModel',''),
  sup,oth,coalesce(p->>'edu13ho',''),coalesce(p->>'edu38ho',''),coalesce(p->>'eduMsds',''),coalesce(p->>'edu4ho',''),coalesce(p->>'edu35ho',''),coalesce(p->>'edu2ho',''),coalesce(p->>'eduCrane',''),
  coalesce(p->>'eduClosed',''),coalesce(p->>'eduRegular',''),coalesce(p->>'rehireDate',''),coalesce(p->>'resignDate',''),coalesce(p->>'experienceUnder1',''),coalesce(p->>'qualificationStatus',''),
  coalesce(p->>'notes',''),coalesce(p->>'employeeId',''),pd,replace(pd,'-','')));
 r.smart:=she_v24_internal.js_fold(concat_ws(' ',coalesce(p->>'name',''),coalesce(p->>'workerNo',''),r.company,r.job,r.process,coalesce(p->>'phoneModel','')));
 -- education screens: values as stored
 no:=she_v24_internal.js_trim(coalesce(p->>'workerNo',''));
 r.e_key:=case when no<>'' then 'worker:'||no else 'uid:'||she_v24_internal.js_trim(coalesce(p->>'uid','')) end;
 r.e_named:=coalesce(p->>'name','')<>'';r.e_resigned:=resign<>'';
 e_company_raw:=she_v24_internal.js_trim(r.company);r.e_company:=e_company_raw;r.e_number:=no;r.e_name:=she_v24_internal.js_trim(coalesce(p->>'name',''));
 r.e_welder:=translate(she_v24_internal.js_nospace(r.job),E'\u200B\u200C\u200D','')='용접공';
 vals[1]:=coalesce(p->>'eduCommon','');
 r.e_dues:='{}';r.e_five:=true;r.e_done:=true;
 for i in 1..8 loop
  if i<=5 then
   if r.e_done and not she_v24_internal.edu_done(vals[i]) then r.e_done:=false;end if;
   if r.e_five and not coalesce(((regexp_match(vals[i],E'(?<![A-Za-z0-9_])([0-9]+(?:[.][0-9]+)?)[\\t\\n\\v\\f\\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*[hH](?![A-Za-z0-9_])'))[1])::numeric>=8,false) then r.e_five:=false;end if;
  end if;
  if vals[i]<>'' then
   d:=she_v24_internal.edu_due(vals[i]);
   -- always eight entries; readers skip the last one (crane) for a welder where the screen does
   if d is not null then r.e_dues:=r.e_dues||d;else r.e_dues:=r.e_dues||null::date;end if;
  else r.e_dues:=r.e_dues||null::date;end if;
 end loop;
 select min(x) into r.e_due_min from unnest(r.e_dues) x;
 r.e_no_iris:=r.no_iris;
 r.e_search:=lower(concat_ws(' ',coalesce(p->>'name',''),r.company,coalesce(p->>'workerNo',''),r.job) collate "und-x-icu");
 r.e_lookup:=concat_ws(E'\u0001',she_v24_internal.js_fold(no),she_v24_internal.js_fold(r.e_name),she_v24_internal.js_fold(e_company_raw));
 r.e_birth:=she_v24_internal.js_fold(she_v24_internal.js_trim(coalesce(p->>'birth','')));
 return r;
end $f$;

-- Keep the list current: same transaction as the roster rows, whole statements at once.
create or replace function she_v24_internal.roster_list_upsert() returns trigger language plpgsql set search_path to '' as $f$
begin
 insert into public.she_v24_roster_list as l
 select (d).* from (select she_v24_internal.roster_derive(n.item) d from new_rows n offset 0) x
 on conflict (uid) do update set company=excluded.company,job=excluded.job,process=excluded.process,batch=excluded.batch,batch_sort=excluded.batch_sort,
  welder=excluded.welder,resigned_always=excluded.resigned_always,rehire_after=excluded.rehire_after,no_iris=excluded.no_iris,five_done=excluded.five_done,
  hours=excluded.hours,dues=excluded.dues,due_min=excluded.due_min,sort_supervisor=excluded.sort_supervisor,sort_other=excluded.sort_other,sort_iris=excluded.sort_iris,bad=excluded.bad,
  number_key=excluded.number_key,person_key=excluded.person_key,search=excluded.search,smart=excluded.smart,e_key=excluded.e_key,e_named=excluded.e_named,
  e_resigned=excluded.e_resigned,e_company=excluded.e_company,e_number=excluded.e_number,e_name=excluded.e_name,e_five=excluded.e_five,e_done=excluded.e_done,
  e_welder=excluded.e_welder,e_dues=excluded.e_dues,e_due_min=excluded.e_due_min,e_no_iris=excluded.e_no_iris,e_search=excluded.e_search,
  e_lookup=excluded.e_lookup,e_birth=excluded.e_birth;
 return null;
end $f$;
create or replace function she_v24_internal.roster_list_delete() returns trigger language plpgsql set search_path to '' as $f$
begin
 delete from public.she_v24_roster_list l using old_rows o where l.uid=o.uid;
 return null;
end $f$;
-- The order is stored as one array of uids. Positions keep their relative order with gaps, so a deleted worker
-- does not renumber everyone behind it; only a real reorder does.
create or replace function she_v24_internal.roster_list_order(p_order jsonb) returns void language plpgsql set search_path to '' as $f$
declare broken boolean; v_top bigint;
begin
 with o as materialized (select e.uid,e.n,l.ord from jsonb_array_elements_text(p_order) with ordinality e(uid,n) join public.she_v24_roster_list l on l.uid=e.uid),
 s as (select n,ord,lag(ord) over (order by n) prev,max(ord) over () top,max(n) filter(where ord is not null) over () last_known from o)
 select coalesce(bool_or(ord is not null and prev is not null and ord<=prev) or bool_or(ord is null and n<last_known),false),coalesce(max(top),0) into broken,v_top from s;
 if broken then
  update public.she_v24_roster_list l set ord=e.n*10 from jsonb_array_elements_text(p_order) with ordinality e(uid,n) where l.uid=e.uid and l.ord is distinct from e.n*10;
 else
  update public.she_v24_roster_list l set ord=v_top+x.k*10
  from (select e.uid,row_number() over (order by e.n) k from jsonb_array_elements_text(p_order) with ordinality e(uid,n)
        join public.she_v24_roster_list n0 on n0.uid=e.uid where n0.ord is null) x where l.uid=x.uid;
 end if;
end $f$;
create or replace function she_v24_internal.roster_list_reorder() returns trigger language plpgsql set search_path to '' as $f$
begin
 if new.rev=(select max(rev) from public.she_v24_roster_revisions) then perform she_v24_internal.roster_list_order(new.order_uids);end if;
 return null;
end $f$;
create or replace trigger she_v24_roster_list_ins after insert on public.she_v24_roster_workers referencing new table as new_rows for each statement execute function she_v24_internal.roster_list_upsert();
create or replace trigger she_v24_roster_list_upd after update on public.she_v24_roster_workers referencing new table as new_rows for each statement execute function she_v24_internal.roster_list_upsert();
create or replace trigger she_v24_roster_list_del after delete on public.she_v24_roster_workers referencing old table as old_rows for each statement execute function she_v24_internal.roster_list_delete();
create or replace trigger she_v24_roster_list_ord after insert or update of order_uids on public.she_v24_roster_revisions for each row when (new.order_uids is not null) execute function she_v24_internal.roster_list_reorder();

-- Counts and drop-down values of one roster version on one day (companies, jobs, trades and counts; no worker data).
create table if not exists public.she_v24_roster_facets(rev timestamptz not null, day date not null, facets jsonb not null, primary key(rev,day));
alter table public.she_v24_roster_facets enable row level security;
revoke all on public.she_v24_roster_facets from public, anon, authenticated;
grant select, insert, delete on public.she_v24_roster_facets to service_role;

-- First fill, then the lookup indexes.
lock table public.she_v24_roster_workers in share row exclusive mode;
insert into public.she_v24_roster_list select (d).* from (select she_v24_internal.roster_derive(item) d from public.she_v24_roster_workers offset 0) x on conflict (uid) do nothing;
select she_v24_internal.roster_list_order(order_uids) from public.she_v24_roster_revisions where order_uids is not null order by rev desc limit 1;
create index if not exists she_v24_roster_list_ord_idx on public.she_v24_roster_list(ord) include (uid);
create index if not exists she_v24_roster_list_number_idx on public.she_v24_roster_list(number_key) where number_key<>'';
create index if not exists she_v24_roster_list_person_idx on public.she_v24_roster_list(person_key) where person_key<>'';
create index if not exists she_v24_roster_list_ekey_idx on public.she_v24_roster_list(e_key,ord);
create index if not exists she_v24_roster_list_bad_idx on public.she_v24_roster_list(ord) where bad is not null;
analyze public.she_v24_roster_list;
do $c$
begin
 if (select count(*) from public.she_v24_roster_list)<>(select count(*) from public.she_v24_roster_workers)
  or exists(select 1 from public.she_v24_roster_list where ord is null) then raise exception 'roster list does not match the roster rows';end if;
end $c$;

-- Rows of the list with the unsaved edits of the calling screen applied, so results equal what that screen holds.
create or replace function she_v24_internal.roster_overlay(p_items jsonb) returns setof public.she_v24_roster_list
language plpgsql stable set search_path to '' as $f$
declare r public.she_v24_roster_list; x record; v_top bigint; cur bigint;
begin
 select coalesce(max(ord),0) into v_top from public.she_v24_roster_list;
 for x in select value,ordinality from jsonb_array_elements(p_items) with ordinality loop
  r:=she_v24_internal.roster_derive(x.value);
  select ord into cur from public.she_v24_roster_list where uid=r.uid;
  r.ord:=coalesce(cur,v_top+x.ordinality*10);
  return next r;
 end loop;
end $f$;

create or replace function she_v24_internal.roster_facets(p_day date,p_items jsonb,p_gone text[]) returns jsonb
language plpgsql stable set search_path to '' as $f$
declare out_ jsonb;
begin
 with src as materialized (
  select company,job,process,batch,resigned_always or coalesce(rehire_after>p_day,false) resigned,
   coalesce(due_min<=p_day,false) expired,exists(select 1 from unnest(dues) d where d>p_day and d<=p_day+7) soon,five_done
  from public.she_v24_roster_list where uid<>all(p_gone)
  union all
  select company,job,process,batch,resigned_always or coalesce(rehire_after>p_day,false),
   coalesce(due_min<=p_day,false),exists(select 1 from unnest(dues) d where d>p_day and d<=p_day+7),five_done
  from she_v24_internal.roster_overlay(p_items))
 select jsonb_build_object('total',count(*),
  'companies',(select coalesce(jsonb_agg(v),'[]'::jsonb) from (select distinct she_v24_internal.js_trim(company) v from src where company<>'') a),
  'companies_raw',(select coalesce(jsonb_agg(v),'[]'::jsonb) from (select distinct company v from src where company<>'') a),
  'jobs',(select coalesce(jsonb_agg(v),'[]'::jsonb) from (select distinct she_v24_internal.js_trim(job) v from src where job<>'') a),
  'processes',(select coalesce(jsonb_agg(v),'[]'::jsonb) from (select distinct she_v24_internal.js_trim(process) v from src where process<>'') a),
  'batches',(select coalesce(jsonb_agg(v),'[]'::jsonb) from (select distinct batch v from src where batch<>'') a),
  'counts',jsonb_build_object('active',count(*) filter(where not resigned),'expired',count(*) filter(where not resigned and expired),
   'soon',count(*) filter(where not resigned and soon),'incomplete',count(*) filter(where not resigned and not five_done))) into out_ from src;
 return out_;
end $f$;

-- One screenful of the roster. Every condition is evaluated over the whole roster.
create or replace function she_v24_internal.roster_query(p jsonb) returns jsonb
language plpgsql stable set search_path to '' as $f$
declare cur public.hanyang_safety_store_base%rowtype; v_day date; items jsonb; gone text[]; plain boolean; src text; cond text:=''; ordr text:='m.ord'; q text;
 v_search text; v_edu integer[]; v_hours numeric; v_due text; v_resign text; v_quick text; v_sort text; v_desc text; v_off integer; v_lim integer; v_uids text[]; v_sel text[];
 smart boolean; res record; facets jsonb; known boolean; fresh boolean:=false; out_ jsonb; res_expr text; n_total bigint;
begin
 select id,documents,users,updated_at into cur.id,cur.documents,cur.users,cur.updated_at from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 v_day:=she_v24_internal.js_date(p->>'today');
 if v_day is null then return jsonb_build_object('status','invalid');end if;
 items:=case when jsonb_typeof(p->'edits')='array' then p->'edits' else '[]'::jsonb end;
 select coalesce(array_agg(x),'{}') into gone from (select jsonb_array_elements_text(case when jsonb_typeof(p->'deleted')='array' then p->'deleted' else '[]'::jsonb end) x
  union select e->>'uid' from jsonb_array_elements(items) e) g;
 if p ? 'if_updated_at' and (p->>'if_updated_at')::timestamptz=cur.updated_at then return jsonb_build_object('status','unchanged','updated_at',cur.updated_at);end if;
 plain:=cardinality(gone)=0;
 smart:=coalesce(p->>'view'='smart',false);
 v_off:=greatest(0,coalesce((p->>'offset')::integer,0));v_lim:=least(500,greatest(0,coalesce((p->>'limit')::integer,50)));
 -- drop-down values and counts, only when the screen does not hold them for this version and day
 known:=coalesce(plain and p->>'facets_for'=(cur.updated_at::text||'|'||v_day::text),false);
 if not known then
  if plain then select f.facets into facets from public.she_v24_roster_facets f where f.rev=cur.updated_at and f.day=v_day;end if;
  if facets is null then facets:=she_v24_internal.roster_facets(v_day,items,gone);fresh:=plain;end if;
 end if;

 src:=case when plain then 'public.she_v24_roster_list' else '(select * from public.she_v24_roster_list where uid<>all($1) union all select * from she_v24_internal.roster_overlay($2))' end;
 res_expr:='(l.resigned_always or coalesce(l.rehire_after>$3,false))';
 v_search:=p->>'search';
 if coalesce(v_search,'')<>'' then cond:=cond||case when smart then ' and strpos(l.smart,$4)>0' else ' and strpos(l.search,$4)>0' end;end if;
 if coalesce(p->>'company','')<>'' then cond:=cond||' and l.company=$5';end if;
 if smart then
  v_quick:=coalesce(p->>'quick','');
  cond:=cond||case v_quick when 'active' then ' and not '||res_expr when 'resigned' then ' and '||res_expr when 'iris' then ' and l.no_iris'
   when 'health' then ' and l.uid=any($9)'
   when 'expired' then ' and not '||res_expr||' and l.due_min<=$3'
   when 'soon' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=$3+7)'
   when 'month1' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''1 month'')::date)'
   when 'month2' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''2 months'')::date)'
   when 'incomplete' then ' and not '||res_expr||' and not l.five_done' else '' end;
 else
  if coalesce(p->>'job','')<>'' then cond:=cond||' and l.job=$6';end if;
  if coalesce(p->>'process','')<>'' then cond:=cond||' and l.process=$7';end if;
  if p->>'batch'='__empty' then cond:=cond||' and coalesce(l.batch,'''')=''''';
  elsif coalesce(p->>'batch','')<>'' then cond:=cond||' and l.batch=$8';end if;
  v_hours:=coalesce((p->>'hours')::numeric,0);
  select coalesce(array_agg(i),'{}') into v_edu from (select array_position(she_v24_internal.edu_hour_keys(),jsonb_array_elements_text(case when jsonb_typeof(p->'edu')='array' then p->'edu' else '[]'::jsonb end)) i) k where i is not null;
  if cardinality(v_edu)>0 then
   cond:=cond||' and not exists(select 1 from unnest($10::integer[]) k where (k=8 and l.welder) or l.hours[k] is null or ($11<>0 and l.hours[k]<>$11))';
  elsif v_hours<>0 then cond:=cond||' and exists(select 1 from generate_subscripts(l.hours,1) k where not (k=8 and l.welder) and l.hours[k]=$11)';end if;
  v_resign:=coalesce(p->>'resign','');
  cond:=cond||case v_resign when 'active' then ' and not '||res_expr when 'resigned' then ' and '||res_expr else '' end;
  v_due:=coalesce(p->>'due','');
  cond:=cond||case v_due when 'expired' then ' and l.due_min<=$3'
   when 'soon' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=$3+7)'
   when 'month1' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''1 month'')::date)'
   when 'month2' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''2 months'')::date)'
   when 'active' then ' and not coalesce(l.due_min<=$3,false)' else '' end;
  v_sort:=coalesce(p->>'sort','');v_desc:=case when p->>'dir'='-1' then ' desc' else '' end;
  ordr:=case v_sort when '__no' then 'm.ord'||v_desc when 'educationBatch' then 'm.sv'||v_desc||' nulls last,m.ord' when 'eduCommonSupervisor' then 'm.sv'||v_desc||' nulls last,m.ord'
   when 'eduCommonOther' then 'm.sv'||v_desc||' nulls last,m.ord' when 'samsungStartDate' then 'm.sv'||v_desc||' nulls last,m.ord'
   else case when v_due in ('expired','soon','month1','month2') then 'm.sv,m.ord' else 'm.ord' end end;
 end if;
 q:=case when smart then 'null::integer' else case v_sort when 'educationBatch' then 'l.batch_sort' when 'eduCommonSupervisor' then 'l.sort_supervisor' when 'eduCommonOther' then 'l.sort_other' when 'samsungStartDate' then 'l.sort_iris'
   when '__no' then 'null::integer' else case when v_due in ('expired','soon') then 'l.due_min' when v_due in ('month1','month2') then '(select min(d) from unnest(l.dues) d where d>$3)' else 'null::integer' end end end;
 select coalesce(array_agg(x),'{}') into v_uids from jsonb_array_elements_text(case when jsonb_typeof(p->'health_uids')='array' then p->'health_uids' else '[]'::jsonb end) x;
 select array_agg(x) into v_sel from jsonb_array_elements_text(case when jsonb_typeof(p->'selected')='array' then p->'selected' else 'null'::jsonb end) x where jsonb_typeof(p->'selected')='array';

 if cond='' and ordr in ('m.ord','m.ord desc') and plain and v_sel is null and p->'want_uids' is distinct from 'true'::jsonb and not smart then
  -- whole roster in its own order: read only the requested rows
  n_total:=coalesce((facets->>'total')::bigint,(p->>'total_hint')::bigint);
  if n_total is null then select count(*) into n_total from public.she_v24_roster_list;end if;
  execute 'select coalesce(jsonb_agg(jsonb_build_object(''no'',x.no,''item'',w.item) order by x.k),''[]''::jsonb) r from (select uid,'
   ||case when ordr='m.ord' then '$2+row_number() over (order by ord)' else '$3-$2-row_number() over (order by ord desc)+1' end
   ||' no,row_number() over (order by '||replace(ordr,'m.','')||') k from (select uid,ord from public.she_v24_roster_list order by '||replace(ordr,'m.','')||' offset $2 limit $1) z) x join public.she_v24_roster_workers w on w.uid=x.uid'
   into facets using v_lim,v_off,n_total;
  out_:=jsonb_build_object('status','ok','updated_at',cur.updated_at,'total',n_total,'matched',n_total,'rows',facets);
  facets:=null;
  if not known then select f.facets into facets from public.she_v24_roster_facets f where f.rev=cur.updated_at and f.day=v_day;
   if facets is null then facets:=she_v24_internal.roster_facets(v_day,items,gone);end if;end if;
 else
  execute 'with m as materialized (select l.uid,l.ord,'||q||' sv,'||case when smart then res_expr else 'false' end||' res from '||src||' l where true'||cond||'),'
   ||' pg as (select uid,row_number() over (order by '||ordr||') k from m order by '||ordr||' offset $12 limit $13),'
   ||' pos as (select l.uid,row_number() over (order by l.ord) no from '||src||' l)'
   ||' select (select count(*) from m) matched,(select count(*) from m where not res) selectable,'
   ||' (select coalesce(jsonb_agg(jsonb_build_object(''no'',pos.no,''item'',coalesce('||case when plain then '' else '(select e from jsonb_array_elements($2) e where e->>''uid''=pg.uid),' end||'(select w.item from public.she_v24_roster_workers w where w.uid=pg.uid))) order by pg.k),''[]''::jsonb) from pg join pos on pos.uid=pg.uid) rows,'
   ||' case when $14 then (select coalesce(jsonb_agg(m.uid order by '||ordr||') filter(where not res),''[]''::jsonb) from m) end uids,'
   ||' case when $15::text[] is not null then (select count(*) from m where m.uid=any($15)) end selected'
   into res using gone,items,v_day,v_search,p->>'company',p->>'job',p->>'process',p->>'batch',v_uids,v_edu,v_hours,v_off,v_lim,coalesce((p->>'want_uids')::boolean,false),v_sel;
  out_:=jsonb_build_object('status','ok','updated_at',cur.updated_at,'matched',res.matched,'selectable',res.selectable,'rows',res.rows);
  if res.uids is not null then out_:=out_||jsonb_build_object('uids',res.uids);end if;
  if v_sel is not null then
   execute 'select coalesce(jsonb_agg(s order by o),''[]''::jsonb) from unnest($4::text[]) with ordinality g(s,o) where not exists(select 1 from '||src||' l where l.uid=s'||case when smart then ' and not '||res_expr else '' end||')'
    into q using gone,items,v_day,v_sel;
   out_:=out_||jsonb_build_object('selected',res.selected,'selected_gone',q::jsonb);
  end if;
 end if;
 if facets is not null then out_:=out_||jsonb_build_object('facets',facets,'total',facets->'total');end if;
 if plain then out_:=out_||jsonb_build_object('facets_for',cur.updated_at::text||'|'||v_day::text);end if;
 if p->'want_documents'='true'::jsonb then out_:=out_||jsonb_build_object('documents',cur.documents);end if;
 if fresh then out_:=out_||jsonb_build_object('facets_fresh',true);end if;
 return out_;
end $f$;

-- Entry point of the store function: one snapshot for the answer, then keep the counts for the next reader.
create or replace function public.she_v24_roster_query(p jsonb) returns jsonb language plpgsql set search_path to '' as $f$
declare r jsonb;
begin
 r:=she_v24_internal.roster_query(p);
 if r ? 'facets_fresh' then
  insert into public.she_v24_roster_facets(rev,day,facets) values((r->>'updated_at')::timestamptz,she_v24_internal.js_date(p->>'today'),r->'facets') on conflict do nothing;
  delete from public.she_v24_roster_facets where rev<(r->>'updated_at')::timestamptz or day<she_v24_internal.js_date(p->>'today')-2;
  r:=r-'facets_fresh';
 end if;
 return r;
end $f$;

-- Whole rows in roster order (exports) or by uid (bulk edits of a selection). At most 2,000 rows a call.
create or replace function public.she_v24_roster_rows(p jsonb) returns jsonb language plpgsql stable set search_path to '' as $f$
declare v_rev timestamptz; v_after bigint:=coalesce((p->>'after')::bigint,-1); v_lim integer:=least(2000,greatest(1,coalesce((p->>'limit')::integer,1000))); v_rows jsonb; v_ords jsonb; v_next bigint; v_uids text[];
begin
 select updated_at into v_rev from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 if jsonb_typeof(p->'uids')='array' then
  if jsonb_array_length(p->'uids')>2000 then return jsonb_build_object('status','invalid');end if;
  select array_agg(x) into v_uids from jsonb_array_elements_text(p->'uids') x;
  select coalesce(jsonb_agg(w.item order by l.ord),'[]'::jsonb),coalesce(jsonb_agg(l.ord order by l.ord),'[]'::jsonb) into v_rows,v_ords from public.she_v24_roster_list l join public.she_v24_roster_workers w on w.uid=l.uid where l.uid=any(coalesce(v_uids,'{}'));
 else
  select coalesce(jsonb_agg(w.item order by z.ord),'[]'::jsonb),max(z.ord) into v_rows,v_next
  from (select uid,ord from public.she_v24_roster_list where ord>v_after order by ord limit v_lim) z join public.she_v24_roster_workers w on w.uid=z.uid;
  if jsonb_array_length(v_rows)<v_lim then v_next:=null;end if;
 end if;
 return jsonb_build_object('status','ok','updated_at',v_rev,'items',v_rows,'next',v_next)||case when v_ords is null then '{}'::jsonb else jsonb_build_object('ords',v_ords) end;
end $f$;

-- Existing workers with the given identity keys (rosterIdentity()), and worker numbers used by more than one row.
create or replace function public.she_v24_roster_match(p jsonb) returns jsonb language plpgsql stable set search_path to '' as $f$
declare v_rev timestamptz; v_no text[]; v_person text[]; v_rows jsonb; v_dup jsonb;
begin
 select updated_at into v_rev from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 select coalesce(array_agg(x),'{}') into v_no from jsonb_array_elements_text(case when jsonb_typeof(p->'number_keys')='array' then p->'number_keys' else '[]'::jsonb end) x where x<>'';
 select coalesce(array_agg(x),'{}') into v_person from jsonb_array_elements_text(case when jsonb_typeof(p->'person_keys')='array' then p->'person_keys' else '[]'::jsonb end) x where x<>'';
 if cardinality(v_no)>2000 or cardinality(v_person)>2000 then return jsonb_build_object('status','invalid');end if;
 with u as (select uid from public.she_v24_roster_list where number_key<>'' and number_key=any(v_no) union select uid from public.she_v24_roster_list where person_key<>'' and person_key=any(v_person))
 select coalesce(jsonb_agg(jsonb_build_object('ord',l.ord,'item',w.item) order by l.ord),'[]'::jsonb) into v_rows
 from u join public.she_v24_roster_list l on l.uid=u.uid join public.she_v24_roster_workers w on w.uid=u.uid;
 if p->'duplicates'='true'::jsonb then
  select coalesce(jsonb_agg(jsonb_build_object('key',number_key,'count',c) order by o),'[]'::jsonb) into v_dup
  from (select number_key,count(*) c,min(ord) o from public.she_v24_roster_list where number_key<>'' group by number_key having count(*)>1) d;
 end if;
 return jsonb_build_object('status','ok','updated_at',v_rev,'rows',v_rows,'duplicates',v_dup);
end $f$;

-- Save of changed workers only. The caller never sends the roster, only {kind,uid,item,at} for each worker it changed,
-- where "at" is the roster version in which it read that worker. The server decides the rest under the row lock:
--  * a worker changed by someone else after "at", or already removed, refuses the whole save (nothing is written);
--  * a worker missing from the request is never touched, whatever part of the roster the screen had loaded;
--  * a repeated request (lost answer) finds its own result already stored and changes nothing.
create or replace function public.she_v24_roster_commit_rows(p_actor uuid,p_session text,p_batch uuid,p_ops jsonb,p_meta jsonb) returns jsonb
language plpgsql set search_path to '' as $f$
declare v_base timestamptz; v_docs jsonb; v_users jsonb; v_ops jsonb; n integer; total integer; v_bad jsonb; v_count integer; adds integer; dels integer; head jsonb; res jsonb; v_row record;
begin
 if p_actor is null or p_session is null or p_session !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_meta) is distinct from 'object' or octet_length(p_meta::text)>4000
  or (p_batch is null)=(p_ops is null) then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  with parts as materialized (select part_index,part_count,ops from public.she_v24_roster_delta_parts
   where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at='epoch'::timestamptz and expires_at>clock_timestamp() order by part_index for update)
  select (select count(*) from parts),(select max(part_count) from parts),
   (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb) from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
  into n,total,v_ops;
  if n=0 or n<>total then return jsonb_build_object('status','incomplete');end if;
 else
  v_ops:=p_ops;
  if jsonb_typeof(v_ops) is distinct from 'array' or octet_length(v_ops::text)>1400000 then return jsonb_build_object('status','invalid');end if;
 end if;
 n:=jsonb_array_length(v_ops);
 if n=0 or n>40000 or exists(select 1 from jsonb_array_elements(v_ops) o where jsonb_typeof(o) is distinct from 'object'
   or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
   or coalesce(o->>'kind','') not in ('add','replace','delete')
   or (o->>'kind'<>'add' and coalesce(o->>'at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9:.]+([+-][0-9:]+|Z)$')
   or (o->>'kind'='delete' and o ? 'item')
   or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object' or o->'item'->>'uid' is distinct from o->>'uid')))
  or (select count(distinct o->>'uid') from jsonb_array_elements(v_ops) o)<>n then return jsonb_build_object('status','invalid');end if;
 select updated_at,documents,users into v_base,v_docs,v_users from public.hanyang_safety_store_base where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 with o as materialized (select x.value op,x.ord,x.value->>'uid' uid,x.value->>'kind' kind,x.value->'item' item from jsonb_array_elements(v_ops) with ordinality x(value,ord)),
 j as materialized (select o.*,w.uid is not null here,w.valid_from,w.item_md5=md5(o.item::text) same from o left join public.she_v24_roster_workers w on w.uid=o.uid)
 select coalesce(jsonb_agg(uid order by ord) filter(where case kind when 'add' then here and same is not true
    when 'replace' then not here or (same is not true and valid_from>(op->>'at')::timestamptz) else here and valid_from>(op->>'at')::timestamptz end),'[]'::jsonb),
  coalesce(jsonb_agg(op-'at' order by ord) filter(where case kind when 'delete' then here else same is not true end),'[]'::jsonb),
  count(*) filter(where kind='add' and not here),count(*) filter(where kind='delete' and here)
 into v_bad,v_ops,adds,dels from j;
 if v_bad<>'[]'::jsonb then return jsonb_build_object('status','conflict','updated_at',v_base,'uids',v_bad);end if;
 select l.uid,l.bad,(select count(*) from public.she_v24_roster_list b where b.ord<=l.ord) no into v_row from public.she_v24_roster_list l
  where l.bad is not null and not exists(select 1 from jsonb_array_elements(v_ops) o where o->>'uid'=l.uid) order by l.ord limit 1;
 if found then return jsonb_build_object('status','bad_row','no',v_row.no,'reason',v_row.bad);end if;
 select item_count into v_count from public.she_v24_roster_revisions where rev=v_base;
 if v_count is null then select count(*) into v_count from public.she_v24_roster_workers;end if;
 v_count:=v_count+adds-dels;
 if adds>dels and v_count>she_v24_internal.roster_max_workers() then return jsonb_build_object('status','limit','limit',she_v24_internal.roster_max_workers(),'item_count',v_count-adds+dels);end if;
 if v_ops='[]'::jsonb then
  res:=jsonb_build_object('status','ok','updated_at',v_base,'unchanged',true);
 else
  if jsonb_array_length(v_docs)=0 then v_docs:=jsonb_build_array('{}'::jsonb);end if;
  head:=case when jsonb_typeof(v_docs->0)='object' then v_docs->0 else '{}'::jsonb end||p_meta||jsonb_build_object('__schema','hanyang_roster_v1','itemCount',v_count);
  v_docs:=jsonb_set(v_docs,'{0}',head,false);
  res:=she_v24_internal.roster_apply_ops(v_ops,v_count,v_docs,v_users,p_actor,v_base);
  if res is null or res->>'status' is distinct from 'ok' then return jsonb_build_object('status','invalid');end if;
 end if;
 if p_batch is not null then delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;end if;
 return res||jsonb_build_object('base',v_base,'item_count',v_count);
end $f$;

-- Parts of a large save. Unlike the older upload this does not depend on the current version: every row carries its own.
create or replace function public.she_v24_roster_stage_rows(p_actor uuid,p_session text,p_batch uuid,p_index integer,p_total integer,p_ops jsonb) returns jsonb
language plpgsql set search_path to '' as $f$
declare first_part public.she_v24_roster_delta_parts%rowtype; bytes bigint; n bigint; part_bytes integer; part_ops integer;
begin
 if p_actor is null or p_batch is null or p_session is null or p_session !~ '^[a-f0-9]{64}$' or p_index is null or p_total is null
  or p_total not between 1 and 64 or p_index not between 0 and p_total-1 or jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
 part_bytes:=octet_length(p_ops::text);part_ops:=jsonb_array_length(p_ops);
 if part_ops not between 1 and 2000 or part_bytes>1400000 then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 delete from public.she_v24_roster_delta_parts p where (p.actor_id,p.part_index) in
  (select q.actor_id,q.part_index from public.she_v24_roster_delta_parts q where q.expires_at<=clock_timestamp() order by q.expires_at limit 128 for update skip locked);
 select * into first_part from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=0;
 if p_index=0 and (not found or first_part.batch_id<>p_batch or first_part.session_hash<>p_session) then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor;
  first_part.batch_id:=p_batch;first_part.session_hash:=p_session;first_part.expected_at:='epoch'::timestamptz;first_part.part_count:=p_total;first_part.expires_at:=clock_timestamp()+interval '15 minutes';
 end if;
 if first_part.batch_id is distinct from p_batch or first_part.session_hash is distinct from p_session or first_part.expected_at is distinct from 'epoch'::timestamptz
  or first_part.part_count is distinct from p_total or first_part.expires_at is null or first_part.expires_at<=clock_timestamp() then return jsonb_build_object('status','incomplete');end if;
 if exists(select 1 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=p_index and ops is distinct from p_ops) then return jsonb_build_object('status','invalid');end if;
 select coalesce(sum(op_bytes),0),coalesce(sum(op_count),0) into bytes,n from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index<>p_index;
 if bytes+part_bytes>24000000 or n+part_ops>40000 then return jsonb_build_object('status','invalid');end if;
 insert into public.she_v24_roster_delta_parts(actor_id,batch_id,session_hash,expected_at,part_index,part_count,ops,op_bytes,op_count,expires_at)
 values(p_actor,p_batch,p_session,'epoch'::timestamptz,p_index,p_total,p_ops,part_bytes,part_ops,first_part.expires_at) on conflict(actor_id,part_index) do nothing;
 return jsonb_build_object('status','ok','part_index',p_index);
end $f$;

-- Only the edge functions (service role) may call these.
do $g$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='public' and p.proname in ('she_v24_roster_query','she_v24_roster_rows','she_v24_roster_match','she_v24_roster_commit_rows','she_v24_roster_stage_rows'))
   or (n.nspname='she_v24_internal' and p.proname in ('js_ws','js_trim','js_nospace','js_fold','js_date','edu_due','edu_done','edu_hours','edu_hour_keys','roster_derive','roster_list_upsert','roster_list_delete',
    'roster_list_order','roster_list_reorder','roster_overlay','roster_facets','roster_query')) loop
  execute format('revoke all on function %s from public',f);
  if exists(select 1 from pg_roles where rolname='anon') then execute format('revoke all on function %s from anon, authenticated',f);end if;
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $g$;

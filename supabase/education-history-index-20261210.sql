-- Derived, rebuildable read model. The schedule JSON remains the sole source of truth.
-- No client grants; any future API must authenticate the caller and enforce education_history access.
begin;
set local lock_timeout = '5s';
create schema she_edu_history_v1;
revoke all on schema she_edu_history_v1 from public, anon, authenticated;
grant usage on schema she_edu_history_v1 to service_role;

create table she_edu_history_v1.events(
 event_id text primary key,
 event_date text not null,
 course_key text not null,
 title text not null,
 education_batch text not null,
 regular_detail text not null,
 planned_hours numeric,
 confirmed_at text
);
create table she_edu_history_v1.attendance(
 event_id text not null references she_edu_history_v1.events(event_id) on delete cascade,
 worker_key text not null,
 course_key text not null,
 event_date text not null,
 outcome text not null check(outcome in ('attended','partial','absent','cancelled','postponed','unknown')),
 actual_hours numeric,
 reason text,
 note text,
 primary key(event_id,worker_key)
);
create index edu_history_worker_course_date_idx on she_edu_history_v1.attendance(worker_key,course_key,event_date desc,event_id desc);
alter table she_edu_history_v1.events enable row level security;
alter table she_edu_history_v1.attendance enable row level security;
revoke all on all tables in schema she_edu_history_v1 from public, anon, authenticated;
grant select,insert,update,delete on all tables in schema she_edu_history_v1 to service_role;

-- Guard numeric parsing; an ambiguous legacy record is visible as unknown, never as an inferred absence.
create function she_edu_history_v1.number_or_null(v jsonb) returns numeric
language sql immutable set search_path='' as $$
 select case when jsonb_typeof(v)='number' then
   case when (v#>>'{}')::numeric between 0 and 24 then (v#>>'{}')::numeric end end
$$;

create function she_edu_history_v1.sync(old_items jsonb,new_items jsonb) returns void
language plpgsql set search_path='' as $$
declare rec record; e jsonb; event_course text; event_day text;
begin
 -- Detoast the two input arrays once. Compare event IDs and positions using
 -- small scalar projections, never materialize full completed-event JSON in CTEs.
 -- The only attendee arrays expanded below belong to changed completed events.
 old_items:=case when jsonb_typeof(old_items)='array' then old_items||'[]'::jsonb else '[]'::jsonb end;
 new_items:=case when jsonb_typeof(new_items)='array' then new_items||'[]'::jsonb else '[]'::jsonb end;
 -- Fast path: a routine registration or scheduled edit has no completed-event
 -- changes. Compare only completed education using PostgreSQL's native JSON
 -- path engine; avoid building per-event tuples or expanding participants.
 old_items:=jsonb_path_query_array(old_items,'$[*] ? (@.status == "completed" && (!exists(@.kind) || @.kind == null || @.kind == "education"))');
 new_items:=jsonb_path_query_array(new_items,'$[*] ? (@.status == "completed" && (!exists(@.kind) || @.kind == null || @.kind == "education"))');
 if old_items=new_items then return; end if;
 for rec in
 with previous as materialized (
  select old_items#>>array[i::text,'id'] as id,i as idx
  from generate_series(0,jsonb_array_length(old_items)-1) i
  where old_items#>>array[i::text,'status']='completed'
    and coalesce(old_items#>>array[i::text,'kind'],'education')='education'
    and coalesce(old_items#>>array[i::text,'id'],'')<>''
 ), incoming as materialized (
  select new_items#>>array[i::text,'id'] as id,i as idx
  from generate_series(0,jsonb_array_length(new_items)-1) i
  where new_items#>>array[i::text,'status']='completed'
    and coalesce(new_items#>>array[i::text,'kind'],'education')='education'
    and coalesce(new_items#>>array[i::text,'id'],'')<>''
 )
 select coalesce(i.id,p.id) id, new_items->i.idx item
 from previous p full join incoming i using(id)
 where p.idx is null or i.idx is null or old_items->p.idx is distinct from new_items->i.idx
 loop
  -- Replacement is scoped to one changed event; FK removes its former projection.
  delete from she_edu_history_v1.events where event_id=rec.id;
  e:=rec.item;
  if e is null then continue; end if;
  event_course:=coalesce(e->>'courseKey','');
  event_day:=coalesce(e->>'date','');
  insert into she_edu_history_v1.events(event_id,event_date,course_key,title,education_batch,regular_detail,planned_hours,confirmed_at)
  values(rec.id,event_day,event_course,coalesce(e->>'title',''),coalesce(e->>'educationBatch',''),
    coalesce(e->>'regularDetail',''),she_edu_history_v1.number_or_null(e->'hours'),nullif(e->>'confirmedAt',''));
  insert into she_edu_history_v1.attendance(event_id,worker_key,course_key,event_date,outcome,actual_hours,reason,note)
  select rec.id,k,event_course,event_day,s,
    case when s='attended' then coalesce(she_edu_history_v1.number_or_null(e->'attendeeActualHours'->k),she_edu_history_v1.number_or_null(e->'hours'))
         when s='partial' then coalesce(she_edu_history_v1.number_or_null(e->'attendeeActualHours'->k),she_edu_history_v1.number_or_null(e->'attendeeDetails'->k->'hours'))
         when s in ('absent','cancelled','postponed') then 0 else null end,
    nullif(e->'attendeeDetails'->k->>'reason',''),nullif(e->'attendeeDetails'->k->>'note','')
  from (
   select keys.k,case when e->'attendeeOutcomes'->>k in ('attended','partial','absent','cancelled','postponed') then e->'attendeeOutcomes'->>k
                 when confirmed.k is not null then 'attended' else 'unknown' end s
   from (
    select distinct v as k
    from jsonb_array_elements_text(case when jsonb_typeof(e->'attendeeKeys')='array' then e->'attendeeKeys' else '[]'::jsonb end) v
    where v like 'worker:%' or v like 'uid:%'
   ) keys
   left join (
    select distinct v as k from jsonb_array_elements_text(case when jsonb_typeof(e->'confirmedKeys')='array' then e->'confirmedKeys' else '[]'::jsonb end) v
   ) confirmed using(k)
  ) rows;
 end loop;
end $$;
create function she_edu_history_v1.source_changed() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then perform she_edu_history_v1.sync(old.items,'[]'::jsonb); return old;
 elsif tg_op='INSERT' then perform she_edu_history_v1.sync('[]'::jsonb,new.items); return new;
 else perform she_edu_history_v1.sync(old.items,new.items); return new; end if;
end $$;
revoke all on all functions in schema she_edu_history_v1 from public, anon, authenticated;
grant execute on all functions in schema she_edu_history_v1 to service_role;
-- Install and backfill atomically while the existing source is locked against concurrent writes.
lock table public.hanyang_safety_store in share row exclusive mode;
-- The existing BEFORE guard is preserved in meaning, including exact original
-- completed-event replacement and the super-admin deletion session flag.
-- Count all protected IDs in one pass, not one full JSON scan per completed event.
CREATE OR REPLACE FUNCTION public.she_v24_preserve_confirmed_attendance_details()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE protected jsonb; permitted_delete text;
BEGIN
 IF jsonb_typeof(OLD.items) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 SELECT coalesce(jsonb_object_agg(e->>'id',e),'{}'::jsonb) INTO protected
 FROM jsonb_array_elements(OLD.items) e
 WHERE e->>'status'='completed' AND coalesce(e->>'kind','education')<>'iris' AND coalesce(e->>'id','')<>'';
 IF protected='{}'::jsonb THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '확정된 교육 이력 보존'; END IF;
 permitted_delete:=current_setting('she.completed_education_delete',true);
 IF EXISTS (
  SELECT 1 FROM jsonb_object_keys(protected) AS k(id)
  LEFT JOIN (
   SELECT e->>'id' AS id,count(*) AS n FROM jsonb_array_elements(NEW.items) e
   WHERE protected ? (e->>'id') GROUP BY e->>'id'
  ) c USING(id)
  WHERE coalesce(c.n,0)<>1 AND NOT (coalesce(c.n,0)=0 AND coalesce(permitted_delete=k.id,false))
 ) THEN RAISE EXCEPTION '확정된 교육 이력 삭제 또는 중복 불가'; END IF;
 SELECT coalesce(jsonb_agg(coalesce(protected->(e->>'id'),e) ORDER BY ord),'[]'::jsonb) INTO NEW.items
 FROM jsonb_array_elements(NEW.items) WITH ORDINALITY AS x(e,ord);
 RETURN NEW;
END $function$;

create trigger she_edu_history_v1_insert after insert on public.hanyang_safety_store
 for each row when(new.id='main_v1_edu_schedule') execute function she_edu_history_v1.source_changed();
create trigger she_edu_history_v1_update after update of items on public.hanyang_safety_store
 for each row when(old.id='main_v1_edu_schedule' and old.items is distinct from new.items) execute function she_edu_history_v1.source_changed();
create trigger she_edu_history_v1_delete after delete on public.hanyang_safety_store
 for each row when(old.id='main_v1_edu_schedule') execute function she_edu_history_v1.source_changed();
select she_edu_history_v1.sync('[]'::jsonb,items) from public.hanyang_safety_store where id='main_v1_edu_schedule';

-- Server-only, bounded keyset page. No direct browser access or broad history grant.
-- p_actor must come from an authenticated server session, never from an untrusted request body.
create function public.she_v24_education_history_page_v1(p_actor uuid,p_worker_key text,p_course_key text default null,p_before_date text default null,p_before_id text default null,p_limit integer default 50)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb;
begin
 if not she_permission_v2.education_actor_allowed(p_actor,'education_history',false) then return jsonb_build_object('code',403);end if;
 if p_worker_key is null or length(p_worker_key)>200 or p_worker_key !~ '^(worker:|uid:).+' or
   (p_course_key is not null and length(p_course_key)>100) or
   (p_before_date is null)<>(p_before_id is null) or length(p_before_date)>50 or length(p_before_id)>200 or p_limit is null or p_limit not between 1 and 100
 then return jsonb_build_object('code',400);end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.event_date desc,q.event_id desc),'[]'::jsonb) into result
 from (
  select a.event_id,a.event_date,a.course_key,e.title,e.education_batch,e.regular_detail,e.planned_hours,e.confirmed_at,a.outcome,a.actual_hours,a.reason,a.note
  from she_edu_history_v1.attendance a join she_edu_history_v1.events e using(event_id)
  where a.worker_key=p_worker_key and (p_course_key is null or a.course_key=p_course_key)
    and (p_before_date is null or (a.event_date,a.event_id)<(p_before_date,p_before_id))
  order by a.event_date desc,a.event_id desc limit p_limit
 ) q;
 return jsonb_build_object('code',200,'rows',result);
end $$;
revoke all on function public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.she_v24_education_history_page_v1(uuid,text,text,text,text,integer) to service_role;
commit;

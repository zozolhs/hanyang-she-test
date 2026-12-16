-- Education schedule merge fixture. Runs after qa/roster-delta-v2-fixture.sql on an
-- isolated CI database (that file defines the production cas_update_store and
-- cas_patch_store). Adds the production triggers and the other production writers
-- of main_v1_edu_schedule used by qa/edu-schedule-merge-test.sql. Definitions are
-- copied verbatim from production (pg_get_functiondef, 2026-12-16).
create table if not exists public.she_v24_accounts(id uuid primary key,role text not null,status text not null);
grant select,update on public.she_v24_accounts to service_role;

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
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_guard_iris_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE ev jsonb; prev jsonb; k text; n integer; allowed text:=current_setting('she.iris_confirm_event',true);
BEGIN
 IF jsonb_typeof(OLD.items) IS DISTINCT FROM 'array' OR jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 FOR ev IN SELECT e FROM jsonb_array_elements(OLD.items) e WHERE e->>'kind'='iris' AND e->>'status'='completed' LOOP
  k:=ev->>'id';
  SELECT count(*) INTO n FROM jsonb_array_elements(NEW.items) e WHERE e->>'id'=k;
  IF n=0 AND current_setting('she.completed_education_delete',true)=k THEN CONTINUE; END IF;
  IF n<>1 THEN RAISE EXCEPTION '확정된 홍채 이력 삭제 또는 중복 불가'; END IF;
  SELECT jsonb_agg(CASE WHEN e->>'id'=k THEN ev ELSE e END ORDER BY ord) INTO NEW.items FROM jsonb_array_elements(NEW.items) WITH ORDINALITY x(e,ord);
 END LOOP;
 FOR ev IN SELECT e FROM jsonb_array_elements(NEW.items) e WHERE e->>'kind'='iris' AND (e->>'status'='completed' OR e->>'irisProgress'='completed' OR coalesce(e->>'confirmedAt','')<>'') LOOP
  k:=ev->>'id';
  SELECT e INTO prev FROM jsonb_array_elements(OLD.items) e WHERE e->>'id'=k LIMIT 1;
  IF coalesce(allowed,'')<>coalesce(k,'') AND NOT (coalesce(prev->>'kind','')='iris' AND coalesce(prev->>'status','')='completed' AND coalesce(prev->>'confirmedAt','')=coalesce(ev->>'confirmedAt','')) THEN RAISE EXCEPTION '홍채 완료는 전용 확정 기능으로만 처리'; END IF;
 END LOOP;
 RETURN NEW;
END $function$
;
revoke all on function public.she_v24_guard_iris_completion() from public, anon, authenticated;
grant execute on function public.she_v24_guard_iris_completion() to service_role;
CREATE OR REPLACE FUNCTION public.she_v24_delete_completed_education(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE prior public.hanyang_safety_store%ROWTYPE; target jsonb; n integer; remaining jsonb; reports jsonb; new_time timestamptz;
BEGIN
 IF p_event_id IS NULL OR length(p_event_id) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR p_actor IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF NOT EXISTS (SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved' FOR SHARE) THEN RETURN jsonb_build_object('status','forbidden'); END IF;
 SELECT * INTO prior FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF prior.updated_at IS DISTINCT FROM p_expected_updated_at THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF jsonb_typeof(prior.items) IS DISTINCT FROM 'array' OR jsonb_typeof(prior.documents) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT count(*) INTO n FROM jsonb_array_elements(prior.items) e WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RETURN jsonb_build_object('status',CASE WHEN n=0 THEN 'not_found' ELSE 'invalid' END); END IF;
 SELECT e INTO target FROM jsonb_array_elements(prior.items) e WHERE e->>'id'=p_event_id;
 IF target->>'status' IS DISTINCT FROM 'completed' OR coalesce(target->>'kind','education') NOT IN ('education','iris') THEN RETURN jsonb_build_object('status','invalid'); END IF;
 reports:=coalesce(prior.documents->0->'reports','[]'::jsonb);
 IF jsonb_typeof(reports) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(reports) r WHERE r->'eventIds' ? p_event_id) THEN RETURN jsonb_build_object('status','linked_report'); END IF;
 SELECT coalesce(jsonb_agg(e ORDER BY ord),'[]'::jsonb) INTO remaining FROM jsonb_array_elements(prior.items) WITH ORDINALITY x(e,ord) WHERE e->>'id' IS DISTINCT FROM p_event_id;
 IF jsonb_array_length(remaining)<>jsonb_array_length(prior.items)-1 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES (prior.id,p_actor,to_jsonb(prior));
 PERFORM set_config('she.completed_education_delete',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=remaining,
 documents=CASE WHEN jsonb_typeof(prior.documents->0)='object' THEN jsonb_set(prior.documents,'{0}',(prior.documents->0)||jsonb_build_object('itemCount',jsonb_array_length(remaining),'updatedAt',clock_timestamp()),false) ELSE prior.documents END,
 updated_at=greatest(clock_timestamp(),prior.updated_at+interval '1 microsecond') WHERE id=prior.id RETURNING updated_at INTO new_time;
 PERFORM set_config('she.completed_education_delete','',true);
 RETURN jsonb_build_object('status','ok','event_id',p_event_id,'updated_at',new_time);
END $function$
;
revoke all on function public.she_v24_delete_completed_education(text,timestamp with time zone,uuid) from public, anon, authenticated;
grant execute on function public.she_v24_delete_completed_education(text,timestamp with time zone,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id=p_id order by history_id desc limit 30) h
 where (h.previous_row->>'updated_at')::timestamptz=p_base order by history_id desc limit 1;
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 select count(*) filter(where b.value->>keyname is null or b.value->>keyname='' or b.value->>keyname is distinct from a.value->>keyname),
 count(*) filter(where a.value is distinct from b.value),
 coalesce(jsonb_agg(jsonb_build_object('index',a.ord-1,'key',a.value->>keyname,'item',a.value) order by a.ord) filter(where a.value is distinct from b.value),'[]'::jsonb)
 into invalid,n,changes
 from jsonb_array_elements(cur.items) with ordinality a(value,ord)
 join jsonb_array_elements(prev->'items') with ordinality b(value,ord) using(ord);
 if invalid>0 or n>100 or (select count(distinct x->>keyname) from jsonb_array_elements(cur.items) x)<>jsonb_array_length(cur.items) then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',jsonb_array_length(cur.items),'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$
;
revoke all on function public.she_v24_read_store_delta(text,timestamp with time zone) from public, anon, authenticated;
grant execute on function public.she_v24_read_store_delta(text,timestamp with time zone) to service_role;
drop trigger if exists she_v24_guard_iris_completion on public.hanyang_safety_store;
drop trigger if exists she_v24_keep_attendance_details on public.hanyang_safety_store;
CREATE TRIGGER she_v24_guard_iris_completion BEFORE UPDATE OF items ON public.hanyang_safety_store FOR EACH ROW WHEN ((old.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION public.she_v24_guard_iris_completion();
CREATE TRIGGER she_v24_keep_attendance_details BEFORE UPDATE OF items ON public.hanyang_safety_store FOR EACH ROW WHEN ((old.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION public.she_v24_preserve_confirmed_attendance_details();

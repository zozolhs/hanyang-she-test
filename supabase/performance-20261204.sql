-- Performance module, isolated data and service-role-only routines. No existing business data is deleted.
CREATE TABLE public.she_v24_accidents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
 worker_key text NOT NULL, worker_name text NOT NULL, worker_no text NOT NULL DEFAULT '', company text NOT NULL DEFAULT '', trade text NOT NULL DEFAULT '',
 occurred_on date NOT NULL, accident_type text NOT NULL CHECK(length(accident_type) BETWEEN 1 AND 80), location text NOT NULL DEFAULT '',
 circumstance text NOT NULL CHECK(length(circumstance) BETWEEN 1 AND 5000),
 status text NOT NULL CHECK(status IN ('registered','action','tracking','closed')),
 next_action date, revision bigint NOT NULL DEFAULT 1,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 CHECK((status='closed' AND next_action IS NULL) OR (status<>'closed' AND next_action IS NOT NULL))
);
CREATE TABLE public.she_v24_accident_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
 accident_id uuid NOT NULL REFERENCES public.she_v24_accidents(id), action_on date NOT NULL,
 status text NOT NULL CHECK(status IN ('registered','action','tracking','closed','corrected','deleted')),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 5000), next_action date,
 actor_id uuid NOT NULL, actor_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.she_v24_penalties (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid UNIQUE, source_id uuid UNIQUE,
 worker_key text NOT NULL, worker_name text NOT NULL, worker_no text NOT NULL DEFAULT '', company text NOT NULL DEFAULT '',
 level text NOT NULL CHECK(level IN ('1OUT','2OUT')), issued_on date NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 5000),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revision bigint NOT NULL DEFAULT 1,
 archived_at timestamptz, archived_by uuid, source_cancelled boolean NOT NULL DEFAULT false,
 CHECK(request_id IS NOT NULL OR source_id IS NOT NULL)
);
CREATE TABLE public.she_v24_penalty_holds (
 worker_key text PRIMARY KEY, worker_name text NOT NULL, worker_no text NOT NULL DEFAULT '', company text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true, designated_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by uuid, resolution text
);
CREATE TABLE public.she_v24_penalty_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), worker_key text NOT NULL, penalty_id uuid,
 event_type text NOT NULL CHECK(event_type IN ('hold','release','archive','correction','source_cancelled')),
 actor_id uuid, actor_name text, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.she_v24_accidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_accident_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_penalties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_penalty_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.she_v24_penalty_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.she_v24_accidents,public.she_v24_accident_actions,public.she_v24_penalties,public.she_v24_penalty_holds,public.she_v24_penalty_audit FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.she_v24_accidents,public.she_v24_accident_actions,public.she_v24_penalties,public.she_v24_penalty_holds,public.she_v24_penalty_audit TO service_role;
CREATE INDEX she_perf_accident_worker ON public.she_v24_accidents(worker_key,occurred_on DESC) WHERE deleted_at IS NULL;
CREATE INDEX she_perf_accident_date ON public.she_v24_accidents(occurred_on DESC,id) WHERE deleted_at IS NULL;
CREATE INDEX she_perf_action_case ON public.she_v24_accident_actions(accident_id,created_at DESC,id);
CREATE INDEX she_perf_penalty_worker ON public.she_v24_penalties(worker_key,issued_on DESC,id) WHERE archived_at IS NULL;
CREATE INDEX she_perf_penalty_active2 ON public.she_v24_penalties(worker_key,issued_on) WHERE level='2OUT' AND archived_at IS NULL AND NOT source_cancelled;
CREATE INDEX she_perf_audit_worker ON public.she_v24_penalty_audit(worker_key,created_at DESC);
ALTER TABLE public.she_v24_nonconformities ADD COLUMN worker_key text;
-- Existing role/permission checks, extended only for the new explicit scopes.
CREATE OR REPLACE FUNCTION she_permission_v2.validate(p_role text, p_permissions jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare k text; allowed text[]:=array['safety','health','roster','education','nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty'];
begin
 if p_role is null or p_role not in ('worker','admin','viewer_admin') or jsonb_typeof(p_permissions) is distinct from 'object' then return false; end if;
 if exists(select 1 from jsonb_object_keys(p_permissions) x(key) where not (x.key=any(allowed) or x.key=any(array(select m||'_write' from unnest(allowed) m)))) then return false; end if;
 if p_permissions ?| array['education_schedule','education_iris','education_history','education_regular','education_reports'] then
   if p_permissions->'education' is distinct from 'false'::jsonb or p_permissions->'education_write' is distinct from 'false'::jsonb then return false;end if;
   if not (p_permissions ?& array['education_schedule','education_iris','education_history','education_regular','education_reports']) then return false;end if;
 end if;
 foreach k in array allowed loop
   if k in ('education_schedule','education_iris','education_history','education_regular','education_reports') and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue;end if;
   if k in ('education_history','education_regular') and p_permissions->(k||'_write')='true'::jsonb then return false;end if;
   if k in ('accident','penalty') and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue; end if;
   if k='health_followup' and not (p_permissions ? k or p_permissions ? (k||'_write')) then continue; end if;
   if jsonb_typeof(p_permissions->k) is distinct from 'boolean' or jsonb_typeof(p_permissions->(k||'_write')) is distinct from 'boolean' then return false; end if;
   if p_permissions->(k||'_write')='true'::jsonb and (p_role<>'admin' or p_permissions->k<>'true'::jsonb) then return false; end if;
   if k in ('nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty') and p_permissions->k='true'::jsonb and p_role not in ('admin','viewer_admin') then return false; end if;
 end loop;
 return true;
end $function$;
CREATE OR REPLACE FUNCTION she_permission_v2.module_allowed(p_role text, p_status text, p_permissions jsonb, p_module text, p_write boolean, p_maintenance boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select coalesce(case
 when p_status is distinct from 'approved' or p_write is null or p_module not in ('nonconformity','recurrence','accident','penalty') then false
 when p_role='super_admin' then true
 when p_maintenance is distinct from false then false
 when p_role not in ('admin','viewer_admin') then false
 when p_permissions->p_module is distinct from 'true'::jsonb then false
 when p_write then p_role='admin' and p_permissions->(p_module||'_write')='true'::jsonb
 else true end,false)
$function$;
CREATE OR REPLACE FUNCTION public.she_v24_set_user_permission_v2(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb, p_expected_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; result jsonb;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_expected_updated_at is null or not she_permission_v2.validate(p_role,p_permissions) or p_status is null or p_status not in ('approved','blocked','pending','rejected') then return jsonb_build_object('code',400); end if;
 select * into a from public.she_v24_accounts where id=p_target for update;
 if not found or a.role='super_admin' then return jsonb_build_object('code',403); end if;
 if a.updated_at is distinct from p_expected_updated_at then return jsonb_build_object('code',409); end if;
 -- Until dependent gateways and UI have been verified, no newly delegated access is accepted.
 if exists(select 1 from unnest(array['nonconformity','recurrence','health_followup','education_schedule','education_iris','education_history','education_regular','education_reports','accident','penalty']) m where (case when m in ('health_followup','education_schedule','education_iris','education_history','education_regular','education_reports') then p_permissions ? m else p_permissions->m='true'::jsonb end) and not exists(select 1 from she_permission_v2.release_state s where s.module_id=m and s.enabled)) then return jsonb_build_object('code',423,'reason','gateway_activation_pending'); end if;
 result:=public.she_v24_set_user_audited_v2_internal(p_actor,p_target,p_role,p_status,p_permissions);
 if result->>'code'<>'200' then return result; end if;
 select * into a from public.she_v24_accounts where id=p_target;
 return jsonb_build_object('code',200,'verified',a.role=p_role and a.status=p_status and a.permissions=p_permissions,'updated_at',a.updated_at);
end $function$;
INSERT INTO she_permission_v2.release_state(module_id,enabled) VALUES ('accident',false),('penalty',false) ON CONFLICT(module_id) DO NOTHING;
-- Unique key only. Never join on a name alone.
CREATE FUNCTION public.she_perf_worker_key(w jsonb) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN btrim(coalesce(w->>'workerNo',''))<>'' THEN 'worker:'||btrim(w->>'workerNo')
 WHEN btrim(coalesce(w->>'uid',w->>'_uid',w->>'id',''))<>'' THEN 'uid:'||btrim(coalesce(w->>'uid',w->>'_uid',w->>'id','')) END
$$;
CREATE FUNCTION public.she_perf_worker(p_key text) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('key',p_key,'name',w->>'name','worker_no',coalesce(w->>'workerNo',''),'company',coalesce(w->>'company',''),'trade',coalesce(w->>'process',''),'resigned',btrim(coalesce(w->>'resignDate',''))<>'')))->0 ELSE NULL END
 FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) w
 WHERE s.id='main_v1_roster_master' AND public.she_perf_worker_key(w)=p_key AND btrim(coalesce(w->>'name',''))<>''
$$;
CREATE FUNCTION public.she_perf_today() RETURNS date LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date $$;
CREATE FUNCTION public.she_perf_allow(p_actor uuid,p_scope text,p_write boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce((SELECT a.status='approved' AND (a.role='super_admin' OR (a.role IN ('admin','viewer_admin') AND NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE) AND a.permissions->p_scope='true'::jsonb AND (NOT p_write OR (a.role='admin' AND a.permissions->(p_scope||'_write')='true'::jsonb)))) FROM public.she_v24_accounts a WHERE a.id=p_actor),false)
$$;
-- All penalty changes serialize on a short transaction lock. Red designation is stored, never recalculated away.
CREATE FUNCTION public.she_perf_latch(p_id uuid,p_actor uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.she_v24_penalties%rowtype; changed integer;
BEGIN
 PERFORM pg_advisory_xact_lock(7041202604);
 SELECT * INTO p FROM public.she_v24_penalties WHERE id=p_id;
 IF NOT FOUND OR p.level<>'2OUT' OR p.source_cancelled OR p.archived_at IS NOT NULL THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_penalties q WHERE q.worker_key=p.worker_key AND q.id<>p.id AND q.level='2OUT' AND q.archived_at IS NULL AND NOT q.source_cancelled AND abs(q.issued_on-p.issued_on)<60) THEN RETURN; END IF;
 INSERT INTO public.she_v24_penalty_holds AS h(worker_key,worker_name,worker_no,company,active,designated_at)
 VALUES(p.worker_key,p.worker_name,p.worker_no,p.company,true,clock_timestamp())
 ON CONFLICT(worker_key) DO UPDATE SET worker_name=excluded.worker_name,worker_no=excluded.worker_no,company=excluded.company,active=true,designated_at=excluded.designated_at,resolved_at=NULL,resolved_by=NULL,resolution=NULL WHERE NOT h.active;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed>0 THEN INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,note) VALUES(p.worker_key,p.id,'hold',p_actor,'60일 이내 2OUT 2회 이상'); END IF;
END $$;
-- 1OUT is retired only after the following 2OUT's 60th day. A held worker cannot archive any penalty.
CREATE FUNCTION public.she_perf_penalty_expiry(p public.she_v24_penalties) RETURNS date LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN p.level='2OUT' THEN p.issued_on+60 ELSE
 (SELECT min(q.issued_on)+60 FROM public.she_v24_penalties q WHERE q.worker_key=p.worker_key AND q.level='2OUT' AND NOT q.source_cancelled AND q.issued_on>=p.issued_on AND NOT EXISTS(SELECT 1 FROM public.she_v24_penalties n WHERE n.worker_key=p.worker_key AND n.level='1OUT' AND NOT n.source_cancelled AND n.issued_on>p.issued_on AND n.issued_on<=q.issued_on)) END
$$;
-- Automatic NC link: explicit unique worker key, or exact company+name fallback for legacy clients.
CREATE FUNCTION public.she_perf_nc_before() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w jsonb; n integer; k text;
BEGIN
 IF NEW.penalty NOT IN ('1OUT','2OUT') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND (NEW.penalty,NEW.worker_key,NEW.company,NEW.violator) IS NOT DISTINCT FROM (OLD.penalty,OLD.worker_key,OLD.company,OLD.violator) THEN RETURN NEW; END IF;
 IF coalesce(NEW.worker_key,'')='' THEN
  SELECT count(*),min(public.she_perf_worker_key(x)) INTO n,k FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND btrim(x->>'name')=btrim(NEW.violator) AND btrim(x->>'company')=btrim(NEW.company) AND public.she_perf_worker_key(x) IS NOT NULL;
  IF n<>1 THEN RAISE EXCEPTION '패널티 대상 근로자 고유번호 확인 필요'; END IF;
  NEW.worker_key=k;
 END IF;
 w=public.she_perf_worker(NEW.worker_key);
 IF w IS NULL OR btrim(w->>'name')<>btrim(NEW.violator) OR btrim(w->>'company')<>btrim(NEW.company) THEN RAISE EXCEPTION '패널티 대상 근로자 및 업체 확인 필요'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION public.she_perf_nc_sync() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.she_v24_penalties%rowtype; w jsonb; v_id uuid; v_changed boolean;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.penalty,NEW.worker_key,NEW.registered_date,NEW.content,NEW.violator,NEW.company) IS NOT DISTINCT FROM (OLD.penalty,OLD.worker_key,OLD.registered_date,OLD.content,OLD.violator,OLD.company) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' OR NEW.penalty NOT IN ('1OUT','2OUT') THEN
  IF TG_OP='DELETE' THEN v_id=OLD.id; ELSE v_id=NEW.id; END IF;
  PERFORM pg_advisory_xact_lock(7041202604);
  UPDATE public.she_v24_penalties SET source_cancelled=true,updated_at=clock_timestamp(),revision=revision+1 WHERE source_id=v_id AND NOT source_cancelled AND archived_at IS NULL RETURNING * INTO p;
  IF FOUND THEN INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,note) VALUES(p.worker_key,p.id,'source_cancelled','원본 부적합 취소 또는 삭제 · 이력 보존'); END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(7041202604);
 SELECT * INTO p FROM public.she_v24_penalties WHERE source_id=NEW.id;
 IF FOUND AND p.archived_at IS NOT NULL THEN RETURN NEW; END IF;
 -- Don't silently transfer an existing disciplinary record to another worker.
 IF FOUND AND p.worker_key IS DISTINCT FROM NEW.worker_key THEN RAISE EXCEPTION '연동된 패널티 근로자는 변경할 수 없습니다. 원본 정정 절차 필요'; END IF;
 v_changed=NOT FOUND OR p.level IS DISTINCT FROM NEW.penalty OR p.issued_on IS DISTINCT FROM NEW.registered_date OR p.source_cancelled;
 w=public.she_perf_worker(NEW.worker_key);
 IF w IS NULL THEN
  IF p.id IS NOT NULL THEN w=jsonb_build_object('name',p.worker_name,'worker_no',p.worker_no,'company',p.company); ELSE RAISE EXCEPTION '연명부 근로자 확인 필요'; END IF;
 END IF;
 INSERT INTO public.she_v24_penalties AS q(source_id,worker_key,worker_name,worker_no,company,level,issued_on,reason,created_by)
 VALUES(NEW.id,NEW.worker_key,w->>'name',w->>'worker_no',w->>'company',NEW.penalty,NEW.registered_date,NEW.content,NEW.created_by)
 ON CONFLICT(source_id) DO UPDATE SET level=excluded.level,issued_on=excluded.issued_on,reason=excluded.reason,source_cancelled=false,updated_at=clock_timestamp(),revision=q.revision+1
 WHERE q.archived_at IS NULL RETURNING id INTO v_id;
 IF v_changed AND v_id IS NOT NULL THEN PERFORM public.she_perf_latch(v_id,NEW.created_by); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER she_perf_nc_before BEFORE INSERT OR UPDATE OF penalty,worker_key,company,violator ON public.she_v24_nonconformities FOR EACH ROW EXECUTE FUNCTION public.she_perf_nc_before();
CREATE TRIGGER she_perf_nc_sync AFTER INSERT OR UPDATE OR DELETE ON public.she_v24_nonconformities FOR EACH ROW EXECUTE FUNCTION public.she_perf_nc_sync();
CREATE OR REPLACE FUNCTION public.she_v24_nc_create_v2(p_actor uuid, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date; m text; n bigint; rec public.she_v24_nonconformities%rowtype;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,71244));
 select * into rec from public.she_v24_nonconformities where request_id=p_request;
 if found then
  if rec.created_by<>p_actor then return jsonb_build_object('code',409); end if;
  if (rec.trade,rec.company,rec.location,rec.work_name,rec.team_leader,rec.violator,rec.detector,rec.detector_org,rec.category,rec.content,rec.corrective_action,rec.work_stopped,rec.penalty,CASE WHEN coalesce(p_data->>'worker_key','')='' THEN '' ELSE COALESCE(rec.worker_key,'') END) is distinct from
     (p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',COALESCE(p_data->>'worker_key','')) then return jsonb_build_object('code',409); end if;
  return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',true);
 end if;
 if exists(select 1 from public.she_v24_nc_change_log where deleted_request_id=p_request) then return jsonb_build_object('code',409); end if;
 d:=(clock_timestamp() at time zone 'Asia/Seoul')::date; m:=to_char(d,'YYYYMM');
 insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m,1)
 on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by,worker_key)
 values(p_request,to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end,d,m,n,p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',p_actor,NULLIF(p_data->>'worker_key',''))
 returning * into rec;
 return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',false);
end $function$;
CREATE OR REPLACE FUNCTION public.she_v24_nc_update_v2(p_actor uuid, p_id uuid, p_revision bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype;
begin
 if not she_permission_v2.actor_allowed(p_actor,'nonconformity',true) then return jsonb_build_object('code',403); end if;
 if p_revision is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 update public.she_v24_nonconformities set trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',worker_key=CASE WHEN p_data ? 'worker_key' THEN NULLIF(p_data->>'worker_key','') ELSE worker_key END,revision=revision+1 where id=p_id;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,rec.management_no);
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no);
end $function$;
CREATE FUNCTION public.she_perf_text(x jsonb,k text,maxlen integer,required boolean DEFAULT true) RETURNS text LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v text;
BEGIN
 IF x ? k AND jsonb_typeof(x->k)<>'string' THEN RAISE EXCEPTION '입력 형식 오류'; END IF;
 v=btrim(coalesce(x->>k,''));
 IF length(v)>maxlen OR (required AND v='') THEN RAISE EXCEPTION '필수 항목 또는 글자 수 확인'; END IF;
 RETURN v;
END $$;
CREATE FUNCTION public.she_perf_date(x jsonb,k text,required boolean DEFAULT true) RETURNS date LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v text; d date;
BEGIN v=public.she_perf_text(x,k,10,required);IF v='' THEN RETURN NULL;END IF;
 IF v!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '날짜 형식 오류'; END IF;
 d=v::date;IF to_char(d,'YYYY-MM-DD')<>v THEN RAISE EXCEPTION '날짜 오류'; END IF; RETURN d;
END $$;
CREATE FUNCTION public.she_perf_penalty_rows(k text,can_write boolean,compact boolean DEFAULT false) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(r ORDER BY issued_on DESC,id),'[]'::jsonb) FROM (
 SELECT p.id,p.issued_on,CASE WHEN compact THEN jsonb_build_object('id',p.id,'level',p.level,'issued_on',p.issued_on,'reason',p.reason,'source_cancelled',p.source_cancelled)
 ELSE to_jsonb(p)-'request_id'-'created_by'-'archived_by'-'archived_at' END ||
 jsonb_build_object('expired_on',public.she_perf_penalty_expiry(p),'held',coalesce(h.active,false),
 'expired',NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false),
 'can_archive',can_write AND NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false)) r
 FROM public.she_v24_penalties p LEFT JOIN public.she_v24_penalty_holds h USING(worker_key)
 WHERE p.worker_key=k AND p.archived_at IS NULL ORDER BY p.issued_on DESC,p.id LIMIT 200
 ) q
$$;
CREATE FUNCTION public.she_perf_api(p_actor uuid,p_action text,p_data jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a public.she_v24_accounts%rowtype; c public.she_v24_accidents%rowtype; p public.she_v24_penalties%rowtype; h public.she_v24_penalty_holds%rowtype;
 k text; term text; filter text; st text; lev text; note text; typ text; place text; d date; nx date; w jsonb; result jsonb; req uuid; target uuid; off integer; rev bigint; can_a boolean; can_p boolean; can_r boolean; wr_a boolean; wr_p boolean; today date=public.she_perf_today();
BEGIN
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR a.status<>'approved' THEN RETURN jsonb_build_object('code',403); END IF;
 can_a=public.she_perf_allow(p_actor,'accident',false);can_p=public.she_perf_allow(p_actor,'penalty',false);can_r=public.she_perf_allow(p_actor,'roster',false);
 wr_a=public.she_perf_allow(p_actor,'accident',true);wr_p=public.she_perf_allow(p_actor,'penalty',true);
 IF p_action='candidates' THEN
  IF NOT (wr_a OR wr_p OR public.she_perf_allow(p_actor,'nonconformity',true)) THEN RETURN jsonb_build_object('code',403); END IF;
  term=lower(public.she_perf_text(p_data,'search',100,false));
  IF length(term)<2 THEN RETURN jsonb_build_object('code',200,'workers','[]'::jsonb); END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (
   SELECT v.key,x->>'name' name,coalesce(x->>'workerNo','') worker_no,coalesce(x->>'company','') company,coalesce(x->>'process','') trade,btrim(coalesce(x->>'resignDate',''))<>'' resigned
   FROM (SELECT x,public.she_perf_worker_key(x) key,count(*) over (partition by public.she_perf_worker_key(x)) duplicate_count FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master') v
   WHERE v.key IS NOT NULL AND v.duplicate_count=1 AND btrim(coalesce(x->>'name',''))<>'' AND strpos(lower(concat_ws(' ',x->>'name',x->>'workerNo',x->>'company')),term)>0
   ORDER BY x->>'name',x->>'workerNo' LIMIT 50) q;
  RETURN jsonb_build_object('code',200,'workers',result);
 END IF;
 IF p_action='worker_history' THEN
  IF NOT can_r OR NOT(can_a OR can_p) THEN RETURN jsonb_build_object('code',403); END IF;
  k=public.she_perf_text(p_data,'worker_key',180);IF public.she_perf_worker(k) IS NULL THEN RETURN jsonb_build_object('code',404); END IF;
  result=jsonb_build_object('code',200,'accident_allowed',can_a,'penalty_allowed',can_p);
  IF can_a THEN result=result||jsonb_build_object('accidents',(SELECT coalesce(jsonb_agg(q ORDER BY occurred_on DESC,id),'[]'::jsonb) FROM (SELECT id,occurred_on,circumstance FROM public.she_v24_accidents WHERE worker_key=k AND deleted_at IS NULL ORDER BY occurred_on DESC,id LIMIT 200)q)); END IF;
  IF can_p THEN result=result||jsonb_build_object('penalties',public.she_perf_penalty_rows(k,wr_p,true),'held',coalesce((SELECT active FROM public.she_v24_penalty_holds WHERE worker_key=k),false)); END IF;
  RETURN result;
 END IF;
 IF p_action IN ('accident_list','penalty_list') THEN
  IF (p_action='accident_list' AND NOT can_a) OR (p_action='penalty_list' AND NOT can_p) THEN RETURN jsonb_build_object('code',403); END IF;
  term=lower(public.she_perf_text(p_data,'search',100,false));filter=public.she_perf_text(p_data,'filter',30,false);off=coalesce((p_data->>'offset')::integer,0);
  IF off<0 OR off>100000 THEN RETURN jsonb_build_object('code',400);END IF;
  IF p_action='accident_list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT id,worker_key,worker_name,worker_no,company,trade,occurred_on,accident_type,status,next_action,revision FROM public.she_v24_accidents WHERE deleted_at IS NULL AND (filter='' OR filter='all' OR (filter='active' AND status<>'closed') OR status=filter OR (filter='overdue' AND status<>'closed' AND next_action<today)) AND strpos(lower(concat_ws(' ',worker_name,worker_no,company)),term)>0 ORDER BY occurred_on DESC,id LIMIT 31 OFFSET off) q;
  ELSE
   WITH names AS (
    SELECT DISTINCT ON(worker_key) worker_key,worker_name,worker_no,company FROM (
      SELECT worker_key,worker_name,worker_no,company,updated_at dt FROM public.she_v24_penalties WHERE archived_at IS NULL
      UNION ALL SELECT worker_key,worker_name,worker_no,company,designated_at FROM public.she_v24_penalty_holds WHERE active
    )n ORDER BY worker_key,dt DESC
   ), summary AS (
    SELECT n.*,coalesce(ho.active,false) held,max(pe.issued_on) FILTER(WHERE pe.level='1OUT' AND NOT pe.source_cancelled) last1,
     max(pe.issued_on) FILTER(WHERE pe.level='2OUT' AND NOT pe.source_cancelled) last2,
     bool_or(pe.level='1OUT' AND NOT pe.source_cancelled AND (public.she_perf_penalty_expiry(pe) IS NULL OR public.she_perf_penalty_expiry(pe)>today)) has1,
     bool_or(pe.level='2OUT' AND NOT pe.source_cancelled AND pe.issued_on+60>today) has2,
     bool_or(NOT coalesce(ho.active,false) AND public.she_perf_penalty_expiry(pe)<=today) has_expired
    FROM names n LEFT JOIN public.she_v24_penalties pe ON pe.worker_key=n.worker_key AND pe.archived_at IS NULL LEFT JOIN public.she_v24_penalty_holds ho ON ho.worker_key=n.worker_key
    WHERE strpos(lower(concat_ws(' ',n.worker_name,n.worker_no,n.company)),term)>0 GROUP BY n.worker_key,n.worker_name,n.worker_no,n.company,ho.active
   )
   SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT * FROM summary WHERE filter IN ('','all') OR (filter='hold' AND held) OR (filter='1OUT' AND has1) OR (filter='2OUT' AND has2) OR (filter='expired' AND has_expired) ORDER BY held DESC,coalesce(last2,last1) DESC NULLS LAST,worker_key LIMIT 31 OFFSET off)q;
  END IF;
  RETURN jsonb_build_object('code',200,'rows',result,'writable',CASE WHEN p_action='accident_list' THEN wr_a ELSE wr_p END);
 END IF;
 IF p_action='accident_detail' THEN
  IF NOT can_a THEN RETURN jsonb_build_object('code',403);END IF;
  SELECT * INTO c FROM public.she_v24_accidents WHERE id=(p_data->>'id')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
  off=coalesce((p_data->>'offset')::integer,0);IF off<0 OR off>100000 THEN RETURN jsonb_build_object('code',400);END IF;
  RETURN jsonb_build_object('code',200,'record',to_jsonb(c)-'request_id'-'created_by','actions',(SELECT coalesce(jsonb_agg(q),'[]'::jsonb) FROM(SELECT ac.action_on,ac.status,ac.note,ac.next_action,ac.actor_name,ac.created_at FROM public.she_v24_accident_actions ac WHERE ac.accident_id=c.id ORDER BY ac.created_at DESC,ac.id LIMIT 31 OFFSET off)q),'writable',wr_a);
 END IF;
 IF p_action='penalty_detail' THEN
  IF NOT can_p THEN RETURN jsonb_build_object('code',403);END IF;
  k=public.she_perf_text(p_data,'worker_key',180);
  RETURN jsonb_build_object('code',200,'penalties',public.she_perf_penalty_rows(k,wr_p),'hold',(SELECT to_jsonb(hh)-'resolved_by' FROM public.she_v24_penalty_holds hh WHERE worker_key=k),'audit',(SELECT coalesce(jsonb_agg(q),'[]'::jsonb) FROM(SELECT au.event_type,au.note,au.actor_name,au.created_at FROM public.she_v24_penalty_audit au WHERE au.worker_key=k ORDER BY au.created_at DESC LIMIT 50)q),'writable',wr_p);
 END IF;
 IF p_action IN ('accident_create','accident_action','accident_correct','accident_delete') THEN
  IF NOT wr_a THEN RETURN jsonb_build_object('code',403);END IF;
  req=(p_data->>'request_id')::uuid;
  IF req IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(req::text,70412));
  IF p_action='accident_create' THEN
   SELECT * INTO c FROM public.she_v24_accidents WHERE request_id=req;
   IF FOUND THEN RETURN jsonb_build_object('code',CASE WHEN c.created_by=p_actor THEN 200 ELSE 409 END,'id',c.id);END IF;
   k=public.she_perf_text(p_data,'worker_key',180);w=public.she_perf_worker(k);IF w IS NULL THEN RETURN jsonb_build_object('code',400,'error','근로자 식별값 확인 필요');END IF;
   d=public.she_perf_date(p_data,'occurred_on');nx=public.she_perf_date(p_data,'next_action');typ=public.she_perf_text(p_data,'accident_type',80);place=public.she_perf_text(p_data,'location',200,false);note=public.she_perf_text(p_data,'circumstance',5000);
   IF d>today OR nx<d THEN RETURN jsonb_build_object('code',400,'error','발생일 및 조치일 확인');END IF;
   INSERT INTO public.she_v24_accidents(request_id,worker_key,worker_name,worker_no,company,trade,occurred_on,accident_type,location,circumstance,status,next_action,created_by) VALUES(req,k,w->>'name',w->>'worker_no',w->>'company',w->>'trade',d,typ,place,note,'registered',nx,p_actor) RETURNING * INTO c;
   note=public.she_perf_text(p_data,'note',5000,false);IF note='' THEN note='최초 사고 등록';END IF;st='registered';
  ELSE
   target=(p_data->>'id')::uuid;
   IF EXISTS(SELECT 1 FROM public.she_v24_accident_actions WHERE request_id=req AND accident_id=target AND actor_id=p_actor) THEN RETURN jsonb_build_object('code',200,'id',target);END IF;
   SELECT * INTO c FROM public.she_v24_accidents WHERE id=target AND deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
   rev=(p_data->>'revision')::bigint;IF rev IS DISTINCT FROM c.revision THEN RETURN jsonb_build_object('code',409);END IF;
   note=public.she_perf_text(p_data,'note',5000);nx=c.next_action;
   IF p_action='accident_action' THEN
    IF c.status='closed' THEN RETURN jsonb_build_object('code',409,'error','종결된 사고입니다.');END IF;
    st=public.she_perf_text(p_data,'status',30);IF st NOT IN ('action','tracking','closed') THEN RETURN jsonb_build_object('code',400);END IF;
    nx=CASE WHEN st='closed' THEN NULL ELSE public.she_perf_date(p_data,'next_action') END;
    IF nx<today THEN RETURN jsonb_build_object('code',400,'error','다음 조치 예정일 확인');END IF;
    UPDATE public.she_v24_accidents SET status=st,next_action=nx,updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;
   ELSIF p_action='accident_correct' THEN
    d=public.she_perf_date(p_data,'occurred_on');IF d>today OR (c.next_action IS NOT NULL AND c.next_action<d) THEN RETURN jsonb_build_object('code',400);END IF;
    typ=public.she_perf_text(p_data,'accident_type',80);place=public.she_perf_text(p_data,'location',200,false);
    note='기존 발생일: '||c.occurred_on||' / 유형: '||c.accident_type||' / 장소: '||c.location||' / 경위: '||left(c.circumstance,1500)||E'\n정정 사유: '||left(note,2500);
    UPDATE public.she_v24_accidents SET occurred_on=d,accident_type=typ,location=place,circumstance=public.she_perf_text(p_data,'circumstance',5000),updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;st='corrected';
   ELSE UPDATE public.she_v24_accidents SET deleted_at=clock_timestamp(),updated_at=clock_timestamp(),revision=revision+1 WHERE id=c.id;st='deleted'; END IF;
  END IF;
  INSERT INTO public.she_v24_accident_actions(request_id,accident_id,action_on,status,note,next_action,actor_id,actor_name) VALUES(req,c.id,today,st,note,nx,p_actor,a.display_name);
  RETURN jsonb_build_object('code',200,'id',c.id);
 END IF;
 IF p_action IN ('penalty_create','penalty_correct','penalty_archive','penalty_release') THEN
  IF NOT wr_p THEN RETURN jsonb_build_object('code',403);END IF;
  PERFORM pg_advisory_xact_lock(7041202604);
  IF p_action='penalty_release' THEN
   k=public.she_perf_text(p_data,'worker_key',180);note=public.she_perf_text(p_data,'note',5000);
   UPDATE public.she_v24_penalty_holds SET active=false,resolved_at=clock_timestamp(),resolved_by=p_actor,resolution=note WHERE worker_key=k AND active RETURNING * INTO h;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',409);END IF;
   INSERT INTO public.she_v24_penalty_audit(worker_key,event_type,actor_id,actor_name,note) VALUES(k,'release',p_actor,a.display_name,note);
   RETURN jsonb_build_object('code',200);
  END IF;
  IF p_action='penalty_create' THEN
   req=(p_data->>'request_id')::uuid;IF req IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
   SELECT * INTO p FROM public.she_v24_penalties WHERE request_id=req;
   IF FOUND THEN RETURN jsonb_build_object('code',CASE WHEN p.created_by=p_actor THEN 200 ELSE 409 END,'id',p.id);END IF;
   k=public.she_perf_text(p_data,'worker_key',180);w=public.she_perf_worker(k);IF w IS NULL THEN RETURN jsonb_build_object('code',400);END IF;
   lev=public.she_perf_text(p_data,'level',4);d=public.she_perf_date(p_data,'issued_on');note=public.she_perf_text(p_data,'reason',5000);
   IF lev NOT IN ('1OUT','2OUT') OR d>today THEN RETURN jsonb_build_object('code',400);END IF;
   INSERT INTO public.she_v24_penalties(request_id,worker_key,worker_name,worker_no,company,level,issued_on,reason,created_by) VALUES(req,k,w->>'name',w->>'worker_no',w->>'company',lev,d,note,p_actor) RETURNING * INTO p;
   PERFORM public.she_perf_latch(p.id,p_actor);
  ELSE
   target=(p_data->>'id')::uuid;SELECT * INTO p FROM public.she_v24_penalties WHERE id=target AND archived_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('code',404);END IF;
   IF p_action='penalty_archive' THEN
    IF EXISTS(SELECT 1 FROM public.she_v24_penalty_holds WHERE worker_key=p.worker_key AND active) OR public.she_perf_penalty_expiry(p) IS NULL OR public.she_perf_penalty_expiry(p)>today THEN RETURN jsonb_build_object('code',409,'error','60일 경과 및 지속관리 해제된 이력만 삭제 가능');END IF;
    UPDATE public.she_v24_penalties SET archived_at=clock_timestamp(),archived_by=p_actor,revision=revision+1 WHERE id=p.id;
    INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,actor_name,note) VALUES(p.worker_key,p.id,'archive',p_actor,a.display_name,'60일 경과 이력 삭제');
   ELSE
    IF p.source_id IS NOT NULL OR (p_data->>'revision')::bigint IS DISTINCT FROM p.revision THEN RETURN jsonb_build_object('code',409,'error','원본 부적합 또는 최신 이력에서 수정하세요.');END IF;
    lev=public.she_perf_text(p_data,'level',4);d=public.she_perf_date(p_data,'issued_on');note=public.she_perf_text(p_data,'reason',5000);
    IF lev NOT IN ('1OUT','2OUT') OR d>today THEN RETURN jsonb_build_object('code',400);END IF;
    INSERT INTO public.she_v24_penalty_audit(worker_key,penalty_id,event_type,actor_id,actor_name,note) VALUES(p.worker_key,p.id,'correction',p_actor,a.display_name,p.level||' '||p.issued_on||' / '||left(p.reason,2000)||E'\n정정: '||public.she_perf_text(p_data,'note',2000));
    UPDATE public.she_v24_penalties SET level=lev,issued_on=d,reason=note,updated_at=clock_timestamp(),revision=revision+1 WHERE id=p.id;
    IF p.level IS DISTINCT FROM lev OR p.issued_on IS DISTINCT FROM d THEN PERFORM public.she_perf_latch(p.id,p_actor);END IF;
   END IF;
  END IF;
  RETURN jsonb_build_object('code',200,'id',p.id);
 END IF;
 RETURN jsonb_build_object('code',400);
END $$;
-- Explicit grants on new SQL routines. No anonymous/direct browser access.
DO $grant$ DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'she_perf_%' LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature);
 END LOOP;
END $grant$;

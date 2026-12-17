set check_function_bodies=off;
-- ##SECTION
create schema if not exists she_private;
create schema if not exists she_realtime_private;
create schema if not exists she_permission_v2;
create schema if not exists she_edu_history_v1;
create schema if not exists she_edu_form_private;
create schema if not exists she_v24_internal;
-- ##SECTION
grant usage on schema she_private to authenticated;
grant usage on schema she_realtime_private to anon;
grant usage on schema she_realtime_private to service_role;
grant usage on schema she_permission_v2 to service_role;
grant usage on schema she_edu_history_v1 to service_role;
grant usage on schema she_edu_form_private to service_role;
grant usage on schema she_v24_internal to service_role;
-- ##SECTION
create sequence if not exists public.she_v24_nc_change_log_event_id_seq;
create sequence if not exists public.she_v24_account_deletion_log_id_seq;
create sequence if not exists public.she_v24_demo_cleanup_backups_backup_id_seq;
create sequence if not exists public.she_v24_health_followup_actions_id_seq;
create sequence if not exists public.she_v24_mobile_export_incidents_id_seq;
create sequence if not exists public.she_v24_onepage_history_revision_id_seq;
create sequence if not exists public.she_v24_risk_cleanup_backups_id_seq;
create sequence if not exists public.she_v24_security_events_id_seq;
create sequence if not exists public.she_v24_store_history_history_id_seq;
-- ##SECTION
create table if not exists public.hanyang_safety_store (id text not null, documents jsonb default '[]'::jsonb not null, items jsonb default '[]'::jsonb not null, users jsonb default '[]'::jsonb not null, updated_at timestamp with time zone default now() not null);
create table if not exists public.she_profiles (user_id uuid not null, display_name text not null, department text default ''::text not null, role text default 'worker'::text not null, status text default 'pending'::text not null, permissions jsonb default '{"health": false, "roster": false, "safety": false, "education": false}'::jsonb not null, updated_at timestamp with time zone default now() not null, created_at timestamp with time zone default now() not null);
create table if not exists public.she_settings (singleton boolean default true not null, maintenance_mode boolean default false not null, updated_at timestamp with time zone default now() not null, updated_by uuid);
create table if not exists public.she_v24_accident_actions (id uuid default gen_random_uuid() not null, request_id uuid not null, accident_id uuid not null, action_on date not null, status text not null, note text not null, next_action date, actor_id uuid not null, actor_name text not null, created_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_accidents (id uuid default gen_random_uuid() not null, request_id uuid not null, worker_key text not null, worker_name text not null, worker_no text default ''::text not null, company text default ''::text not null, trade text default ''::text not null, occurred_on date not null, accident_type text not null, location text default ''::text not null, circumstance text not null, status text not null, next_action date, revision bigint default 1 not null, created_by uuid not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, deleted_at timestamp with time zone);
create table if not exists public.she_v24_account_deletion_log (id bigint generated always as identity not null, deleted_account_id uuid not null, login_id text not null, display_name text not null, deleted_by uuid not null, deleted_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_accounts (id uuid default gen_random_uuid() not null, login_id text not null, display_name text not null, department text default ''::text not null, pwd_salt text not null, pwd_hash text not null, pwd_iterations integer default 310000 not null, role text default 'worker'::text not null, status text default 'pending'::text not null, permissions jsonb default '{"health": false, "roster": false, "safety": false, "education": false}'::jsonb not null, failed_attempts integer default 0 not null, locked_until timestamp with time zone, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, job_rank text);
create table if not exists public.she_v24_community_comments (id uuid default gen_random_uuid() not null, post_id uuid not null, author_id uuid not null, author_name text not null, body text not null, created_at timestamp with time zone default now() not null, deleted_at timestamp with time zone);
create table if not exists public.she_v24_community_posts (id uuid default gen_random_uuid() not null, board text not null, category text not null, title text not null, body text not null, author_id uuid not null, author_name text not null, status text default 'received'::text not null, official_reply text default ''::text not null, pinned boolean default false not null, views bigint default 0 not null, version integer default 1 not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, deleted_at timestamp with time zone);
create table if not exists public.she_v24_demo_cleanup_backups (backup_id bigint generated always as identity not null, cleanup_reason text not null, previous_meta jsonb not null, previous_chunk_0 jsonb not null, removed_item_ids text[] not null, created_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_health_followup_actions (id bigint generated always as identity not null, case_id uuid not null, actor_id uuid not null, action_on date not null, status text not null, next_action date, note text default ''::text not null, created_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_health_followup_cases (id uuid default gen_random_uuid() not null, worker_uid text not null, worker_no text default ''::text not null, worker_name text not null, company text default ''::text not null, planned_entry date not null, opened_on date not null, reason text not null, status text not null, next_action date, owner_id uuid not null, closed_on date, version bigint default 1 not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_library_notices (id uuid not null, title text not null, notice_date date not null, file_name text not null, file_size bigint not null, status text default 'uploading'::text not null, created_by uuid not null, created_at timestamp with time zone default now() not null, revision bigint default 1 not null);
create table if not exists public.she_v24_login_throttle (bucket_key text not null, window_start timestamp with time zone not null, attempts integer default 0 not null, updated_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_mobile_export_incidents (id bigint generated always as identity not null, account_id uuid not null, session_id uuid, export_key text not null, detected_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_nc_change_log (event_id bigint generated always as identity not null, record_id uuid not null, actor_id uuid not null, event_type text not null, old_management_no text not null, new_management_no text, deleted_request_id uuid, changed_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_nc_month_counter (month_key text not null, last_seq bigint not null);
create table if not exists public.she_v24_nonconformities (id uuid default gen_random_uuid() not null, request_id uuid not null, management_no text not null, registered_date date not null, month_key text not null, month_seq bigint not null, trade text not null, company text not null, location text default ''::text not null, work_name text default ''::text not null, team_leader text default ''::text not null, violator text not null, detector text not null, detector_org text not null, category text not null, content text not null, corrective_action text default ''::text not null, work_stopped boolean default false not null, penalty text default 'none'::text not null, created_by uuid not null, created_at timestamp with time zone default now() not null, revision bigint default 1 not null, worker_key text);
create table if not exists public.she_v24_onepage_history (revision_id bigint generated always as identity not null, actor_id uuid not null, previous_payload jsonb not null, previous_updated_at timestamp with time zone not null, created_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_onepage_photos (id text not null, row_id text not null, taken_at bigint not null, caption text default ''::text not null, filename text default ''::text not null, width integer default 0 not null, height integer default 0 not null, mime_type text default 'image/jpeg'::text not null, photo_data_url text not null, thumbnail_data_url text not null, updated_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_onepage_state (id text not null, payload jsonb not null, updated_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_penalties (id uuid default gen_random_uuid() not null, request_id uuid, source_id uuid, worker_key text not null, worker_name text not null, worker_no text default ''::text not null, company text default ''::text not null, level text not null, issued_on date not null, reason text not null, created_by uuid not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null, revision bigint default 1 not null, archived_at timestamp with time zone, archived_by uuid, source_cancelled boolean default false not null);
create table if not exists public.she_v24_penalty_audit (id uuid default gen_random_uuid() not null, worker_key text not null, penalty_id uuid, event_type text not null, actor_id uuid, actor_name text, note text default ''::text not null, created_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_penalty_holds (worker_key text not null, worker_name text not null, worker_no text default ''::text not null, company text default ''::text not null, active boolean default true not null, designated_at timestamp with time zone default now() not null, resolved_at timestamp with time zone, resolved_by uuid, resolution text);
create table if not exists public.she_v24_recurrence_documents (id uuid not null, title text not null, incident_date date not null, category text not null, original_name text not null, original_type text not null, original_size bigint not null, preview_type text not null, preview_size bigint not null, has_separate_preview boolean not null, status text default 'uploading'::text not null, created_by uuid not null, created_at timestamp with time zone default now() not null, company text default ''::text not null);
create table if not exists public.she_v24_risk_cleanup_backups (id bigint generated always as identity not null, reason text not null, prior_meta jsonb not null, prior_chunks jsonb not null, previous_count integer not null, corrected_count integer not null, created_at timestamp with time zone default clock_timestamp() not null);
create table if not exists public.she_v24_roster_delta_parts (actor_id uuid not null, batch_id uuid not null, session_hash text not null, expected_at timestamp with time zone not null, part_index integer not null, part_count integer not null, ops jsonb not null, op_bytes integer not null, op_count integer not null, expires_at timestamp with time zone not null);
create table if not exists public.she_v24_safety_import_parts (actor_id uuid not null, upload_id uuid not null, part_index integer not null, part_count integer not null, base_meta_updated_at timestamp with time zone not null, import_mode text not null, target_doc_id text, document jsonb not null, items jsonb not null, created_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_security_events (id bigint generated always as identity not null, created_at timestamp with time zone default now() not null, actor_id uuid, target_id uuid, event_type text not null, severity text not null, details jsonb default '{}'::jsonb not null);
create table if not exists public.she_v24_sessions (id uuid default gen_random_uuid() not null, account_id uuid not null, refresh_hash text not null, expires_at timestamp with time zone not null, revoked_at timestamp with time zone, created_at timestamp with time zone default now() not null, last_activity_at timestamp with time zone, last_presence_at timestamp with time zone);
create table if not exists public.she_v24_signup_config (id text not null, enabled_until timestamp with time zone, changed_by uuid, updated_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_signup_throttle (window_start timestamp with time zone not null, attempts integer default 0 not null, updated_at timestamp with time zone default now() not null);
create table if not exists public.she_v24_site_standards (document_no text not null, category text not null, title text not null, revision text not null, revision_date date not null, printed_page integer not null, pdf_page integer not null, body text not null, source_name text not null, imported_at timestamp with time zone default now() not null, extracted_tables jsonb default '[]'::jsonb not null);
create table if not exists public.she_v24_store_history (history_id bigint generated always as identity not null, store_id text not null, actor_id uuid not null, previous_row jsonb not null, created_at timestamp with time zone default clock_timestamp() not null);
create table if not exists she_edu_form_private.special_form (id integer not null, original_bytes bytea not null, registered_at timestamp with time zone default now() not null);
create table if not exists she_edu_history_v1.attendance (event_id text not null, worker_key text not null, course_key text not null, event_date text not null, outcome text not null, actual_hours numeric, reason text, note text);
create table if not exists she_edu_history_v1.events (event_id text not null, event_date text not null, course_key text not null, title text not null, education_batch text not null, regular_detail text not null, planned_hours numeric, confirmed_at text);
create table if not exists she_permission_v2.qa_runs (run_id text not null, claimed_at timestamp with time zone default now() not null);
create table if not exists she_permission_v2.release_state (module_id text not null, enabled boolean default false not null);
create table if not exists she_realtime_private.probe_limits (session_id uuid not null, window_start timestamp with time zone not null, attempts integer not null);
create table if not exists she_realtime_private.sync_watch (session_id uuid not null, scope text not null);
-- ##SECTION
CREATE OR REPLACE FUNCTION public.she_education_roster_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE items jsonb; output jsonb;
BEGIN
 IF NOT public.she_v24_can_access('education',false) THEN RAISE EXCEPTION '교육 연명부 조회 권한 없음' USING ERRCODE='42501'; END IF;
 SELECT coalesce(s.items::jsonb,'[]'::jsonb) INTO items FROM public.hanyang_safety_store s WHERE s.id='main_v1_roster_master';
 IF items IS NULL THEN RETURN '[]'::jsonb; END IF;
 IF jsonb_typeof(items)<>'array' THEN RAISE EXCEPTION '연명부 데이터 오류'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
 'workerNo',w->>'workerNo','uid',coalesce(w->>'uid',w->>'_uid',w->>'id'),
 'name',w->>'name','birth',w->>'birth','company',w->>'company','job',w->>'job',
 'resignDate',w->>'resignDate','samsungStartDate',w->>'samsungStartDate',
 'eduCommon',w->>'eduCommon','edu13ho',w->>'edu13ho','edu38ho',w->>'edu38ho',
 'edu4ho',w->>'edu4ho','edu35ho',w->>'edu35ho','eduClosed',w->>'eduClosed',
 'eduMsds',w->>'eduMsds','edu2ho',w->>'edu2ho','eduCrane',w->>'eduCrane'
 ) ORDER BY ord),'[]'::jsonb) INTO output
 FROM jsonb_array_elements(items) WITH ORDINALITY AS z(w,ord);
 RETURN output;
END $function$
;
CREATE OR REPLACE FUNCTION public.she_list_users()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '권한 없음' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.user_id,'name',p.display_name,
    'department',p.department,'role',p.role,'status',p.status,
    'permissions',p.permissions,'created_at',p.created_at) ORDER BY p.created_at DESC),'[]'::jsonb)
 INTO result FROM public.she_profiles p;
 RETURN result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v23_admin_set_access(p_user_id uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE current_user_role text; target_role text; k text; clean jsonb := '{}'::jsonb;
BEGIN
  SELECT role INTO current_user_role FROM public.she_profiles
   WHERE user_id=auth.uid() AND status='approved';
  IF current_user_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION '최고관리자만 권한을 변경할 수 있습니다.' USING ERRCODE='42501';
  END IF;
  IF p_user_id=auth.uid() THEN RAISE EXCEPTION '자신의 역할은 변경할 수 없습니다.'; END IF;
  SELECT role INTO target_role FROM public.she_profiles WHERE user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '가입 계정을 찾을 수 없습니다.'; END IF;
  IF target_role='super_admin' OR p_role='super_admin' THEN
    RAISE EXCEPTION '최고관리자 계정은 이 화면에서 생성·변경할 수 없습니다.';
  END IF;
  IF p_role NOT IN ('worker','admin','viewer_admin') THEN RAISE EXCEPTION '허용되지 않은 역할'; END IF;
  IF p_status NOT IN ('approved','pending','blocked','rejected') THEN RAISE EXCEPTION '허용되지 않은 계정 상태'; END IF;
  IF jsonb_typeof(p_permissions)<>'object' THEN RAISE EXCEPTION '권한 객체 형식 오류'; END IF;
  FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
    IF p_role='worker' THEN clean:=jsonb_set(clean,ARRAY[k],'false'::jsonb);
    ELSE
      IF p_permissions ? k AND jsonb_typeof(p_permissions->k)<>'boolean'
      THEN RAISE EXCEPTION '권한 값이 true/false가 아닙니다: %',k; END IF;
      clean:=jsonb_set(clean,ARRAY[k],to_jsonb(coalesce((p_permissions->>k)::boolean,false)));
    END IF;
  END LOOP;
  UPDATE public.she_profiles SET role=p_role,status=p_status,permissions=clean WHERE user_id=p_user_id;
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_can_access(p_module text, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; maintenance boolean := false; sid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN false; END IF;
 IF coalesce(auth.jwt()->>'she_id_auth','') <> '1' THEN
   RETURN public.she_v23_can_access(p_module,p_write);
 END IF;
 IF coalesce(auth.jwt()->>'she_id_session','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 sid := (auth.jwt()->>'she_id_session')::uuid;
 SELECT x.* INTO a FROM public.she_v24_accounts x
 JOIN public.she_v24_sessions s ON s.account_id=x.id
 WHERE x.id=auth.uid() AND s.id=sid AND s.revoked_at IS NULL AND s.expires_at>now();
 IF NOT FOUND OR a.status<>'approved' THEN RETURN false; END IF;
 SELECT coalesce(max(s.maintenance_mode::int),0)=1 INTO maintenance FROM public.she_settings s;
 IF maintenance AND a.role <> 'super_admin' THEN RETURN false; END IF;
 IF a.role='super_admin' THEN RETURN true; END IF;
 IF p_module='safety_view' THEN
   RETURN NOT p_write AND (a.role='worker' OR (a.role IN ('admin','viewer_admin') AND coalesce((a.permissions->>'safety')::boolean,false)));
 END IF;
 IF p_module NOT IN ('safety','health','roster','education') THEN RETURN false; END IF;
 IF p_write THEN
   RETURN a.role='admin'
     AND coalesce((a.permissions->>p_module)::boolean,false)
     AND coalesce((a.permissions->>(p_module||'_write'))::boolean,false);
 END IF;
 RETURN a.role IN ('admin','viewer_admin') AND coalesce((a.permissions->>p_module)::boolean,false);
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  -- Roster-only defense in depth for legacy service callers.
  IF p_id='main_v1_roster_master' THEN
    IF jsonb_array_length(p_items)>10000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
    -- One expansion of the JSON array; group on UID to retain duplicate detection.
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) x
      GROUP BY x->>'uid'
      HAVING count(*)>1 OR bool_or(
        jsonb_typeof(x) IS DISTINCT FROM 'object'
        OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'
        OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100
      )
    ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  END IF;

  RETURN she_v24_internal.cas_update_store(p_id,p_expected_updated_at,p_documents,p_items,p_users,p_actor);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_delete_account(p_actor_id uuid, p_target_id uuid, p_expected_login_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  actor_role text;
  actor_status text;
  deleted_id uuid;
  deleted_login text;
  deleted_name text;
BEGIN
  IF p_actor_id IS NULL OR p_target_id IS NULL OR p_expected_login_id IS NULL OR
     p_actor_id = p_target_id OR length(p_expected_login_id) > 32 OR
     p_expected_login_id !~ '^[a-z0-9][a-z0-9._-]{3,31}$' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  SELECT a.role, a.status INTO actor_role, actor_status
    FROM public.she_v24_accounts AS a WHERE a.id = p_actor_id;
  IF NOT FOUND OR actor_role IS DISTINCT FROM 'super_admin' OR actor_status IS DISTINCT FROM 'approved' THEN
    RETURN jsonb_build_object('status','forbidden');
  END IF;

  -- The login ID supplied in the confirmation dialog must still match the
  -- account being deleted. Never delete the active or any super-admin account.
  DELETE FROM public.she_v24_accounts AS a
    WHERE a.id = p_target_id
      AND a.login_id = p_expected_login_id
      AND a.role <> 'super_admin'
    RETURNING a.id, a.login_id, a.display_name
      INTO deleted_id, deleted_login, deleted_name;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;

  INSERT INTO public.she_v24_account_deletion_log
    (deleted_account_id, login_id, display_name, deleted_by)
  VALUES
    (deleted_id, deleted_login, deleted_name, p_actor_id);

  -- Existing she_v24_sessions(account_id) FK ON DELETE CASCADE
  -- atomically removes all tokens for the deleted account.
  RETURN jsonb_build_object('status','deleted','login_id',deleted_login);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_list(p_offset integer, p_active boolean, p_search text, p_filter text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
WITH clock AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d),
scoped AS (
 SELECT c.id,c.worker_uid,c.worker_no,c.worker_name,c.company,c.planned_entry,c.opened_on,c.reason,c.status,c.next_action,c.closed_on,c.version,c.updated_at,
 greatest(0,coalesce(c.closed_on,clock.d)-c.planned_entry) AS delay_days,clock.d
 FROM public.she_v24_health_followup_cases c CROSS JOIN clock WHERE NOT coalesce(p_active,false) OR c.closed_on IS NULL
),
filtered AS (
 SELECT * FROM scoped WHERE
 (coalesce(btrim(p_search),'')='' OR strpos(lower(worker_name||' '||worker_no||' '||company),lower(btrim(p_search)))>0)
 AND (coalesce(p_filter,'')='' OR
  CASE p_filter WHEN 'due' THEN closed_on IS NULL AND next_action BETWEEN d AND d+7
  WHEN 'overdue' THEN closed_on IS NULL AND next_action<d
  WHEN 'long' THEN closed_on IS NULL AND delay_days>=14
  ELSE status=p_filter END)
),
paged AS (
 SELECT id,worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,closed_on,version,updated_at,delay_days
 FROM filtered ORDER BY (closed_on IS NULL) DESC,next_action ASC NULLS LAST,delay_days DESC,updated_at DESC,id
 OFFSET greatest(0,least(coalesce(p_offset,0),1000000)) LIMIT 200
)
SELECT jsonb_build_object(
 'cases',coalesce((SELECT jsonb_agg(to_jsonb(paged)) FROM paged),'[]'::jsonb),
 'total',(SELECT count(*) FROM filtered),
 'scopeTotal',(SELECT count(*) FROM scoped),
 'due',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND next_action BETWEEN d AND d+7),
 'overdue',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND next_action<d),
 'longDelay',(SELECT count(*) FROM scoped WHERE closed_on IS NULL AND delay_days>=14))
$function$
;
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
CREATE OR REPLACE FUNCTION public.she_v24_set_user_audited(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE old_role text; old_status text; old_permissions jsonb; k text; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_role IS NULL OR p_role NOT IN ('worker','admin','viewer_admin') OR p_status IS NULL OR p_status NOT IN ('pending','approved','blocked','rejected') OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
  IF jsonb_typeof(p_permissions->k) IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_permissions->(k||'_write')) IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('code',400); END IF;
  IF (p_permissions->>(k||'_write'))::boolean AND (p_role<>'admin' OR NOT (p_permissions->>k)::boolean) THEN RETURN jsonb_build_object('code',400); END IF;
 END LOOP;
 SELECT role,status,permissions INTO old_role,old_status,old_permissions FROM public.she_v24_accounts WHERE id=p_target FOR UPDATE;
 IF NOT FOUND OR old_role='super_admin' THEN RETURN jsonb_build_object('code',403); END IF;
 IF EXISTS(select 1 from jsonb_object_keys(old_permissions) j(k) where j.k not in ('safety','safety_write','health','health_write','roster','roster_write','education','education_write')) THEN RETURN jsonb_build_object('code',409); END IF;
 UPDATE public.she_v24_accounts SET role=p_role,status=p_status,permissions=p_permissions,updated_at=now() WHERE id=p_target AND role<>'super_admin';
 IF p_status<>'approved' THEN UPDATE public.she_v24_sessions SET revoked_at=now() WHERE account_id=p_target AND revoked_at IS NULL; END IF;
 IF old_role IS DISTINCT FROM p_role OR old_status IS DISTINCT FROM p_status OR old_permissions IS DISTINCT FROM p_permissions THEN
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES(p_actor,p_target,'permission_change','info',jsonb_build_object('before',jsonb_build_object('role',old_role,'status',old_status,'permissions',old_permissions),'after',jsonb_build_object('role',p_role,'status',p_status,'permissions',p_permissions)));
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change' AND created_at>=now()-interval '5 minutes' LIMIT 30) q;
  IF n>=30 AND NOT EXISTS(SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change_burst' AND created_at>=now()-interval '5 minutes') THEN
   INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details) VALUES(p_actor,'permission_change_burst','warning',jsonb_build_object('changes_at_least',n,'window_minutes',5));
  END IF;
 END IF;
 RETURN jsonb_build_object('code',200);
END
$function$
;
CREATE OR REPLACE FUNCTION she_private.she_auth_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  safe_name text;
  safe_department text;
BEGIN
  safe_name := left(btrim(coalesce(NEW.raw_user_meta_data->>'display_name','')),80);
  safe_department := left(btrim(coalesce(NEW.raw_user_meta_data->>'department','')),100);
  IF safe_name = '' THEN safe_name := '이름 미입력'; END IF;
  INSERT INTO public.she_profiles (user_id,display_name,department,role,status)
    VALUES (NEW.id,safe_name,safe_department,'worker','pending')
    ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION she_private.active_user(p_module text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT EXISTS(
  SELECT 1 FROM public.she_profiles p CROSS JOIN public.she_settings s
  WHERE p.user_id = (select auth.uid()) AND p.status = 'approved'
   AND (NOT s.maintenance_mode OR p.role = 'super_admin')
   AND (p.role = 'super_admin' OR (
     p_module = 'safety_view'
     OR (p.role = 'admin' AND p_module IN ('safety','health','roster','education')
         AND p.permissions ->> p_module = 'true')
   ))
 );
$function$
;
CREATE OR REPLACE FUNCTION she_private.is_super()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT EXISTS(
  SELECT 1 FROM public.she_profiles p
  WHERE p.user_id = (select auth.uid()) AND p.status = 'approved' AND p.role = 'super_admin'
 );
$function$
;
CREATE OR REPLACE FUNCTION she_private.may_read_store(p_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT CASE
  WHEN p_id = 'main_v10_meta' OR p_id ~ '^main_v10_chunk_[0-9]+$'
   THEN she_private.active_user('safety_view')
  WHEN p_id = 'main_v1_roster_master' THEN she_private.active_user('roster')
  WHEN p_id = 'main_v1_edu_schedule' THEN she_private.active_user('education')
  ELSE false END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_education_roster()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT she_private.active_user('education') THEN RAISE EXCEPTION '교육 권한 없음' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'uid',w->>'uid','workerNo',w->>'workerNo','name',w->>'name',
   'company',w->>'company','job',w->>'job','process',w->>'process',
   'resignDate',w->>'resignDate',
   'eduCommon',w->>'eduCommon','edu13ho',w->>'edu13ho','edu38ho',w->>'edu38ho',
   'edu4ho',w->>'edu4ho','edu35ho',w->>'edu35ho','eduMsds',w->>'eduMsds',
   'eduCrane',w->>'eduCrane','edu2ho',w->>'edu2ho'
 )),'[]'::jsonb) INTO result
 FROM public.hanyang_safety_store s
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(to_jsonb(s.items),'[]'::jsonb)) AS w
 WHERE s.id='main_v1_roster_master';
 RETURN result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_append(p_actor uuid, p_case_id uuid, p_expected_version bigint, p_worker_uid text, p_planned_entry date, p_opened_on date, p_reason text, p_status text, p_next_action date, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 a public.she_v24_accounts%ROWTYPE;
 c public.she_v24_health_followup_cases%ROWTYPE;
 w jsonb;
 n integer;
 d date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 entry_text text;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved';
 IF NOT FOUND OR NOT (a.role='super_admin' OR (a.role='admin' AND COALESCE((a.permissions->>'health')::boolean,false) AND COALESCE((a.permissions->>'health_write')::boolean,false))) THEN
   RAISE EXCEPTION '보건관리 권한 없음' USING ERRCODE='42501';
 END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('hold','retest','results','cleared','entered','closed') OR length(COALESCE(p_note,''))>1000 THEN RAISE EXCEPTION '관리 정보 오류'; END IF;
 IF p_status NOT IN ('entered','closed') AND (p_next_action IS NULL OR p_next_action<d) THEN RAISE EXCEPTION '다음 조치 예정일 확인 필요'; END IF;
 IF p_case_id IS NULL THEN
   IF p_status IN ('entered','closed') OR p_reason IS NULL OR p_reason NOT IN ('bp','retest','doctor','treatment','result','other') OR p_planned_entry IS NULL OR p_opened_on IS NULL OR p_opened_on>d OR p_planned_entry>p_opened_on OR length(COALESCE(p_worker_uid,'')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '신규 관리 정보 확인 필요'; END IF;
   SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
   SELECT x INTO w FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF COALESCE(btrim(w->>'name'),'')='' OR COALESCE(btrim(w->>'resignDate'),'')<>'' OR COALESCE(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '입사 대기 재직자만 등록 가능'; END IF;
   -- The registration page is limited to workers who completed all mandatory five courses.
   IF EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) AS k
      WHERE COALESCE((regexp_match(COALESCE(w->>k,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8)
   THEN RAISE EXCEPTION '필수 5종 교육 미완료'; END IF;
   INSERT INTO public.she_v24_health_followup_cases(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
   VALUES(p_worker_uid,COALESCE(w->>'workerNo',''),w->>'name',COALESCE(w->>'company',''),p_planned_entry,p_opened_on,p_reason,p_status,p_next_action,p_actor) RETURNING * INTO c;
 ELSE
   SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
   IF NOT FOUND OR c.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION '다른 담당자가 먼저 수정했습니다'; END IF;
   IF c.closed_on IS NOT NULL THEN RAISE EXCEPTION '종결된 관리 건 수정 불가'; END IF;
   IF p_status='entered' THEN
      SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
      SELECT x->>'samsungStartDate' INTO entry_text FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF COALESCE(entry_text,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR entry_text::date>d OR entry_text::date<c.opened_on THEN RAISE EXCEPTION '실제 물산입사일 확인 필요'; END IF;
   END IF;
   IF length(btrim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION '조치 이력을 입력하세요'; END IF;
   UPDATE public.she_v24_health_followup_cases SET status=p_status,next_action=CASE WHEN p_status IN ('entered','closed') THEN NULL ELSE p_next_action END,
     closed_on=CASE WHEN p_status='entered' THEN entry_text::date WHEN p_status='closed' THEN d ELSE NULL END,version=version+1,updated_at=clock_timestamp()
     WHERE id=c.id RETURNING * INTO c;
 END IF;
 INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note) VALUES(c.id,p_actor,d,c.status,c.next_action,COALESCE(p_note,''));
 RETURN jsonb_build_object('id',c.id,'version',c.version,'status',c.status);
END;$function$
;
CREATE OR REPLACE FUNCTION public.she_admin_set_access(p_user_id uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '최고관리자 전용' USING ERRCODE='42501'; END IF;
 IF p_user_id IS NULL OR p_user_id = (select auth.uid()) OR p_role NOT IN ('worker','admin')
    OR p_status NOT IN ('pending','approved','blocked','rejected')
    OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION '잘못된 권한 변경 요청' USING ERRCODE='22023'; END IF;
 UPDATE public.she_profiles SET
   role=p_role,status=p_status,
   permissions=jsonb_build_object(
      'safety',p_role='admin' AND p_permissions->>'safety'='true',
      'health',p_role='admin' AND p_permissions->>'health'='true',
      'roster',p_role='admin' AND p_permissions->>'roster'='true',
      'education',p_role='admin' AND p_permissions->>'education'='true'),
   updated_at=now()
 WHERE user_id=p_user_id AND role <> 'super_admin';
 IF NOT FOUND THEN RAISE EXCEPTION '대상 계정 없음 또는 최고관리자 계정 보호됨' USING ERRCODE='P0002'; END IF;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_confirm_education_v2(p_event_id text, p_expected_updated_at text, p_attendance jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인 필요' USING ERRCODE='42501'; END IF;
  SELECT to_jsonb(public.she_v24_my_access()) INTO v_access;
  IF COALESCE(v_access->>'status','') <> 'approved'
     OR COALESCE((v_access->>'maintenance')::boolean,false) AND v_access->>'role' <> 'super_admin'
     OR NOT (v_access->>'role'='super_admin' OR
        (v_access->>'role'='admin' AND COALESCE((v_access->'permissions'->>'education')::boolean,false)
        AND (COALESCE(auth.jwt()->>'she_id_auth','') <> '1'
          OR COALESCE((v_access->'permissions'->>'education_write')::boolean,false))))
  THEN RAISE EXCEPTION 'EDUCATION 권한 없음' USING ERRCODE='42501'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := COALESCE(p_attendance->>v_key,'attended');
    IF v_state NOT IN ('attended','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태: %',v_state; END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    IF v_state <> 'attended' THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_hours;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;

    -- Sync only the latest attended regular-education date to the roster.
    IF COALESCE(v_event->>'category','') = 'regular' AND COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
      v_field_value := btrim(COALESCE(v_worker->>'eduRegular',''));
      IF v_field_value <> '' AND v_field_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION '기존 정기교육 날짜 형식 오류 (%): %', v_key, v_field_value;
      END IF;
      IF v_field_value = '' THEN
        v_workers := jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_event_date::text),true);
      ELSE
        BEGIN
          v_current_date := v_field_value::date;
        EXCEPTION WHEN datetime_field_overflow THEN
          RAISE EXCEPTION '기존 정기교육 날짜값 오류 (%): %', v_key, v_field_value;
        END;
        IF v_event_date > v_current_date THEN
          v_workers := jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_event_date::text),true);
        END IF;
      END IF;
    END IF;
    v_confirmed:=v_confirmed||to_jsonb(v_key);
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',auth.uid(),
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.she_profiles%ROWTYPE; m boolean;
BEGIN
  IF (select auth.uid()) IS NULL THEN RAISE EXCEPTION '로그인 필요' USING ERRCODE='28000'; END IF;
  SELECT * INTO p FROM public.she_profiles WHERE user_id = (select auth.uid());
  SELECT maintenance_mode INTO m FROM public.she_settings WHERE singleton;
  IF NOT FOUND THEN m := false; END IF;
  IF p.user_id IS NULL THEN
    RETURN jsonb_build_object('authenticated',true,'status','pending','role','worker','maintenance',coalesce(m,false));
  END IF;
  RETURN jsonb_build_object('authenticated',true,'id',p.user_id,'name',p.display_name,
    'department',p.department,'role',p.role,'status',p.status,
    'permissions',p.permissions,'maintenance',coalesce(m,false));
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_set_maintenance(p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT she_private.is_super() THEN RAISE EXCEPTION '최고관리자 전용' USING ERRCODE='42501'; END IF;
 IF p_enabled IS NULL THEN RAISE EXCEPTION '잘못된 요청' USING ERRCODE='22023'; END IF;
 UPDATE public.she_settings SET maintenance_mode=p_enabled,updated_at=now(),updated_by=(select auth.uid())
 WHERE singleton=true;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v23_can_access(p_module text, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.she_profiles%ROWTYPE; m boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT * INTO p FROM public.she_profiles WHERE user_id=auth.uid();
  IF NOT FOUND OR p.status<>'approved' THEN RETURN false; END IF;
  -- Existing maintenance-mode function is the authoritative setting.
  SELECT coalesce((to_jsonb(public.she_my_access())->>'maintenance')::boolean,false) INTO m;
  IF m AND p.role<>'super_admin' THEN RETURN false; END IF;
  IF p.role='super_admin' THEN RETURN true; END IF;
  IF p_module='safety_view' AND NOT p_write THEN RETURN true; END IF;
  IF p_module NOT IN ('safety','health','roster','education') THEN RETURN false; END IF;
  IF p_write THEN RETURN p.role='admin' AND COALESCE((p.permissions->>p_module)::boolean,false); END IF;
  RETURN p.role IN ('admin','viewer_admin') AND COALESCE((p.permissions->>p_module)::boolean,false);
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v23_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p jsonb; prior jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다.' USING ERRCODE='42501'; END IF;
  SELECT to_jsonb(x) INTO p FROM public.she_profiles AS x WHERE x.user_id=auth.uid();
  IF p IS NULL THEN RAISE EXCEPTION '가입 프로필 또는 관리자 승인이 없습니다.' USING ERRCODE='42501'; END IF;
  -- Legacy server settings retain the maintenance-mode flag.
  SELECT to_jsonb(public.she_my_access()) INTO prior;
  RETURN jsonb_build_object('id',auth.uid(),'name',coalesce(p->>'name',p->>'display_name',''),
    'department',coalesce(p->>'department',''), 'role',p->>'role',
    'status',p->>'status','permissions',coalesce(p->'permissions','{}'::jsonb),
    'maintenance',coalesce((prior->>'maintenance')::boolean,false));
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_allow_password_change(p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  period timestamptz := to_timestamp(floor(extract(epoch FROM clock_timestamp()) / 300) * 300);
  count_after integer;
BEGIN
  IF p_account_id IS NULL THEN RETURN false; END IF;
  INSERT INTO public.she_v24_login_throttle(bucket_key,window_start,attempts,updated_at)
  VALUES('password-change:'||md5(p_account_id::text),period,1,clock_timestamp())
  ON CONFLICT(bucket_key,window_start) DO UPDATE
    SET attempts=public.she_v24_login_throttle.attempts+1,
        updated_at=clock_timestamp()
    WHERE public.she_v24_login_throttle.attempts < 30
  RETURNING attempts INTO count_after;
  RETURN count_after IS NOT NULL;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_allow_signup()
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE current_attempts integer;
BEGIN
  INSERT INTO public.she_v24_signup_throttle (window_start,attempts,updated_at)
  VALUES (date_trunc('hour',now()),1,now())
  ON CONFLICT (window_start) DO UPDATE
    SET attempts = public.she_v24_signup_throttle.attempts + 1,
        updated_at=now()
    WHERE public.she_v24_signup_throttle.attempts < 30
  RETURNING attempts INTO current_attempts;
  RETURN current_attempts IS NOT NULL;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_gateway_auth(p_hash text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
WITH s AS (
 SELECT account_id FROM public.she_v24_sessions
 WHERE refresh_hash=p_hash AND revoked_at IS NULL
 AND expires_at>statement_timestamp()
 AND last_activity_at>statement_timestamp()-interval '1 hour'
), a AS (
 SELECT x.id,x.role,x.status,x.permissions FROM public.she_v24_accounts x JOIN s ON x.id=s.account_id
), m AS (SELECT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE) AS active)
SELECT CASE
 WHEN NOT EXISTS(SELECT 1 FROM s) THEN jsonb_build_object('code',401,'cacheable',NOT EXISTS(SELECT 1 FROM public.she_v24_sessions WHERE refresh_hash=p_hash AND revoked_at IS NULL AND expires_at>statement_timestamp()))
 WHEN NOT EXISTS(SELECT 1 FROM a WHERE status='approved') THEN jsonb_build_object('code',403)
 WHEN (SELECT active FROM m) AND NOT EXISTS(SELECT 1 FROM a WHERE role='super_admin') THEN jsonb_build_object('code',503)
 ELSE jsonb_build_object('code',200,'account',(SELECT to_jsonb(a) FROM a))
 END
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_allow_login(p_login_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  period timestamptz := to_timestamp(floor(extract(epoch FROM clock_timestamp()) / 300) * 300);
  count_after integer;
BEGIN
  IF p_login_id IS NULL OR length(p_login_id) NOT BETWEEN 4 AND 32 THEN
    RETURN false;
  END IF;

  -- Global bound also limits CPU-heavy password hashing for arbitrary unknown login IDs.
  INSERT INTO public.she_v24_login_throttle(bucket_key,window_start,attempts,updated_at)
  VALUES ('global',period,1,clock_timestamp())
  ON CONFLICT(bucket_key,window_start) DO UPDATE
    SET attempts=public.she_v24_login_throttle.attempts+1,updated_at=clock_timestamp()
    WHERE public.she_v24_login_throttle.attempts < 600
  RETURNING attempts INTO count_after;
  IF count_after IS NULL THEN RETURN false; END IF;

  count_after := NULL;
  -- Per-login-ID bound; stores only a one-way identifier hash (not the ID itself).
  INSERT INTO public.she_v24_login_throttle(bucket_key,window_start,attempts,updated_at)
  VALUES ('id:'||md5(p_login_id),period,1,clock_timestamp())
  ON CONFLICT(bucket_key,window_start) DO UPDATE
    SET attempts=public.she_v24_login_throttle.attempts+1,updated_at=clock_timestamp()
    WHERE public.she_v24_login_throttle.attempts < CASE
      WHEN EXISTS(SELECT 1 FROM public.she_v24_accounts
        WHERE login_id=p_login_id AND status='approved') THEN 24
      ELSE 12
    END
  RETURNING attempts INTO count_after;

  -- Rare probabilistic cleanup keeps the table bounded without a new scheduler service.
  IF random() < 0.01 THEN
    DELETE FROM public.she_v24_login_throttle
    WHERE window_start < clock_timestamp() - interval '1 hour';
  END IF;
  RETURN count_after IS NOT NULL;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_cas_update_safety_batch(p_rows jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  item jsonb;
  old_record public.hanyang_safety_store%ROWTYPE;
  seen text[] := '{}';
  target_ids text[];
  target_id text;
  expected_at timestamptz;
  updated_at timestamptz;
  updated_rows jsonb := '[]'::jsonb;
  input_rows integer;
BEGIN
  IF p_actor IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  input_rows := jsonb_array_length(p_rows);
  IF input_rows < 1 OR input_rows > 20 THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  SELECT array_agg(v->>'id' ORDER BY v->>'id') INTO target_ids
  FROM jsonb_array_elements(p_rows) v;
  FOR item IN SELECT e FROM jsonb_array_elements(p_rows) AS s(e) LOOP
    target_id := item->>'id';
    IF target_id IS NULL OR target_id !~ '^main_v10_(meta|chunk_(0|[1-9][0-9]{0,3}))$'
      OR target_id = ANY(seen)
      OR jsonb_typeof(item->'documents') <> 'array'
      OR jsonb_typeof(item->'items') <> 'array'
      OR jsonb_typeof(item->'users') <> 'array'
      OR item->>'expected_updated_at' IS NULL THEN
      RETURN jsonb_build_object('status','invalid');
    END IF;
    seen := array_append(seen,target_id);
  END LOOP;
  -- Every lock acquired in sorted order for deadlock avoidance.
  FOREACH target_id IN ARRAY target_ids LOOP
    SELECT * INTO old_record FROM public.hanyang_safety_store
      WHERE id=target_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found','id',target_id); END IF;
    SELECT (r.value->>'expected_updated_at')::timestamptz
      INTO expected_at FROM jsonb_array_elements(p_rows) AS r(value)
      WHERE r.value->>'id'=target_id LIMIT 1;
    IF old_record.updated_at IS DISTINCT FROM expected_at THEN
      RETURN jsonb_build_object('status','conflict','id',target_id);
    END IF;
  END LOOP;
  FOREACH target_id IN ARRAY target_ids LOOP
    SELECT e INTO item FROM jsonb_array_elements(p_rows) AS s(e)
      WHERE e->>'id'=target_id LIMIT 1;
    SELECT * INTO old_record FROM public.hanyang_safety_store WHERE id=target_id;
    INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
      VALUES (target_id,p_actor,to_jsonb(old_record));
    UPDATE public.hanyang_safety_store SET
      documents=item->'documents',items=item->'items',users=item->'users',
      updated_at=greatest(clock_timestamp(),old_record.updated_at+interval '1 microsecond')
    WHERE id=target_id RETURNING hanyang_safety_store.updated_at INTO updated_at;
    updated_rows := updated_rows || jsonb_build_array(
      jsonb_build_object('id',target_id,'updated_at',updated_at));
  END LOOP;
  RETURN jsonb_build_object('status','ok','rows',updated_rows);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_commit_safety_import(p_actor uuid, p_upload_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 part record;
 first_part public.she_v24_safety_import_parts%ROWTYPE;
 expected_part integer := 0;
 input_items jsonb := '[]'::jsonb;
 existing_items jsonb := '[]'::jsonb;
 prepared_items jsonb := '[]'::jsonb;
 kept_items jsonb := '[]'::jsonb;
 final_items jsonb := '[]'::jsonb;
 final_docs jsonb := '[]'::jsonb;
 amended_doc jsonb;
 prior_doc jsonb;
 prior_meta public.hanyang_safety_store%ROWTYPE;
 old_chunk public.hanyang_safety_store%ROWTYPE;
 part_items jsonb;
 effective_mode text;
 replaced_doc_ids text[] := ARRAY[]::text[];
 raw_import_count integer;
 doc_id text;
 doc_title text;
 rev_history jsonb;
 row_id text;
 upload_count integer;
 old_count integer;
 new_total integer;
 new_chunk_count integer;
 old_chunk_count integer;
 persist_chunk_count integer;
 i integer;
 tick timestamptz;
BEGIN
 IF p_actor IS NULL OR p_upload_id IS NULL THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 SELECT * INTO first_part FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id AND part_index=0
   AND created_at>now()-interval '2 hours';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 FOR part IN SELECT * FROM public.she_v24_safety_import_parts
  WHERE actor_id=p_actor AND upload_id=p_upload_id
  ORDER BY part_index
 LOOP
  IF part.part_index <> expected_part OR
    part.part_count <> first_part.part_count OR
    part.base_meta_updated_at <> first_part.base_meta_updated_at OR
    part.import_mode <> first_part.import_mode OR
    part.target_doc_id IS DISTINCT FROM first_part.target_doc_id OR
    part.document <> first_part.document OR
    part.created_at < now()-interval '2 hours' THEN
    RETURN jsonb_build_object('status','incomplete');
  END IF;
  input_items := input_items || part.items;
  expected_part := expected_part+1;
 END LOOP;
 IF expected_part <> first_part.part_count THEN
  RETURN jsonb_build_object('status','incomplete');
 END IF;
 raw_import_count:=jsonb_array_length(input_items);
 upload_count:=raw_import_count;
 IF upload_count<1 OR upload_count>10000 THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(input_items) e(value)
  WHERE jsonb_typeof(e.value) <> 'object'
    OR length(COALESCE(e.value->>'measureText',''))=0
 ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
 -- Lock all risk rows in deterministic order. This coordinates with the
 -- existing CAS batch writer and prevents stale data overwrites.
 PERFORM 1 FROM public.hanyang_safety_store
  WHERE id='main_v10_meta' OR id ~ '^main_v10_chunk_[0-9]+$'
  ORDER BY id FOR UPDATE;
 SELECT * INTO prior_meta FROM public.hanyang_safety_store
  WHERE id='main_v10_meta';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF prior_meta.updated_at IS DISTINCT FROM first_part.base_meta_updated_at THEN
  RETURN jsonb_build_object('status','conflict');
 END IF;
 SELECT COALESCE(jsonb_agg(x.value ORDER BY
   substring(s.id FROM '[0-9]+$')::integer,x.ordinality),'[]'::jsonb)
 INTO existing_items
 FROM public.hanyang_safety_store s
 CROSS JOIN LATERAL jsonb_array_elements(s.items)
   WITH ORDINALITY AS x(value,ordinality)
 WHERE s.id~'^main_v10_chunk_[0-9]+$';
 old_count:=jsonb_array_length(existing_items);
 IF old_count <> COALESCE((prior_meta.items->0->>'totalItems')::integer,-1) THEN
  RETURN jsonb_build_object('status','integrity');
 END IF;
 -- Deduplicate only within one evaluation type and exact task context.
 WITH k AS (
  SELECT e.value,e.ordinality,
   (CASE WHEN btrim(coalesce(e.value->>'sheetName',''))<>'' AND btrim(coalesce(e.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(e.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(e.value->>'sheetName'),btrim(e.value->>'rowNo')) ELSE jsonb_build_array(
    lower(regexp_replace(btrim(coalesce(e.value->>'evalType',first_part.document->>'evalType','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'taskTitle','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'causeObj','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'hazardText','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(e.value->>'measureText','')),'[[:space:]]+',' ','g'))
   ) END)::text AS key
  FROM jsonb_array_elements(input_items) WITH ORDINALITY e(value,ordinality)
 ), unique_rows AS (
  SELECT DISTINCT ON(key) value,ordinality FROM k ORDER BY key,ordinality
 )
 SELECT coalesce(jsonb_agg(value ORDER BY ordinality),'[]'::jsonb)
 INTO input_items FROM unique_rows;
 upload_count:=jsonb_array_length(input_items);
 doc_title:=btrim(coalesce(first_part.document->>'title',''));
 doc_id:=first_part.target_doc_id;
 effective_mode:=first_part.import_mode;
 IF doc_title='' AND doc_id IS NOT NULL THEN
  SELECT d.value->>'title' INTO doc_title FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id LIMIT 1;
 END IF;
 IF coalesce(doc_title,'')='' OR length(doc_title)>220 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF effective_mode='new' THEN
  -- Last uploaded approved version wins within same title/file/category/site.
  SELECT d.value->>'id' INTO doc_id FROM jsonb_array_elements(prior_meta.documents)
   WITH ORDINALITY d(value,ordinality)
   WHERE lower(btrim(coalesce(d.value->>'evalType','')))=lower(btrim(coalesce(first_part.document->>'evalType','')))
     AND lower(btrim(coalesce(d.value->>'areaTag','')))=lower(btrim(coalesce(first_part.document->>'areaTag','')))
     AND (
       lower(btrim(coalesce(d.value->>'title','')))=lower(doc_title)
       OR (coalesce(first_part.document->>'fileName','')<>''
         AND lower(btrim(coalesce(d.value->>'fileName','')))=lower(btrim(first_part.document->>'fileName')))
     )
   ORDER BY d.ordinality LIMIT 1;
  IF doc_id IS NULL THEN
   doc_id:='doc-imp-'||replace(p_upload_id::text,'-','');
   prior_doc:='{}'::jsonb;
  ELSE
   effective_mode:='replace';
   SELECT d.value INTO prior_doc FROM jsonb_array_elements(prior_meta.documents) d(value)
   WHERE d.value->>'id'=doc_id LIMIT 1;
  END IF;
 ELSE
  IF doc_id IS NULL OR length(doc_id)>120 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT d.value INTO prior_doc FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id LIMIT 1;
  IF prior_doc IS NULL THEN
   IF effective_mode='replace' AND jsonb_array_length(prior_meta.documents)=0 THEN
    effective_mode:='new';
    doc_id:='doc-imp-'||replace(p_upload_id::text,'-','');
    prior_doc:='{}'::jsonb;
   ELSE RETURN jsonb_build_object('status','not_found'); END IF;
  END IF;
 END IF;
 IF effective_mode='replace' THEN
  SELECT coalesce(array_agg(d.value->>'id'),ARRAY[]::text[]) INTO replaced_doc_ids
  FROM jsonb_array_elements(prior_meta.documents) d(value)
  WHERE d.value->>'id'=doc_id OR (
   lower(btrim(coalesce(d.value->>'evalType','')))=lower(btrim(coalesce(first_part.document->>'evalType','')))
   AND lower(btrim(coalesce(d.value->>'areaTag','')))=lower(btrim(coalesce(first_part.document->>'areaTag','')))
   AND (
    lower(btrim(coalesce(d.value->>'title','')))=lower(doc_title)
    OR (coalesce(first_part.document->>'fileName','')<>''
     AND lower(btrim(coalesce(d.value->>'fileName','')))=lower(btrim(first_part.document->>'fileName')))
   )
  );
  SELECT count(*) INTO i FROM jsonb_array_elements(existing_items) e(value)
   WHERE e.value->>'docId'=ANY(replaced_doc_ids);
  IF i>=100 AND upload_count<i*0.5
    AND first_part.document->>'confirmLargeReplacement' IS DISTINCT FROM 'true' THEN
   RETURN jsonb_build_object('status','large_replacement','previous_items',i,'new_items',upload_count);
  END IF;
 END IF;
 SELECT COALESCE(jsonb_agg(
  (e.value - 'id' - 'docId' - 'docName') ||
   jsonb_build_object('id','item-imp-'||replace(p_upload_id::text,'-','')||'-'||e.ordinality,
                      'docId',doc_id,'docName',doc_title)
  ORDER BY e.ordinality),'[]'::jsonb)
 INTO prepared_items
 FROM jsonb_array_elements(input_items) WITH ORDINALITY e(value,ordinality);
 IF effective_mode='replace' THEN
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
   INTO kept_items FROM jsonb_array_elements(existing_items) WITH ORDINALITY e(value,ordinality)
   WHERE NOT (coalesce(e.value->>'docId','')=ANY(replaced_doc_ids));
 ELSE kept_items:=existing_items; END IF;

 -- Never append a row that already belongs to this document, category and
 -- task context. Full revision uploads must use replace, not append.
 IF effective_mode='append' AND EXISTS (
   SELECT 1 FROM (
     SELECT DISTINCT (CASE WHEN btrim(coalesce(prev.value->>'sheetName',''))<>'' AND btrim(coalesce(prev.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(prev.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(prev.value->>'sheetName'),btrim(prev.value->>'rowNo')) ELSE jsonb_build_array(lower(regexp_replace(btrim(coalesce(prev.value->>'evalType','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'taskTitle','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'causeObj','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'hazardText','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(prev.value->>'measureText','')),'[[:space:]]+',' ','g'))) END) AS k
     FROM jsonb_array_elements(kept_items) prev(value)
     WHERE prev.value->>'docId'=doc_id
   ) old_rows
   JOIN (
     SELECT DISTINCT (CASE WHEN btrim(coalesce(next.value->>'sheetName',''))<>'' AND btrim(coalesce(next.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(next.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(next.value->>'sheetName'),btrim(next.value->>'rowNo')) ELSE jsonb_build_array(lower(regexp_replace(btrim(coalesce(next.value->>'evalType','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'taskTitle','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'causeObj','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'hazardText','')),'[[:space:]]+',' ','g')),lower(regexp_replace(btrim(coalesce(next.value->>'measureText','')),'[[:space:]]+',' ','g'))) END) AS k
     FROM jsonb_array_elements(prepared_items) next(value)
   ) new_rows USING (k)
 ) THEN
   RETURN jsonb_build_object('status','duplicate');
 END IF;
 final_items := prepared_items || kept_items;
 new_total:=jsonb_array_length(final_items);
 IF old_count>=100 AND new_total < old_count*0.8
  AND NOT (effective_mode='replace' AND first_part.document->>'confirmLargeReplacement'='true') THEN
  RETURN jsonb_build_object('status','mass_loss');
 END IF;
 IF new_total>20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT count(*) INTO i FROM jsonb_array_elements(existing_items) e(value)
  WHERE effective_mode='append' AND e.value->>'docId'=doc_id;
 rev_history := jsonb_build_array(jsonb_build_object(
  'revNo',COALESCE(first_part.document->>'revNo','Rev.1'),
  'revDate',COALESCE(first_part.document->>'revDate',''),
  'fileName',COALESCE(first_part.document->>'fileName',''),
  'note','서버 검증 후 위험성평가 Excel 업로드'
 )) || CASE WHEN jsonb_typeof(prior_doc->'revHistory')='array'
   THEN prior_doc->'revHistory' ELSE '[]'::jsonb END;
 amended_doc := prior_doc || jsonb_build_object(
  'id',doc_id,
  'title',doc_title,
  'evalType',COALESCE(first_part.document->>'evalType','최초 평가'),
  'areaTag',COALESCE(first_part.document->>'areaTag','HANYANG'),
  'fileName',COALESCE(first_part.document->>'fileName',''),
  'revNo',COALESCE(first_part.document->>'revNo','Rev.1'),
  'revDate',COALESCE(first_part.document->>'revDate',''),
  'displayCount', CASE WHEN effective_mode='append'
    THEN i+upload_count ELSE upload_count END,
  'revHistory',rev_history
 );
 IF effective_mode='new' THEN
  final_docs:=jsonb_build_array(amended_doc)||prior_meta.documents;
 ELSIF effective_mode='replace' THEN
  SELECT jsonb_build_array(amended_doc)||
   coalesce(jsonb_agg(d.value ORDER BY d.ordinality),'[]'::jsonb)
   INTO final_docs FROM jsonb_array_elements(prior_meta.documents) WITH ORDINALITY d(value,ordinality)
   WHERE NOT (coalesce(d.value->>'id','')=ANY(replaced_doc_ids));
 ELSE
  SELECT COALESCE(jsonb_agg(
    CASE WHEN d.value->>'id'=doc_id THEN amended_doc ELSE d.value END
    ORDER BY d.ordinality),'[]'::jsonb)
   INTO final_docs FROM jsonb_array_elements(prior_meta.documents) WITH ORDINALITY d(value,ordinality);
 END IF;
 new_chunk_count:=CEIL(new_total::numeric/800)::integer;
 old_chunk_count:=COALESCE((prior_meta.items->0->>'chunkCount')::integer,0);
 persist_chunk_count:=greatest(new_chunk_count,old_chunk_count);
 IF persist_chunk_count<1 OR persist_chunk_count>25 THEN
  RETURN jsonb_build_object('status','invalid');
 END IF;
 FOR i IN 0..persist_chunk_count-1 LOOP
  row_id:='main_v10_chunk_'||i;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO part_items
    FROM jsonb_array_elements(final_items) WITH ORDINALITY e(value,ordinality)
    WHERE e.ordinality > i*800 AND e.ordinality <= (i+1)*800;
  SELECT * INTO old_chunk FROM public.hanyang_safety_store WHERE id=row_id;
  IF FOUND THEN
   INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES (row_id,p_actor,to_jsonb(old_chunk));
   UPDATE public.hanyang_safety_store SET
    items=part_items,documents='[]'::jsonb,users='[]'::jsonb,
    updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
    WHERE id=row_id;
  ELSE
   INSERT INTO public.hanyang_safety_store(id,documents,items,users,updated_at)
    VALUES(row_id,'[]'::jsonb,part_items,'[]'::jsonb,clock_timestamp());
  END IF;
 END LOOP;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
 VALUES ('main_v10_meta',p_actor,to_jsonb(prior_meta));
 UPDATE public.hanyang_safety_store SET
  documents=final_docs,
  items=jsonb_build_array(prior_meta.items->0 ||
   jsonb_build_object('chunkCount',new_chunk_count,'totalItems',new_total)),
  updated_at=greatest(clock_timestamp(),prior_meta.updated_at+interval '1 microsecond')
 WHERE id='main_v10_meta';
 DELETE FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id;
 RETURN jsonb_build_object('status','ok','doc_id',doc_id,
 'document_title',doc_title,'imported_items',upload_count,
 'source_items',raw_import_count,'duplicates_removed',raw_import_count-upload_count,
 'effective_mode',effective_mode,'replaced_documents',coalesce(array_length(replaced_doc_ids,1),0),
 'total_items',new_total,'document_count',jsonb_array_length(final_docs));
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_commit_safety_snapshot(p_actor uuid, p_upload_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 first_part public.she_v24_safety_import_parts%ROWTYPE;
 part record;
 meta public.hanyang_safety_store%ROWTYPE;
 old_chunk public.hanyang_safety_store%ROWTYPE;
 new_docs jsonb;
 new_items jsonb := '[]'::jsonb;
 part_items jsonb;
 old_item_count integer;
 new_count integer;
 old_chunk_count integer;
 new_chunk_count integer;
 count_existing integer;
 i integer;
 row_id text;
 part_seq integer := 0;
BEGIN
 SELECT * INTO first_part FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id AND part_index=0
 AND import_mode='snapshot' AND created_at>now()-interval '2 hours';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 FOR part IN SELECT * FROM public.she_v24_safety_import_parts
  WHERE actor_id=p_actor AND upload_id=p_upload_id ORDER BY part_index
 LOOP
  IF part.part_index<>part_seq OR part.part_count<>first_part.part_count
   OR part.base_meta_updated_at<>first_part.base_meta_updated_at
   OR part.import_mode<>'snapshot'
   OR part.document<>first_part.document
   OR part.created_at<now()-interval '2 hours'
  THEN RETURN jsonb_build_object('status','incomplete'); END IF;
  new_items:=new_items||part.items;
  part_seq:=part_seq+1;
 END LOOP;
 IF part_seq<>first_part.part_count THEN RETURN jsonb_build_object('status','incomplete'); END IF;
 new_docs:=first_part.document->'documents';
 IF jsonb_typeof(new_docs)<>'array' OR jsonb_array_length(new_docs)<1 OR
    jsonb_array_length(new_docs)>2000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 new_count:=jsonb_array_length(new_items);
 IF new_count<1 OR new_count>20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;

 -- Do not let manual edits/legacy auto-save reinsert identical rows into
 -- the same document and work category. Separate work names remain separate.
 IF EXISTS (
  SELECT 1 FROM (
   SELECT row_number() OVER (PARTITION BY
    coalesce(x.value->>'docId',''),
    (CASE WHEN btrim(coalesce(x.value->>'sheetName',''))<>'' AND btrim(coalesce(x.value->>'rowNo',''))~'^[1-9][0-9]*행$' AND btrim(coalesce(x.value->>'fileName',''))~*'\.(xlsx?|xlsm|csv)$' THEN jsonb_build_array('source',btrim(x.value->>'sheetName'),btrim(x.value->>'rowNo')) ELSE jsonb_build_array(
    lower(regexp_replace(btrim(coalesce(x.value->>'evalType','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'taskTitle','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'causeObj','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'hazardText','')),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(coalesce(x.value->>'measureText','')),'[[:space:]]+',' ','g'))
    ) END)
    ORDER BY x.ordinality) row_rank
   FROM jsonb_array_elements(new_items) WITH ORDINALITY x(value,ordinality)
  ) ranked
  WHERE row_rank>1
 ) THEN RETURN jsonb_build_object('status','duplicate'); END IF;
 PERFORM 1 FROM public.hanyang_safety_store
 WHERE id='main_v10_meta' OR id~'^main_v10_chunk_[0-9]+$'
 ORDER BY id FOR UPDATE;
 SELECT * INTO meta FROM public.hanyang_safety_store WHERE id='main_v10_meta';
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF meta.updated_at IS DISTINCT FROM first_part.base_meta_updated_at
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
 old_item_count:=COALESCE((meta.items->0->>'totalItems')::integer,0);
 SELECT COALESCE(SUM(jsonb_array_length(items)),0)::integer INTO count_existing
 FROM public.hanyang_safety_store WHERE id~'^main_v10_chunk_[0-9]+$';
 IF count_existing<>old_item_count
  THEN RETURN jsonb_build_object('status','integrity'); END IF;
 IF old_item_count>=100 AND new_count<old_item_count*0.8
  THEN RETURN jsonb_build_object('status','mass_loss'); END IF;
 -- No existing document may disappear from a general edit/save request.
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(meta.documents) d(value)
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(new_docs) nd(value)
    WHERE nd.value->>'id'=d.value->>'id')
 ) THEN RETURN jsonb_build_object('status','doc_loss'); END IF;
 old_chunk_count:=COALESCE((meta.items->0->>'chunkCount')::integer,0);
 new_chunk_count:=CEIL(new_count::numeric/800)::integer;
 IF greatest(old_chunk_count,new_chunk_count)>25
  THEN RETURN jsonb_build_object('status','invalid'); END IF;
 FOR i IN 0..greatest(old_chunk_count,new_chunk_count)-1 LOOP
  row_id:='main_v10_chunk_'||i;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
  INTO part_items FROM jsonb_array_elements(new_items) WITH ORDINALITY e(value,ordinality)
  WHERE e.ordinality>i*800 AND e.ordinality<=(i+1)*800;
  SELECT * INTO old_chunk FROM public.hanyang_safety_store WHERE id=row_id;
  IF FOUND THEN
    INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES(row_id,p_actor,to_jsonb(old_chunk));
    UPDATE public.hanyang_safety_store SET
       documents='[]'::jsonb,items=part_items,users='[]'::jsonb,
       updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
    WHERE id=row_id;
  ELSE
    INSERT INTO public.hanyang_safety_store(id,documents,items,users,updated_at)
    VALUES(row_id,'[]'::jsonb,part_items,'[]'::jsonb,clock_timestamp());
  END IF;
 END LOOP;
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
 VALUES('main_v10_meta',p_actor,to_jsonb(meta));
 UPDATE public.hanyang_safety_store SET documents=new_docs,
 items=jsonb_build_array((meta.items->0)
 ||jsonb_build_object('totalItems',new_count,'chunkCount',new_chunk_count)
 ||CASE WHEN jsonb_typeof(first_part.document->'itemMaps')='object'
  THEN jsonb_build_object('itemMaps',first_part.document->'itemMaps')
  ELSE '{}'::jsonb END
 ||CASE WHEN jsonb_typeof(first_part.document->'docTableMapsV24')='object'
  THEN jsonb_build_object('docTableMapsV24',first_part.document->'docTableMapsV24')
  ELSE '{}'::jsonb END),
 updated_at=greatest(clock_timestamp(),meta.updated_at+interval '1 microsecond')
 WHERE id='main_v10_meta';
 DELETE FROM public.she_v24_safety_import_parts
 WHERE actor_id=p_actor AND upload_id=p_upload_id;
 RETURN jsonb_build_object('status','ok','total_items',new_count,
  'document_count',jsonb_array_length(new_docs));
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education_details(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_actual numeric;
  v_reason text;
  v_reason_note text;
  v_details jsonb := '{}'::jsonb;
  v_partial integer := 0;
  v_actual_hours jsonb := '{}'::jsonb;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'V24 실행 주체 누락'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  IF p_details IS NULL OR jsonb_typeof(p_details)<>'object' OR p_attendance IS NULL THEN
    RAISE EXCEPTION '개인별 교육정보 형식 오류';
  END IF;
  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_attendance) k WHERE NOT (v_event->'attendeeKeys' ? k)) OR
     EXISTS (SELECT 1 FROM jsonb_object_keys(p_details) k WHERE NOT (v_event->'attendeeKeys' ? k)) THEN
    RAISE EXCEPTION '등록되지 않은 수강자';
  END IF;
  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := p_attendance->>v_key;
    IF v_state IS NULL OR v_state NOT IN ('attended','partial','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태'; END IF;
    v_reason := COALESCE(p_details->v_key->>'reason','');
    v_reason_note := btrim(COALESCE(p_details->v_key->>'note',''));
    IF length(v_reason_note)>250 OR (v_state<>'attended' AND v_reason NOT IN ('personal','company','work','health','no_notice','other')) THEN
      RAISE EXCEPTION '출석 사유 확인 필요';
    END IF;
    IF v_state='partial' THEN
      IF jsonb_typeof(p_details->v_key->'hours') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION '부분 이수 시간 누락'; END IF;
      v_actual := (p_details->v_key->>'hours')::numeric;
      IF v_actual<=0 OR v_actual>=v_hours OR mod(v_actual,0.5)<>0 THEN RAISE EXCEPTION '부분 이수 시간 범위 오류'; END IF;
      v_partial:=v_partial+1;
    ELSIF v_state='attended' THEN
      v_actual:=v_hours;v_reason:='';v_reason_note:='';
    ELSE v_actual:=0;
    END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    v_actual_hours := v_actual_hours || jsonb_build_object(v_key,v_actual);
    IF v_state<>'attended' THEN
      v_details:=v_details||jsonb_build_object(v_key,jsonb_build_object('reason',v_reason,'note',v_reason_note,'hours',v_actual));
    END IF;
    IF v_state NOT IN ('attended','partial') THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_actual;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    IF v_state='attended' THEN v_confirmed:=v_confirmed||to_jsonb(v_key); END IF;
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes,'attendeeActualHours',v_actual_hours,'attendeeDetails',v_details
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'partial',v_partial,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_connected_accounts()
 RETURNS TABLE(account_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select distinct s.account_id from public.she_v24_sessions s
  join public.she_v24_accounts a on a.id=s.account_id
  where s.revoked_at is null and s.expires_at>now()
    and s.last_activity_at>now()-interval '1 hour'
    and s.last_presence_at>now()-interval '4 minutes'
    and a.status='approved';
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_delete_safety_document(p_actor uuid, p_document_id text, p_expected_title text, p_expected_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  meta public.hanyang_safety_store%ROWTYPE;
  old_chunk public.hanyang_safety_store%ROWTYPE;
  target_document jsonb;
  old_items jsonb := '[]'::jsonb;
  remaining_items jsonb := '[]'::jsonb;
  remaining_docs jsonb := '[]'::jsonb;
  chunk_items jsonb;
  original_total integer;
  remaining_count integer;
  removed_count integer;
  old_chunk_count integer;
  new_chunk_count integer;
  actual_chunk_count integer;
  row_id text;
  i integer;
BEGIN
  IF p_actor IS NULL OR p_document_id IS NULL OR
     length(p_document_id) NOT BETWEEN 1 AND 120 OR
     p_expected_title IS NULL OR length(p_expected_title) NOT BETWEEN 1 AND 220 OR
     p_expected_at IS NULL THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  -- Protect the same lock order used by atomic workbook imports. An
  -- in-progress upload/edit cannot race a confirmed delete.
  PERFORM 1 FROM public.hanyang_safety_store
    WHERE id='main_v10_meta' OR id~'^main_v10_chunk_[0-9]+$'
    ORDER BY id FOR UPDATE;
  SELECT * INTO meta FROM public.hanyang_safety_store
    WHERE id='main_v10_meta';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF meta.updated_at IS DISTINCT FROM p_expected_at THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;
  IF jsonb_typeof(meta.documents) <> 'array' OR
     jsonb_typeof(meta.items) <> 'array' THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  SELECT d.value INTO target_document
    FROM jsonb_array_elements(meta.documents) d(value)
    WHERE d.value->>'id'=p_document_id
    LIMIT 1;
  IF target_document IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF target_document->>'title' IS DISTINCT FROM p_expected_title THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY
     substring(s.id FROM '[0-9]+$')::integer,e.ordinality),'[]'::jsonb)
    INTO old_items
    FROM public.hanyang_safety_store s
    CROSS JOIN LATERAL jsonb_array_elements(s.items)
      WITH ORDINALITY e(value,ordinality)
    WHERE s.id~'^main_v10_chunk_[0-9]+$';
  original_total:=COALESCE((meta.items->0->>'totalItems')::integer,-1);
  IF original_total <> jsonb_array_length(old_items) THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO remaining_items
    FROM jsonb_array_elements(old_items) WITH ORDINALITY e(value,ordinality)
    WHERE e.value->>'docId' IS DISTINCT FROM p_document_id;
  remaining_count:=jsonb_array_length(remaining_items);
  removed_count:=original_total-remaining_count;
  SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
    INTO remaining_docs
    FROM jsonb_array_elements(meta.documents) WITH ORDINALITY e(value,ordinality)
    WHERE e.value->>'id' IS DISTINCT FROM p_document_id;
  IF jsonb_array_length(remaining_docs)<>jsonb_array_length(meta.documents)-1 THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  old_chunk_count:=COALESCE((meta.items->0->>'chunkCount')::integer,0);
  new_chunk_count:=CEIL(remaining_count::numeric/800)::integer;
  SELECT count(*) INTO actual_chunk_count FROM public.hanyang_safety_store
    WHERE id~'^main_v10_chunk_[0-9]+$';
  IF actual_chunk_count < old_chunk_count OR old_chunk_count>25 OR
     new_chunk_count>25 THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  -- Validate every required chunk BEFORE making any mutation.
  IF old_chunk_count<0 OR new_chunk_count<0 OR EXISTS(
    SELECT 1 FROM generate_series(0,GREATEST(old_chunk_count,new_chunk_count)-1) g
    WHERE NOT EXISTS(SELECT 1 FROM public.hanyang_safety_store s WHERE s.id='main_v10_chunk_'||g)
  ) THEN
    RETURN jsonb_build_object('status','integrity');
  END IF;
  -- This is the only route that may intentionally remove a named document.
  -- Every changed row is recorded in the existing rollback history first.
  FOR i IN 0..GREATEST(old_chunk_count,new_chunk_count)-1 LOOP
    row_id:='main_v10_chunk_'||i;
    SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
      INTO chunk_items FROM jsonb_array_elements(remaining_items)
      WITH ORDINALITY e(value,ordinality)
      WHERE e.ordinality>i*800 AND e.ordinality<=(i+1)*800;
    SELECT * INTO old_chunk FROM public.hanyang_safety_store
      WHERE id=row_id;
    IF NOT FOUND THEN RAISE EXCEPTION '위험성평가 저장 조각 누락: 삭제 작업 전체 취소' USING ERRCODE='40001'; END IF;
    INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
      VALUES(row_id,p_actor,to_jsonb(old_chunk));
    UPDATE public.hanyang_safety_store
      SET items=chunk_items,documents='[]'::jsonb,users='[]'::jsonb,
      updated_at=greatest(clock_timestamp(),old_chunk.updated_at+interval '1 microsecond')
      WHERE id=row_id;
  END LOOP;
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES('main_v10_meta',p_actor,to_jsonb(meta));
  UPDATE public.hanyang_safety_store
    SET documents=remaining_docs,
    items=jsonb_build_array(meta.items->0 ||
      jsonb_build_object('totalItems',remaining_count,'chunkCount',new_chunk_count)),
    updated_at=greatest(clock_timestamp(),meta.updated_at+interval '1 microsecond')
    WHERE id='main_v10_meta';
  RETURN jsonb_build_object(
    'status','ok','deleted_document_id',p_document_id,
    'deleted_document_title',p_expected_title,
    'deleted_items',removed_count,'total_items',remaining_count,
    'document_count',jsonb_array_length(remaining_docs));
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'V24 실행 주체 누락'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := COALESCE(p_attendance->>v_key,'attended');
    IF v_state NOT IN ('attended','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태: %',v_state; END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    IF v_state <> 'attended' THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_hours;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    v_confirmed:=v_confirmed||to_jsonb(v_key);
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_my_access()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; maintenance boolean := false; sid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요합니다' USING ERRCODE='42501'; END IF;
 IF coalesce(auth.jwt()->>'she_id_auth','') <> '1' THEN RETURN public.she_v23_my_access(); END IF;
 IF coalesce(auth.jwt()->>'she_id_session','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION '유효하지 않은 로그인 세션' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'she_id_session')::uuid;
 SELECT x.* INTO a FROM public.she_v24_accounts x
 JOIN public.she_v24_sessions s ON s.account_id=x.id
 WHERE x.id=auth.uid() AND s.id=sid AND s.revoked_at IS NULL AND s.expires_at>now();
 IF NOT FOUND THEN RAISE EXCEPTION '로그인 세션 만료 또는 계정 없음' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(s.maintenance_mode::int),0)=1 INTO maintenance FROM public.she_settings s;
 RETURN jsonb_build_object('id',a.id,'name',a.display_name,'department',a.department,
  'role',a.role,'status',a.status,'permissions',a.permissions,'maintenance',maintenance,'login_id',a.login_id);
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_onepage_cas(p_actor uuid, p_expected_at timestamp with time zone, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE previous_record public.she_v24_onepage_state%ROWTYPE;
        next_at timestamptz;
BEGIN
  IF p_actor IS NULL OR p_expected_at IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR jsonb_typeof(p_payload->'rows')<>'array'
    OR jsonb_array_length(p_payload->'rows')>10000
    OR pg_catalog.octet_length(p_payload::text)>1100000
  THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO previous_record FROM public.she_v24_onepage_state
    WHERE id='main' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF previous_record.updated_at IS DISTINCT FROM p_expected_at
    THEN RETURN jsonb_build_object('status','conflict'); END IF;

  INSERT INTO public.she_v24_onepage_history(actor_id,previous_payload,previous_updated_at)
    VALUES(p_actor,previous_record.payload,previous_record.updated_at);

  UPDATE public.she_v24_onepage_state
    SET payload=p_payload,
        updated_at=GREATEST(clock_timestamp(),previous_record.updated_at+interval '1 microsecond')
    WHERE id='main' RETURNING updated_at INTO next_at;
  RETURN jsonb_build_object('status','ok','updated_at',next_at);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_record_failed_login(p_account_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.she_v24_accounts
  SET failed_attempts = CASE
        WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
        ELSE least(failed_attempts + 1, 10)
      END,
      locked_until = CASE
        WHEN (CASE
          WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
          ELSE failed_attempts + 1 END) >= 5
          THEN now() + interval '15 minutes'
        ELSE NULL
      END,
      updated_at = now()
  WHERE id = p_account_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_report_mobile_export(p_account_id uuid, p_session_id uuid, p_export_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  account_status text;
  session_found uuid;
  incident_count integer;
  lock_time timestamptz;
  now_at timestamptz := clock_timestamp();
BEGIN
  IF p_account_id IS NULL OR p_session_id IS NULL OR
     p_export_key NOT IN (
       'risk_template_excel','roster_excel','roster_audit_csv',
       'education_match_csv','iris_match_csv','education_batch_csv',
       'education_report_csv','education_generic_csv','health_excel',
       'onepage_excel'
     ) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  -- Serialize incident counts and session revocations per account.
  SELECT status INTO account_status FROM public.she_v24_accounts
   WHERE id=p_account_id FOR UPDATE;
  IF account_status IS DISTINCT FROM 'approved' THEN
    RETURN jsonb_build_object('status','forbidden');
  END IF;
  SELECT id INTO session_found FROM public.she_v24_sessions
   WHERE id=p_session_id AND account_id=p_account_id
     AND revoked_at IS NULL AND expires_at>now_at FOR UPDATE;
  IF session_found IS NULL THEN
    RETURN jsonb_build_object('status','invalid_session');
  END IF;
  INSERT INTO public.she_v24_mobile_export_incidents(account_id,session_id,export_key)
    VALUES (p_account_id,p_session_id,p_export_key);
  SELECT count(*) INTO incident_count
    FROM public.she_v24_mobile_export_incidents
    WHERE account_id=p_account_id
      AND detected_at >= now_at - interval '24 hours';

  IF incident_count >= 3 THEN
    lock_time := now_at + interval '60 minutes';
    UPDATE public.she_v24_accounts
       SET locked_until=greatest(coalesce(locked_until,now_at),lock_time),
           updated_at=now_at
     WHERE id=p_account_id;
    UPDATE public.she_v24_sessions SET revoked_at=now_at
     WHERE account_id=p_account_id AND revoked_at IS NULL;
  ELSE
    UPDATE public.she_v24_sessions SET revoked_at=now_at
     WHERE id=p_session_id AND revoked_at IS NULL;
  END IF;

  -- Keep the incident ledger bounded without exposing a public maintenance API.
  IF random()<0.01 THEN
    DELETE FROM public.she_v24_mobile_export_incidents
      WHERE detected_at < now_at - interval '30 days';
  END IF;
  RETURN jsonb_build_object('status',CASE WHEN incident_count>=3 THEN 'locked' ELSE 'session_revoked' END,
                            'count',incident_count,
                            'locked_until',CASE WHEN incident_count>=3 THEN lock_time ELSE NULL END);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_touch_presence(p_session_id uuid, p_activity_age_ms integer)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz := clock_timestamp(); a timestamptz; s public.she_v24_sessions%rowtype;
begin
  select * into s from public.she_v24_sessions where id=p_session_id for update;
  if not found or s.revoked_at is not null or s.expires_at<=t or (s.last_activity_at is not null and s.last_activity_at<=t-interval '1 hour') then return null; end if;
  if p_activity_age_ms is null or p_activity_age_ms<0 or p_activity_age_ms>=3600000 then return null; end if;
  a := t - p_activity_age_ms * interval '1 millisecond';
  -- Only keep current state; a delayed tab cannot move activity backwards.
  a := greatest(coalesce(s.last_activity_at,s.created_at),a);
  if s.last_presence_at is null or s.last_presence_at<=t-interval '45 seconds' or a>=coalesce(s.last_activity_at,s.created_at)+interval '45 seconds' then
    update public.she_v24_sessions set last_presence_at=t,last_activity_at=a where id=p_session_id;
  end if;
  return a;
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_risk_batch_conditional(p_ids text[], p_versions jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
SELECT jsonb_build_object(
 'rows',coalesce(jsonb_agg(jsonb_build_object('id',id,'documents',documents,'items',items,'users',users,'updated_at',updated_at)) FILTER(WHERE NOT same),'[]'::jsonb),
 'not_modified',coalesce(jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at)) FILTER(WHERE same),'[]'::jsonb))
FROM (
 SELECT r.id,r.documents,r.items,r.users,r.updated_at,
   coalesce(p_versions->>r.id = (to_jsonb(r.updated_at)#>>'{}'),false) AS same
 FROM public.hanyang_safety_store r
 WHERE r.id=ANY(p_ids)
 AND cardinality(p_ids) BETWEEN 1 AND 30
 AND NOT EXISTS(SELECT 1 FROM unnest(p_ids) i WHERE i IS NULL OR i !~ '^main_v10_(meta|chunk_[0-9]+)$')
 AND jsonb_typeof(p_versions)='object'
) matched
$function$
;
CREATE OR REPLACE FUNCTION she_private.may_write_store(p_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT CASE
  WHEN p_id = 'main_v10_meta' OR p_id ~ '^main_v10_chunk_[0-9]+$'
   THEN she_private.active_user('safety')
  WHEN p_id = 'main_v1_roster_master' THEN she_private.active_user('roster')
  WHEN p_id = 'main_v1_edu_schedule' THEN she_private.active_user('education')
  ELSE false END;
$function$
;
CREATE OR REPLACE FUNCTION she_private.v23_can_store(p_id text, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_id='main_v12_users_master' THEN RETURN public.she_v24_can_access('admin',false); END IF;
 IF p_id LIKE 'main_v10_%' THEN RETURN public.she_v24_can_access(CASE WHEN p_write THEN 'safety' ELSE 'safety_view' END,p_write); END IF;
 IF p_id='main_v1_roster_master' THEN RETURN public.she_v24_can_access('roster',p_write) OR
  (NOT p_write AND public.she_v24_can_access('education',false)); END IF;
 IF p_id='main_v1_edu_schedule' THEN RETURN public.she_v24_can_access('education',p_write); END IF;
 IF p_id LIKE 'main_v1_health%' THEN RETURN public.she_v24_can_access('health',p_write); END IF;
 RETURN false;
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_sync_watch(p_hash text, p_scope text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare sid uuid; topic text;
begin
 if p_scope not in ('safety','roster','education','health_followup') then return null; end if;
 if (public.she_v24_gateway_auth(p_hash)->>'code') is distinct from '200' then return null; end if;
 select s.id,she_realtime_private.topic_for_hash(s.refresh_hash)||':'||p_scope into sid,topic
 from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
 where s.refresh_hash=p_hash and s.revoked_at is null and a.status='approved'
 and she_realtime_private.scope_allowed(a.role,a.permissions,p_scope);
 if sid is null then return null; end if;
 insert into she_realtime_private.sync_watch(session_id,scope) values(sid,p_scope) on conflict do nothing;
 return topic;
end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_sync_targets(p_areas text[], p_account uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select coalesce(jsonb_agg(jsonb_build_object('topic',t.topic,'keys',t.keys)),'[]'::jsonb) from (
 select she_realtime_private.topic_for_hash(s.refresh_hash) topic, array['permission']::text[] keys
 from public.she_v24_sessions s
 where p_account is not null and s.account_id=p_account and s.expires_at>statement_timestamp()
 and (s.revoked_at is null or s.revoked_at>statement_timestamp()-interval '2 minutes')
 union all
 select she_realtime_private.topic_for_hash(s.refresh_hash)||':'||w.scope, k.keys
 from she_realtime_private.sync_watch w join public.she_v24_sessions s on s.id=w.session_id
 join public.she_v24_accounts a on a.id=s.account_id
 cross join lateral (select array_remove(array[
 case when w.scope='safety' and 'safety'=any(p_areas) then 'safety' end,
 case when w.scope='roster' and 'roster'=any(p_areas) then 'roster' end,
 case when w.scope='roster' and 'health'=any(p_areas) and (a.role='super_admin' or a.permissions->'health'='true'::jsonb) then 'roster_flags' end,
 case when w.scope='education' and 'education'=any(p_areas) then 'education_schedule' end,
 case when w.scope='education' and ('roster'=any(p_areas) or 'health'=any(p_areas)) then 'education_roster' end,
 case when w.scope='health_followup' and 'health'=any(p_areas) then 'health_list' end,
 case when w.scope='health_followup' and ('roster'=any(p_areas) or 'health'=any(p_areas)) then 'health_candidates' end
 ],null) keys) k
 where p_account is null and s.revoked_at is null and s.expires_at>statement_timestamp()
 and s.last_activity_at>statement_timestamp()-interval '1 hour' and a.status='approved'
 and (a.role='super_admin' or not exists(select 1 from public.she_settings where maintenance_mode is true))
 and she_realtime_private.scope_allowed(a.role,a.permissions,w.scope) and cardinality(k.keys)>0
) t
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_realtime_probe(p_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare sid uuid; topic text; allowed integer; t timestamptz:=clock_timestamp();
begin
 if (public.she_v24_gateway_auth(p_hash)->>'code') is distinct from '200' then return null; end if;
 select id,she_realtime_private.topic_for_hash(refresh_hash) into sid,topic from public.she_v24_sessions where refresh_hash=p_hash and revoked_at is null;
 if sid is null then return null; end if;
 insert into she_realtime_private.probe_limits(session_id,window_start,attempts) values(sid,t,1)
 on conflict(session_id) do update set window_start=case when she_realtime_private.probe_limits.window_start<t-interval '1 minute' then t else she_realtime_private.probe_limits.window_start end,
 attempts=case when she_realtime_private.probe_limits.window_start<t-interval '1 minute' then 1 else she_realtime_private.probe_limits.attempts+1 end
 where she_realtime_private.probe_limits.window_start<t-interval '1 minute' or she_realtime_private.probe_limits.attempts<8
 returning attempts into allowed;
 if allowed is null then return null; end if;
 return topic;
end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_cas_patch_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_users jsonb, p_changes jsonb, p_item_count integer, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE base_items jsonb; base_time timestamptz; key_name text; change jsonb; idx integer; seen integer[]:=ARRAY[]::integer[]; next_items jsonb;
BEGIN
 IF p_id IS NULL OR p_id NOT IN ('main_v1_roster_master','main_v1_edu_schedule') OR p_expected_updated_at IS NULL OR p_actor IS NULL
 OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array' OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array'
 OR p_item_count IS NULL OR p_item_count NOT BETWEEN 0 AND 20000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF jsonb_array_length(p_documents)>2000 OR jsonb_array_length(p_users)>2000 OR jsonb_array_length(p_changes)>100 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT items,updated_at INTO base_items,base_time FROM public.hanyang_safety_store WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF base_time IS DISTINCT FROM p_expected_updated_at THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF jsonb_typeof(base_items) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF jsonb_array_length(base_items)<>p_item_count THEN RETURN jsonb_build_object('status','conflict'); END IF;
 key_name:=CASE WHEN p_id='main_v1_roster_master' THEN 'uid' ELSE 'id' END;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(base_items) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->key_name) IS DISTINCT FROM 'string' OR coalesce(x->>key_name,'')='')
 OR (SELECT count(DISTINCT x->>key_name) FROM jsonb_array_elements(base_items) x)<>p_item_count THEN RETURN jsonb_build_object('status','invalid'); END IF;
 next_items:=base_items;
 FOR change IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
  IF jsonb_typeof(change) IS DISTINCT FROM 'object' OR jsonb_typeof(change->'index') IS DISTINCT FROM 'number' OR (change->>'index') !~ '^[0-9]{1,5}$'
  OR jsonb_typeof(change->'key') IS DISTINCT FROM 'string' OR jsonb_typeof(change->'item') IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  idx:=(change->>'index')::integer;
  IF idx>=p_item_count OR idx=ANY(seen) OR base_items->idx->>key_name IS DISTINCT FROM change->>'key'
  OR change->'item'->>key_name IS DISTINCT FROM change->>'key' OR jsonb_typeof(change->'item'->key_name) IS DISTINCT FROM 'string' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  -- Completed education events with detailed attendance remain immutable.
  IF p_id='main_v1_edu_schedule' AND base_items->idx->>'status'='completed'
   AND jsonb_typeof(base_items->idx->'attendeeDetails')='object' AND base_items->idx->'attendeeDetails'<>'{}'::jsonb
   AND base_items->idx IS DISTINCT FROM change->'item' THEN RETURN jsonb_build_object('status','invalid'); END IF;
  seen:=array_append(seen,idx);
  next_items:=jsonb_set(next_items,ARRAY[idx::text],change->'item',false);
 END LOOP;
 RETURN public.she_v24_cas_update_store(p_id,p_expected_updated_at,p_documents,next_items,p_users,p_actor);
END
$function$
;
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
CREATE OR REPLACE FUNCTION public.she_v24_confirm_iris(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid, p_outcomes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; sched public.hanyang_safety_store%ROWTYPE; roster public.hanyang_safety_store%ROWTYPE;
 ev jsonb; workers jsonb; events jsonb; idx integer; wi integer; n integer; k text; outcome text; w jsonb; uid text; seen text[]:=ARRAY[]::text[];
 day date; today date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date; ts timestamptz;
 completed jsonb:='[]'::jsonb; public_outcomes jsonb:='{}'::jsonb;
 done_count integer:=0; absent_count integer:=0; bp_count integer:=0; preserved integer:=0;
 hc public.she_v24_health_followup_cases%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT (a.role='super_admin' OR (a.role='admin' AND coalesce((a.permissions->>'education')::boolean,false) AND coalesce((a.permissions->>'education_write')::boolean,false))) THEN RAISE EXCEPTION '홍채 확정 권한 없음' USING ERRCODE='42501'; END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF length(coalesce(p_event_id,'')) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR jsonb_typeof(p_outcomes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '확정 요청 오류'; END IF;
 SELECT * INTO sched FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND OR sched.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION '일정 변경됨'; END IF;
 SELECT * INTO roster FROM public.hanyang_safety_store WHERE id='main_v1_roster_master' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '연명부 없음'; END IF;
 events:=sched.items;workers:=roster.items;
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR jsonb_typeof(workers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '데이터 형식 오류'; END IF;
 SELECT count(*),min((ord-1)::integer) INTO n,idx FROM jsonb_array_elements(events) WITH ORDINALITY x(e,ord) WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RAISE EXCEPTION '일정 식별 불가'; END IF;
 ev:=events->idx;
 IF ev->>'kind' IS DISTINCT FROM 'iris' OR coalesce(ev->>'irisProgress','') NOT IN ('scheduled','ongoing') OR coalesce(ev->>'status','')<>'scheduled' OR coalesce(ev->>'confirmedAt','')<>'' THEN RAISE EXCEPTION '확정 가능한 홍채 일정 아님'; END IF;
 IF coalesce(ev->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '일정 날짜 오류'; END IF;
 day:=(ev->>'date')::date;
 IF day>today THEN RAISE EXCEPTION '미래 일정 확정 불가'; END IF;
 IF jsonb_typeof(ev->'attendeeKeys') IS DISTINCT FROM 'array' OR jsonb_array_length(ev->'attendeeKeys') NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION '대상자 오류'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_outcomes))<>jsonb_array_length(ev->'attendeeKeys') OR
 (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(ev->'attendeeKeys'))<>jsonb_array_length(ev->'attendeeKeys') THEN RAISE EXCEPTION '대상자별 결과 필요'; END IF;
 FOR k IN SELECT jsonb_array_elements_text(ev->'attendeeKeys') LOOP
   outcome:=p_outcomes->>k;
   IF outcome IS NULL OR outcome NOT IN ('done','absent','bp') THEN RAISE EXCEPTION '등록 결과 또는 취소 사유 확인 필요'; END IF;
   IF outcome='absent' THEN absent_count:=absent_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'absent');CONTINUE; END IF;
   IF k NOT LIKE 'worker:%' AND k NOT LIKE 'uid:%' THEN RAISE EXCEPTION '근로자 식별 오류'; END IF;
   SELECT count(*),min((ord-1)::integer) INTO n,wi FROM jsonb_array_elements(workers) WITH ORDINALITY x(v,ord)
   WHERE CASE WHEN k LIKE 'worker:%' THEN v->>'workerNo'=substring(k from 8) ELSE coalesce(v->>'uid',v->>'_uid',v->>'id')=substring(k from 5) END;
   IF n<>1 THEN RAISE EXCEPTION '근로자 식별 불가 또는 중복'; END IF;
   w:=workers->wi;uid:=w->>'uid';
   IF length(coalesce(uid,'')) NOT BETWEEN 1 AND 100 OR uid=ANY(seen) OR (SELECT count(*) FROM jsonb_array_elements(workers) v WHERE v->>'uid'=uid)<>1 THEN RAISE EXCEPTION '근로자 고유번호 확인 필요'; END IF;
   seen:=array_append(seen,uid);
   IF coalesce(btrim(w->>'resignDate'),'')<>'' OR coalesce(btrim(w->>'name'),'')='' OR EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) f WHERE coalesce((regexp_match(coalesce(w->>f,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8) THEN RAISE EXCEPTION '재직 및 필수 5종 이수 확인 필요'; END IF;
   IF outcome='done' THEN
     SELECT * INTO hc FROM public.she_v24_health_followup_cases WHERE worker_uid=uid AND closed_on IS NULL FOR UPDATE;
     IF FOUND AND hc.status<>'cleared' THEN RAISE EXCEPTION '입사 가능 확인이 필요한 대상자 포함'; END IF;
     IF coalesce(btrim(w->>'samsungStartDate'),'')='' THEN
       workers:=jsonb_set(workers,ARRAY[wi::text,'samsungStartDate'],to_jsonb(day::text),true);done_count:=done_count+1;
     ELSE preserved:=preserved+1; END IF;
     completed:=completed||jsonb_build_array(k);public_outcomes:=public_outcomes||jsonb_build_object(k,'attended');
   ELSE
     IF coalesce(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '이미 물산입사일이 있는 대상자는 혈압취소 등록 불가'; END IF;
     INSERT INTO public.she_v24_health_followup_cases AS c(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
     VALUES(uid,coalesce(w->>'workerNo',''),w->>'name',coalesce(w->>'company',''),day,day,'bp','hold',today,p_actor)
     ON CONFLICT(worker_uid) WHERE closed_on IS NULL DO UPDATE SET
       status=CASE WHEN c.status='cleared' THEN 'hold' ELSE c.status END,
       next_action=CASE WHEN c.status='cleared' THEN today ELSE coalesce(c.next_action,today) END,
       version=c.version+1,updated_at=clock_timestamp()
     RETURNING * INTO hc;
     INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note)
     VALUES(hc.id,p_actor,today,hc.status,hc.next_action,'홍채등록 혈압취소 (일정일: '||day::text||')');
     bp_count:=bp_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'cancelled');
   END IF;
 END LOOP;
 ts:=greatest(clock_timestamp(),sched.updated_at+interval '1 microsecond',roster.updated_at+interval '1 microsecond');
 ev:=ev||jsonb_build_object('status','completed','irisProgress','completed','confirmedAt',ts,'confirmedBy',p_actor,'confirmedKeys',completed,'attendeeOutcomes',public_outcomes);
 events:=jsonb_set(events,ARRAY[idx::text],ev,false);
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(sched.id,p_actor,to_jsonb(sched));
 IF done_count>0 THEN
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(roster.id,p_actor,to_jsonb(roster));
  UPDATE public.hanyang_safety_store SET items=workers,updated_at=ts WHERE id=roster.id;
 END IF;
 PERFORM set_config('she.iris_confirm_event',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=events,updated_at=ts WHERE id=sched.id;
 PERFORM set_config('she.iris_confirm_event','',true);
 RETURN jsonb_build_object('status','completed','added',done_count,'preserved',preserved,'absent',absent_count,'bp',bp_count);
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
CREATE OR REPLACE FUNCTION public.she_v24_delete_health_case(p_case_id uuid, p_expected_version bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE c public.she_v24_health_followup_cases%ROWTYPE; n integer;
BEGIN
 IF p_case_id IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR p_actor IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved' FOR SHARE) THEN RETURN jsonb_build_object('status','forbidden'); END IF;
 SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 IF c.version IS DISTINCT FROM p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
 DELETE FROM public.she_v24_health_followup_actions WHERE case_id=c.id;
 GET DIAGNOSTICS n=ROW_COUNT;
 DELETE FROM public.she_v24_health_followup_cases WHERE id=c.id;
 RETURN jsonb_build_object('status','ok','case_id',p_case_id,'actions_removed',n);
END $function$
;
CREATE OR REPLACE FUNCTION she_realtime_private.can_subscribe(p_topic text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select case when p_topic ~ '^ehs-session-v1:[a-f0-9]{64}$' then exists(
 select 1 from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
 where s.revoked_at is null and she_realtime_private.topic_for_hash(s.refresh_hash)=p_topic
 and s.expires_at>statement_timestamp() and s.last_activity_at>statement_timestamp()-interval '1 hour'
 and a.status='approved') else false end
$function$
;
CREATE OR REPLACE FUNCTION she_realtime_private.topic_for_hash(p_hash text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
select 'ehs-session-v1:'||encode(extensions.digest('she-v24-rt-v1:'||p_hash,'sha256'),'hex')
$function$
;
CREATE OR REPLACE FUNCTION she_realtime_private.scope_allowed(p_role text, p_permissions jsonb, p_scope text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select case when p_scope not in ('safety','roster','education','health_followup') then false
when p_role='super_admin' then true when p_role='worker' then p_scope='safety'
when p_role in ('admin','viewer_admin') then
case when p_scope='health_followup' then (case when p_permissions ? 'health_followup' then p_permissions->'health_followup'='true'::jsonb else p_role='admin' and p_permissions->'health'='true'::jsonb and p_permissions->'health_write'='true'::jsonb end)
when p_scope='education' then (p_permissions->'education'='true'::jsonb or exists(select 1 from unnest(array['education_schedule','education_iris','education_history','education_regular','education_reports']) k where p_permissions->k='true'::jsonb))
else p_permissions->p_scope='true'::jsonb end else false end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_issue_single_session(p_account_id uuid, p_verified_password_hash text, p_refresh_hash text, p_expected_session uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; s public.she_v24_sessions%rowtype; n public.she_v24_sessions%rowtype; at_time timestamptz; old_count integer;
begin
 if p_refresh_hash is null or p_refresh_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
 select * into a from public.she_v24_accounts where id=p_account_id for update;
 at_time:=clock_timestamp();
 if not found or a.status<>'approved' or a.pwd_hash is distinct from p_verified_password_hash or (a.locked_until is not null and a.locked_until>at_time) then return jsonb_build_object('status','forbidden'); end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('status','maintenance'); end if;
 select * into s from public.she_v24_sessions where account_id=a.id and revoked_at is null for update;
 at_time:=clock_timestamp();
 if s.id is not null and s.expires_at>at_time and s.last_activity_at>at_time-interval '1 hour' and s.id is distinct from p_expected_session then
  return jsonb_build_object('status','duplicate','session_id',s.id);
 end if;
 old_count:=0;
 if s.id is not null then
  if s.expires_at>at_time and s.last_activity_at>at_time-interval '1 hour' then old_count:=1; end if;
  update public.she_v24_sessions set revoked_at=at_time where id=s.id and revoked_at is null;
 end if;
 insert into public.she_v24_sessions(account_id,refresh_hash,expires_at,last_activity_at,last_presence_at)
 values(a.id,p_refresh_hash,at_time+interval '8 hours',at_time,at_time) returning * into n;
 update public.she_v24_accounts set failed_attempts=0,locked_until=null where id=a.id;
 if old_count>0 then insert into public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
 values(a.id,a.id,'duplicate_login_replaced','warning',jsonb_build_object('revoked_count',old_count,'reason','confirmed_takeover')); end if;
 -- Preserve authentication and security-linked sessions. Only expired superseded rows are eligible.
 begin
  delete from public.she_v24_sessions old where old.account_id=a.id and old.id<>n.id and old.expires_at<=clock_timestamp()
 and not exists(select 1 from public.she_v24_mobile_export_incidents i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.probe_limits i where i.session_id=old.id)
 and not exists(select 1 from she_realtime_private.sync_watch i where i.session_id=old.id);
 exception when others then
  raise warning 'EHS expired session housekeeping deferred';
 end;
 return jsonb_build_object('status','issued','replaced_topic',case when old_count>0 then she_realtime_private.topic_for_hash(s.refresh_hash) else null end,'session_id',n.id,'expires_at',n.expires_at,'last_activity_at',n.last_activity_at,
 'account',jsonb_build_object('id',a.id,'login_id',a.login_id,'name',a.display_name,'department',a.department,'role',a.role,'status',a.status,'permissions',a.permissions));
end
$function$
;
CREATE OR REPLACE FUNCTION she_realtime_private.can_subscribe_sync(p_topic text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select case when p_topic ~ '^ehs-session-v1:[a-f0-9]{64}:(safety|roster|education|health_followup)$' then exists(
 select 1 from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
 where s.revoked_at is null and she_realtime_private.topic_for_hash(s.refresh_hash)=split_part(p_topic,':',1)||':'||split_part(p_topic,':',2)
 and s.expires_at>statement_timestamp() and s.last_activity_at>statement_timestamp()-interval '1 hour'
 and a.status='approved' and (a.role='super_admin' or not exists(select 1 from public.she_settings where maintenance_mode is true))
 and she_realtime_private.scope_allowed(a.role,a.permissions,split_part(p_topic,':',3))
 ) else false end
$function$
;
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
CREATE OR REPLACE FUNCTION public.she_v24_community_view(p_id uuid, p_board text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ update public.she_v24_community_posts set views=views+1 where id=p_id and board=p_board and deleted_at is null; $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_community_search(p_board text, p_search text, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with filtered as (select id,board,category,title,author_name,status,pinned,views,created_at,version from public.she_v24_community_posts where board=p_board and deleted_at is null and (strpos(lower(title),lower(p_search))>0 or strpos(lower(body),lower(p_search))>0)),
 paged as (select * from filtered order by pinned desc,created_at desc,id offset greatest(0,p_offset) limit 20)
 select jsonb_build_object('posts',coalesce((select jsonb_agg(to_jsonb(paged) order by pinned desc,created_at desc,id) from paged),'[]'::jsonb),'total',(select count(*) from filtered)); $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_settings_maintenance(p_actor uuid, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer:=0;
begin
 if p_enabled is null or not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 update public.she_settings set maintenance_mode=p_enabled,updated_by=p_actor,updated_at=now() where singleton=true;
 if not found then return jsonb_build_object('code',503); end if;
 if p_enabled then
 update public.she_v24_sessions s set revoked_at=now() from public.she_v24_accounts a where s.account_id=a.id and a.role<>'super_admin' and s.revoked_at is null;
 get diagnostics n=row_count;
 end if;
 return jsonb_build_object('code',200,'enabled',p_enabled,'revoked_count',n);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_settings_approve(p_actor uuid, p_target uuid, p_department text, p_rank text, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a record; result jsonb; perms jsonb;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_status is null or p_status not in ('approved','rejected') then return jsonb_build_object('code',400); end if;
 select role,status,permissions into a from public.she_v24_accounts where id=p_target for update;
 if not found or a.role='super_admin' or a.status<>'pending' then return jsonb_build_object('code',409); end if;
 if p_status='approved' and (p_rank is null or p_rank not in ('선임','책임','수석') or p_department is null or char_length(btrim(p_department)) not between 1 and 100) then return jsonb_build_object('code',400); end if;
 select jsonb_object_agg(k,false) into perms from unnest(array['safety','safety_write','health','health_write','roster','roster_write','education','education_write']) k;
 result:=public.she_v24_set_user_audited(p_actor,p_target,'worker',p_status,perms);
 if (result->>'code')::int<>200 then return result; end if;
 if p_status='approved' then update public.she_v24_accounts set department=btrim(p_department),job_rank=p_rank,updated_at=now() where id=p_target; end if;
 return jsonb_build_object('code',200);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_settings_profile_edit(p_actor uuid, p_target uuid, p_department text, p_rank text, p_expected_department text, p_expected_rank text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_rank is null or p_rank not in ('선임','책임','수석') or p_department is null or char_length(btrim(p_department)) not between 1 and 100 then return jsonb_build_object('code',400); end if;
 update public.she_v24_accounts set department=btrim(p_department),job_rank=p_rank,updated_at=now() where id=p_target and status='approved' and coalesce(department,'')=coalesce(p_expected_department,'') and coalesce(job_rank,'')=coalesce(p_expected_rank,'');
 get diagnostics n=row_count;
 if n<>1 then return jsonb_build_object('code',409); end if;
 return jsonb_build_object('code',200);
end $function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.actor_allowed(p_actor uuid, p_module text, p_write boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype;
begin
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found then return false; end if;
 return she_permission_v2.module_allowed(a.role,a.status,a.permissions,p_module,p_write,exists(select 1 from public.she_settings where maintenance_mode is true));
end $function$
;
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
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_nc_list(p_month text, p_search text, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
with month_rows as (select * from public.she_v24_nonconformities where month_key=p_month),
filtered as (select * from month_rows where coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',management_no,company,trade,location,work_name,violator,detector,category)),lower(p_search))>0),
paged as (select id,management_no,registered_date,month_seq,trade,company,location,work_name,violator,category,(btrim(corrective_action)<>'') as action_entered,work_stopped,penalty from filtered order by month_seq desc offset greatest(p_offset,0) limit 30)
select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(paged) order by month_seq desc) from paged),'[]'::jsonb),'total',(select count(*) from filtered),'counts',(select jsonb_build_object('all',count(*),'action_entered',count(*) filter(where btrim(corrective_action)<>''),'action_missing',count(*) filter(where btrim(corrective_action)=''),'stopped',count(*) filter(where work_stopped)) from month_rows))
$function$
;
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
end $function$
;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_date(x jsonb, k text, required boolean DEFAULT true)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE v text; d date;
BEGIN v=public.she_perf_text(x,k,10,required);IF v='' THEN RETURN NULL;END IF;
 IF v!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '날짜 형식 오류'; END IF;
 d=v::date;IF to_char(d,'YYYY-MM-DD')<>v THEN RAISE EXCEPTION '날짜 오류'; END IF; RETURN d;
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_nc_create(p_actor uuid, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date; m text; n bigint; rec public.she_v24_nonconformities%rowtype;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,71244));
 select * into rec from public.she_v24_nonconformities where request_id=p_request;
 if found then
  if rec.created_by<>p_actor then return jsonb_build_object('code',409); end if;
  if (rec.trade,rec.company,rec.location,rec.work_name,rec.team_leader,rec.violator,rec.detector,rec.detector_org,rec.category,rec.content,rec.corrective_action,rec.work_stopped,rec.penalty) is distinct from
     (p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty') then return jsonb_build_object('code',409); end if;
  return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',true);
 end if;
 if exists(select 1 from public.she_v24_nc_change_log where deleted_request_id=p_request) then return jsonb_build_object('code',409); end if;
 d:=(clock_timestamp() at time zone 'Asia/Seoul')::date; m:=to_char(d,'YYYYMM');
 insert into public.she_v24_nc_month_counter as c(month_key,last_seq) values(m,1)
 on conflict(month_key) do update set last_seq=c.last_seq+1 returning last_seq into n;
 insert into public.she_v24_nonconformities(request_id,management_no,registered_date,month_key,month_seq,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,created_by)
 values(p_request,to_char(d,'YYYYMMDD')||'-'||case when n<10 then '0'||n::text else n::text end,d,m,n,p_data->>'trade',p_data->>'company',p_data->>'location',p_data->>'work_name',p_data->>'team_leader',p_data->>'violator',p_data->>'detector',p_data->>'detector_org',p_data->>'category',p_data->>'content',p_data->>'corrective_action',(p_data->>'work_stopped')::boolean,p_data->>'penalty',p_actor)
 returning * into rec;
 return jsonb_build_object('code',200,'id',rec.id,'management_no',rec.management_no,'duplicate',false);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_nc_update(p_actor uuid, p_id uuid, p_revision bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_revision is null or jsonb_typeof(p_data) is distinct from 'object' then return jsonb_build_object('code',400); end if;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 update public.she_v24_nonconformities set trade=p_data->>'trade',company=p_data->>'company',location=p_data->>'location',work_name=p_data->>'work_name',team_leader=p_data->>'team_leader',violator=p_data->>'violator',detector=p_data->>'detector',detector_org=p_data->>'detector_org',category=p_data->>'category',content=p_data->>'content',corrective_action=p_data->>'corrective_action',work_stopped=(p_data->>'work_stopped')::boolean,penalty=p_data->>'penalty',revision=revision+1 where id=p_id;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(p_id,p_actor,'update',rec.management_no,rec.management_no);
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_nc_delete(p_actor uuid, p_id uuid, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rec public.she_v24_nonconformities%rowtype; shifted public.she_v24_nonconformities%rowtype; m text; new_no text; moved integer:=0;
begin
 if not exists(select 1 from public.she_v24_accounts where id=p_actor and role='super_admin' and status='approved') then return jsonb_build_object('code',403); end if;
 if p_revision is null then return jsonb_build_object('code',400); end if;
 select month_key into m from public.she_v24_nonconformities where id=p_id;
 if not found then return jsonb_build_object('code',404); end if;
 perform 1 from public.she_v24_nc_month_counter where month_key=m for update;
 select * into rec from public.she_v24_nonconformities where id=p_id for update;
 if not found then return jsonb_build_object('code',404); end if;
 if rec.revision<>p_revision then return jsonb_build_object('code',409); end if;
 insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,deleted_request_id) values(rec.id,p_actor,'delete',rec.management_no,rec.request_id);
 delete from public.she_v24_nonconformities where id=p_id;
 for shifted in select * from public.she_v24_nonconformities where month_key=m and month_seq>rec.month_seq order by month_seq asc for update loop
  new_no:=to_char(shifted.registered_date,'YYYYMMDD')||'-'||case when shifted.month_seq-1<10 then '0'||(shifted.month_seq-1)::text else (shifted.month_seq-1)::text end;
  update public.she_v24_nonconformities set month_seq=shifted.month_seq-1,management_no=new_no,revision=revision+1 where id=shifted.id;
  insert into public.she_v24_nc_change_log(record_id,actor_id,event_type,old_management_no,new_management_no) values(shifted.id,p_actor,'renumber',shifted.management_no,new_no);
  moved:=moved+1;
 end loop;
 update public.she_v24_nc_month_counter set last_seq=coalesce((select max(month_seq) from public.she_v24_nonconformities where month_key=m),0) where month_key=m;
 return jsonb_build_object('code',200,'id',p_id,'management_no',rec.management_no,'renumbered',moved);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_site_standards_search(p_search text, p_category text)
 RETURNS TABLE(document_no text, category text, title text, revision text, revision_date date, printed_page integer, pdf_page integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select s.document_no,s.category,s.title,s.revision,s.revision_date,s.printed_page,s.pdf_page
from public.she_v24_site_standards s
where (coalesce(p_category,'')='' or s.category=p_category)
and (coalesce(p_search,'')='' or strpos(lower(regexp_replace(concat_ws(' ',s.document_no,s.title,s.body),'\s','','g')),lower(regexp_replace(p_search,'\s','','g')))>0)
order by s.printed_page
$function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.expand_legacy(p_permissions jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select jsonb_build_object('nonconformity',false,'nonconformity_write',false,'recurrence',false,'recurrence_write',false)||coalesce(p_permissions,'{}'::jsonb)
$function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.followup_allowed(p_role text, p_status text, p_permissions jsonb, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select coalesce(case when p_status is distinct from 'approved' or p_write is null then false
when p_role='super_admin' then true
when p_permissions ? 'health_followup' then
 p_role in ('admin','viewer_admin') and p_permissions->'health_followup'='true'::jsonb and (not p_write or (p_role='admin' and p_permissions->'health_followup_write'='true'::jsonb))
else p_role='admin' and p_permissions->'health'='true'::jsonb and p_permissions->'health_write'='true'::jsonb end,false)
$function$
;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_health_followup_append_v2(p_actor uuid, p_case_id uuid, p_expected_version bigint, p_worker_uid text, p_planned_entry date, p_opened_on date, p_reason text, p_status text, p_next_action date, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 a public.she_v24_accounts%ROWTYPE;
 c public.she_v24_health_followup_cases%ROWTYPE;
 w jsonb;
 n integer;
 d date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 entry_text text;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT she_permission_v2.followup_allowed(a.role,a.status,a.permissions,true) THEN
   RAISE EXCEPTION '보건관리 권한 없음' USING ERRCODE='42501';
 END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('hold','retest','results','cleared','entered','closed') OR length(COALESCE(p_note,''))>1000 THEN RAISE EXCEPTION '관리 정보 오류'; END IF;
 IF p_status NOT IN ('entered','closed') AND (p_next_action IS NULL OR p_next_action<d) THEN RAISE EXCEPTION '다음 조치 예정일 확인 필요'; END IF;
 IF p_case_id IS NULL THEN
   IF p_status IN ('entered','closed') OR p_reason IS NULL OR p_reason NOT IN ('bp','retest','doctor','treatment','result','other') OR p_planned_entry IS NULL OR p_opened_on IS NULL OR p_opened_on>d OR p_planned_entry>p_opened_on OR length(COALESCE(p_worker_uid,'')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '신규 관리 정보 확인 필요'; END IF;
   SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
   SELECT x INTO w FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=p_worker_uid;
   IF COALESCE(btrim(w->>'name'),'')='' OR COALESCE(btrim(w->>'resignDate'),'')<>'' OR COALESCE(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '입사 대기 재직자만 등록 가능'; END IF;
   -- The registration page is limited to workers who completed all mandatory five courses.
   IF EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) AS k
      WHERE COALESCE((regexp_match(COALESCE(w->>k,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8)
   THEN RAISE EXCEPTION '필수 5종 교육 미완료'; END IF;
   INSERT INTO public.she_v24_health_followup_cases(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
   VALUES(p_worker_uid,COALESCE(w->>'workerNo',''),w->>'name',COALESCE(w->>'company',''),p_planned_entry,p_opened_on,p_reason,p_status,p_next_action,p_actor) RETURNING * INTO c;
 ELSE
   SELECT * INTO c FROM public.she_v24_health_followup_cases WHERE id=p_case_id FOR UPDATE;
   IF NOT FOUND OR c.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION '다른 담당자가 먼저 수정했습니다'; END IF;
   IF c.closed_on IS NOT NULL THEN RAISE EXCEPTION '종결된 관리 건 수정 불가'; END IF;
   IF p_status='entered' THEN
      SELECT count(*) INTO n FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF n<>1 THEN RAISE EXCEPTION '연명부 식별 불가'; END IF;
      SELECT x->>'samsungStartDate' INTO entry_text FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) x WHERE s.id='main_v1_roster_master' AND x->>'uid'=c.worker_uid;
      IF COALESCE(entry_text,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR entry_text::date>d OR entry_text::date<c.opened_on THEN RAISE EXCEPTION '실제 물산입사일 확인 필요'; END IF;
   END IF;
   IF length(btrim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION '조치 이력을 입력하세요'; END IF;
   UPDATE public.she_v24_health_followup_cases SET status=p_status,next_action=CASE WHEN p_status IN ('entered','closed') THEN NULL ELSE p_next_action END,
     closed_on=CASE WHEN p_status='entered' THEN entry_text::date WHEN p_status='closed' THEN d ELSE NULL END,version=version+1,updated_at=clock_timestamp()
     WHERE id=c.id RETURNING * INTO c;
 END IF;
 INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note) VALUES(c.id,p_actor,d,c.status,c.next_action,COALESCE(p_note,''));
 RETURN jsonb_build_object('id',c.id,'version',c.version,'status',c.status);
END;$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_claim_isolated_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_claim_browser_load_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_claim_browser_retest_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.education_allowed(p_role text, p_status text, p_permissions jsonb, p_scope text, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select coalesce(case
 when p_status is distinct from 'approved' or p_write is null or (p_scope is null or p_scope not in ('education_schedule','education_iris','education_history','education_regular','education_reports')) then false
 when p_write and p_scope in ('education_history','education_regular') then false
 when p_role='super_admin' then true
 when p_role not in ('admin','viewer_admin') then false
 when p_permissions ?| array['education_schedule','education_iris','education_history','education_regular','education_reports'] then
 p_permissions->p_scope='true'::jsonb and (not p_write or (p_role='admin' and p_permissions->(p_scope||'_write')='true'::jsonb))
 else p_permissions->'education'='true'::jsonb and (not p_write or (p_role='admin' and p_permissions->'education_write'='true'::jsonb)) end,false)
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_education_projection_v2(p_actor uuid, p_scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; r public.hanyang_safety_store%rowtype;
begin
 select * into a from public.she_v24_accounts where id=p_actor;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,false) then return jsonb_build_object('code',403);end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('code',503);end if;
 select * into r from public.hanyang_safety_store where id='main_v1_edu_schedule';
 if not found then return jsonb_build_object('code',404);end if;
 return jsonb_build_object('code',200,'updated_at',r.updated_at,'data',she_permission_v2.education_projection(p_scope,r.items::jsonb,r.documents::jsonb));
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_confirm_education_details_v2(p_event_id text, p_expected_updated_at text, p_actor uuid, p_attendance jsonb, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access jsonb;
  v_sched public.hanyang_safety_store%ROWTYPE;
  v_roster public.hanyang_safety_store%ROWTYPE;
  v_events jsonb;
  v_workers jsonb;
  v_event jsonb;
  v_event_idx integer := -1;
  v_event_date date;
  v_course text;
  v_hours numeric;
  v_actual numeric;
  v_reason text;
  v_reason_note text;
  v_details jsonb := '{}'::jsonb;
  v_partial integer := 0;
  v_actual_hours jsonb := '{}'::jsonb;
  v_key text;
  v_state text;
  v_worker jsonb;
  v_field_value text;
  v_match_count integer;
  v_worker_index integer;
  v_found_count integer := 0;
  v_total integer := 0;
  v_skipped integer := 0;
  v_current_hours numeric;
  v_new_hours numeric;
  v_current_date date;
  v_new_date date;
  v_text_hours text;
  v_now timestamptz := clock_timestamp();
  v_confirmed jsonb := '[]'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_name text;
  v_worker_number text;
  v_event_row jsonb;
  v_index integer;
BEGIN
  -- Caller account and EDUCATION write permission are validated by V24 Edge Function.
  IF NOT she_permission_v2.education_actor_allowed(p_actor,'education_schedule',true) THEN RAISE EXCEPTION '교육 확정 권한 없음' USING ERRCODE='42501'; END IF;
  IF length(COALESCE(p_event_id,'')) = 0 OR jsonb_typeof(COALESCE(p_attendance,'{}'::jsonb)) <> 'object'
  THEN RAISE EXCEPTION '교육 식별번호/출석 상태 오류'; END IF;

  IF p_details IS NULL OR jsonb_typeof(p_details)<>'object' OR p_attendance IS NULL THEN
    RAISE EXCEPTION '개인별 교육정보 형식 오류';
  END IF;
  -- 고정된 잠금 순서: 일정 => 연명부 (동시 확정과 중복 확정을 직렬화).
  SELECT * INTO v_sched FROM public.hanyang_safety_store
    WHERE id='main_v1_edu_schedule' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '교육 일정 저장 행 없음'; END IF;
  IF p_expected_updated_at IS NULL OR v_sched.updated_at::timestamptz IS DISTINCT FROM p_expected_updated_at::timestamptz
  THEN RAISE EXCEPTION '일정이 다른 관리자에 의해 변경됨. 새로고침 후 재확정하세요.'; END IF;
  SELECT * INTO v_roster FROM public.hanyang_safety_store
    WHERE id='main_v1_roster_master' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '연명부 저장 행 없음'; END IF;
  v_events := COALESCE(v_sched.items::jsonb,'[]'::jsonb);
  v_workers := COALESCE(v_roster.items::jsonb,'[]'::jsonb);
  IF jsonb_typeof(v_events)<>'array' OR jsonb_typeof(v_workers)<>'array'
  THEN RAISE EXCEPTION '교육 일정 또는 연명부 배열 형식 오류'; END IF;

  FOR v_event_row,v_index IN SELECT e,(ord-1)::integer
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS a(e,ord)
  LOOP
    IF v_event_row->>'id'=p_event_id THEN
      v_event_idx:=v_index;v_event:=v_event_row;EXIT;
    END IF;
  END LOOP;
  IF v_event_idx<0 THEN RAISE EXCEPTION '교육 일정 찾을 수 없음'; END IF;
  IF v_event->>'kind'='iris' THEN RAISE EXCEPTION '홍채등록 일정은 교육시간 합산 대상이 아님'; END IF;
  IF v_event->>'status'='completed' THEN
    RETURN jsonb_build_object('status','already_completed','eventId',p_event_id,'added',0);
  END IF;
  IF v_event->>'status'<>'scheduled' THEN RAISE EXCEPTION '예정 상태 교육만 완료 확정 가능'; END IF;
  IF COALESCE(v_event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR
     COALESCE(v_event->>'endTime','') !~ '^([01]\d|2[0-3]):[0-5]\d$'
  THEN RAISE EXCEPTION '교육 날짜/종료시각 형식 오류'; END IF;
  v_event_date := (v_event->>'date')::date;
  IF (v_event_date + (v_event->>'endTime')::time) > (v_now AT TIME ZONE 'Asia/Seoul')
  THEN RAISE EXCEPTION '아직 교육 종료시각이 지나지 않았습니다.'; END IF;
  v_course:=COALESCE(v_event->>'courseKey','');
  -- MSDS remains a schedule-only course, not a roster education field.
  IF v_course='eduMsds' THEN v_course:=''; END IF;
  -- Date-only regular link: never feed eduRegular into hourly aggregation.
  IF v_course='eduRegular' THEN
    IF COALESCE(v_event->>'category','') <> 'regular' THEN RAISE EXCEPTION '정기교육 구분 불일치'; END IF;
    v_course:='';
  END IF;
  IF v_course<>'' AND v_course NOT IN
   ('eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','eduMsds','edu2ho','eduCrane')
  THEN RAISE EXCEPTION '지원하지 않는 연명부 연계 교육 항목'; END IF;
  v_hours:=COALESCE((v_event->>'hours')::numeric,0);
  IF v_hours<=0 OR v_hours>24 THEN RAISE EXCEPTION '유효하지 않은 교육 시간'; END IF;
  IF jsonb_typeof(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) <> 'array'
  THEN RAISE EXCEPTION '수강자 목록 형식 오류'; END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_attendance) k WHERE NOT (v_event->'attendeeKeys' ? k)) OR
     EXISTS (SELECT 1 FROM jsonb_object_keys(p_details) k WHERE NOT (v_event->'attendeeKeys' ? k)) THEN
    RAISE EXCEPTION '등록되지 않은 수강자';
  END IF;
  -- 모든 참석자부터 검증; 한 명이라도 불일치하면 전체 트랜잭션 중단.
  FOR v_key IN SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_event->'attendeeKeys','[]'::jsonb)) LOOP
    v_state := p_attendance->>v_key;
    IF v_state IS NULL OR v_state NOT IN ('attended','partial','cancelled','postponed','absent')
    THEN RAISE EXCEPTION '알 수 없는 출석상태'; END IF;
    v_reason := COALESCE(p_details->v_key->>'reason','');
    v_reason_note := btrim(COALESCE(p_details->v_key->>'note',''));
    IF length(v_reason_note)>250 OR (v_state<>'attended' AND v_reason NOT IN ('personal','company','work','health','no_notice','other')) THEN
      RAISE EXCEPTION '출석 사유 확인 필요';
    END IF;
    IF v_state='partial' THEN
      IF jsonb_typeof(p_details->v_key->'hours') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION '부분 이수 시간 누락'; END IF;
      v_actual := (p_details->v_key->>'hours')::numeric;
      IF v_actual<=0 OR v_actual>=v_hours OR mod(v_actual,0.5)<>0 THEN RAISE EXCEPTION '부분 이수 시간 범위 오류'; END IF;
      v_partial:=v_partial+1;
    ELSIF v_state='attended' THEN
      v_actual:=v_hours;v_reason:='';v_reason_note:='';
    ELSE v_actual:=0;
    END IF;
    v_outcomes := v_outcomes || jsonb_build_object(v_key,v_state);
    v_actual_hours := v_actual_hours || jsonb_build_object(v_key,v_actual);
    IF v_state<>'attended' THEN
      v_details:=v_details||jsonb_build_object(v_key,jsonb_build_object('reason',v_reason,'note',v_reason_note,'hours',v_actual));
    END IF;
    IF v_state NOT IN ('attended','partial') THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
    IF v_key NOT LIKE 'worker:%' AND v_key NOT LIKE 'uid:%'
    THEN RAISE EXCEPTION '근로번호 또는 UID가 없는 교육대상자: %',v_key; END IF;
    SELECT COUNT(*), MIN((ord-1)::integer)
      INTO v_match_count, v_worker_index
      FROM jsonb_array_elements(v_workers) WITH ORDINALITY AS r(w,ord)
      WHERE CASE WHEN v_key LIKE 'worker:%'
        THEN COALESCE(w->>'workerNo','')=substring(v_key from 8)
        ELSE COALESCE(w->>'uid',w->>'_uid',w->>'id','')=substring(v_key from 5) END;
    IF v_match_count<>1 THEN RAISE EXCEPTION '근로자 고유번호 불일치/중복: %',v_key; END IF;
    v_worker:=v_workers->v_worker_index;
    IF length(trim(COALESCE(v_worker->>'resignDate','')))>0
    THEN RAISE EXCEPTION '퇴사자 교육 확정 불가: %',v_key; END IF;
    IF v_course='eduCrane' AND regexp_replace(COALESCE(v_worker->>'job',''),'[[:space:]]','','g')='용접공'
    THEN RAISE EXCEPTION '교육대상자가 아닙니다. 크레인/용접공: %',v_key; END IF;
    v_total:=v_total+1;
    IF v_course<>'' THEN
      v_field_value:=COALESCE(v_worker->>v_course,'');
      SELECT COALESCE((regexp_match(v_field_value,'([0-9]+(?:[.][0-9]+)?)\s*h','i'))[1]::numeric,0)
        INTO v_current_hours;
      v_new_hours:=v_current_hours+v_actual;
      IF v_new_hours>8 THEN v_over:=v_over||jsonb_build_array(jsonb_build_object('key',v_key,'hours',v_new_hours)); END IF;
      -- 형식이 비정상인 교육값을 덮어쓰지 않음.
      IF trim(v_field_value)<>'' AND v_current_hours=0 AND v_field_value !~ '^\s*(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\s+)?0+(?:[.]0+)?\s*h?\s*$'
      THEN RAISE EXCEPTION '기존 교육시간 판독 불가 (%): %',v_key,v_field_value; END IF;
      v_current_date:=NULL;
      IF v_field_value ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
        v_current_date:=substring(v_field_value from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date;
      END IF;
      v_new_date:=GREATEST(COALESCE(v_current_date,v_event_date),v_event_date);
      v_text_hours:=trim(trailing '.' from trim(trailing '0' from to_char(v_new_hours,'FM9999999990.000')));
      v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;

    END IF;
    -- Fully attended regular sessions only. Preserve later/invalid existing values; MSDS is unlinked.
    IF v_state='attended' AND COALESCE(v_event->>'category','')='regular'
       AND COALESCE(v_event->>'courseKey','')<>'eduMsds' THEN
      v_field_value:=public.she_v24_latest_regular_date(v_worker->>'eduRegular',v_event_date);
      IF v_field_value IS DISTINCT FROM v_worker->>'eduRegular' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,'eduRegular'],to_jsonb(v_field_value),true);
      END IF;
    END IF;
    IF v_state='attended' THEN v_confirmed:=v_confirmed||to_jsonb(v_key); END IF;
  END LOOP;

  v_event:=v_event||jsonb_build_object(
    'status','completed','confirmedAt',v_now,'confirmedBy',p_actor,
    'confirmedKeys',v_confirmed,'attendeeOutcomes',v_outcomes,'attendeeActualHours',v_actual_hours,'attendeeDetails',v_details
  );
  v_events:=jsonb_set(v_events,ARRAY[v_event_idx::text],v_event,false);
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row)
    VALUES ('main_v1_roster_master',p_actor,to_jsonb(v_roster)),
           ('main_v1_edu_schedule',p_actor,to_jsonb(v_sched));
  IF COALESCE(v_event->>'courseKey','') <> 'eduMsds' THEN
    UPDATE public.hanyang_safety_store SET items=v_workers,updated_at=v_now
    WHERE id='main_v1_roster_master';
  END IF;
  UPDATE public.hanyang_safety_store SET items=v_events,updated_at=v_now
    WHERE id='main_v1_edu_schedule';
  RETURN jsonb_build_object('status','completed','eventId',p_event_id,
    'added',v_total,'partial',v_partial,'excluded',v_skipped,'over8h',v_over);
END;
$function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.education_projection(p_scope text, p_items jsonb, p_documents jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare events jsonb:='[]'::jsonb; reports jsonb:='[]'::jsonb;
begin
 if (p_scope is null or p_scope not in ('education_schedule','education_iris','education_history','education_regular','education_reports')) or jsonb_typeof(p_items) is distinct from 'array' or jsonb_typeof(p_documents) is distinct from 'array' then raise exception 'invalid education projection';end if;
 if p_scope='education_reports' then
   if jsonb_typeof(p_documents->0->'reports')='array' then reports:=p_documents->0->'reports';end if;
   -- Report matrix requires completed course attendance and actual hours; no scheduled or iris records.
   select coalesce(jsonb_agg(v order by n),'[]'::jsonb)
   into events from jsonb_array_elements(p_items) with ordinality e(v,n)
   where coalesce(v->>'kind','education')='education' and v->>'status'='completed';
 else
   select coalesce(jsonb_agg(v order by n),'[]'::jsonb) into events
   from jsonb_array_elements(p_items) with ordinality e(v,n)
   where case p_scope
     when 'education_schedule' then coalesce(v->>'kind','education')='education' and v->>'status' in ('scheduled','cancelled')
     when 'education_iris' then v->>'kind'='iris'
     when 'education_history' then coalesce(v->>'kind','education')='education' and v->>'status'='completed' and coalesce(v->>'category','other')<>'regular'
     when 'education_regular' then coalesce(v->>'kind','education')='education' and v->>'status'='completed' and v->>'category'='regular'
     else false end;
 end if;
 return jsonb_build_object('scope',p_scope,'events',events,'reports',reports);
end $function$
;
CREATE OR REPLACE FUNCTION she_permission_v2.education_actor_allowed(p_actor uuid, p_scope text, p_write boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype;
begin
 select * into a from public.she_v24_accounts where id=p_actor for share;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,p_write) then return false;end if;
 return a.role='super_admin' or not exists(select 1 from public.she_settings where maintenance_mode is true);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_confirm_iris_v2(p_event_id text, p_expected_updated_at timestamp with time zone, p_actor uuid, p_outcomes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.she_v24_accounts%ROWTYPE; sched public.hanyang_safety_store%ROWTYPE; roster public.hanyang_safety_store%ROWTYPE;
 ev jsonb; workers jsonb; events jsonb; idx integer; wi integer; n integer; k text; outcome text; w jsonb; uid text; seen text[]:=ARRAY[]::text[];
 day date; today date:=(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date; ts timestamptz;
 completed jsonb:='[]'::jsonb; public_outcomes jsonb:='{}'::jsonb;
 done_count integer:=0; absent_count integer:=0; bp_count integer:=0; preserved integer:=0;
 hc public.she_v24_health_followup_cases%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR NOT she_permission_v2.education_allowed(a.role,a.status,a.permissions,'education_iris',true) THEN RAISE EXCEPTION '홍채 확정 권한 없음' USING ERRCODE='42501'; END IF;
 IF a.role<>'super_admin' AND EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode) THEN RAISE EXCEPTION '점검 중'; END IF;
 IF length(coalesce(p_event_id,'')) NOT BETWEEN 1 AND 150 OR p_expected_updated_at IS NULL OR jsonb_typeof(p_outcomes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '확정 요청 오류'; END IF;
 SELECT * INTO sched FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule' FOR UPDATE;
 IF NOT FOUND OR sched.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION '일정 변경됨'; END IF;
 SELECT * INTO roster FROM public.hanyang_safety_store WHERE id='main_v1_roster_master' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '연명부 없음'; END IF;
 events:=sched.items;workers:=roster.items;
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR jsonb_typeof(workers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '데이터 형식 오류'; END IF;
 SELECT count(*),min((ord-1)::integer) INTO n,idx FROM jsonb_array_elements(events) WITH ORDINALITY x(e,ord) WHERE e->>'id'=p_event_id;
 IF n<>1 THEN RAISE EXCEPTION '일정 식별 불가'; END IF;
 ev:=events->idx;
 IF ev->>'kind' IS DISTINCT FROM 'iris' OR coalesce(ev->>'irisProgress','') NOT IN ('scheduled','ongoing') OR coalesce(ev->>'status','')<>'scheduled' OR coalesce(ev->>'confirmedAt','')<>'' THEN RAISE EXCEPTION '확정 가능한 홍채 일정 아님'; END IF;
 IF coalesce(ev->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '일정 날짜 오류'; END IF;
 day:=(ev->>'date')::date;
 IF day>today THEN RAISE EXCEPTION '미래 일정 확정 불가'; END IF;
 IF jsonb_typeof(ev->'attendeeKeys') IS DISTINCT FROM 'array' OR jsonb_array_length(ev->'attendeeKeys') NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION '대상자 오류'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_outcomes))<>jsonb_array_length(ev->'attendeeKeys') OR
 (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(ev->'attendeeKeys'))<>jsonb_array_length(ev->'attendeeKeys') THEN RAISE EXCEPTION '대상자별 결과 필요'; END IF;
 FOR k IN SELECT jsonb_array_elements_text(ev->'attendeeKeys') LOOP
   outcome:=p_outcomes->>k;
   IF outcome IS NULL OR outcome NOT IN ('done','absent','bp') THEN RAISE EXCEPTION '등록 결과 또는 취소 사유 확인 필요'; END IF;
   IF outcome='absent' THEN absent_count:=absent_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'absent');CONTINUE; END IF;
   IF k NOT LIKE 'worker:%' AND k NOT LIKE 'uid:%' THEN RAISE EXCEPTION '근로자 식별 오류'; END IF;
   SELECT count(*),min((ord-1)::integer) INTO n,wi FROM jsonb_array_elements(workers) WITH ORDINALITY x(v,ord)
   WHERE CASE WHEN k LIKE 'worker:%' THEN v->>'workerNo'=substring(k from 8) ELSE coalesce(v->>'uid',v->>'_uid',v->>'id')=substring(k from 5) END;
   IF n<>1 THEN RAISE EXCEPTION '근로자 식별 불가 또는 중복'; END IF;
   w:=workers->wi;uid:=w->>'uid';
   IF length(coalesce(uid,'')) NOT BETWEEN 1 AND 100 OR uid=ANY(seen) OR (SELECT count(*) FROM jsonb_array_elements(workers) v WHERE v->>'uid'=uid)<>1 THEN RAISE EXCEPTION '근로자 고유번호 확인 필요'; END IF;
   seen:=array_append(seen,uid);
   IF coalesce(btrim(w->>'resignDate'),'')<>'' OR coalesce(btrim(w->>'name'),'')='' OR EXISTS(SELECT 1 FROM unnest(ARRAY['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']) f WHERE coalesce((regexp_match(coalesce(w->>f,''),'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h','i'))[1]::numeric,0)<8) THEN RAISE EXCEPTION '재직 및 필수 5종 이수 확인 필요'; END IF;
   IF outcome='done' THEN
     SELECT * INTO hc FROM public.she_v24_health_followup_cases WHERE worker_uid=uid AND closed_on IS NULL FOR UPDATE;
     IF FOUND AND hc.status<>'cleared' THEN RAISE EXCEPTION '입사 가능 확인이 필요한 대상자 포함'; END IF;
     IF coalesce(btrim(w->>'samsungStartDate'),'')='' THEN
       workers:=jsonb_set(workers,ARRAY[wi::text,'samsungStartDate'],to_jsonb(day::text),true);done_count:=done_count+1;
     ELSE preserved:=preserved+1; END IF;
     completed:=completed||jsonb_build_array(k);public_outcomes:=public_outcomes||jsonb_build_object(k,'attended');
   ELSE
     IF coalesce(btrim(w->>'samsungStartDate'),'')<>'' THEN RAISE EXCEPTION '이미 물산입사일이 있는 대상자는 혈압취소 등록 불가'; END IF;
     INSERT INTO public.she_v24_health_followup_cases AS c(worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,owner_id)
     VALUES(uid,coalesce(w->>'workerNo',''),w->>'name',coalesce(w->>'company',''),day,day,'bp','hold',today,p_actor)
     ON CONFLICT(worker_uid) WHERE closed_on IS NULL DO UPDATE SET
       status=CASE WHEN c.status='cleared' THEN 'hold' ELSE c.status END,
       next_action=CASE WHEN c.status='cleared' THEN today ELSE coalesce(c.next_action,today) END,
       version=c.version+1,updated_at=clock_timestamp()
     RETURNING * INTO hc;
     INSERT INTO public.she_v24_health_followup_actions(case_id,actor_id,action_on,status,next_action,note)
     VALUES(hc.id,p_actor,today,hc.status,hc.next_action,'홍채등록 혈압취소 (일정일: '||day::text||')');
     bp_count:=bp_count+1;public_outcomes:=public_outcomes||jsonb_build_object(k,'cancelled');
   END IF;
 END LOOP;
 ts:=greatest(clock_timestamp(),sched.updated_at+interval '1 microsecond',roster.updated_at+interval '1 microsecond');
 ev:=ev||jsonb_build_object('status','completed','irisProgress','completed','confirmedAt',ts,'confirmedBy',p_actor,'confirmedKeys',completed,'attendeeOutcomes',public_outcomes);
 events:=jsonb_set(events,ARRAY[idx::text],ev,false);
 INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(sched.id,p_actor,to_jsonb(sched));
 IF done_count>0 THEN
  INSERT INTO public.she_v24_store_history(store_id,actor_id,previous_row) VALUES(roster.id,p_actor,to_jsonb(roster));
  UPDATE public.hanyang_safety_store SET items=workers,updated_at=ts WHERE id=roster.id;
 END IF;
 PERFORM set_config('she.iris_confirm_event',p_event_id,true);
 UPDATE public.hanyang_safety_store SET items=events,updated_at=ts WHERE id=sched.id;
 PERFORM set_config('she.iris_confirm_event','',true);
 RETURN jsonb_build_object('status','completed','added',done_count,'preserved',preserved,'absent',absent_count,'bp',bp_count);
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_set_user_audited_v2_internal(p_actor uuid, p_target uuid, p_role text, p_status text, p_permissions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE old_role text; old_status text; old_permissions jsonb; k text; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND role='super_admin' AND status='approved') THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_role IS NULL OR p_role NOT IN ('worker','admin','viewer_admin') OR p_status IS NULL OR p_status NOT IN ('pending','approved','blocked','rejected') OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('code',400); END IF;
 FOREACH k IN ARRAY ARRAY['safety','health','roster','education'] LOOP
  IF jsonb_typeof(p_permissions->k) IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_permissions->(k||'_write')) IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('code',400); END IF;
  IF (p_permissions->>(k||'_write'))::boolean AND (p_role<>'admin' OR NOT (p_permissions->>k)::boolean) THEN RETURN jsonb_build_object('code',400); END IF;
 END LOOP;
 SELECT role,status,permissions INTO old_role,old_status,old_permissions FROM public.she_v24_accounts WHERE id=p_target FOR UPDATE;
 IF NOT FOUND OR old_role='super_admin' THEN RETURN jsonb_build_object('code',403); END IF;
 UPDATE public.she_v24_accounts SET role=p_role,status=p_status,permissions=p_permissions,updated_at=now() WHERE id=p_target AND role<>'super_admin';
 IF p_status<>'approved' THEN UPDATE public.she_v24_sessions SET revoked_at=now() WHERE account_id=p_target AND revoked_at IS NULL; END IF;
 IF old_role IS DISTINCT FROM p_role OR old_status IS DISTINCT FROM p_status OR old_permissions IS DISTINCT FROM p_permissions THEN
  INSERT INTO public.she_v24_security_events(actor_id,target_id,event_type,severity,details)
  VALUES(p_actor,p_target,'permission_change','info',jsonb_build_object('before',jsonb_build_object('role',old_role,'status',old_status,'permissions',old_permissions),'after',jsonb_build_object('role',p_role,'status',p_status,'permissions',p_permissions)));
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change' AND created_at>=now()-interval '5 minutes' LIMIT 30) q;
  IF n>=30 AND NOT EXISTS(SELECT 1 FROM public.she_v24_security_events WHERE actor_id=p_actor AND event_type='permission_change_burst' AND created_at>=now()-interval '5 minutes') THEN
   INSERT INTO public.she_v24_security_events(actor_id,event_type,severity,details) VALUES(p_actor,'permission_change_burst','warning',jsonb_build_object('changes_at_least',n,'window_minutes',5));
  END IF;
 END IF;
 RETURN jsonb_build_object('code',200);
END
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_education_save_scoped_v2(p_actor uuid, p_scope text, p_expected timestamp with time zone, p_values jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.hanyang_safety_store%rowtype; old_items jsonb; old_docs jsonb; kept jsonb; merged jsonb; docs jsonb; n integer; next_items jsonb; result jsonb;
begin
 if p_scope not in ('education_schedule','education_iris','education_reports') or p_expected is null or jsonb_typeof(p_values) is distinct from 'array' or jsonb_array_length(p_values)>10000 then return jsonb_build_object('code',400);end if;
 if not she_permission_v2.education_actor_allowed(p_actor,p_scope,true) then return jsonb_build_object('code',403);end if;
 select * into r from public.hanyang_safety_store where id='main_v1_edu_schedule' for update;
 if not found then return jsonb_build_object('code',404);end if;
 if r.updated_at is distinct from p_expected then return jsonb_build_object('code',409);end if;
 old_items:=r.items::jsonb;old_docs:=r.documents::jsonb;
 if jsonb_typeof(old_items) is distinct from 'array' or jsonb_typeof(old_docs->0) is distinct from 'object' then return jsonb_build_object('code',409);end if;
 if exists(select 1 from jsonb_array_elements(old_items) v where jsonb_typeof(v)<>'object' or nullif(v->>'id','') is null) or (select count(distinct v->>'id') from jsonb_array_elements(old_items) v)<>jsonb_array_length(old_items) then return jsonb_build_object('code',409);end if;
 if exists(select 1 from jsonb_array_elements(p_values) v where jsonb_typeof(v)<>'object' or nullif(v->>'id','') is null or length(v->>'id')>150) or (select count(distinct v->>'id') from jsonb_array_elements(p_values) v)<>jsonb_array_length(p_values) then return jsonb_build_object('code',400);end if;
 if p_scope='education_reports' then
  if exists(select 1 from jsonb_array_elements(p_values) v where nullif(btrim(v->>'title'),'') is null or length(v->>'title')>150 or jsonb_typeof(v->'eventIds') is distinct from 'array' or jsonb_array_length(v->'eventIds')<1) then return jsonb_build_object('code',400);end if;
  if exists(select 1 from jsonb_array_elements(p_values) v cross join lateral jsonb_array_elements_text(v->'eventIds') e(id) where not exists(select 1 from jsonb_array_elements(old_items) x where x->>'id'=e.id and coalesce(x->>'kind','education')='education' and x->>'status'='completed')) then return jsonb_build_object('code',409);end if;
  docs:=jsonb_set(old_docs,'{0,reports}',p_values,true);next_items:=old_items;
 else
  if exists(select 1 from jsonb_array_elements(p_values) v where (case when p_scope='education_iris' then v->>'kind' is distinct from 'iris' else v->>'kind' is distinct from 'education' end) or coalesce(v->>'status','') not in ('scheduled','cancelled') or coalesce(v->>'confirmedAt','')<>'' or coalesce(v->>'confirmedBy','')<>'' or (v->'confirmedKeys' is not null and v->'confirmedKeys'<>'null'::jsonb and v->'confirmedKeys'<>'[]'::jsonb) or (p_scope='education_iris' and coalesce(v->>'irisProgress','') not in ('scheduled','ongoing','cancelled'))) then return jsonb_build_object('code',400);end if;
  select coalesce(jsonb_agg(v order by ord),'[]'::jsonb) into kept from jsonb_array_elements(old_items) with ordinality x(v,ord) where not (coalesce(v->>'status','') in ('scheduled','cancelled') and (case when p_scope='education_iris' then coalesce(v->>'kind','education')='iris' else coalesce(v->>'kind','education')='education' end));
  if exists(select 1 from jsonb_array_elements(kept) v join jsonb_array_elements(p_values) w on v->>'id'=w->>'id') then return jsonb_build_object('code',403);end if;
  -- Preserve the order of existing rows and all inaccessible rows. New rows append.
  select coalesce(jsonb_agg(coalesce(newrow.v,oldrow.v) order by oldrow.ord),'[]'::jsonb) into merged from jsonb_array_elements(old_items) with ordinality oldrow(v,ord)
  left join jsonb_array_elements(p_values) newrow(v) on newrow.v->>'id'=oldrow.v->>'id'
  where newrow.v is not null or exists(select 1 from jsonb_array_elements(kept) k where k->>'id'=oldrow.v->>'id');
  select merged||coalesce(jsonb_agg(v order by ord),'[]'::jsonb) into next_items from jsonb_array_elements(p_values) with ordinality x(v,ord) where not exists(select 1 from jsonb_array_elements(old_items) old where old->>'id'=v->>'id');
  -- Do not remove any report-referenced event, even if malformed legacy data.
  if exists(select 1 from jsonb_array_elements(coalesce(old_docs->0->'reports','[]'::jsonb)) rep cross join lateral jsonb_array_elements_text(coalesce(rep->'eventIds','[]'::jsonb)) e(id) where exists(select 1 from jsonb_array_elements(old_items) v where v->>'id'=e.id) and not exists(select 1 from jsonb_array_elements(next_items) v where v->>'id'=e.id)) then return jsonb_build_object('code',409);end if;
  docs:=jsonb_set(old_docs,'{0,itemCount}',to_jsonb(jsonb_array_length(next_items)),true);
 end if;
 result:=public.she_v24_cas_update_store(r.id,p_expected,docs,next_items,r.users::jsonb,p_actor);
 return jsonb_build_object('code',case result->>'status' when 'ok' then 200 when 'conflict' then 409 else 400 end,'status',result->>'status','updated_at',result->'updated_at','unchanged',result->'unchanged');
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_education_projection_conditional_v2(p_actor uuid, p_scope text, p_if_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a public.she_v24_accounts%rowtype; stamp timestamptz;
begin
 select * into a from public.she_v24_accounts where id=p_actor;
 if not found or not she_permission_v2.education_allowed(a.role,a.status,a.permissions,p_scope,false) then return jsonb_build_object('code',403);end if;
 if a.role<>'super_admin' and exists(select 1 from public.she_settings where maintenance_mode is true) then return jsonb_build_object('code',503);end if;
 select updated_at into stamp from public.hanyang_safety_store where id='main_v1_edu_schedule';
 if not found then return jsonb_build_object('code',404);end if;
 if p_if_updated_at is not null and stamp=p_if_updated_at then return jsonb_build_object('code',200,'not_modified',true,'updated_at',stamp);end if;
 return public.she_v24_education_projection_v2(p_actor,p_scope);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_latest_regular_date(p_existing text, p_event_date date)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_existing date;
BEGIN
  IF p_event_date IS NULL THEN RETURN p_existing; END IF;
  IF btrim(COALESCE(p_existing,''))='' THEN RETURN to_char(p_event_date,'YYYY-MM-DD'); END IF;
  IF btrim(p_existing) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN p_existing; END IF;
  BEGIN
    v_existing:=btrim(p_existing)::date;
  EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN p_existing;
  END;
  IF p_event_date>v_existing THEN RETURN to_char(p_event_date,'YYYY-MM-DD'); END IF;
  RETURN p_existing;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_claim_final_permission_qa(p_run_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$
;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_allow(p_actor uuid, p_scope text, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT a.status='approved' AND (a.role='super_admin' OR (a.role IN ('admin','viewer_admin') AND NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE) AND a.permissions->p_scope='true'::jsonb AND (NOT p_write OR (a.role='admin' AND a.permissions->(p_scope||'_write')='true'::jsonb)))) FROM public.she_v24_accounts a WHERE a.id=p_actor),false)
$function$
;
CREATE OR REPLACE FUNCTION public.she_perf_api(p_actor uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_latch(p_id uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_nc_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_nc_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_penalty_expiry(p she_v24_penalties)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN p.level='2OUT' THEN p.issued_on+60 ELSE
 (SELECT min(q.issued_on)+60 FROM public.she_v24_penalties q WHERE q.worker_key=p.worker_key AND q.level='2OUT' AND NOT q.source_cancelled AND q.issued_on>=p.issued_on AND NOT EXISTS(SELECT 1 FROM public.she_v24_penalties n WHERE n.worker_key=p.worker_key AND n.level='1OUT' AND NOT n.source_cancelled AND n.issued_on>p.issued_on AND n.issued_on<=q.issued_on)) END
$function$
;
CREATE OR REPLACE FUNCTION public.she_perf_penalty_rows(k text, can_write boolean, compact boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce(jsonb_agg(r ORDER BY issued_on DESC,id),'[]'::jsonb) FROM (
 SELECT p.id,p.issued_on,CASE WHEN compact THEN jsonb_build_object('id',p.id,'level',p.level,'issued_on',p.issued_on,'reason',p.reason,'source_cancelled',p.source_cancelled)
 ELSE to_jsonb(p)-'request_id'-'created_by'-'archived_by'-'archived_at' END ||
 jsonb_build_object('expired_on',public.she_perf_penalty_expiry(p),'held',coalesce(h.active,false),
 'expired',NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false),
 'can_archive',can_write AND NOT coalesce(h.active,false) AND coalesce(public.she_perf_penalty_expiry(p)<=public.she_perf_today(),false)) r
 FROM public.she_v24_penalties p LEFT JOIN public.she_v24_penalty_holds h USING(worker_key)
 WHERE p.worker_key=k AND p.archived_at IS NULL ORDER BY p.issued_on DESC,p.id LIMIT 200
 ) q
$function$
;
CREATE OR REPLACE FUNCTION public.she_perf_text(x jsonb, k text, maxlen integer, required boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE v text;
BEGIN
 IF x ? k AND jsonb_typeof(x->k)<>'string' THEN RAISE EXCEPTION '입력 형식 오류'; END IF;
 v=btrim(coalesce(x->>k,''));
 IF length(v)>maxlen OR (required AND v='') THEN RAISE EXCEPTION '필수 항목 또는 글자 수 확인'; END IF;
 RETURN v;
END $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ SELECT (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date $function$
;
CREATE OR REPLACE FUNCTION public.she_perf_worker(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('key',p_key,'name',w->>'name','worker_no',coalesce(w->>'workerNo',''),'company',coalesce(w->>'company',''),'trade',coalesce(w->>'process',''),'resigned',btrim(coalesce(w->>'resignDate',''))<>'')))->0 ELSE NULL END
 FROM public.hanyang_safety_store s CROSS JOIN LATERAL jsonb_array_elements(s.items::jsonb) w
 WHERE s.id='main_v1_roster_master' AND public.she_perf_worker_key(w)=p_key AND btrim(coalesce(w->>'name',''))<>''
$function$
;
CREATE OR REPLACE FUNCTION public.she_perf_worker_key(w jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN btrim(coalesce(w->>'workerNo',''))<>'' THEN 'worker:'||btrim(w->>'workerNo')
 WHEN btrim(coalesce(w->>'uid',w->>'_uid',w->>'id',''))<>'' THEN 'uid:'||btrim(coalesce(w->>'uid',w->>'_uid',w->>'id','')) END
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_admin_access_snapshot()
 RETURNS TABLE(account_id uuid, display_name text, department text, online boolean, last_access_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select a.id,a.display_name,a.department,
 coalesce(bool_or(s.revoked_at is null and s.expires_at>now()
  and s.last_activity_at>now()-interval '1 hour'
  and s.last_presence_at>now()-interval '4 minutes'),false),
 max(greatest(s.last_activity_at,s.created_at))
 from public.she_v24_accounts a
 left join public.she_v24_sessions s on s.account_id=a.id
 where a.status='approved'
 group by a.id,a.display_name,a.department
 order by 4 desc,5 desc nulls last,a.display_name,a.id;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_announcement_topics(p_actor uuid, p_post uuid)
 RETURNS TABLE(topic text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select distinct she_realtime_private.topic_for_hash(s.refresh_hash) from public.she_v24_sessions s join public.she_v24_accounts a on a.id=s.account_id
where a.status='approved' and a.id<>p_actor and s.revoked_at is null and s.expires_at>now() and s.last_activity_at>now()-interval '1 hour' and s.last_presence_at>now()-interval '4 minutes'
and exists(select 1 from public.she_v24_community_posts p join public.she_v24_accounts actor on actor.id=p.author_id where p.id=p_post and p.board='announcements' and p.author_id=p_actor and p.deleted_at is null and actor.status='approved' and actor.role in ('admin','super_admin'));
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_statistics(p_actor uuid, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE first_day date; next_day date; today date=(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date; r jsonb; ev jsonb; edu jsonb; roster jsonb; safety jsonb; health jsonb; perf jsonb; roster_companies text[];
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN RETURN jsonb_build_object('code',403); END IF;
 IF p_month IS NULL OR p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RETURN jsonb_build_object('code',400); END IF;
 first_day=(p_month||'-01')::date; next_day=(first_day+interval '1 month')::date;
 IF first_day>today THEN RETURN jsonb_build_object('code',400);END IF;
 SELECT jsonb_build_object('new_cases',count(*) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'new_workers',count(DISTINCT worker_uid) FILTER(WHERE opened_on>=first_day AND opened_on<next_day),'closed_cases',count(*) FILTER(WHERE closed_on>=first_day AND closed_on<next_day),'active_cases',count(*) FILTER(WHERE status NOT IN ('entered','closed')),'findings_available',false) INTO health FROM public.she_v24_health_followup_cases;
 SELECT jsonb_build_object('accident_cases',(SELECT count(*) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'accident_workers',(SELECT count(DISTINCT worker_key) FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day),'penalty_cases',count(*),'penalty_workers',count(DISTINCT worker_key),'out1_cases',count(*) FILTER(WHERE level='1OUT'),'out1_workers',count(DISTINCT worker_key) FILTER(WHERE level='1OUT'),'out2_cases',count(*) FILTER(WHERE level='2OUT'),'out2_workers',count(DISTINCT worker_key) FILTER(WHERE level='2OUT')) INTO perf FROM public.she_v24_penalties WHERE NOT source_cancelled AND issued_on>=first_day AND issued_on<next_day;
 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(r)='array' THEN
 -- Extract only report inputs once. Company discovery includes unnamed and duplicate rows.
 WITH projected AS MATERIALIZED (
   SELECT ord, btrim(coalesce(x->>'name',''))<>'' AS named,
          coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) AS k,
          btrim(x->>'company') AS company, btrim(coalesce(x->>'resignDate','')) AS resigned,
          x->>'rehireDate' AS rehired, x->>'samsungStartDate' AS entered,
          ARRAY[btrim(coalesce(x->>'eduCommon','')),
                btrim(coalesce(x->>'edu13ho','')),
                btrim(coalesce(x->>'edu38ho','')),
                btrim(coalesce(x->>'edu4ho','')),
                btrim(coalesce(x->>'edu35ho','')),
                btrim(coalesce(x->>'eduClosed','')),
                btrim(coalesce(x->>'edu2ho','')),
                btrim(coalesce(x->>'eduCrane',''))] AS courses
   FROM jsonb_array_elements(r) WITH ORDINALITY t(x,ord)
 ), workers AS (
   SELECT DISTINCT ON(k) k,company,resigned,rehired,entered,courses
   FROM projected WHERE named ORDER BY k,ord
 ), active AS (SELECT * FROM workers WHERE resigned=''),
 -- Resolve each distinct display value once. Keep one narrow outcome row per worker.
 passed_values AS MATERIALIZED (
   SELECT coalesce(jsonb_object_agg(value,true) FILTER (WHERE
     coalesce(((regexp_match(value, '(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric >= 8,false)), '{}'::jsonb) passed
   FROM (SELECT DISTINCT v AS value FROM (SELECT DISTINCT courses FROM active) combinations CROSS JOIN LATERAL unnest(courses) AS c(v)) distinct_values
 ), course_flags AS (
   SELECT coalesce(company,'') AS company,
   passed ? courses[1] f0,
   passed ? courses[2] f1,
   passed ? courses[3] f2,
   passed ? courses[4] f3,
   passed ? courses[5] f4,
   passed ? courses[6] f5,
   passed ? courses[7] f6,
   passed ? courses[8] f7
   FROM active CROSS JOIN passed_values
 ), progress AS MATERIALIZED (
   SELECT *, (f0 AND f1 AND f2 AND f3 AND f4) done FROM course_flags
 ),
 regular AS(SELECT DISTINCT key FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev)='array' THEN ev ELSE '[]'::jsonb END) e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed' AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=p_month)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM workers),'active',(SELECT count(*) FROM active),'entries',(SELECT count(*) FROM workers WHERE entered ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(entered,7)=p_month),'rehired',(SELECT count(*) FROM workers WHERE rehired ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(rehired,7)=p_month),'resigned',(SELECT count(*) FROM workers WHERE resigned ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND left(resigned,7)=p_month)) ,
 jsonb_build_object('active',(SELECT count(*) FROM active),'five_complete',(SELECT count(*) FROM progress WHERE done),'five_incomplete',(SELECT count(*) FROM progress WHERE NOT done),'five_scope',(SELECT jsonb_build_object('target',count(*),'complete',count(*) FILTER(WHERE done),'incomplete',count(*) FILTER(WHERE NOT done),'unassigned',count(*) FILTER(WHERE company='')) FROM progress WHERE company<>'한양이엔지'),'five_course_counts',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4)) END FROM progress WHERE company<>'한양이엔지'),'courses',(SELECT CASE WHEN count(*)=0 THEN '{}'::jsonb ELSE jsonb_build_object('eduCommon',count(*) FILTER (WHERE f0),'edu13ho',count(*) FILTER (WHERE f1),'edu38ho',count(*) FILTER (WHERE f2),'edu4ho',count(*) FILTER (WHERE f3),'edu35ho',count(*) FILTER (WHERE f4),'eduClosed',count(*) FILTER (WHERE f5),'edu2ho',count(*) FILTER (WHERE f6),'eduCrane',count(*) FILTER (WHERE f7)) END FROM progress),'companies',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.total DESC,c.company),'[]'::jsonb) FROM (SELECT company,count(*) total,count(*) FILTER(WHERE done) done FROM progress WHERE company<>'' AND company<>'한양이엔지' GROUP BY company) c),'company_unassigned',(SELECT count(*) FROM active WHERE coalesce(company,'')=''),'regular_available',coalesce(jsonb_typeof(ev)='array',false),'regular_complete',CASE WHEN jsonb_typeof(ev)='array' THEN (SELECT count(*) FROM active JOIN regular ON regular.key=active.k) ELSE NULL END),
 (SELECT array_agg(DISTINCT company) FROM projected)
 INTO roster,edu,roster_companies;
 END IF;
 SELECT jsonb_build_object('nonconformity',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day),'work_stopped',(SELECT count(*) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day AND work_stopped),'recurrence',(SELECT count(*) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day)) INTO safety;
 WITH names AS (SELECT unnest(roster_companies) AS company UNION SELECT btrim(company) FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day UNION SELECT btrim(company) FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day), nc AS (SELECT btrim(company) company,count(*) nonconformity,count(*) FILTER(WHERE work_stopped) work_stopped FROM public.she_v24_nonconformities WHERE registered_date>=first_day AND registered_date<next_day GROUP BY btrim(company)), rp AS (SELECT btrim(company) company,count(*) recurrence FROM public.she_v24_recurrence_documents WHERE status='ready' AND incident_date>=first_day AND incident_date<next_day GROUP BY btrim(company))
 SELECT safety||jsonb_build_object('companies',coalesce(jsonb_agg(jsonb_build_object('company',n.company,'nonconformity',coalesce(nc.nonconformity,0),'work_stopped',coalesce(nc.work_stopped,0),'recurrence',coalesce(rp.recurrence,0)) ORDER BY coalesce(nc.nonconformity,0) DESC,n.company) FILTER(WHERE n.company<>'' AND n.company<>'한양이엔지'),'[]'::jsonb),'unassigned_recurrence',coalesce(max(rp.recurrence) FILTER(WHERE n.company=''),0),'unassigned_nonconformity',coalesce(max(nc.nonconformity) FILTER(WHERE n.company=''),0)) INTO safety FROM names n LEFT JOIN nc USING(company) LEFT JOIN rp USING(company);
 RETURN jsonb_build_object('code',200,'month',p_month,'as_of',today,'safety',safety,'health',health,'roster',roster,'education',edu,'performance',perf);
END $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id='main_v1_roster_master' order by history_id desc limit 30)h
 where (h.previous_row->>'updated_at')::timestamptz=p_base order by history_id desc limit 1;
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>20000 or jsonb_array_length(cur.items)>20000 then return null;end if;
 if exists(select 1 from jsonb_array_elements(prev->'items')x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or exists(select 1 from jsonb_array_elements(cur.items)x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or (select count(distinct x->>'uid') from jsonb_array_elements(prev->'items')x)<>jsonb_array_length(prev->'items')
 or (select count(distinct x->>'uid') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items) then return null;end if;
 with b as (select value item,value->>'uid' uid,ord from jsonb_array_elements(prev->'items') with ordinality e(value,ord)),
 a as (select value item,value->>'uid' uid,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.item ai,b.item bi,a.ord ao,b.ord bo from a full join b using(uid))
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo))
  filter(where ai is distinct from bi),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by case when bi is null then 1 else 0 end,coalesce(bo,ao)) filter(where ai is not null),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ai is not null),'[]'::jsonb)
 into ops,natural_order,target_order from diff;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur.updated_at,
 'base_count',jsonb_array_length(prev->'items'),'item_count',jsonb_array_length(cur.items),'ops',ops);
 if natural_order<>target_order then result:=result||jsonb_build_object('order',target_order);end if;
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 return result;
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_abort_v2(p_actor uuid, p_session text, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if p_actor is null or p_batch is null or p_session is null or p_session !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 delete from public.she_v24_roster_delta_parts where actor_id=p_actor and session_hash=p_session and batch_id=p_batch;
 return jsonb_build_object('status','ok');
end $function$
;
CREATE OR REPLACE FUNCTION she_edu_history_v1.number_or_null(v jsonb)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when jsonb_typeof(v)='number' then
   case when (v#>>'{}')::numeric between 0 and 24 then (v#>>'{}')::numeric end end
$function$
;
CREATE OR REPLACE FUNCTION she_edu_history_v1.sync(old_items jsonb, new_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION she_edu_history_v1.source_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='DELETE' then perform she_edu_history_v1.sync(old.items,'[]'::jsonb); return old;
 elsif tg_op='INSERT' then perform she_edu_history_v1.sync('[]'::jsonb,new.items); return new;
 else perform she_edu_history_v1.sync(old.items,new.items); return new; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_doc_meta_v2(p_docs jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 -- Documents with the volatile audit fields of the roster header removed.
 select case when jsonb_typeof(p_docs)='array' and jsonb_typeof(p_docs->0)='object'
   and p_docs->0->>'__schema'='hanyang_roster_v1'
  then jsonb_set(p_docs,'{0}',(p_docs->0)-'updatedAt'-'updatedBy'-'itemCount',false)
  else p_docs end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; v_ops jsonb; n integer; total integer;
 adds integer; dels integer; merged_count integer; docs jsonb; head jsonb; result jsonb; changed boolean;
begin
 if p_merge is not true or p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count<0 or (p_order is not null and p_order<>'null'::jsonb)
 or (p_batch is null)=(p_ops is null) then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 -- Same lock order as the original function: actor advisory lock, then row lock.
 if p_batch is not null then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));end if;
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found or cur.updated_at is not distinct from p_expected then
  return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
 end if;
 begin
  if p_batch is not null then
   with parts as materialized (
     select part_index,part_count,ops from public.she_v24_roster_delta_parts
     where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
     order by part_index for update
   )
   select (select count(*) from parts),(select max(part_count) from parts),
    (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
     from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
   into n,total,v_ops;
   if n=0 or n<>total then raise exception using errcode='P0001',message='merge_reject';end if;
  else
   v_ops:=p_ops;
  end if;
  if jsonb_typeof(v_ops) is distinct from 'array' or jsonb_array_length(v_ops)=0 then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Base document: identical lookup to she_v24_roster_read_delta_v2.
  select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id='main_v1_roster_master' order by history_id desc limit 30)h
  where (h.previous_row->>'updated_at')::timestamptz=p_expected order by history_id desc limit 1;
  if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
  or (prev->'users') is distinct from cur.users or p_users is distinct from cur.users
  or public.she_v24_roster_doc_meta_v2(prev->'documents') is distinct from public.she_v24_roster_doc_meta_v2(cur.documents)
  or public.she_v24_roster_doc_meta_v2(p_documents) is distinct from public.she_v24_roster_doc_meta_v2(prev->'documents')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming ops must be a valid delta of the base, with the client's count.
  if public.she_v24_roster_apply_delta_v2(prev->'items',v_ops,null,p_count) is null then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Concurrent delta base -> current (same diff as read_delta): reject a reorder
  -- or any overlap with the incoming uids.
  if exists(select 1 from jsonb_array_elements(cur.items)x where jsonb_typeof(x->'uid') is distinct from 'string')
  or (select count(distinct x->>'uid') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  with b as (select value item,value->>'uid' uid,ord from jsonb_array_elements(prev->'items') with ordinality e(value,ord)),
  a as (select value item,value->>'uid' uid,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
  diff as (select coalesce(a.uid,b.uid) uid,a.item ai,b.item bi,a.ord ao,b.ord bo from a full join b using(uid)),
  incoming as (select o->>'uid' uid from jsonb_array_elements(v_ops)o)
  select
   coalesce(jsonb_agg(to_jsonb(uid) order by case when bi is null then 1 else 0 end,coalesce(bo,ao)) filter(where ai is not null),'[]'::jsonb)
    is distinct from coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ai is not null),'[]'::jsonb)
   or exists(select 1 from diff d join incoming i using(uid) where d.ai is distinct from d.bi)
  into changed from diff;
  if changed is not false then raise exception using errcode='P0001',message='merge_reject';end if;
  select count(*) filter(where o->>'kind'='add'),count(*) filter(where o->>'kind'='delete') into adds,dels from jsonb_array_elements(v_ops)o;
  merged_count:=jsonb_array_length(cur.items)+adds-dels;
  -- Current metadata wins; only this commit's audit stamp and the merged count change.
  docs:=cur.documents;
  if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_roster_v1' then
   head:=docs->0;
   if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
   if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
   if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
   docs:=jsonb_set(docs,'{0}',head,false);
  end if;
  if p_batch is not null then
   update public.she_v24_roster_delta_parts set expected_at=cur.updated_at
   where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected;
  end if;
  result:=public.she_v24_roster_commit_v2(p_actor,p_session,cur.updated_at,docs,cur.users,
   case when p_batch is null then v_ops end,null,merged_count,p_batch);
  if result->>'status' is distinct from 'ok' then raise exception using errcode='P0001',message='merge_reject';end if;
  return result||jsonb_build_object('merged',true,'base_updated_at',p_expected);
 exception when others then
  -- Savepoint rolled back (staged parts unchanged). Same answer as without merge.
  null;
 end;
 return public.she_v24_roster_commit_v2(p_actor,p_session,p_expected,p_documents,p_users,p_ops,p_order,p_count,p_batch);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_education_history_page_v1(p_actor uuid, p_worker_key text, p_course_key text DEFAULT NULL::text, p_before_date text DEFAULT NULL::text, p_before_id text DEFAULT NULL::text, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_edu_doc_meta(p_docs jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 -- Documents with the volatile audit fields of the education schedule header removed.
 select case when jsonb_typeof(p_docs)='array' and jsonb_typeof(p_docs->0)='object'
   and p_docs->0->>'__schema'='hanyang_edu_schedule_v2'
  then jsonb_set(p_docs,'{0}',(p_docs->0)-'updatedAt'-'updatedBy'-'itemCount',false)
  else p_docs end
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_special_form_v1(p_hash text, p_template text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare auth_result jsonb; a jsonb; raw bytea; stored bytea;
begin
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('code',401);end if;
 auth_result:=public.she_v24_gateway_auth(p_hash);
 if coalesce(auth_result->>'code','')<>'200' then return jsonb_build_object('code',coalesce((auth_result->>'code')::int,503));end if;
 a:=auth_result->'account';
 if not coalesce(a->>'role'='super_admin' or
   (a->>'role' in ('admin','viewer_admin') and a->'permissions'->'roster'='true'::jsonb),false)
   or not she_permission_v2.education_actor_allowed((a->>'id')::uuid,'education_schedule',false)
 then return jsonb_build_object('code',403);end if;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 if stored is not null then return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));end if;
 if p_template is null then return jsonb_build_object('code',200,'template',null);end if;
 -- Registration accepts the one known original only, regardless of caller.
 if length(p_template)<>46648 or p_template !~ '^[A-Za-z0-9+/]+={0,2}$' then return jsonb_build_object('code',400);end if;
 begin raw:=decode(p_template,'base64');exception when others then return jsonb_build_object('code',400);end;
 if octet_length(raw)<>34984 or encode(sha256(raw),'hex')<>'95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc' then return jsonb_build_object('code',400);end if;
 insert into she_edu_form_private.special_form(id,original_bytes) values(1,raw) on conflict(id) do nothing;
 select original_bytes into stored from she_edu_form_private.special_form where id=1;
 return jsonb_build_object('code',200,'template',replace(encode(stored,'base64'),chr(10),''));
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_cas_patch_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_users jsonb, p_changes jsonb, p_item_count integer, p_actor uuid, p_merge boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; base_items jsonb; v_changes jsonb; result jsonb;
 merged_count integer; docs jsonb; head jsonb; refused boolean; stored jsonb;
begin
 if p_merge is not true or p_id is distinct from 'main_v1_edu_schedule' or p_expected_updated_at is null or p_actor is null
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 100
 or p_item_count is null or p_item_count not between 0 and 20000 then
  return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
 end if;
 -- Same row lock as the original function (taken first, so no new lock order).
 select * into cur from public.hanyang_safety_store where id=p_id for update;
 if not found or cur.updated_at is not distinct from p_expected_updated_at then
  return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
 end if;
 begin
  -- Base row: identical lookup to she_v24_read_store_delta.
  select h.previous_row into prev from (select previous_row,history_id from public.she_v24_store_history where store_id=p_id order by history_id desc limit 30)h
  where (h.previous_row->>'updated_at')::timestamptz=p_expected_updated_at order by history_id desc limit 1;
  base_items:=prev->'items';
  if prev is null or jsonb_typeof(base_items) is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
  or jsonb_array_length(base_items)<>p_item_count
  or (prev->'users') is distinct from cur.users or p_users is distinct from cur.users
  or public.she_v24_edu_doc_meta(prev->'documents') is distinct from public.she_v24_edu_doc_meta(cur.documents)
  or public.she_v24_edu_doc_meta(p_documents) is distinct from public.she_v24_edu_doc_meta(prev->'documents')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Base and current ids: objects with unique non-empty string ids.
  if exists(select 1 from jsonb_array_elements(base_items||cur.items)x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'id') is distinct from 'string' or coalesce(x->>'id','')='')
  or (select count(distinct x->>'id') from jsonb_array_elements(base_items)x)<>jsonb_array_length(base_items)
  or (select count(distinct x->>'id') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Incoming changes: valid against the base exactly like the original function.
  if exists(select 1 from jsonb_array_elements(p_changes)c where jsonb_typeof(c) is distinct from 'object'
    or jsonb_typeof(c->'index') is distinct from 'number' or (c->>'index') !~ '^[0-9]{1,5}$'
    or jsonb_typeof(c->'key') is distinct from 'string' or jsonb_typeof(c->'item') is distinct from 'object'
    or jsonb_typeof(c->'item'->'id') is distinct from 'string' or c->'item'->>'id' is distinct from c->>'key')
  then raise exception using errcode='P0001',message='merge_reject';end if;
  if exists(select 1 from jsonb_array_elements(p_changes)c where (c->>'index')::integer>=p_item_count
    or base_items->((c->>'index')::integer)->>'id' is distinct from c->>'key')
  or (select count(distinct (c->>'index')::integer) from jsonb_array_elements(p_changes)c)<>jsonb_array_length(p_changes)
  then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Concurrent change (base -> current): no incoming event changed, added, deleted
  -- or finished; no reorder of the common events.
  with b as (select value item,value->>'id' id,ord from jsonb_array_elements(base_items) with ordinality e(value,ord)),
  a as (select value item,value->>'id' id,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
  inc as (select c->>'key' id,c->'item' item from jsonb_array_elements(p_changes)c),
  common as (select b.id,b.ord bo,a.ord ao from b join a using(id))
  select exists(select 1 from inc left join b using(id) left join a using(id)
     where a.item is null or b.item is null or a.item is distinct from b.item or b.item=inc.item
     or exists(select 1 from (values(b.item),(a.item),(inc.item))v(x)
       where coalesce(v.x->>'status','')='completed' or coalesce(v.x->>'irisProgress','')='completed' or coalesce(v.x->>'confirmedAt','')<>''))
   or coalesce((select jsonb_agg(id order by bo) from common),'[]') is distinct from coalesce((select jsonb_agg(id order by ao) from common),'[]')
  into refused;
  if refused is not false then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Re-address every change to the event's current index.
  select jsonb_agg(jsonb_build_object('index',a.ord-1,'key',c->>'key','item',c->'item') order by a.ord)
  into v_changes from jsonb_array_elements(p_changes)c join jsonb_array_elements(cur.items) with ordinality a(value,ord) on a.value->>'id'=c->>'key';
  merged_count:=jsonb_array_length(cur.items);
  -- Current metadata wins; only this save's audit stamp and the merged count change.
  docs:=cur.documents;
  if jsonb_typeof(docs->0)='object' and docs->0->>'__schema'='hanyang_edu_schedule_v2' then
   head:=docs->0;
   if p_documents->0 ? 'updatedAt' then head:=head||jsonb_build_object('updatedAt',p_documents->0->'updatedAt');end if;
   if p_documents->0 ? 'updatedBy' then head:=head||jsonb_build_object('updatedBy',p_documents->0->'updatedBy');end if;
   if head ? 'itemCount' or p_documents->0 ? 'itemCount' then head:=head||jsonb_build_object('itemCount',merged_count);end if;
   docs:=jsonb_set(docs,'{0}',head,false);
  end if;
  result:=public.she_v24_cas_patch_store(p_id,cur.updated_at,docs,cur.users,v_changes,merged_count,p_actor);
  if result->>'status' is distinct from 'ok' or result->'unchanged'='true'::jsonb then raise exception using errcode='P0001',message='merge_reject';end if;
  -- Triggers must not have altered any merged event.
  select items into stored from public.hanyang_safety_store where id=p_id;
  if exists(select 1 from jsonb_array_elements(v_changes)c where stored->((c->>'index')::integer) is distinct from c->'item')
  or jsonb_array_length(stored)<>merged_count
  then raise exception using errcode='P0001',message='merge_reject';end if;
  return result||jsonb_build_object('merged',true,'base_updated_at',p_expected_updated_at);
 exception when others then
  -- Savepoint rolled back: nothing written. Same answer as without merge.
  null;
 end;
 return public.she_v24_cas_patch_store(p_id,p_expected_updated_at,p_documents,p_users,p_changes,p_item_count,p_actor);
end $function$
;
CREATE OR REPLACE FUNCTION she_v24_internal.cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  prior jsonb;
  previous_time timestamptz;
  new_time timestamptz;
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  SELECT to_jsonb(r) INTO prior
  FROM public.hanyang_safety_store r
  WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;
  previous_time := (prior->>'updated_at')::timestamptz;
  IF previous_time IS DISTINCT FROM p_expected_updated_at THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;

  -- Preserve optimistic concurrency checks even for a no-op.
  -- A byte-equivalent logical state needs no new revision or recovery copy.
  IF prior->'documents' = p_documents AND prior->'items' = p_items AND prior->'users' = p_users THEN
    RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',previous_time,'unchanged',true);
  END IF;

  INSERT INTO public.she_v24_store_history (store_id, actor_id, previous_row)
    VALUES (p_id, p_actor, prior);

  UPDATE public.hanyang_safety_store SET
    documents = p_documents,
    items = p_items,
    users = p_users,
    updated_at = greatest(clock_timestamp(), previous_time + interval '1 microsecond')
  WHERE id = p_id RETURNING updated_at INTO new_time;

  RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',new_time);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.she_v24_prune_store_history(p_keep_days integer DEFAULT 30, p_keep_per_store integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
  if p_keep_days is null or p_keep_per_store is null or p_keep_days < 14 or p_keep_per_store < 30 then
    return jsonb_build_object('status','invalid');
  end if;
  with ranked as (
    select history_id, created_at,
           row_number() over (partition by store_id order by history_id desc) rn
    from public.she_v24_store_history
  )
  delete from public.she_v24_store_history h
  using ranked r
  where h.history_id = r.history_id
    and r.rn > p_keep_per_store
    and r.created_at < clock_timestamp() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  return jsonb_build_object('status','ok','deleted',n,'keep_days',p_keep_days,'keep_per_store',p_keep_per_store);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_apply_delta_v2(p_base jsonb, p_ops jsonb, p_order jsonb, p_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare n integer; result jsonb; replacements jsonb; matched integer; unique_base integer; base_valid boolean; replacement_index integer; replacement_uid text;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return null;end if;
 if jsonb_array_length(p_base)>20000 or jsonb_array_length(p_ops)>40000 then return null;end if;
 -- For same-size replacements, index operations once, then traverse the base
 -- in order once. Mixed changes and explicit ordering retain the original path.
 if (p_order is null or p_order='null'::jsonb) and jsonb_array_length(p_base)=p_count and jsonb_array_length(p_ops) between 1 and p_count then
  select jsonb_object_agg(o->>'uid',o->'item') into replacements
  from jsonb_array_elements(p_ops) o
  where jsonb_typeof(o)='object' and o->>'kind'='replace'
    and jsonb_typeof(o->'uid')='string' and length(o->>'uid') between 1 and 100
    and jsonb_typeof(o->'item')='object' and o->'item'->'uid'=o->'uid'
  having count(*)=jsonb_array_length(p_ops) and count(distinct (o->>'uid'))=count(*);
 end if;
 -- A single replacement only needs the matching ordinal. Preserve the full
 -- roster validation before changing an element at its existing position.
 if replacements is not null and jsonb_array_length(p_ops)=1 then
  replacement_uid:=p_ops->0->>'uid';
  select (min(ord) filter(where b->>'uid'=replacement_uid))::integer-1,
         count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into replacement_index,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if replacement_index is null or base_valid is distinct from true or unique_base<>p_count then return null;end if;
  return jsonb_set(p_base,array[replacement_index::text],p_ops->0->'item',false);
 end if;
 if replacements is not null then
  select jsonb_agg(coalesce(replacements->(b->>'uid'),b) order by ord),
         count(*) filter (where replacements ? (b->>'uid')), count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into result,matched,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if base_valid is distinct from true or unique_base<>p_count or matched<>jsonb_array_length(p_ops)
  then return null;end if;
  return result;
 end if;
 if exists(select 1 from jsonb_array_elements(p_base) b where jsonb_typeof(b) is distinct from 'object' or
    jsonb_typeof(b->'uid') is distinct from 'string' or length(b->>'uid') not between 1 and 100)
 or (select count(distinct b->>'uid') from jsonb_array_elements(p_base)b)<>jsonb_array_length(p_base) then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
    or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
    or coalesce(o->>'kind','') not in ('add','replace','delete')
    or (o->>'kind'='delete' and o ? 'item')
    or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
      or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
 or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops)o)<>jsonb_array_length(p_ops) then return null;end if;
 if exists(with b as (select x->>'uid' uid from jsonb_array_elements(p_base)x)
   select 1 from jsonb_array_elements(p_ops)o left join b on b.uid=o->>'uid'
   where (o->>'kind'='add' and b.uid is not null) or (o->>'kind' in ('replace','delete') and b.uid is null))
 then return null;end if;
 -- Rebuild once in original relative order; additions append in operation order.
 with b as (select value item,ord,value->>'uid' uid from jsonb_array_elements(p_base) with ordinality as e(value,ord)),
 o as (select value op,ord,value->>'uid' uid from jsonb_array_elements(p_ops) with ordinality as e(value,ord)),
 merged as (
   select case when o.op->>'kind'='replace' then o.op->'item' else b.item end item,b.ord
   from b left join o using(uid) where o.op->>'kind' is distinct from 'delete'
   union all select o.op->'item',jsonb_array_length(p_base)+o.ord from o where o.op->>'kind'='add'
 )
 select count(*),coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into n,result from merged;
 if n<>p_count then return null;end if;
 if p_order is not null and p_order<>'null'::jsonb then
  if jsonb_typeof(p_order) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_order)<>n or exists(select 1 from jsonb_array_elements(p_order)x where jsonb_typeof(x)<>'string')
  or (select count(distinct x) from jsonb_array_elements(p_order)x)<>n then return null;end if;
  with b as (select x item,x->>'uid' uid from jsonb_array_elements(result)x),
   o as (select value#>>'{}' uid,ord from jsonb_array_elements(p_order) with ordinality e(value,ord))
  select count(*),coalesce(jsonb_agg(b.item order by o.ord),'[]'::jsonb) into n,result from o join b using(uid);
  if n<>p_count then return null;end if;
 end if;
 return result;
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_commit_v2(p_actor uuid, p_session text, p_expected timestamp with time zone, p_documents jsonb, p_users jsonb, p_ops jsonb, p_order jsonb, p_count integer, p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 20000 then return jsonb_build_object('status','invalid');end if;
 if jsonb_array_length(p_documents)>2000 or jsonb_array_length(p_users)>2000 then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  if p_ops is not null then return jsonb_build_object('status','invalid');end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  -- Single locked snapshot: expiry cleanup cannot remove a checked chunk
  -- between completeness verification and aggregation.
  with parts as materialized (
    select part_index,part_count,ops from public.she_v24_roster_delta_parts
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
    order by part_index for update
  )
  select (select count(*) from parts),(select max(part_count) from parts),
   (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
    from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
  into n,total,p_ops;
  if n=0 or n<>total then return jsonb_build_object('status','incomplete');end if;
 else
  if jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
  if octet_length(p_ops::text)>1400000 then return jsonb_build_object('status','invalid');end if;
 end if;
 select items,updated_at into base_items,base_time from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
 if next_items is null then return jsonb_build_object('status','invalid');end if;
 result:=she_v24_internal.cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_roster_stage_v2(p_actor uuid, p_session text, p_batch uuid, p_expected timestamp with time zone, p_index integer, p_total integer, p_ops jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare base_time timestamptz; first_part public.she_v24_roster_delta_parts%rowtype; bytes bigint; n bigint; part_bytes integer; part_ops integer;
begin
 if p_actor is null or p_batch is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or p_index is null or p_total is null or p_total not between 1 and 64 or p_index not between 0 and p_total-1
 or jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
 part_bytes:=octet_length(p_ops::text);part_ops:=jsonb_array_length(p_ops);
 if part_ops not between 1 and 2000 or part_bytes>1400000 then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
 select updated_at into base_time from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 -- Do not wait for another actor's active final commit. Expired chunks are never eligible for commit.
 delete from public.she_v24_roster_delta_parts p where (p.actor_id,p.part_index) in
 (select q.actor_id,q.part_index from public.she_v24_roster_delta_parts q where q.expires_at<=clock_timestamp() order by q.expires_at limit 128 for update skip locked);
 select * into first_part from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=0;
 if p_index=0 and (not found or first_part.batch_id<>p_batch or first_part.session_hash<>p_session) then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor;
  first_part.batch_id:=p_batch;first_part.session_hash:=p_session;first_part.expected_at:=p_expected;
  first_part.part_count:=p_total;first_part.expires_at:=clock_timestamp()+interval '15 minutes';
 end if;
 if first_part.batch_id is distinct from p_batch or first_part.session_hash is distinct from p_session
 or first_part.expected_at is distinct from p_expected or first_part.part_count is distinct from p_total
 or first_part.expires_at is null or first_part.expires_at<=clock_timestamp() then return jsonb_build_object('status','incomplete');end if;
 if exists(select 1 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index=p_index and ops is distinct from p_ops)
 then return jsonb_build_object('status','invalid');end if;
 select coalesce(sum(op_bytes),0),coalesce(sum(op_count),0) into bytes,n
 from public.she_v24_roster_delta_parts where actor_id=p_actor and part_index<>p_index;
 if bytes+part_bytes>24000000 or n+part_ops>40000 then return jsonb_build_object('status','invalid');end if;
 insert into public.she_v24_roster_delta_parts(actor_id,batch_id,session_hash,expected_at,part_index,part_count,ops,op_bytes,op_count,expires_at)
 values(p_actor,p_batch,p_session,p_expected,p_index,p_total,p_ops,part_bytes,part_ops,first_part.expires_at) on conflict(actor_id,part_index) do nothing;
 return jsonb_build_object('status','ok','part_index',p_index);
end $function$
;
CREATE OR REPLACE FUNCTION public.she_v24_home_summary(p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
 today date := (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date;
 month_text text := to_char((statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date,'YYYY-MM');
 first_day date := date_trunc('month',(statement_timestamp() AT TIME ZONE 'Asia/Seoul')::date)::date;
 next_day date;
 r jsonb; ev jsonb;
 roster jsonb := NULL; edu jsonb := NULL; perf jsonb; health jsonb; sched jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.she_v24_accounts WHERE id=p_actor AND status='approved' AND (role='super_admin' OR NOT EXISTS(SELECT 1 FROM public.she_settings WHERE maintenance_mode IS TRUE))) THEN
  RETURN jsonb_build_object('code',403);
 END IF;
 next_day := (first_day + interval '1 month')::date;

 SELECT items INTO r FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT items INTO ev FROM public.hanyang_safety_store WHERE id='main_v1_edu_schedule';
 IF jsonb_typeof(ev)<>'array' OR ev IS NULL THEN ev := NULL; END IF;

 WITH e AS (
  SELECT x, ord FROM jsonb_array_elements(coalesce(ev,'[]'::jsonb)) WITH ORDINALITY t(x,ord)
  WHERE jsonb_typeof(x)='object' AND x->>'date'=to_char(today,'YYYY-MM-DD') AND coalesce(x->>'status','')<>'cancelled'
 )
 SELECT jsonb_build_object(
  'today', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'time', left(coalesce(x->>'startTime',''),5),
      'title', left(coalesce(nullif(btrim(x->>'title'),''),'교육'),60),
      'count', CASE WHEN jsonb_typeof(x->'attendeeKeys')='array' THEN jsonb_array_length(x->'attendeeKeys') ELSE 0 END)
     ORDER BY coalesce(x->>'startTime',''), ord) FROM (SELECT * FROM e ORDER BY coalesce(x->>'startTime',''), ord LIMIT 8) z),'[]'::jsonb),
  'today_count', (SELECT count(DISTINCT k) FROM e CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(x->'attendeeKeys')='array' THEN x->'attendeeKeys' ELSE '[]'::jsonb END) k
                  WHERE coalesce(x->>'kind','education')='education'),
  'today_sessions', (SELECT count(*) FROM e WHERE coalesce(x->>'kind','education')='education'))
 INTO sched;

 IF jsonb_typeof(r)='array' THEN
  WITH projected AS MATERIALIZED (
   SELECT ord, btrim(coalesce(x->>'name',''))<>'' AS named,
          coalesce(public.she_perf_worker_key(x),'legacy:'||(ord-1)::text) AS k,
          coalesce(btrim(x->>'company'),'') AS company,
          btrim(coalesce(x->>'resignDate','')) AS resigned,
          regexp_replace(normalize(coalesce(x->>'job',''),NFKC),'[[:space:] ​-‍⁠﻿]','','g') AS job,
          x
   FROM jsonb_array_elements(r) WITH ORDINALITY t(x,ord)
   WHERE jsonb_typeof(x)='object'
  ), workers AS (
   SELECT DISTINCT ON(k) k, company, resigned, job, x FROM projected WHERE named ORDER BY k, ord
  ), active AS MATERIALIZED (SELECT * FROM workers WHERE resigned=''),
  regular AS (
   SELECT DISTINCT key FROM jsonb_array_elements(coalesce(ev,'[]'::jsonb)) e
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e->'confirmedKeys')='array' THEN e->'confirmedKeys' ELSE '[]'::jsonb END) key
   WHERE coalesce(e->>'kind','education')='education' AND e->>'category'='regular' AND e->>'status'='completed'
     AND coalesce(e->>'confirmedAt','')<>'' AND left(e->>'date',7)=month_text
  ), not_regular AS (
   SELECT a.company FROM active a WHERE NOT EXISTS (SELECT 1 FROM regular g WHERE g.key=a.k)
  ), courses(ckey, label, pos) AS (
   VALUES ('eduCommon','공통교육',1),('edu13ho','13호(운반)',2),('edu38ho','38호(화재)',3),('edu4ho','4호',4),
          ('edu35ho','35호',5),('eduClosed','밀폐',6),('edu2ho','2호(용접)',7),('eduCrane','크레인',8)
  ), raw AS (
   SELECT a.k, c.label, c.pos, btrim(coalesce(a.x->>c.ckey,'')) AS v
   FROM active a CROSS JOIN courses c
   WHERE NOT (c.ckey='eduCrane' AND a.job='용접공')
  ), parsed AS (
   SELECT k, label, pos,
          (regexp_match(v,'(?:^|[^0-9A-Za-z_])([0-9]{4}-[0-9]{2}-[0-9]{2})(?:$|[^0-9A-Za-z_])'))[1] AS d,
          coalesce(((regexp_match(v,'(?:^|[[:space:]])([0-9]+(?:[.][0-9]+)?)[[:space:]]*h\y','i'))[1])::numeric,0) AS hours
   FROM raw WHERE v<>''
  ), due AS (
   SELECT k, label, pos, (CASE WHEN pg_input_is_valid(d,'date') THEN d::date END + interval '2 months')::date AS due_on
   FROM parsed WHERE d IS NOT NULL AND hours<8 AND pg_input_is_valid(d,'date')
  ), soon AS (
   SELECT k, label, pos, due_on - today AS days FROM due WHERE due_on>today AND due_on<=today+7
  )
  SELECT
   jsonb_build_object('active',(SELECT count(*) FROM active),'total',(SELECT count(*) FROM workers)),
   jsonb_build_object(
    'regular_available', ev IS NOT NULL,
    'regular_incomplete', CASE WHEN ev IS NULL THEN NULL ELSE (SELECT count(*) FROM not_regular) END,
    'regular_companies', CASE WHEN ev IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('company',company,'count',n) ORDER BY n DESC, company)
        FROM (SELECT nullif(company,'') company, count(*) n FROM not_regular GROUP BY 1 ORDER BY 2 DESC, 1 NULLS LAST LIMIT 4) z),'[]'::jsonb) END,
    'expiring_count',(SELECT count(DISTINCT k) FROM soon),
    'expiring',coalesce((SELECT jsonb_agg(jsonb_build_object('course',label,'days',days,'count',n) ORDER BY days, pos)
        FROM (SELECT label, pos, min(days) days, count(DISTINCT k) n FROM soon GROUP BY label, pos ORDER BY 3, 2 LIMIT 4) z),'[]'::jsonb))
  INTO roster, edu;
 END IF;

 edu := coalesce(edu, jsonb_build_object('regular_available',false,'regular_incomplete',NULL,'regular_companies','[]'::jsonb,'expiring_count',NULL,'expiring','[]'::jsonb)) || sched;

 SELECT jsonb_build_object('month_accidents',count(*)) INTO perf
 FROM public.she_v24_accidents WHERE deleted_at IS NULL AND occurred_on>=first_day AND occurred_on<next_day;

 SELECT jsonb_build_object(
   'active_cases',(SELECT count(DISTINCT worker_uid) FROM public.she_v24_health_followup_cases WHERE status NOT IN ('entered','closed')),
   'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('label',s.label,'count',g.n) ORDER BY s.pos)
      FROM (VALUES ('hold','입사 보류',1),('retest','재검진·재측정',2),('results','결과 대기',3),('cleared','입사 가능 확인',4)) s(status,label,pos)
      JOIN (SELECT status, count(DISTINCT worker_uid) n FROM public.she_v24_health_followup_cases GROUP BY status) g ON g.status=s.status),'[]'::jsonb))
 INTO health;

 RETURN jsonb_build_object('code',200,'as_of',to_char(today,'YYYY-MM-DD'),
   'generated_at',to_char(statement_timestamp() AT TIME ZONE 'Asia/Seoul','HH24:MI'),
   'roster',roster,'education',edu,'performance',perf,'health',health);
END $function$
;
-- ##SECTION
alter table public.she_v24_accident_actions add constraint she_v24_accident_actions_request_id_key UNIQUE (request_id);
alter table public.she_v24_accidents add constraint she_v24_accidents_request_id_key UNIQUE (request_id);
alter table public.she_v24_accounts add constraint she_v24_accounts_login_id_key UNIQUE (login_id);
alter table public.she_v24_nc_change_log add constraint she_v24_nc_change_log_deleted_request_id_key UNIQUE (deleted_request_id);
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_request_id_key UNIQUE (request_id);
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_management_no_key UNIQUE (management_no);
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_month_key_month_seq_key UNIQUE (month_key, month_seq);
alter table public.she_v24_penalties add constraint she_v24_penalties_request_id_key UNIQUE (request_id);
alter table public.she_v24_penalties add constraint she_v24_penalties_source_id_key UNIQUE (source_id);
alter table public.she_v24_sessions add constraint she_v24_sessions_refresh_hash_key UNIQUE (refresh_hash);
alter table public.she_v24_site_standards add constraint she_v24_site_standards_printed_page_key UNIQUE (printed_page);
alter table public.she_v24_site_standards add constraint she_v24_site_standards_pdf_page_key UNIQUE (pdf_page);
alter table she_edu_history_v1.attendance add constraint attendance_pkey PRIMARY KEY (event_id, worker_key);
alter table she_edu_history_v1.events add constraint events_pkey PRIMARY KEY (event_id);
alter table public.hanyang_safety_store add constraint hanyang_safety_store_pkey PRIMARY KEY (id);
alter table she_realtime_private.probe_limits add constraint probe_limits_pkey PRIMARY KEY (session_id);
alter table she_permission_v2.qa_runs add constraint qa_runs_pkey PRIMARY KEY (run_id);
alter table she_permission_v2.release_state add constraint release_state_pkey PRIMARY KEY (module_id);
alter table public.she_profiles add constraint she_profiles_pkey PRIMARY KEY (user_id);
alter table public.she_settings add constraint she_settings_pkey PRIMARY KEY (singleton);
alter table public.she_v24_accident_actions add constraint she_v24_accident_actions_pkey PRIMARY KEY (id);
alter table public.she_v24_accidents add constraint she_v24_accidents_pkey PRIMARY KEY (id);
alter table public.she_v24_account_deletion_log add constraint she_v24_account_deletion_log_pkey PRIMARY KEY (id);
alter table public.she_v24_accounts add constraint she_v24_accounts_pkey PRIMARY KEY (id);
alter table public.she_v24_community_comments add constraint she_v24_community_comments_pkey PRIMARY KEY (id);
alter table public.she_v24_community_posts add constraint she_v24_community_posts_pkey PRIMARY KEY (id);
alter table public.she_v24_demo_cleanup_backups add constraint she_v24_demo_cleanup_backups_pkey PRIMARY KEY (backup_id);
alter table public.she_v24_health_followup_actions add constraint she_v24_health_followup_actions_pkey PRIMARY KEY (id);
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_pkey PRIMARY KEY (id);
alter table public.she_v24_library_notices add constraint she_v24_library_notices_pkey PRIMARY KEY (id);
alter table public.she_v24_login_throttle add constraint she_v24_login_throttle_pkey PRIMARY KEY (bucket_key, window_start);
alter table public.she_v24_mobile_export_incidents add constraint she_v24_mobile_export_incidents_pkey PRIMARY KEY (id);
alter table public.she_v24_nc_change_log add constraint she_v24_nc_change_log_pkey PRIMARY KEY (event_id);
alter table public.she_v24_nc_month_counter add constraint she_v24_nc_month_counter_pkey PRIMARY KEY (month_key);
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_pkey PRIMARY KEY (id);
alter table public.she_v24_onepage_history add constraint she_v24_onepage_history_pkey PRIMARY KEY (revision_id);
alter table public.she_v24_onepage_photos add constraint she_v24_onepage_photos_pkey PRIMARY KEY (id);
alter table public.she_v24_onepage_state add constraint she_v24_onepage_state_pkey PRIMARY KEY (id);
alter table public.she_v24_penalties add constraint she_v24_penalties_pkey PRIMARY KEY (id);
alter table public.she_v24_penalty_audit add constraint she_v24_penalty_audit_pkey PRIMARY KEY (id);
alter table public.she_v24_penalty_holds add constraint she_v24_penalty_holds_pkey PRIMARY KEY (worker_key);
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_pkey PRIMARY KEY (id);
alter table public.she_v24_risk_cleanup_backups add constraint she_v24_risk_cleanup_backups_pkey PRIMARY KEY (id);
alter table public.she_v24_roster_delta_parts add constraint she_v24_roster_delta_parts_pkey PRIMARY KEY (actor_id, part_index);
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_pkey PRIMARY KEY (actor_id, upload_id, part_index);
alter table public.she_v24_security_events add constraint she_v24_security_events_pkey PRIMARY KEY (id);
alter table public.she_v24_sessions add constraint she_v24_sessions_pkey PRIMARY KEY (id);
alter table public.she_v24_signup_config add constraint she_v24_signup_config_pkey PRIMARY KEY (id);
alter table public.she_v24_signup_throttle add constraint she_v24_signup_throttle_pkey PRIMARY KEY (window_start);
alter table public.she_v24_site_standards add constraint she_v24_site_standards_pkey PRIMARY KEY (document_no);
alter table public.she_v24_store_history add constraint she_v24_store_history_pkey PRIMARY KEY (history_id);
alter table she_edu_form_private.special_form add constraint special_form_pkey PRIMARY KEY (id);
alter table she_realtime_private.sync_watch add constraint sync_watch_pkey PRIMARY KEY (session_id, scope);
alter table she_edu_history_v1.attendance add constraint attendance_event_id_fkey FOREIGN KEY (event_id) REFERENCES she_edu_history_v1.events(event_id) ON DELETE CASCADE;
alter table she_realtime_private.probe_limits add constraint probe_limits_session_id_fkey FOREIGN KEY (session_id) REFERENCES she_v24_sessions(id) ON DELETE CASCADE;
alter table public.she_profiles add constraint she_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.she_v24_accident_actions add constraint she_v24_accident_actions_accident_id_fkey FOREIGN KEY (accident_id) REFERENCES she_v24_accidents(id);
alter table public.she_v24_community_comments add constraint she_v24_community_comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES she_v24_community_posts(id) ON DELETE CASCADE;
alter table public.she_v24_health_followup_actions add constraint she_v24_health_followup_actions_case_id_fkey FOREIGN KEY (case_id) REFERENCES she_v24_health_followup_cases(id);
alter table public.she_v24_mobile_export_incidents add constraint she_v24_mobile_export_incidents_session_id_fkey FOREIGN KEY (session_id) REFERENCES she_v24_sessions(id) ON DELETE SET NULL;
alter table public.she_v24_mobile_export_incidents add constraint she_v24_mobile_export_incidents_account_id_fkey FOREIGN KEY (account_id) REFERENCES she_v24_accounts(id) ON DELETE CASCADE;
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_month_key_fkey FOREIGN KEY (month_key) REFERENCES she_v24_nc_month_counter(month_key);
alter table public.she_v24_sessions add constraint she_v24_sessions_account_id_fkey FOREIGN KEY (account_id) REFERENCES she_v24_accounts(id) ON DELETE CASCADE;
alter table she_realtime_private.sync_watch add constraint sync_watch_session_id_fkey FOREIGN KEY (session_id) REFERENCES she_v24_sessions(id) ON DELETE CASCADE;
alter table she_edu_history_v1.attendance add constraint attendance_outcome_check CHECK ((outcome = ANY (ARRAY['attended'::text, 'partial'::text, 'absent'::text, 'cancelled'::text, 'postponed'::text, 'unknown'::text])));
alter table she_realtime_private.probe_limits add constraint probe_limits_attempts_check CHECK (((attempts >= 1) AND (attempts <= 8)));
alter table public.she_profiles add constraint she_profiles_role_v23_check CHECK ((role = ANY (ARRAY['super_admin'::text, 'admin'::text, 'viewer_admin'::text, 'worker'::text])));
alter table public.she_profiles add constraint she_profiles_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'blocked'::text])));
alter table public.she_profiles add constraint she_profiles_display_name_check CHECK (((char_length(btrim(display_name)) >= 1) AND (char_length(btrim(display_name)) <= 80)));
alter table public.she_profiles add constraint she_permissions_object CHECK ((jsonb_typeof(permissions) = 'object'::text));
alter table public.she_settings add constraint she_settings_singleton_check CHECK (singleton);
alter table public.she_v24_accident_actions add constraint she_v24_accident_actions_status_check CHECK ((status = ANY (ARRAY['registered'::text, 'action'::text, 'tracking'::text, 'closed'::text, 'corrected'::text, 'deleted'::text])));
alter table public.she_v24_accident_actions add constraint she_v24_accident_actions_note_check CHECK (((length(note) >= 1) AND (length(note) <= 5000)));
alter table public.she_v24_accidents add constraint she_v24_accidents_circumstance_check CHECK (((length(circumstance) >= 1) AND (length(circumstance) <= 5000)));
alter table public.she_v24_accidents add constraint she_v24_accidents_accident_type_check CHECK (((length(accident_type) >= 1) AND (length(accident_type) <= 80)));
alter table public.she_v24_accidents add constraint she_v24_accidents_check CHECK ((((status = 'closed'::text) AND (next_action IS NULL)) OR ((status <> 'closed'::text) AND (next_action IS NOT NULL))));
alter table public.she_v24_accidents add constraint she_v24_accidents_status_check CHECK ((status = ANY (ARRAY['registered'::text, 'action'::text, 'tracking'::text, 'closed'::text])));
alter table public.she_v24_accounts add constraint she_v24_accounts_pwd_iterations_check CHECK ((pwd_iterations >= 310000));
alter table public.she_v24_accounts add constraint she_v24_accounts_display_name_check CHECK (((length(TRIM(BOTH FROM display_name)) >= 1) AND (length(TRIM(BOTH FROM display_name)) <= 100)));
alter table public.she_v24_accounts add constraint she_v24_accounts_job_rank_check CHECK ((job_rank = ANY (ARRAY['선임'::text, '책임'::text, '수석'::text])));
alter table public.she_v24_accounts add constraint she_v24_accounts_login_id_check CHECK ((login_id ~ '^[a-z0-9][a-z0-9._-]{3,31}$'::text));
alter table public.she_v24_accounts add constraint she_v24_accounts_permissions_check CHECK ((jsonb_typeof(permissions) = 'object'::text));
alter table public.she_v24_accounts add constraint she_v24_accounts_role_check CHECK ((role = ANY (ARRAY['super_admin'::text, 'admin'::text, 'viewer_admin'::text, 'worker'::text])));
alter table public.she_v24_accounts add constraint she_v24_accounts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'blocked'::text, 'rejected'::text])));
alter table public.she_v24_community_comments add constraint she_v24_community_comments_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_board_check CHECK ((board = ANY (ARRAY['suggestions'::text, 'communication'::text, 'announcements'::text])));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_check CHECK ((((board = 'suggestions'::text) AND (category = ANY (ARRAY['안전·보건 개선'::text, '업무 개선'::text, '시스템 개선'::text, '기타'::text]))) OR ((board = 'communication'::text) AND (category = ANY (ARRAY['정보 공유'::text, '질문'::text, '업무 소통'::text, '기타'::text]))) OR ((board = 'announcements'::text) AND (category = '공지사항'::text))));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 150)));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 10000)));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_status_check CHECK ((status = ANY (ARRAY['received'::text, 'review'::text, 'done'::text])));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_official_reply_check CHECK ((char_length(official_reply) <= 10000));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_views_check CHECK ((views >= 0));
alter table public.she_v24_community_posts add constraint she_v24_community_posts_version_check CHECK ((version > 0));
alter table public.she_v24_health_followup_actions add constraint she_v24_health_followup_actions_status_check CHECK ((status = ANY (ARRAY['hold'::text, 'retest'::text, 'results'::text, 'cleared'::text, 'entered'::text, 'closed'::text])));
alter table public.she_v24_health_followup_actions add constraint she_v24_health_followup_actions_note_check CHECK ((length(note) <= 1000));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_status_check CHECK ((status = ANY (ARRAY['hold'::text, 'retest'::text, 'results'::text, 'cleared'::text, 'entered'::text, 'closed'::text])));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_worker_no_check CHECK ((length(worker_no) <= 32));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_worker_name_check CHECK (((length(worker_name) >= 1) AND (length(worker_name) <= 120)));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_worker_uid_check CHECK (((length(worker_uid) >= 1) AND (length(worker_uid) <= 100)));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_check CHECK (((status = ANY (ARRAY['entered'::text, 'closed'::text])) = (closed_on IS NOT NULL)));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_company_check CHECK ((length(company) <= 150));
alter table public.she_v24_health_followup_cases add constraint she_v24_health_followup_cases_reason_check CHECK ((reason = ANY (ARRAY['bp'::text, 'retest'::text, 'doctor'::text, 'treatment'::text, 'result'::text, 'other'::text])));
alter table public.she_v24_library_notices add constraint she_v24_library_notices_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)));
alter table public.she_v24_library_notices add constraint she_v24_library_notices_file_size_check CHECK (((file_size >= 1) AND (file_size <= 20971520)));
alter table public.she_v24_library_notices add constraint she_v24_library_notices_file_name_check CHECK (((char_length(file_name) >= 1) AND (char_length(file_name) <= 250)));
alter table public.she_v24_library_notices add constraint she_v24_library_notices_status_check CHECK ((status = ANY (ARRAY['uploading'::text, 'ready'::text, 'deleting'::text, 'failed'::text])));
alter table public.she_v24_login_throttle add constraint she_v24_login_throttle_attempts_check CHECK ((attempts >= 0));
alter table public.she_v24_mobile_export_incidents add constraint she_v24_mobile_export_incidents_export_key_check CHECK ((export_key = ANY (ARRAY['risk_template_excel'::text, 'roster_excel'::text, 'roster_audit_csv'::text, 'education_match_csv'::text, 'iris_match_csv'::text, 'education_batch_csv'::text, 'education_report_csv'::text, 'education_generic_csv'::text, 'health_excel'::text, 'onepage_excel'::text])));
alter table public.she_v24_nc_change_log add constraint she_v24_nc_change_log_event_type_check CHECK ((event_type = ANY (ARRAY['update'::text, 'delete'::text, 'renumber'::text])));
alter table public.she_v24_nc_month_counter add constraint she_v24_nc_month_counter_last_seq_check CHECK ((last_seq > 0));
alter table public.she_v24_nc_month_counter add constraint she_v24_nc_month_counter_month_key_check CHECK ((month_key ~ '^[0-9]{6}$'::text));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_trade_check CHECK (((char_length(btrim(trade)) >= 1) AND (char_length(btrim(trade)) <= 100)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_month_seq_check CHECK ((month_seq > 0));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_company_check CHECK (((char_length(btrim(company)) >= 1) AND (char_length(btrim(company)) <= 100)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_location_check CHECK ((char_length(location) <= 200));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_work_name_check CHECK ((char_length(work_name) <= 200));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_team_leader_check CHECK ((char_length(team_leader) <= 100));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_violator_check CHECK (((char_length(btrim(violator)) >= 1) AND (char_length(btrim(violator)) <= 100)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_detector_check CHECK (((char_length(btrim(detector)) >= 1) AND (char_length(btrim(detector)) <= 100)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_detector_org_check CHECK ((detector_org = ANY (ARRAY['시공사'::text, '한양'::text, '생명지킴이'::text])));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_content_check CHECK (((char_length(btrim(content)) >= 1) AND (char_length(btrim(content)) <= 5000)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_corrective_action_check CHECK ((char_length(corrective_action) <= 5000));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_penalty_check CHECK ((penalty = ANY (ARRAY['none'::text, '1OUT'::text, '2OUT'::text])));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_check CHECK ((month_key = to_char((registered_date)::timestamp with time zone, 'YYYYMM'::text)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_check1 CHECK ((management_no = ((to_char((registered_date)::timestamp with time zone, 'YYYYMMDD'::text) || '-'::text) ||
CASE
    WHEN (month_seq < 10) THEN ('0'::text || (month_seq)::text)
    ELSE (month_seq)::text
END)));
alter table public.she_v24_nonconformities add constraint she_v24_nonconformities_category_check CHECK ((category = ANY (ARRAY['유해화학물질 노출/접촉/중독'::text, '질식'::text, '개인질환'::text, '폭파/파열'::text, '협착/감김'::text, '추락/떨어짐'::text, '충돌/부딪힘'::text, '낙하/맞음'::text, '베임/찔림/절단'::text, '화재'::text, '감전'::text, '붕괴/도괴'::text, '깔림/뒤집힘'::text, '소음/분진/유해광선'::text, '서류'::text, '근골격계질환'::text, '기타'::text, '개인보호구'::text, '고소작업'::text, '화기작업'::text, '전기작업'::text, '중량물 취급'::text, '작업절차 미준수'::text, '정리정돈'::text, '안전시설물'::text])));
alter table public.she_v24_onepage_photos add constraint she_v24_onepage_photos_row_id_check CHECK (((length(row_id) >= 1) AND (length(row_id) <= 100)));
alter table public.she_v24_onepage_photos add constraint she_v24_onepage_photos_mime_type_check CHECK ((mime_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text])));
alter table public.she_v24_onepage_photos add constraint she_v24_onepage_photos_id_check CHECK (((length(id) >= 1) AND (length(id) <= 100)));
alter table public.she_v24_onepage_state add constraint she_v24_onepage_state_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text));
alter table public.she_v24_onepage_state add constraint she_v24_onepage_state_id_check CHECK ((id = 'main'::text));
alter table public.she_v24_penalties add constraint she_v24_penalties_check CHECK (((request_id IS NOT NULL) OR (source_id IS NOT NULL)));
alter table public.she_v24_penalties add constraint she_v24_penalties_level_check CHECK ((level = ANY (ARRAY['1OUT'::text, '2OUT'::text])));
alter table public.she_v24_penalties add constraint she_v24_penalties_reason_check CHECK (((length(reason) >= 1) AND (length(reason) <= 5000)));
alter table public.she_v24_penalty_audit add constraint she_v24_penalty_audit_event_type_check CHECK ((event_type = ANY (ARRAY['hold'::text, 'release'::text, 'archive'::text, 'correction'::text, 'source_cancelled'::text])));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_preview_size_check CHECK (((preview_size >= 1) AND (preview_size <= 20971520)));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_status_check CHECK ((status = ANY (ARRAY['uploading'::text, 'ready'::text, 'deleting'::text, 'failed'::text])));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_company_check CHECK ((char_length(company) <= 150));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_original_size_check CHECK (((original_size >= 1) AND (original_size <= 20971520)));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_category_check CHECK (((char_length(category) >= 1) AND (char_length(category) <= 80)));
alter table public.she_v24_recurrence_documents add constraint she_v24_recurrence_documents_original_name_check CHECK (((char_length(original_name) >= 1) AND (char_length(original_name) <= 250)));
alter table public.she_v24_roster_delta_parts add constraint she_v24_roster_delta_parts_check CHECK ((((part_count >= 1) AND (part_count <= 64)) AND (part_index >= 0) AND (part_index < part_count)));
alter table public.she_v24_roster_delta_parts add constraint she_v24_roster_delta_parts_check1 CHECK ((((op_bytes >= 1) AND (op_bytes <= 1400000)) AND ((op_count >= 1) AND (op_count <= 2000))));
alter table public.she_v24_roster_delta_parts add constraint she_v24_roster_delta_parts_session_hash_check CHECK ((session_hash ~ '^[a-f0-9]{64}$'::text));
alter table public.she_v24_roster_delta_parts add constraint she_v24_roster_delta_parts_ops_check CHECK (((jsonb_typeof(ops) = 'array'::text) AND ((jsonb_array_length(ops) >= 1) AND (jsonb_array_length(ops) <= 2000))));
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_items_check CHECK (((jsonb_typeof(items) = 'array'::text) AND (jsonb_array_length(items) <= 350)));
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_import_mode_check CHECK ((import_mode = ANY (ARRAY['replace'::text, 'append'::text, 'new'::text, 'snapshot'::text])));
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_part_count_check CHECK (((part_count >= 1) AND (part_count <= 100)));
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_document_check CHECK ((jsonb_typeof(document) = 'object'::text));
alter table public.she_v24_safety_import_parts add constraint she_v24_safety_import_parts_part_index_check CHECK (((part_index >= 0) AND (part_index <= 99)));
alter table public.she_v24_security_events add constraint she_v24_security_events_event_type_check CHECK ((event_type = ANY (ARRAY['permission_change'::text, 'permission_change_burst'::text, 'sensitive_read_burst'::text, 'permission_denied_burst'::text, 'duplicate_login_replaced'::text])));
alter table public.she_v24_security_events add constraint she_v24_security_events_details_check CHECK (((jsonb_typeof(details) = 'object'::text) AND (octet_length((details)::text) <= 4096)));
alter table public.she_v24_security_events add constraint she_v24_security_events_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text])));
alter table public.she_v24_signup_config add constraint she_v24_signup_config_id_check CHECK ((id = 'main'::text));
alter table public.she_v24_signup_throttle add constraint she_v24_signup_throttle_attempts_check CHECK ((attempts >= 0));
alter table public.she_v24_site_standards add constraint she_v24_site_standards_body_check CHECK ((char_length(body) > 0));
alter table public.she_v24_site_standards add constraint she_v24_site_standards_extracted_tables_check CHECK ((jsonb_typeof(extracted_tables) = 'array'::text));
alter table public.she_v24_site_standards add constraint she_v24_site_standards_pdf_page_check CHECK ((pdf_page > 0));
alter table public.she_v24_site_standards add constraint she_v24_site_standards_printed_page_check CHECK ((printed_page > 0));
alter table she_edu_form_private.special_form add constraint special_form_id_check CHECK ((id = 1));
alter table she_edu_form_private.special_form add constraint special_form_original_bytes_check CHECK (((octet_length(original_bytes) = 34984) AND (encode(sha256(original_bytes), 'hex'::text) = '95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc'::text)));
alter table she_realtime_private.sync_watch add constraint sync_watch_scope_check CHECK ((scope = ANY (ARRAY['safety'::text, 'roster'::text, 'education'::text, 'health_followup'::text])));
-- ##SECTION
CREATE INDEX she_v24_history_store_recent_idx ON public.she_v24_store_history USING btree (store_id, history_id DESC);
CREATE INDEX she_v24_health_followup_recent ON public.she_v24_health_followup_cases USING btree (updated_at DESC, id);
CREATE INDEX she_v24_safety_import_parts_created_idx ON public.she_v24_safety_import_parts USING btree (created_at);
CREATE INDEX she_v24_sessions_expiry_idx ON public.she_v24_sessions USING btree (expires_at);
CREATE INDEX community_comments_post_idx ON public.she_v24_community_comments USING btree (post_id, created_at, id) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX she_v24_one_super ON public.she_v24_accounts USING btree (role) WHERE (role = 'super_admin'::text);
CREATE INDEX she_perf_accident_worker ON public.she_v24_accidents USING btree (worker_key, occurred_on DESC) WHERE (deleted_at IS NULL);
CREATE INDEX edu_history_worker_course_date_idx ON she_edu_history_v1.attendance USING btree (worker_key, course_key, event_date DESC, event_id DESC);
CREATE INDEX she_v24_library_notices_date_idx ON public.she_v24_library_notices USING btree (notice_date DESC, created_at DESC);
CREATE INDEX she_v24_sec_events_created ON public.she_v24_security_events USING btree (created_at DESC, id DESC);
CREATE INDEX she_perf_penalty_active2 ON public.she_v24_penalties USING btree (worker_key, issued_on) WHERE ((level = '2OUT'::text) AND (archived_at IS NULL) AND (NOT source_cancelled));
CREATE INDEX community_posts_board_order_idx ON public.she_v24_community_posts USING btree (board, pinned DESC, created_at DESC, id) WHERE (deleted_at IS NULL);
CREATE INDEX she_v24_mobile_export_by_account ON public.she_v24_mobile_export_incidents USING btree (account_id, detected_at DESC);
CREATE INDEX she_v24_sec_events_actor_time ON public.she_v24_security_events USING btree (actor_id, created_at DESC);
CREATE UNIQUE INDEX she_v24_one_unrevoked_session ON public.she_v24_sessions USING btree (account_id) WHERE (revoked_at IS NULL);
CREATE INDEX she_v24_roster_delta_expiry_idx ON public.she_v24_roster_delta_parts USING btree (expires_at);
CREATE INDEX she_v24_health_followup_actions_case ON public.she_v24_health_followup_actions USING btree (case_id, id);
CREATE INDEX she_v24_recurrence_date_idx ON public.she_v24_recurrence_documents USING btree (incident_date DESC, created_at DESC);
CREATE INDEX she_v24_mobile_export_by_session ON public.she_v24_mobile_export_incidents USING btree (session_id);
CREATE INDEX she_perf_audit_worker ON public.she_v24_penalty_audit USING btree (worker_key, created_at DESC);
CREATE INDEX she_v24_nc_month_date_idx ON public.she_v24_nonconformities USING btree (month_key, month_seq DESC);
CREATE INDEX she_perf_action_case ON public.she_v24_accident_actions USING btree (accident_id, created_at DESC, id);
CREATE INDEX she_v24_sessions_presence_idx ON public.she_v24_sessions USING btree (last_presence_at, account_id) WHERE (revoked_at IS NULL);
CREATE INDEX she_perf_accident_date ON public.she_v24_accidents USING btree (occurred_on DESC, id) WHERE (deleted_at IS NULL);
CREATE INDEX she_v24_realtime_topic_active_idx ON public.she_v24_sessions USING btree (she_realtime_private.topic_for_hash(refresh_hash)) WHERE (revoked_at IS NULL);
CREATE INDEX she_perf_penalty_worker ON public.she_v24_penalties USING btree (worker_key, issued_on DESC, id) WHERE (archived_at IS NULL);
CREATE UNIQUE INDEX she_v24_health_followup_one_open ON public.she_v24_health_followup_cases USING btree (worker_uid) WHERE (closed_on IS NULL);
CREATE INDEX she_v24_sessions_account_idx ON public.she_v24_sessions USING btree (account_id);
-- ##SECTION
alter table public.she_v24_accidents enable row level security;
alter table public.she_v24_accident_actions enable row level security;
alter table public.she_v24_penalties enable row level security;
alter table public.she_v24_penalty_holds enable row level security;
alter table public.she_v24_penalty_audit enable row level security;
alter table public.she_v24_community_comments enable row level security;
alter table public.she_v24_community_posts enable row level security;
alter table public.she_v24_nc_month_counter enable row level security;
alter table public.she_v24_nonconformities enable row level security;
alter table public.she_v24_nc_change_log enable row level security;
alter table public.hanyang_safety_store enable row level security;
alter table public.she_profiles enable row level security;
alter table public.she_v24_accounts enable row level security;
alter table public.she_settings enable row level security;
alter table public.she_v24_recurrence_documents enable row level security;
alter table public.she_v24_account_deletion_log enable row level security;
alter table public.she_v24_demo_cleanup_backups enable row level security;
alter table public.she_v24_health_followup_actions enable row level security;
alter table public.she_v24_health_followup_cases enable row level security;
alter table public.she_v24_login_throttle enable row level security;
alter table public.she_v24_mobile_export_incidents enable row level security;
alter table public.she_v24_library_notices enable row level security;
alter table public.she_v24_onepage_history enable row level security;
alter table public.she_v24_roster_delta_parts enable row level security;
alter table public.she_v24_security_events enable row level security;
alter table public.she_v24_onepage_photos enable row level security;
alter table public.she_v24_onepage_state enable row level security;
alter table public.she_v24_risk_cleanup_backups enable row level security;
alter table public.she_v24_safety_import_parts enable row level security;
alter table public.she_v24_site_standards enable row level security;
alter table public.she_v24_sessions enable row level security;
alter table public.she_v24_signup_config enable row level security;
alter table public.she_v24_signup_throttle enable row level security;
alter table public.she_v24_store_history enable row level security;
alter table she_realtime_private.probe_limits enable row level security;
alter table she_realtime_private.sync_watch enable row level security;
alter table she_permission_v2.qa_runs enable row level security;
alter table she_permission_v2.release_state enable row level security;
alter table she_edu_history_v1.events enable row level security;
alter table she_edu_history_v1.attendance enable row level security;
alter table she_edu_form_private.special_form enable row level security;
-- ##SECTION
create policy she_v23_profiles_read on public.she_profiles as permissive for select to authenticated using (((user_id = auth.uid()) OR she_v24_can_access('admin'::text, false)));
create policy she_v23_settings_read on public.she_settings as permissive for select to authenticated using (she_v24_can_access('admin'::text, false));
create policy she_v23_settings_write on public.she_settings as permissive for all to authenticated using (she_v24_can_access('admin'::text, true)) with check (she_v24_can_access('admin'::text, true));
create policy she_v23_store_delete on public.hanyang_safety_store as permissive for delete to authenticated using (she_private.v23_can_store(id, true));
create policy she_v23_store_insert on public.hanyang_safety_store as permissive for insert to authenticated with check (she_private.v23_can_store(id, true));
create policy she_v23_store_select on public.hanyang_safety_store as permissive for select to authenticated using (she_private.v23_can_store(id, false));
create policy she_v23_store_update on public.hanyang_safety_store as permissive for update to authenticated using (she_private.v23_can_store(id, true)) with check (she_private.v23_can_store(id, true));
create policy she_v24_session_signal_receive on realtime.messages as permissive for select to anon using (((extension = 'broadcast'::text) AND (topic = ( SELECT realtime.topic() AS topic)) AND ( SELECT she_realtime_private.can_subscribe(realtime.topic()) AS can_subscribe)));
create policy she_v24_scoped_sync_receive on realtime.messages as permissive for select to anon using (((extension = 'broadcast'::text) AND (topic = ( SELECT realtime.topic() AS topic)) AND ( SELECT she_realtime_private.can_subscribe_sync(realtime.topic()) AS can_subscribe_sync)));
-- ##SECTION
CREATE TRIGGER she_v24_keep_attendance_details BEFORE UPDATE OF items ON public.hanyang_safety_store FOR EACH ROW WHEN ((old.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION she_v24_preserve_confirmed_attendance_details();
CREATE TRIGGER she_v24_guard_iris_completion BEFORE UPDATE OF items ON public.hanyang_safety_store FOR EACH ROW WHEN ((old.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION she_v24_guard_iris_completion();
CREATE TRIGGER she_perf_nc_before BEFORE INSERT OR UPDATE OF penalty, worker_key, company, violator ON public.she_v24_nonconformities FOR EACH ROW EXECUTE FUNCTION she_perf_nc_before();
CREATE TRIGGER she_perf_nc_sync AFTER INSERT OR DELETE OR UPDATE ON public.she_v24_nonconformities FOR EACH ROW EXECUTE FUNCTION she_perf_nc_sync();
CREATE TRIGGER she_edu_history_v1_insert AFTER INSERT ON public.hanyang_safety_store FOR EACH ROW WHEN ((new.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION she_edu_history_v1.source_changed();
CREATE TRIGGER she_edu_history_v1_update AFTER UPDATE OF items ON public.hanyang_safety_store FOR EACH ROW WHEN (((old.id = 'main_v1_edu_schedule'::text) AND (old.items IS DISTINCT FROM new.items))) EXECUTE FUNCTION she_edu_history_v1.source_changed();
CREATE TRIGGER she_edu_history_v1_delete AFTER DELETE ON public.hanyang_safety_store FOR EACH ROW WHEN ((old.id = 'main_v1_edu_schedule'::text)) EXECUTE FUNCTION she_edu_history_v1.source_changed();
-- ##SECTION
revoke all on public.she_v24_accidents from anon, authenticated, service_role; grant INSERT on public.she_v24_accidents to service_role; grant SELECT on public.she_v24_accidents to service_role; grant UPDATE on public.she_v24_accidents to service_role; grant DELETE on public.she_v24_accidents to service_role; grant TRUNCATE on public.she_v24_accidents to service_role; grant REFERENCES on public.she_v24_accidents to service_role; grant TRIGGER on public.she_v24_accidents to service_role; grant MAINTAIN on public.she_v24_accidents to service_role;
revoke all on public.she_v24_accident_actions from anon, authenticated, service_role; grant INSERT on public.she_v24_accident_actions to service_role; grant SELECT on public.she_v24_accident_actions to service_role; grant UPDATE on public.she_v24_accident_actions to service_role; grant DELETE on public.she_v24_accident_actions to service_role; grant TRUNCATE on public.she_v24_accident_actions to service_role; grant REFERENCES on public.she_v24_accident_actions to service_role; grant TRIGGER on public.she_v24_accident_actions to service_role; grant MAINTAIN on public.she_v24_accident_actions to service_role;
revoke all on public.she_v24_penalties from anon, authenticated, service_role; grant INSERT on public.she_v24_penalties to service_role; grant SELECT on public.she_v24_penalties to service_role; grant UPDATE on public.she_v24_penalties to service_role; grant DELETE on public.she_v24_penalties to service_role; grant TRUNCATE on public.she_v24_penalties to service_role; grant REFERENCES on public.she_v24_penalties to service_role; grant TRIGGER on public.she_v24_penalties to service_role; grant MAINTAIN on public.she_v24_penalties to service_role;
revoke all on public.she_v24_penalty_holds from anon, authenticated, service_role; grant INSERT on public.she_v24_penalty_holds to service_role; grant SELECT on public.she_v24_penalty_holds to service_role; grant UPDATE on public.she_v24_penalty_holds to service_role; grant DELETE on public.she_v24_penalty_holds to service_role; grant TRUNCATE on public.she_v24_penalty_holds to service_role; grant REFERENCES on public.she_v24_penalty_holds to service_role; grant TRIGGER on public.she_v24_penalty_holds to service_role; grant MAINTAIN on public.she_v24_penalty_holds to service_role;
revoke all on public.she_v24_penalty_audit from anon, authenticated, service_role; grant INSERT on public.she_v24_penalty_audit to service_role; grant SELECT on public.she_v24_penalty_audit to service_role; grant UPDATE on public.she_v24_penalty_audit to service_role; grant DELETE on public.she_v24_penalty_audit to service_role; grant TRUNCATE on public.she_v24_penalty_audit to service_role; grant REFERENCES on public.she_v24_penalty_audit to service_role; grant TRIGGER on public.she_v24_penalty_audit to service_role; grant MAINTAIN on public.she_v24_penalty_audit to service_role;
revoke all on she_realtime_private.probe_limits from anon, authenticated, service_role; grant INSERT on she_realtime_private.probe_limits to service_role; grant SELECT on she_realtime_private.probe_limits to service_role; grant UPDATE on she_realtime_private.probe_limits to service_role;
revoke all on she_realtime_private.sync_watch from anon, authenticated, service_role; grant INSERT on she_realtime_private.sync_watch to service_role; grant SELECT on she_realtime_private.sync_watch to service_role;
revoke all on public.she_v24_community_comments from anon, authenticated, service_role; grant INSERT on public.she_v24_community_comments to service_role; grant SELECT on public.she_v24_community_comments to service_role; grant UPDATE on public.she_v24_community_comments to service_role; grant DELETE on public.she_v24_community_comments to service_role; grant TRUNCATE on public.she_v24_community_comments to service_role; grant REFERENCES on public.she_v24_community_comments to service_role; grant TRIGGER on public.she_v24_community_comments to service_role; grant MAINTAIN on public.she_v24_community_comments to service_role;
revoke all on public.she_v24_community_posts from anon, authenticated, service_role; grant INSERT on public.she_v24_community_posts to service_role; grant SELECT on public.she_v24_community_posts to service_role; grant UPDATE on public.she_v24_community_posts to service_role; grant DELETE on public.she_v24_community_posts to service_role; grant TRUNCATE on public.she_v24_community_posts to service_role; grant REFERENCES on public.she_v24_community_posts to service_role; grant TRIGGER on public.she_v24_community_posts to service_role; grant MAINTAIN on public.she_v24_community_posts to service_role;
revoke all on public.she_v24_nc_month_counter from anon, authenticated, service_role; grant INSERT on public.she_v24_nc_month_counter to service_role; grant SELECT on public.she_v24_nc_month_counter to service_role; grant UPDATE on public.she_v24_nc_month_counter to service_role; grant DELETE on public.she_v24_nc_month_counter to service_role; grant TRUNCATE on public.she_v24_nc_month_counter to service_role; grant REFERENCES on public.she_v24_nc_month_counter to service_role; grant TRIGGER on public.she_v24_nc_month_counter to service_role; grant MAINTAIN on public.she_v24_nc_month_counter to service_role;
revoke all on public.she_v24_nonconformities from anon, authenticated, service_role; grant INSERT on public.she_v24_nonconformities to service_role; grant SELECT on public.she_v24_nonconformities to service_role; grant UPDATE on public.she_v24_nonconformities to service_role; grant DELETE on public.she_v24_nonconformities to service_role; grant TRUNCATE on public.she_v24_nonconformities to service_role; grant REFERENCES on public.she_v24_nonconformities to service_role; grant TRIGGER on public.she_v24_nonconformities to service_role; grant MAINTAIN on public.she_v24_nonconformities to service_role;
revoke all on public.she_v24_nc_change_log_event_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_nc_change_log_event_id_seq to anon; grant UPDATE on public.she_v24_nc_change_log_event_id_seq to anon; grant USAGE on public.she_v24_nc_change_log_event_id_seq to anon; grant SELECT on public.she_v24_nc_change_log_event_id_seq to authenticated; grant UPDATE on public.she_v24_nc_change_log_event_id_seq to authenticated; grant USAGE on public.she_v24_nc_change_log_event_id_seq to authenticated; grant SELECT on public.she_v24_nc_change_log_event_id_seq to service_role; grant UPDATE on public.she_v24_nc_change_log_event_id_seq to service_role; grant USAGE on public.she_v24_nc_change_log_event_id_seq to service_role;
revoke all on public.she_v24_nc_change_log from anon, authenticated, service_role; grant INSERT on public.she_v24_nc_change_log to service_role; grant SELECT on public.she_v24_nc_change_log to service_role; grant UPDATE on public.she_v24_nc_change_log to service_role; grant DELETE on public.she_v24_nc_change_log to service_role; grant TRUNCATE on public.she_v24_nc_change_log to service_role; grant REFERENCES on public.she_v24_nc_change_log to service_role; grant TRIGGER on public.she_v24_nc_change_log to service_role; grant MAINTAIN on public.she_v24_nc_change_log to service_role;
revoke all on public.hanyang_safety_store from anon, authenticated, service_role; grant INSERT on public.hanyang_safety_store to service_role; grant SELECT on public.hanyang_safety_store to service_role; grant UPDATE on public.hanyang_safety_store to service_role; grant DELETE on public.hanyang_safety_store to service_role; grant TRUNCATE on public.hanyang_safety_store to service_role; grant REFERENCES on public.hanyang_safety_store to service_role; grant TRIGGER on public.hanyang_safety_store to service_role; grant MAINTAIN on public.hanyang_safety_store to service_role;
revoke all on public.she_profiles from anon, authenticated, service_role; grant INSERT on public.she_profiles to service_role; grant SELECT on public.she_profiles to service_role; grant UPDATE on public.she_profiles to service_role; grant DELETE on public.she_profiles to service_role; grant TRUNCATE on public.she_profiles to service_role; grant REFERENCES on public.she_profiles to service_role; grant TRIGGER on public.she_profiles to service_role; grant MAINTAIN on public.she_profiles to service_role;
revoke all on public.she_v24_accounts from anon, authenticated, service_role; grant INSERT on public.she_v24_accounts to service_role; grant SELECT on public.she_v24_accounts to service_role; grant UPDATE on public.she_v24_accounts to service_role; grant DELETE on public.she_v24_accounts to service_role; grant TRUNCATE on public.she_v24_accounts to service_role; grant REFERENCES on public.she_v24_accounts to service_role; grant TRIGGER on public.she_v24_accounts to service_role; grant MAINTAIN on public.she_v24_accounts to service_role;
revoke all on public.she_settings from anon, authenticated, service_role; grant INSERT on public.she_settings to service_role; grant SELECT on public.she_settings to service_role; grant UPDATE on public.she_settings to service_role; grant DELETE on public.she_settings to service_role; grant TRUNCATE on public.she_settings to service_role; grant REFERENCES on public.she_settings to service_role; grant TRIGGER on public.she_settings to service_role; grant MAINTAIN on public.she_settings to service_role;
revoke all on public.she_v24_recurrence_documents from anon, authenticated, service_role; grant INSERT on public.she_v24_recurrence_documents to service_role; grant SELECT on public.she_v24_recurrence_documents to service_role; grant UPDATE on public.she_v24_recurrence_documents to service_role; grant DELETE on public.she_v24_recurrence_documents to service_role; grant TRUNCATE on public.she_v24_recurrence_documents to service_role; grant REFERENCES on public.she_v24_recurrence_documents to service_role; grant TRIGGER on public.she_v24_recurrence_documents to service_role; grant MAINTAIN on public.she_v24_recurrence_documents to service_role;
revoke all on public.she_v24_account_deletion_log from anon, authenticated, service_role; grant INSERT on public.she_v24_account_deletion_log to service_role; grant SELECT on public.she_v24_account_deletion_log to service_role; grant UPDATE on public.she_v24_account_deletion_log to service_role; grant DELETE on public.she_v24_account_deletion_log to service_role; grant TRUNCATE on public.she_v24_account_deletion_log to service_role; grant REFERENCES on public.she_v24_account_deletion_log to service_role; grant TRIGGER on public.she_v24_account_deletion_log to service_role; grant MAINTAIN on public.she_v24_account_deletion_log to service_role;
revoke all on public.she_v24_account_deletion_log_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_account_deletion_log_id_seq to service_role; grant UPDATE on public.she_v24_account_deletion_log_id_seq to service_role; grant USAGE on public.she_v24_account_deletion_log_id_seq to service_role;
revoke all on public.she_v24_demo_cleanup_backups from anon, authenticated, service_role; grant INSERT on public.she_v24_demo_cleanup_backups to service_role; grant SELECT on public.she_v24_demo_cleanup_backups to service_role; grant UPDATE on public.she_v24_demo_cleanup_backups to service_role; grant DELETE on public.she_v24_demo_cleanup_backups to service_role; grant TRUNCATE on public.she_v24_demo_cleanup_backups to service_role; grant REFERENCES on public.she_v24_demo_cleanup_backups to service_role; grant TRIGGER on public.she_v24_demo_cleanup_backups to service_role; grant MAINTAIN on public.she_v24_demo_cleanup_backups to service_role;
revoke all on public.she_v24_demo_cleanup_backups_backup_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_demo_cleanup_backups_backup_id_seq to anon; grant UPDATE on public.she_v24_demo_cleanup_backups_backup_id_seq to anon; grant USAGE on public.she_v24_demo_cleanup_backups_backup_id_seq to anon; grant SELECT on public.she_v24_demo_cleanup_backups_backup_id_seq to authenticated; grant UPDATE on public.she_v24_demo_cleanup_backups_backup_id_seq to authenticated; grant USAGE on public.she_v24_demo_cleanup_backups_backup_id_seq to authenticated; grant SELECT on public.she_v24_demo_cleanup_backups_backup_id_seq to service_role; grant UPDATE on public.she_v24_demo_cleanup_backups_backup_id_seq to service_role; grant USAGE on public.she_v24_demo_cleanup_backups_backup_id_seq to service_role;
revoke all on public.she_v24_health_followup_actions from anon, authenticated, service_role; grant INSERT on public.she_v24_health_followup_actions to service_role; grant SELECT on public.she_v24_health_followup_actions to service_role; grant UPDATE on public.she_v24_health_followup_actions to service_role; grant DELETE on public.she_v24_health_followup_actions to service_role; grant TRUNCATE on public.she_v24_health_followup_actions to service_role; grant REFERENCES on public.she_v24_health_followup_actions to service_role; grant TRIGGER on public.she_v24_health_followup_actions to service_role; grant MAINTAIN on public.she_v24_health_followup_actions to service_role;
revoke all on public.she_v24_health_followup_actions_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_health_followup_actions_id_seq to anon; grant UPDATE on public.she_v24_health_followup_actions_id_seq to anon; grant USAGE on public.she_v24_health_followup_actions_id_seq to anon; grant SELECT on public.she_v24_health_followup_actions_id_seq to authenticated; grant UPDATE on public.she_v24_health_followup_actions_id_seq to authenticated; grant USAGE on public.she_v24_health_followup_actions_id_seq to authenticated; grant SELECT on public.she_v24_health_followup_actions_id_seq to service_role; grant UPDATE on public.she_v24_health_followup_actions_id_seq to service_role; grant USAGE on public.she_v24_health_followup_actions_id_seq to service_role;
revoke all on public.she_v24_health_followup_cases from anon, authenticated, service_role; grant INSERT on public.she_v24_health_followup_cases to service_role; grant SELECT on public.she_v24_health_followup_cases to service_role; grant UPDATE on public.she_v24_health_followup_cases to service_role; grant DELETE on public.she_v24_health_followup_cases to service_role; grant TRUNCATE on public.she_v24_health_followup_cases to service_role; grant REFERENCES on public.she_v24_health_followup_cases to service_role; grant TRIGGER on public.she_v24_health_followup_cases to service_role; grant MAINTAIN on public.she_v24_health_followup_cases to service_role;
revoke all on public.she_v24_login_throttle from anon, authenticated, service_role; grant INSERT on public.she_v24_login_throttle to service_role; grant SELECT on public.she_v24_login_throttle to service_role; grant UPDATE on public.she_v24_login_throttle to service_role; grant DELETE on public.she_v24_login_throttle to service_role; grant TRUNCATE on public.she_v24_login_throttle to service_role; grant REFERENCES on public.she_v24_login_throttle to service_role; grant TRIGGER on public.she_v24_login_throttle to service_role; grant MAINTAIN on public.she_v24_login_throttle to service_role;
revoke all on public.she_v24_mobile_export_incidents from anon, authenticated, service_role; grant INSERT on public.she_v24_mobile_export_incidents to service_role; grant SELECT on public.she_v24_mobile_export_incidents to service_role; grant UPDATE on public.she_v24_mobile_export_incidents to service_role; grant DELETE on public.she_v24_mobile_export_incidents to service_role; grant TRUNCATE on public.she_v24_mobile_export_incidents to service_role; grant REFERENCES on public.she_v24_mobile_export_incidents to service_role; grant TRIGGER on public.she_v24_mobile_export_incidents to service_role; grant MAINTAIN on public.she_v24_mobile_export_incidents to service_role;
revoke all on public.she_v24_library_notices from anon, authenticated, service_role; grant INSERT on public.she_v24_library_notices to service_role; grant SELECT on public.she_v24_library_notices to service_role; grant UPDATE on public.she_v24_library_notices to service_role; grant DELETE on public.she_v24_library_notices to service_role; grant TRUNCATE on public.she_v24_library_notices to service_role; grant REFERENCES on public.she_v24_library_notices to service_role; grant TRIGGER on public.she_v24_library_notices to service_role; grant MAINTAIN on public.she_v24_library_notices to service_role;
revoke all on public.she_v24_mobile_export_incidents_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_mobile_export_incidents_id_seq to anon; grant UPDATE on public.she_v24_mobile_export_incidents_id_seq to anon; grant USAGE on public.she_v24_mobile_export_incidents_id_seq to anon; grant SELECT on public.she_v24_mobile_export_incidents_id_seq to authenticated; grant UPDATE on public.she_v24_mobile_export_incidents_id_seq to authenticated; grant USAGE on public.she_v24_mobile_export_incidents_id_seq to authenticated; grant SELECT on public.she_v24_mobile_export_incidents_id_seq to service_role; grant UPDATE on public.she_v24_mobile_export_incidents_id_seq to service_role; grant USAGE on public.she_v24_mobile_export_incidents_id_seq to service_role;
revoke all on public.she_v24_onepage_history from anon, authenticated, service_role; grant INSERT on public.she_v24_onepage_history to service_role; grant SELECT on public.she_v24_onepage_history to service_role; grant UPDATE on public.she_v24_onepage_history to service_role; grant DELETE on public.she_v24_onepage_history to service_role; grant TRUNCATE on public.she_v24_onepage_history to service_role; grant REFERENCES on public.she_v24_onepage_history to service_role; grant TRIGGER on public.she_v24_onepage_history to service_role; grant MAINTAIN on public.she_v24_onepage_history to service_role;
revoke all on public.she_v24_onepage_history_revision_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_onepage_history_revision_id_seq to service_role; grant UPDATE on public.she_v24_onepage_history_revision_id_seq to service_role; grant USAGE on public.she_v24_onepage_history_revision_id_seq to service_role;
revoke all on public.she_v24_roster_delta_parts from anon, authenticated, service_role; grant INSERT on public.she_v24_roster_delta_parts to service_role; grant SELECT on public.she_v24_roster_delta_parts to service_role; grant UPDATE on public.she_v24_roster_delta_parts to service_role; grant DELETE on public.she_v24_roster_delta_parts to service_role; grant TRUNCATE on public.she_v24_roster_delta_parts to service_role; grant REFERENCES on public.she_v24_roster_delta_parts to service_role; grant TRIGGER on public.she_v24_roster_delta_parts to service_role; grant MAINTAIN on public.she_v24_roster_delta_parts to service_role;
revoke all on public.she_v24_security_events from anon, authenticated, service_role; grant INSERT on public.she_v24_security_events to service_role; grant SELECT on public.she_v24_security_events to service_role;
revoke all on public.she_v24_onepage_photos from anon, authenticated, service_role; grant INSERT on public.she_v24_onepage_photos to service_role; grant SELECT on public.she_v24_onepage_photos to service_role; grant UPDATE on public.she_v24_onepage_photos to service_role; grant DELETE on public.she_v24_onepage_photos to service_role; grant TRUNCATE on public.she_v24_onepage_photos to service_role; grant REFERENCES on public.she_v24_onepage_photos to service_role; grant TRIGGER on public.she_v24_onepage_photos to service_role; grant MAINTAIN on public.she_v24_onepage_photos to service_role;
revoke all on public.she_v24_onepage_state from anon, authenticated, service_role; grant INSERT on public.she_v24_onepage_state to service_role; grant SELECT on public.she_v24_onepage_state to service_role; grant UPDATE on public.she_v24_onepage_state to service_role; grant DELETE on public.she_v24_onepage_state to service_role; grant TRUNCATE on public.she_v24_onepage_state to service_role; grant REFERENCES on public.she_v24_onepage_state to service_role; grant TRIGGER on public.she_v24_onepage_state to service_role; grant MAINTAIN on public.she_v24_onepage_state to service_role;
revoke all on public.she_v24_risk_cleanup_backups from anon, authenticated, service_role; grant INSERT on public.she_v24_risk_cleanup_backups to service_role; grant SELECT on public.she_v24_risk_cleanup_backups to service_role; grant UPDATE on public.she_v24_risk_cleanup_backups to service_role; grant DELETE on public.she_v24_risk_cleanup_backups to service_role; grant TRUNCATE on public.she_v24_risk_cleanup_backups to service_role; grant REFERENCES on public.she_v24_risk_cleanup_backups to service_role; grant TRIGGER on public.she_v24_risk_cleanup_backups to service_role; grant MAINTAIN on public.she_v24_risk_cleanup_backups to service_role;
revoke all on public.she_v24_risk_cleanup_backups_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_risk_cleanup_backups_id_seq to anon; grant UPDATE on public.she_v24_risk_cleanup_backups_id_seq to anon; grant USAGE on public.she_v24_risk_cleanup_backups_id_seq to anon; grant SELECT on public.she_v24_risk_cleanup_backups_id_seq to authenticated; grant UPDATE on public.she_v24_risk_cleanup_backups_id_seq to authenticated; grant USAGE on public.she_v24_risk_cleanup_backups_id_seq to authenticated; grant SELECT on public.she_v24_risk_cleanup_backups_id_seq to service_role; grant UPDATE on public.she_v24_risk_cleanup_backups_id_seq to service_role; grant USAGE on public.she_v24_risk_cleanup_backups_id_seq to service_role;
revoke all on public.she_v24_safety_import_parts from anon, authenticated, service_role; grant INSERT on public.she_v24_safety_import_parts to service_role; grant SELECT on public.she_v24_safety_import_parts to service_role; grant UPDATE on public.she_v24_safety_import_parts to service_role; grant DELETE on public.she_v24_safety_import_parts to service_role; grant TRUNCATE on public.she_v24_safety_import_parts to service_role; grant REFERENCES on public.she_v24_safety_import_parts to service_role; grant TRIGGER on public.she_v24_safety_import_parts to service_role; grant MAINTAIN on public.she_v24_safety_import_parts to service_role;
revoke all on public.she_v24_site_standards from anon, authenticated, service_role; grant INSERT on public.she_v24_site_standards to service_role; grant SELECT on public.she_v24_site_standards to service_role; grant UPDATE on public.she_v24_site_standards to service_role; grant DELETE on public.she_v24_site_standards to service_role; grant TRUNCATE on public.she_v24_site_standards to service_role; grant REFERENCES on public.she_v24_site_standards to service_role; grant TRIGGER on public.she_v24_site_standards to service_role; grant MAINTAIN on public.she_v24_site_standards to service_role;
revoke all on public.she_v24_security_events_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_security_events_id_seq to anon; grant UPDATE on public.she_v24_security_events_id_seq to anon; grant USAGE on public.she_v24_security_events_id_seq to anon; grant SELECT on public.she_v24_security_events_id_seq to authenticated; grant UPDATE on public.she_v24_security_events_id_seq to authenticated; grant USAGE on public.she_v24_security_events_id_seq to authenticated; grant SELECT on public.she_v24_security_events_id_seq to service_role; grant UPDATE on public.she_v24_security_events_id_seq to service_role; grant USAGE on public.she_v24_security_events_id_seq to service_role;
revoke all on public.she_v24_sessions from anon, authenticated, service_role; grant INSERT on public.she_v24_sessions to service_role; grant SELECT on public.she_v24_sessions to service_role; grant UPDATE on public.she_v24_sessions to service_role; grant DELETE on public.she_v24_sessions to service_role; grant TRUNCATE on public.she_v24_sessions to service_role; grant REFERENCES on public.she_v24_sessions to service_role; grant TRIGGER on public.she_v24_sessions to service_role; grant MAINTAIN on public.she_v24_sessions to service_role;
revoke all on public.she_v24_signup_config from anon, authenticated, service_role; grant INSERT on public.she_v24_signup_config to service_role; grant SELECT on public.she_v24_signup_config to service_role; grant UPDATE on public.she_v24_signup_config to service_role; grant DELETE on public.she_v24_signup_config to service_role; grant TRUNCATE on public.she_v24_signup_config to service_role; grant REFERENCES on public.she_v24_signup_config to service_role; grant TRIGGER on public.she_v24_signup_config to service_role; grant MAINTAIN on public.she_v24_signup_config to service_role;
revoke all on public.she_v24_signup_throttle from anon, authenticated, service_role; grant INSERT on public.she_v24_signup_throttle to service_role; grant SELECT on public.she_v24_signup_throttle to service_role; grant UPDATE on public.she_v24_signup_throttle to service_role; grant DELETE on public.she_v24_signup_throttle to service_role; grant TRUNCATE on public.she_v24_signup_throttle to service_role; grant REFERENCES on public.she_v24_signup_throttle to service_role; grant TRIGGER on public.she_v24_signup_throttle to service_role; grant MAINTAIN on public.she_v24_signup_throttle to service_role;
revoke all on public.she_v24_store_history from anon, authenticated, service_role; grant INSERT on public.she_v24_store_history to service_role; grant SELECT on public.she_v24_store_history to service_role; grant UPDATE on public.she_v24_store_history to service_role; grant DELETE on public.she_v24_store_history to service_role; grant TRUNCATE on public.she_v24_store_history to service_role; grant REFERENCES on public.she_v24_store_history to service_role; grant TRIGGER on public.she_v24_store_history to service_role; grant MAINTAIN on public.she_v24_store_history to service_role;
revoke all on she_edu_history_v1.events from anon, authenticated, service_role; grant INSERT on she_edu_history_v1.events to service_role; grant SELECT on she_edu_history_v1.events to service_role; grant UPDATE on she_edu_history_v1.events to service_role; grant DELETE on she_edu_history_v1.events to service_role;
revoke all on she_edu_history_v1.attendance from anon, authenticated, service_role; grant INSERT on she_edu_history_v1.attendance to service_role; grant SELECT on she_edu_history_v1.attendance to service_role; grant UPDATE on she_edu_history_v1.attendance to service_role; grant DELETE on she_edu_history_v1.attendance to service_role;
revoke all on public.she_v24_store_history_history_id_seq from anon, authenticated, service_role; grant SELECT on public.she_v24_store_history_history_id_seq to service_role; grant UPDATE on public.she_v24_store_history_history_id_seq to service_role; grant USAGE on public.she_v24_store_history_history_id_seq to service_role;
revoke all on she_permission_v2.qa_runs from anon, authenticated, service_role; grant INSERT on she_permission_v2.qa_runs to service_role; grant SELECT on she_permission_v2.qa_runs to service_role;
revoke all on she_permission_v2.release_state from anon, authenticated, service_role; grant SELECT on she_permission_v2.release_state to service_role;
revoke all on she_edu_form_private.special_form from anon, authenticated, service_role; grant INSERT on she_edu_form_private.special_form to service_role; grant SELECT on she_edu_form_private.special_form to service_role;
-- ##SECTION
revoke all on function she_education_roster_v2() from public, anon, authenticated, service_role; grant execute on function she_education_roster_v2() to service_role;
revoke all on function she_list_users() from public, anon, authenticated, service_role; grant execute on function she_list_users() to service_role;
revoke all on function she_v23_admin_set_access(uuid,text,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v23_admin_set_access(uuid,text,text,jsonb) to service_role;
revoke all on function she_v24_can_access(text,boolean) from public, anon, authenticated, service_role; grant execute on function she_v24_can_access(text,boolean) to service_role;
revoke all on function she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) to service_role;
revoke all on function she_v24_delete_account(uuid,uuid,text) from public, anon, authenticated, service_role; grant execute on function she_v24_delete_account(uuid,uuid,text) to service_role;
revoke all on function she_v24_health_followup_list(integer,boolean,text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_health_followup_list(integer,boolean,text,text) to service_role;
revoke all on function she_v24_preserve_confirmed_attendance_details() from public, anon, authenticated, service_role; grant execute on function she_v24_preserve_confirmed_attendance_details() to service_role;
revoke all on function she_v24_set_user_audited(uuid,uuid,text,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_set_user_audited(uuid,uuid,text,text,jsonb) to service_role;
revoke all on function she_private.she_auth_new_user() from public, anon, authenticated, service_role; grant execute on function she_private.she_auth_new_user() to public;
revoke all on function she_private.active_user(text) from public, anon, authenticated, service_role; grant execute on function she_private.active_user(text) to authenticated;
revoke all on function she_private.is_super() from public, anon, authenticated, service_role; grant execute on function she_private.is_super() to authenticated;
revoke all on function she_private.may_read_store(text) from public, anon, authenticated, service_role; grant execute on function she_private.may_read_store(text) to authenticated;
revoke all on function she_education_roster() from public, anon, authenticated, service_role; grant execute on function she_education_roster() to service_role;
revoke all on function she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text) from public, anon, authenticated, service_role; grant execute on function she_v24_health_followup_append(uuid,uuid,bigint,text,date,date,text,text,date,text) to service_role;
revoke all on function she_admin_set_access(uuid,text,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_admin_set_access(uuid,text,text,jsonb) to service_role;
revoke all on function she_confirm_education_v2(text,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_confirm_education_v2(text,text,jsonb) to service_role;
revoke all on function she_my_access() from public, anon, authenticated, service_role; grant execute on function she_my_access() to service_role;
revoke all on function she_set_maintenance(boolean) from public, anon, authenticated, service_role; grant execute on function she_set_maintenance(boolean) to service_role;
revoke all on function she_v23_can_access(text,boolean) from public, anon, authenticated, service_role; grant execute on function she_v23_can_access(text,boolean) to service_role;
revoke all on function she_v23_my_access() from public, anon, authenticated, service_role; grant execute on function she_v23_my_access() to service_role;
revoke all on function she_v24_allow_password_change(uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_allow_password_change(uuid) to service_role;
revoke all on function she_v24_allow_signup() from public, anon, authenticated, service_role; grant execute on function she_v24_allow_signup() to service_role;
revoke all on function she_v24_gateway_auth(text) from public, anon, authenticated, service_role; grant execute on function she_v24_gateway_auth(text) to service_role;
revoke all on function she_v24_allow_login(text) from public, anon, authenticated, service_role; grant execute on function she_v24_allow_login(text) to service_role;
revoke all on function she_v24_cas_update_safety_batch(jsonb,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_cas_update_safety_batch(jsonb,uuid) to service_role;
revoke all on function she_v24_commit_safety_import(uuid,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_commit_safety_import(uuid,uuid) to service_role;
revoke all on function she_v24_commit_safety_snapshot(uuid,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_commit_safety_snapshot(uuid,uuid) to service_role;
revoke all on function she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_confirm_education_details(text,text,uuid,jsonb,jsonb) to service_role;
revoke all on function she_v24_connected_accounts() from public, anon, authenticated, service_role; grant execute on function she_v24_connected_accounts() to service_role;
revoke all on function she_v24_delete_safety_document(uuid,text,text,timestamp with time zone) from public, anon, authenticated, service_role; grant execute on function she_v24_delete_safety_document(uuid,text,text,timestamp with time zone) to service_role;
revoke all on function she_v24_confirm_education(text,text,uuid,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_confirm_education(text,text,uuid,jsonb) to service_role;
revoke all on function she_v24_my_access() from public, anon, authenticated, service_role; grant execute on function she_v24_my_access() to service_role;
revoke all on function she_v24_onepage_cas(uuid,timestamp with time zone,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_onepage_cas(uuid,timestamp with time zone,jsonb) to service_role;
revoke all on function she_v24_record_failed_login(uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_record_failed_login(uuid) to service_role;
revoke all on function she_v24_report_mobile_export(uuid,uuid,text) from public, anon, authenticated, service_role; grant execute on function she_v24_report_mobile_export(uuid,uuid,text) to service_role;
revoke all on function she_v24_touch_presence(uuid,integer) from public, anon, authenticated, service_role; grant execute on function she_v24_touch_presence(uuid,integer) to service_role;
revoke all on function she_v24_risk_batch_conditional(text[],jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_risk_batch_conditional(text[],jsonb) to service_role;
revoke all on function she_private.may_write_store(text) from public, anon, authenticated, service_role; grant execute on function she_private.may_write_store(text) to authenticated;
revoke all on function she_private.v23_can_store(text,boolean) from public, anon, authenticated, service_role; grant execute on function she_private.v23_can_store(text,boolean) to authenticated;
revoke all on function she_v24_sync_watch(text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_sync_watch(text,text) to service_role;
revoke all on function she_v24_sync_targets(text[],uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_sync_targets(text[],uuid) to service_role;
revoke all on function she_v24_realtime_probe(text) from public, anon, authenticated, service_role; grant execute on function she_v24_realtime_probe(text) to service_role;
revoke all on function she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid) to service_role;
revoke all on function she_v24_delete_completed_education(text,timestamp with time zone,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_delete_completed_education(text,timestamp with time zone,uuid) to service_role;
revoke all on function she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_confirm_iris(text,timestamp with time zone,uuid,jsonb) to service_role;
revoke all on function she_v24_guard_iris_completion() from public, anon, authenticated, service_role; grant execute on function she_v24_guard_iris_completion() to service_role;
revoke all on function she_v24_delete_health_case(uuid,bigint,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_delete_health_case(uuid,bigint,uuid) to service_role;
revoke all on function she_realtime_private.can_subscribe(text) from public, anon, authenticated, service_role; grant execute on function she_realtime_private.can_subscribe(text) to anon;
revoke all on function she_realtime_private.topic_for_hash(text) from public, anon, authenticated, service_role; grant execute on function she_realtime_private.topic_for_hash(text) to service_role;
revoke all on function she_realtime_private.scope_allowed(text,jsonb,text) from public, anon, authenticated, service_role; grant execute on function she_realtime_private.scope_allowed(text,jsonb,text) to service_role;
revoke all on function she_v24_issue_single_session(uuid,text,text,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_issue_single_session(uuid,text,text,uuid) to service_role;
revoke all on function she_realtime_private.can_subscribe_sync(text) from public, anon, authenticated, service_role; grant execute on function she_realtime_private.can_subscribe_sync(text) to anon;
revoke all on function she_v24_read_store_delta(text,timestamp with time zone) from public, anon, authenticated, service_role; grant execute on function she_v24_read_store_delta(text,timestamp with time zone) to service_role;
revoke all on function she_v24_community_view(uuid,text) from public, anon, authenticated, service_role; grant execute on function she_v24_community_view(uuid,text) to service_role;
revoke all on function she_v24_community_search(text,text,integer) from public, anon, authenticated, service_role; grant execute on function she_v24_community_search(text,text,integer) to service_role;
revoke all on function she_v24_settings_maintenance(uuid,boolean) from public, anon, authenticated, service_role; grant execute on function she_v24_settings_maintenance(uuid,boolean) to service_role;
revoke all on function she_v24_settings_approve(uuid,uuid,text,text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_settings_approve(uuid,uuid,text,text,text) to service_role;
revoke all on function she_v24_settings_profile_edit(uuid,uuid,text,text,text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_settings_profile_edit(uuid,uuid,text,text,text,text) to service_role;
revoke all on function she_permission_v2.actor_allowed(uuid,text,boolean) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.actor_allowed(uuid,text,boolean) to service_role;
revoke all on function she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.module_allowed(text,text,jsonb,text,boolean,boolean) to service_role;
revoke all on function she_v24_nc_list(text,text,integer) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_list(text,text,integer) to service_role;
revoke all on function she_permission_v2.validate(text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.validate(text,jsonb) to service_role;
revoke all on function she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone) from public, anon, authenticated, service_role; grant execute on function she_v24_set_user_permission_v2(uuid,uuid,text,text,jsonb,timestamp with time zone) to service_role;
revoke all on function she_perf_date(jsonb,text,boolean) from public, anon, authenticated, service_role; grant execute on function she_perf_date(jsonb,text,boolean) to service_role;
revoke all on function she_v24_nc_create(uuid,uuid,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_create(uuid,uuid,jsonb) to service_role;
revoke all on function she_v24_nc_update(uuid,uuid,bigint,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_update(uuid,uuid,bigint,jsonb) to service_role;
revoke all on function she_v24_nc_delete(uuid,uuid,bigint) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_delete(uuid,uuid,bigint) to service_role;
revoke all on function she_v24_site_standards_search(text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_site_standards_search(text,text) to service_role;
revoke all on function she_permission_v2.expand_legacy(jsonb) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.expand_legacy(jsonb) to service_role;
revoke all on function she_permission_v2.followup_allowed(text,text,jsonb,boolean) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.followup_allowed(text,text,jsonb,boolean) to service_role;
revoke all on function she_v24_nc_create_v2(uuid,uuid,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_create_v2(uuid,uuid,jsonb) to service_role;
revoke all on function she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text) from public, anon, authenticated, service_role; grant execute on function she_v24_health_followup_append_v2(uuid,uuid,bigint,text,date,date,text,text,date,text) to service_role;
revoke all on function she_v24_claim_isolated_qa(text) from public, anon, authenticated, service_role; grant execute on function she_v24_claim_isolated_qa(text) to service_role;
revoke all on function she_v24_claim_browser_load_qa(text) from public, anon, authenticated, service_role; grant execute on function she_v24_claim_browser_load_qa(text) to service_role;
revoke all on function she_v24_claim_browser_retest_qa(text) from public, anon, authenticated, service_role; grant execute on function she_v24_claim_browser_retest_qa(text) to service_role;
revoke all on function she_permission_v2.education_allowed(text,text,jsonb,text,boolean) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.education_allowed(text,text,jsonb,text,boolean) to service_role;
revoke all on function she_v24_education_projection_v2(uuid,text) from public, anon, authenticated, service_role; grant execute on function she_v24_education_projection_v2(uuid,text) to service_role;
revoke all on function she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_confirm_education_details_v2(text,text,uuid,jsonb,jsonb) to service_role;
revoke all on function she_permission_v2.education_projection(text,jsonb,jsonb) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.education_projection(text,jsonb,jsonb) to service_role;
revoke all on function she_permission_v2.education_actor_allowed(uuid,text,boolean) from public, anon, authenticated, service_role; grant execute on function she_permission_v2.education_actor_allowed(uuid,text,boolean) to service_role;
revoke all on function she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_confirm_iris_v2(text,timestamp with time zone,uuid,jsonb) to service_role;
revoke all on function she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_set_user_audited_v2_internal(uuid,uuid,text,text,jsonb) to service_role;
revoke all on function she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_education_save_scoped_v2(uuid,text,timestamp with time zone,jsonb) to service_role;
revoke all on function she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone) from public, anon, authenticated, service_role; grant execute on function she_v24_education_projection_conditional_v2(uuid,text,timestamp with time zone) to service_role;
revoke all on function she_v24_latest_regular_date(text,date) from public, anon, authenticated, service_role; grant execute on function she_v24_latest_regular_date(text,date) to service_role;
revoke all on function she_v24_claim_final_permission_qa(text) from public, anon, authenticated, service_role; grant execute on function she_v24_claim_final_permission_qa(text) to service_role;
revoke all on function she_v24_nc_update_v2(uuid,uuid,bigint,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_nc_update_v2(uuid,uuid,bigint,jsonb) to service_role;
revoke all on function she_perf_allow(uuid,text,boolean) from public, anon, authenticated, service_role; grant execute on function she_perf_allow(uuid,text,boolean) to service_role;
revoke all on function she_perf_api(uuid,text,jsonb) from public, anon, authenticated, service_role; grant execute on function she_perf_api(uuid,text,jsonb) to service_role;
revoke all on function she_perf_latch(uuid,uuid) from public, anon, authenticated, service_role; grant execute on function she_perf_latch(uuid,uuid) to service_role;
revoke all on function she_perf_nc_before() from public, anon, authenticated, service_role; grant execute on function she_perf_nc_before() to service_role;
revoke all on function she_perf_nc_sync() from public, anon, authenticated, service_role; grant execute on function she_perf_nc_sync() to service_role;
revoke all on function she_perf_penalty_expiry(she_v24_penalties) from public, anon, authenticated, service_role; grant execute on function she_perf_penalty_expiry(she_v24_penalties) to service_role;
revoke all on function she_perf_penalty_rows(text,boolean,boolean) from public, anon, authenticated, service_role; grant execute on function she_perf_penalty_rows(text,boolean,boolean) to service_role;
revoke all on function she_perf_text(jsonb,text,integer,boolean) from public, anon, authenticated, service_role; grant execute on function she_perf_text(jsonb,text,integer,boolean) to service_role;
revoke all on function she_perf_today() from public, anon, authenticated, service_role; grant execute on function she_perf_today() to service_role;
revoke all on function she_perf_worker(text) from public, anon, authenticated, service_role; grant execute on function she_perf_worker(text) to service_role;
revoke all on function she_perf_worker_key(jsonb) from public, anon, authenticated, service_role; grant execute on function she_perf_worker_key(jsonb) to service_role;
revoke all on function she_v24_admin_access_snapshot() from public, anon, authenticated, service_role; grant execute on function she_v24_admin_access_snapshot() to service_role;
revoke all on function she_v24_announcement_topics(uuid,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_announcement_topics(uuid,uuid) to service_role;
revoke all on function she_v24_statistics(uuid,text) from public, anon, authenticated, service_role; grant execute on function she_v24_statistics(uuid,text) to service_role;
revoke all on function she_v24_roster_read_delta_v2(timestamp with time zone) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_read_delta_v2(timestamp with time zone) to service_role;
revoke all on function she_v24_roster_abort_v2(uuid,text,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_abort_v2(uuid,text,uuid) to service_role;
revoke all on function she_edu_history_v1.number_or_null(jsonb) from public, anon, authenticated, service_role; grant execute on function she_edu_history_v1.number_or_null(jsonb) to service_role;
revoke all on function she_edu_history_v1.sync(jsonb,jsonb) from public, anon, authenticated, service_role; grant execute on function she_edu_history_v1.sync(jsonb,jsonb) to service_role;
revoke all on function she_edu_history_v1.source_changed() from public, anon, authenticated, service_role; grant execute on function she_edu_history_v1.source_changed() to service_role;
revoke all on function she_v24_roster_doc_meta_v2(jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_doc_meta_v2(jsonb) to service_role;
revoke all on function she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid,boolean) to service_role;
revoke all on function she_v24_education_history_page_v1(uuid,text,text,text,text,integer) from public, anon, authenticated, service_role; grant execute on function she_v24_education_history_page_v1(uuid,text,text,text,text,integer) to service_role;
revoke all on function she_v24_edu_doc_meta(jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_edu_doc_meta(jsonb) to service_role;
revoke all on function she_v24_special_form_v1(text,text) from public, anon, authenticated, service_role; grant execute on function she_v24_special_form_v1(text,text) to service_role;
revoke all on function she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid,boolean) from public, anon, authenticated, service_role; grant execute on function she_v24_cas_patch_store(text,timestamp with time zone,jsonb,jsonb,jsonb,integer,uuid,boolean) to service_role;
revoke all on function she_v24_internal.cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_internal.cas_update_store(text,timestamp with time zone,jsonb,jsonb,jsonb,uuid) to service_role;
revoke all on function she_v24_prune_store_history(integer,integer) from public, anon, authenticated, service_role;
revoke all on function she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer) to service_role;
revoke all on function she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_commit_v2(uuid,text,timestamp with time zone,jsonb,jsonb,jsonb,jsonb,integer,uuid) to service_role;
revoke all on function she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb) from public, anon, authenticated, service_role; grant execute on function she_v24_roster_stage_v2(uuid,text,uuid,timestamp with time zone,integer,integer,jsonb) to service_role;
revoke all on function she_v24_home_summary(uuid) from public, anon, authenticated, service_role; grant execute on function she_v24_home_summary(uuid) to service_role;
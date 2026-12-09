-- Isolated CI database only.
create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
create table public.hanyang_safety_store(id text primary key,documents jsonb not null,items jsonb not null,users jsonb not null,updated_at timestamptz not null);
create table public.she_v24_store_history(history_id bigint generated always as identity primary key,store_id text not null,actor_id uuid not null,previous_row jsonb not null);
grant select,insert,update,delete on public.hanyang_safety_store,public.she_v24_store_history to service_role;
grant usage,select on all sequences in schema public to service_role;
CREATE OR REPLACE FUNCTION public.she_v24_cas_patch_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_users jsonb, p_changes jsonb, p_item_count integer, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE base_items jsonb; base_time timestamptz; key_name text; change jsonb; idx integer; seen integer[]:=ARRAY[]::integer[]; next_items jsonb;
BEGIN
 IF p_id IS NULL OR p_id NOT IN ('main_v1_roster_master','main_v1_edu_schedule') OR p_expected_updated_at IS NULL OR p_actor IS NULL
 OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array' OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array'
 OR p_item_count IS NULL OR p_item_count NOT BETWEEN 0 AND 10000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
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

CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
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

revoke all on function public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid),public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid) from public,anon,authenticated;
grant execute on function public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid),public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid) to service_role;
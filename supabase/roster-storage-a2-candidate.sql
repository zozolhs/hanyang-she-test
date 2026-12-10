-- Candidate only; isolated QA. Do not deploy without separate approval.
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


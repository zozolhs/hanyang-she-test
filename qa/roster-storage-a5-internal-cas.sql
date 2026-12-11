-- Disposable database only. Existing V2 invalid-input tests remain mandatory.
BEGIN;
DO $$
DECLARE role_name text; sig text:='she_v24_internal.cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid)';
BEGIN
 FOR role_name IN SELECT unnest(ARRAY['anon','authenticated']) LOOP
  IF has_schema_privilege(role_name,'she_v24_internal','USAGE') OR has_schema_privilege(role_name,'she_v24_internal','CREATE')
    OR has_function_privilege(role_name,sig,'EXECUTE') THEN RAISE EXCEPTION 'internal CAS privilege leak %',role_name;END IF;
 END LOOP;
 IF NOT has_schema_privilege('service_role','she_v24_internal','USAGE') OR has_schema_privilege('service_role','she_v24_internal','CREATE')
   OR NOT has_function_privilege('service_role',sig,'EXECUTE') THEN RAISE EXCEPTION 'service-only privilege mismatch';END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid=sig::regprocedure) THEN RAISE EXCEPTION 'unexpected security definer';END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE actor uuid:='10000000-0000-4000-8000-000000000001'; sess text:=repeat('a',64); v timestamptz; b jsonb; d jsonb; u jsonb; r jsonb; n bigint;
BEGIN
 SELECT updated_at,items,documents,users INTO v,b,d,u FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 SELECT count(*) INTO n FROM public.she_v24_store_history;
 r:=public.she_v24_roster_commit_v2(actor,sess,v,d,u,jsonb_build_array(jsonb_build_object('kind','replace','uid',b->0->>'uid','item',jsonb_build_object('uid','invalid-uid-change'))),null,jsonb_array_length(b),null);
 IF r->>'status' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'V2 accepted UID replacement';END IF;
 r:=public.she_v24_cas_update_store('main_v1_roster_master',v,d,'[{"uid":"duplicate"},{"uid":"duplicate"}]',u,actor);
 IF r->>'status' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'legacy raw UID bypass';END IF;
 IF (SELECT items FROM public.hanyang_safety_store WHERE id='main_v1_roster_master') IS DISTINCT FROM b OR (SELECT count(*) FROM public.she_v24_store_history)<>n THEN RAISE EXCEPTION 'invalid writes mutated state';END IF;
 r:=public.she_v24_roster_commit_v2(actor,sess,v,d,u,'[]',null,jsonb_array_length(b),null);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'unchanged' IS DISTINCT FROM 'true' OR (SELECT count(*) FROM public.she_v24_store_history)<>n THEN RAISE EXCEPTION 'V2 no-op changed state';END IF;
 RAISE NOTICE 'A5_INTERNAL_CAS_PASS public legacy invalid blocked, validated V2 invalid blocked, no-op/history and private role privileges preserved';
END $$;
-- Reference oracle for replacements with non-prefix, reversed, missing and duplicate keys.
DO $$
DECLARE base jsonb:='[{"uid":"c"},{"uid":"a"},{"uid":"b"}]'; ops jsonb; expected jsonb;
 row_before public.hanyang_safety_store%rowtype; r jsonb;
BEGIN
 FOR ops IN SELECT value FROM jsonb_array_elements('[
  [{"kind":"replace","uid":"b","item":{"uid":"b","notes":"1"}},{"kind":"replace","uid":"c","item":{"uid":"c","notes":"2"}}],
  [{"kind":"replace","uid":"missing","item":{"uid":"missing"}}],
  [{"kind":"replace","uid":"c","item":{"uid":"c"}},{"kind":"replace","uid":"c","item":{"uid":"c"}}]
 ]') LOOP
  UPDATE public.hanyang_safety_store SET items=base WHERE id='main_v1_roster_master' RETURNING * INTO row_before;
  expected:=CASE WHEN ops->0->>'uid'='b' THEN '[{"uid":"c","notes":"2"},{"uid":"a"},{"uid":"b","notes":"1"}]'::jsonb ELSE null END;
  r:=public.she_v24_roster_commit_v2('10000000-0000-4000-8000-000000000001',repeat('a',64),row_before.updated_at,row_before.documents,row_before.users,ops,null,3,null);
  IF r->>'status' IS DISTINCT FROM (CASE WHEN expected IS NULL THEN 'invalid' ELSE 'ok' END)
    OR (SELECT items FROM public.hanyang_safety_store WHERE id=row_before.id) IS DISTINCT FROM coalesce(expected,base)
    THEN RAISE EXCEPTION 'replacement parity failure'; END IF;
 END LOOP;
END $$;
ROLLBACK;

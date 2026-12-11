-- Applied only after candidate rollback.
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='she_v24_internal') THEN RAISE EXCEPTION 'private schema remains';END IF;
 IF has_function_privilege('anon','public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid)','execute')
 OR has_function_privilege('authenticated','public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)','execute') THEN RAISE EXCEPTION 'rollback grants weakened';END IF;
 RAISE NOTICE 'A6_ROLLBACK_GRANTS_PASS';
END $$;

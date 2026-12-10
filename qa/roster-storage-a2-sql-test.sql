-- Run only in the disposable CI database, after the candidate function.
BEGIN;
INSERT INTO public.hanyang_safety_store(id,documents,items,users,updated_at)
VALUES ('main_v1_roster_master','[]','[{"uid":"qa-a"},{"uid":"qa-b"}]','[]','2026-12-11T00:00:00Z')
ON CONFLICT(id) DO UPDATE SET items=excluded.items,documents=excluded.documents,users=excluded.users,updated_at=excluded.updated_at;
DO $$
DECLARE v timestamptz:='2026-12-11T00:00:00Z'; a uuid:='10000000-0000-4000-8000-000000000001'; r jsonb; h bigint; bad jsonb;
BEGIN
 SELECT count(*) INTO h FROM public.she_v24_store_history;
 FOR bad IN SELECT value FROM jsonb_array_elements('[[{"uid":"qa-a"},{"uid":"qa-a"}],[{}],[{"uid":""}],[{"uid":1}],[null]]'::jsonb) LOOP
  r:=public.she_v24_cas_update_store('main_v1_roster_master',v,'[]',bad,'[]',a);
  IF r->>'status'<>'invalid' THEN RAISE EXCEPTION 'invalid UID accepted'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.she_v24_store_history)<>h OR (SELECT updated_at FROM public.hanyang_safety_store WHERE id='main_v1_roster_master')<>v THEN RAISE EXCEPTION 'invalid writes mutated DB';END IF;
 r:=public.she_v24_cas_update_store('main_v1_roster_master',v,'[]','[{"uid":"qa-a"},{"uid":"qa-b","name":"synthetic"}]','[]',a);
 IF r->>'status'<>'ok' THEN RAISE EXCEPTION 'valid compatibility write denied';END IF;
 IF has_function_privilege('anon','public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid)','execute') OR has_function_privilege('authenticated','public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid)','execute') THEN RAISE EXCEPTION 'unexpected RPC grant';END IF;
 RAISE NOTICE 'A2_SQL_UID_PASS invalid records rejected, history preserved, valid legacy compatibility, grants unchanged';
END $$;
ROLLBACK;

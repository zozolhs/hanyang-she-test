-- Disposable PostgreSQL only. This fixture exercises original and candidate with identical wire contract.
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid:='10000000-0000-4000-8000-000000000001'; sess text:=repeat('a',64); v timestamptz; x jsonb; d jsonb; u jsonb; r jsonb; uid text; h bigint;
BEGIN
 SELECT updated_at,items,documents,users INTO STRICT v,x,d,u FROM public.hanyang_safety_store WHERE id='main_v1_roster_master';
 uid:=x->0->>'uid';
 SELECT count(*) INTO h FROM public.she_v24_store_history;
 r:=public.she_v24_cas_update_store('main_v1_roster_master',v,d,x,u,a);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'unchanged' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'legacy no-op incompatible';END IF;
 r:=public.she_v24_roster_commit_v2(a,sess,v,d,u,jsonb_build_array(jsonb_build_object('kind','replace','uid',uid,'item',(x->0)||'{"notes":"A6 rollback parity"}')),null,jsonb_array_length(x),null);
 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'V2 write incompatible %',r;END IF;
 IF (SELECT items FROM public.hanyang_safety_store WHERE id='main_v1_roster_master') IS DISTINCT FROM jsonb_set(x,'{0}',(x->0)||'{"notes":"A6 rollback parity"}') THEN RAISE EXCEPTION 'write parity';END IF;
 IF (SELECT count(*) FROM public.she_v24_store_history)<>h+1 THEN RAISE EXCEPTION 'history parity';END IF;
 r:=public.she_v24_roster_commit_v2(a,sess,v,d,u,'[]',null,jsonb_array_length(x),null);
 IF r->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'stale write accepted';END IF;
 RAISE NOTICE 'A6_WIRE_SQL_PASS legacy no-op, V2 save, history, CAS conflict';
END $$;
ROLLBACK;

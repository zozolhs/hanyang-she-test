-- Keep the legacy education value for existing modules and persist the corresponding role field.
DO $patch$
DECLARE
 f record; body text;
 needle constant text := $old$v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,v_course],to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);$old$;
 addition constant text := $new$
      IF v_course='eduCommon' THEN
        v_workers:=jsonb_set(v_workers,ARRAY[v_worker_index::text,
          CASE WHEN regexp_replace(normalize(COALESCE(v_worker->>'job',''),NFKC),
            '[[:space:]'||chr(8203)||chr(8204)||chr(8205)||chr(65279)||']','','g')='관리감독자(협력사)'
          THEN 'eduCommonSupervisor' ELSE 'eduCommonOther' END],
          to_jsonb(v_new_date::text||' '||v_text_hours||'h'),true);
      END IF;
$new$;
 n integer:=0;
BEGIN
 FOR f IN SELECT p.oid,p.proname,p.proacl,p.proowner,p.prosecdef,p.proconfig
 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
 WHERE ns.nspname='public' AND p.proname IN ('she_confirm_education_v2','she_v24_confirm_education','she_v24_confirm_education_details','she_v24_confirm_education_details_v2')
 LOOP
 n:=n+1; body:=pg_get_functiondef(f.oid);
 IF strpos(body,'eduCommonSupervisor')>0 THEN
  IF strpos(body,addition)=0 THEN RAISE EXCEPTION 'Unexpected existing common-role patch %',f.proname;END IF;
  CONTINUE;
 END IF;
 IF length(body)-length(replace(body,needle,''))<>length(needle) THEN RAISE EXCEPTION 'Unexpected education writer %',f.proname; END IF;
 EXECUTE replace(body,needle,needle||addition);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=f.oid AND p.proacl IS NOT DISTINCT FROM f.proacl AND p.proowner=f.proowner AND p.prosecdef=f.prosecdef AND p.proconfig IS NOT DISTINCT FROM f.proconfig) THEN RAISE EXCEPTION 'Function privilege/configuration changed: %',f.proname;END IF;
 END LOOP;
 IF n<>4 THEN RAISE EXCEPTION 'Expected four existing education writers; found %',n;END IF;
END;$patch$;

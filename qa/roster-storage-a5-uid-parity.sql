-- Disposable PostgreSQL only. Compare old and new predicates, no production data.
BEGIN;
DO $$
DECLARE items jsonb; a boolean; b boolean; n int:=0;
BEGIN
 FOR items IN
  SELECT v FROM jsonb_array_elements('[
   [], [{"uid":"a"}], [{"uid":"a"},{"uid":"a"}], [{"uid":"a"},{"uid":"A"}],
   [{}], [{"uid":""}], [{"uid":null}], [{"uid":1}], [{"uid":true}], [{"uid":[]}],
   [{"uid":{}}], [null], [1], ["abc"], [[]], [{"uid":"한글"},{"uid":"é"}],
   [{"uid":" " }], [{"uid":"x"},{"uid":1}], [{"uid":"1"},{"uid":1}]
  ]'::jsonb) v
  UNION ALL SELECT jsonb_build_array(jsonb_build_object('uid',repeat('가',100)))
  UNION ALL SELECT jsonb_build_array(jsonb_build_object('uid',repeat('가',101)))
  UNION ALL SELECT jsonb_agg(jsonb_build_object('uid','qa-'||i)) FROM generate_series(1,10000) i
  UNION ALL SELECT jsonb_agg(jsonb_build_object('uid','qa-'||i)) FROM generate_series(1,10001) i
  UNION ALL SELECT jsonb_agg(jsonb_build_object('uid','qa-'||i%9999)) FROM generate_series(1,10000) i
 LOOP
  a:=jsonb_array_length(items)>10000 OR EXISTS(SELECT 1 FROM jsonb_array_elements(items) x
      WHERE jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'
      OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100)
      OR (SELECT count(DISTINCT x->>'uid') FROM jsonb_array_elements(items) x)<>jsonb_array_length(items);
  b:=jsonb_array_length(items)>10000 OR EXISTS(
      SELECT 1 FROM jsonb_array_elements(items) x GROUP BY x->>'uid'
      HAVING count(*)>1 OR bool_or(jsonb_typeof(x) IS DISTINCT FROM 'object'
        OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'
        OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100));
  IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'UID predicate parity failure at case %',n;END IF;
  n:=n+1;
 END LOOP;
 RAISE NOTICE 'A5_UID_PREDICATE_PARITY % cases, including 10000/10001 and duplicate UID',n;
END $$;
ROLLBACK;

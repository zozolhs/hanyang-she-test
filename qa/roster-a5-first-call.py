"""Fresh sessions: distinguish first-use function setup from warm DB work."""
import json
import os
import psycopg2
import time
from roster_a5_common import order, read_variants, run, summary, variants
db="rosterqa_a5_load"
probes={
    "stats_preflight":("select public.she_v24_statistics('10000000-0000-4000-8000-000000000001','bad')->>'code'","400"),
    "health":("select count(*) from public.she_v24_health_followup_cases","200"),
    "risk":("""select jsonb_array_length(public.she_v24_risk_batch_conditional(
      array(select 'main_v10_chunk_'||g from generate_series(0,14)g),
      (select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store where id like 'main_v10_chunk_%'))->'not_modified')""","15")
}
data={}
for i in range(48):
    for tag in order(i):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag]+read_variants[tag],db)
            for label,(sql,expected) in probes.items():
                c=psycopg2.connect(dbname=db,user="postgres",host="127.0.0.1",connect_timeout=10,
                                   options="-c work_mem=3500kB -c statement_timeout=45000")
                try:
                    c.autocommit=True
                    with c.cursor() as cur:
                        cur.execute("set role service_role")
                        cur.execute("select pg_backend_pid()")
                        cur.fetchone()
                        for state in ("cold","warm"):
                            started=time.perf_counter()
                            cur.execute(sql)
                            value=cur.fetchone()[0]
                            ms=(time.perf_counter()-started)*1000
                            if str(value)!=expected:
                                raise ValueError(f"unexpected {label} result")
                            data.setdefault((label,state,tag),[]).append(ms)
                finally:
                    c.close()
        finally:
            run("drop database rosterqa_a5_load")
for key,x in data.items():
    print("FIRST_CALL",*key,json.dumps(summary(x)),flush=True)

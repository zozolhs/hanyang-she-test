"""Disposable Postgres only. Collect plans outside timed workloads and sample wait events."""
import json
import os
import subprocess
import sys
from roster_a5_common import run, original, candidate

db = "rosterqa_a5_load"
queries = {
    "roster": "select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master'",
    "health": "select count(*) from public.she_v24_health_followup_cases",
    "statistics": "select public.she_v24_statistics('10000000-0000-4000-8000-000000000001','2025-11')->>'code'"
}
def resources():
    return run("select temp_bytes,temp_files,blks_read,blks_hit from pg_stat_database where datname=current_database()",db)[0]

for index, (tag, body) in enumerate([("original",original),("astra",candidate),("astra",candidate),("original",original)]):
    run("create database rosterqa_a5_load template rosterqa")
    try:
        run(body,db)
        for name, query in queries.items():
            plan=json.loads("\n".join(run("set role service_role; explain (analyze,buffers,wal,format json) "+query,db)))
            print("PLAN",index,tag,name,json.dumps(plan),flush=True)
        before=resources()
        sampler=subprocess.Popen(["psql","-XAtq","-h","127.0.0.1","-U","postgres","-d",db],
                                 stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        sampler.stdin.write("select jsonb_object_agg(w,n) from (select coalesce(wait_event_type||':'||wait_event,'running') w,count(*) n from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and state='active' group by 1)s;\n\\watch 0.05\n")
        sampler.stdin.flush()
        try:
            proc=subprocess.run([sys.executable,"qa/scale-db-concurrency.py"],env={**os.environ,"A5_LOAD_DB":db},text=True,capture_output=True,check=True,timeout=90)
        finally:
            sampler.kill()
            waits=sampler.communicate()[0]
        print("DIAG",index,tag,before,resources(),waits.splitlines(),proc.stdout.splitlines()[-1],flush=True)
    finally:
        run("drop database rosterqa_a5_load")

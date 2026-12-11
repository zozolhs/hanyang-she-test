"""Disposable Postgres only. Collect plans outside timed workloads and sample wait events."""
import json
import os
import subprocess
import sys
from roster_a5_common import run, read_variants, variants

db = "rosterqa_a5_load"
queries = {
    "roster": "select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master'",
    "health": "select count(*) from public.she_v24_health_followup_cases",
    "statistics": "select public.she_v24_statistics('10000000-0000-4000-8000-000000000001','2025-11')->>'code'"
}
def resources():
    return run("select temp_bytes,temp_files,blks_read,blks_hit from pg_stat_database where datname=current_database()",db)[0]

container = os.environ["A5_DB_CONTAINER"]
def cgroup():
    output=subprocess.check_output(["docker","exec",container,"cat","/sys/fs/cgroup/cpu.stat",
                                    "/sys/fs/cgroup/memory.current"],text=True).splitlines()
    return {"cpu_usec":int(next(line.split()[1] for line in output if line.startswith("usage_usec "))),
            "memory_bytes":int(output[-1])}

for index, tag in enumerate(("baseline","astra","candidate","candidate","astra","baseline")):
    body=variants[tag]+read_variants[tag]
    run("create database rosterqa_a5_load template rosterqa")
    try:
        run(body,db)
        for name, query in queries.items():
            plan=json.loads("\n".join(run("set role service_role; explain (analyze,buffers,wal,format json) "+query,db)))
            print("PLAN",index,tag,name,json.dumps(plan),flush=True)
        before=resources()
        cg_before=cgroup()
        sampler=subprocess.Popen(["psql","-XAtq","-h","127.0.0.1","-U","postgres","-d",db],
                                 stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        sampler.stdin.write("select jsonb_object_agg(w,n) from (select (case when query like '%roster_commit_v2%' then 'writer' when query like '%she_v24_statistics%' then 'stats' when query like '%health_followup%' then 'health' when query like '%risk_batch_conditional%' then 'risk' when query like '%jsonb_array_length(items)%' then 'roster' else 'other' end)||'/'||coalesce(wait_event_type||':'||wait_event,'running') w,count(*) n from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and state='active' group by 1)s;\n\\watch 0.05\n")
        sampler.stdin.flush()
        try:
            proc=subprocess.run([sys.executable,"qa/scale-db-concurrency.py"],env={**os.environ,"A5_LOAD_DB":db},text=True,capture_output=True,check=True,timeout=90)
        finally:
            sampler.kill()
            waits=sampler.communicate()[0]
        cg_after=cgroup()
        print("A5_RESOURCE",index,tag,before,resources(),cg_after["cpu_usec"]-cg_before["cpu_usec"],
              cg_before["memory_bytes"],cg_after["memory_bytes"],flush=True)
        print("DIAG",index,tag,waits.splitlines(),proc.stdout.splitlines()[-1],flush=True)
    finally:
        run("drop database rosterqa_a5_load")

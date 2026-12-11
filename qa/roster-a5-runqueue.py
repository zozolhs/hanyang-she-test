"""Disposable Linux runner only. Match each psql and DB PID to its scheduler counters."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from roster_a5_common import order, read_variants, run, summary, variants

db="rosterqa_a5_load"
source=Path("qa/scale-db-concurrency.py").read_text()
def edit(before,after):
    global source
    if source.count(before)!=1:
        raise ValueError(f"worker input contract changed: {before}")
    source=source.replace(before,after)
edit('release_time=[0.0]', '''from pathlib import Path
release_time=[0.0]
pg_pids=set()
host_pids={}
def sched(pid):
    return tuple(map(int,Path(f"/proc/{pid}/schedstat").read_text().split()[:2]))
def map_postgres():
    for line in subprocess.check_output(["docker","top",os.environ["A5_DB_CONTAINER"],"-eo","pid,comm"],text=True).splitlines()[1:]:
        fields=line.split()
        if len(fields)!=2 or fields[1]!="postgres": continue
        pid=int(fields[0])
        info=Path(f"/proc/{pid}/status").read_text()
        inside=int(next(s for s in info.splitlines() if s.startswith("NSpid:")).split()[-1])
        if inside in pg_pids:
            host_pids[inside]=pid
    if len(host_pids)!=25:
        raise ValueError("could not match 25 separate PostgreSQL backends")
''')
edit('    release_time[0]=time.monotonic()', '    map_postgres()\n    release_time[0]=time.monotonic()')
edit('            if not response(session).isdigit():','            ready=response(session)\n            if not ready.isdigit():')
edit('            barrier.wait(timeout=60)\n            start=time.monotonic()', '''            pg_pid=int(ready)
            pg_pids.add(pg_pid)
            barrier.wait(timeout=60)
            pids=(host_pids[pg_pid],session.pid,threading.get_native_id())
            before=[sched(p) for p in pids]
            start=time.monotonic()''')
edit('            if not result:', '''            after=[sched(p) for p in pids]
            counters=[[(b-a)/1e6 for a,b in zip(old,new)] for old,new in zip(before,after)]
            if not result:''')
edit('return result,round(elapsed,2),round(dispatch_ms,2)','return result,round(elapsed,2),round(dispatch_ms,2),counters')
edit('value,ms,dispatch_ms=connected_request(q)','value,ms,dispatch_ms,counters=connected_request(q)')
edit('return {"client":i,','return {"counters":counters,"client":i,')
samples={tag:[] for tag in variants}
with tempfile.TemporaryDirectory() as temp:
    script=Path(temp)/"observed.py"
    script.write_text(source)
    for i in range(30):
        for tag in order(i):
            run("create database rosterqa_a5_load template rosterqa")
            try:
                run(variants[tag]+read_variants[tag],db)
                out=subprocess.check_output([sys.executable,str(script)],env={**os.environ,"A5_LOAD_DB":db},text=True,timeout=90)
                rows=json.loads(out.splitlines()[-1])["results"]
                samples[tag].extend(rows)
                with open("/tmp/a5-runqueue.jsonl","a") as raw:
                    print(json.dumps([i+1,tag,rows]),file=raw)
            finally:
                run("drop database rosterqa_a5_load")
for tag,rows in samples.items():
    for op in ("health","risk","roster","stats","write"):
        sample=[r for r in rows if r["operation"]==op]
        p95=summary([r["ms"] for r in sample])["p95"]
        tail=[r for r in sample if r["ms"]>=p95]
        for label,group in (("all",sample),("tail",tail)):
            counters={name:[summary([r["counters"][idx][k] for r in group])["p50"] for k in (0,1)]
                      for idx,name in enumerate(("backend","psql","thread"))}
            print("SCHED_MS",tag,op,label,len(group),p95,json.dumps(counters),flush=True)

"""Compare 336 balanced three-arm rounds, with a fresh clone per workload."""
import os
import subprocess
import sys
from roster_a5_common import compare, json, order, run, variants, read_variants

db = "rosterqa_a5_load"
snapshot = """select md5((items-0)::text), md5(((items->0)-'notes'::text)::text),
 md5(documents::text),md5(users::text),jsonb_array_length(items),
 (select count(*) from public.she_v24_store_history),items->0->>'notes',
 md5(to_jsonb(s)::text) from public.hanyang_safety_store s where id='main_v1_roster_master'"""
initial = run(snapshot)[0].split("|")
samples = {tag:[] for tag in variants}
for index in range(336):
    if index % 24 == 0:
        print("A5_BLOCK",index,flush=True)
    for tag in order(index):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag]+read_variants[tag],db)
            assert run(snapshot,db)[0].split("|") == initial
            out = subprocess.check_output([sys.executable,"qa/scale-db-concurrency.py"],
                                          env={**os.environ,"A5_LOAD_DB":db},text=True)
            rows = json.loads(out.strip().splitlines()[-1])["results"]
            winner, = [r["client"] for r in rows if r["operation"]=="write" and r["result"]=="ok"]
            after = run(snapshot,db)[0].split("|")
            assert after[:5]==initial[:5] and int(after[5])==int(initial[5])+1
            assert after[6]==f"writer-{winner}" and len(rows)==25
            assert run("select md5(previous_row::text) from public.she_v24_store_history order by history_id desc limit 1",db)==[initial[-1]]
            samples[tag].extend(rows)
            with open("/tmp/a5-load.jsonl","a") as raw:
                print(json.dumps([index+1,tag,rows]),file=raw)
        finally:
            run("drop database rosterqa_a5_load")
failures=[]
for tag,rows in samples.items():
    print("A5_COUNTS",tag,len(rows),sum(r["result"]=="conflict" for r in rows),
          sum(r["sql_bytes"] for r in rows),sum(r["result_bytes"] for r in rows),flush=True)
metrics = compare({tag:[r["ms"] for r in rows] for tag,rows in samples.items()})
for operation in ("write","stats","risk","roster","health"):
    detail=compare({tag:[r["ms"] for r in rows if r["operation"]==operation]
                    for tag,rows in samples.items()})
    for tag,rows in samples.items():
        group=[r for r in rows if r["operation"]==operation]
        worst=sorted(enumerate(group),key=lambda pair:pair[1]["ms"],reverse=True)[:5]
        clients_per_round=len(group)//336
        print("A5_TAIL",operation,tag,[(i//clients_per_round+1,r["ms"],r["dispatch_ms"]) for i,r in worst],flush=True)
    if not detail["passed"]:
        failures.append(operation)
    print("A5_LOAD_OPERATION",operation,json.dumps(detail),flush=True)
print("A5_LOAD_GATE",json.dumps(metrics),flush=True)
assert run(snapshot)[0].split("|")==initial
if failures or not metrics["passed"]:
    raise SystemExit(f"25-client latency thresholds exceeded: {failures}, pooled={metrics['passed']}")

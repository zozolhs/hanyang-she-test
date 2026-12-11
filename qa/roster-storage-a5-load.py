"""Compare ten counterbalanced pairs on fresh copies of the same 10k fixture."""
import os
import subprocess
import sys
from roster_a5_common import compare, json, order, run, variants

db = "rosterqa_a5_load"
snapshot = """select md5((items-0)::text), md5(((items->0)-'notes'::text)::text),
 md5(documents::text),md5(users::text),jsonb_array_length(items),
 (select count(*) from public.she_v24_store_history),items->0->>'notes',
 md5(to_jsonb(s)::text) from public.hanyang_safety_store s where id='main_v1_roster_master'"""
initial = run(snapshot)[0].split("|")
samples = {tag:[] for tag in variants}
for index in range(10):
    for tag in order(index):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag],db)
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
            print("A5_LOAD_ROUND",index+1,tag,json.dumps(rows),flush=True)
        finally:
            run("drop database rosterqa_a5_load")
metrics = compare({tag:[r["ms"] for r in rows] for tag,rows in samples.items()})
for operation in ("write","stats","risk","roster","health"):
    detail=compare({tag:[r["ms"] for r in rows if r["operation"]==operation]
                    for tag,rows in samples.items()})
    print("A5_LOAD_OPERATION",operation,json.dumps(detail),flush=True)
print("A5_LOAD_GATE",json.dumps(metrics),flush=True)
assert run(snapshot)[0].split("|")==initial
if not metrics["passed"]:
    raise SystemExit("25-client latency thresholds exceeded")

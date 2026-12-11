"""Fixed 48-round crossover. Keep both elapsed clocks and all client results."""
import json
import os
import subprocess
import sys
from roster_a5_common import compare, order, read_variants, run, variants

db = "rosterqa_a5_load"
samples = {tag: [] for tag in variants}
for index in range(48):
    for tag in order(index):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag] + read_variants[tag], db)
            out = subprocess.check_output([sys.executable, "qa/scale-db-concurrency.py"],
                      env={**os.environ, "A5_LOAD_DB": db}, text=True, timeout=90)
            rows = json.loads(out.splitlines()[-1])["results"]
            samples[tag].extend(rows)
            with open("/tmp/a5-pilot.jsonl","a") as f:
                print(json.dumps([index+1,tag,rows]),file=f)
        finally:
            run("drop database rosterqa_a5_load")
failed = []
for operation in ("all","write","roster","health","risk","stats"):
    for queue in (False, True):
        metrics = compare({tag:[r["ms"] + (r["dispatch_ms"] if queue else 0) for r in rows
                        if operation=="all" or r["operation"]==operation] for tag,rows in samples.items()})
        print("PILOT",operation,queue,json.dumps(metrics),flush=True)
        if not metrics["passed"]:
            failed.append((operation,queue))
if failed:
    raise SystemExit(f"Latency gates exceeded: {failed}")

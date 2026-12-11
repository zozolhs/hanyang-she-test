"""Factory-matched psql vs native libpq delivery, compared within each code arm."""
import json
import os
import subprocess
import sys
from roster_a5_common import compare, order, read_variants, run, variants

db = "rosterqa_a5_load"
clients = ("psql", "native")
samples = {client:{tag:[] for tag in variants} for client in clients}
for block in range(24):
    for tag in order(block):
        for client in (clients if block % 2 == 0 else clients[::-1]):
            run("create database rosterqa_a5_load template rosterqa")
            try:
                run(variants[tag]+read_variants[tag],db)
                out = subprocess.check_output([sys.executable,"qa/scale-db-concurrency.py"],
                    env={**os.environ,"A5_LOAD_DB":db,"A5_CLIENT":client},text=True,timeout=90)
                rows=json.loads(out.splitlines()[-1])["results"]
                samples[client][tag].extend(rows)
                with open("/tmp/a5-client.jsonl","a") as raw:
                    print(json.dumps([block+1,tag,client,rows]),file=raw)
            finally:
                run("drop database rosterqa_a5_load")
for client, arms in samples.items():
    for op in ("write","roster","stats","health","risk","all"):
        for include_dispatch in (False,True):
            result=compare({tag:[r["ms"]+(r["dispatch_ms"] if include_dispatch else 0)
                                 for r in rows if op=="all" or r["operation"]==op] for tag,rows in arms.items()})
            print("CLIENT",client,op,include_dispatch,json.dumps(result),flush=True)

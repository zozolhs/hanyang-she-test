"""Paired topology diagnostic. Fixed PostgreSQL CPU set; vary only the sender's CPU set."""
import collections
import json
import os
from pathlib import Path
import subprocess
import sys
from roster_a5_common import compare, order, read_variants, run, variants

available=sorted(os.sched_getaffinity(0))
groups=collections.defaultdict(list)
for cpu in available:
    root=Path(f"/sys/devices/system/cpu/cpu{cpu}/topology")
    key=tuple((root/name).read_text().strip() for name in ("physical_package_id","core_id"))
    groups[key].append(cpu)
cores=list(groups.values())
if len(cores)<2:
    raise SystemExit("two separate physical core groups required for the diagnostic")
server=set(sum(cores[:len(cores)//2],[]))
client=set(available)-server
fmt=lambda ids: ",".join(map(str,sorted(ids)))
container=os.environ["A5_DB_CONTAINER"]
subprocess.run(["docker","update","--cpuset-cpus",fmt(server),container],check=True)
print("CPU_SETS",fmt(server),fmt(client),flush=True)
results={mode:{tag:[] for tag in variants} for mode in ("shared","separate")}
db="rosterqa_a5_load"
for index in range(36):
    for tag in order(index):
        for mode in (("shared","separate") if index%2==0 else ("separate","shared")):
            os.sched_setaffinity(0, server if mode=="shared" else client)
            run("create database rosterqa_a5_load template rosterqa")
            try:
                run(variants[tag]+read_variants[tag],db)
                out=subprocess.check_output([sys.executable,"qa/scale-db-concurrency.py"],
                    env={**os.environ,"A5_LOAD_DB":db},text=True,timeout=90)
                rows=json.loads(out.splitlines()[-1])["results"]
                assert len(rows)==25
                results[mode][tag].extend(rows)
            finally:
                run("drop database rosterqa_a5_load")
for mode,by_tag in results.items():
    for typ in ("health","risk","roster","stats","write","all"):
        metrics=compare({tag:[r["ms"] for r in rows if typ=="all" or r["operation"]==typ]
                         for tag,rows in by_tag.items()})
        print("TOPOLOGY",mode,typ,json.dumps(metrics),flush=True)

"""Synthetic storage-format trial, no production endpoint. Identical logical roster in all arms."""
import json, os, subprocess, sys
from roster_a5_common import read_variants, run, summary, variants

db="rosterqa_a5_load"
sig="public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)"
table="public.hanyang_safety_store"
key="main_v1_roster_master"
meta=f"select md5(to_jsonb(r)::text),pg_column_compression(items),pg_column_size(items) from {table} r where id='{key}'"
# Counterbalance relative order in groups of four.
orders=(("baseline","astra","lz4","slots"),("astra","slots","baseline","lz4"),
        ("slots","lz4","astra","baseline"),("lz4","baseline","slots","astra"))
samples={tag:[] for tag in orders[0]}
for i in range(32):
    for tag in orders[i%4]:
        v="candidate" if tag in ("slots","lz4") else tag
        codec="lz4" if tag=="lz4" else "pglz"
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[v]+read_variants[v],db)
            before=run(meta,db)[0].split("|")
            # Rebuild every arm identically, including the same physical MVCC update.
            run(f"begin;set local default_toast_compression='{codec}';update {table} set items=items::text::jsonb where id='{key}';commit",db)
            persisted=run(meta,db)[0].split("|")
            assert before[0]==persisted[0] and persisted[1]==codec,(before,persisted)
            if codec=="lz4":
                run(f"alter function {sig} set default_toast_compression='lz4'",db)
            if i==0:
                print("FORMAT",tag,persisted[1:],flush=True)
            out=subprocess.check_output([sys.executable,"qa/scale-db-concurrency.py"],env={**os.environ,"A5_LOAD_DB":db},text=True,timeout=90)
            rows=json.loads(out.splitlines()[-1])["results"]
            assert len(rows)==25 and run(meta,db)[0].split("|")[1]==codec
            samples[tag].extend(rows)
        finally:
            run("drop database rosterqa_a5_load")
for typ in ("write","stats","risk","roster","health","all"):
    values={tag:summary([r["ms"] for r in rows if typ=="all" or r["operation"]==typ]) for tag,rows in samples.items()}
    print("CODEC",typ,json.dumps(values),flush=True)

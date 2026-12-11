"""Fixed 48-round crossover. Keep both elapsed clocks and all client results."""
import json
import os
from pathlib import Path
import subprocess
import sys
from roster_a5_common import compare, order, read_variants, run, variants

db = "rosterqa_a5_load"
samples = {tag: [] for tag in variants}
bulk = os.environ.get('A5_BULK_COMMIT') == '1'
for index in range(48 if os.environ.get('A5_COMPARE_PREVIOUS')=='1' else (30 if bulk else 48)):
    for tag in order(index):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag] + read_variants[tag], db)
            if os.environ.get("A5_CODEC_TRIAL")=="1":
                codec="lz4" if tag=="candidate" else "pglz"
                marker="select md5(to_jsonb(s)::text),pg_column_size(items),pg_column_compression(items) from public.hanyang_safety_store s where id='main_v1_roster_master'"
                initial=run(marker,db)[0].split("|")
                run(f"begin;set local default_toast_compression='{codec}';update public.hanyang_safety_store set items=items::text::jsonb where id='main_v1_roster_master';commit",db)
                hydrated=run(marker,db)[0].split("|")
                if hydrated[0]!=initial[0] or hydrated[2]!=codec:
                    raise ValueError("roster storage re-encoding changed logical data")
                if tag=="candidate":
                    run("alter function public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid) set default_toast_compression='lz4'",db)
                if index==0: print("STORAGE",tag,hydrated[1:],flush=True)
            if bulk:
                run(Path("qa/roster-a5-bulk-mixed.sql").read_text(), db)
                history = int(run("select count(*) from public.she_v24_store_history",db)[0])
            out = subprocess.check_output([sys.executable, "qa/scale-db-concurrency.py"],
                      env={**os.environ, "A5_LOAD_DB": db, "A5_BLOCK": str(index)}, text=True, timeout=90)
            rows = json.loads(out.splitlines()[-1])["results"]
            if bulk:
                winner, = [r["client"] for r in rows if r["operation"]=="write" and r["result"]=="ok"]
                verified = run(f"""select s.items = (select jsonb_agg(x||jsonb_build_object('notes','writer-{winner}') order by ord)
                    from jsonb_array_elements(h.previous_row->'items') with ordinality e(x,ord)),
                    s.documents=h.previous_row->'documents',s.users=h.previous_row->'users',
                    (select count(*) from public.she_v24_store_history)={history}+1,
                    (select count(*) from public.she_v24_roster_delta_parts)=20
                    from public.hanyang_safety_store s cross join lateral
                    (select previous_row from public.she_v24_store_history where store_id=s.id order by history_id desc limit 1) h
                    where s.id='main_v1_roster_master'""",db)
                if verified != ["t|t|t|t|t"]:
                    raise ValueError(f"bulk data parity failed {index} {tag} {verified}")
            if os.environ.get("A5_CODEC_TRIAL")=="1":
                encoded=run("select pg_column_compression(items),(select pg_column_compression(previous_row) from public.she_v24_store_history order by history_id desc limit 1) from public.hanyang_safety_store where id='main_v1_roster_master'",db)
                if encoded != [f"{codec}|{codec}"]:
                    raise ValueError(f"unexpected post-commit codecs {encoded}")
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

"""25 real sessions; transmit 20 parts while independent readers remain connected."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import threading
import time
import psycopg2
from roster_a5_common import compare, order, read_variants, run, variants

DB = "rosterqa_a5_load"
KEY = "main_v1_roster_master"
ACTORS = [f"10000000-0000-4000-8000-{i:012d}" for i in (1, 2)]
BATCHES = [f"20000000-0000-4000-8000-{i:012d}" for i in (1, 2)]
SESSION = "a" * 64
STAGE = "select public.she_v24_roster_stage_v2(%s,%s,%s,%s,%s,20,%s)->>'status'"
COMMIT = "select public.she_v24_roster_commit_v2(%s,%s,%s,%s,%s,%s,null,null,10000,%s)->>'status'"
READS = {
    "stats": ("select public.she_v24_statistics(%s,'2025-11')->>'code'", (ACTORS[0],), "200"),
    "risk": ("""select jsonb_array_length(public.she_v24_risk_batch_conditional(
           array(select 'main_v10_chunk_'||g from generate_series(0,14)g),
           (select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store
            where id like 'main_v10_chunk_%%'))->'not_modified')""", (), "15"),
    "roster": ("select jsonb_array_length(items) from public.hanyang_safety_store where id=%s", (KEY,), "10000"),
    "health": ("select count(*) from public.she_v24_health_followup_cases", (), "200"),
}
def session():
    conn = psycopg2.connect(dbname=DB,user="postgres",host="127.0.0.1",connect_timeout=10,
                            options="-c work_mem=3500kB -c statement_timeout=45000")
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute("set role service_role")
    return conn

def round_trip():
    admin = session()
    try:
        with admin.cursor() as cur:
            cur.execute("select updated_at,documents,users,items,to_jsonb(s) from public.hanyang_safety_store s where id=%s",(KEY,))
            version, docs, users, items, prior = cur.fetchone()
            cur.execute("select count(*) from public.she_v24_store_history")
            histories = cur.fetchone()[0]
        if len(items) != 10000:
            raise ValueError("10k fixture required")
        parts = []
        for i in range(2):
            ops = [{"kind":"replace","uid":x["uid"],"item":{**x,"notes":f"writer-{i}"}} for x in items]
            parts.append([json.dumps(ops[n:n+500],ensure_ascii=False,separators=(",",":")) for n in range(0,10000,500)])
        start = []
        barrier = threading.Barrier(25,action=lambda: start.append(time.monotonic()))
        roles = ["upload"]*2 + ["stats"]*8 + ["risk"]*7 + ["roster"]*5 + ["health"]*3
        def worker(i):
            conn = session()
            try:
                with conn.cursor() as cur:
                    barrier.wait(timeout=60)
                    entries = []
                    if i < 2:
                        sent = calls = 0
                        for index, payload in enumerate(parts[i]):
                            cur.execute(STAGE,(ACTORS[i],SESSION,BATCHES[i],version,index,payload))
                            status = cur.fetchone()[0]
                            calls += 1
                            sent += len(cur.query)
                            if status == "conflict":
                                break
                            if status != "ok":
                                raise ValueError(f"unexpected stage result {i} {index} {status}")
                        else:
                            cur.execute(COMMIT,(ACTORS[i],SESSION,version,json.dumps(docs),json.dumps(users),BATCHES[i]))
                            status = cur.fetchone()[0]
                            sent += len(cur.query)
                            calls += 1
                        if status not in ("ok","conflict"):
                            raise ValueError(f"unexpected commit result {status}")
                        entries.append(dict(client=i,op="upload",ms=(time.monotonic()-start[0])*1000,
                                            status=status,sql_bytes=sent,calls=calls))
                    else:
                        op = roles[i]
                        sql, args, expected = READS[op]
                        # Scheduled arrivals cover upload and commit. Preserve any user-side queue.
                        for offset in (0,.15,.40,.80):
                            due = start[0]+offset
                            time.sleep(max(0,due-time.monotonic()))
                            sent_at = time.monotonic()
                            cur.execute(sql,args)
                            value = str(cur.fetchone()[0])
                            ended = time.monotonic()
                            if value != expected:
                                raise ValueError(f"unexpected {op} response {value}")
                            entries.append(dict(client=i,op=op,ms=(ended-due)*1000,
                                service_ms=(ended-sent_at)*1000,calls=1,sql_bytes=len(cur.query)))
                    barrier.wait(timeout=120)
                    return entries
            except BaseException:
                barrier.abort()
                raise
            finally:
                conn.close()
        with ThreadPoolExecutor(max_workers=25) as pool:
            rows = [r for group in pool.map(worker,range(25)) for r in group]
        writers = [r for r in rows if r["op"]=="upload"]
        if sorted(r["status"] for r in writers) != ["conflict","ok"]:
            raise ValueError(f"unexpected writer outcomes {writers}")
        winner, = [r["client"] for r in writers if r["status"]=="ok"]
        with admin.cursor() as cur:
            cur.execute("select items,documents,users,updated_at from public.hanyang_safety_store where id=%s",(KEY,))
            after_items, after_docs, after_users, after_version = cur.fetchone()
            if after_items != [{**x,"notes":f"writer-{winner}"} for x in items] or (after_docs,after_users)!=(docs,users) or after_version<=version:
                raise ValueError("bulk result differs from expected complete roster")
            cur.execute("select count(*) from public.she_v24_store_history")
            if cur.fetchone()[0]!=histories+1:
                raise ValueError("unexpected history length")
            cur.execute("select previous_row,actor_id::text from public.she_v24_store_history order by history_id desc limit 1")
            if cur.fetchone()!=(prior,ACTORS[winner]):
                raise ValueError("recovery snapshot or actor mismatch")
            loser=1-winner
            cur.execute("select public.she_v24_roster_abort_v2(%s,%s,%s)",(ACTORS[loser],SESSION,BATCHES[loser]))
            cur.execute("select count(*) from public.she_v24_roster_delta_parts")
            if cur.fetchone()[0]!=0:
                raise ValueError("unexpected retained upload parts")
        return rows
    finally:
        admin.close()

samples = {tag:[] for tag in variants}
for i in range(30):
    for tag in order(i):
        run("create database rosterqa_a5_load template rosterqa")
        try:
            run(variants[tag]+read_variants[tag],DB)
            rows=round_trip()
            samples[tag].extend(rows)
            with open("/tmp/a5-wire-upload.jsonl","a") as out:
                print(json.dumps([i+1,tag,rows]),file=out)
        finally:
            run("drop database rosterqa_a5_load")
failures=[]
for op in ("upload",*READS,"all"):
    result=compare({tag:[r["ms"] for r in rows if op=="all" or r["op"]==op] for tag,rows in samples.items()})
    print("WIRE_UPLOAD",op,json.dumps(result),flush=True)
    if not result["passed"]:
        failures.append(op)
for tag,rows in samples.items():
    print("CLIENT_SQL_BYTES_CALLS",tag,sum(r["sql_bytes"] for r in rows),sum(r["calls"] for r in rows),flush=True)
if failures:
    raise SystemExit(f"Wire upload gates exceeded: {failures}")

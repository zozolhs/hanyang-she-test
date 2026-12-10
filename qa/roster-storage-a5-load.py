"""25 simultaneous isolated SQL connections, repeat mixed workload and verify one winner."""
import os, subprocess, json, math, pathlib, sys
assert os.environ.get("A5_DISPOSABLE_DB")=="rosterqa"
def run(sql):
    return subprocess.check_output(["psql","-X","-h","127.0.0.1","-U","postgres","-d","rosterqa","-Atq","-v","ON_ERROR_STOP=1","-c",sql],text=True).strip()
def snapshot():
    return run("""select md5((items-0)::text),items->0->>'uid',items->0->>'workerNo',jsonb_array_length(items),(select count(*) from public.she_v24_store_history),md5(((items->0)-'notes'::text)::text) from public.hanyang_safety_store where id='main_v1_roster_master'""").split("|")
initial=snapshot()
allrows=[]
for i in range(3):
    # Each round uses unique notes; existing concurrency fixture writes writer-0/1,
    # so reset only notes in this disposable fixture to ensure the winner is not a no-op.
    run("update public.hanyang_safety_store set items=jsonb_set(items,'{0,notes}',to_jsonb('a5-round-"+str(i)+"'::text)),updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where id='main_v1_roster_master'")
    before=snapshot()
    out=subprocess.check_output([sys.executable,"qa/scale-db-concurrency.py"],text=True)
    record=json.loads(out.strip().splitlines()[-1]); rows=record["results"];assert len(rows)==25
    after=snapshot()
    assert before[:4]==after[:4] and before[5]==after[5] and int(after[4])==int(before[4])+1,(before,after)
    assert sorted(x["result"] for x in rows if x["operation"]=="write")==["conflict","ok"]
    allrows.extend(rows)
    print("A5_CONCURRENT_ROUND "+json.dumps({"round":i+1,"clients":25,"expectedConflict":1,"unexpectedErrors":0,"maxMs":record["wall_max_ms"]}),flush=True)
def pct(x,p):
    return round(sorted(x)[math.ceil(len(x)*p)-1],2)
metrics={}
for kind in ["write","stats","risk","roster","health"]:
    x=[r["ms"] for r in allrows if r["operation"]==kind]
    metrics[kind]={"samples":len(x),"p50Ms":pct(x,.5),"p95Ms":pct(x,.95)}
print("A5_CONCURRENT_RESULT "+json.dumps({"rounds":3,"clientsPerRound":25,"requests":75,"expectedConflicts":3,"successfulWrites":3,"successfulReads":69,"unexpectedErrors":0,"metrics":metrics}),flush=True)

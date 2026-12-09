import subprocess, threading, concurrent.futures, time, os, json
env={**os.environ,"PGOPTIONS":"-c work_mem=3500kB -c statement_timeout=45000"}
base=["psql","-h","127.0.0.1","-U","postgres","-d","rosterqa","-At","-v","ON_ERROR_STOP=1","-c"]
def run(sql):
    t=time.monotonic()
    p=subprocess.run(base+["set role service_role;"+sql],env=env,capture_output=True,text=True,check=True)
    return p.stdout.strip().splitlines()[-1],round((time.monotonic()-t)*1000,2)
version=run("select updated_at from public.hanyang_safety_store where id='main_v1_roster_master';")[0]
actor="10000000-0000-4000-8000-000000000001"
barrier=threading.Barrier(25)
def worker(i):
    barrier.wait()
    if i<2:
        q=f"""select public.she_v24_roster_commit_v2('{actor}',repeat('a',64),'{version}',(select documents from public.hanyang_safety_store where id='main_v1_roster_master'),'[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','w1','item',(select items->0 from public.hanyang_safety_store where id='main_v1_roster_master')||jsonb_build_object('notes','writer-{round_number}-{i}'))),null,10000,null)->>'status';"""
        typ="write"
    elif i<10:
        q=f"select public.she_v24_statistics('{actor}','2025-11')->>'code';";typ="stats"
    elif i<17:
        q="select jsonb_array_length(public.she_v24_risk_batch_conditional(array(select 'main_v10_chunk_'||g from generate_series(0,14)g),(select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store where id like 'main_v10_chunk_%'))->'not_modified');";typ="risk"
    elif i<22:
        q="select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master';";typ="roster"
    else:
        q="select count(*) from public.she_v24_health_followup_cases;";typ="health"
    value,ms=run(q)
    return {"client":i,"operation":typ,"result":value,"ms":ms}
for round_number in range(1,6):
    version=run("select updated_at from public.hanyang_safety_store where id='main_v1_roster_master';")[0]
    barrier=threading.Barrier(25)
    with concurrent.futures.ThreadPoolExecutor(max_workers=25) as pool:
        rows=list(pool.map(worker,range(25)))
    assert sorted(x["result"] for x in rows if x["operation"]=="write")==["conflict","ok"],rows
    assert all(x["result"]=={"stats":"200","risk":"15","roster":"10000","health":"200"}[x["operation"]] for x in rows if x["operation"]!="write"),rows
    assert run("select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master';")[0]=="10000"
    elapsed=sorted(x["ms"] for x in rows)
    print("EXT_25",json.dumps({"round":round_number,"clients":25,"p95_ms":elapsed[23],"max_ms":elapsed[-1],"expected_conflicts":1,"unexpected_errors":0}))
print("PASS 5 rounds, 125 isolated SQL clients, exact row counts and expected write conflicts")

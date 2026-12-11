import subprocess, threading, concurrent.futures, time, os, json, select
from datetime import datetime
env={**os.environ,"PGOPTIONS":"-c work_mem=3500kB -c statement_timeout=45000"}
db=os.environ.get("A5_LOAD_DB","rosterqa")
assert db in ("rosterqa","rosterqa_a5_load")
base=["psql","-X","-h","127.0.0.1","-U","postgres","-d",db,"-At","-v","ON_ERROR_STOP=1","-c"]
def run(sql):
    t=time.monotonic()
    p=subprocess.run(base+["set role service_role;"+sql],env=env,capture_output=True,text=True,check=True)
    return p.stdout.strip().splitlines()[-1],round((time.monotonic()-t)*1000,2)
version=run("select updated_at from public.hanyang_safety_store where id='main_v1_roster_master';")[0]
datetime.fromisoformat(version)  # Reject missing fixtures before launching any worker.
actor="10000000-0000-4000-8000-000000000001"
release_time=[0.0]
def mark_release():
    release_time[0]=time.monotonic()
barrier=threading.Barrier(25,action=mark_release)
def response(session):
    if not select.select([session.stdout],[],[],55)[0]:
        raise TimeoutError("database worker response timed out")
    return session.stdout.readline().strip()

def connected_request(query):
    # One live backend per worker. The readiness marker is emitted only after
    # the service_role session has already executed a query successfully.
    with subprocess.Popen(base[:-1]+["-q"],env=env,stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE,text=True,bufsize=1) as session:
        try:
            session.stdin.write("set role service_role;select pg_backend_pid();\n")
            session.stdin.flush()
            if not response(session).isdigit():
                raise RuntimeError("database session did not become ready")
            barrier.wait(timeout=60)
            start=time.monotonic()
            dispatch_ms=(start-release_time[0])*1000
            session.stdin.write(query+"\n")
            session.stdin.flush()
            result=response(session)
            elapsed=(time.monotonic()-start)*1000
            if not result:
                raise RuntimeError("missing database response")
            # Avoid contention from disconnects while other requests are running.
            barrier.wait(timeout=60)
            return result,round(elapsed,2),round(dispatch_ms,2)
        except BaseException:
            session.kill()
            barrier.abort()
            raise
        finally:
            session.stdin.close()

def native_request(query):
    import psycopg2
    # Same server, session startup options, role and SQL as the psql path.
    with_native = psycopg2.connect(host="127.0.0.1",user="postgres",dbname=db,
                                   options=env["PGOPTIONS"],connect_timeout=10)
    try:
        with_native.autocommit = True
        with with_native.cursor() as cursor:
            cursor.execute("set role service_role")
            cursor.execute("select pg_backend_pid()")
            if not isinstance(cursor.fetchone()[0], int):
                raise RuntimeError("native session not ready")
            barrier.wait(timeout=60)
            start=time.monotonic()
            cursor.execute(query)
            value=str(cursor.fetchone()[0])
            elapsed=(time.monotonic()-start)*1000
            dispatch=(start-release_time[0])*1000
            barrier.wait(timeout=60)
            return value,round(elapsed,2),round(dispatch,2)
    except BaseException:
        barrier.abort()
        raise
    finally:
        with_native.close()

def query_for(i):
    if i<2:
        q=f"""select public.she_v24_roster_commit_v2('{actor}',repeat('a',64),'{version}',(select documents from public.hanyang_safety_store where id='main_v1_roster_master'),'[]',jsonb_build_array(jsonb_build_object('kind','replace','uid','w1','item',(select items->0 from public.hanyang_safety_store where id='main_v1_roster_master')||jsonb_build_object('notes','writer-{i}'))),null,10000,null)->>'status';"""
        typ="write"
        if os.environ.get("A5_BULK_COMMIT") == "1":
            bulk_actor=f"10000000-0000-4000-8000-{i+1:012d}"
            batch=f"20000000-0000-4000-8000-{i+1:012d}"
            q=f"""select public.she_v24_roster_commit_v2('{bulk_actor}',repeat('a',64),'{version}',documents,users,null,null,10000,'{batch}')->>'status' from public.hanyang_safety_store where id='main_v1_roster_master';"""
    elif i<10:
        q=f"select public.she_v24_statistics('{actor}','2025-11')->>'code';";typ="stats"
    elif i<17:
        q="select jsonb_array_length(public.she_v24_risk_batch_conditional(array(select 'main_v10_chunk_'||g from generate_series(0,14)g),(select jsonb_object_agg(id,to_jsonb(updated_at)#>>'{}') from public.hanyang_safety_store where id like 'main_v10_chunk_%'))->'not_modified');";typ="risk"
    elif i<22:
        q="select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master';";typ="roster"
    else:
        q="select count(*) from public.she_v24_health_followup_cases;";typ="health"
    return typ,q

def worker(i):
    typ,q=query_for(i)
    if db=="rosterqa_a5_load":
        value,ms,dispatch_ms=(native_request if os.environ.get("A5_CLIENT")=="native" else connected_request)(q)
    else:
        barrier.wait(timeout=60)
        value,ms=run(q)
        dispatch_ms=None
    return {"client":i,"operation":typ,"result":value,"ms":ms,"dispatch_ms":dispatch_ms,"sql_bytes":len(q.encode()),"result_bytes":len(value.encode())}
if os.environ.get("A5_CLIENT")=="event" and db=="rosterqa_a5_load":
    from roster_a5_event import event_requests
    rows=event_requests(db,env["PGOPTIONS"],[query_for(i) for i in range(25)],int(os.environ["A5_BLOCK"]))
else:
    with concurrent.futures.ThreadPoolExecutor(max_workers=25) as pool:
        rows=list(pool.map(worker,range(25)))
assert sorted(x["result"] for x in rows if x["operation"]=="write")==["conflict","ok"],rows
assert all(x["result"]=={"stats":"200","risk":"15","roster":"10000","health":"200"}[x["operation"]] for x in rows if x["operation"]!="write"),rows
assert run("select jsonb_array_length(items) from public.hanyang_safety_store where id='main_v1_roster_master';")[0]=="10000"
print("PASS 25 concurrent isolated SQL clients; one conflicting write rejected, all reads valid")
print(json.dumps({"clients":25,"wall_max_ms":max(x["ms"] for x in rows),"results":rows},ensure_ascii=False))

"""25 independent libpq sessions; one readiness loop, identical dispatch order across arms."""
import select
import time
import psycopg2
from psycopg2.extensions import POLL_OK, POLL_READ, POLL_WRITE

def collect(connections, ready):
    pending=set(range(len(connections)))
    deadline=time.monotonic()+60
    while pending:
        rd,wr={},{}
        for index in list(pending):
            c=connections[index]
            state=c.poll()
            if state==POLL_OK:
                ready(index)
                pending.remove(index)
            elif state==POLL_READ:
                rd[c.fileno()]=index
            elif state==POLL_WRITE:
                wr[c.fileno()]=index
            else:
                raise RuntimeError(f"unexpected libpq state {state}")
        if pending:
            remaining=deadline-time.monotonic()
            if remaining<=0 or not any(select.select(list(rd),list(wr),[],remaining)):
                raise TimeoutError("timed out waiting for 25 distinct sessions")

def event_requests(db,options,queries,block):
    conns=[]
    started={}
    try:
        for _ in queries:
            conns.append(psycopg2.connect(dbname=db,user="postgres",host="127.0.0.1",
                                          options=options,connect_timeout=10,async_=True))
        collect(conns,lambda _:None)
        cursors=[c.cursor() for c in conns]
        for cur in cursors:
            cur.execute("set role service_role")
        collect(conns,lambda _:None)
        for cur in cursors:
            cur.execute("select pg_backend_pid(),current_user")
        pids=set()
        def verify(index):
            pid,role=cursors[index].fetchone()
            if role!="service_role" or pid in pids:
                raise ValueError("role or independent connection mismatch")
            pids.add(pid)
        collect(conns,verify)
        rows=[None]*len(conns)
        release=time.monotonic()
        for offset in range(len(conns)):
            i=(block+offset)%len(conns)
            started[i]=time.monotonic()
            cursors[i].execute(queries[i][1])
        def receive(i):
            result=str(cursors[i].fetchone()[0])
            end=time.monotonic()
            typ,q=queries[i]
            rows[i]=dict(client=i,operation=typ,result=result,ms=round((end-started[i])*1000,2),
                         dispatch_ms=round((started[i]-release)*1000,2),
                         sql_bytes=len(q.encode()),result_bytes=len(result.encode()))
        collect(conns,receive)
        return rows
    finally:
        for c in conns:
            c.close()

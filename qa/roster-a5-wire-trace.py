"""Disposable trace; measured windows share the runner kernel wall clock."""
import itertools
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from roster_a5_common import read_variants, run, summary, variants

probe = """
create function public.qa_health_clock() returns text language plpgsql set search_path='' as $$
declare received timestamptz:=statement_timestamp(); started timestamptz:=clock_timestamp(); n bigint; ended timestamptz;
begin
 select count(*) into n from public.she_v24_health_followup_cases;
 ended:=clock_timestamp();
 return concat_ws('|',n,extract(epoch from received)*1000000,extract(epoch from started)*1000000,extract(epoch from ended)*1000000);
end $$;
revoke all on function public.qa_health_clock() from public,anon,authenticated;
grant execute on function public.qa_health_clock() to service_role;
"""
src=Path("qa/scale-db-concurrency.py").read_text()
def edit(before,after):
    global src
    if src.count(before)!=1: raise AssertionError(before)
    src=src.replace(before,after)
edit('q="select count(*) from public.she_v24_health_followup_cases;"','q="select public.qa_health_clock();"')
edit('            session.stdin.write(query','            sent=time.time_ns()/1000\n            session.stdin.write(query')
edit('            elapsed=(time.monotonic()-start)*1000','            read=time.time_ns()/1000\n            elapsed=(time.monotonic()-start)*1000')
edit('return result,round(elapsed,2),round(dispatch_ms,2)','return result,round(elapsed,2),round(dispatch_ms,2),sent,read')
edit('value,ms,dispatch_ms=connected_request(q)','value,ms,dispatch_ms,sent,read=connected_request(q)')
edit('    return {"client":i,','''    trace={}
    if typ=="health":
        value,received,started,ended=value.split("|")
        received,started,ended=map(float,(received,started,ended))
        trace={"pre_db":(received-sent)/1000,"setup":(started-received)/1000,
               "count":(ended-started)/1000,"post_count":(read-ended)/1000,
               "total":(read-sent)/1000}
    return {"trace":trace,"client":i,''')
db="rosterqa_a5_load"
with tempfile.TemporaryDirectory() as tmp:
    worker=Path(tmp)/"timed.py";worker.write_text(src)
    samples={tag:[] for tag in variants}
    for i in range(48):
        for tag in list(itertools.permutations(variants))[i%6]:
            run("create database rosterqa_a5_load template rosterqa")
            try:
                run(variants[tag]+read_variants[tag]+probe,db)
                out=subprocess.check_output([sys.executable,str(worker)],text=True,timeout=90,env={**os.environ,"A5_LOAD_DB":db})
                traces=[r["trace"] for r in json.loads(out.splitlines()[-1])["results"] if r["operation"]=="health"]
                assert len(traces)==3 and all(min(t.values())>=0 for t in traces)
                samples[tag].extend(traces)
            finally:
                run("drop database rosterqa_a5_load")
    for tag,rows in samples.items():
        print("WIRE",tag,len(rows),json.dumps({k:summary([r[k] for r in rows]) for k in rows[0]}))
        tail=[r for r in rows if r["total"]>=summary([r["total"] for r in rows])["p95"]]
        print("WIRE_TAIL",tag,{k:sum(r[k] for r in tail)/sum(r["total"] for r in tail) for k in ("pre_db","setup","count","post_count")})

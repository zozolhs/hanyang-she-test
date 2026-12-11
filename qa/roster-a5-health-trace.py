"""Diagnostic instrumentation only; it cannot override the wall-time gate."""
import itertools
import json
import os
import pathlib
import subprocess
import sys
import tempfile
from roster_a5_common import run, read_variants, variants, summary

db="rosterqa_a5_load"
probe="""
create function public.qa_health_timing() returns text language plpgsql
set search_path='' as $$
declare t timestamptz:=clock_timestamp(); n bigint; e timestamptz;
begin
 select count(*) into n from public.she_v24_health_followup_cases;
 e:=clock_timestamp();
 return concat_ws('|',n,extract(epoch from e-t)*1000,extract(epoch from e-statement_timestamp())*1000);
end $$;
revoke all on function public.qa_health_timing() from public,anon,authenticated;
grant execute on function public.qa_health_timing() to service_role;
"""
source=pathlib.Path('qa/scale-db-concurrency.py').read_text()
old='q="select count(*) from public.she_v24_health_followup_cases;";typ="health"'
assert source.count(old)==1
source=source.replace(old,'q="select public.qa_health_timing();";typ="health"')
old='    return {"client":i,'
assert source.count(old)==1
source=source.replace(old,'''    inner=statement=None
    if typ=="health":
        value,inner,statement=value.split("|")
    return {"inner":inner,"statement":statement,"client":i,''')
arms=("astra-A","astra-B","candidate")
perms=list(itertools.permutations(arms)); results={tag:[] for tag in arms}
with tempfile.TemporaryDirectory() as tmp:
    worker=pathlib.Path(tmp)/"trace-worker.py";worker.write_text(source)
    for index in range(36):
        for tag in perms[index%6]:
            variant="astra" if tag.startswith("astra") else tag
            run("create database rosterqa_a5_load template rosterqa")
            try:
                run(variants[variant]+read_variants[variant]+probe,db)
                output=subprocess.check_output([sys.executable,str(worker)],text=True,
                        env={**os.environ,"A5_LOAD_DB":db},timeout=90)
                results[tag].extend(r for r in json.loads(output.splitlines()[-1])["results"] if r["operation"]=="health")
            finally:
                run("drop database rosterqa_a5_load")
for tag,rows in results.items():
    assert len(rows)==108 and all(r["result"]=="200" for r in rows)
    print("HEALTH_TRACE",tag,json.dumps({k:summary([float(r[k]) for r in rows])
          for k in ("inner","statement","ms","dispatch_ms")}),flush=True)

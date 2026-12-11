"""A5: isolated Postgres only. All individual benchmark writes roll back."""
import subprocess, os, json, math, pathlib, time
assert os.environ.get("A5_DISPOSABLE_DB")=="rosterqa", "disposable CI only"
env={**os.environ,"PGOPTIONS":"-c work_mem=3500kB -c statement_timeout=60000"}
base=["psql","-X","-h","127.0.0.1","-U","postgres","-d","rosterqa","-Atq","-v","ON_ERROR_STOP=1"]
def run(sql, db="rosterqa"):
    assert db in ("rosterqa","rosterqa_a5_load")
    cmd=base.copy()
    cmd[cmd.index("rosterqa")]=db
    p=subprocess.run(cmd, input=sql, env=env, text=True, capture_output=True)
    if p.returncode:
        raise RuntimeError(p.stderr)
    return p.stdout.strip().splitlines()
fixture=pathlib.Path("qa/roster-delta-v2-fixture.sql").read_text()
start=fixture.index("CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(")
end=fixture.index("\nrevoke all on function", start)
original=fixture[start:end]
v2=pathlib.Path('supabase/roster-delta-v2-20261209.sql').read_text()
vs=v2.index('create or replace function public.she_v24_roster_commit_v2(')
ve=v2.index('create or replace function public.she_v24_roster_read_delta_v2(',vs)
original='BEGIN;\n'+original+'\n'+v2[vs:ve]+'\nCOMMIT;\n'
candidate=pathlib.Path("supabase/roster-storage-a2-candidate.sql").read_text()

def order(index):
    return ("baseline","candidate") if index % 2 == 0 else ("candidate","baseline")

variants = {"baseline": original, "candidate": candidate}

def summary(values):
    samples = sorted(values)
    return {key: samples[math.ceil(len(samples)*q)-1]
            for key,q in (("p50",.5),("p95",.95),("p99",.99))}

def compare(measurements):
    stats = {tag: summary(values) for tag,values in measurements.items()}
    growth = {q: 100*(value/stats["baseline"][q]-1)
              for q,value in stats["candidate"].items()}
    passed = all(stats["candidate"][q] <= stats["baseline"][q]*limit
                 for q,limit in (("p50",1.03),("p95",1.05)))
    return {"milliseconds": stats, "growth_pct":growth, "passed":passed}

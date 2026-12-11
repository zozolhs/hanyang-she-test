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
apply_start=v2.index('create or replace function public.she_v24_roster_apply_delta_v2(')
apply_end=v2.index('create or replace function public.she_v24_roster_stage_v2(',apply_start)
original='BEGIN;\n'+v2[apply_start:apply_end]+original+'\n'+v2[vs:ve]+'\nCOMMIT;\n'
candidate=pathlib.Path("supabase/roster-storage-a2-candidate.sql").read_text()

# Pin the released QA candidate independently of the working tree.
astra_commit = "d51e32617ca43a09d6600695c7fbb623717cee89"
def pinned(path):
    return subprocess.check_output(["git","show",f"{astra_commit}:{path}"],text=True)

roster_path = "supabase/roster-storage-a2-candidate.sql"
read_path = "supabase/scale-read-optimization-20261209.sql"
old_read = pinned(read_path)
new_read = pathlib.Path("supabase/scale-read-a5-candidate.sql").read_text()
variants = {"baseline": original, "astra": pinned(roster_path), "candidate": candidate}
read_variants = {"baseline":old_read,"astra":old_read,"candidate":new_read}

if os.environ.get("A5_COMPARE_PREVIOUS")=="1":
    previous_commit="976c6021b6af18595093915dd290ca3ba0a72495"
    variants["previous"]=subprocess.check_output(["git","show",previous_commit+":"+roster_path],text=True)
    read_variants["previous"]=subprocess.check_output(["git","show",previous_commit+":supabase/scale-read-a5-candidate.sql"],text=True)

def order(index):
    from itertools import permutations
    orders = tuple(permutations(variants))
    return orders[index % len(orders)]

def summary(values):
    samples = sorted(values)
    return {key: samples[math.ceil(len(samples)*q)-1]
            for key,q in (("p50",.5),("p95",.95),("p99",.99))}

def compare(measurements):
    stats = {tag: summary(values) for tag,values in measurements.items()}
    comparisons = {}
    for reference in measurements:
        if reference=="candidate":
            continue
        ratios = {q:stats["candidate"][q]/v for q,v in stats[reference].items()}
        comparisons[reference] = {"growth_pct":{q:100*(r-1) for q,r in ratios.items()},
                                  "passed":ratios["p50"] <= 1.03 and ratios["p95"] <= 1.05}
    return {"milliseconds": stats, "comparisons":comparisons,
            "passed":all(c["passed"] for c in comparisons.values())}

def verify_apply_parity():
    reference = v2[apply_start:apply_end].replace(
        "function public.she_v24_roster_apply_delta_v2(", "function pg_temp.reference_apply(")
    run(reference + """
    do $$
    declare b jsonb; o jsonb; ordering jsonb; n integer;
    begin
      for b in select value from jsonb_array_elements(
        '[[],[{"uid":"a"},{"uid":"b"}],[{"uid":"b"},{"uid":"a"}],[{"uid":"a"},{"uid":"a"}],
          [{"uid":1},{"uid":"b"}],[{},{"uid":"b"}],[null,{"uid":"b"}],[{"uid":""},{"uid":"b"}]]')
      loop
        for o in select value from jsonb_array_elements(
         '[[],[{"kind":"replace","uid":"b","item":{"uid":"b","v":2}}],
           [{"kind":"replace","uid":"a","item":{"uid":"a","x":1}},{"kind":"replace","uid":"b","item":{"uid":"b","v":3}}],
           [{"kind":"replace","uid":"b","item":{"uid":"b"}},{"kind":"replace","uid":"b","item":{"uid":"b"}}],
           [{"kind":"replace","uid":"b","item":{"uid":"a"}}],[{"kind":"delete","uid":"a"}],
           [{"kind":"add","uid":"c","item":{"uid":"c"}}],[{"kind":"replace","uid":"z","item":{"uid":"z"}}]]')
        loop
          foreach ordering in array array[null::jsonb,'null'::jsonb,'["b","a"]'::jsonb] loop
            for n in 0..3 loop
              if public.she_v24_roster_apply_delta_v2(b,o,ordering,n)
                 is distinct from pg_temp.reference_apply(b,o,ordering,n)
              then raise exception 'A5 apply differential mismatch'; end if;
            end loop;
          end loop;
        end loop;
      end loop;
    end $$;
    """)

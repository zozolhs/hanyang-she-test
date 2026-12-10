"""A5: isolated Postgres only. All individual benchmark writes roll back."""
import subprocess, os, json, math, pathlib, time
assert os.environ.get("A5_DISPOSABLE_DB")=="rosterqa", "disposable CI only"
env={**os.environ,"PGOPTIONS":"-c work_mem=3500kB -c statement_timeout=60000"}
base=["psql","-X","-h","127.0.0.1","-U","postgres","-d","rosterqa","-Atq","-v","ON_ERROR_STOP=1"]
def run(sql):
    p=subprocess.run(base, input=sql, env=env, text=True, capture_output=True, check=True)
    return p.stdout.strip().splitlines()
def load(sql):
    run(sql)
fixture=pathlib.Path("qa/roster-delta-v2-fixture.sql").read_text()
start=fixture.index("CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(")
end=fixture.index("\nrevoke all on function", start)
original=fixture[start:end]
v2=pathlib.Path('supabase/roster-delta-v2-20261209.sql').read_text()
vs=v2.index('create or replace function public.she_v24_roster_commit_v2(')
ve=v2.index('create or replace function public.she_v24_roster_read_delta_v2(',vs)
original='BEGIN;\n'+original+'\n'+v2[vs:ve]+'\nCOMMIT;\n'
candidate=pathlib.Path("supabase/roster-storage-a2-candidate.sql").read_text()
def snapshot():
    return run("""select md5(to_jsonb(s)::text),jsonb_array_length(items),(select count(*) from public.she_v24_store_history),(select count(*) from public.she_v24_roster_delta_parts) from public.hanyang_safety_store s where id='main_v1_roster_master';""")
before=snapshot()
assert before and before[0].split("|")[1]=="10000",before
def measure(n):
    sql=r"""
begin;
set local role service_role;
do $bench$
declare actor uuid:='10000000-0000-4000-8000-000000000001'; sess text:=repeat('a',64); batch uuid:='10000000-0000-4000-8000-000000000099';
 base_row public.hanyang_safety_store%rowtype; ops jsonb; part jsonb; expected jsonb; r jsonb; t timestamptz; stage_ms numeric:=0; commit_ms numeric; total integer; j integer; h bigint; max_part integer:=0;
begin
 select * into strict base_row from public.hanyang_safety_store where id='main_v1_roster_master';
 select count(*) into h from public.she_v24_store_history;
 select jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid','item',x||'{"notes":"A5 benchmark changed"}') order by ord) into ops
 from jsonb_array_elements(base_row.items) with ordinality e(x,ord) where ord<=__N__;
 expected:=public.she_v24_roster_apply_delta_v2(base_row.items,ops,null,10000);
 if expected is null then raise exception 'invalid fixture';end if;
 if __N__=10000 then
  total:=20;
  for j in 0..total-1 loop
   select jsonb_agg(x order by ord) into part from jsonb_array_elements(ops) with ordinality e(x,ord) where ord>j*500 and ord<=(j+1)*500;
   max_part:=greatest(max_part,octet_length(part::text));
   if max_part>1400000 then raise exception 'part too big';end if;
   t:=clock_timestamp();
   r:=public.she_v24_roster_stage_v2(actor,sess,batch,base_row.updated_at,j,total,part);
   stage_ms:=stage_ms+extract(epoch from clock_timestamp()-t)*1000;
   if r->>'status' is distinct from 'ok' then raise exception 'stage %: %',j,r;end if;
  end loop;
  t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(actor,sess,base_row.updated_at,base_row.documents,base_row.users,null,null,10000,batch);
 else
  t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(actor,sess,base_row.updated_at,base_row.documents,base_row.users,ops,null,10000,null);
 end if;
 commit_ms:=extract(epoch from clock_timestamp()-t)*1000;
 if r->>'status' is distinct from 'ok' or (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from expected
 or (select count(*) from public.she_v24_store_history)<>h+1 or exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor)
 then raise exception 'commit parity failure';end if;
 perform set_config('qa.a5.result',jsonb_build_object('stage_ms',stage_ms,'commit_ms',commit_ms,'total_ms',stage_ms+commit_ms,'max_part_bytes',max_part)::text,true);
end $bench$;
select current_setting('qa.a5.result');
rollback;
""".replace("__N__",str(n))
    return json.loads(run(sql)[-1])
def pct(values,p):
    return round(sorted(values)[math.ceil(len(values)*p)-1],3)
results={}
try:
    # Counterbalance the two variants per scenario, preserving the same data.
    for n,reps in [(1,30),(100,30),(10000,5)]:
        variants={"baseline":[],"candidate":[]}
        for k in range(reps+1):
            for tag,body in ([("baseline",original),("candidate",candidate)] if k%2==0 else [("candidate",candidate),("baseline",original)]):
                load(body)
                result=measure(n)
                if k: variants[tag].append(result)
        results[str(n)]={}
        for tag,rows in variants.items():
            results[str(n)][tag]={"iterations":len(rows),"commit_p50_ms":pct([x["commit_ms"] for x in rows],.5),"commit_p95_ms":pct([x["commit_ms"] for x in rows],.95),"total_p50_ms":pct([x["total_ms"] for x in rows],.5),"total_p95_ms":pct([x["total_ms"] for x in rows],.95),"max_part_bytes":max(x["max_part_bytes"] for x in rows)}
        assert snapshot()==before, "benchmark mutated fixture"
        print("A5_SQL_BENCH "+json.dumps({"changed":n,**results[str(n)]}),flush=True)
finally:
    load(candidate)
assert snapshot()==before
print("A5_SQL_PARITY_PASS exact state/history/staging preserved by rollback; candidate restored",flush=True)

from roster_a5_common import compare, json, order, run, variants, verify_apply_parity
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
 base_row public.hanyang_safety_store%rowtype; ops jsonb; part jsonb; expected jsonb; r jsonb; t timestamptz; stage_ms numeric:=0; commit_ms numeric; total integer; j integer; h bigint; max_part integer:=0; wal_start pg_lsn; wal_bytes numeric:=0;
begin
 select * into strict base_row from public.hanyang_safety_store where id='main_v1_roster_master';
 select count(*) into h from public.she_v24_store_history;
 select jsonb_agg(jsonb_build_object('kind','replace','uid',x->>'uid','item',x||'{"notes":"A5 benchmark changed"}') order by ord) into ops
 from jsonb_array_elements(base_row.items) with ordinality e(x,ord) where ord<=__N__;
 select jsonb_agg(case when ord<=__N__ then x||'{"notes":"A5 benchmark changed"}'::jsonb else x end order by ord)
 into expected from jsonb_array_elements(base_row.items) with ordinality e(x,ord);
 if expected is null then raise exception 'invalid fixture';end if;
 if __N__=10000 then
  total:=20;
  for j in 0..total-1 loop
   select jsonb_agg(x order by ord) into part from jsonb_array_elements(ops) with ordinality e(x,ord) where ord>j*500 and ord<=(j+1)*500;
   max_part:=greatest(max_part,octet_length(part::text));
   if max_part>1400000 then raise exception 'part too big';end if;
   wal_start:=pg_current_wal_insert_lsn();
   t:=clock_timestamp();
   r:=public.she_v24_roster_stage_v2(actor,sess,batch,base_row.updated_at,j,total,part);
   stage_ms:=stage_ms+extract(epoch from clock_timestamp()-t)*1000;
   wal_bytes:=wal_bytes+pg_wal_lsn_diff(pg_current_wal_insert_lsn(),wal_start);
   if r->>'status' is distinct from 'ok' then raise exception 'stage %: %',j,r;end if;
  end loop;
  wal_start:=pg_current_wal_insert_lsn();
   t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(actor,sess,base_row.updated_at,base_row.documents,base_row.users,null,null,10000,batch);
 else
  wal_start:=pg_current_wal_insert_lsn();
   t:=clock_timestamp();
  r:=public.she_v24_roster_commit_v2(actor,sess,base_row.updated_at,base_row.documents,base_row.users,ops,null,10000,null);
 end if;
 commit_ms:=extract(epoch from clock_timestamp()-t)*1000;
 wal_bytes:=wal_bytes+pg_wal_lsn_diff(pg_current_wal_insert_lsn(),wal_start);
 if not exists(select 1 from public.she_v24_store_history where store_id=base_row.id and actor_id=actor and previous_row=to_jsonb(base_row))
 or not exists(select 1 from public.hanyang_safety_store where id=base_row.id and documents=base_row.documents and users=base_row.users and updated_at>base_row.updated_at and updated_at=(r->>'updated_at')::timestamptz)
 or r->>'status' is distinct from 'ok' or (select items from public.hanyang_safety_store where id='main_v1_roster_master') is distinct from expected
 or (select count(*) from public.she_v24_store_history)<>h+1 or exists(select 1 from public.she_v24_roster_delta_parts where actor_id=actor)
 then raise exception 'commit parity failure';end if;
 perform set_config('qa.a5.result',jsonb_build_object('wal_bytes',wal_bytes,'stage_ms',stage_ms,'commit_ms',commit_ms,'total_ms',stage_ms+commit_ms,'max_part_bytes',max_part)::text,true);
end $bench$;
select current_setting('qa.a5.result');
rollback;
""".replace("__N__",str(n))
    return json.loads(run(sql)[-1])

verify_apply_parity()
failures = []
try:
    for n, repetitions in ((1,102),(100,102),(10000,30)):
        samples = {tag: [] for tag in variants}
        for index in range(-1,repetitions):
            for tag in order(index):
                run(variants[tag])
                result = measure(n)
                if index >= 0:
                    samples[tag].append(result)
                    with open("/tmp/a5-writes.jsonl","a") as raw:
                        print(json.dumps([n,index+1,tag,result]),file=raw)
        assert snapshot() == before
        metrics = compare({tag:[r["total_ms"] for r in rows] for tag,rows in samples.items()})
        metrics["mean_wal_bytes"] = {tag:sum(r["wal_bytes"] for r in rows)/repetitions
                                     for tag,rows in samples.items()}
        print("A5_GATE", n, json.dumps(metrics), flush=True)
        if not metrics["passed"]:
            failures.append(n)
finally:
    run(variants["candidate"])
assert snapshot() == before
if failures:
    raise SystemExit(f"A5 latency thresholds exceeded: {failures}")

"""Roster merge while another save is still in flight (20261218_roster_save_no_temp.sql).

A request whose base is still the current revision must wait for the in-flight save and then be
decided on the committed row, exactly like the original function: disjoint edits merge, an edit of
the same worker is a conflict, and nothing is lost or duplicated. Runs on the isolated CI database
after qa/roster-save-no-temp-test.sql.
"""
import json, os, subprocess, threading, time

env = {**os.environ, "PGOPTIONS": "-c work_mem=3500kB -c statement_timeout=30000"}
host = os.environ.get("PGHOST", "127.0.0.1")
base = ["psql", "-h", host, "-U", "postgres", "-d", os.environ.get("PGDATABASE", "rosterqa"), "-At", "-v", "ON_ERROR_STOP=1", "-c"]
port = os.environ.get("PGPORT")
if port:
    base[1:1] = ["-p", port]


def run(sql):
    p = subprocess.run(base + [sql], env=env, capture_output=True, text=True, check=True)
    return p.stdout.strip().splitlines()[-1] if p.stdout.strip() else ""


ACTOR_X = "10000000-0000-4000-8000-0000000000e1"
ACTOR_Y = "10000000-0000-4000-8000-0000000000e2"
DOCS = '[{"__schema":"hanyang_roster_v1","itemCount":10000,"updatedAt":"2026-12-18T00:00:00Z","updatedBy":"base"}]'


def reset():
    run(f"""truncate public.she_v24_store_history; delete from public.she_v24_roster_delta_parts;
      delete from public.hanyang_safety_store where id='main_v1_roster_master';
      insert into public.hanyang_safety_store values('main_v1_roster_master','{DOCS}',
       (select jsonb_agg(jsonb_build_object('uid','u'||g,'name','가상'||g,'notes',repeat('x',600)) order by g) from generate_series(1,10000) g),
       '[]','2026-12-18 00:00:00+00');""")
    return run("select updated_at from public.hanyang_safety_store where id='main_v1_roster_master'")


def commit_sql(actor, expected, uid, tag, merge):
    op = json.dumps([{"kind": "replace", "uid": uid, "item": {"uid": uid, "name": tag}}], ensure_ascii=False)
    m = ",true" if merge else ""
    return (f"select public.she_v24_roster_commit_v2('{actor}',repeat('a',64),'{expected}','{DOCS}','[]','{op}',null,10000,null{m})::text")


def scenario(y_uid, x_merge):
    t0 = reset()
    out = {}

    def x():
        # Holds the row lock for 1.5 s before committing.
        out["x"] = run("set role service_role; begin; " + commit_sql(ACTOR_X, t0, "u1", "X", x_merge) + "; select pg_sleep(1.5); commit;")

    def y():
        time.sleep(0.4)
        out["y"] = run("set role service_role; " + commit_sql(ACTOR_Y, t0, y_uid, "Y", True))

    tx, ty = threading.Thread(target=x), threading.Thread(target=y)
    tx.start(); ty.start(); tx.join(); ty.join()
    row = json.loads(run("""select jsonb_build_object('n',jsonb_array_length(items),'u1',items->0->>'name','u2',items->1->>'name',
      'history',(select count(*) from public.she_v24_store_history)) from public.hanyang_safety_store where id='main_v1_roster_master'"""))
    return out, row


out, row = scenario("u2", False)
y = json.loads(out["y"])
assert y.get("status") == "ok" and y.get("merged") is True, out
assert row == {"n": 10000, "u1": "X", "u2": "Y", "history": 2}, row

out, row = scenario("u1", True)
y = json.loads(out["y"])
assert y == {"status": "conflict"}, out
assert row == {"n": 10000, "u1": "X", "u2": "가상2", "history": 1}, row

print("PASS roster merge waits for an in-flight save: disjoint edit merged, same-worker edit conflict, no loss")

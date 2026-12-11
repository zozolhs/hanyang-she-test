"""Disposable fixture: verify report slot lifetime and caller settings."""
import subprocess
from roster_a5_common import base, env, run

actor = "10000000-0000-4000-8000-000000000001"
report = f"public.she_v24_statistics('{actor}','2025-11')"
domain = 1732450105
own_slots = f"(select count(*) from pg_locks where pid=pg_backend_pid() and locktype='advisory' and classid={domain})"

def check(sql, expected):
    actual = run(sql)
    if actual != expected:
        raise RuntimeError(f"report scheduling contract: {actual} != {expected}")

check(f"begin;set local role service_role;select {report}->>'code';select {own_slots};rollback;select {own_slots};",
      ["200","1","0"])
check(f"begin;set local role service_role;set local lock_timeout='20ms';select {report}->>'code';"
      f"select current_setting('lock_timeout'),{own_slots};commit;select {own_slots};",
      ["200","20ms|0","0"])
check(f"begin;set local role service_role;select public.she_v24_statistics(null,'2025-11')->>'code';"
      f"select {own_slots};commit;",["403","0"])
with subprocess.Popen(base,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as holder:
    try:
        holder.stdin.write(f"begin;select pg_advisory_xact_lock({domain},0),pg_advisory_xact_lock({domain},1);\n\\echo HELD\n")
        holder.stdin.flush()
        if holder.stdout.readline().strip()!="|" or holder.stdout.readline().strip()!="HELD":
            raise RuntimeError("failed to reserve both report slots")
        check(f"begin;set local role service_role;set local statement_timeout='9s';select {report}->>'code';"
              f"select current_setting('lock_timeout'),{own_slots};commit;",["200","0|0"])
        check(f"begin;set local role service_role;set local statement_timeout='4s';select {report}->>'code';"
              f"select current_setting('lock_timeout'),{own_slots};commit;",["200","0|0"])
    finally:
        holder.stdin.close()
print("PASS report contention fallback, role check, lock budget and rollback release")

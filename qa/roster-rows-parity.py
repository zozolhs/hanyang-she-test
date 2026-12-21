"""Roster one-row-per-worker parity (20261221_roster_rows.sql).

Runs qa/roster-rows-parity.sql on two databases seeded with the same data, one without the
migration (PARITY_OLD_DB) and one with it (PARITY_NEW_DB), and compares every recorded answer.
Timestamps differ between the two runs, so each distinct timestamp is replaced by its order of
first appearance before comparing.
"""
import json, os, re, subprocess, sys

host = os.environ.get("PGHOST", "127.0.0.1")
port = os.environ.get("PGPORT")
env = {**os.environ, "PGOPTIONS": "-c work_mem=3500kB -c statement_timeout=60000"}


def run(db):
    cmd = ["psql", "-h", host, "-U", "postgres", "-d", db, "-At", "-v", "ON_ERROR_STOP=1", "-q", "-f", "qa/roster-rows-parity.sql"]
    if port:
        cmd[1:1] = ["-p", port]
    p = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if p.returncode:
        sys.exit(f"{db}: {p.stderr}")
    return json.loads(p.stdout.strip().splitlines()[-1])


TS = re.compile(r"\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)")


def normalize(rows):
    seen = {}
    out = []
    for step, label, val in rows:
        text = json.dumps(val, ensure_ascii=False, sort_keys=True)
        # Parse to a canonical instant so '+00' and '+00:00' spellings of the same time match.
        def sub(m):
            raw = m.group(0).replace(" ", "T")
            raw = re.sub(r"([+-]\d{2})$", r"\1:00", raw.replace("Z", "+00:00"))
            raw = re.sub(r"(\.\d*?)0+(?=[+-])", r"\1", raw).replace(".+", "+").replace(".-", "-")
            return seen.setdefault(raw, f"T{len(seen)}")
        out.append((label, TS.sub(sub, text)))
    return out


old = normalize(run(os.environ.get("PARITY_OLD_DB", "labbase")))
new = normalize(run(os.environ.get("PARITY_NEW_DB", "lab")))
bad = 0
for (lo, vo), (ln, vn) in zip(old, new):
    if lo != ln or vo != vn:
        bad += 1
        print(f"DIFF {lo}\n  old: {vo[:600]}\n  new: {vn[:600]}")
if len(old) != len(new):
    bad += 1
    print(f"DIFF row count {len(old)} vs {len(new)}")
print(f"{len(old)} answers compared, {bad} differences")
sys.exit(1 if bad else 0)

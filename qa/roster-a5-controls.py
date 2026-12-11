"""QA-only factorial diagnostic. Each cell retains 25 live connections."""
import itertools
import json
import os
import pathlib
import subprocess
import sys
import tempfile
from roster_a5_common import run, summary

db="rosterqa_a5_load"
# Full-A and full-B intentionally run exactly the same code.
cells=("full-A","full-B","no-writes","no-stats","neither")
source=pathlib.Path("qa/scale-db-concurrency.py").read_text()
# Disable only experimental activity. Use the same response type so the
# read validation for unchanged clients executes in every cell.
needle='    if db=="rosterqa_a5_load":'
assert source.count(needle)==1
source=source.replace(needle,'''    cell=os.environ["A5_CONTROL_CELL"]
    if typ=="stats" and cell in ("no-stats","neither"):
        q="select '200';"
    if typ=="write" and cell in ("no-writes","neither"):
        q="select 'ok';" if i==0 else "select 'conflict';"
'''+needle)
rows={cell:[] for cell in cells}
with tempfile.TemporaryDirectory() as tmp:
    script=pathlib.Path(tmp)/"worker.py"
    script.write_text(source)
    for block in range(30):
        for offset in range(5):
            idx=(block+offset*(1 if block%2==0 else -1))%len(cells)
            cell=cells[idx]
            run("create database rosterqa_a5_load template rosterqa")
            try:
                proc=subprocess.run([sys.executable,str(script)],env={**os.environ,"A5_LOAD_DB":db,"A5_CONTROL_CELL":cell},
                                    capture_output=True,text=True,timeout=90)
                if proc.returncode: raise RuntimeError(proc.stderr)
                sample=json.loads(proc.stdout.splitlines()[-1])["results"]
                rows[cell].extend(sample)
                assert len(sample)==25
            finally:
                run("drop database rosterqa_a5_load")
for cell in cells:
    for kind in ("health","roster","risk"):
        values=[r["ms"] for r in rows[cell] if r["operation"]==kind]
        print("CONTROL",cell,kind,len(values),json.dumps(summary(values)))

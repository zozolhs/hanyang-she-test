"""Recheck the 336-round gate including time queued before client dispatch."""
import json
import math
import sys
from collections import defaultdict
from decimal import Decimal
from itertools import product

tags = ("baseline", "astra", "candidate")
operations = ["write"] * 2 + ["stats"] * 8 + ["risk"] * 7 + ["roster"] * 5 + ["health"] * 3
responses = {"stats": "200", "risk": "15", "roster": "10000", "health": "200"}
samples = defaultdict(list)
seen = set()

with open(sys.argv[1]) as raw:
    for line in raw:
        index, tag, rows = json.loads(line, parse_float=Decimal)
        key = index, tag
        if key in seen or len(rows) != 25 or sorted(r["client"] for r in rows) != list(range(25)):
            raise ValueError(f"duplicate block or missing clients in {key}")
        seen.add(key)
        if sorted(r["result"] for r in rows if r["operation"] == "write") != ["conflict", "ok"]:
            raise ValueError(f"write outcome mismatch in {key}")
        for row in rows:
            op = operations[row["client"]]
            if op != row["operation"] or (op in responses and row["result"] != responses[op]):
                raise ValueError(f"response mismatch in {key}")
            duration, delay = (Decimal(row[field]) for field in ("ms", "dispatch_ms"))
            if not all(v.is_finite() and v >= 0 for v in (duration, delay)):
                raise ValueError(f"invalid timing in {key}")
            for clock, elapsed in (("request", duration), ("from_release", duration + delay)):
                for group in ("all", op):
                    samples[clock, group, tag].append(elapsed)

if seen != set(product(range(1, 337), tags)):
    raise ValueError("incomplete or unexpected benchmark blocks")

failed = []
for clock in ("request", "from_release"):
    for op in ("all", *dict.fromkeys(operations)):
        stats = {}
        for tag in tags:
            values = sorted(samples[clock, op, tag])
            stats[tag] = [values[math.ceil(len(values) * n / 100) - 1] for n in (50, 95, 99)]
        for tag in tags[:2]:
            if any(stats["candidate"][i] > stats[tag][i] * limit
                   for i, limit in enumerate((Decimal("1.03"), Decimal("1.05")))):
                failed.append((clock, op, tag))
        print(clock, op, json.dumps(stats, default=str))
if failed:
    print("Latency gates exceeded:", failed, file=sys.stderr)
    sys.exit(1)

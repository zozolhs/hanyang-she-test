"""Capture the nested aggregate nodes for the real 10k statistics function."""
import json
import subprocess
from roster_a5_common import base, env, read_variants, run, variants

db = "rosterqa_a5_load"
for tag in variants:
    run("create database rosterqa_a5_load template rosterqa")
    try:
        run(variants[tag]+read_variants[tag],db)
        cmd = list(base)
        cmd[cmd.index("rosterqa")] = db
        sql = """
        load 'auto_explain';
        set auto_explain.log_min_duration=0;
        set auto_explain.log_nested_statements=on;
        set auto_explain.log_analyze=on;
        set auto_explain.log_buffers=on;
        set auto_explain.log_timing=on;
        set auto_explain.log_format=json;
        set auto_explain.log_level=notice;
        set role service_role;
        select public.she_v24_statistics('10000000-0000-4000-8000-000000000001','2025-11')->>'code';
        """
        proc = subprocess.run(cmd,input=sql,text=True,capture_output=True,check=True,env=env)
        if proc.stdout.strip()!="200":
            raise ValueError("unexpected stats response")
        docs = []
        for section in proc.stderr.split("plan:"):
            start=section.find("{")
            if start!=-1:
                try:
                    obj,_=json.JSONDecoder().raw_decode(section[start:])
                except ValueError:
                    continue
                if "Plan" in obj:
                    docs.append(obj)
        nested = [doc for doc in docs if "confirmedKeys" in doc.get("Query Text","")]
        if len(nested)!=1:
            raise ValueError(f"expected one detailed roster aggregation in {len(docs)} plans")
        with open(f"/tmp/a5-nested-{tag}.json","w") as out:
            json.dump(nested[0],out)
        def visit(node):
            loops=node["Actual Loops"]
            if node.get("Subplan Name") or node["Node Type"] in ("Sort","HashAggregate","Function Scan"):
                print("NODE",tag,node.get("Subplan Name",node["Node Type"]),node["Actual Rows"],loops,
                      node["Actual Total Time"],node.get("Temp Written Blocks",0),flush=True)
            for child in node.get("Plans",[]):
                visit(child)
        visit(nested[0]["Plan"])
    finally:
        run("drop database rosterqa_a5_load")

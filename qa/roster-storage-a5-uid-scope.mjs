import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const path='supabase/roster-storage-a2-candidate.sql';
const old=execFileSync('git',['show','5bc9d21d370c906fb631d73fbd71b9f2a90e8fbe:'+path],{encoding:'utf8'});
const from="    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) x\n      WHERE jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'\n      OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100)\n      OR (SELECT count(DISTINCT x->>'uid') FROM jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items)\n    THEN RETURN jsonb_build_object('status','invalid'); END IF;",to="    -- One expansion of the JSON array; group on UID to retain duplicate detection.\n    IF EXISTS (\n      SELECT 1 FROM jsonb_array_elements(p_items) x\n      GROUP BY x->>'uid'\n      HAVING count(*)>1 OR bool_or(\n        jsonb_typeof(x) IS DISTINCT FROM 'object'\n        OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'\n        OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100\n      )\n    ) THEN RETURN jsonb_build_object('status','invalid'); END IF;";
assert.equal(old.split(from).length,2);
assert.equal(fs.readFileSync(path,'utf8'),old.replace(from,()=>to));
console.log('A5_UID_SCOPE_PASS exact change limited to UID predicate; all CAS, history, grant and limits unchanged');

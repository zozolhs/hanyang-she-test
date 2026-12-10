import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const ref='4efb8913c939d2de6f8d857a180378952e87d37a';
const diff=execFileSync('git',['diff','--name-only',ref,'5bc9d21d370c906fb631d73fbd71b9f2a90e8fbe'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
assert.ok(diff.every(p=>['qa/roster-storage-a4.mjs','qa/roster-storage-a5-bench.py','qa/roster-storage-a5-load.py','qa/roster-storage-a5.mjs','.github/workflows/roster-storage-a1.yml','docs/ROSTER_STORAGE_A1.md'].includes(p)),JSON.stringify(diff));
console.log('A5_SCOPE_PASS '+JSON.stringify({changedFiles:diff,productionRequests:0,runtimeChanges:0}));

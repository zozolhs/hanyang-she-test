import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
const ref='bbc8f695a82d37438a4ac98f25682c70558e9bcd';
const diff=execFileSync('git',['diff','--name-only',ref,'4efb8913c939d2de6f8d857a180378952e87d37a'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
assert.ok(diff.every(p=>['qa/roster-storage-a3.mjs','qa/roster-storage-a4.mjs','qa/roster-storage-a4-sql-test.sql','.github/workflows/roster-storage-a1.yml','docs/ROSTER_STORAGE_A1.md'].includes(p)),JSON.stringify(diff));
for(const p of ['she-v24-index.js','v24-portal.js','education-dashboard-core.js','education-workflow.js','health_followup-secure.js','health-check-core.js','roster-smart-view.js','performance.js','statistics.js','risk-core.js','onepage-dashboard-core.js','portal-master.js','supabase/functions/she-v24-extension-v2/index.ts','supabase/functions/she-v24-store/index.ts']){
 const old=execFileSync('git',['show',ref+':'+p],{encoding:'utf8',maxBuffer:8*1024*1024});
 assert.equal(fs.readFileSync(p,'utf8'),old,p);
}
await import('./roster-storage-a5-uid-scope.mjs');
console.log('A4_RUNTIME_PARITY '+JSON.stringify({unchangedRuntime:true,changedFiles:diff,productionRequests:0}));

import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const base='78c5f5d3bc75b05f5b5c335c04cdfabfcbc02944';
const old=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8',maxBuffer:8*1024*1024});
const files=execFileSync('git',['ls-files','*.html'],{encoding:'utf8'}).trim().split('\n');
let count=0;
for(const p of files){
 const previous=old(p),next=fs.readFileSync(p,'utf8');
 const expected=previous.replace(/(she-v24-index|v24-portal)\.js\?v=[A-Za-z0-9-]+/g,'$1.js?v=20261211-roster-a6');
 assert.equal(next,expected,p);
 if(next!==previous)count++;
}
assert.equal(count,20);
const a6Validated='106e8d1cca00b7a9509efe62554b2cee5f421776';
const diff=execFileSync('git',['diff','--name-only',base,a6Validated],{encoding:'utf8'}).trim().split('\n');
assert.ok(diff.every(p=>files.includes(p)||['tests/admin-access-snapshot.mjs','.github/workflows/roster-delta-v2.yml','.github/workflows/roster-storage-a1.yml','docs/ROSTER_STORAGE_A1.md','docs/ROSTER_STORAGE_A6_RELEASE.md','qa/roster-storage-a6.mjs','qa/roster-storage-a6-edge.mjs','qa/roster-storage-a6-rollback.sql','qa/roster-storage-a6-wire.sql','supabase/roster-storage-a6-rollback-candidate.sql'].includes(p)),JSON.stringify(diff));
const a5Files=new Set(['qa/roster-a5-distribution.sql','supabase/scale-read-a5-candidate.sql','qa/roster-a5-diagnose.py','supabase/roster-storage-a6-rollback-candidate.sql','qa/roster-storage-a5-bench.py','qa/roster-storage-a5-load.py','qa/roster_a5_common.py','qa/roster-storage-a5-internal-cas.sql','qa/scale-db-concurrency.py','qa/roster-storage-a6.mjs','supabase/roster-storage-a2-candidate.sql','.github/workflows/roster-storage-a1.yml','docs/ROSTER_STORAGE_A1.md']);
const a5Diff=execFileSync('git',['diff','--name-only',a6Validated,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
assert.ok(a5Diff.every(p=>a5Files.has(p)),JSON.stringify(a5Diff));
console.log('A6_CACHE_SCOPE_PASS '+JSON.stringify({pages:count,exactHtmlExceptVersion:true,runtimeJsUnchanged:true,productionRequests:0}));

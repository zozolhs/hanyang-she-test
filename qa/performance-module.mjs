import {tightFile} from "../tests/tight-source.mjs";
import {readPortalSource} from '../tests/portal-source.mjs';
import {readRosterSource} from '../tests/roster-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
for(const name of ['performance-menu.js','performance.js','she-v24-index.js','roster-smart-view.js','nonconformity.js','permission-v2-ui.js','ehs-workspace.js'])new vm.Script(fs.readFileSync(name,'utf8'));
for(const name of ['index.html','roster.html','nonconformity.html','performance.html','performance-detail.html']){const s=name==='index.html'?readPortalSource():name==='roster.html'?readRosterSource():fs.readFileSync(name,'utf8');for(const m of s.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);}
const landing=fs.readFileSync('performance.html','utf8'),p=fs.readFileSync('performance-detail.html','utf8'),sql=fs.readFileSync('supabase/performance-20261204.sql','utf8'),roster=fs.readFileSync('roster-smart-view.js','utf8'),nc=tightFile("nonconformity.js");
assert.match(landing,/id="accidentOpen"/);assert.match(landing,/id="penaltyOpen"/);assert.match(landing,/class="health-hero"/);assert.doesNotMatch(landing,/id="rows"/);assert.match(p,/id="perfMenuLink"/);assert.doesNotMatch(p,/id="(?:accidentTab|penaltyTab)"|role="tablist"/);assert.match(tightFile("performance.js"),/if\(!can\(tab\)\)\{lock\(/);
assert.doesNotMatch(p,/보고서|증빙자료|통계|엑셀/);
assert.match(sql,/abs\(q\.issued_on-p\.issued_on\)<60/);assert.match(sql,/AND active RETURNING/);assert.match(sql,/NOT coalesce\(h\.active,false\)/);assert.match(sql,/CREATE TRIGGER she_perf_nc_sync/);assert.match(sql,/ON CONFLICT\(source_id\)/);
assert.match(roster,/paintPerfHistory\(side,rec,title\)/);assert.match(roster,/worker_history/);assert.match(nc,/worker_key/);assert.match(sql,/REVOKE ALL ON FUNCTION/);
console.log('Performance module static syntax, isolation, persistent holds, scoped roster detail and NC source key: PASS');

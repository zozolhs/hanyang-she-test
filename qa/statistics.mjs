import {tightFile} from "../tests/tight-source.mjs";
import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
for(const f of ['statistics.js','she-v24-index.js','ehs-workspace.js','permission-v2-ui.js'])new vm.Script(fs.readFileSync(f,'utf8'));
const s=fs.readFileSync('statistics.html','utf8'),j=tightFile("statistics.js"),sql=fs.readFileSync('supabase/statistics-20261204.sql','utf8');
for(const m of j.matchAll(/\$\("([^"]+)"\)/g))assert.ok(s.includes('id="'+m[1]+'"'),m[1]);
assert.match(j,/status!=="approved"/);assert.match(sql,/status='approved'/);assert.match(sql,/maintenance_mode IS TRUE/);assert.match(fs.readFileSync("she-v24-index.js","utf8"),/if\(mod==="statistics"\)return !write/);assert.match(sql,/count\(DISTINCT worker_key\)/);assert.match(sql,/confirmedKeys/);assert.match(sql,/samsungStartDate/);assert.match(sql,/REVOKE ALL/);assert.match(j,/연동 준비 중/);console.log('Statistics scope, monthly identity aggregation, UI wiring and syntax PASS');
assert.match(j,/r\.resigned/);assert.match(sql,/'resigned'/);assert.match(j,/conic-gradient/);assert.match(j,/function bars/);assert.match(s,/입·퇴사 현황/);

assert.match(j,/function paintCompanies/);assert.match(j,/한양이엔지/);assert.match(sql,/'companies'/);assert.doesNotMatch(j,/bars\("performanceRows","선택 월 사고·패널티 건수"/);assert.match(s,/id="safeCompany"/);assert.match(s,/id="eduCompany"/);

assert.match(sql,/'five_scope'/);assert.match(sql,/'five_course_counts'/);assert.match(j,/e\.five_scope\?\.target/);assert.match(j,/e\.five_course_counts\?\.\[k\]/);assert.match(j,/pie\("regularRows","선택 월 정기교육 이수율",n,e.active\)/);

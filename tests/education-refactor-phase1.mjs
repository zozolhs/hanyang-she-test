import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {readEducationSource,educationManifest} from './education-source.mjs';
const baseline=execFileSync('git',['show','762a59d7eb480227f067fac44cc44f4f92e7637e:dashboard.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const actual=readEducationSource();assert.equal(actual,baseline,'All original dashboard content and position must be byte-identical');
for(const m of actual.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
const html=fs.readFileSync('dashboard.html','utf8');console.log('EDU_PHASE1_PARITY',JSON.stringify({before:Buffer.byteLength(baseline),after:Buffer.byteLength(html),assets:educationManifest.reduce((n,x)=>n+fs.statSync(x.path).size,0),linesBefore:baseline.split('\n').length,linesAfter:html.split('\n').length,exact:true}));

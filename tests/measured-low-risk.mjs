import {readHealthSource} from './health-source.mjs';
import {readOnepageSource} from './onepage-source.mjs';
import {readRosterSource} from './roster-source.mjs';
import {readEducationSource} from './education-source.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read=p=>p==="health_check.html"?readHealthSource():p==="onepage-integrated.html"?readOnepageSource():p==='roster.html'?readRosterSource():p==='dashboard.html'?readEducationSource():fs.readFileSync(p,'utf8');
function part(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
for(const p of ["onepage-integrated.html","roster.html","dashboard.html","risk.html","health_check.html","recurrence.html","law.html"])for(const m of read(p).matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1],{filename:p});
for(const [p,name,end] of [['roster.html','bindRosterSearchInput','function debounceRosterSearch'],['dashboard.html','bindEducationSearchInput','    function debounceParticipant']]){
 const bind=new Function(part(read(p),'function '+name,end)+';return '+name)();
 const handlers={};const input={addEventListener(k,fn){handlers[k]=fn;}};
 let queued=false,runs=0,cancels=0;bind(input,()=>{queued=true;},()=>{queued=false;cancels++;});
 const tick=()=>{if(queued){runs++;queued=false;}};
 handlers.input({isComposing:false});handlers.compositionstart();tick();assert.equal(runs,0);
 for(let i=0;i<6;i++){handlers.input({isComposing:true});tick();}assert.equal(runs,0);
 handlers.compositionend();handlers.input({isComposing:false});tick();assert.equal(runs,1);
 handlers.input({isComposing:false});tick();assert.equal(runs,2);assert.equal(cancels,1);
 console.log('IME_PARITY',p,'six intermediate searches -> zero; final and normal input retained');
}
const nodes=[],timers=new Map();let id=0;
const window={};const document={createElement(){return {remove(){this.removed=true;}};},head:{appendChild(n){nodes.push(n);}}};
vm.runInNewContext(read('ehs-deferred-libs.js'),{window,document,setTimeout(fn,ms){assert.equal(ms,25000);timers.set(++id,fn);return id;},clearTimeout(i){timers.delete(i);}});
const first=window.EHSLibs.ensure('xlsx'),same=window.EHSLibs.ensure('xlsx');assert.equal(first,same);assert.equal(nodes.length,1);
const late=nodes[0].onload;[...timers.values()][0]();await assert.rejects(first,/시간이 초과/);assert.equal(nodes[0].removed,true);assert.equal(timers.size,0);
const retry=window.EHSLibs.ensure('xlsx');assert.equal(nodes.length,2);late();assert.equal(timers.size,1);
window.XLSX={ok:true};nodes[1].onload();assert.equal(await retry,window.XLSX);assert.equal(timers.size,0);
assert.equal(await window.EHSLibs.ensure('xlsx'),window.XLSX);assert.equal(nodes.length,2);
delete window.XLSX;const err=window.EHSLibs.ensure('xlsx');nodes[2].onerror();await assert.rejects(err,/다운로드하지 못했습니다/);assert.equal(timers.size,0);
const again=window.EHSLibs.ensure('xlsx');nodes[3].onload();await assert.rejects(again,/초기화하지 못했습니다/);
assert.equal(timers.size,0);console.log('LOADER_TIMEOUT_PARITY coalescing, timeout, late callback, retry, failed load PASS');

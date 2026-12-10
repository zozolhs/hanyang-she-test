import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=readRosterSource();
const get=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j);};
const ctx=vm.createContext({window:{crypto:{randomUUID:()=>Math.random().toString()}},getTodayDate:()=> '2026-12-08',isWelderJob:job=>job==='용접공'});
vm.runInContext(get('const FIELD_DEFS =','const CLASS_TO_EDU')+get('function strictDate(s) {','function addCalendarMonths')+get('function rosterCommonKey','function readServerRecords')+get('function normalizedRosterNumber','function rosterAuditSummary')+get('function rosterBatchText','function bindTableEvents')+';globalThis.api={mergeRosterImport,normalizeRecord,rosterCurrentlyResigned}',ctx);
const {mergeRosterImport:merge,normalizeRecord:normalize,rosterCurrentlyResigned:resigned}=ctx.api;
const base={uid:'a',workerNo:'12345678',name:'가상인원',birth:'900101',company:'기존업체',job:'배관공',process:'배관',phone:'01012345678',resignDate:'2026-11-20',rehireDate:'',eduCommon:'2026-11-01 8h',eduCrane:'2026-11-01 8h',educationBatch:'1차',samsungStartDate:'2026-11-02',notes:'보존'};
const incoming={workerNo:'12345678',name:'가상인원',birth:'1990-01-01',company:'신규업체',job:'용접공',process:'PCW',rehireDate:'2026-12-08',eduCommon:'2026-12-08 8h',phone:'01099999999'};
for(const mode of ['protect','latest']){
 const result=merge([base],[incoming],{mode});const r=result.records[0];
 assert.equal(result.records.length,1);assert.equal(result.stats.updatedRehire,1);assert.equal(result.rehireChanges.length,1);assert.equal(r.uid,'a');assert.equal(r.company,'신규업체');assert.equal(r.job,'용접공');assert.equal(r.process,'PCW');assert.equal(r.rehireDate,'2026-12-08');assert.equal(r.resignDate,base.resignDate);assert.equal(r.eduCommon,base.eduCommon);assert.equal(r.eduCrane,base.eduCrane);assert.equal(r.phone,base.phone);assert.equal(r.educationBatch,'1차');assert.equal(r.samsungStartDate,base.samsungStartDate);assert.equal(r.notes,base.notes);assert.equal(resigned(r),false);assert.equal(normalize(r).employmentHistory[0].previous.company,'기존업체');assert.equal(merge([r],[incoming],{mode}).stats.updatedRehire,0);
 for(const change of [{birth:''},{name:''},{workerNo:''},{rehireDate:'2026-11-20'},{rehireDate:'2026-12-09'},{company:''},{resignDate:'2026-11-19'}]){const x=merge([base],[{...incoming,...change}],{mode});assert.equal(x.stats.updatedRehire,0);assert.equal(x.records[0].company,base.company);}
 assert.equal(merge([{...base,resignDate:''}],[incoming],{mode}).stats.updatedRehire,0);
 assert.equal(merge([], [incoming],{mode}).records.length,0);
 assert.equal(merge([base],[incoming,incoming],{mode}).stats.updatedRehire,0);
 assert.equal(merge([base],[{...incoming,rehireDate:''}],{mode}).records[0].company,base.company);
 const blank=merge([base],[{...incoming,job:'',process:''}],{mode}).records[0];assert.equal(blank.job,'');assert.equal(blank.process,'');
}
const second={...base,uid:'b',workerNo:'12345679',name:'가상인원2',birth:'900102'};
const secondIncoming={...incoming,workerNo:'12345679',name:'가상인원2',birth:'900102'};
const newWorker={uid:'c',workerNo:'12345680',name:'신규인원',birth:'900103',company:'신규업체'};
for(const mode of ['protect','latest']){
 const current=[base,second],upload=[incoming,secondIncoming,newWorker];
 const plan=merge(current,upload,{mode});
 assert.equal(plan.rehireChanges.length,2);assert.equal(plan.rehireChanges[0].order,0);assert.equal(plan.rehireChanges[1].order,1);
 for(const approved of [[],[0],[1],[0,1]]){
   const result=merge(current,upload,{mode,approvedRehireOrders:new Set(approved)});
   assert.equal(result.stats.updatedRehire,approved.length);assert.equal(result.stats.excludedRehire,2-approved.length);
   assert.equal(result.records.length,3);assert.equal(result.stats.added,1);
   for(let i=0;i<2;i++){
     const r=result.records[i];
     assert.equal(r.company,approved.includes(i)?'신규업체':'기존업체');
     assert.equal(r.rehireDate,approved.includes(i)?'2026-12-08':'');
     assert.equal(r.employmentHistory?.length||0,approved.includes(i)?1:0);
     assert.equal(r.eduCommon,base.eduCommon);
   }
 }
}
assert.equal(base.company,'기존업체');assert.equal(resigned(base),true);
assert.ok(html.includes("'전체 선택'"));assert.ok(html.includes("'전체 해제'"));assert.ok(html.includes('approvedRehireOrders:approval'));assert.ok(html.includes('rosterState.revision!==importRevision'));
console.log('Roster rehire regression PASS');

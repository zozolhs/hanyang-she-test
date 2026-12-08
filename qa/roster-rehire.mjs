import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=fs.readFileSync('roster.html','utf8');
const get=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j);};
const ctx=vm.createContext({window:{crypto:{randomUUID:()=>Math.random().toString()}},getTodayDate:()=> '2026-12-08',isWelderJob:job=>job==='용접공'});
vm.runInContext(get('const FIELD_DEFS =','const CLASS_TO_EDU')+get('function strictDate(s) {','function addCalendarMonths')+get('function normalizeRecord(record)','function readServerRecords')+get('function normalizedRosterNumber','function rosterAuditSummary')+get('function rosterBatchText','function parseRosterBatchSheets')+';globalThis.api={mergeRosterImport,normalizeRecord,rosterCurrentlyResigned}',ctx);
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
assert.equal(base.company,'기존업체');assert.equal(resigned(base),true);
assert.ok(html.includes("'재입사 변경 승인'"));assert.ok(html.includes('rosterState.revision!==importRevision'));
console.log('Roster rehire regression PASS');

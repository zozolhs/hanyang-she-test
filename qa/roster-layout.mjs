import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const html=readRosterSource();
const part=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return html.slice(i,j);};
const ctx=vm.createContext({window:{crypto:{randomUUID:()=> 'uid'}},isWelderJob:job=>job==='용접공'});
vm.runInContext(part('const FIELD_DEFS =','const CLASS_TO_EDU')+part('function rosterCommonKey','function readServerRecords')+part('function rosterEducationParts','function paintRosterEducationParts')+part('const ROSTER_EXPORT_COLUMNS','function rosterExcelConditionalRules')+';globalThis.api={normalizeRecord,rosterCommonKey,syncRosterCommon,makeRosterExportMatrix,FIELD_DEFS,ROSTER_EXPORT_KEYS}',ctx);
const a=ctx.api;assert.equal(a.rosterCommonKey('관리감독자 (협력사)'),'eduCommonSupervisor');assert.equal(a.rosterCommonKey('배관공'),'eduCommonOther');
const old=a.normalizeRecord({uid:'a',job:'관리감독자 (협력사)',eduCommon:'2026-12-09 8h'});assert.equal(old.eduCommonSupervisor,'2026-12-09 8h');assert.equal(old.eduCommonOther,'');
old.job='배관공';a.syncRosterCommon(old);assert.equal(old.eduCommon,'');assert.equal(old.eduCommonSupervisor,'2026-12-09 8h');
const next=a.normalizeRecord({...old,eduCommon:'2026-12-09 4h'});assert.equal(next.eduCommonOther,'2026-12-09 4h');assert.equal(next.eduCommonSupervisor,'2026-12-09 8h');
const matrix=a.makeRosterExportMatrix([next]);assert.equal(matrix[0][a.ROSTER_EXPORT_KEYS.indexOf('eduCommonSupervisor:hours')],'(h)');assert.equal(matrix[1][a.ROSTER_EXPORT_KEYS.indexOf('eduCommonSupervisor:hours')],8);assert.equal(matrix[1][a.ROSTER_EXPORT_KEYS.indexOf('eduCommonOther:hours')],4);
assert.ok(a.FIELD_DEFS.findIndex(x=>x.key==='process')===a.FIELD_DEFS.findIndex(x=>x.key==='educationType')+1);
assert.ok(a.FIELD_DEFS.findIndex(x=>x.key==='eduClosed')===a.FIELD_DEFS.findIndex(x=>x.key==='eduCrane')+1);
assert.ok(a.FIELD_DEFS.findIndex(x=>x.key==='employeeId')===a.FIELD_DEFS.findIndex(x=>x.key==='notes')+1);
console.log('New roster layout, common-role projection and export values PASS');
assert.equal((html.match(/<\/html>/g)||[]).length,1);
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(!/\bsrc=/.test(m[1])&&m[2].trim()&&!/type=["']application\/json/.test(m[1]))new vm.Script(m[2]);
}
const fakeXlsx={utils:{sheet_to_json:s=>s.matrix},SSF:{parse_date_code:()=>null}};
const parserCtx=vm.createContext({window:{crypto:{randomUUID:()=>Math.random().toString()},XLSX:fakeXlsx},XLSX:fakeXlsx,isWelderJob:job=>job==='용접공',getTodayDate:()=> '2026-12-09'});
vm.runInContext(part('const FIELD_DEFS =','const CLASS_TO_EDU')+part('function strictDate(s) {','function addCalendarMonths')+part('function rosterCommonKey','function readServerRecords')+part('const ROSTER_IMPORT_ALIASES','/* 중복 방지:')+part('function normalizedRosterNumber','function rosterAuditSummary')+part('function rosterBatchText','function bindTableEvents')+';globalThis.api={parseExcelWorkbook,mergeRosterImport}',parserCtx);
const p=parserCtx.api;
const header=['근로번호','이름','생년월일','업체명','직종','차수','교육시작일','관리감독자 공통','(h)','기타부서 공통','(h)','MSDS','(h)','운반','(h)','밀폐','(h)','정기안전교육'];
const b1=['00123456','가상A','900101','A','관리감독자 (협력사)','8차','2026-12-01','2026-12-02',8,'','','2026-12-03',2,'2026-12-04',4,'2026-12-05',3,'2026-12-06'];
const b2=['00123457','가상B','900102','B','배관공','9차','2026-12-01','','','2026-12-02',6,'2026-12-03',1,'2026-12-04',8,'2026-12-05',2,'2026-12-06'];
const parsed=p.parseExcelWorkbook({SheetNames:['8차'],Sheets:{'8차':{matrix:[header,b1,b2]}}});
assert.equal(parsed.records.length,2);const [r1,r2]=parsed.records;
assert.equal(r1.workerNo,'00123456');assert.equal(r1.eduCommonSupervisor,'2026-12-02 8h');assert.equal(r1.eduCommon,'2026-12-02 8h');assert.equal(r1.eduCommonOther,'');assert.equal(r1.eduMsds,'2026-12-03 2h');assert.equal(r1.eduClosed,'2026-12-05 3h');assert.equal(r1.eduRegular,'2026-12-06');assert.equal(r1.educationBatch,'8차');
assert.equal(r2.eduCommonOther,'2026-12-02 6h');assert.equal(r2.educationBatch,'');assert.ok(r2.__batchConflict);
const repeat=p.parseExcelWorkbook({SheetNames:['연명부'],Sheets:{'연명부':{matrix:a.makeRosterExportMatrix([r1,r2])}}});
assert.equal(repeat.records[0].eduCommonSupervisor,r1.eduCommonSupervisor);assert.equal(repeat.records[1].eduMsds,r2.eduMsds);assert.equal(repeat.records[0].eduClosed,r1.eduClosed);assert.equal(repeat.records[0].educationBatch,'8차');
const legacy=p.parseExcelWorkbook({SheetNames:['7차'],Sheets:{'7차':{matrix:[['근로번호','이름','생년월일','직종','공통','DATE'],['00123458','가상C','900103','관리감독자(협력사)',4,'2026-12-01']]}}});
assert.equal(legacy.records[0].eduCommonSupervisor,'2026-12-01 4h');
const merged=p.mergeRosterImport([r1],[{...r1,educationBatch:'9차',eduCommonSupervisor:'2026-12-08 8h',eduCommon:'2026-12-08 8h'}],{mode:'latest'});
assert.equal(merged.records[0].educationBatch,'8차');assert.equal(merged.records[0].eduCommonSupervisor,'2026-12-08 8h');
console.log('Full inline syntax and synthetic split-column Excel round trip PASS');

const mobileCss=fs.readFileSync('mobile-roster.css','utf8');assert.ok(mobileCss.includes('td[data-roster-field="workerNo"]'));assert.ok(mobileCss.includes('td[data-roster-field="name"]'));assert.ok(html.includes('td.dataset.rosterField=f.key'));console.log('Mobile identity cell mapping PASS');

const footerMatrix=[[],...a.makeRosterExportMatrix([r1,r2]),[3],[],['','입문','보수','수료'],['',1,1,0],['','총 인원'],['',2]];
const footerParsed=p.parseExcelWorkbook({SheetNames:['연명부'],Sheets:{'연명부':{matrix:footerMatrix}}});
assert.equal(footerParsed.records.length,2);assert.equal(footerParsed.records[0].workerNo,'00123456');
assert.equal(a.makeRosterExportMatrix([r1])[1][a.ROSTER_EXPORT_KEYS.indexOf('eduCommonOther:hours')],0);
assert.match(html,/pendingEducationParts:new Map\(\)/);assert.match(html,/restoreRosterEducationDraft\(input,record.uid,field.key\)/);
assert.match(html,/if\(rosterView.pendingEducationParts.size\)/);
console.log('Summary excluded from import; zero hour cells and partial-entry safeguards PASS');

const supplierHeaders=['NO','근로번호','이름','생년월일','성별','혈액형','교육구분','업체명','직종','차수','교육시작일','홍채등록일','연락처','기종','재입사여부','건설업경력 1년미만 여부','안전모','조끼','안전화 사이즈','자격인증(교육예정포함)','비고'];
const supplierRow=(name,birth,batch,flag,rehire='O',qualification='자격예정')=>[1,'',name,birth,'남','O(+) 형','수료','가상업체','공사관리자 (협력사)',batch,20260101,20260102,'01012341234','삼성',rehire,flag,'안전모값','조끼값',270,qualification,'가상비고'];
const supplierBook=(rows,sheet='1차수')=>({SheetNames:[sheet],Sheets:{[sheet]:{matrix:[supplierHeaders,...rows]}}});
const supplier=p.parseExcelWorkbook(supplierBook([supplierRow('가상D','960711','1차수','o'),supplierRow('가상E','960712','','x','X'),supplierRow('가상F','960713','2차수','잘못된값'),supplierRow('가상G','960714','','','')]));
assert.equal(supplier.records.length,4);
const [sr1,sr2,sr3,sr4]=supplier.records;
for(const [key,value] of Object.entries({workerNo:'',name:'가상D',birth:'960711',gender:'남',blood:'O(+) 형',educationType:'수료',company:'가상업체',job:'공사관리자 (협력사)',educationBatch:'1차',educationStartDate:'2026-01-01',samsungStartDate:'2026-01-02',phone:'01012341234',phoneModel:'삼성',experienceUnder1:'O',qualificationStatus:'자격예정',notes:'가상비고'}))assert.equal(sr1[key],value,key);
for(const r of supplier.records){
 for(const k of ['rehireDate','resignDate','process','eduCommon','eduCommonSupervisor','eduCommonOther','edu13ho','edu38ho','eduMsds','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed','eduRegular','employeeId'])assert.equal(r[k],'',k);
 assert.ok(!JSON.stringify(r).includes('안전모값'));assert.ok(!JSON.stringify(r).includes('조끼값'));
}
assert.equal(sr1.__importIssues.length,0);assert.equal(sr2.__importIssues.length,0);assert.equal(sr2.experienceUnder1,'X');assert.equal(sr2.educationBatch,'1차');
assert.equal(sr3.educationBatch,'');assert.equal(sr3.experienceUnder1,'');assert.equal(sr3.__importIssues.length,2);assert.equal(sr4.experienceUnder1,'');
const existing=a.normalizeRecord({...sr1,workerNo:'00001234',experienceUnder1:'X',educationBatch:'3차',process:'배관',eduRegular:'2026-12-08',edu13ho:'2026-12-07 8h',rehireDate:'2026-01-01'});
for(const mode of ['protect','latest']){
 const m=p.mergeRosterImport([existing],[sr1],{mode,today:'2026-12-09'});
 assert.equal(m.records.length,1);assert.equal(m.records[0].workerNo,'00001234');assert.equal(m.records[0].experienceUnder1,'X');assert.equal(m.records[0].educationBatch,'3차');assert.equal(m.records[0].process,'배관');assert.equal(m.records[0].eduRegular,'2026-12-08');assert.equal(m.records[0].edu13ho,'2026-12-07 8h');assert.equal(m.records[0].rehireDate,'2026-01-01');assert.equal(m.rehireChanges.length,0);
}
const newSupplier=p.mergeRosterImport([], [sr1,sr2],{mode:'protect',today:'2026-12-09'});assert.equal(newSupplier.records.length,2);
const dateRehire=p.parseExcelWorkbook({SheetNames:['명단'],Sheets:{명단:{matrix:[['근로번호','이름','생년월일','업체명','직종','재입사여부','재입사일자'],['00001234','가상D','960711','가상업체','배관공','X',20261201]]}}});
assert.equal(dateRehire.records[0].rehireDate,'2026-12-01');assert.equal(dateRehire.records[0].__importIssues.length,0);
const noBatch=p.parseExcelWorkbook(supplierBook([supplierRow('가상H','960715','','O')],'명단'));assert.equal(noBatch.records[0].educationBatch,'');
console.log('Supplier form: O/X, ignored rehire/PPE, batch variants, qualification, date rehire and existing protection PASS');

assert.equal((html.match(/class="highlight-col roster-hours-column">\(h\)<\/th>/g)||[]).length,10);assert.match(html,/td\.classList\.add\('roster-date-column'\)/);assert.match(html,/hc\.classList\.add\('roster-hours-column'\)/);assert.match(html,/min-width:112px;padding-left:5px;padding-right:5px/);assert.match(html,/min-width:46px;padding-left:3px;padding-right:3px/);console.log('Full roster date/hour minimum widths and mobile breakpoint PASS');

assert.match(html,/<th width="110" class="roster-worker-no-column">근로번호<\/th>/);assert.match(html,/#dataTable td\[data-roster-field="workerNo"\] input\[data-field="workerNo"\]\{min-width:88px/);assert.match(html,/if \(f.key === 'workerNo'\) input.maxLength = 32;/);console.log('Worker number column minimum width and unchanged input length PASS');

assert.match(html,/<th width="140" class="roster-phone-column">연락처<\/th>/);
assert.match(html,/input\[data-field="phone"\]\{min-width:122px/);
vm.runInContext('globalThis.phoneApi={formatRosterPhone,rosterPhoneEditValue,isSameRosterField}',parserCtx);
const ph=parserCtx.phoneApi;
assert.equal(ph.formatRosterPhone('01011111234'),'010-1111-1234');
assert.equal(ph.formatRosterPhone('010-1111-1234'),'010-1111-1234');
assert.equal(ph.formatRosterPhone('02-123-4567'),'02-123-4567');
assert.equal(ph.formatRosterPhone(''),'');
assert.equal(ph.rosterPhoneEditValue('010-1111-1234','01011111234'),'01011111234');
assert.equal(ph.rosterPhoneEditValue('01011111234','010-1111-1234'),'010-1111-1234');
assert.equal(ph.rosterPhoneEditValue('010-2222-3333','01011111234'),'01022223333');
assert.equal(ph.rosterPhoneEditValue('','01011111234'),'');
assert.ok(ph.isSameRosterField('phone','01011111234','010-1111-1234'));
assert.ok(!ph.isSameRosterField('phone','01011111234','01011111235'));
assert.match(html,/f.key==='phone'\?formatRosterPhone\(data.phone\)/);
assert.match(html,/field.key==='phone'\?formatRosterPhone\(record.phone\)/);
assert.match(html,/input.value=formatRosterPhone\(rec.phone\)/);
console.log('Compact worker number width and display-only mobile number formatting PASS');

assert.match(html,/<th width="116" class="roster-notes-column">비고<\/th>/);
assert.match(html,/input\[data-field="notes"\]\{min-width:98px;padding-left:5px;padding-right:5px\}/);
assert.match(html,/if \(f.key === 'notes'\) input.title = '특이사항 기록';/);
assert.ok(98-10-2>=6*13);
console.log('Notes field minimum space for six Korean characters; no length limit added PASS');

assert.match(html,/<th width="86" class="roster-process-column">공종<\/th>/);
assert.match(html,/<th width="72" class="roster-phone-model-column">기종<\/th>/);
assert.match(html,/input\[data-field="process"\]\{min-width:72px;padding-left:5px;padding-right:5px\}/);
assert.match(html,/input\[data-field="phoneModel"\]\{min-width:58px;padding-left:5px;padding-right:5px\}/);
assert.ok(72-10-2>=4*13);
assert.ok(58-10-2>=3*13);
console.log('Compact process and phone model columns retain minimum text space PASS');

assert.match(html,/<th width="100" class="roster-company-column">업체명<\/th>/);
assert.match(html,/<th width="140" class="roster-job-column">직종<\/th>/);
assert.match(html,/input\[data-field="company"\]\{min-width:84px;padding-left:5px;padding-right:5px\}/);
assert.match(html,/input\[data-field="job"\]\{min-width:124px;padding-left:5px;padding-right:5px\}/);
assert.ok(84-10-2>=5*13);
assert.ok(124-10-2>=8*13);
console.log('Compact company and job columns retain minimum Korean text space PASS');

assert.match(html,/<th width="72" class="roster-name-column">이름<\/th>/);
assert.match(html,/input\[data-field="name"\]\{min-width:58px;padding-left:5px;padding-right:5px\}/);
assert.ok(58-10-2>=3*13);
console.log('Compact name column retains minimum space for three Korean characters PASS');

assert.match(html,/<th width="82" class="roster-birth-column">생년월일<\/th>/);
assert.match(html,/<th width="48" class="roster-gender-column">성별<\/th>/);
assert.match(html,/<th width="98" class="roster-blood-column">혈액형<\/th>/);
assert.match(html,/input\[data-field="birth"\]\{min-width:68px;padding-left:4px;padding-right:4px/);
assert.match(html,/input\[data-field="gender"\]\{min-width:34px;padding-left:3px;padding-right:3px/);
assert.match(html,/input\[data-field="blood"\]\{min-width:84px;padding-left:4px;padding-right:4px/);
assert.ok(68-8-2>=6*9);
assert.ok(34-6-2>=13);
assert.ok(84-8-2>=7*10);
console.log('Compact birth, gender and blood type columns retain text space PASS');

vm.runInContext('globalThis.emp={rosterManualEmploymentPlan,rosterEmploymentTimeline}',parserCtx);
const emp=parserCtx.emp;
let worker=a.normalizeRecord({uid:'history',workerNo:'123456789',name:'가상근로자',birth:'900101',company:'가상A',process:'배관',job:'배관공'});
const apply=(key,date)=>{const p=emp.rosterManualEmploymentPlan(worker,key,date,'2026-12-09');assert.ok(p&&!p.reason,JSON.stringify(p));worker.employmentHistory=[...(worker.employmentHistory||[]),p];worker[key]=p.next[key];return p;};
assert.equal(apply('resignDate','2026-03-01').type,'resign');
assert.equal(apply('rehireDate','2026-04-01').type,'rehire');
assert.equal(apply('resignDate','2026-08-01').type,'resign');
assert.equal(apply('rehireDate','2026-09-01').type,'rehire');
assert.equal(worker.employmentHistory.length,4);assert.equal(emp.rosterManualEmploymentPlan(worker,'rehireDate','2026-09-01','2026-12-09'),null);
assert.ok(emp.rosterManualEmploymentPlan(worker,'rehireDate','2026-07-01','2026-12-09').reason);
assert.equal(emp.rosterEmploymentTimeline(worker).filter(r=>r.kind==='퇴사').length,2);
assert.equal(emp.rosterEmploymentTimeline(worker).filter(r=>r.kind==='재입사').length,2);
assert.equal(apply('rehireDate','2026-09-02').type,'correction');
assert.ok(emp.rosterEmploymentTimeline(worker).some(r=>r.kind==='재입사 정정'));
assert.equal(a.normalizeRecord(worker).employmentHistory.length,5);
const popupJs=fs.readFileSync('roster-person-popup.js','utf8');new vm.Script(popupJs);
assert.match(html,/row\._rosterNumberButton=numberButton/);
assert.match(html,/window\.openRosterPersonPopup\?\.\(btn\.closest\('tr'\)\?\.dataset\.uid\)/);
assert.match(popupJs,/popup\.showModal\(\)/);
assert.match(popupJs,/c\.worker_uid===rec\.uid/);
assert.match(popupJs,/permit\('health_followup'\)/);
assert.match(popupJs,/document\.addEventListener\('she:session-reset',close\)/);
assert.ok(!popupJs.includes('nonconformity'));
console.log('Manual employment history, correction, NO popup and scoped read permissions PASS');

assert.equal(emp.rosterEmploymentTimeline(worker).filter(r=>r.kind==='재입사').length,2);
assert.ok(emp.rosterEmploymentTimeline(worker).some(r=>r.kind==='재입사 (정정 전)'&&r.date==='2026-09-01'));
const mixed=p.mergeRosterImport([worker],[{...worker,rehireDate:'2026-12-01'}],{mode:'protect',today:'2026-12-09'});assert.equal(mixed.stats.updatedRehire,0);
apply('resignDate','2026-11-01');
const nextMixed=p.mergeRosterImport([worker],[{...worker,rehireDate:'2026-12-01',company:'가상B'}],{mode:'protect',today:'2026-12-09',approvedRehireOrders:new Set([0])});
assert.equal(nextMixed.stats.updatedRehire,1);
assert.equal(emp.rosterEmploymentTimeline(nextMixed.records[0]).filter(r=>r.kind==='재입사').length,3);
assert.equal(emp.rosterEmploymentTimeline(nextMixed.records[0]).filter(r=>r.kind==='퇴사').length,3);
// Simulate the modal's DOM, session revocation, identity routing and late asynchronous responses.
class PopupNode{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.isConnected=true;this.open=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this[k]=v;}
 addEventListener(k,f){this.events[k]=f;}
 showModal(){this.open=true;}
 close(){this.open=false;}
 remove(){this.isConnected=false;}
 focus(){}
}
const fakeBody=new PopupNode('body'),eventMap=new Map();
const fakeDoc={body:fakeBody,activeElement:new PopupNode('button'),createElement:t=>new PopupNode(t),addEventListener:(k,f)=>eventMap.set(k,f)};
const fakeRecord={uid:'popup-1',workerNo:'123456789',name:'가상인원',company:'가상업체',process:'배관',phone:'01011111234'};
const profile={id:'tester'},state={authorized:true,ready:true,user:profile};
let requests=[],resolvePerf;
const apiWindow={SHESEC:{profile,permit:(p,k)=>k==='accident'||k==='penalty',performance:(action,args)=>{requests.push({action,args});return new Promise(r=>resolvePerf=r);}}};
const mockCtx=vm.createContext({document:fakeDoc,window:apiWindow,rosterState:state,rosterView:{records:[fakeRecord],byId:new Map([[fakeRecord.uid,fakeRecord]])},verifyRosterAccess:async()=>true,FIELD_DEFS:a.FIELD_DEFS,ROSTER_DISPLAY_EDU_KEYS:[],rosterEmploymentTimeline:()=>[],rosterCurrentlyResigned:()=>false,formatRosterPhone:ph.formatRosterPhone,parseEducation:()=>({}),isWelderJob:()=>false,normalizedRosterNumber:String,rosterHealthAvailable:()=>false,rosterHealthLabel:()=>''});
vm.runInContext(popupJs,mockCtx);
await apiWindow.openRosterPersonPopup(fakeRecord.uid);
const fakeDialog=fakeBody.children.at(-1);
assert.equal(fakeDialog.open,true);assert.equal(requests.length,1);assert.equal(requests[0].args.worker_key,'worker:123456789');
eventMap.get('she:session-reset')();assert.equal(fakeDialog.open,false);assert.equal(fakeDialog.isConnected,false);assert.equal(fakeDialog.children.length,0);
resolvePerf({accident_allowed:true,accidents:[{occurred_on:'2026-12-01',circumstance:'late response'}]});await Promise.resolve();await Promise.resolve();
assert.equal(fakeDialog.children.length,0);
state.authorized=false;await apiWindow.openRosterPersonPopup(fakeRecord.uid);assert.equal(requests.length,1);
console.log('Mixed manual/Excel history, corrected dates, simulated modal and session revocation PASS');

// Live sync: a focused but unchanged input and read-only popup must not block,
// while real deferred edits and unsaved changes must remain protected.
const liveRecord={uid:'live',name:'가상인원',rehireDate:'2026-12-01',phone:'01011111234',educationBatch:'1차'};
const liveInput={dataset:{field:'name'},value:liveRecord.name,readOnly:false,disabled:false,matches:()=>true,closest:()=>({dataset:{uid:'live'}})};
let liveDialog=false;
const liveState={authorized:true,ready:true,dirty:false,saving:false,importing:false,autosavePaused:false};
const liveDoc={activeElement:liveInput,querySelector:()=>liveDialog?{}:null};
const liveView={byId:new Map([['live',liveRecord]]),pendingEducationParts:new Map()};
const liveCtx=vm.createContext({document:liveDoc,rosterState:liveState,rosterView:liveView,formatRosterPhone:ph.formatRosterPhone});
vm.runInContext(part('function rosterFocusedInput','async function loadRoster')+';globalThis.live={rosterAutoSyncSafe,rosterFocusedDraft}',liveCtx);
const live=liveCtx.live;
assert.equal(live.rosterAutoSyncSafe(),true);
liveInput.dataset.field='rehireDate';liveInput.value='2026-12-0';assert.equal(live.rosterAutoSyncSafe(),false);
liveInput.value=liveRecord.rehireDate;assert.equal(live.rosterAutoSyncSafe(),true);
liveInput.dataset.field='phone';liveInput.value='010-1111-1234';assert.equal(live.rosterAutoSyncSafe(),true);
liveInput.dataset.field='educationBatch';liveInput.value='2';assert.equal(live.rosterAutoSyncSafe(),false);
liveInput.readOnly=true;assert.equal(live.rosterAutoSyncSafe(),true);
for(const k of ['dirty','saving','importing','autosavePaused']){liveState[k]=true;assert.equal(live.rosterAutoSyncSafe(),false,k);liveState[k]=false;}
liveView.pendingEducationParts.set('live::edu',{});assert.equal(live.rosterAutoSyncSafe(),false);liveView.pendingEducationParts.clear();
liveDialog=true;assert.equal(live.rosterAutoSyncSafe(),false);liveDialog=false;
assert.match(html,/dialog\[open\]:not\(#rosterPersonPopup\)/);
assert.match(html,/focused\.blur\(\);\s*if\(!rosterAutoSyncSafe\(\)\|\|rosterState\.revision!==revision/);
assert.match(part('function deleteSelectedRows','function updateRowNumbers'),/markDirty\(\);\s*[\s\S]*?if\(!rosterState\.autosavePaused\)void saveRoster\(false\)/);
assert.match(html,/ROSTER_SYNC_DELAY=200,ROSTER_SYNC_BUSY_DELAY=1000,ROSTER_SYNC_ERROR_DELAY=2000/);
assert.match(html,/syncReady\?60000:15000/);
assert.match(html,/if\(rosterSyncTimer\|\|rosterSyncRunning\|\|!rosterSyncPending\.size\|\|document\.hidden\)return/);
assert.match(html,/rosterState\.serverTimestamp !== undefined|rosterState\.serverTimestamp!==base/);
const bridge=fs.readFileSync('she-v24-index.js','utf8');new vm.Script(bridge);
assert.match(bridge,/syncScope==='roster'\?300:700/);
assert.match(bridge,/if\(syncScope==="roster"&&previousRef\)setTimeout\(\(\)=>\{if\(current\(\)&&rtProof&&!scopeJoinRef\)joinScope\(\)/);
console.log('Live roster sync: safe focus, draft protection, fast deletion, retry and conditional reconciliation PASS');

// Execute the production scheduler using deterministic timers and mock server reads.
const tasks=[],readCalls=[];
let mockSafe=true,mockFail=false,mockWait=null,clock=100000;
const scheduleState={ready:true,authorized:true,dirty:false,saving:false,importing:false,autosavePaused:false};
const scheduleDoc={hidden:false};
const scheduleView={pendingEducationParts:new Map()};
const scheduleWindow={SHESEC:{syncReady:true}};
const scheduleCtx=vm.createContext({document:scheduleDoc,window:scheduleWindow,rosterState:scheduleState,rosterView:scheduleView,rosterAutoSyncSafe:()=>mockSafe,rosterFocusedDraft:()=>false,$:()=>({dataset:{kind:'success'}}),setSaveStatus:()=>{},console:{warn(){}},Date:{now:()=>clock},setTimeout:(f,delay)=>{const task={f,delay};tasks.push(task);return task;},loadRoster:async()=>{readCalls.push('roster');if(mockFail)throw Error('mock network failure');if(mockWait)await mockWait;return true;},refreshRosterHealth:async()=>{readCalls.push('roster_flags');}});
vm.runInContext(part('let rosterSyncPending=new Set()',"document.addEventListener('she:sync-change'")+';globalThis.sync={scheduleRosterSync,rosterCatchupInterval,pending:()=>[...rosterSyncPending]}',scheduleCtx);
const sync=scheduleCtx.sync;
const fire=()=>{const task=tasks.shift();assert.ok(task);return task.f();};
assert.equal(sync.rosterCatchupInterval(),60000);scheduleWindow.SHESEC.syncReady=false;assert.equal(sync.rosterCatchupInterval(),15000);
sync.scheduleRosterSync(['roster']);sync.scheduleRosterSync(['roster']);assert.equal(tasks.length,1);assert.equal(tasks[0].delay,200);
mockSafe=false;await fire();assert.equal(readCalls.length,0);assert.equal(tasks[0].delay,1000);
mockSafe=true;await fire();assert.deepEqual(readCalls,['roster']);assert.equal(tasks.length,0);
mockFail=true;sync.scheduleRosterSync(['roster']);await fire();assert.equal(tasks[0].delay,2000);
await fire();assert.equal(tasks[0].delay,4000);mockFail=false;await fire();assert.equal(tasks.length,0);
let releaseRead;mockWait=new Promise(r=>releaseRead=r);
sync.scheduleRosterSync(['roster']);const inProgress=fire();sync.scheduleRosterSync(['roster']);sync.scheduleRosterSync(['roster_flags']);assert.equal(tasks.length,0);
releaseRead();mockWait=null;await inProgress;assert.equal(tasks[0].delay,200);await fire();assert.equal(tasks.length,0);assert.deepEqual(readCalls.slice(-3),['roster','roster','roster_flags']);
scheduleDoc.hidden=true;sync.scheduleRosterSync(['roster']);assert.equal(tasks.length,0);
scheduleDoc.hidden=false;sync.scheduleRosterSync([]);await fire();assert.equal(tasks.length,0);
console.log('Deterministic live-sync scheduler: coalescing, protected retry, exponential backoff, in-flight notification and visibility recovery PASS');

assert.equal(a.rosterCommonKey('공사관리자 (협력사)'),'eduCommonSupervisor');
assert.equal(a.normalizeRecord({uid:'qa-construction',job:'공사관리자(협력사)',eduCommon:'2026-12-09 4h'}).eduCommonSupervisor,'2026-12-09 4h');
console.log('PASS construction manager common education mapping');
const construction=p.parseExcelWorkbook({SheetNames:['7차'],Sheets:{'7차':{matrix:[['근로번호','이름','생년월일','직종','공통','DATE'],['00123459','가상D','900104','공사관리자(협력사)',4,'2026-12-01']]}}});
assert.equal(construction.records[0].eduCommonSupervisor,'2026-12-01 4h');
assert.equal(construction.records[0].eduCommonOther,'');
assert.equal(construction.records[0].eduCommon,'2026-12-01 4h');
const target=a.normalizeRecord({uid:'qa-construction-existing',workerNo:'00123459',name:'가상D',birth:'900104',job:'공사관리자 (협력사)'});
const cm=p.mergeRosterImport([target],construction.records,{mode:'latest'});
assert.equal(cm.records[0].eduCommonSupervisor,'2026-12-01 4h');
assert.equal(cm.records[0].eduCommonOther,'');
assert.equal(cm.records[0].eduCommon,'2026-12-01 4h');
const cf=vm.createContext({});vm.runInContext(part('function rosterExcelConditionalRules','// Export-only cell fill')+';globalThis.rules=rosterExcelConditionalRules',cf);
assert.equal(cf.rules('A3','B3',false).length,2);
assert.equal(cf.rules('A3','B3',true).length,3);
assert.ok(!JSON.stringify(cf.rules('A3','B3',false)).includes('FFFEE2E2'));
console.log('PASS construction manager Excel import/overwrite and MSDS conditional format');


const legacyConstruction=a.normalizeRecord({uid:'legacy-c',job:'공사관리자(협력사)',eduCommon:'2026-12-01 4h',eduCommonOther:'2026-12-01 4h',eduCommonSupervisor:''});
assert.equal(legacyConstruction.eduCommonSupervisor,'2026-12-01 4h');assert.equal(legacyConstruction.eduCommonOther,'');assert.equal(legacyConstruction.eduCommon,'2026-12-01 4h');
assert.equal(a.normalizeRecord({...legacyConstruction,eduCommonOther:'2026-10-01 8h'}).eduCommonOther,'2026-10-01 8h');
assert.equal(a.normalizeRecord({uid:'other',job:'배관공',eduCommon:'2026-12-01 4h',eduCommonOther:'2026-12-01 4h'}).eduCommonOther,'2026-12-01 4h');
console.log('PASS legacy exact-value relocation; distinct historical value and other jobs preserved');

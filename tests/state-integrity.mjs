import {readRosterSource} from './roster-source.mjs';
import {readEducationSource} from './education-source.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read=p=>p==='roster.html'?readRosterSource():p==='dashboard.html'?readEducationSource():fs.readFileSync(p,'utf8');
function part(s,a,b){let i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
const r=read('roster.html'),d=read('dashboard.html');
for(const p of ['roster.html','dashboard.html'])for(const m of read(p).matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1],{filename:p});
new vm.Script(read('roster-smart-view.js'));
vm.runInNewContext(part(r,'function rosterReadStillCurrent','async function loadRoster')+part(r,'function rosterSelectionNotice','function applyDateToSelected')+`
const rosterState={authorized:true,readSerial:2,revision:4,serverTimestamp:'v1',user:{id:'A'},saving:false,importing:false};
const rosterView={pendingEducationParts:new Map()};let focused=false;function rosterFocusedDraft(){return focused;}
const valid=()=>rosterReadStillCurrent(2,4,'v1','A','[]');
assert.ok(valid());rosterState.revision++;assert.ok(!valid());rosterState.revision--;
rosterState.readSerial++;assert.ok(!valid());rosterState.readSerial--;
rosterView.pendingEducationParts.set('w::edu',{date:'x'});assert.ok(!valid());rosterView.pendingEducationParts.clear();
focused=true;assert.ok(!valid());focused=false;rosterState.saving=true;assert.ok(!valid());rosterState.saving=false;
rosterState.authorized=false;assert.ok(!valid());rosterState.authorized=true;rosterState.user.id='B';assert.ok(!valid());
assert.equal(rosterSelectionNotice(10000,10000),'');assert.match(rosterSelectionNotice(50,20),/30명/);
`,{assert});
const loadRoster=part(r,'function rosterReadStillCurrent','async function saveRoster');
await vm.runInNewContext('(async()=>{'+loadRoster+`
let pending=[];const rosterState={authorized:true,readSerial:0,revision:1,serverTimestamp:'v1',user:{id:'A'},saving:false,importing:false,hasServerRow:true,dirty:true,client:{from(){return {select(){return this},eq(){return this},maybeSingle(){return new Promise(resolve=>pending.push(resolve));}}}}};
const rosterView={pendingEducationParts:new Map()};let focused=false;function rosterFocusedDraft(){return focused;}function rosterAutoSyncSafe(){return true;}function verifyRosterAccess(){return true;}function setSaveStatus(){}const ROSTER_CONFIG={table:'t',rosterRow:'r'};
const read=loadRoster(true);rosterState.revision++;pending.shift()({data:{updated_at:'v2'}});assert.equal(await read,false);assert.equal(rosterState.dirty,true);assert.equal(rosterState.serverTimestamp,'v1');
const a=loadRoster(true),b=loadRoster(true);const old=pending.shift(),newest=pending.shift();old({data:{updated_at:'v2'}});assert.equal(await a,false);rosterState.authorized=false;newest({data:{updated_at:'v3'}});assert.equal(await b,false);assert.equal(rosterState.serverTimestamp,'v1');
rosterState.authorized=true;const missing=loadRoster(true);pending.shift()({data:null});await assert.rejects(missing,/화면 자료를 유지/);assert.equal(rosterState.dirty,true);
})()
`,{assert});
const refresh=part(d,'async function refreshAll(','function showReport()');
await vm.runInNewContext('(async()=>{'+refresh+`
const state={dirty:true,revision:1,savePaused:true,authorized:true},calls=[],notices=[];
const node={textContent:'old'};function $(id){return node;}function notify(m){notices.push(m);}function confirm(){return true;}
async function verifyAccess(){return true;}
async function fetchSchedule(force,auto,discard){calls.push([force,auto,discard,state.dirty]);return false;}
async function fetchRoster(){return true;}
await refreshAll({force:true});assert.equal(state.dirty,true);assert.equal(state.savePaused,true);assert.equal(node.textContent,'old');assert.equal(notices.length,1);assert.deepEqual(calls[0],[true,false,true,true]);assert.equal(state.reloadInProgress,false);
})()
`,{assert});
const fetchSchedule=part(d,'async function fetchSchedule(','async function saveSchedule(');
await vm.runInNewContext('(async()=>{'+fetchSchedule+`
let resolves=[];const state={authorized:true,user:{id:'A'},revision:1,scheduleTimestamp:'v1',dirty:true,savePaused:true,ready:true,lastScheduleFetch:1,scheduleReadSerial:0,client:{from(){return {select(){return this},eq(){return this},maybeSingle(){return new Promise(resolve=>resolves.push(resolve));}}}}};
const scoped=false,CONFIG={table:'t',scheduleRow:'s'};function educationAutoSyncSafe(){return true;}function updateStatus(){}function normalizeReports(){return [];}function extractEvents(r){return r.items;}function compareEvents(){return 0;}function renderCalendar(){}function renderScheduleList(){}function renderBatchList(){}function renderRegularStats(){}
const old=[{id:'draft'}];state.events=old;const fail=fetchSchedule(true,false,true);resolves.shift()({error:Error('offline')});assert.equal(await fail,false);assert.equal(state.events,old);assert.equal(state.dirty,true);assert.equal(state.savePaused,true);
const edit=fetchSchedule(true,false,true);state.revision++;resolves.shift()({data:{updated_at:'v2',items:[]}});assert.equal(await edit,false);assert.equal(state.events,old);assert.equal(state.dirty,true);
const a=fetchSchedule(true,false,true),b=fetchSchedule(true,false,true);const first=resolves.shift(),second=resolves.shift();second({data:{updated_at:'v3',items:[{id:'latest'}]}});assert.equal(await b,true);first({data:{updated_at:'v2',items:[{id:'old'}]}});assert.equal(await a,false);assert.equal(state.events[0].id,'latest');assert.equal(state.dirty,false);assert.equal(state.savePaused,false);
state.confirmRefreshRequired='confirmed';const stale=fetchSchedule(true);resolves.shift()({data:{updated_at:'v4',items:[{id:'confirmed',status:'scheduled'}]}});assert.equal(await stale,true);assert.equal(state.confirmRefreshRequired,'confirmed');const updated=fetchSchedule(true);resolves.shift()({data:{updated_at:'v5',items:[{id:'confirmed',status:'completed'}]}});assert.equal(await updated,true);assert.equal(state.confirmRefreshRequired,false);
})()
`,{assert,console});
assert.match(d,/const \[scheduleOk,rosterOk\]=await Promise.all\(\[fetchSchedule\(true\),fetchRoster\(true\)\]\)/);
assert.match(d,/서버 교육완료 확정은 성공했습니다/);assert.match(d,/서버 홍채등록 확정은 성공했습니다/);
console.log('PASS read generation, revision, draft and owner guards; hidden selection notice; failed discard preserves dirty; reverse response order; partial confirmation status; syntax');

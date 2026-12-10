import {readHealthSource} from './health-source.mjs';
import {readPortalSource} from './portal-source.mjs';
import {readRosterSource} from './roster-source.mjs';
import {readEducationSource} from './education-source.mjs';
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const read=p=>p==="health_check.html"?readHealthSource():p==="index.html"?readPortalSource():p==="roster.html"?readRosterSource():p==="dashboard.html"?readEducationSource():readFileSync(new URL("../"+p,import.meta.url),"utf8");
const smart=read("roster-smart-view.js"),edu=read("dashboard.html"),roster=read("roster.html");
function part(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
for(const p of ["roster.html","dashboard.html","risk.html","index.html","health_check.html"])for(const m of read(p).matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1],{filename:p});
new vm.Script(smart);
const selector=part(smart,"function smartSelectable(","function pruneSmartSelection(");
const delegated=part(smart,"function smartListChange(","function init(");
vm.runInNewContext(selector+delegated+`
const records=Array.from({length:10000},(_,i)=>({uid:String(i),resigned:i%5===0}));
const rosterView={cache:new Map(),byId:new Map(records.map(r=>[r.uid,r]))};
let expensive=0,updates=0,opened=null,allowed=true;const selected=new Set();
function rosterCurrentlyResigned(r){return r.resigned;}
function recordState(){expensive++;throw Error("unneeded education computation");}
function allowedToTransfer(){return allowed;}
function updateTransfer(){updates++;}
function openPersonDetail(uid){opened=uid;}
function q(){return {contains:n=>n.inside};}
for(const rec of records)assert.equal(smartSelectable(rec),!rec.resigned);
assert.equal(expensive,0);assert.equal(rosterView.cache.size,0);
rosterView.cache.set("1",{resigned:false});assert.equal(smartSelectable(records[1]),true);
const checkbox={inside:true,checked:true,dataset:{uid:"1"}};const evt={target:{closest:()=>checkbox}};
smartListChange(evt);assert.ok(selected.has("1"));assert.equal(updates,1);
allowed=false;smartListChange(evt);assert.equal(selected.size,0);assert.equal(checkbox.checked,false);
allowed=true;checkbox.checked=true;checkbox.dataset.uid="0";smartListChange(evt);assert.equal(checkbox.checked,false);
checkbox.dataset.uid="missing";checkbox.checked=true;smartListChange(evt);assert.equal(selected.size,0);
checkbox.inside=false;checkbox.dataset.uid="1";checkbox.checked=true;smartListChange(evt);assert.equal(selected.size,0);
const button={inside:true,dataset:{uid:"7"}};smartListClick({target:{closest:()=>button}});assert.equal(opened,"7");
button.inside=false;button.dataset.uid="8";smartListClick({target:{closest:()=>button}});assert.equal(opened,"7");
`,{assert});
assert.doesNotMatch(part(smart,"function smartPersonCard(","function updateSmartScrollStatus("),/addEventListener/);
assert.match(smart,/addEventListener\("change",smartListChange\)/);assert.match(smart,/addEventListener\("click",smartListClick\)/);
const timer=part(edu,"function debounceParticipant(","// Keep existing search order");
const close=part(edu,"function closeBatch()","function renderBatchOptions()");
vm.runInNewContext(timer+close+`
const state={participantTimer:null,batchTimer:2,reportEditingId:1,batchBaseCache:{},reportDraftIds:new Set([1])};
const nodes={irisModal:{hidden:true},eventModal:{hidden:false},batchModal:{hidden:false},batchMatrix:{clears:0,replaceChildren(){this.clears++;}}};
function $(id){return nodes[id];}let cb,ed=0,iris=0,cancelled=[];
function setTimeout(fn){cb=fn;return 1;}function clearTimeout(id){cancelled.push(id);}
function renderIrisAttendees(){iris++;}function renderAttendeeOptions(){ed++;}
debounceParticipant("education");cb();assert.equal(ed,1);assert.equal(state.participantTimer,null);
debounceParticipant("education");nodes.eventModal.hidden=true;cb();assert.equal(ed,1);
debounceParticipant("iris");cb();assert.equal(iris,0);nodes.irisModal.hidden=false;debounceParticipant("iris");cb();assert.equal(iris,1);
closeBatch();assert.equal(state.batchTimer,null);assert.equal(state.batchBaseCache,null);assert.equal(nodes.batchMatrix.clears,1);assert.equal(state.reportDraftIds.size,1);assert.ok(cancelled.includes(2));
`,{assert});
assert.match(edu,/function renderBatchMatrix\(\)\s*\{\s*if\(\$\('batchModal'\)\.hidden\)return;/);
assert.match(roster,/roster-smart-view\.js\?v=20261210-(?:progressive2|ime1|state1)/);
assert.match(read("risk-core.js"),/loading="lazy" decoding="async" width="96" height="64"/);
console.log("PASS 10k selection parity and zero extra education calculations; 2 delegated handlers; hidden modal timer/DOM cleanup; image attributes; inline syntax");

import {readRosterSource} from './roster-source.mjs';
import {readEducationSource} from './education-source.mjs';
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const roster=readRosterSource(), edu=readEducationSource();
for(const [name,html] of [["roster",roster],["education",edu]]) for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) new vm.Script(m[1],{filename:name});
function section(src,start,end){const a=src.indexOf(start),b=src.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return src.slice(a,b);}
const trim=section(roster,"function trimRosterDerivedCache(cache)","function parseEducation(");
const ctx=vm.createContext({assert});
vm.runInContext(trim+`
const c=new Map();let misses=0,oldMisses=0;const old=new Map();
for(let i=0;i<10000;i++){for(const key of [i, i-1, i-2]){if(!c.has(key)){misses++;trimRosterDerivedCache(c);c.set(key,key);}if(!old.has(key)){oldMisses++;if(old.size>=4096)old.clear();old.set(key,key);}assert.equal(c.get(key),key);assert.ok(c.size<=4096);}}
assert.ok(misses<=oldMisses);
const warm=new Map(Array.from({length:4096},(_,i)=>[i,i]));trimRosterDerivedCache(warm);assert.equal(warm.size,3840);assert.equal(warm.get(4095),4095);
`,ctx);
assert.ok(roster.includes("trimRosterDerivedCache(rosterEducationCache);")&&roster.includes("trimRosterDerivedCache(exactEducationHourCache);"));
const close=section(edu,"function closeConfirm()","async function commitConfirm()");
const rebuild=section(edu,"function rebuildWorkerIndex()","function normalizeEvent(");
vm.runInNewContext(close+rebuild+`
const old=[{name:"old"}], current=[{name:"new"}];
const state={pendingConfirm:true,confirmId:7,confirmDraft:new Map([[1,"attended"]]),confirmDetails:new Map([[1,{}]]),roster:current,importIndexRef:old,importIndexes:{old}};
const modal={hidden:false},root={clears:0,replaceChildren(){this.clears++;}};
function $(id){return id==="confirmModal"?modal:root;}
function normalizeWorker(w){return w;}function attendeeKey(w,i){return i;}function rosterComplete(){return true;}
closeConfirm();assert.equal(state.confirmDraft.size,1);assert.equal(root.clears,0);assert.equal(modal.hidden,false);
state.pendingConfirm=false;closeConfirm();assert.equal(state.confirmDraft.size,0);assert.equal(state.confirmDetails.size,0);assert.equal(root.clears,1);assert.equal(modal.hidden,true);
rebuildWorkerIndex();assert.equal(state.importIndexes,null);assert.equal(state.importIndexRef,null);assert.equal(state.workerIndex.get(0).name,"new");
state.importIndexRef=current;const index={};state.importIndexes=index;rebuildWorkerIndex();assert.equal(state.importIndexes,index);
`,{assert});
console.log("PASS cache ceiling, 10k simulated entries, pending confirmation protection, closed dialog cleanup, stale import snapshot cleanup, current snapshot reuse, inline JS syntax");

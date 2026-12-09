import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const base='13854f3882f203e90da7ce9fa72f48491bbe4c2e';
const oldR=execFileSync('git',['show',base+':roster.html'],{encoding:'utf8',maxBuffer:4e6});
const oldB=execFileSync('git',['show',base+':she-v24-index.js'],{encoding:'utf8',maxBuffer:4e6});
const newR=fs.readFileSync('roster.html','utf8'),newB=fs.readFileSync('she-v24-index.js','utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const canon=x=>JSON.stringify(x);
const workers=Array.from({length:10000},(_,i)=>({uid:'synthetic-'+i,workerNo:String(100000000+i),name:'테스트'+i,birth:'900101',company:'업체'+(i%20),job:i%9===0?'용접공':'배관공',process:'배관',educationBatch:(i%100+1)+'차',phone:'01012345678',resignDate:i%7===0?'2026-10-01':'',rehireDate:i%14===0?'2026-11-01':'',eduCommon:'2026-10-31 4h',eduCommonOther:'2026-10-31 4h',edu13ho:'2026-11-30 '+(i%2?4:8)+'h',edu38ho:'2026-12-01 2h',edu4ho:'2026-10-09 1h',edu35ho:'2026-11-10 6h',edu2ho:'2026-11-30 8h',eduCrane:'2026-11-09 4h',eduClosed:'',eduMsds:'2026-12-02 1h',notes:'검증용 가상 데이터',employmentHistory:[{type:'rehire',source:'manual',previous:{company:'가상'},next:{company:'가상'}}]}));
function stateApi(src){
  const c=vm.createContext({Date,Map,Set,window:{crypto:{randomUUID:()=> 'unused'}},getTodayDate:()=> '2026-12-09',isWelderJob:job=>job==='용접공',rosterView:{cache:new Map(),searchIndex:new Map(),todayDate:new Date(2026,11,9)},recordSearchText:rec=>rec.name,CORE_EDU_KEYS:['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed']});
  const begin=src.includes('let rosterEducationWindow=null;')?'let rosterEducationWindow=null;':'function recordState(record)';
  vm.runInContext(part(src,'function strictDate(s) {','function addCalendarMonths')+part(src,'function addCalendarMonths','function rosterEducationParts')+part(src,'function rosterCurrentlyResigned','// A confirmed manual employment change')+part(src,begin,'/* V13:')+';globalThis.api={recordState,parseEducation,reset:(d)=>{rosterView.todayDate=d;rosterView.cache.clear();rosterEducationCache.clear();}}',c);
  return c.api;
}
const oldS=stateApi(oldR),newS=stateApi(newR);
function checkDate(d){oldS.reset(d);newS.reset(d);for(const rec of workers)assert.equal(canon(newS.recordState(rec)),canon(oldS.recordState(rec)),rec.uid);}
checkDate(new Date(2026,11,9));checkDate(new Date(2027,0,31));checkDate(new Date(2027,1,28));
function bridgeApi(src){
  const c=vm.createContext({Date,Map,Set});
  vm.runInContext(part(src,'function deltaKey(id)','async function fetchRow')+';globalThis.api={buildStorePatch,applyReadDelta,selectColumns}',c);
  return c.api;
}
const ob=bridgeApi(oldB),nb=bridgeApi(newB);
const id='main_v1_roster_master',v='2026-12-09T00:00:00Z',v2='2026-12-09T00:00:01Z';
const row={id,updated_at:v,documents:[{__schema:'hanyang_roster_v1',itemCount:workers.length,updatedAt:v}],users:[],items:workers};
const next={id,expected_updated_at:v,documents:row.documents,users:[],items:workers.map(x=>({...x}))};
next.items[9999].edu13ho='2026-12-09 8h';
function samePatch(n){const a=ob.buildStorePatch(row,n),b=nb.buildStorePatch(row,n);assert.equal(canon(b),canon(a));return b;}
const p=samePatch(next);assert.equal(p.changes.length,1);assert.equal(p.changes[0].index,9999);
assert.equal(canon(nb.applyReadDelta(row,{...p,base_updated_at:v,updated_at:v2},id).items),canon(next.items));
assert.equal(samePatch({...next,items:next.items.slice(1)}),null);
assert.equal(samePatch({...next,items:[next.items[1],next.items[0],...next.items.slice(2)]}),null);
assert.equal(samePatch({...next,items:next.items.map((x,i)=>i<101?{...x,notes:'updated'}:x)}),null);
assert.equal(samePatch({...next,expected_updated_at:v2}),null);
assert.equal(samePatch({...next,items:workers}).changes.length,0);
for(const count of [1,10,100,1000,10000]){
 const items=workers.slice(0,count),a={...row,items},n={...next,items:items.map((x,i)=>i===0?{...x,notes:'X'.repeat(count%1200+1)}:x)};
 assert.equal(canon(nb.buildStorePatch(a,n)),canon(ob.buildStorePatch(a,n)));
}
let current=row,copies=0,reads=0;
const vc=vm.createContext({Date,Map,Set,fetchRow:async()=>{reads++;return current;},selectColumns:(r)=>{copies++;return structuredClone(r);},failure:()=>new Error('mock')});
vm.runInContext(part(newB,'async function findRows','async function writeSafetyBatch')+';globalThis.api=findRows',vc);
const find=vc.api;
let result=await find({id,ifUnchanged:v},'id,items,documents,updated_at',true);
assert.equal(canon(result.data),canon({updated_at:v}));assert.equal(copies,0);assert.equal(reads,1);
current={...row,updated_at:v2};result=await find({id,ifUnchanged:v},'*',true);assert.equal(result.data.items.length,10000);assert.equal(copies,1);
current={...row,redacted_for_education:true,items:[]};result=await find({id,ifUnchanged:v},'*',true);assert.equal(copies,2);assert.deepEqual(result.data.items,[]);
current=row;result=await find({id},'*',true);assert.equal(copies,3);assert.equal(result.data.items.length,10000);
function bench(fn){global.gc?.();const heap=process.memoryUsage().heapUsed,t=performance.now();let result=fn();const ms=performance.now()-t;const delta=process.memoryUsage().heapUsed-heap;return {ms:Math.round(ms*100)/100,heap_delta_bytes:delta,result};}
const statesOld=bench(()=>{oldS.reset(new Date(2026,11,9));return workers.map(oldS.recordState);});
const statesNew=bench(()=>{newS.reset(new Date(2026,11,9));return workers.map(newS.recordState);});
const patchOld=bench(()=>ob.buildStorePatch(row,next)),patchNew=bench(()=>nb.buildStorePatch(row,next));
const copyOld=bench(()=>ob.selectColumns(row,'id,items,documents,updated_at'));
const copyNew=bench(()=>({updated_at:row.updated_at}));
console.log(JSON.stringify({worker_count:workers.length,state_old_ms:statesOld.ms,state_new_ms:statesNew.ms,patch_old_ms:patchOld.ms,patch_new_ms:patchNew.ms,patch_old_heap_delta:patchOld.heap_delta_bytes,patch_new_heap_delta:patchNew.heap_delta_bytes,unchanged_copy_old_ms:copyOld.ms,unchanged_copy_new_ms:copyNew.ms,unchanged_copy_old_heap_delta:copyOld.heap_delta_bytes,unchanged_copy_new_heap_delta:copyNew.heap_delta_bytes,synthetic_full_payload_bytes:Buffer.byteLength(JSON.stringify(next)),current_server_request_limit:1500000},null,2));
console.log('10,000 synthetic roster state/date parity, patch and structural fallback parity, conditional view and version safety PASS');

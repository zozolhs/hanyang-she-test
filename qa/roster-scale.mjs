import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const base='13854f3882f203e90da7ce9fa72f48491bbe4c2e';
const oldR=execFileSync('git',['show',base+':roster.html'],{encoding:'utf8',maxBuffer:4e6});
const oldB=execFileSync('git',['show',base+':she-v24-index.js'],{encoding:'utf8',maxBuffer:4e6});
const newR=readRosterSource(),newB=fs.readFileSync('she-v24-index.js','utf8');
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

// Real client writeOne, StoreQuery and conditional fetch functions, on an isolated
// versioned in-memory server. No network or production credentials are used.
function client(src,initial){
 let server=structuredClone(initial),version=0,requests=[],forceError=false,clientToken='synthetic-session';
 const error=(message,status)=>Object.assign(new Error(message),{status});
 const c=vm.createContext({Date,Map,Set,token:clientToken,sessionEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),educationRosterCache:null,failure:error,protectWrite:f=>f(),request:async(kind,action,body)=>{
   requests.push(action);
   if(action==='store_get'){
     if(body.if_updated_at===server.updated_at)return {not_modified:true,updated_at:server.updated_at,view:'full'};
     return {row:structuredClone(server)};
   }
   if(forceError)throw error('mock failed write',503);
   if(body.expected_updated_at!==server.updated_at)throw error('version conflict',409);
   if(Buffer.byteLength(JSON.stringify({action,...body}))>1500000)throw error('existing request limit',413);
   let items;
   if(action==='store_patch'){
     assert.equal(body.item_count,server.items.length);
     items=structuredClone(server.items);
     for(const ch of body.changes){assert.equal(items[ch.index].uid,ch.key);items[ch.index]=structuredClone(ch.item);}
   }else if(action==='store_put'){items=structuredClone(body.items);}
   else throw error('unexpected request',400);
   server={...server,items,documents:structuredClone(body.documents),users:structuredClone(body.users),updated_at:new Date(Date.parse(v)+1000*(++version)).toISOString()};
   return {updated_at:server.updated_at};
 }});
 vm.runInContext(part(src,'function deltaKey(id)','function channel()')+';globalThis.api={query:(mode,payload)=>new StoreQuery(mode,"hanyang_safety_store",payload)}',c);
 return {q:c.api.query,server:()=>server,requests,fail:()=>{forceError=true;},unfail:()=>{forceError=false;},external:()=>{server={...server,updated_at:new Date(Date.parse(v)+1000*(++version)).toISOString()};}};
}
const small={...row,items:workers.slice(0,100)};
const a1Bridge=execFileSync('git',['show','3b9baa480291e3570ad18574b49e65b91228ab36:she-v24-index.js'],{encoding:'utf8'});
for(const [src,initial] of [[oldB,small],[a1Bridge,small]]){
 const cl=client(src,initial);
 const get=()=>cl.q('select').select('id,items,documents,updated_at').eq('id',id).maybeSingle();
 const first=(await get()).data;
 const save=(items,expected)=>cl.q('update',{items,documents:initial.documents}).eq('id',id).eq('updated_at',expected).select('updated_at,documents');
 const edited=first.items.map((x,i)=>i===50?{...x,notes:'새 기록',edu13ho:'2026-12-09 8h'}:x);
 let result=await save(edited,first.updated_at);
 assert.equal(result.error,null);assert.equal(canon(cl.server().items),canon(edited));assert.equal(cl.requests.at(-1),'store_patch');
 const after=result.data[0].updated_at;
 result=await save(edited.slice(1),after);assert.equal(result.error,null);assert.equal(cl.server().items.length,99);assert.equal(cl.requests.at(-1),'store_put');assert.equal(cl.server().items[0].uid,edited[1].uid);
 const afterDelete=result.data[0].updated_at;
 cl.fail();const requestCount=cl.requests.length;result=await save(edited,afterDelete);assert.equal(result.error.status,503);assert.equal(cl.server().items.length,99);assert.equal(cl.requests.length,requestCount+1);cl.unfail();
 cl.external();result=await save(edited,afterDelete);assert.equal(result.error,null);assert.equal(result.data.length,0);assert.equal(cl.server().items.length,99);
 const latest=(await get()).data;
 result=await save([...latest.items,{...workers[0],uid:'new-synthetic'}],latest.updated_at);assert.equal(result.error,null);assert.equal(cl.server().items.length,100);
}
const large=client(a1Bridge,row);
const full=(await large.q('select').select('*').eq('id',id).maybeSingle()).data;
let saved=await large.q('update',{items:next.items,documents:row.documents}).eq('id',id).eq('updated_at',full.updated_at).select('updated_at,documents');
assert.equal(saved.error,null);assert.equal(large.requests.at(-1),'store_patch');assert.equal(large.server().items[9999].edu13ho,'2026-12-09 8h');
const committed=saved.data[0].updated_at;
saved=await large.q('update',{items:next.items.slice(1),documents:row.documents}).eq('id',id).eq('updated_at',committed).select('updated_at,documents');
assert.equal(saved.error.status,413);assert.equal(large.server().items.length,10000);assert.equal(large.server().updated_at,committed);
console.log('Actual client write code with mock server: edit, delete, add, CAS conflict, error no-retry, 10k single patch PASS; known 10k structural full-write 413 reproduced (unresolved server limit)');

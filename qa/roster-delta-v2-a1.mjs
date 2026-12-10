import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
const base='3b9baa480291e3570ad18574b49e65b91228ab36';
const src=execFileSync('git',['show',base+':she-v24-index.js'],{encoding:'utf8'});
const cut=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return src.slice(i,j);};
const id='main_v1_roster_master',v='2026-12-11T00:00:00.000Z';
const items=Array.from({length:10000},(_,i)=>({uid:'qa-'+i,workerNo:String(i+100000),name:'가상'+i,company:'가상업체'+i%20,job:'배관공',notes:'x'.repeat(480),eduCommon:'2026-11-01 8h',edu13ho:'2026-12-01 4h',employmentHistory:[{type:'rehire',source:'manual'}]}));
const row={id,items,documents:[{__schema:'hanyang_roster_v1',itemCount:items.length}],users:[],updated_at:v};
const canon=JSON.stringify,bytes=x=>Buffer.byteLength(canon(x)),err=(msg,status)=>Object.assign(Error(msg),{status});
const initialDigest=()=>canon(row);
const baseline=initialDigest();
function client({capability=true,role='super_admin',initial=row}={}){
 let server=structuredClone(initial),seq=0,staged=[],mode='ok';
 const calls=[];
 const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder,crypto:webcrypto,token:'qa-only-session',sessionEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),educationRosterCache:null,failure:err,protectWrite:f=>f(),request:async(kind,action,body)=>{
  const n=bytes({action,...body});calls.push({action,bytes:n});
  if(action==='store_get'){
   if(body.if_updated_at===server.updated_at)return {not_modified:true,updated_at:server.updated_at,view:'full',roster_delta_v2:capability};
   return {row:structuredClone(server),roster_delta_v2:capability};
  }
  if(role==='viewer_admin')throw err('mock denied',403);
  if(n>1500000)throw err('existing size limit',413);
  if(action==='roster_delta_abort'){staged=[];return {status:'ok'};}
  if(body.expected_updated_at!==server.updated_at)throw err('conflict',409);
  if(mode==='write503')throw err('mock failure',503);
  if(action==='roster_delta_part'){
   if(mode==='partfail'&&body.part_index===1)throw err('mock part failure',503);
   if(body.part_index===0)staged=[];
   staged.push(...structuredClone(body.ops));
   if(mode==='sessionchange'&&body.part_index===0){ctx.sessionEpoch++;ctx.token='qa-changed';}
   return {status:'ok',part_index:body.part_index};
  }
  const updated_at=new Date(Date.parse(v)+1000*(++seq)).toISOString();
  let next;
  if(action==='roster_delta_commit'){
   next=ctx.api.applyRosterDeltaV2(server,{...body,protocol:2,base_updated_at:server.updated_at,base_count:server.items.length,updated_at,ops:body.ops??staged},id);
   if(!next)throw err('invalid delta',400);staged=[];
  }else if(action==='store_patch'){
   const copy=structuredClone(server.items);
   for(const ch of body.changes){assert.equal(copy[ch.index].uid,ch.key);copy[ch.index]=structuredClone(ch.item);}
   next={...server,items:copy,documents:body.documents,users:body.users,updated_at};
  }else if(action==='store_put')next={...server,items:body.items,documents:body.documents,users:body.users,updated_at};
  else throw err('unexpected '+action,400);
  server=structuredClone(next);
  if(mode==='acklost')throw err('mock committed but reply lost',503);
  return {status:'ok',updated_at};
 }});
 vm.runInContext(cut('function deltaKey(id)','function channel()')+';globalThis.api={buildRosterDeltaV2,buildStorePatch,rosterDeltaParts,rosterUidMap,applyRosterDeltaV2,query:(mode,payload)=>new StoreQuery(mode,"hanyang_safety_store",payload)}',ctx);
 return {api:ctx.api, get:()=>ctx.api.query('select').select('*').eq('id',id).maybeSingle(),save:(items,expected)=>ctx.api.query('update',{items,documents:row.documents}).eq('id',id).eq('updated_at',expected).select('updated_at,documents'),server:()=>server,calls,mode:x=>mode=x,external:()=>{server={...server,updated_at:new Date(Date.parse(v)+1000*(++seq)).toISOString()};},staged:()=>staged.length};
}
const observed=[];
const writes=c=>c.calls.filter(x=>x.action!=='store_get');
const record=(name,c,r,expectedAction,expectedStatus)=>{
 const w=writes(c);assert.equal(w.at(-1)?.action,expectedAction,name);
 assert.equal(r.error?.status??200,expectedStatus,name);
 observed.push({name,status:expectedStatus,writes:w.map(x=>x.action),maxRequestBytes:Math.max(...w.map(x=>x.bytes)),totalWriteBytes:w.reduce((s,x)=>s+x.bytes,0)});
};
const edit=(arr,n)=>arr.map((x,i)=>i<n?{...x,edu13ho:'2026-12-11 8h'}:x);
for(const capability of [true,false]){
 for(const [name,mutate,expect,status] of [
  ['edit1',a=>edit(a,1),capability?'roster_delta_commit':'store_patch',200],
  ['edit100',a=>edit(a,100),capability?'roster_delta_commit':'store_patch',200],
  ['delete1',a=>a.slice(1),capability?'roster_delta_commit':'store_put',capability?200:413],
  ['reorder',a=>a.slice().reverse(),capability?'roster_delta_commit':'store_put',capability?200:413],
  ['bulk10000',a=>edit(a,10000),capability?'roster_delta_commit':'store_put',capability?200:413]
 ]){
  const c=client({capability});const f=(await c.get()).data;const next=mutate(f.items);
  const r=await c.save(next,f.updated_at);record((capability?'v2/':'legacy/')+name,c,r,expect,status);
  assert.equal(canon(c.server().items),canon(status===200?next:f.items));if(status===413)assert.equal(c.server().updated_at,v);
 }
}
for(const mode of ['partfail','sessionchange','write503','acklost']){
 const c=client(),f=(await c.get()).data,before=canon(c.server());c.mode(mode);
 const r=await c.save(edit(f.items,mode==='partfail'||mode==='sessionchange'?10000:1),f.updated_at);
 assert.ok(r.error,mode);assert.ok(!writes(c).some(x=>x.action==='store_put'||x.action==='store_patch'),mode);
 if(mode==='acklost'){assert.notEqual(canon(c.server()),before);assert.equal(writes(c).length,1);}
 else {assert.equal(canon(c.server()),before);if(mode==='partfail'){assert.equal(c.staged(),0);assert.equal(writes(c).at(-1).action,'roster_delta_abort');}if(mode==='sessionchange')assert.ok(!writes(c).some(x=>x.action==='roster_delta_commit'));}
 observed.push({name:mode,status:r.error.status??null,writes:writes(c).map(x=>x.action),serverChanged:canon(c.server())!==before});
}
{
 const c=client({role:'viewer_admin'}),f=(await c.get()).data,r=await c.save(edit(f.items,1),f.updated_at);
 assert.equal(r.error.status,403);assert.equal(canon(c.server()),baseline);
 observed.push({name:'viewer transport denial',status:403});
}
{
 const c=client(),f=(await c.get()).data;c.external();const latest=canon(c.server());
 const r=await c.save(edit(f.items,1),f.updated_at);
 assert.ok(r.error?.status===409||Array.isArray(r.data)&&r.data.length===0);assert.equal(canon(c.server()),latest);
 observed.push({name:'stale CAS',status:409,latestPreserved:true});
}
{
 const c=client(),a=c.api;
 const duplicate=[items[0],items[0]],missing=[{...items[0],uid:''}];
 for(const invalid of [duplicate,missing])assert.equal(a.buildRosterDeltaV2(row,{...row,items:invalid,expected_updated_at:v}),null);
 assert.equal(a.buildRosterDeltaV2({...row,redacted_for_education:true},{...row,expected_updated_at:v}),null);
 assert.equal(a.buildRosterDeltaV2(row,{...row,expected_updated_at:'2026-12-11T01:00:00Z'}),null);
 // Characterize a baseline risk, not approval of the legacy fallback.
 const small={...row,items:items.slice(0,3)},s=client({initial:small}),f=(await s.get()).data;
 const result=await s.save([f.items[0],f.items[0]],f.updated_at);
 assert.equal(writes(s).at(-1).action,'store_put');
 observed.push({name:'invalid UID low-level fallback (mock only)',action:writes(s).at(-1).action,observedStatus:result.error?.status??200,requiresRealRpcValidation:true});
}
assert.equal(initialDigest(),baseline);
console.log('A1_ROUTE_MATRIX '+JSON.stringify(observed));
const a=client().api,metrics=[];
const quant=(x,p)=>x.slice().sort((a,b)=>a-b)[Math.ceil(p*x.length)-1];
for(const n of [1,100,10000]){
 const next={...row,items:edit(items,n),expected_updated_at:v};
 for(let i=0;i<3;i++)a.buildRosterDeltaV2(row,next);
 const times=[],heap=[];let delta;
 for(let i=0;i<30;i++){
  global.gc?.();const h=process.memoryUsage().heapUsed,t=performance.now();
  delta=a.buildRosterDeltaV2(row,next);times.push(performance.now()-t);heap.push(process.memoryUsage().heapUsed-h);assert.ok(delta);
 }
 const direct=bytes({action:'roster_delta_commit',...delta});
 const {ops,...meta}=delta,parts=direct>900000?a.rosterDeltaParts(ops):[];
 const batch_id='00000000-0000-4000-8000-000000000001';
 const wire=parts.length?parts.map((ops,i)=>bytes({action:'roster_delta_part',batch_id,expected_updated_at:v,part_index:i,part_count:parts.length,ops})).concat(bytes({action:'roster_delta_commit',...meta,batch_id})):[direct];
 metrics.push({changed:n,iterations:30,buildP50Ms:+quant(times,.5).toFixed(2),buildP95Ms:+quant(times,.95).toFixed(2),heapDeltaP95Bytes:quant(heap,.95),writeRequests:wire.length,totalBodyBytes:wire.reduce((a,b)=>a+b,0),maxBodyBytes:Math.max(...wire),fullBodyBytes:bytes({action:'store_put',...next})});
 assert.ok(wire.every(x=>x<=1500000));
}
console.log('A1_BASELINE '+JSON.stringify(metrics));
const diff=execFileSync('git',['diff','--name-only',base,'b81dc4f3147473b1a83392a133c4b8e5eee7233a'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
assert.ok(diff.every(p=>['qa/roster-delta-v2-a1.mjs','qa/roster-storage-inventory.mjs','docs/ROSTER_STORAGE_A1.md','.github/workflows/roster-storage-a1.yml'].includes(p)),JSON.stringify(diff));
console.log('A1_NO_RUNTIME_CHANGE '+JSON.stringify({files:diff,productionRequests:0,productionWrites:0}));

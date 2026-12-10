import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync('she-v24-index.js','utf8');
const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const id='main_v1_roster_master',v='2026-12-09T00:00:00.000Z',v2='2026-12-09T00:00:01.000Z';
const orig=Array.from({length:10000},(_,i)=>({uid:'u'+i,workerNo:String(i),name:'가상'+i,notes:'x'.repeat(550),eduCommon:'2026-12-01 4h'}));
const row={id,items:orig,documents:[{__schema:'hanyang_roster_v1',itemCount:10000}],users:[],updated_at:v};
const canonical=x=>JSON.stringify(x);
let server=structuredClone(row),session='test-session',requests=[],staged=[],failPart=-1;
const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder,crypto:webcrypto,token:session,sessionEpoch:1,authorizationEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),educationRosterCache:null,
failure:(message,status)=>Object.assign(new Error(message),{status}),protectWrite:f=>f(),request:async(kind,action,body)=>{
 requests.push({action,bytes:Buffer.byteLength(JSON.stringify({action,...body}))});
 assert.ok(requests.at(-1).bytes<=1500000);
 if(action==='store_get'){
  if(body.if_updated_at===server.updated_at)return {not_modified:true,updated_at:server.updated_at,view:'full',roster_delta_v2:true};
  return {row:structuredClone(server),roster_delta_v2:true};
 }
 if(action==='roster_delta_abort'){staged=[];return {status:'ok'};}
 if(body.expected_updated_at!==server.updated_at)throw Object.assign(new Error('conflict'),{status:409});
 if(action==='roster_delta_part'){
  if(body.part_index===failPart)throw Object.assign(new Error('test failed chunk'),{status:503});
  if(body.part_index===0)staged=[];
  staged.push(...structuredClone(body.ops));return {status:'ok',part_index:body.part_index};
 }
 if(action==='roster_delta_commit'){
  const d={...body,protocol:2,base_updated_at:server.updated_at,base_count:server.items.length,updated_at:new Date(Date.parse(server.updated_at)+1000).toISOString(),ops:body.ops??staged};
  const result=ctx.api.applyRosterDeltaV2(server,d,id);
  assert.ok(result);server=structuredClone(result);staged=[];
  return {status:'ok',updated_at:server.updated_at};
 }
 throw Error('unexpected '+action);
}});
vm.runInContext(cut('function deltaKey(id)','function channel()')+';globalThis.api={buildRosterDeltaV2,applyRosterDeltaV2,rosterDeltaParts,query:(mode,payload)=>new StoreQuery(mode,"hanyang_safety_store",payload)}',ctx);
const a=ctx.api;
function verify(items){
 const p=a.buildRosterDeltaV2(row,{...row,items,expected_updated_at:v});assert.ok(p);
 const result=a.applyRosterDeltaV2(row,{...p,protocol:2,base_updated_at:v,base_count:orig.length,updated_at:v2},id);
 assert.equal(canonical(result.items),canonical(items));return p;
}
let p=verify([...orig.slice(1,9999),{...orig[9999],eduCommon:'2026-12-09 8h'},{...orig[0],uid:'new'}]);
assert.equal(p.ops.length,3);assert.ok(!p.order);
p=verify([...orig].reverse());assert.equal(p.ops.length,0);assert.equal(p.order.length,10000);
p=verify(orig.map(x=>({...x,eduCommon:'2026-12-09 8h'})));assert.equal(p.ops.length,10000);assert.ok(a.rosterDeltaParts(p.ops).length>1);
assert.equal(a.buildRosterDeltaV2(row,{...row,items:[orig[0],orig[0]],expected_updated_at:v}),null);
for(const ops of [[{kind:'delete',uid:'missing'}],[{kind:'add',uid:'u0',item:orig[0]}],[{kind:'replace',uid:'u0',item:orig[1]}],[{kind:'delete',uid:'u0'},{kind:'delete',uid:'u0'}]]){
 assert.equal(a.applyRosterDeltaV2(row,{id,protocol:2,base_updated_at:v,base_count:10000,updated_at:v2,item_count:10000,ops},id),null);
}
const get=()=>a.query('select').select('*').eq('id',id).maybeSingle();
const save=(items,expected)=>a.query('update',{items,documents:row.documents}).eq('id',id).eq('updated_at',expected).select('updated_at,documents');
const first=(await get()).data;
let edited=first.items.slice(1);let r=await save(edited,first.updated_at);
assert.equal(r.error,null);assert.equal(server.items.length,9999);assert.equal(requests.at(-1).action,'roster_delta_commit');
const deleteBytes=requests.at(-1).bytes;
r=await save([...edited,{...orig[0],uid:'new'}],r.data[0].updated_at);
assert.equal(r.error,null);assert.equal(server.items.length,10000);const addBytes=requests.at(-1).bytes;
const expected=r.data[0].updated_at,bulk=server.items.map(x=>({...x,eduCommon:'2026-12-09 8h'})),before=canonical(server);
failPart=2;r=await save(bulk,expected);assert.equal(r.error.status,503);assert.equal(canonical(server),before);assert.equal(requests.at(-1).action,'roster_delta_abort');assert.equal(staged.length,0);
failPart=-1;r=await save(bulk,expected);assert.equal(r.error,null);assert.equal(canonical(server.items),canonical(bulk));
assert.equal(requests.at(-1).action,'roster_delta_commit');
console.log(JSON.stringify({full_snapshot_bytes:Buffer.byteLength(JSON.stringify({action:'store_put',id,items:orig,documents:row.documents,users:[],expected_updated_at:v})),delete_one_bytes:deleteBytes,add_one_bytes:addBytes,max_request_bytes:Math.max(...requests.map(x=>x.bytes)),bulk_parts:requests.filter(x=>x.action==='roster_delta_part').length},null,2));
console.log('PASS actual client v2 add/delete/reorder/10k staged bulk, rejected malformed ops, interrupted upload never commits');

// Verify privacy downgrade cannot retain a newer full roster cache.
const privacy=vm.createContext({Date,Map,Set,fullRows:new Map(),versions:new Map()});
vm.runInContext(cut('function rememberRow(row)','// Roster delta v2:')+';globalThis.remember=rememberRow',privacy);
privacy.remember({id,updated_at:v2,items:[{uid:'u',phone:'private'}]});
const redacted=privacy.remember({id,updated_at:v,items:[{uid:'u'}],redacted_for_education:true});
assert.equal(redacted.items[0].phone,undefined);
assert.equal(redacted.redacted_for_education,true);
// Scoped education view uses structural deltas only for exact same permission/eligibility view.
const projected=orig.map(({uid,name,eduCommon})=>({uid,name,eduCommon,irisEligible:false}));
const projNext=projected.slice(1).concat([{uid:'added',name:'가상 신규',eduCommon:'',irisEligible:false}]);
const projDelta={protocol:2,id,base_updated_at:v,updated_at:v2,base_count:10000,item_count:10000,ops:[{kind:'delete',uid:'u0'},{kind:'add',uid:'added',item:projNext.at(-1)}]};
let response={delta:projDelta,view:'education_redacted_v2:same:education_schedule'},fallbacks=0;
const projection=vm.createContext({applyReadDelta:(base,d,id)=>a.applyRosterDeltaV2(base,d,id),extensionRequest:async(action,body)=>{if(!body.if_updated_at){fallbacks++;return {workers:projNext,updated_at:v2,view:'other'};}return response;}});
vm.runInContext(cut('async function scopedEducationRoster','const healthFollowup=')+';globalThis.roster=scopedEducationRoster',projection);
let got=await projection.roster('education_schedule',v,response.view,projected);
assert.equal(canonical(got.workers),canonical(projNext));assert.equal(fallbacks,0);
got=await projection.roster('education_schedule',v,'changed-permission',projected);
assert.equal(fallbacks,1);assert.equal(canonical(got.workers),canonical(projNext));
console.log('PASS privacy downgrade, scoped education structural projection, mismatched view forces full safe read');

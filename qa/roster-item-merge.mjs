// Client side of the opt-in roster item merge: the bridge sends merge:true only
// for callers that select "merged", and after a merged:true answer it re-reads the
// roster so the in-memory row equals the server row (never the local copy).
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync('she-v24-index.js','utf8');
const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const id='main_v1_roster_master',t0='2026-12-16T00:00:00.000Z';
const orig=Array.from({length:10000},(_,i)=>({uid:'u'+i,name:'가상'+i,notes:'x'.repeat(300),eduCommon:'2026-12-01 4h'}));
const docs=[{__schema:'hanyang_roster_v1',itemCount:10000,updatedAt:t0,updatedBy:'base'}];
const canonical=x=>JSON.stringify(x);
const tick=ts=>new Date(Date.parse(ts)+1000).toISOString();
let server={id,items:structuredClone(orig),documents:structuredClone(docs),users:[],updated_at:t0};
let history=[],requests=[],staged=[],failGet=0,beforeCommit=null;
const volatile=d=>d.map((x,i)=>{if(i)return x;const c={...x};delete c.updatedAt;delete c.updatedBy;delete c.itemCount;return c;});
function commitOps(base,ops,order,count){
 const d={id,protocol:2,base_updated_at:base.updated_at,updated_at:tick(base.updated_at),base_count:base.items.length,item_count:count,ops,...(order?{order}:{})};
 return ctx.api.applyRosterDeltaV2(base,d,id);
}
function write(next){history.push(structuredClone(server));server={...next,updated_at:tick(server.updated_at)};return server.updated_at;}
// Minimal model of she_v24_roster_commit_v2 (+ p_merge overload).
function serverCommit(body){
 const ops=body.ops??staged;
 if(body.expected_updated_at===server.updated_at){
  const r=commitOps(server,ops,body.order,body.item_count);if(!r)return {status:'invalid'};
  return {status:'ok',id,updated_at:write({...r,documents:body.documents,users:body.users})};
 }
 if(body.merge!==true)return {status:'conflict'};
 const base=history.findLast(h=>h.updated_at===body.expected_updated_at);
 if(!base||body.order||!ops.length||canonical(volatile(body.documents))!==canonical(volatile(base.documents))||canonical(body.users)!==canonical(base.users))return {status:'conflict'};
 if(!commitOps(base,ops,null,body.item_count))return {status:'conflict'};
 const b=new Map(base.items.map(x=>[x.uid,x])),c=new Map(server.items.map(x=>[x.uid,x]));
 const touched=new Set([...b.keys(),...c.keys()].filter(u=>canonical(b.get(u))!==canonical(c.get(u))));
 if(ops.some(o=>touched.has(o.uid)))return {status:'conflict'};
 const count=server.items.length+ops.filter(o=>o.kind==='add').length-ops.filter(o=>o.kind==='delete').length;
 const r=commitOps(server,ops,null,count);if(!r)return {status:'conflict'};
 const documents=structuredClone(server.documents);Object.assign(documents[0],{updatedAt:body.documents[0].updatedAt,updatedBy:body.documents[0].updatedBy,itemCount:count});
 return {status:'ok',id,updated_at:write({...r,documents}),merged:true,base_updated_at:body.expected_updated_at};
}
function readDelta(baseTs){
 const base=history.findLast(h=>h.updated_at===baseTs);if(!base)return null;
 const b=new Map(base.items.map(x=>[x.uid,x])),c=new Map(server.items.map(x=>[x.uid,x]));const ops=[];
 for(const [u,x] of b){if(!c.has(u))ops.push({kind:'delete',uid:u});else if(canonical(x)!==canonical(c.get(u)))ops.push({kind:'replace',uid:u,item:c.get(u)});}
 for(const [u,x] of c)if(!b.has(u))ops.push({kind:'add',uid:u,item:x});
 return {protocol:2,id,base_updated_at:baseTs,updated_at:server.updated_at,base_count:base.items.length,item_count:server.items.length,ops,order:server.items.map(x=>x.uid),
  ...(canonical(base.documents)!==canonical(server.documents)?{documents:server.documents}:{})};
}
const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder,crypto:webcrypto,token:'s',sessionEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),educationRosterCache:null,
 failure:(message,status)=>Object.assign(new Error(message),{status}),protectWrite:f=>f(),
 request:async(kind,action,body)=>{
  requests.push({action,body});
  if(action==='store_get'){
   if(failGet>0){failGet--;throw Object.assign(new Error('read failed'),{status:503});}
   if(body.if_updated_at===server.updated_at)return {not_modified:true,updated_at:server.updated_at,view:'full',roster_delta_v2:true};
   if(body.delta_v2){const d=readDelta(body.if_updated_at);if(d)return {delta:d,view:'full',roster_delta_v2:true};}
   return {row:structuredClone(server),roster_delta_v2:true};
  }
  if(action==='roster_delta_part'){if(body.expected_updated_at!==server.updated_at)throw Object.assign(new Error('conflict'),{status:409});if(body.part_index===0)staged=[];staged.push(...structuredClone(body.ops));return {status:'ok',part_index:body.part_index};}
  if(action==='roster_delta_abort'){staged=[];return {status:'ok'};}
  if(action==='roster_delta_commit'){
   if(beforeCommit){const f=beforeCommit;beforeCommit=null;f();}
   const r=serverCommit(structuredClone(body));staged=[];
   if(r.status==='conflict')throw Object.assign(new Error('conflict'),{status:409});
   assert.equal(r.status,'ok');return r;
  }
  throw Error('unexpected '+action);
 }});
vm.runInContext(cut('function deltaKey(id)','function channel()')+';globalThis.api={applyRosterDeltaV2,query:(mode,payload)=>new StoreQuery(mode,"hanyang_safety_store",payload)}',ctx);
const a=ctx.api;
const get=()=>a.query('select').select('*').eq('id',id).maybeSingle();
const save=(items,expected,columns,who='A')=>a.query('update',{items,documents:[{...docs[0],updatedAt:new Date().toISOString(),updatedBy:who,itemCount:items.length}]}).eq('id',id).eq('updated_at',expected).select(columns);
const concurrent=fn=>{const items=structuredClone(server.items);fn(items);write({...server,items,documents:[{...server.documents[0],updatedBy:'B',itemCount:items.length}]});};
const commits=()=>requests.filter(r=>r.action==='roster_delta_commit');
const cached=()=>ctx.fullRows.get(id);
const sameAsServer=()=>{const c=cached();assert.ok(c,'cache present');assert.equal(c.updated_at,server.updated_at);assert.equal(canonical(c.items),canonical(server.items));assert.equal(canonical(c.documents),canonical(server.documents));};

// 1. Disjoint concurrent edit: merged, then re-read so memory == server (B's edit included).
let screen=(await get()).data;assert.equal(screen.updated_at,t0);
concurrent(items=>{items[10]={...items[10],eduCommon:'B 8h'};items.push({...items[0],uid:'b-new',name:'B신규'});});
let mine=structuredClone(screen.items);mine[20]={...mine[20],eduCommon:'A 8h'};mine.splice(30,1);
let r=await save(mine,t0,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(commits().at(-1).body.merge,true);
assert.equal(r.data[0].merged,true);assert.equal(r.data[0].updated_at,server.updated_at);
const reread=requests.at(-1);assert.equal(reread.action,'store_get');assert.equal(reread.body.if_updated_at,t0);assert.equal(reread.body.delta_v2,true);
sameAsServer();assert.ok(!Object.hasOwn(cached(),'merged'),'merged flag never stored in the cache');
assert.equal(server.items.find(x=>x.uid==='u10').eduCommon,'B 8h');assert.equal(server.items.find(x=>x.uid==='u20').eduCommon,'A 8h');
assert.ok(server.items.some(x=>x.uid==='b-new'));assert.ok(!server.items.some(x=>x.uid==='u30'));
assert.equal(server.items.length,10000);assert.equal(server.documents[0].itemCount,10000);
// The local (unmerged) copy would have lacked B's edit: prove it differs from what is cached now.
assert.notEqual(canonical(mine),canonical(cached().items));

// 2. Same uid edited by both: plain conflict (data:[]), server keeps B's value.
screen=(await get()).data;
concurrent(items=>{items[40]={...items[40],name:'B'};});
const keep=canonical(server);
mine=structuredClone(screen.items);mine[40]={...mine[40],name:'A'};
r=await save(mine,screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(canonical(server),keep);

// 3. Callers that do not ask for "merged" never send merge (old behaviour: conflict).
screen=(await get()).data;sameAsServer();
concurrent(items=>{items[50]={...items[50],name:'B'};});
mine=structuredClone(screen.items);mine[60]={...mine[60],name:'A'};
const n=commits().length;
r=await save(mine,screen.updated_at,'updated_at,documents');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(commits().length,n+1);assert.ok(!Object.hasOwn(commits().at(-1).body,'merge'));

// 4. Re-read fails after a merged commit: the save is reported (merged) and the stale cache is dropped.
screen=(await get()).data;sameAsServer();
concurrent(items=>{items[70]={...items[70],name:'B'};});
mine=structuredClone(screen.items);mine[80]={...mine[80],name:'A'};
failGet=1;r=await save(mine,screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data[0].merged,true);assert.equal(r.data[0].updated_at,server.updated_at);
assert.equal(cached(),undefined,'unconfirmed local copy must not be trusted');
screen=(await get()).data;assert.equal(requests.at(-1).body.if_updated_at,undefined);sameAsServer();

// 5. Large staged commit also opts in and is re-read after merging. Staging itself
// still requires an unchanged row, so B commits between the last part and the commit.
beforeCommit=()=>concurrent(items=>{items[1]={...items[1],name:'B'};});
mine=screen.items.map((x,i)=>i>=5000?{...x,eduCommon:'bulk 8h'}:x);
r=await save(mine,screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data[0].merged,true);
assert.ok(commits().at(-1).body.batch_id&&commits().at(-1).body.merge===true);
assert.ok(requests.filter(x=>x.action==='roster_delta_part').length>1);
sameAsServer();assert.equal(server.items.find(x=>x.uid==='u1').name,'B');
assert.equal(server.items.filter(x=>x.eduCommon==='bulk 8h').length,5000);

// 6. No concurrent change: normal commit, local copy kept, no merged flag, no extra read.
screen=(await get()).data;const reads=requests.filter(x=>x.action==='store_get').length;
mine=structuredClone(screen.items);mine[90]={...mine[90],name:'A2'};
r=await save(mine,screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data[0].merged,undefined);
assert.equal(requests.filter(x=>x.action==='store_get').length,reads);sameAsServer();

// Roster screen contract: opts in, resyncs after a merge, and refuses to save a stale screen.
const page=fs.readFileSync('roster-dashboard-core.js','utf8');
assert.ok(page.includes("query.select('updated_at,documents,merged')"));
assert.ok(page.includes('if (saved.merged === true) rosterState.mergeResync = true;'));
assert.ok(/if \(rosterState\.mergeResync\) \{[\s\S]{0,200}rosterState\.autosavePaused = true;[\s\S]{0,400}return false;/.test(page));
assert.ok(page.includes('if(automatic&&!forced&&typeof base===')&&page.includes('if (automatic&&!forced&&data?.updated_at===base)'));
assert.ok(page.includes('rosterState.mergeResync = false;\n  const loaded=data?readServerRecords(data):[];'));
console.log('PASS client merge opt-in, merged:true re-read equals server, conflicts unchanged, staged merge, failed re-read drops cache');

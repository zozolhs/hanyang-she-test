// Client side of the opt-in education schedule event merge: the bridge sends
// merge:true on store_patch only for callers that select "merged", and after a
// merged:true answer it re-reads the schedule so the in-memory row equals the
// server row (never the local copy). The education screen keeps its previous
// revision after a merged save, so any further write conflicts until it re-reads.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const source=fs.readFileSync('she-v24-index.js','utf8');
const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const id='main_v1_edu_schedule',t0='2026-12-16T00:00:00.000Z';
const orig=Array.from({length:400},(_,i)=>({id:'e'+i,kind:'education',title:'교육'+i,status:i<50?'completed':'scheduled',date:'2026-12-'+String(1+i%28).padStart(2,'0'),notes:'x'.repeat(200)}));
const docs=[{__schema:'hanyang_edu_schedule_v2',reports:[],itemCount:400,updatedAt:t0,updatedBy:'base'}];
const canonical=x=>JSON.stringify(x);
const tick=ts=>new Date(Date.parse(ts)+1000).toISOString();
let server={id,items:structuredClone(orig),documents:structuredClone(docs),users:[],updated_at:t0};
let history=[],requests=[],failGet=0;
const volatile=d=>d.map((x,i)=>{if(i)return x;const c={...x};delete c.updatedAt;delete c.updatedBy;delete c.itemCount;return c;});
const finished=x=>x?.status==='completed'||x?.irisProgress==='completed'||(x?.confirmedAt??'')!=='';
function write(next){history.push(structuredClone(server));server={...next,updated_at:tick(server.updated_at)};return server.updated_at;}
// Minimal model of she_v24_cas_patch_store (+ p_merge overload).
function serverPatch(body){
 const apply=(items,changes)=>{const out=structuredClone(items);for(const c of changes)out[c.index]=c.item;return out;};
 if(body.expected_updated_at===server.updated_at){
  if(server.items.length!==body.item_count)return {status:'conflict'};
  return {status:'ok',id,updated_at:write({...server,items:apply(server.items,body.changes),documents:body.documents,users:body.users})};
 }
 if(body.merge!==true)return {status:'conflict'};
 const base=history.findLast(h=>h.updated_at===body.expected_updated_at);
 if(!base||!body.changes.length||base.items.length!==body.item_count||canonical(volatile(body.documents))!==canonical(volatile(base.documents))||
  canonical(volatile(base.documents))!==canonical(volatile(server.documents))||canonical(body.users)!==canonical(server.users))return {status:'conflict'};
 const b=new Map(base.items.map(x=>[x.id,x])),c=new Map(server.items.map((x,i)=>[x.id,[x,i]]));
 for(const ch of body.changes){
  const cur=c.get(ch.key);
  if(base.items[ch.index]?.id!==ch.key||!cur||canonical(cur[0])!==canonical(b.get(ch.key))||[b.get(ch.key),cur[0],ch.item].some(finished))return {status:'conflict'};
 }
 const changes=body.changes.map(ch=>({index:c.get(ch.key)[1],key:ch.key,item:ch.item}));
 const documents=structuredClone(server.documents);Object.assign(documents[0],{updatedAt:body.documents[0].updatedAt,updatedBy:body.documents[0].updatedBy,itemCount:server.items.length});
 return {status:'ok',id,updated_at:write({...server,items:apply(server.items,changes),documents}),merged:true};
}
function readDelta(baseTs){
 const base=history.findLast(h=>h.updated_at===baseTs);
 if(!base||base.items.length!==server.items.length)return null;
 const changes=[];server.items.forEach((x,i)=>{if(canonical(x)!==canonical(base.items[i]))changes.push({index:i,key:x.id,item:x});});
 return {id,base_updated_at:baseTs,updated_at:server.updated_at,item_count:server.items.length,changes,
  ...(canonical(base.documents)!==canonical(server.documents)?{documents:server.documents}:{})};
}
const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder,crypto:webcrypto,token:'s',sessionEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),educationRosterCache:null,
 failure:(message,status)=>Object.assign(new Error(message),{status}),protectWrite:f=>f(),
 request:async(kind,action,body)=>{
  requests.push({action,body:structuredClone(body)});
  if(action==='store_get'){
   if(failGet>0){failGet--;throw Object.assign(new Error('read failed'),{status:503});}
   if(body.if_updated_at===server.updated_at)return {not_modified:true,updated_at:server.updated_at,view:'full'};
   if(body.delta_v1){const d=readDelta(body.if_updated_at);if(d)return {delta:d,view:'full'};}
   return {row:structuredClone(server)};
  }
  if(action==='store_patch'){
   const r=serverPatch(structuredClone(body));
   if(r.status==='conflict')throw Object.assign(new Error('conflict'),{status:409});
   assert.equal(r.status,'ok');return r;
  }
  if(action==='store_put'){
   if(body.expected_updated_at!==server.updated_at)throw Object.assign(new Error('conflict'),{status:409});
   return {status:'ok',id,updated_at:write({...server,items:body.items,documents:body.documents,users:body.users})};
  }
  throw Error('unexpected '+action);
 }});
vm.runInContext(cut('function deltaKey(id)','function channel()')+';globalThis.api={query:(mode,payload)=>new StoreQuery(mode,"hanyang_safety_store",payload)}',ctx);
const a=ctx.api;
const get=()=>a.query('select').select('id,items,documents,updated_at').eq('id',id).maybeSingle();
const save=(items,expected,columns,who='A')=>a.query('update',{items,documents:[{...docs[0],updatedAt:new Date().toISOString(),updatedBy:who,itemCount:items.length}],updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',expected).select(columns);
const concurrent=fn=>{const items=structuredClone(server.items);fn(items);write({...server,items,documents:[{...server.documents[0],updatedBy:'B',itemCount:items.length}]});};
const patches=()=>requests.filter(r=>r.action==='store_patch');
const cached=()=>ctx.fullRows.get(id);
const sameAsServer=()=>{const c=cached();assert.ok(c,'cache present');assert.equal(c.updated_at,server.updated_at);assert.equal(canonical(c.items),canonical(server.items));assert.equal(canonical(c.documents),canonical(server.documents));};
const edit=(items,i,v)=>{items[i]={...items[i],...v};return items;};

// 1. Different events: merged, then re-read so memory == server (B's edit included).
let screen=(await get()).data;assert.equal(screen.updated_at,t0);
concurrent(items=>edit(items,100,{title:'B'}));
let mine=edit(structuredClone(screen.items),200,{title:'A'});
let r=await save(mine,t0,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(patches().at(-1).body.merge,true);
assert.equal(patches().at(-1).body.changes.length,1);assert.equal(patches().at(-1).body.changes[0].key,'e200');
assert.equal(r.data[0].merged,true);assert.equal(r.data[0].updated_at,server.updated_at);
const reread=requests.at(-1);assert.equal(reread.action,'store_get');assert.equal(reread.body.if_updated_at,t0);assert.equal(reread.body.delta_v1,true);
sameAsServer();assert.ok(!Object.hasOwn(cached(),'merged'),'merged flag never stored in the cache');
assert.equal(server.items[100].title,'B');assert.equal(server.items[200].title,'A');
assert.notEqual(canonical(mine),canonical(cached().items));
// A further save from the stale screen revision is a plain conflict, never a write.
const before=canonical(server);
r=await save(edit(structuredClone(mine),201,{title:'A2'}),t0,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(canonical(server),before);

// 2. Same event edited by both: plain conflict (data:[]), server keeps B's value.
screen=(await get()).data;
concurrent(items=>edit(items,120,{title:'B'}));
const keep=canonical(server);
r=await save(edit(structuredClone(screen.items),120,{title:'A'}),screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(canonical(server),keep);

// 3. Callers that do not ask for "merged" never send merge (old behaviour: conflict).
screen=(await get()).data;sameAsServer();
concurrent(items=>edit(items,130,{title:'B'}));
const n=patches().length;
r=await save(edit(structuredClone(screen.items),140,{title:'A'}),screen.updated_at,'updated_at,documents');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(patches().length,n+1);assert.ok(!Object.hasOwn(patches().at(-1).body,'merge'));

// 4. Other rows never opt in, even when "merged" is selected.
assert.ok(source.includes('patch&&options.merge===true&&id==="main_v1_edu_schedule"&&patch.changes.length'));
assert.ok(source.includes('const merge=(id==="main_v1_roster_master"||id==="main_v1_edu_schedule")&&String(this.columns)'));

// 5. Re-read fails after a merged save: the save is reported (merged) and the stale cache is dropped.
screen=(await get()).data;sameAsServer();
concurrent(items=>edit(items,150,{title:'B'}));
failGet=1;r=await save(edit(structuredClone(screen.items),160,{title:'A'}),screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data[0].merged,true);assert.equal(r.data[0].updated_at,server.updated_at);
assert.equal(cached(),undefined,'unconfirmed local copy must not be trusted');
screen=(await get()).data;assert.equal(requests.at(-1).body.if_updated_at,undefined);sameAsServer();

// 6. Completed event change from a stale screen: conflict, server unchanged.
concurrent(items=>edit(items,170,{title:'B'}));
const keep2=canonical(server);
r=await save(edit(structuredClone(screen.items),10,{title:'A'}),screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(canonical(server),keep2);

// 7. Structural change (add) keeps the full-save path: no merge, conflict as before.
screen=(await get()).data;
concurrent(items=>edit(items,180,{title:'B'}));
const puts=requests.filter(x=>x.action==='store_put').length;
r=await save([...structuredClone(screen.items),{id:'new',kind:'education',status:'scheduled'}],screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data.length,0);assert.equal(requests.filter(x=>x.action==='store_put').length,puts+1);

// 8. No concurrent change: normal patch, local copy kept, no merged flag, no extra read.
screen=(await get()).data;const reads=requests.filter(x=>x.action==='store_get').length;
r=await save(edit(structuredClone(screen.items),190,{title:'A3'}),screen.updated_at,'updated_at,documents,merged');
assert.equal(r.error,null);assert.equal(r.data[0].merged,undefined);
assert.equal(requests.filter(x=>x.action==='store_get').length,reads);sameAsServer();

// Education screen contract: opts in only on the full-row update path; after a merge
// it keeps the previous revision (so later writes conflict) and schedules a re-read.
const page=fs.readFileSync('education-dashboard-core.js','utf8');
assert.equal(page.split("select('updated_at,documents,merged')").length-1,1);
assert.ok(/let q = state\.client\.from\(CONFIG\.table\)\.update\(payload\)[\s\S]{0,400}q\.select\('updated_at,documents,merged'\)/.test(page));
assert.ok(/merged = saved\.merged === true;\s*if \(merged\) \{[\s\S]{0,400}state\.remoteChanged = true;\s*\} else \{\s*state\.scheduleTimestamp = saved\.updated_at;/.test(page));
assert.ok(page.includes("if (merged && !state.dirty) scheduleEducationSync(['education_schedule'],0);"));
// Other writers of the schedule row stay on the old protocol.
for(const f of ['v24-portal.js'])assert.ok(!fs.readFileSync(f,'utf8').includes('merged'),f);
// Edge: merge only on explicit boolean, only for the education row; response flag only when merged.
const edge=fs.readFileSync('supabase/functions/she-v24-store/index.ts','utf8');
assert.ok(edge.includes('(input.merge!==undefined&&typeof input.merge!=="boolean"))'));
assert.ok(edge.includes('p_actor:a.id,...(input.merge===true&&id==="main_v1_edu_schedule"?{p_merge:true}:{})'));
assert.ok(edge.includes('unchanged:data.unchanged===true,...(data.merged===true?{merged:true}:{})};'));
console.log('PASS edu schedule merge opt-in, merged:true re-read equals server, stale screen conflicts, conflicts unchanged, failed re-read drops cache');

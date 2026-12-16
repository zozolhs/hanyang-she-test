// Risk-assessment cache across page loads: a persisted row is used only after the
// server confirms the same version for the same account; otherwise the server copy wins.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('she-v24-index.js','utf8');
const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const code=cut('function deltaKey(id)','async function importSafetyDocument');

// Minimal asynchronous IndexedDB stand-in shared by every simulated page load.
function fakeIndexedDB(){
  const data=new Map();
  const later=f=>setTimeout(f,0);
  const req=()=>({result:undefined,onsuccess:null,onerror:null});
  const db={transaction(){
    const tx={oncomplete:null,onerror:null,onabort:null};let pending=0;
    const done=()=>{if(--pending===0)later(()=>tx.oncomplete&&tx.oncomplete());};
    const op=f=>{const r=req();pending++;later(()=>{r.result=f();r.onsuccess&&r.onsuccess();done();});return r;};
    tx.objectStore=()=>({
      put:(v,k)=>op(()=>{data.set(k,structuredClone(v));return k;}),
      delete:k=>op(()=>{data.delete(k);}),
      clear:()=>op(()=>{data.clear();}),
      getAll:()=>op(()=>[...data.values()].map(v=>structuredClone(v)))
    });
    pending++;later(done);
    return tx;
  },createObjectStore(){}};
  return {data,open(){const r=req();later(()=>{r.result=db;r.onupgradeneeded&&r.onupgradeneeded();r.onsuccess&&r.onsuccess();});return r;}};
}
const idb=fakeIndexedDB();
const chunk=(n,v)=>({id:'main_v10_chunk_'+n,documents:[],items:Array.from({length:1000},(_,i)=>({id:n+'-'+i,measureText:'x'.repeat(900)})),users:[],updated_at:v});
const server=new Map([
  ['main_v10_meta',{id:'main_v10_meta',documents:[{id:'doc-1',title:'가상 문서'}],items:[{totalItems:3000,chunkCount:3}],users:[],updated_at:'2026-12-16T00:00:00.000Z'}],
  ['main_v10_chunk_0',chunk(0,'2026-12-16T00:00:00.000Z')],
  ['main_v10_chunk_1',chunk(1,'2026-12-16T00:00:00.000Z')],
  ['main_v10_chunk_2',chunk(2,'2026-12-16T00:00:00.000Z')]
]);
const ids=[...server.keys()];
let log=[];
function page(account){
  const ctx=vm.createContext({Date,Map,Set,WeakSet,Promise,setTimeout,structuredClone,JSON,Object,Array,Number,String,
    indexedDB:idb,profile:{id:account},token:'t',sessionEpoch:1,fullRows:new Map(),versions:new Map(),pendingRows:new Map(),pendingBatches:new Map(),
    failure:(m,s)=>Object.assign(new Error(m),{status:s}),
    request:async(kind,action,body)=>{
      assert.equal(action,'store_get_batch');
      const rows=[],not_modified=[];
      for(const id of body.ids){
        const cur=server.get(id);if(!cur)continue;
        if(body.if_versions?.[id]===cur.updated_at)not_modified.push({id,updated_at:cur.updated_at});
        else rows.push(structuredClone(cur));
      }
      const res=body.if_versions?{rows,not_modified}:{rows};
      log.push({if_versions:body.if_versions||null,bytes:Buffer.byteLength(JSON.stringify(res))});
      return res;
    }});
  vm.runInContext(code+';globalThis.api={findRows,riskCacheClear,riskCandidates:()=>riskCandidates,setProfile:p=>{profile=p;}};',ctx);
  return ctx;
}
const settle=()=>new Promise(r=>setTimeout(r,20));
async function load(ctx){const r=await ctx.api.findRows({id:ids},'*');assert.equal(r.error,null);return r.data;}
const byId=rows=>Object.fromEntries(rows.map(r=>[r.id,r]));

// 1. First page load: full transfer, then persisted.
let p=page('acct-a');log=[];
let rows=await load(p);await settle();
assert.equal(rows.length,4);const full=log[0].bytes;
assert.equal(log[0].if_versions,null);
assert.equal(idb.data.size,4);

// 2. Next page load, same account: conditional request, no row bodies, same data.
p=page('acct-a');log=[];
rows=await load(p);await settle();
assert.deepEqual(Object.keys(log[0].if_versions).sort(),ids.slice().sort());
assert.ok(log[0].bytes<500,'only not_modified markers should come back');
assert.deepEqual(byId(rows),Object.fromEntries([...server].map(([k,v])=>[k,v])));
const cached=log[0].bytes;

// 3. Another user changed one chunk: the server copy replaces the cached one.
server.set('main_v10_chunk_1',{...chunk(1,'2026-12-16T01:00:00.000Z'),items:[{id:'new',measureText:'서버 최신'}]});
p=page('acct-a');log=[];
rows=await load(p);await settle();
assert.equal(byId(rows).main_v10_chunk_1.items[0].measureText,'서버 최신');
assert.equal(byId(rows).main_v10_chunk_1.updated_at,'2026-12-16T01:00:00.000Z');
p=page('acct-a');log=[];rows=await load(p);
assert.equal(byId(rows).main_v10_chunk_1.items[0].measureText,'서버 최신','persisted copy was refreshed');
assert.ok(log[0].bytes<500);

// 4. A different account never sends or uses account A's cache.
p=page('acct-b');log=[];
rows=await load(p);await settle();
assert.equal(log[0].if_versions,null);
assert.ok(log[0].bytes>100000);

// 5. Clearing (logout / session reset / login) removes everything.
await p.api.riskCacheClear();await settle();
assert.equal(idb.data.size,0);
p=page('acct-b');log=[];await load(p);
assert.equal(log[0].if_versions,null);await settle();

// 6. Entries older than 8 hours are not offered and are deleted.
for(const v of idb.data.values())v.saved_at=Date.now()-9*3600000;
p=page('acct-b');log=[];await load(p);
assert.equal(log[0].if_versions,null);

// 7. A server answer that disagrees with what was sent falls back to a full read.
await settle();
p=page('acct-b');
const realRequest=p.request;let first=true;log=[];
p.request=async(k,a,b)=>{if(first&&b.if_versions){first=false;return {rows:[],not_modified:[{id:'main_v10_meta',updated_at:'1999-01-01T00:00:00.000Z'}]};}return realRequest(k,a,b);};
rows=await load(p);
assert.equal(rows.length,4);assert.equal(byId(rows).main_v10_meta.updated_at,server.get('main_v10_meta').updated_at);

console.log(JSON.stringify({first_load_bytes:full,cached_load_bytes:cached,reduction_pct:Math.round((1-cached/full)*1000)/10}));
console.log('PASS risk persistent cache: server-confirmed reuse, latest server wins, account isolation, clear, TTL, fallback');

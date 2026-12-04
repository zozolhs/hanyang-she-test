import assert from 'node:assert/strict';import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
const src=fs.readFileSync('she-v24-index.js','utf8');
const wrapper=src.slice(src.indexOf('const inFlightReads=new Map();'),src.indexOf('async function requestDirect('));
assert.ok(wrapper.includes('function request('));
let peak=0,inflight=0,reads=0,auth=0,writes=0,denials=0;const counters=new Map();
const transport=async(user,k,a,d)=>{
 const key=user+':'+k+':'+a;counters.set(key,(counters.get(key)||0)+1);
 if(k==='auth')auth++;else if(a==='education_scoped_save')writes++;else reads++;
 peak=Math.max(peak,++inflight);
 try{await new Promise(r=>setTimeout(r,5));
  if(a==='education_scoped_save'&&user%5===0){denials++;throw Object.assign(Error('mock permission denied'),{status:403});}
  return {user,scope:d.scope||'',rows:[user]};
 }finally{inflight--;}
};
const create=new Function('user','transport','structuredClone','let token="session-"+user,sessionEpoch=1,authorizationEpoch=1;function requestDirect(k,a,d){return transport(user,k,a,d);}'+wrapper+';return request;');
const clients=Array.from({length:25},(_,i)=>({id:i,request:create(i,transport,structuredClone)}));
const t=performance.now();
await Promise.all(clients.map(async({id,request})=>{
 const a=await request('auth','session_check');assert.equal(a.user,id);
 const [x,y,z,other]=await Promise.all([request('extension','education_scoped_read',{scope:'education_schedule'}),request('extension','education_scoped_read',{scope:'education_schedule'}),request('extension','education_scoped_read',{scope:'education_schedule'}),request('extension','education_scoped_read',{scope:'education_iris'})]);
 for(const row of [x,y,z,other])assert.equal(row.user,id);
 assert.equal(other.scope,'education_iris');x.rows.push(-1);assert.equal(y.rows.length,1);assert.equal(z.rows.length,1);
 try{const w=await request('extension','education_scoped_save',{scope:'education_schedule'});assert.notEqual(id%5,0);assert.equal(w.user,id);}catch(e){assert.equal(id%5,0);assert.equal(e.status,403);}
 const next=await request('extension','education_scoped_read',{scope:'education_schedule'});assert.equal(next.user,id);
}));
assert.equal(auth,25);assert.equal(writes,25);assert.equal(reads,75);assert.equal(denials,5);assert.equal(inflight,0);
for(let i=0;i<25;i++){assert.equal(counters.get(i+':extension:education_scoped_read'),3);assert.equal(counters.get(i+':extension:education_scoped_save'),1);}
console.log('VIRTUAL_25_RESULT',JSON.stringify({virtualUsers:25,logicalRequests:175,transportRequests:auth+reads+writes,auth,reads,writes,expectedDeniedWrites:denials,unexpectedErrors:0,peakSimultaneousTransport:peak,elapsedMs:Math.round(performance.now()-t),productionRequests:0}));

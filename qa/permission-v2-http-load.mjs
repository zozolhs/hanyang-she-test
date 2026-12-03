// Read-only EHS HTTP QA. Node 20+. Never commit or upload the local token file.
import fs from "node:fs/promises";
import { performance } from "node:perf_hooks";
const base="https://ahmqthuympannqsrszvv.supabase.co/functions/v1/";
const origin="https://zozolhs.github.io";
const tokenFile=process.env.EHS_QA_TOKENS_FILE;
if(!tokenFile) throw new Error("EHS_QA_TOKENS_FILE must point to a local JSON array of 25 independent authorized QA session tokens.");
const tokens=JSON.parse(await fs.readFile(tokenFile,"utf8"));
if(!Array.isArray(tokens)||tokens.length!==25||new Set(tokens).size!==25||tokens.some(t=>typeof t!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(t)))throw new Error("Exactly 25 distinct QA session tokens are required.");
async function request(token,slug,body){
 const start=performance.now();
 try{
  const r=await fetch(base+slug,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token,"Origin":origin},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),cache:"no-store"});
  const value=await r.json();
  return {status:r.status,ms:performance.now()-start,value};
 }catch{return {status:0,ms:performance.now()-start,value:null};}
}
const accounts=new Set();
for(const token of tokens){
 const r=await request(token,"she-v24-auth",{action:"me"});
 if(r.status!==200||r.value?.account?.status!=="approved"||r.value?.account?.role==="super_admin"||!r.value?.account?.id)throw new Error("QA session validation failed; no load was sent.");
 accounts.add(r.value.account.id);
}
if(accounts.size!==25)throw new Error("25 distinct QA accounts are required.");
function stats(name,rows){
 const times=rows.map(x=>x.ms).sort((a,b)=>a-b);
 const round=x=>Math.round(x*10)/10;
 const p=q=>times[Math.max(0,Math.ceil(q*times.length)-1)];
 return {name,requests:rows.length,success:rows.filter(x=>x.status===200).length,statusCounts:rows.reduce((m,x)=>(m[x.status]=(m[x.status]||0)+1,m),{}),meanMs:round(times.reduce((s,v)=>s+v,0)/times.length),p50Ms:round(p(.5)),p95Ms:round(p(.95)),maxMs:round(times.at(-1))};
}
const reports=[];
for(const [name,slug,body] of [["session","she-v24-auth",{action:"session_check"}],["standards_search","she-v24-site-standards",{action:"list",search:"QA_NO_MATCH_20261203",category:""}]]){
 const out=[];
 for(let round=0;round<3;round++){
  const batch=await Promise.all(tokens.map(t=>request(t,slug,body)));
  out.push(...batch.map(({status,ms})=>({status,ms})));
  if(batch.some(x=>x.status!==200)){reports.push(stats(name,out));console.log(JSON.stringify(reports,null,2));throw new Error("Aborted after unsuccessful round; inspect service metrics.");}
 }
 reports.push(stats(name,out));
}
console.log(JSON.stringify(reports,null,2));
// This tests API concurrency only, not browser rendering or database writes.
// Use dedicated non-super QA sessions; revoke them after testing.

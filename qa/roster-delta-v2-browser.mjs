import fs from 'node:fs/promises';
import http from 'node:http';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const html=await fs.readFile('roster.html','utf8'),bridge=await fs.readFile('she-v24-index.js','utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const normal=vm.createContext({window:{crypto:webcrypto},isWelderJob:job=>job==='용접공'});
vm.runInContext(part(html,'const FIELD_DEFS =','const CLASS_TO_EDU')+part(html,'function rosterCommonKey','function readServerRecords')+';globalThis.normal=normalizeRecord',normal);
const id='main_v1_roster_master',version='2026-12-09T00:00:00.000Z';
let state={id,updated_at:version,documents:[{__schema:'hanyang_roster_v1',itemCount:9999}],users:[],items:Array.from({length:9999},(_,i)=>normal.normal({uid:'browser-'+i,workerNo:String(100000+i),name:'가상근로자'+i,birth:'900101',company:'가상업체',job:'배관공',educationBatch:'1차',eduCommon:'2026-11-01 8h',notes:'가상 테스트'}))};
const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder});
vm.runInContext(part(bridge,'function deltaKey(id)','async function fetchRow')+';globalThis.api={buildRosterDeltaV2,applyRosterDeltaV2}',ctx);
const history=new Map(),calls=[];let failWrite=false,viewer=false,seq=0;
const server=http.createServer(async(req,res)=>{try{
 const p=new URL(req.url,'http://localhost').pathname.slice(1);
 if(!/^[A-Za-z0-9_.-]+\.(html|js|css)$/.test(p)){res.writeHead(404).end();return;}
 const body=await fs.readFile(p);res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8'});res.end(body);
 }catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/',b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function make(label,width){
 const c=await b.newContext({viewport:{width,height:900}});
 await c.addInitScript(({label})=>sessionStorage.setItem('she_v24_opaque_session_test',label.repeat(43)),{label});
 await c.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.href.startsWith(base))return route.continue();
  if(u.hostname!=='ahmqthuympannqsrszvv.supabase.co'||!u.pathname.startsWith('/functions/v1/'))return route.abort();
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type','content-type':'application/json'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const input=req.postDataJSON(),action=input.action;calls.push({label,action,bytes:Buffer.byteLength(JSON.stringify(input))});
  const respond=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(action==='me'||action==='session_check'||action==='presence')return respond({account:{id:'qa-'+label,login_id:'qa-'+label,name:'가상 담당자',status:'approved',role:viewer&&label==='a'?'viewer_admin':'super_admin',permissions:{roster:true}}});
  if(action==='health_flags')return respond({flags:[]});
  if(action==='store_get'){
    if(input.if_updated_at===state.updated_at)return respond({not_modified:true,id,updated_at:state.updated_at,view:'full',roster_delta_v2:true});
    const old=history.get(input.if_updated_at);
    if(old&&input.delta_v2){
      const patch=ctx.api.buildRosterDeltaV2(old,{...state,expected_updated_at:old.updated_at});
      if(patch)return respond({delta:{protocol:2,...patch,base_updated_at:old.updated_at,base_count:old.items.length,updated_at:state.updated_at},view:'full',roster_delta_v2:true});
    }
    return respond({row:state,roster_delta_v2:true});
  }
  if(action==='roster_delta_commit'){
    if(failWrite)return respond({error:'가상 저장 오류'},503);
    if(input.expected_updated_at!==state.updated_at)return respond({error:'version conflict'},409);
    const updated_at=new Date(Date.parse(version)+1000*(++seq)).toISOString();
    const next=ctx.api.applyRosterDeltaV2(state,{...input,protocol:2,base_updated_at:state.updated_at,base_count:state.items.length,updated_at},id);
    assert.ok(next);history.set(state.updated_at,state);state=next;return respond({status:'ok',updated_at});
  }
  return respond({error:'isolated unknown action'},400);
 });
 const p=await c.newPage();p.on('dialog',d=>void d.accept());p.on('pageerror',e=>console.log('ROSTER_BROWSER_PAGEERROR',e.message));
 await p.goto(base+'roster.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>rosterState.ready&&rosterState.authorized&&rosterView.records.length>=9999,{},{timeout:30000});
 return {c,p};
}
try{
 const x=await make('a',1440),y=await make('b',390),p=x.p,q=y.p;
 assert.equal(await p.evaluate(()=>rosterView.records.length),9999);
 assert.equal(await q.evaluate(()=>rosterView.records.length),9999);
 assert.ok(await p.locator('#tableBody tr').count()<=25);
 const uid=await p.evaluate(()=>{addNewRow();const r=rosterView.records.at(-1);r.workerNo='999999';r.name='가상 신규';r.company='가상업체';invalidateRecordCache(r.uid);markDirty();return r.uid;});
 await p.evaluate(()=>saveRoster(true));await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving);
 assert.equal(state.items.length,10000);assert.equal(state.items.at(-1).uid,uid);assert.equal(state.items.at(-1).name,'가상 신규');
 const sync=async(page,count,target,present)=>{await page.evaluate(()=>{document.dispatchEvent(new CustomEvent('she:sync-change',{detail:{keys:['roster']}}));});await page.waitForFunction(({count,target,present})=>rosterView.records.length===count&&rosterView.byId.has(target)===present,{count,target,present},{timeout:15000});};
 await sync(q,10000,uid,true);
 failWrite=true;
 await p.evaluate(()=>{const r=rosterView.records.at(-1);r.notes='가상 변경';invalidateRecordCache(r.uid);markDirty();return saveRoster(true);});
 assert.equal(await p.evaluate(()=>rosterState.dirty),true);assert.notEqual(state.items.at(-1).notes,'가상 변경');
 failWrite=false;await p.evaluate(()=>saveRoster(true));await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving);
 assert.equal(state.items.at(-1).notes,'가상 변경');
 await p.evaluate(target=>{rosterView.selected.add(target);deleteSelectedRows();},uid);await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving&&rosterView.records.length===9999);
 assert.equal(state.items.length,9999);assert.ok(!state.items.some(r=>r.uid===uid));await sync(q,9999,uid,false);

 // Synthetic repeated interaction / retained-heap probe, with a warm-up and forced GC.
 for(const [label,page,context] of [['desktop',p,x.c],['mobile',q,y.c]]){
  const client=await context.newCDPSession(page);
  await page.evaluate(()=>document.getElementById('sheSmartMode').click());
  const runFilter=async(term,count)=>{
   const start=performance.now();
   await page.locator('#sheSmartSearch').fill(term);
   await page.waitForFunction(({count})=>document.getElementById('sheSmartSummary').textContent.startsWith('조회 '+count.toLocaleString('ko-KR')+'명 /'),{count},{timeout:10000});
   return performance.now()-start;
  };
  const sample=async()=>{await client.send('HeapProfiler.collectGarbage');const heap=await client.send('Runtime.getHeapUsage');const dom=await client.send('Memory.getDOMCounters');return {heap:heap.usedSize,nodes:dom.nodes,listeners:dom.jsEventListeners};};
  for(let i=0;i<5;i++){await runFilter('가상근로자1234',1);await runFilter('',9999);}
  const before=await sample(),times=[];
  for(let i=0;i<30;i++){times.push(await runFilter('가상근로자1234',1),await runFilter('',9999));}
  const after=await sample();
  const sorted=times.slice().sort((a,b)=>a-b);
  console.log('EXT_BROWSER',JSON.stringify({label,cycles:30,before,after,p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:Math.max(...sorted),productionRequests:0}));
  await client.detach();
 }
 viewer=true;await p.evaluate(()=>verifyRosterAccess(true));assert.equal(await p.evaluate(()=>canEditRoster()),false);
 const writes=calls.filter(c=>c.action==='roster_delta_commit');assert.ok(writes.length>=4);assert.ok(writes.every(c=>c.bytes<10000));assert.ok(!calls.some(c=>c.action==='store_put'));
 console.log('PASS actual desktop/mobile Chromium roster UI with real client bridge: 9999→10000→9999, cross-tab event sync, failed save retained, viewer denied; synthetic transport only');
 console.log('ROSTER_BROWSER',JSON.stringify({writes:writes.length,maxWriteBytes:Math.max(...writes.map(c=>c.bytes)),productionRequests:0}));
 await x.c.close();await y.c.close();
}finally{await b.close();server.close();}

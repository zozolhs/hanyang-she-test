import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const baseline=execFileSync('git',['show','1fbadab982ac6ed9ef8e0116bd1343a8c87ef292:risk.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const site='https://risk-qa.invalid/';
const ver='2026-12-10T00:00:00Z';
const doc={id:'qa-doc',title:'검증 위험성평가',evalType:'최초 평가',itemCount:2,displayCount:2};
const items=[{id:'qa-1',docId:doc.id,docName:doc.title,evalType:'최초 평가',taskTitle:'배관 설치 검증',hazardText:'낙하',measureText:'안전고리 체결',causeObj:'배관',itemNo:'1',rowNo:'10'},{id:'qa-2',docId:doc.id,docName:doc.title,evalType:'최초 평가',taskTitle:'덕트 설치 검증',hazardText:'충돌',measureText:'구획 설치',causeObj:'덕트',itemNo:'2',rowNo:'11'}];
const rows={
 main_v10_meta:{id:'main_v10_meta',documents:[doc],items:[{__v10Meta:true,chunkCount:1,totalItems:2}],users:[],updated_at:ver},
 main_v10_chunk_0:{id:'main_v10_chunk_0',documents:[],items,users:[],updated_at:ver},
 main_v12_users_master:{id:'main_v12_users_master',documents:[],items:[],users:[],updated_at:ver}
};
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function run(old,width,role){
 const context=await browser.newContext({viewport:{width,height:900}});
 const errors=[],failedAssets=[],writes=[],reads=[];
 if(role!=='guest')await context.addInitScript(()=>sessionStorage.setItem('she_v24_opaque_session_test','q'.repeat(43)));
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.href.startsWith(site)){
   const path=u.pathname.slice(1);
   if(!/^[a-zA-Z0-9_.-]+\.(html|js|css|webp|png|jpg|svg)$/.test(path))return route.fulfill({status:404,body:''});
   try{const body=old&&path==='risk.html'?baseline:await fs.readFile(path);return route.fulfill({status:200,contentType:path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.js')?'application/javascript; charset=utf-8':path.endsWith('.css')?'text/css; charset=utf-8':'application/octet-stream',body});}
   catch{if(/^risk-/.test(path))failedAssets.push(path);return route.fulfill({status:404,body:''});}
  }
  if(u.hostname==='ahmqthuympannqsrszvv.supabase.co'&&u.pathname.startsWith('/functions/v1/')){
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type','content-type':'application/json'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
   const x=req.postDataJSON(),a=x.action;const send=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
   if(role==='guest')return send({error:'QA no session'},401);
   if(['me','presence','session_check'].includes(a))return send({account:{id:'qa',login_id:'qa',name:'검증 담당자',status:'approved',role,permissions:{safety:true,safety_write:role==='admin'}}});
   if(a==='store_get'){reads.push(a+':'+x.id);return send({row:rows[x.id]||null});}
   if(a==='store_get_batch'){reads.push(a);return send({rows:(x.ids||[]).map(id=>rows[id]).filter(Boolean)});}
   if(/save|put|delete|patch|commit|import/.test(a)){writes.push(a);return send({error:'fixture read only'},403);}
   return send({error:'fixture unavailable'},400);
  }
  // Both variants use the same isolated external-resource environment. No production API or CDN calls.
  return route.fulfill({status:200,contentType:u.pathname.endsWith('.css')?'text/css':'application/javascript',body:''});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>void d.dismiss());
 await page.goto(site+'risk.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.SHEIndex&&window.sheV32&&typeof renderAll==='function');
 if(role==='guest')await page.waitForFunction(()=>!document.getElementById('sheAuthOverlay').classList.contains('hidden'));
 else await page.waitForFunction(()=>window.sheV32.isRiskDataReady(),{},{timeout:20000});
 const result=await page.evaluate(({role})=>{
  const pick=id=>{const e=document.getElementById(id);if(!e)return null;const s=getComputedStyle(e);return {display:s.display,visibility:s.visibility,font:s.fontSize,color:s.color,background:s.backgroundColor};};
  const shape={ready:window.sheV32.isRiskDataReady(),locked:document.body.classList.contains('she-locked'),gate:!document.getElementById('sheAuthOverlay').classList.contains('hidden'),canWrite:window.SHEIndex.canWrite('safety'),globals:['renderAll','downloadTemplateExcel','openItemDetailModal','saveItemEdit'].map(n=>typeof window[n]),styles:['sheAuthOverlay','sheHeaderToolbar','searchInput','itemCardsContainer'].map(pick)};
  if(role!=='guest'){
   selectedDocumentId='ALL_SEARCH';currentCategory='전체';currentSearchQuery='검증';renderAll();
   shape.records=riskItemsData.map(x=>[x.id,x.taskTitle,x.measureText]);shape.cards=[...document.querySelectorAll('.she-risk-card')].map(n=>n.textContent.trim());
   currentSearchQuery='배관';renderAll();shape.filtered=[...document.querySelectorAll('.she-risk-card')].map(n=>n.dataset.itemId);
  }
  return shape;
 },{role});
 assert.equal(errors.length,0,errors.join('\n'));assert.deepEqual(failedAssets,[]);assert.deepEqual(writes,[]);
 if(role!=='guest'){assert.equal(result.records.length,2);assert.deepEqual(result.filtered,['qa-1']);assert.equal(result.canWrite,role==='super_admin');}
 else assert.ok(result.gate&&result.locked);
 await context.close();return {result,reads};
}
try{for(const [width,role] of [[1440,'super_admin'],[390,'viewer_admin'],[1440,'guest']]){const a=await run(true,width,role),b=await run(false,width,role);assert.deepEqual(b,a);console.log('RISK_BROWSER_PARITY',width,role,'DOM, authorization, fixture reads, CSS and search PASS');}}finally{await browser.close();}

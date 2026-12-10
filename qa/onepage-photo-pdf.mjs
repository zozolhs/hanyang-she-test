import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import {verifyPhotoFix} from '../tests/onepage-photo-fix-verify.mjs';
verifyPhotoFix();
import {readFix,verifyPhase4} from '../tests/onepage-refactor-phase4-verify.mjs';
verifyPhase4();
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[A-Za-z0-9_.-]+\.(html|css|js)$/.test(name))return res.writeHead(404).end();const body=await fs.readFile(name);res.writeHead(200,{'Content-Type':name.endsWith('.js')?'application/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'}).end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function scenario(width,role,baseline=false){
 const c=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});
 await c.route('https://**/*',r=>r.fulfill({status:200,contentType:'text/css',body:''}));
 let rendererRequests=0;
 if(baseline)await c.route('**/onepage-dashboard-core.js*',r=>r.fulfill({status:200,contentType:'application/javascript; charset=utf-8',body:readFix('onepage-dashboard-core.js')}));
 await c.route('**/onepage-photo-pdf-renderer.js*',r=>{rendererRequests++;if(!baseline&&rendererRequests===1)return r.abort();return r.continue();});
 await c.addInitScript(({role})=>{
  sessionStorage.setItem('she_v24_opaque_session_test','fixture-session');
  const real=window.fetch;window.calls=[];window.mode='ok';window.active=0;window.peak=0;
  const row=(id,date,content)=>({id,date,content,cls:'26.12_N1',trade:'배관',photoOK:true});
  const rows=[row('a','2026-12-10','가상 검증 A'),row('b','2026-12-11','가상 검증 B'),row('other','2026-11-01','다른 달'),row('blank','2026-12-11','')];
  const photos=[...Array.from({length:5},(_,i)=>({id:'a'+(4-i),row_id:'a',taken_at:4-i,caption:'사진 '+(4-i)})),{id:'b0',row_id:'b',taken_at:10,caption:'사진 B'},{id:'other0',row_id:'other',taken_at:20},{id:'blank0',row_id:'blank',taken_at:30}];
  const dataURL=()=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=24;const x=canvas.getContext('2d');x.fillStyle='#f02520';x.fillRect(0,0,32,24);x.fillStyle='#1122ff';x.fillRect(0,0,16,12);return canvas.toDataURL('image/jpeg');};
  window.fetch=async(url,opts)=>{
   if(!String(url).includes('supabase.co/functions/v1/'))return real(url,opts);
   const req=JSON.parse(opts.body),action=req.action;window.calls.push({action,id:req.id});
   let out,status=200;
   if(action==='me')out={account:{id:'qa',status:'approved',role,permissions:{safety:true}}};
   else if(action==='onepage_get')out={data:{rows,extraMonths:[]},updated_at:'v1'};
   else if(action==='onepage_photo_list')out={photos:photos.map(p=>({...p,thumbnail_data_url:dataURL()}))};
   else if(action==='onepage_photo_get'){
    window.active++;window.peak=Math.max(window.peak,window.active);
    await new Promise(r=>setTimeout(r,12));window.active--;
    if(window.mode==='fail'){status=503;out={error:'fixture image unavailable'};}
    else{const photo=photos.find(p=>p.id===req.id);out={photo:{...photo,photo_data_url:dataURL()}};if(window.mode==='mismatch')out.photo.row_id='other';if(window.mode==='session')sessionStorage.setItem('she_v24_opaque_session_test','changed');}
   }else{status=400;out={error:'unexpected write'};}
   return new Response(JSON.stringify(out),{status});
  };
 },{role});
 const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'onepage-integrated.html');await p.waitForFunction(()=>document.body.dataset.v24Ready==='true');
 assert.equal(rendererRequests,0,'initial PDF renderer requests');
 if(!baseline){
  assert.equal(await p.evaluate(async()=>{window.calls=[];return (await window.__op.monthPdfBytes('2027-01'))===null&&window.calls.length===0;}),true);
  assert.equal(rendererRequests,0,'empty month does not load renderer');
  const failed=await p.evaluate(async()=>{window.calls=[];try{await window.__op.monthPdfBytes('2026-12');return false;}catch(e){return /모듈 로딩 실패/.test(e.message)&&!window.calls.some(x=>x.action==='onepage_photo_get');}});
  assert.equal(failed,true);assert.equal(rendererRequests,1);
 }
 const result=await p.evaluate(async()=>{window.calls=[];const progress=[];const bytes=await window.__op.monthPdfBytes('2026-12',(a,b)=>progress.push([a,b]));return {bytes:Array.from(bytes),progress,calls:window.calls,peak:window.peak};});
 const raw=Buffer.from(result.bytes),txt=raw.toString('latin1');
 assert.ok(txt.startsWith('%PDF-1.4'));assert.match(txt,/\/Count 3\b/);assert.equal((txt.match(/\/Subtype \/Image/g)||[]).length,3);assert.equal((txt.match(/\/DCTDecode/g)||[]).length,3);assert.ok(raw.length>10000);assert.deepEqual(result.progress,[[1,3],[2,3],[3,3]]);
 const start=Number(txt.match(/startxref\n(\d+)/)[1]);assert.equal(txt.slice(start,start+4),'xref');
 assert.deepEqual(result.calls.map(x=>[x.action,x.id??'']),[['onepage_photo_list',''],...['a0','a1','a2','a3','a4','b0'].map(id=>['onepage_photo_get',id])]);assert.equal(result.peak,1);
 assert.equal(await p.evaluate(async()=>{window.calls=[];return (await window.__op.monthPdfBytes('2027-01'))===null&&window.calls.length===0;}),true);
 if(width===1440&&!baseline){
  for(const mode of ['fail','mismatch','session']){
   const err=await p.evaluate(async mode=>{window.mode=mode;window.calls=[];try{await window.__op.monthPdfBytes('2026-12');return '';}catch(e){return e.message;}finally{sessionStorage.setItem('she_v24_opaque_session_test','fixture-session');}},mode);assert.ok(err,mode);
  }
  await p.evaluate(()=>{window.mode='ok';window.calls=[];});
  const [download]=await Promise.all([p.waitForEvent('download'),p.locator('#bPhotoPdf').click()]);
  const file=await fs.readFile(await download.path());assert.equal(file.subarray(0,8).toString(),'%PDF-1.4');assert.match(file.toString('latin1'),/\/Count 3\b/);
  await p.waitForFunction(()=>!document.getElementById('bPhotoPdf').disabled);
  assert.equal(await p.evaluate(()=>window.calls.filter(x=>x.action==='onepage_put').length),0);
 }
 assert.deepEqual(errors,[]);assert.equal(rendererRequests,baseline?0:2);console.log('ONEPAGE_PHOTO_PDF',JSON.stringify({width,role,baseline,photos:6,pages:3,peakOriginalFetch:result.peak,bytes:raw.length,noWrites:true,validXref:true,rendererRequests}));await c.close();return raw;
}
try{for(const [width,role] of [[1440,'super_admin'],[390,'viewer_admin']]){const before=await scenario(width,role,true),after=await scenario(width,role);assert.deepEqual(after,before,'corrected baseline PDF byte parity');console.log('ONEPAGE_PHASE4_PDF_BYTE_PARITY',JSON.stringify({width,bytes:after.length,identical:true}));}}finally{await browser.close();server.close();}

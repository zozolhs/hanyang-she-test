// Browser check: 부적합 등록일 직접 지정 (empty = today, chosen date is sent, edit keeps the stored date).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const req=createRequire(process.env.RUNNER_TEMP?process.env.RUNNER_TEMP+'/ehsqa/package.json':import.meta.url);
let pw;try{pw=req('playwright-core');}catch{pw=req('playwright');}
const server=http.createServer(async(rq,res)=>{try{const name=new URL(rq.url,'http://localhost').pathname.slice(1);if(!/^[A-Za-z0-9_.-]+\.(html|js|css)$/.test(name)){res.writeHead(404).end();return;}const body=await fs.readFile(path.join(process.cwd(),name));res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/';
const exe=process.env.CHROME_PATH||(await fs.access('/usr/bin/google-chrome').then(()=>'/usr/bin/google-chrome',()=>undefined));
const browser=await pw.chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
try{
 const c=await browser.newContext({viewport:{width:1440,height:900}});
 await c.addInitScript(()=>{
  const p={id:'qa-actor',role:'super_admin',status:'approved',permissions:{}};
  const rec={id:'nc-1',management_no:'20261105-03',registered_date:'2026-11-05',trade:'배관',company:'검증 업체',location:'',work_name:'',team_leader:'',violator:'검증 근로자',detector:'검증 담당',detector_org:'한양',category:'기타',content:'검증 내용',corrective_action:'',work_stopped:false,penalty:'none',worker_key:null,revision:1};
  const calls=[];window.__calls=calls;
  window.SHESEC=Object.freeze({profile:p,permit:()=>true,canWrite:()=>true,guard:async()=>({ok:true,profile:p}),performance:async()=>({workers:[]}),
   nonconformity:async(action,data)=>{calls.push({action,data});
    if(action==='list')return {rows:[{...rec,action_entered:false}],total:1,counts:{}};
    if(action==='detail')return {record:rec};
    if(action==='create'){const d=(data.registered_date||'2026-12-18').replaceAll('-','');return {id:'new-'+calls.length,management_no:d+'-07'};}
    if(action==='update')return {id:rec.id,management_no:rec.management_no};return {};}});
 });
 const page=await c.newPage();page.on('dialog',d=>void d.accept());
 await page.goto(base+'nonconformity.html');await page.locator('#write').waitFor({state:'visible'});
 const fill=async()=>{const f=page.locator('#recordForm');
  for(const [n,v] of [['trade','배관'],['company','검증 업체'],['violator','검증 근로자'],['detector','검증 담당']])await f.locator(`[name="${n}"]`).fill(v);
  await f.locator('[name="detector_org"]').selectOption('한양');await f.locator('[name="category"]').selectOption('기타');await f.locator('[name="content"]').fill('검증 내용');};
 const lastCreate=async()=>(await page.evaluate(()=>window.__calls.filter(x=>x.action==='create').at(-1)?.data));

 // 1) No date chosen -> registered_date empty (server uses today).
 await page.locator('#write').click();
 assert.equal(await page.locator('#ncRegisteredDate').inputValue(),'');
 assert.equal(await page.locator('#ncRegisteredDate').getAttribute('max'),today);
 assert.match(await page.locator('#ncEditorDate').textContent(),/오늘/);
 await fill();await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 assert.equal((await lastCreate()).registered_date,'');
 console.log('PASS empty date -> today');

 // 2) Chosen date is sent and shown.
 await page.locator('#write').click();await fill();
 await page.locator('#ncRegisteredDate').fill('2026-11-20');
 assert.match(await page.locator('#ncEditorDate').textContent(),/2026-11-20/);
 await page.screenshot({path:process.env.SHOT||'/tmp/nc-regdate.png'});
 await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 assert.equal((await lastCreate()).registered_date,'2026-11-20');
 assert.equal(await page.locator('#month').inputValue(),'2026-11');
 console.log('PASS chosen date sent, list moves to that month');

 // 3) Future date is refused in the browser.
 await page.locator('#write').click();await fill();
 const n=(await page.evaluate(()=>window.__calls.filter(x=>x.action==='create').length));
 await page.locator('#ncRegisteredDate').evaluate(e=>{e.value='2099-01-01';e.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.locator('#save').click();
 assert.equal(await page.evaluate(()=>window.__calls.filter(x=>x.action==='create').length),n);
 assert.match(await page.locator('#editorMessage').textContent(),/등록일은/);
 console.log('PASS future date refused');
 await page.locator('#cancel').click();

 // 4) Edit keeps the stored date read-only and does not send it.
 await page.locator('#listing').waitFor({state:'visible'});
 await page.locator('#rows button.post-link').first().click();await page.locator('#detail').waitFor({state:'visible'});
 await page.locator('.nc-detail-actions button.primary').click();await page.locator('#editor').waitFor({state:'visible'});
 assert.equal(await page.locator('#ncRegisteredDate').inputValue(),'2026-11-05');
 assert.equal(await page.locator('#ncRegisteredDate').evaluate(e=>e.readOnly),true);
 await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 const upd=await page.evaluate(()=>window.__calls.filter(x=>x.action==='update').at(-1)?.data);
 assert.ok(upd&&!('registered_date' in upd));
 // back to create: field editable and empty again
 await page.locator('#write').click();
 assert.equal(await page.locator('#ncRegisteredDate').evaluate(e=>e.readOnly),false);
 assert.equal(await page.locator('#ncRegisteredDate').inputValue(),'');
 console.log('PASS edit keeps stored date, create resets');
 await c.close();
}finally{await browser.close();server.close();}

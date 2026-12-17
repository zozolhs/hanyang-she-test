// Browser check: 부적합 등록일 직접 지정 (empty = today, chosen date is sent), 수정 시 등록일 변경
// (unchanged date not sent, changed date sent, other month asks first and moves the list),
// and Enter in the penalty worker search runs the search instead of submitting the form.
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
  window.SHESEC=Object.freeze({profile:p,permit:()=>true,canWrite:()=>true,guard:async()=>({ok:true,profile:p}),performance:async(action,data)=>{calls.push({action:'perf:'+action,data});return {workers:[{key:'worker:W1',name:'검증 근로자',worker_no:'W1',company:'검증 업체',trade:'배관',resigned:false}]};},
   nonconformity:async(action,data)=>{calls.push({action,data});
    if(action==='list')return {rows:[{...rec,action_entered:false}],total:1,counts:{}};
    if(action==='detail')return {record:rec};
    if(action==='create'){const d=(data.registered_date||'2026-12-18').replaceAll('-','');return {id:'new-'+calls.length,management_no:d+'-07'};}
    if(action==='update'){if(!data.registered_date)return {id:rec.id,management_no:rec.management_no,old_management_no:rec.management_no,renumbered:0};
     const d=data.registered_date.replaceAll('-',''),same=d.slice(0,6)===rec.management_no.slice(0,6);
     return {id:rec.id,management_no:d+(same?'-03':'-09'),old_management_no:rec.management_no,renumbered:same?0:2};}
    return {};}});
 });
 const page=await c.newPage();const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());void d.accept();});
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

 const openEdit=async()=>{await page.locator('#listing').waitFor({state:'visible'});
  await page.locator('#rows button.post-link').first().click();await page.locator('#detail').waitFor({state:'visible'});
  await page.locator('.nc-detail-actions button.primary').click();await page.locator('#editor').waitFor({state:'visible'});};
 const lastUpdate=async()=>(await page.evaluate(()=>window.__calls.filter(x=>x.action==='update').at(-1)?.data));
 const setDate=async v=>page.locator('#ncRegisteredDate').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},v);

 // 4) Edit: stored date shown and editable; saving without changing it does not send a date.
 await openEdit();
 assert.equal(await page.locator('#ncRegisteredDate').inputValue(),'2026-11-05');
 assert.equal(await page.locator('#ncRegisteredDate').evaluate(e=>e.readOnly),false);
 assert.equal(await page.locator('#ncRegisteredDate').getAttribute('max'),today);
 await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 assert.ok(!('registered_date' in await lastUpdate()));
 console.log('PASS edit without date change sends no date');

 // 5) Same-month change: sent, no confirm, new number in the message.
 await openEdit();const d0=dialogs.length;
 await setDate('2026-11-12');
 assert.match(await page.locator('#ncEditorDate').textContent(),/2026-11-05 → 2026-11-12/);
 await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 assert.equal((await lastUpdate()).registered_date,'2026-11-12');
 assert.equal(dialogs.length,d0);
 assert.match(await page.locator('#message').textContent(),/20261105-03 → 20261112-03 수정 완료/);
 console.log('PASS same-month date change');

 // 6) Other-month change: asks first, sends the date, list moves to the new month.
 await openEdit();const d1=dialogs.length;
 await setDate('2026-10-28');
 assert.match(await page.locator('#ncRegisteredHint').textContent(),/다른 달/);
 await page.locator('#save').click();await page.locator('#listing').waitFor({state:'visible'});
 assert.equal(dialogs.length,d1+1);assert.match(dialogs.at(-1),/2026-10월/);
 assert.equal((await lastUpdate()).registered_date,'2026-10-28');
 assert.equal(await page.locator('#month').inputValue(),'2026-10');
 console.log('PASS other-month date change asks and moves the list');

 // 7) Future date refused on edit.
 await openEdit();const u=(await page.evaluate(()=>window.__calls.filter(x=>x.action==='update').length));
 await setDate('2099-01-01');await page.locator('#save').click();
 assert.equal(await page.evaluate(()=>window.__calls.filter(x=>x.action==='update').length),u);
 assert.match(await page.locator('#editorMessage').textContent(),/등록일은/);
 await page.locator('#cancel').click();
 console.log('PASS future date refused on edit');

 // 8) Enter in the penalty worker search runs the search, not the save.
 await page.locator('#listing').waitFor({state:'visible'});
 await page.locator('#write').click();
 assert.equal(await page.locator('#ncRegisteredDate').inputValue(),'');
 await page.locator('#recordForm input[name="penalty"][value="1OUT"]').check();
 const before=await page.evaluate(()=>window.__calls.length);
 await page.locator('#ncWorkerSearch').fill('검증');await page.locator('#ncWorkerSearch').press('Enter');
 await page.waitForFunction(n=>window.__calls.length>n,before);
 const after=await page.evaluate(n=>window.__calls.slice(n).map(x=>x.action),before);
 assert.deepEqual(after,['perf:candidates']);
 assert.match(await page.locator('#ncWorkerHint').textContent(),/1명 검색/);
 assert.doesNotMatch(await page.locator('#editorMessage').textContent(),/필수/);
 console.log('PASS Enter in worker search searches');
 await c.close();
}finally{await browser.close();server.close();}

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[A-Za-z0-9_.-]+\.(html|js|css)$/.test(name)){res.writeHead(404).end();return;}const body=await fs.readFile(path.join(process.cwd(),name));res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
let failed=false;
try{
 async function make(role='super_admin',permissions={}){
 const c=await browser.newContext({viewport:{width:1440,height:900}});
 await c.addInitScript(({role,permissions})=>{
  const p={id:'qa-actor',role,status:'approved',permissions};const permit=(x,m)=>!!x&&(x.role==='super_admin'||m==='safety_view'||m==='performance'&&(x.permissions.accident||x.permissions.penalty)||x.permissions[m]===true);
  const write=(x,m)=>!!x&&(x.role==='super_admin'||x.role==='admin'&&x.permissions[m]===true&&x.permissions[m+'_write']===true);
  const worker={key:'worker:QA-1',name:'검증 근로자',worker_no:'QA-1',company:'검증 업체',trade:'배관',resigned:false};
  const c={id:'case-1',worker_key:worker.key,worker_name:worker.name,worker_no:worker.worker_no,company:worker.company,trade:worker.trade,occurred_on:'2026-11-24',accident_type:'넘어짐',status:'tracking',next_action:'2099-12-30',location:'통로',circumstance:'검증용 사고 경위',revision:1};
  const actions=[{action_on:'2026-11-24',status:'registered',note:'최초 등록',actor_name:'검증 담당'}];
  let held=true;let penalty=[{id:'p1',source_id:'nc-1',level:'2OUT',issued_on:'2026-09-01',reason:'검증용 위반',expired_on:'2026-10-31'},{id:'p2',level:'2OUT',issued_on:'2026-09-15',reason:'검증용 위반2',expired_on:'2026-11-14'}];
  const calls=[];window.__perfCalls=calls;
  const perf=async(action,data={})=>{calls.push({action,data});
   if(action==='candidates')return {workers:[worker]};
   if(action==='accident_list')return {rows:[c],writable:write(p,'accident')};
   if(action==='accident_detail')return {record:c,actions:[...actions].reverse(),writable:write(p,'accident')};
   if(action==='accident_action'){c.status=data.status;c.next_action=data.next_action||null;c.revision++;actions.push({action_on:'2026-12-04',status:data.status,note:data.note,actor_name:'검증 담당'});return {id:c.id};}
   if(action==='penalty_list')return {rows:[{worker_key:worker.key,worker_name:worker.name,worker_no:worker.worker_no,company:worker.company,last1:null,last2:'2026-09-15',held,has1:false,has2:false,has_expired:!held}],writable:write(p,'penalty')};
   if(action==='penalty_detail')return {hold:{active:held},penalties:penalty.map(v=>({...v,held,expired:!held,can_archive:!held&&write(p,'penalty')})),audit:[],writable:write(p,'penalty')};
   if(action==='penalty_release'){held=false;return {};}
   if(action==='penalty_archive'){penalty=penalty.filter(x=>x.id!==data.id);return {};}
   return {id:'new'};
  };
  window.SHESEC=Object.freeze({profile:p,permit,canWrite:write,guard:async m=>({ok:permit(p,m),profile:p}),performance:perf,nonconformity:async(action,data)=>{calls.push({action:'nc_'+action,data});if(action==='list')return {rows:[],total:0,counts:{}};if(action==='create')return {id:'new-nc',management_no:'20261204-01'};return {};}});
 },{role,permissions});const page=await c.newPage();page.on('dialog',d=>void d.accept());return {c,page};
 }
 const {c,page}=await make();
 await page.goto(base+'performance.html');await page.locator('#accidentOpen').waitFor({state:'visible'});
 assert.equal(await page.locator('#menuTitle').textContent(),'실적관리');assert.equal(await page.locator('#penaltyOpen').isEnabled(),true);
 assert.equal(await page.locator('.portal-header').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 assert.equal(await page.locator('.cards').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),3);
 assert.equal(await page.evaluate(()=>window.__perfCalls.length),0);
 await page.locator('.workspace-toggle').click();assert.equal(await page.locator('.workspace-disclosure').evaluate(e=>e.open),false);await page.locator('.workspace-toggle').click();
 await page.setViewportSize({width:390,height:844});assert.equal(await page.locator('.cards').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 await page.setViewportSize({width:1440,height:900});await page.locator('#accidentOpen').click();await page.waitForURL('**/performance-detail.html?tab=accident');await page.locator('#rows button').first().waitFor({state:'visible'});
 assert.equal(await page.locator('#perfCrumb').textContent(),'사고관리');
 assert.equal(await page.locator('#pageTitle').textContent(),'사고관리');
 assert.equal(await page.locator('.panel').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 assert.ok(await page.locator('.workspace').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length>=2));
 await page.locator('#rows button').first().click();await page.getByText('검증용 사고 경위').waitFor();
 await page.locator('#detail textarea[name="note"]').fill('추적관리 검증');await page.locator('#detail select[name="status"]').selectOption('closed');await page.locator('#detail button[type="submit"]').click();await page.getByText('추적관리 검증',{exact:true}).waitFor();
 assert.equal(await page.locator('[role=tablist]').count(),0);await page.locator('#perfMenuLink').click();await page.locator('#penaltyOpen').click();await page.waitForURL('**/performance-detail.html?tab=penalty');assert.equal(await page.locator('[role=tablist]').count(),0);await page.locator('#rows tr[data-held="true"]').waitFor();await page.locator('#rows button').first().click();await page.getByText('지속관리 대상 · 관리자 조치 전까지 빨간색 유지 (퇴사·기간 경과 포함)').waitFor();
 assert.equal(await page.locator('#detail .perf-red').count(),3);assert.equal(await page.locator('#detail').getByRole('button',{name:'삭제',exact:true}).count(),0);
 await page.locator('#detail textarea[name="note"]').fill('조치 완료 검증');await page.getByRole('button',{name:'조치 완료 및 지속관리 해제'}).click();await page.locator('#detail .expired').first().waitFor();assert.equal(await page.locator('#detail').getByRole('button',{name:'삭제',exact:true}).count(),2);
 await page.locator('#detail').getByRole('button',{name:'삭제',exact:true}).first().click();await page.waitForFunction(()=>document.querySelectorAll('#detail .expired').length===1);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));/* a phone shows the list or the record, not both */await page.locator('#close').click();await page.locator('#create').click();await page.locator('#detail .perf-worker-picker').waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 console.log('BROWSER desktop/mobile tracking, hold and authorized archive PASS');
 await page.goto(base+'nonconformity.html');await page.locator('#write').waitFor({state:'visible'});await page.locator('#write').click();await page.locator('input[name="penalty"][value="1OUT"]').check();await page.locator('#ncWorkerSearch').fill('검증');await page.locator('#ncWorkerFind').click();await page.locator('#ncWorkerKey option[value="worker:QA-1"]').waitFor({state:'attached'});await page.locator('#ncWorkerKey').selectOption('worker:QA-1');
 assert.equal(await page.locator('input[name="violator"]').inputValue(),'검증 근로자');assert.equal(await page.locator('input[name="company"]').inputValue(),'검증 업체');assert.equal(await page.locator('input[name="trade"]').inputValue(),'배관');
 await page.locator('input[name="detector"]').fill('검증 담당');await page.locator('select[name="detector_org"]').selectOption('한양');await page.locator('select[name="category"]').selectOption('기타');await page.locator('textarea[name="content"]').fill('검증');await page.locator('#save').click();await page.waitForFunction(()=>window.__perfCalls.some(c=>c.action==='nc_create'&&c.data.worker_key==='worker:QA-1'&&c.data.penalty==='1OUT'));
 console.log('BROWSER nonconformity source selection PASS');await c.close();
 const viewer=await make('viewer_admin',{accident:true,accident_write:false});await viewer.page.goto(base+'performance.html');await viewer.page.locator('#accidentOpen').waitFor();assert.equal(await viewer.page.locator('#penaltyOpen').isDisabled(),true);await viewer.page.locator('#accidentOpen').click();await viewer.page.locator('#rows button').first().waitFor();assert.equal(await viewer.page.locator('[role=tablist]').count(),0);assert.equal(await viewer.page.locator('#create').isVisible(),false);await viewer.page.locator('#rows button').first().click();await viewer.page.getByText('검증용 사고 경위').waitFor();assert.equal(await viewer.page.locator('#detail form').count(),0);await viewer.page.goto(base+'performance-detail.html?tab=penalty');await viewer.page.locator('#gate').waitFor({state:'visible'});assert.equal(await viewer.page.locator('#app').isVisible(),false);assert.equal(await viewer.page.evaluate(()=>window.__perfCalls.length),0);await viewer.c.close();
 const denied=await make('viewer_admin',{});await denied.page.goto(base+'performance.html');await denied.page.locator('#gate').waitFor({state:'visible'});assert.equal(await denied.page.locator('#menu').isVisible(),false);await denied.page.goto(base+'performance-detail.html?tab=penalty');await denied.page.locator('#gate').waitFor({state:'visible'});assert.equal(await denied.page.locator('#app').isVisible(),false);await denied.c.close();console.log('BROWSER independent viewer/denied module gates PASS');
}catch(e){console.error(e);failed=true;}finally{await browser.close();server.close();}
if(failed)process.exitCode=1;

// Browser check: 휴대폰 한 화면 보기 (ehs-mobile-fit.css/js). On a phone, lists and the statistics page
// fit the screen without sideways or inner scrolling and turn pages with buttons; on a PC nothing changes.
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
const init=()=>{
 const p={id:'qa',role:'super_admin',status:'approved',permissions:{}},calls=[];window.__calls=calls;
 const row=(page,i)=>({id:'n'+page+'-'+i,management_no:'20261201-'+String(page*30+i+1).padStart(2,'0'),registered_date:'2026-12-01',trade:'기계배관 및 덕트 보온공사',company:'검증 업체 '+i,violator:'검증 근로자',category:'추락 (안전대 미체결)',action_entered:i%2===0,work_stopped:false,penalty:'none',revision:1});
 const n=v=>({complete:v,target:v*2});
 window.SHESEC=Object.freeze({profile:p,permit:()=>true,canWrite:()=>true,guard:async()=>({ok:true,profile:p}),performance:async()=>({workers:[]}),
  nonconformity:async(action,data)=>{calls.push({action,data});return action==='list'?{rows:Array.from({length:30},(_,i)=>row(data.page?data.page-1:0,i)),total:60,counts:{all:60,action_entered:30,action_missing:30,stopped:0}}:{};},
  statistics:async()=>({safety:{nonconformity:5,work_stopped:1,recurrence:2,unassigned_nonconformity:0,unassigned_recurrence:0,companies:Array.from({length:14},(_,i)=>({company:'검증 업체 '+(i+1),nonconformity:i,work_stopped:0,recurrence:1}))},health:{},roster:{},education:{five_scope:n(5),five_course_counts:{},courses:{},companies:[]},performance:{}})});
};
const open=async(file,width,height)=>{const c=await browser.newContext({viewport:{width,height},...(width<768?{isMobile:true,hasTouch:true}:{})});await c.addInitScript(init);const p=await c.newPage();await p.goto(base+file);return p;};
const fits=(p,what)=>p.waitForFunction(()=>{const d=document.documentElement;return d.scrollHeight<=innerHeight+30&&d.scrollWidth<=innerWidth;},null,{timeout:8000}).catch(async()=>assert.fail(what+' does not fit: '+await p.evaluate(()=>document.documentElement.scrollWidth+'x'+document.documentElement.scrollHeight+' in '+innerWidth+'x'+innerHeight)));
const inner=p=>p.evaluate(()=>[...document.querySelectorAll('main *')].filter(e=>e.getClientRects().length&&/auto|scroll/.test(getComputedStyle(e).overflow)&&!/^(TEXTAREA|SELECT|INPUT)$/.test(e.tagName)&&(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1)).map(e=>e.tagName+'#'+e.id+'.'+e.className));
const shown=p=>p.locator('#rows tr:not(.fit-off)').allTextContents();
try{
 for(const [w,h] of [[360,740],[390,844]]){
  const p=await open('nonconformity.html',w,h);await p.locator('#rows tr').first().waitFor();
  await p.locator('.fit-pager:not([hidden])').waitFor();await fits(p,'부적합 목록 '+w);assert.deepEqual(await inner(p),[]);
  const seen=await shown(p);assert.ok(seen.length>=3&&seen.length<30);assert.equal(await p.locator('#next').isVisible(),false);
  // Every row of the server page is reachable, and the button then asks the server for its next page.
  const [prev,next]=[p.locator('.fit-pager button').first(),p.locator('.fit-pager button').last()];
  assert.equal(await prev.isDisabled(),true);
  const lists=()=>p.evaluate(()=>window.__calls.filter(x=>x.action==='list').length),before=await lists();
  let all=[...seen];for(let i=0;i<12&&all.length<30;i++){await next.click();all.push(...await shown(p));}
  assert.equal(new Set(all).size,30);assert.equal(await lists(),before);
  await next.click();await p.waitForFunction(n=>window.__calls.filter(x=>x.action==='list').length>n,before);
  await p.context().close();

  const s=await open('statistics.html',w,h);await s.locator('.fit-tabs').waitFor();
  assert.equal(await s.locator('.stats-section:visible').count(),1);
  for(const i of [0,1,2,3,4,5]){await s.locator('.fit-tabs button').nth(i).click();assert.equal(await s.locator('.stats-section:visible').count(),1);assert.deepEqual(await inner(s),[]);}
  await s.locator('.fit-tabs button').first().click();await s.locator('#safeCompany').click();
  await s.locator('#safetyCompanyRows .fit-pager:not([hidden])').waitFor();await fits(s,'통계 업체별 '+w);assert.deepEqual(await inner(s),[]);
  await s.context().close();
 }
 // PC: no pager, no tabs, every section and row as before.
 const d=await open('nonconformity.html',1440,900);await d.locator('#rows tr').first().waitFor();await d.waitForTimeout(200);
 assert.equal(await d.locator('#rows tr:visible').count(),30);assert.equal(await d.locator('.fit-pager:visible').count(),0);assert.equal(await d.locator('#next').isVisible(),true);
 assert.equal(await d.locator('#rows tr').first().evaluate(e=>getComputedStyle(e).display),'table-row');
 const t=await open('statistics.html',1440,900);await t.locator('#results').waitFor();
 assert.equal(await t.locator('.stats-section:visible').count(),5);assert.equal(await t.locator('.fit-tabs:visible').count(),0);
 // 연명부 is left out on purpose.
 assert.doesNotMatch(await fs.readFile('roster.html','utf8'),/ehs-mobile-fit/);
 console.log('PASS mobile fit: lists, paging, statistics tabs, PC unchanged');
}finally{await browser.close();server.close();}

// Main screen redesign (2026-12-16) browser regression.
// Uses a mocked SHESEC (no server, no real data). Checks that the new layout
// keeps every module route and permission gate, that banner shortcuts reuse the
// module cards, that settings stay super-admin only, that the dashboard shows
// "-" when no summary is available, renders the server summary when it is, and that
// desktop and mobile layouts do not overflow.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const types={html:'text/html',css:'text/css',js:'application/javascript',svg:'image/svg+xml',webp:'image/webp'};
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^(assets\/)?[A-Za-z0-9_.-]+\.(html|css|js|svg|webp)$/.test(name)){res.writeHead(404).end();return;}const body=await fs.readFile(name);res.writeHead(200,{'Content-Type':types[name.split('.').pop()]+'; charset=utf-8'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const exe=process.env.EHS_CHROME||'/usr/bin/google-chrome';
const b=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const routes={safety:'safety_menu.html',health:'health_menu.html',roster:'roster.html',education:'dashboard.html',performance:'performance.html',statistics:'statistics.html'};
async function session(width,role,perms,summary,notices){
 const c=await b.newContext({viewport:{width,height:900}});
 const nav=[];
 await c.route('**/*',async route=>{const u=new URL(route.request().url());if(!u.href.startsWith(base))return route.abort();
  const file=u.pathname.slice(1);if(route.request().isNavigationRequest()&&file!=='index.html'){nav.push(file);return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>stub</title>'});}
  return route.continue();});
 await c.addInitScript(([role,perms,summary,notices])=>{
  let logged=false;
  const prof={id:'qa',name:'가상 담당자',role,status:'approved',permissions:perms,maintenance:false};
  const permit=(p,m)=>!!p&&(p.role==='super_admin'||(m==='safety_menu'||m==='safety_view'?perms.safety===true:m==='health_menu'?perms.health===true:m==='education_menu'?perms.education===true:perms[m]===true));
  window.SHESEC={guard:async()=>logged?{ok:true,profile:prof}:{ok:false,reason:'login'},permit,canWrite:()=>false,
   get profile(){return logged?prof:null;},
   login:async()=>{logged=true;sessionStorage.setItem('she_v24_opaque_session_test','qa-token');return prof;},
   logout:async()=>{logged=false;sessionStorage.removeItem('she_v24_opaque_session_test');document.dispatchEvent(new Event('she:session-reset'));},
   users:async()=>[],registrationStatus:async()=>({enabled:false}),adminAccessSnapshot:async()=>[],connectedUsers:async()=>[],securityEvents:async()=>[],
   ...(summary?{homeSummary:async()=>{window.__homeCalls=(window.__homeCalls||0)+1;if(summary==='fail'){const e=new Error('x');e.status=503;throw e;}return JSON.parse(summary);}}:{}),
   ...(notices?{community:async(action,data)=>{(window.__noticeCalls=window.__noticeCalls||[]).push([action,data.board]);if(notices==='fail')throw new Error('x');return {posts:JSON.parse(notices)};}}:{})};
 },[role,perms,summary,notices]);
 const p=await c.newPage();const errors=[],dialogs=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());void d.accept();});
 await p.goto(base+'index.html',{waitUntil:'domcontentloaded'});
 await p.locator('#sheGateName').fill('qa-user');await p.locator('#sheGateBirth').fill('qa123456');await p.locator('#sheGateSubmit').click();
 await p.waitForFunction(()=>document.body.classList.contains('she-portal-active')&&!document.body.classList.contains('she-locked'));
 return {c,p,nav,errors,dialogs};
}
const enabled=p=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#shePortal [data-she-module]')].map(a=>[a.dataset.sheModule,!a.classList.contains('is-disabled')])));
try{
 for(const width of [1920,1440,1280,390]){
  // Restricted account: safety + education only.
  let s=await session(width,'viewer_admin',{safety:true,education:true});
  const en=await enabled(s.p);
  assert.deepEqual({safety:en.safety,health:en.health,roster:en.roster,education:en.education,performance:en.performance,statistics:en.statistics,admin:en.admin},{safety:true,health:false,roster:false,education:true,performance:false,statistics:false,admin:false});
  assert.equal(await s.p.locator('#shePortal [data-she-module]').count(),9,'all 8 modules + settings stay in the page');
  assert.equal(await s.p.locator('.she-home-settings [data-she-module="admin"]').isVisible(),false,'settings hidden for non super admin');
  // Dashboard: no invented numbers.
  const kpis=await s.p.locator('#sheHomeDashboard [data-kpi-value]').allTextContents();assert.deepEqual(kpis,['-','-','-','-']);
  assert.match(await s.p.locator('#sheHomeDateText').textContent(),/^20\d{2}\. \d{2}\. \d{2} \(.\)$/);
  // Layout.
  const layout=await s.p.evaluate(()=>({cols:getComputedStyle(document.querySelector('#shePortal .she-modules')).gridTemplateColumns.split(' ').length,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,tiles:getComputedStyle(document.querySelector('.she-home-tiles')).display,rows:new Set([...document.querySelectorAll('#shePortal .she-modules>.she-module')].map(a=>Math.round(a.getBoundingClientRect().top))).size}));
  assert.equal(layout.cols,4,'4 x 2 module grid');assert.equal(layout.rows,2,'8 module cards in exactly 2 rows');assert.ok(layout.overflow<=0,'no horizontal overflow '+layout.overflow);
  if(width>=1280){assert.notEqual(layout.tiles,'none');
   const fit=await s.p.evaluate(()=>{const e=document.getElementById('shePortal'),r=e.getBoundingClientRect();return {z:parseFloat(e.dataset.fitZoom),left:r.left/innerWidth,bottom:(innerHeight-r.bottom)/innerHeight};});
   assert.ok(Math.abs(fit.left-.05)<.01,'side margin ~5% each '+fit.left);
   assert.ok(fit.z<=.901||fit.z>=1.599||Math.abs(fit.bottom-.1)<.02||(fit.z>=.899&&Math.abs(fit.bottom-.02)<.02),'bottom margin ~10% (or ~2% at the 90% floor) '+JSON.stringify(fit));
  }
  // Denied module: alert, no navigation.
  await s.p.locator('#shePortal .she-modules [data-she-module="health"]').click();assert.equal(s.nav.length,0);assert.ok(s.dialogs.length>=1);
  // Allowed module card and banner shortcut route through the same handler.
  await s.p.locator('#shePortal .she-modules [data-she-module="education"]').click();await s.p.waitForURL('**/dashboard.html');assert.deepEqual(s.nav,['dashboard.html']);
  assert.deepEqual(s.errors,[]);await s.c.close();
  if(width>=1280){
   s=await session(width,'viewer_admin',{safety:true});
   await s.p.locator('.she-home-tile[data-she-shortcut="safety"]').click();await s.p.waitForURL('**/safety_menu.html*');assert.deepEqual(s.nav,['safety_menu.html']);
   await s.c.close();
  }
  // Super admin: every module route and settings.
  for(const [mod,file] of Object.entries(routes)){
   s=await session(width,'super_admin',{});
   await s.p.locator(`#shePortal .she-modules [data-she-module="${mod}"]`).click();await s.p.waitForURL('**/'+file+'*');assert.deepEqual(s.nav,[file],mod);assert.deepEqual(s.errors,[]);await s.c.close();
  }
  s=await session(width,'super_admin',{});
  assert.equal(await s.p.locator('.she-home-settings [data-she-module="admin"]').isVisible(),true,'settings visible for super admin');
  for(const mod of ['library','community']){
   const t=await session(width,'super_admin',{});
   await t.p.locator(`#shePortal .she-modules [data-she-module="${mod}"]`).click();await t.p.waitForURL('**/ehs-preview.html*');assert.deepEqual(t.nav,['ehs-preview.html'],mod);assert.deepEqual(t.errors,[]);await t.c.close();
  }
  // Logout clears the dashboard back to the neutral state.
  await s.p.evaluate(()=>window.SHEIndex.logout());await s.p.locator('#sheGateName').waitFor({state:'visible'});
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-kpi-value]').allTextContents(),['-','-','-','-']);
  assert.deepEqual(s.errors,[]);await s.c.close();
  console.log('HOME_REDESIGN_BROWSER',JSON.stringify({width,routes:Object.keys(routes).length+2,permissionGate:true,settingsSuperOnly:true,noFabricatedNumbers:true}));
 }
 // Latest notice bar: between the cards and the dashboard, newest post wins over a pinned
 // older one, NEW only for 3 days, text never parsed as HTML, empty/failed states stay usable.
 for(const width of [1920,1366,390,360]){
  const ago=h=>new Date(Date.now()-h*3600000).toISOString(),title='<b>동절기</b> 한파 대비 작업안전 수칙 및 휴게시설 운영 안내 '.repeat(3).trim();
  const posts=JSON.stringify([{id:'1',title:'고정된 예전 공지',pinned:true,created_at:ago(2000)},{id:'2',title,pinned:false,created_at:ago(5)},{id:'3',title:'지난 공지',pinned:false,created_at:ago(100)}]);
  let s=await session(width,'viewer_admin',{safety:true},undefined,posts);const bar=s.p.locator('#sheHomeNotice'),text=s.p.locator('[data-notice-title]');
  await s.p.waitForFunction(()=>document.querySelector('[data-notice-title]').textContent.includes('동절기'));
  assert.equal(await text.textContent(),title);assert.equal(await s.p.locator('[data-notice-title] b').count(),0);
  assert.equal(await s.p.locator('[data-notice-new]').isVisible(),true);assert.match(await s.p.locator('[data-notice-date]').textContent(),/^20\d{2}\. \d{2}\. \d{2}$/);
  const box=await s.p.evaluate(()=>{const q=x=>document.querySelector(x).getBoundingClientRect(),n=q('#sheHomeNotice');return {after:n.top>=q('#shePortal .she-modules').bottom,before:n.bottom<=q('#sheHomeDashboard').top,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,h:n.height,inside:q('.she-home-notice-go').right<=n.right};});
  assert.ok(box.after&&box.before&&box.inside&&box.overflow<=0&&box.h>=40&&box.h<=90,JSON.stringify(box));
  await s.p.evaluate(()=>{for(let i=0;i<5;i++)document.body.classList.toggle('qa-x');document.dispatchEvent(new Event('visibilitychange'));});await s.p.waitForTimeout(200);
  assert.deepEqual(await s.p.evaluate(()=>window.__noticeCalls),[['list','announcements']],'one list call');
  if(process.env.EHS_NOTICE_SHOT)await s.p.screenshot({path:process.env.EHS_NOTICE_SHOT+width+'.png'});
  await bar.click();await s.p.waitForURL('**/community.html?board=announcements*');assert.deepEqual(s.nav,['community.html']);assert.deepEqual(s.errors,[]);await s.c.close();
  s=await session(width,'viewer_admin',{safety:true},undefined,JSON.stringify([{id:'3',title:'지난 공지',created_at:ago(100)}]));
  await s.p.waitForFunction(()=>document.querySelector('[data-notice-title]').textContent==='지난 공지');assert.equal(await s.p.locator('[data-notice-new]').isVisible(),false);
  await s.p.evaluate(()=>window.SHEIndex.logout());await s.p.locator('#sheGateName').waitFor({state:'visible'});assert.equal(await s.p.locator('[data-notice-title]').textContent(),'공지 확인 중','logout clears the title');await s.c.close();
  for(const [v,msg] of [['[]','등록된 공지사항이 없습니다.'],['fail','공지사항을 불러오지 못했습니다. 눌러서 게시판에서 확인하세요.']]){
   s=await session(width,'viewer_admin',{safety:true},undefined,v);await s.p.waitForFunction(m=>document.querySelector('[data-notice-title]').textContent===m,msg);assert.deepEqual(s.errors,[]);await s.c.close();
  }
  console.log('HOME_NOTICE_BAR',JSON.stringify({width,...box}));
 }
 // Connected summary (mocked server response): values render, one call per tab, failure shows "-".
 {
  const sample={as_of:'2026-12-16',generated_at:'17:06',roster:{active:532,total:590},
   education:{today:[{time:'07:00',title:'특별교육 (공통)',count:12},{time:'13:00',title:'오후 특별교육 (허가)',count:0}],today_count:12,today_sessions:2,regular_available:true,regular_incomplete:40,regular_companies:[{company:'가상업체',count:30},{company:null,count:10}],expiring_count:3,expiring:[{course:'공통교육',days:2,count:3}]},
   penalties:{allowed:true,total:3,rows:[{name:'가상근로자A',company:'가상업체',trade:'배관',level:'2OUT',held:true},{name:'가상근로자B',company:'가상설비',trade:'',level:'2OUT',held:false},{name:'가상근로자C',company:'',trade:'용접',level:'1OUT',held:false}]},
   performance:{month_accidents:1},health:{active_cases:2,groups:[{label:'입사 보류',count:2}]},
   weather:{location:'경기도 평택시 고덕동',condition:'snow',label:'눈',temp:-1.2,wind:3.4,humidity:80,rain_1h:0,observed_at:'16:00',source:'기상청'}};
  let s=await session(1440,'viewer_admin',{safety:true},JSON.stringify(sample));
  await s.p.waitForFunction(()=>document.querySelector('#sheHomeDashboard [data-kpi="active"] [data-kpi-value]').textContent==='532');
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-kpi-value]').allTextContents(),['532','12','1','2']);
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-panel="schedule"] li').allTextContents(),['07:00특별교육 (공통)12명','13:00오후 특별교육 (허가)0명']);
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-panel="penalty"] li').allTextContents(),['가상근로자A가상업체 · 배관2OUT · 지속관리','가상근로자B가상설비 · 공종 미지정2OUT','가상근로자C업체 미지정 · 용접1OUT']);
  assert.equal(await s.p.locator('#sheHomeDashboard [data-panel="penalty"] [data-count]').textContent(),'3명');
  assert.equal(await s.p.locator('#sheHomeDashboard [data-panel="regular"]').count(),0,'정기교육 미이수자 panel replaced');
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-panel="expiring"] li').allTextContents(),['공통교육D-2 · 3명']);
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-panel="findings"] li').allTextContents(),['입사 보류2명']);
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-panel="alerts"] li').allTextContents(),['정기교육 미이수40명','교육 만료 도래3명','유소견자 확인2명']);
  assert.equal(await s.p.locator('#sheHomeAsOf').textContent(),'기준 2026-12-16 17:06');
  const wx=await s.p.evaluate(()=>{const q=a=>document.querySelector('#sheHomeDashboard ['+a+']').textContent;return {cond:document.querySelector('.she-home-weather').dataset.condition,shown:[...document.querySelectorAll('.she-home-wx-svg')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.dataset.wx),temp:q('data-wx-temp'),label:q('data-wx-label'),wind:q('data-wx-wind'),hum:q('data-wx-hum'),note:q('data-wx-note'),chip:document.querySelector('[data-wx-chip]').textContent};});
  assert.deepEqual(wx,{cond:'snow',shown:['snow'],temp:'-1.2',label:'눈',wind:'3.4',hum:'80',note:'경기도 평택시 고덕동 · 기상청 16:00 실황',chip:'눈 -1.2°C · 풍속 3.4 m/s'});
  if(process.env.EHS_SHOT)await s.p.locator('#sheHomeDashboard').screenshot({path:process.env.EHS_SHOT});
  // Body class changes and tab focus must reuse the cached summary (no extra server calls).
  await s.p.evaluate(()=>{for(let i=0;i<5;i++){document.body.classList.toggle('qa-x');}document.dispatchEvent(new Event('visibilitychange'));});
  await s.p.waitForTimeout(300);assert.equal(await s.p.evaluate(()=>window.__homeCalls),1,'one summary call per tab');
  assert.deepEqual(s.errors,[]);await s.c.close();
  s=await session(1440,'viewer_admin',{safety:true},JSON.stringify({...sample,penalties:{allowed:false}}));
  await s.p.waitForFunction(()=>document.querySelector('#sheHomeDashboard [data-kpi="active"] [data-kpi-value]').textContent==='532');
  assert.equal(await s.p.locator('#sheHomeDashboard [data-panel="penalty"] li').count(),0);
  assert.match(await s.p.locator('#sheHomeDashboard [data-panel="penalty"] [data-empty]').textContent(),/권한/);
  await s.c.close();
  s=await session(1440,'viewer_admin',{safety:true},'fail');
  await s.p.waitForFunction(()=>/실패/.test(document.getElementById('sheHomeAsOf').textContent));
  assert.deepEqual(await s.p.locator('#sheHomeDashboard [data-kpi-value]').allTextContents(),['-','-','-','-']);
  assert.equal(await s.p.evaluate(()=>document.querySelector('.she-home-weather').dataset.condition),'unknown');
  assert.equal(await s.p.locator('#sheHomeDashboard [data-wx-temp]').textContent(),'-');
  assert.equal(await s.p.locator('#sheHomeDashboard [data-panel="penalty"] li').count(),0);
  await s.p.evaluate(()=>{for(let i=0;i<5;i++)document.body.classList.toggle('qa-x');});await s.p.waitForTimeout(300);
  assert.equal(await s.p.evaluate(()=>window.__homeCalls),1,'failed summary is not retried in a loop');
  assert.deepEqual(s.errors,[]);await s.c.close();
  console.log('HOME_SUMMARY_BROWSER',JSON.stringify({values:true,penalties:true,penaltyGate:true,weather:true,cachedPerTab:true,failureShowsDash:true,noRetryLoop:true}));
 }
}finally{await b.close();server.close();}

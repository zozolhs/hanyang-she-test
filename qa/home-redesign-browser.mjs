// Main screen redesign (2026-12-16) browser regression.
// Uses a mocked SHESEC (no server, no real data). Checks that the new layout
// keeps every module route and permission gate, that banner shortcuts reuse the
// module cards, that settings stay super-admin only, that the dashboard shows
// "-" instead of invented numbers while no summary endpoint exists, and that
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
async function session(width,role,perms){
 const c=await b.newContext({viewport:{width,height:900}});
 const nav=[];
 await c.route('**/*',async route=>{const u=new URL(route.request().url());if(!u.href.startsWith(base))return route.abort();
  const file=u.pathname.slice(1);if(route.request().isNavigationRequest()&&file!=='index.html'){nav.push(file);return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>stub</title>'});}
  return route.continue();});
 await c.addInitScript(([role,perms])=>{
  let logged=false;
  const prof={id:'qa',name:'가상 담당자',role,status:'approved',permissions:perms,maintenance:false};
  const permit=(p,m)=>!!p&&(p.role==='super_admin'||(m==='safety_menu'||m==='safety_view'?perms.safety===true:m==='health_menu'?perms.health===true:m==='education_menu'?perms.education===true:perms[m]===true));
  window.SHESEC={guard:async()=>logged?{ok:true,profile:prof}:{ok:false,reason:'login'},permit,canWrite:()=>false,
   get profile(){return logged?prof:null;},
   login:async()=>{logged=true;sessionStorage.setItem('she_v24_opaque_session_test','qa-token');return prof;},
   logout:async()=>{logged=false;sessionStorage.removeItem('she_v24_opaque_session_test');document.dispatchEvent(new Event('she:session-reset'));},
   users:async()=>[],registrationStatus:async()=>({enabled:false}),adminAccessSnapshot:async()=>[],connectedUsers:async()=>[],securityEvents:async()=>[]};
 },[role,perms]);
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
   assert.ok(fit.z<=.801||fit.z>=1.599||Math.abs(fit.bottom-.1)<.02,'bottom margin ~10% '+JSON.stringify(fit));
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
}finally{await b.close();server.close();}

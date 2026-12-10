import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[A-Za-z0-9_.-]+\.(html|css|js)$/.test(name)){res.writeHead(404).end();return;}const body=await fs.readFile(name);res.writeHead(200,{'Content-Type':name.endsWith('.js')?'application/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 for(const width of [1440,390]){
  const c=await b.newContext({viewport:{width,height:900}});let requests=0,fail=true;
  await c.route('**/*',async route=>{const u=new URL(route.request().url());if(!u.href.startsWith(base))return route.abort();if(u.pathname.endsWith('/portal-admin-templates.js')){requests++;if(fail){fail=false;return route.abort();}}return route.continue();});
  await c.addInitScript(()=>{
   let role='viewer_admin',logged=false;const calls=[];window.__portalCalls=calls;
   const profile=()=>({id:'qa',name:'가상 담당자',role,status:'approved',permissions:{safety:true},maintenance:false});
   window.__setRole=r=>{role=r;};
   const permit=(p,m)=>!!p&&(m==='safety_view'||m==='safety_menu'||m==='safety'||p.role==='super_admin');
   window.SHESEC={guard:async()=>logged?{ok:true,profile:profile()}:{ok:false,reason:'login'},permit,canWrite:()=>false,login:async()=>{logged=true;sessionStorage.setItem('she_v24_opaque_session_test','qa-token');return profile();},logout:async()=>{logged=false;sessionStorage.removeItem('she_v24_opaque_session_test');document.dispatchEvent(new Event('she:session-reset'));},users:async()=>{calls.push('users');return [];},registrationStatus:async()=>{calls.push('registration');return {enabled:false};},adminAccessSnapshot:async()=>{calls.push('access');return [];},connectedUsers:async()=>[],securityEvents:async()=>[]};
  });
  const p=await c.newPage();p.on('dialog',d=>void d.accept());const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'index.html',{waitUntil:'domcontentloaded'});await p.locator('#sheGateName').fill('qa-user');await p.locator('#sheGateBirth').fill('qa123456');await p.locator('#sheGateSubmit').click();await p.waitForFunction(()=>document.body.classList.contains('she-portal-active'));assert.equal(requests,0);
  await p.evaluate(()=>window.SHEIndex.openModule('admin'));assert.equal(requests,0);assert.equal(await p.locator('#sheSecureAdmin').count(),0);
  await p.evaluate(async()=>{window.__setRole('super_admin');await window.SHEIndex.checkAccess(true);});
  await p.evaluate(()=>window.SHEIndex.openModule('admin'));assert.equal(requests,1);assert.equal(await p.locator('#sheSecureAdmin').count(),0);
  await p.evaluate(()=>Promise.all([window.SHEIndex.openModule('admin'),window.SHEIndex.openModule('admin')]));await p.locator('#sheSecureAdmin').waitFor({state:'visible'});assert.equal(requests,2);assert.equal(await p.locator('#sheSecureAdmin').count(),1);assert.equal(await p.evaluate(()=>window.__portalCalls.length),0);
  await p.locator('#sheSettingsApproval').click();await p.waitForFunction(()=>window.__portalCalls.includes('users')&&window.__portalCalls.includes('registration'));
  await p.locator('#sheSettingsServer').click();await p.waitForFunction(()=>window.__portalCalls.includes('access'));await p.locator('#sheAdminAccessPanel').waitFor({state:'visible'});
  await p.locator('#sheSecureClose').click();await p.evaluate(()=>window.SHEIndex.openModule('admin'));assert.equal(requests,2);
  await p.evaluate(async()=>{window.__setRole('viewer_admin');await window.SHEIndex.checkAccess(true);});assert.equal(await p.locator('#sheSecureAdmin').isHidden(),true);
  await p.evaluate(()=>window.SHEIndex.logout());await p.locator('#sheGateName').waitFor({state:'visible'});assert.deepEqual(errors,[]);console.log('PORTAL_BROWSER',JSON.stringify({width,initialRequests:0,adminAttempts:requests,roleAndLogout:true}));await c.close();
 }
}finally{await b.close();server.close();}

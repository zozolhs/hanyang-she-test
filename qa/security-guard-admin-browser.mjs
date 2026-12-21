// Settings screen: the 🚫 보안 차단 관리 panel renders policy, exemptions, IP blocks and incidents,
// and its buttons call SHESEC.securityAdmin with the right arguments (SHESEC is stubbed).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[A-Za-z0-9_.-]+\.(html|css|js)$/.test(name)){res.writeHead(404).end();return;}const body=await fs.readFile(name);res.writeHead(200,{'Content-Type':name.endsWith('.js')?'application/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const exe=process.env.CHROME_PATH||'/usr/bin/google-chrome';
const b=await chromium.launch({executablePath:exe,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const c=await b.newContext({viewport:{width:1440,height:900}});
 await c.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
 await c.addInitScript(()=>{
  let logged=false;const calls=[];window.__calls=calls;
  const profile=()=>({id:'owner',name:'본인',role:'super_admin',status:'approved',permissions:{safety:true},maintenance:false});
  const permit=(p)=>!!p;
  const state={policy:{devtools_guard:true,devtools_action:'block',ip_guard:true,allowed_countries:[]},exempt:[{account_id:'owner',login_id:'owner',name:'본인',note:'owner'}],
   ip_blocks:[{id:7,cidr:'198.51.100.0/24',reason:'시험',created_at:'2026-12-21T00:00:00Z',expires_at:null}],
   incidents:[{id:11,kind:'devtools_block',account_id:'u2',login_id:'user2',name:'근로자',current_status:'blocked',detected_at:'2026-12-21T01:00:00Z',ip:'203.0.113.9',country:'KR',module:'roster.html',signal:'ctrl_shift_i',confidence:'high',detect_count:1,prev_status:'approved',new_status:'blocked',logout_result:'sessions_revoked:2',review_result:null},
     {id:12,kind:'devtools_suspect',account_id:'u3',login_id:'user3',name:'관리자',current_status:'approved',detected_at:'2026-12-21T02:00:00Z',ip:null,country:null,module:'community.html',signal:'ctrl_u_editable',confidence:'low',detect_count:3}],your_ip:'203.0.113.5',your_country:'KR'};
  window.SHESEC={guard:async()=>logged?{ok:true,profile:profile()}:{ok:false,reason:'login'},permit,canWrite:()=>true,
   login:async()=>{logged=true;sessionStorage.setItem('she_v24_opaque_session_test','qa-token');return profile();},
   logout:async()=>{logged=false;},users:async()=>[],registrationStatus:async()=>({enabled:false}),adminAccessSnapshot:async()=>[],connectedUsers:async()=>[],securityEvents:async()=>[],
   securityAdmin:{overview:async()=>{calls.push(['overview']);return JSON.parse(JSON.stringify(state));},
    review:async(id,d)=>{calls.push(['review',id,d]);if(d==='restore'){state.incidents[0].current_status='approved';state.incidents[0].review_result='restored';}return {verified:true};},
    setPolicy:async(p)=>{calls.push(['policy',p]);state.policy=p;return {verified:true};},
    addIpBlock:async(c,r,m)=>{calls.push(['add',c,r,m]);return {verified:true};},removeIpBlock:async(id)=>{calls.push(['remove',id]);return {verified:true};}}};
 });
 const p=await c.newPage();p.on('dialog',d=>void d.accept());const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base+'index.html',{waitUntil:'domcontentloaded'});
 await p.locator('#sheGateName').fill('qa-user');await p.locator('#sheGateBirth').fill('qa123456');await p.locator('#sheGateSubmit').click();
 await p.waitForFunction(()=>document.body.classList.contains('she-portal-active'));
 await p.evaluate(()=>window.SHEIndex.openModule('admin'));await p.locator('#sheSecureAdmin').waitFor({state:'visible'});
 await p.evaluate(()=>document.getElementById('sheSettingsPermission')?.click());
 await p.locator('#sheSecurityGuardButton').click();
 const panel=p.locator('#sheSecurityGuard');await panel.waitFor({state:'visible'});
 await p.waitForFunction(()=>document.querySelectorAll('#sheSecurityGuard tbody tr').length===2);
 const text=await panel.innerText();
 for(const s of ['근로자 (user2)','Ctrl+Shift+I','자동 차단','203.0.113.9 (KR)','roster.html','승인완료 → 차단','세션 종료 2개','198.51.100.0/24','본인 (owner)','203.0.113.5','입력칸에서 Ctrl+U','3회'])assert.ok(text.includes(s),'shows '+s+'\n'+text);
 await panel.getByRole('button',{name:'승인완료로 복구'}).click();
 await p.waitForFunction(()=>document.querySelector('#sheSecurityGuard tbody')?.innerText.includes('복구됨'));
 await p.locator('#sheSecurityGuard input[placeholder^="IP 또는"]').fill('192.0.2.0/24');await panel.getByRole('button',{name:'IP 차단 추가'}).click();
 await panel.getByRole('button',{name:'해제'}).click();
 await p.locator('#sheSecurityGuard input[placeholder^="허용 국가"]').fill('kr');await panel.getByRole('button',{name:'정책 저장'}).click();
 await p.waitForTimeout(300);
 const calls=await p.evaluate(()=>window.__calls.filter(c=>c[0]!=='overview'));
 assert.deepEqual(calls,[['review',11,'restore'],['add','192.0.2.0/24','',60],['remove',7],['policy',{devtools_guard:true,devtools_action:'block',ip_guard:true,allowed_countries:['KR']}]]);
 assert.deepEqual(errors,[]);
 await p.screenshot({path:(process.env.SHOT_DIR||'/tmp')+'/security-guard-panel.png',fullPage:false});
 console.log('PASS security guard admin panel renders and calls the server API');
}finally{await b.close();server.close();}

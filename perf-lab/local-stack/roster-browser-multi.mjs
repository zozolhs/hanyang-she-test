// Two people on the split roster page and one on the previous page: sync, merge, conflict, deletion, drafts, reload, rights, logout.
// usage: node roster-browser-multi.mjs NEW_STACK DB [OLD_STACK on the same database]
import {open} from './labbrowser.mjs';import {createRequire} from 'node:module';
const pg=createRequire('/opt/lab/')('pg');const [,,N,DB,O]=process.argv;const token=i=>('T'+String(i).padStart(3,'0')+'x').padEnd(43,'A');
const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:DB});await c.connect();
const items=async()=>(await c.query("select items from hanyang_safety_store where id='main_v1_roster_master'")).rows[0].items;
let ok=0,bad=0;const check=(n,v,x)=>{if(v)ok++;else{bad++;console.log('FAIL',n,JSON.stringify(x)?.slice(0,300)??'');}};
const errs=[];const page=async(b,i,name)=>{const x=await b.newContext({viewport:{width:1440,height:900}});await x.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},token(i));const p=await x.newPage();p.msgs=[];p.reqs=[];
 p.on('pageerror',e=>errs.push(name+': '+e.message));p.on('dialog',d=>{p.msgs.push(d.message());d.accept();});p.on('request',r=>{if(r.method()==='POST'&&/she-v24-store/.test(r.url()))p.reqs.push(r.postDataJSON()?.action);});
 await p.goto('https://zozolhs.github.io/hanyang-she-test/roster.html');return p;};
const b1=await open(+N),b2=O?await open(+O):null;const A=await page(b1,2,'A'),B=await page(b1,3,'B'),C=b2?await page(b2,4,'C'):null;
for(const p of [A,B,C].filter(Boolean))await p.waitForFunction(()=>document.getElementById('tableBody').rows.length>5,null,{timeout:20000});
check('A split',await A.evaluate(()=>EHSRosterPaged.active));if(C)check('C previous page',await C.evaluate(()=>typeof EHSRosterPaged==='undefined'));
const cell=(p,uid,f)=>p.locator('#tableBody tr[data-uid="'+uid+'"] input[data-field="'+f+'"]');
const put=async(p,uid,f,v)=>{const h=cell(p,uid,f);await h.fill(v);await h.press('Tab');};
const uids=await A.evaluate(()=>[...document.getElementById('tableBody').rows].map(r=>r.dataset.uid));const wait=ms=>A.waitForTimeout(ms);
const until=async(f,ms=9000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await wait(150);}return false;};
const sync=p=>p.evaluate(()=>loadRoster(false,true).catch(e=>String(e)));const save=p=>p.evaluate(()=>saveRoster(false));
const stored=async uid=>(await items()).find(r=>r.uid===uid);
const total=(await items()).length;
// 1 different workers at the same time
await Promise.all([put(A,uids[0],'notes','A가 씀'),put(B,uids[1],'notes','B가 씀'),C&&put(C,uids[2],'notes','C가 씀')]);await wait(4500);
await Promise.all([A,B,C].filter(Boolean).map(save));await wait(500);
check('all kept',(await stored(uids[0])).notes==='A가 씀'&&(await stored(uids[1])).notes==='B가 씀'&&(!C||(await stored(uids[2])).notes==='C가 씀'),[(await stored(uids[0])).notes,(await stored(uids[1])).notes,(await stored(uids[2])).notes]);
await Promise.all([sync(A),sync(B),C&&sync(C)]);check('A sees B',await until(async()=>(await sync(A),await cell(A,uids[1],'notes').inputValue())==='B가 씀'));check('B sees A',await until(async()=>(await sync(B),await cell(B,uids[0],'notes').inputValue())==='A가 씀'));
if(C)check('C sees both',await until(async()=>(await sync(C),await cell(C,uids[0],'notes').inputValue()+await cell(C,uids[1],'notes').inputValue())==='A가 씀B가 씀'));
// 2 the same worker: the second save is refused and nothing is overwritten
await A.evaluate(()=>{window.__s=scheduleAutoSave;}).catch(()=>{});
await put(A,uids[3],'notes','먼저');await save(A);await put(B,uids[3],'notes','나중');const rb=await save(B);await wait(600);
check('conflict refused',rb!==true&&(await stored(uids[3])).notes==='먼저',[rb,(await stored(uids[3])).notes]);check('B keeps the typed text',await cell(B,uids[3],'notes').inputValue()==='나중');
check('B told',await B.evaluate(()=>rosterState.dirty&&/충돌|다른|최신|변경/.test(document.getElementById('rosterSaveStatus').textContent)),await B.evaluate(()=>document.getElementById('rosterSaveStatus').textContent));
await wait(2500);check('no retry overwrites',(await stored(uids[3])).notes==='먼저');
await B.evaluate(()=>{document.activeElement.blur();return loadRoster(false,false);});check('B reloads',await until(async()=>await cell(B,uids[3],'notes').inputValue()==='먼저'));
// 3 deletion by one, edit by the other: not revived
await cell(A,uids[4],'notes').fill('지워진 사람');
await B.evaluate(u=>{document.querySelector('#tableBody tr[data-uid="'+u+'"] .row-checkbox').click();deleteSelectedRows();},uids[4]);await until(async()=>!(await stored(uids[4])));check('deleted',!(await stored(uids[4]))&&(await items()).length===total-1);
await A.keyboard.press('Tab');await save(A);await wait(500);check('not revived',!(await stored(uids[4]))&&(await items()).length===total-1,(await items()).length);
await A.evaluate(()=>{document.activeElement.blur();return loadRoster(false,false);});await wait(700);check('gone for A',await A.evaluate(u=>!document.querySelector('#tableBody tr[data-uid="'+u+'"]'),uids[4]));
// 4 added by both; a filter is on while saving
await A.fill('#searchInput','김');await wait(700);await A.evaluate(()=>addNewRow());await B.evaluate(()=>addNewRow());await Promise.all([until(async()=>(await items()).length===total+1)]);await save(A);await save(B);check('both additions kept',(await items()).length===total+1,(await items()).length);
await A.evaluate(()=>{document.getElementById('searchInput').value='';filterTable();});await wait(700);
await B.evaluate(()=>{const e=document.querySelector('.table-container');e.scrollTop=0;});await until(async()=>await cell(B,uids[7],'notes').count()>0);await A.evaluate(()=>{document.querySelector('.table-container').scrollTop=0;});await until(async()=>await cell(A,uids[6],'notes').count()>0);
// 5 unsaved typing survives a sync caused by others
await cell(A,uids[6],'notes').fill('입력 중');await put(B,uids[7],'notes','다른 사람 저장');await save(B);await sync(A);await wait(400);check('typing kept',await cell(A,uids[6],'notes').inputValue()==='입력 중');await A.keyboard.press('Tab');await save(A);await sync(A);await wait(600);check('then saved',(await stored(uids[6])).notes==='입력 중'&&(await stored(uids[7])).notes==='다른 사람 저장');
// 6 slow old answer after a newer search
let hold=true;await A.route('**/she-v24-store**',async r=>{const d=r.request().postDataJSON?.();if(hold&&d?.action==='roster_query'&&d.q?.search==='이'){hold=false;await new Promise(f=>setTimeout(f,1500));}await r.fallback().catch(()=>{});});
await A.fill('#searchInput','이');await wait(350);await A.fill('#searchInput','윤준');await wait(2600);const shown=await A.evaluate(()=>[...document.getElementById('tableBody').rows].map(r=>r.querySelector('input[data-field="name"]').value));check('late answer dropped',shown.length>0&&shown.every(n=>n.includes('윤준')),shown);await A.unrouteAll({behavior:'ignoreErrors'});
await A.evaluate(()=>{document.getElementById('searchInput').value='';filterTable();});await wait(600);
// 7 server down while saving: the edit stays, is retried, stored once
let down=true;await A.route('**/she-v24-store**',async r=>{if(down&&/commit/.test(r.request().postDataJSON?.()?.action||''))return r.fulfill({status:503,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"error":"x"}'});return r.fallback();});
await put(A,uids[8],'notes','장애 중 입력');await wait(2500);check('kept while down',await A.evaluate(()=>rosterState.dirty)&&(await stored(uids[8])).notes!=='장애 중 입력');down=false;await wait(300);await save(A);check('saved after',(await stored(uids[8])).notes==='장애 중 입력');await A.unrouteAll({behavior:'ignoreErrors'});
// 8 rights
await c.query("update she_v24_accounts set role='worker',permissions='{\"education\":true}'::jsonb where id=(select id from she_v24_accounts where login_id='lab-u005')").catch(e=>check('rights setup',false,e.message));
const direct=await A.evaluate(async t=>{const out={};for(const [action,d] of [['roster_query',{q:{today:'2026-12-26',offset:0,limit:5}}],['roster_rows',{q:{after:0,limit:5}}],['roster_match',{q:{number_keys:['1'],person_keys:[]}}],['roster_commit_rows',{ops:[{kind:'delete',uid:'x',at:null}],meta:{}}]]){const r=await fetch(SHESEC.url||'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-store',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+t},body:JSON.stringify({action,...d})});out[action]=[r.status,(await r.text()).slice(0,80)];}return out;},token(5));
check('education-only account refused',Object.values(direct).every(x=>x[0]===401||x[0]===403),direct);
// 9 logout clears the page
const out=async p=>{await p.evaluate(()=>{SHESEC.logout();}).catch(()=>{});await wait(1500);return p.evaluate(()=>[typeof rosterView==='undefined'?0:rosterView.byId.size,location.pathname.split('/').pop(),document.getElementById('dataTable')?.checkVisibility()??false,document.getElementById('tableBody')?.rows.length??0]).catch(e=>String(e));};
const la=await out(A),lc=C?await out(C):null;check('logout leaves no more than the previous page did',lc?la[0]<=lc[0]&&la[1]===lc[1]&&la[2]===lc[2]:!la[2],[la,lc]);console.log('after logout',la,lc);
check('never read the whole roster',![...A.reqs,...B.reqs].some(a=>['store_get','roster_delta','store_delta'].includes(a)),[...new Set([...A.reqs,...B.reqs])]);
check('order and list',(await c.query('select (select count(*)::int from she_v24_roster_workers) a,(select count(*)::int from she_v24_roster_list) b')).rows.every(r=>r.a===r.b));
check('no page errors',!errs.length,errs);console.log({ok,bad});console.log(A.msgs,B.msgs);await c.end();await b1.close();await b2?.close();process.exit(bad?1:0);

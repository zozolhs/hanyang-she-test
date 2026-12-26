// Two people on the split education page and one on the previous page, on one database: merge, conflict, deletion, lost answers, rights.
// usage: node education-browser-multi.mjs NEW_STACK DB OLD_STACK
import {open} from './labbrowser.mjs';import {createRequire} from 'node:module';
const pg=createRequire('/opt/lab/')('pg');const [,,N,DB,O]=process.argv,token=i=>('T'+String(i).padStart(3,'0')+'x').padEnd(43,'A');
const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:DB});await c.connect();
const events=async()=>(await c.query("select items from hanyang_safety_store_base where id='main_v1_edu_schedule'")).rows[0].items;const one=async id=>(await events()).find(e=>e.id===id);
let ok=0,bad=0;const check=(n,v,x)=>{if(v)ok++;else{bad++;console.log('FAIL',n,JSON.stringify(x)?.slice(0,400)??'');}},errs=[];
const page=async(b,i,name)=>{const x=await b.newContext({viewport:{width:1440,height:900},ignoreHTTPSErrors:true});await x.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},token(i));const p=await x.newPage();p.msgs=[];
 p.on('pageerror',e=>errs.push(name+': '+e.message));p.on('dialog',d=>{p.msgs.push(d.message());d.accept();});await p.goto('https://zozolhs.github.io/hanyang-she-test/dashboard.html');await p.waitForFunction(()=>state.ready&&state.rosterReady,null,{timeout:25000});return p;};
const [b1,b2]=await Promise.all([open(+N),open(+O)]);const [A,B,C]=await Promise.all([page(b1,2,'A'),page(b1,3,'B'),page(b2,4,'C')]);
check('A split',await A.evaluate(()=>EHSEducationPaged.active&&EHSEducationPaged.eventsActive));check('C previous page',await C.evaluate(()=>typeof EHSEducationPaged==='undefined'));
const until=async(f,ms=9000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await A.waitForTimeout(150);}return false;};
const start=await events(),sched=start.filter(e=>e.status==='scheduled'&&e.kind==='education').map(e=>e.id),done=start.filter(e=>e.status==='completed').map(e=>e.id);
if(sched.length<3)throw Error('needs three scheduled events');
const edit=async(p,id,v)=>{await p.evaluate(id=>openEventModal(id),id);await until(()=>p.evaluate(()=>!document.getElementById('eventModal').hidden));await p.evaluate(v=>{document.getElementById('eventNotes').value=v;document.getElementById('eventForm').requestSubmit();},v);};
const settled=p=>until(()=>p.evaluate(()=>!state.saving&&!state.reloadInProgress));const sync=p=>p.evaluate(()=>refreshAll({force:true,confirmDirty:false}));const note=async id=>(await one(id))?.notes;
// 1 different events at the same time
await Promise.all([edit(A,sched[0],'A가 씀'),edit(B,sched[1],'B가 씀')]);await A.waitForTimeout(1500);await Promise.all([settled(A),settled(B)]);
check('both kept',await until(async()=>await note(sched[0])==='A가 씀'&&await note(sched[1])==='B가 씀'),[await note(sched[0]),await note(sched[1])]);
{const now=new Map((await events()).map(e=>[e.id,JSON.stringify(e)])),diff=start.filter(e=>!sched.slice(0,2).includes(e.id)&&now.get(e.id)!==JSON.stringify(e));check('nothing else changed',!diff.length&&now.size===start.length,diff.slice(0,1).map(e=>[JSON.stringify(e),now.get(e.id)]));/* the order of a day follows the screen's own sorting, as before: education-browser-parity.mjs compares it */}
await Promise.all([sync(A),sync(B),sync(C)]);check('A sees B',await until(()=>A.evaluate(id=>state.events.find(e=>e.id===id).notes,sched[1]).then(v=>v==='B가 씀')));check('C sees both',await until(async()=>JSON.stringify(await C.evaluate(ids=>ids.map(i=>state.events.find(e=>e.id===i).notes),sched.slice(0,2)))===JSON.stringify(['A가 씀','B가 씀'])));
// 2 the same event: the second save is refused, its text stays on screen
await A.evaluate(()=>{window.__hold=1;});await B.evaluate(()=>{window.scheduleEducationSync0=1;});
await B.route('**/functions/v1/**',async r=>{const a=r.request().postDataJSON()?.action;if(a==='education_schedule'&&B.hold)return r.abort();return r.continue();});B.hold=true;
await edit(A,sched[2],'먼저');await until(async()=>await note(sched[2])==='먼저');await edit(B,sched[2],'나중');await B.waitForTimeout(1200);
check('conflict refused',await note(sched[2])==='먼저',await note(sched[2]));check('B told',B.msgs.length>0||/실패|충돌/.test(await B.evaluate(()=>document.getElementById('saveStatus').textContent)),B.msgs);check('B keeps its text',await B.evaluate(id=>state.events.find(e=>e.id===id).notes,sched[2])==='나중');
B.hold=false;await B.evaluate(()=>refreshAll({force:true}));check('B reads the winner',await until(async()=>await B.evaluate(id=>state.events.find(e=>e.id===id).notes,sched[2])==='먼저'));
check('B can save again',(await edit(B,sched[2],'다시'),await until(async()=>await note(sched[2])==='다시')));
// 3 deleted elsewhere: a save of it does not bring it back
await sync(A);await settled(A);B.hold=true;await A.evaluate(id=>openEventModal(id),sched[2]);await A.waitForTimeout(400);await A.evaluate(()=>document.getElementById('deleteEventBtn').click());check('deleted',await until(async()=>!(await one(sched[2]))));
await edit(B,sched[2],'되살림');await B.waitForTimeout(1200);check('not revived',!(await one(sched[2])));B.hold=false;B.msgs.length=0;await B.evaluate(()=>refreshAll({force:true}));check('B drops it',await until(()=>B.evaluate(id=>!state.events.some(e=>e.id===id),sched[2])));
// 4 the previous page saves the whole row while the split page is open; both stay
await sync(C);await settled(C);await edit(C,sched[0],'C가 씀');check('C saved',await until(async()=>await note(sched[0])==='C가 씀'),C.msgs);await edit(A,sched[1],'A 두번째');check('A saved next to C',await until(async()=>await note(sched[1])==='A 두번째'&&await note(sched[0])==='C가 씀'),A.msgs);
const side=(await c.query('select count(*) n,(select count from she_v24_education_events_state) m from she_v24_education_events')).rows[0];check('side table follows',+side.n===(await events()).length&&+side.m===+side.n,side);
const cmp=(await c.query("select bool_and(e.item=(b.items->((z.o-1)::integer))) same from hanyang_safety_store_base b,jsonb_array_elements(b.items) with ordinality z(v,o) join she_v24_education_events e on e.item->>'id'=z.v->>'id' where b.id='main_v1_edu_schedule'")).rows[0];check('side table equal',cmp.same===true);
// 5 stale previous page must not overwrite the split page's save
await sync(C);await settled(C);await C.route('**/functions/v1/**',r=>r.request().postDataJSON()?.action==='store_get'?r.abort():r.continue());await edit(A,sched[0],'A가 나중');await until(async()=>await note(sched[0])==='A가 나중');await edit(C,sched[0],'낡은 화면');await C.waitForTimeout(1200);check('stale page refused',await note(sched[0])==='A가 나중',await note(sched[0]));
// 6 the answer to a save is lost: saving again neither duplicates nor loses
await sync(B);await settled(B);let cut=true;await B.unroute('**/functions/v1/**');await B.route('**/functions/v1/**',async r=>{if(r.request().postDataJSON()?.action==='education_commit_events'&&cut){cut=false;await r.fetch();return r.abort();}return r.continue();});
const before=(await events()).length;await B.evaluate(()=>{openEventModal();document.getElementById('eventTitle').value='응답 유실';document.getElementById('eventRegularDetail').value='worker';document.getElementById('eventForm').requestSubmit();});
await B.waitForTimeout(1500);await B.evaluate(()=>saveSchedule(false)).catch(()=>{});await B.waitForTimeout(1200);const twice=(await events()).filter(e=>e.title==='응답 유실');check('one copy after a lost answer',twice.length===1&&(await events()).length===before+1,[twice.length,(await events()).length-before]);
await B.evaluate(()=>refreshAll({force:true}));check('B recovers',await until(()=>B.evaluate(()=>!state.dirty&&!state.savePaused&&state.events.filter(e=>e.title==='응답 유실').length===1)),await B.evaluate(()=>[state.dirty,state.savePaused]));
// 7 confirmation of an event somebody else changed meanwhile
const past=(await events()).find(e=>e.kind==='education'&&e.status==='scheduled'&&e.date<new Date().toISOString().slice(0,10));
if(past){await sync(A);await sync(B);await settled(A);await A.evaluate(id=>openConfirm(id),past.id);await A.waitForTimeout(600);A.ho=true;await A.route('**/functions/v1/**',r=>r.request().postDataJSON()?.action==='education_schedule'?r.abort():r.continue());
 await edit(B,past.id,'확정 직전 변경');await until(async()=>await note(past.id)==='확정 직전 변경');const mark=(await c.query('select max(rev) r from she_v24_roster_revisions')).rows[0].r;await A.evaluate(()=>document.getElementById('commitConfirmBtn').click());await A.waitForTimeout(1500);
 const now=await one(past.id);check('confirm refused after a change',now.status==='scheduled'&&now.notes==='확정 직전 변경',now.status);check('roster unchanged',+(await c.query('select max(rev) r from she_v24_roster_revisions')).rows[0].r===+mark);await A.unroute('**/functions/v1/**');}else check('past event',false);
// 8 rights: without roster permission no birth date; without education permission nothing
const call=(p,q)=>p.evaluate(q=>SHESEC.educationSplit.people(q).then(r=>r,e=>({status:e.status})),q);const today=new Date().toISOString().slice(0,10);
const w=await call(A,{mode:'window',search:'김',today});check('birth with roster right',w.rows.some(r=>r.worker.birth));check('only the allowed fields',w.rows.every(r=>!('phone' in r.worker)&&!('note' in r.worker)&&!('address' in r.worker)),Object.keys(w.rows[0].worker));
const right=async(o)=>c.query("update she_v24_accounts set permissions=permissions||$1 where login_id='lab-u002'",[JSON.stringify(o)]);
await right({roster:false,roster_write:false});const w2=await call(A,{mode:'window',search:'김',today});check('no birth without roster right',w2.rows?.length&&w2.rows.every(r=>!r.worker.birth),w2.status);
await sync(A).catch(()=>{});check('screen without birth',await until(()=>A.evaluate(()=>{EHSEducationPaged.active;return ![...state.workerIndex.rows?.values?.()||[]].flat().some(r=>r.worker.birth);})));
await right({education:false,education_write:false});check('no education right',(await call(A,{mode:'overview',today})).status===403);check('no commit right',await A.evaluate(()=>SHESEC.educationSplit.commit([],{}).then(()=>200,e=>e.status))===403);
check('no page errors',!errs.length,errs);console.log(`${ok} ok, ${bad} bad`);await c.end();await Promise.all([b1.close(),b2.close()]);process.exit(bad?1:0);

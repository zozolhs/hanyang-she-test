// The same education actions on the previous site and on this one, compared screen by screen, then the saved data.
// usage: node education-browser-parity.mjs BASE_STACK NEW_STACK DB_BASE DB_NEW [steps] [seed] [scope]
import {open} from './labbrowser.mjs';import {createRequire} from 'node:module';import fs from 'node:fs';
const pg=createRequire('/opt/lab/')('pg');const [,,A,B,DA,DB_,STEPS='40',SEED='5',SCOPE='']=process.argv;let seed=+SEED;
const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},pick=a=>a[Math.floor(rnd()*a.length)];
const tok=(process.env.TOKEN_USER||'T002')+'x',token=tok.padEnd(43,'A'),logs=[[],[]],dialogs=[[],[]],bytes=[0,0],use={};
async function site(stack,i){const b=await open(+stack),c=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 await c.addInitScript(t=>{try{if(!sessionStorage.getItem('she_v24_opaque_session_test'))sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}
  let n=+(sessionStorage.getItem('uuidn')||0);crypto.randomUUID=()=>{sessionStorage.setItem('uuidn',++n);return '00000000-0000-4000-8000-'+String(n).padStart(12,'0');};},token);
 const p=await c.newPage();p.busy=0;const fx=r=>/functions\/v1/.test(r.url());p.on('request',r=>{if(fx(r))p.busy++;});p.on('requestfinished',async r=>{if(fx(r)){p.busy--;const z=(await r.sizes().catch(()=>({responseBodySize:0}))).responseBodySize;bytes[i]+=z;const d=JSON.parse(r.postData()||'{}'),k=i+' '+d.action+(d.q?.mode?':'+d.q.mode:''),u=(use[k]??=[0,0]);u[0]++;u[1]+=z;}});p.on('requestfailed',r=>{if(fx(r))p.busy--;});
 p.on('pageerror',e=>logs[i].push(e.message));p.on('console',m=>{if(m.type()==='error')logs[i].push('console '+m.text().slice(0,200));});p.on('dialog',d=>{dialogs[i].push(d.message());d.accept();});
 await p.goto('https://zozolhs.github.io/hanyang-she-test/dashboard.html'+(SCOPE?'?scope='+SCOPE:''));return {b,p};}
const S=await Promise.all([site(A,0),site(B,1)]),P=S.map(s=>s.p);
const settle=async(p,ms=300)=>{let quiet=0;for(let k=0;k<200&&quiet<ms;k++){await p.waitForTimeout(50);quiet=p.busy<=0?quiet+50:0;}};
const both=async(f,ms)=>Promise.all(P.map(async(p,i)=>{const v=await f(p,i);await settle(p,ms);return v;}));
const shot=()=>{const vis=e=>e&&!e.hidden&&getComputedStyle(e).display!=='none',ids=[...document.querySelectorAll('[id]')],o={};
 const txt=e=>[...e.querySelectorAll('input,select,textarea,button')].map(x=>(x.type==='checkbox'?x.checked:x.tagName==='BUTTON'?'':x.value)+(x.disabled?'!':'')).join('|')+'§'+e.innerText.replace(/\s+/g,' ');
 for(const id of ['statTotal','statActive','statCompleted','statExpired','calendarGrid','monthLabel','scheduleList','schedulePager','regularMonthTabs','regularPeriodTitle','regularCompleted','regularPending','regularRate','batchReportList','sheEduUpcoming','sheEduPending','sheEduIncomplete','sheEduRate','sheEduPendingList','eduHistoryScopedRows','eduHistoryPage'])if(document.getElementById(id))o[id]=txt(document.getElementById(id));
 for(const id of ['eventModal','irisModal','confirmModal','batchModal','reportModal','dayAgendaModal']){const e=document.getElementById(id);o[id]=vis(e)?txt(e):null;}
 for(const s of ['.she-lookup-overlay','.she-attendee-overlay','.she-regular-quick-overlay','dialog[open]']){const e=document.querySelector(s);o[s]=vis(e)?txt(e):null;}
 o.status=(document.getElementById('saveStatus')?.textContent||'').replace(/·.*(오전|오후).*/,'');o.roster=document.getElementById('rosterStatus')?.textContent;return o;};
let ok=0;const bad=[];const eq=(n,a,b)=>{if(JSON.stringify(a)===JSON.stringify(b)){ok++;return;}let d='';
 if(a&&b&&typeof a==='object')for(const k of new Set([...Object.keys(a),...Object.keys(b)])){const x=JSON.stringify(a[k])||'',y=JSON.stringify(b[k])||'';if(x!==y){let i=0;while(i<x.length&&x[i]===y[i])i++;i=Math.max(0,i-40);d+=k+': …'+x.slice(i,i+160)+' <> …'+y.slice(i,i+160)+'; ';}}
 bad.push(n+' '+(d||JSON.stringify(a)?.slice(0,300)+' <> '+JSON.stringify(b)?.slice(0,300)));};
const compare=async n=>{let [a,b]=await Promise.all(P.map(p=>p.evaluate(shot)));if(JSON.stringify(a)!==JSON.stringify(b)){await Promise.all(P.map(p=>settle(p,600)));[a,b]=await Promise.all(P.map(p=>p.evaluate(shot)));}
 eq(n,a,b);eq(n+' dialogs',dialogs[0].splice(0),dialogs[1].splice(0));};
const ev=(f,a,ms)=>both(p=>p.evaluate(f,a),ms),click=(id,ms)=>ev(id=>document.getElementById(id).click(),id,ms),set=(id,v,ms=350)=>ev(([id,v])=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},[id,v],ms);
await both(p=>p.waitForFunction(()=>state.ready&&state.rosterReady,null,{timeout:25000}),700);
const split=await P[1].evaluate(()=>({active:EHSEducationPaged.active,stubs:EHSEducationPaged.stubs,loaded:EHSEducationPaged.loaded}));console.log('new site',JSON.stringify(split),'first bytes',bytes.join(' / '));
await ev(()=>{renderScheduleList();});// the previous page counts iris people only after a second drawing when the roster came last
await compare('first');
const words=['김','한양','0000','용접','배관','없는말','19','이서연','㈜','00000012'],evs=await P[0].evaluate(()=>state.events.map(e=>({id:e.id,kind:e.kind,status:e.status,date:e.date,iris:irisCanConfirm(e),past:pastEducationEnd(e)})));
const byId=(f,id)=>ev(([f,id])=>{window.eval(f)(id);},[f,id]);
const closeAll=()=>ev(()=>{closeEventModal();closeIris();closeConfirm();closeBatch();document.getElementById('reportModal').hidden=true;closeDayAgenda();SHEEducationLookup.close();SHEEducationAttendees.close();SHERegularMonthlyQuickView.close();document.querySelector('dialog[open]')?.close();});
// what each menu page can open: ranges of r below
const REACH={'':[[0,1]],education_schedule:[[0,.18],[.24,.52],[.8,.88]],education_iris:[[0,.18],[.24,.42],[.8,.88]],education_regular:[[0,.24],[.24,.52],[.72,.88]],education_history:[[.52,.72],[.88,.93]],education_reports:[[.93,1]]}[SCOPE];
for(let i=0;i<+STEPS;i++){const span=pick(REACH),r=span[0]+rnd()*(span[1]-span[0]);let n=i+' ';
 if(r<.1){const k=pick([-1,-1,1,-3]);n+='month '+k;await ev(k=>{state.calendarMonth=new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()+k,1);renderCalendar();},k);}
 else if(r<.18){n+='list toggle/page';await ev(k=>{if(k<.4)document.getElementById('toggleAllEventsBtn').click();else{const b=[...document.querySelectorAll('#schedulePager button')].filter(b=>!b.disabled);b[Math.floor(k*97)%Math.max(1,b.length)]?.click();}},rnd());}
 else if(r<.24){n+='period';await ev(k=>{const b=document.querySelectorAll('#regularMonthTabs button');b[Math.floor(k*b.length)]?.click();if(k<.3)document.getElementById('regularPrevMonths').click();},rnd());}
 else if(r<.42){const e=pick(evs);if(!e)continue;n+='open '+e.kind+' '+e.status+' '+e.id;await byId(e.kind==='iris'?'openIris':'openEventModal',e.id);await compare(n);
  if(e.status==='scheduled'){const s=e.kind==='iris'?'irisSearch':'attendeeSearch',w=pick(words);await set(s,w,500);await compare(n+' search '+w);const l=e.kind==='iris'?'irisAttendees':'attendeeList';for(const j of [1,3]){await ev(([l,j])=>{document.querySelectorAll('#'+l+' input[type=checkbox]')[j]?.click();},[l,j]);}await compare(n+' tick');await set(s,'',500);await compare(n+' search off');await ev(l=>{document.querySelectorAll('#'+l+' input[type=checkbox]')[0]?.click();},l);await compare(n+' untick');}
  await closeAll();}
 else if(r<.52){const e=pick(evs.filter(e=>e.kind==='education')),w=pick(words);if(!e)continue;n+='attendees '+e.id;await ev(id=>SHEEducationAttendees.open(id),e.id);await compare(n);await ev(w=>{const s=document.querySelector('.she-attendee-search');s.value=w;s.dispatchEvent(new Event('input',{bubbles:true}));},w);await compare(n+' '+w);await closeAll();}
 else if(r<.72){const m=pick(['history','history','history','iris']);n+='lookup '+m;await ev(m=>SHEEducationLookup.open(m),m);await compare(n);for(let k=0;k<3;k++){const x=rnd();if(x<.45&&m==='history')await ev(x=>{const b=document.querySelectorAll('.she-lookup-filter');b[Math.floor(x*b.length)].click();},rnd());else if(x<.75){const w=pick(words);await ev(w=>{const s=document.getElementById('sheLookupSearch');s.value=w;s.dispatchEvent(new Event('input',{bubbles:true}));},w,400);}else await ev(x=>{const b=[...document.querySelectorAll('.she-lookup-footer button')].filter(b=>!b.disabled);b[b.length-1]?.click();});await compare(n+' step '+k);}await closeAll();}
 else if(r<.8){n+='quick view';await ev(()=>SHERegularMonthlyQuickView.open());await compare(n);for(let k=0;k<3;k++){const x=rnd();if(x<.3)await ev(()=>{document.querySelector('.she-regular-quick-toolbar button').click();});else if(x<.6)await set('sheRegularQuickSearch',pick(words),400);else if(x<.8)await set('sheRegularQuickStatus',pick(['all','completed','pending']));else await click('sheRegularQuickNext');await compare(n+' step '+k);}await closeAll();}
 else if(r<.88){n+='day';const e=pick(evs);if(!e)continue;await ev(d=>openDayAgenda(d),e.date);await compare(n);await closeAll();}
 else if(r<.93){n+='companies';await click('openCompanyReport');await compare(n);await closeAll();}
 else{n+='report';await ev(k=>{document.querySelectorAll('#batchReportList .batch-card')[k]?.click();},Math.floor(rnd()*2));await compare(n);await set('batchWorkerSearch',pick(words),350);await compare(n+' search');await closeAll();}
 await compare(n);}
// saves
const past=evs.filter(e=>e.kind==='education'&&e.past),irisDue=evs.filter(e=>e.iris),sched=evs.filter(e=>e.status==='scheduled'&&e.kind==='education'&&!e.past);
const canWrite=await P[0].evaluate(()=>canEditEducation());
if(canWrite&&(!SCOPE||SCOPE==='education_schedule')){
 for(const [course,cat] of [['eduCommon','new'],['eduCrane','special'],['eduRegular','regular']]){
  await click('addScheduleBtn');await set('eventTitle','비교 '+course);await set('eventCategory',cat);await set('eventCourse',course);if(cat==='regular')await set('eventRegularDetail','worker');await compare('new '+course);
  await click('sheEduAutoSelect',500);await compare('auto select '+course);await ev(()=>document.getElementById('clearAttendeesBtn').click());await set('attendeeSearch','김',500);await click('selectAllAttendeesBtn',500);await compare('select all '+course);
  await set('attendeeSearch','',500);await compare('all selected '+course);await ev(()=>document.getElementById('eventForm').requestSubmit(),null,900);await compare('saved '+course);}
 for(const e of sched.slice(0,2)){await byId('openEventModal',e.id);await set('eventNotes','변경 '+e.id);await ev(()=>document.querySelectorAll('#attendeeList input[type=checkbox]')[0]?.click());await ev(()=>document.getElementById('eventForm').requestSubmit(),null,900);await compare('edited '+e.id);}
 // Excel names
 const names=await P[0].evaluate(()=>state.roster.filter((w,i)=>i%23===2).slice(0,25).map(w=>[w.workerNo,w.name,w.birth||'',w.company]));names[3][0]='';names[4]=['','없는사람','900101','없는업체'];names[5][1]='다른이름';names.push(names[0]);names.push(['77770001','','','']);
 const csv='\ufeff근로번호,성명,생년월일,업체명\n'+names.map(r=>r.map(x=>'"'+x+'"').join()).join('\n');
 await click('addScheduleBtn');await set('eventTitle','엑셀 명단');await set('eventRegularDetail','worker');await both(p=>p.setInputFiles('#eduExcelImportFile',{name:'a.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}),1500);await compare('excel');await ev(()=>document.getElementById('eventForm').requestSubmit(),null,900);await compare('excel saved');
 const done=evs.find(e=>e.kind==='education'&&e.status==='completed');if(done&&!SCOPE){await byId('cloneEvent',done.id);await compare('clone');await set('eventRegularDetail','worker');await ev(()=>document.getElementById('eventForm').requestSubmit(),null,900);await compare('clone saved');}
 for(const e of past.slice(0,2)){await byId('openConfirm',e.id);await compare('confirm '+e.id);
  await ev(()=>{const r=[...document.querySelectorAll('#confirmAttendees tbody tr')],f=(i,k,v)=>{const x=r[i]?.querySelector('[data-confirm-field="'+k+'"]');if(!x)return;x.value=v;x.dispatchEvent(new Event('change',{bubbles:true}));};f(0,'status','partial');f(0,'reason','work');f(0,'hours','1');for(let i=1;i<r.length;i++){const s=r[i].querySelector('[data-confirm-field="status"]').value;if(i===1||s!=='attended'){f(i,'status','absent');f(i,'reason','personal');}}});
  await compare('confirm marks');await click('commitConfirmBtn',1200);await compare('confirmed '+e.id);}
}
if(canWrite&&(!SCOPE||SCOPE==='education_iris')){
 await ev(()=>document.getElementById(document.getElementById('addIrisBtn').hidden?'addIrisCalendarBtn':'addIrisBtn').click());await compare('new iris');for(const j of [0,2,4])await ev(j=>document.querySelectorAll('#irisAttendees input[type=checkbox]')[j]?.click(),j);await set('irisGuide','인솔자');await compare('iris ticks');await ev(()=>document.getElementById('irisForm').requestSubmit(),null,900);await compare('iris saved');
 for(const e of irisDue.slice(0,1)){await byId('openIrisConfirm',e.id);await compare('iris confirm');await ev(()=>{document.querySelectorAll('dialog[open] select[aria-label="등록 결과"]').forEach((s,i)=>{if(i===0||s.options[1].disabled){s.value='cancel';s.dispatchEvent(new Event('change',{bubbles:true}));const r=s.parentElement.querySelector('[aria-label="취소 사유"]');r.value='absent';r.dispatchEvent(new Event('change',{bubbles:true}));}else{s.value='done';s.dispatchEvent(new Event('change',{bubbles:true}));}});});await compare('iris marks');await ev(()=>{[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='홍채등록 완료 확정').click();},null,1200);await compare('iris confirmed');}
}
if(canWrite&&(!SCOPE||SCOPE==='education_reports')){
 await click('newBatchReportBtn');await set('batchTitle','새 보고서');for(const j of [0,3,5])await ev(j=>document.querySelectorAll('#batchEventOptions input')[j]?.click(),j);await compare('new report');await ev(()=>{const m=document.querySelector('#batchMatrix input[data-kind="memo"]');if(m){m.value='특이';m.dispatchEvent(new Event('change',{bubbles:true}));}});await click('saveBatchBtn',900);await compare('report saved');
 const f=await both(async p=>{await p.evaluate(()=>document.querySelectorAll('#batchReportList .batch-card')[2]?.click());await settle(p);const [d]=await Promise.all([p.waitForEvent('download',{timeout:20000}).catch(()=>null),p.evaluate(()=>exportBatch())]);return d?[d.suggestedFilename(),Math.round(fs.statSync(await d.path()).size/200)]:null;});eq('pptx',f[0],f[1]);await closeAll();await compare('report file');
}
if(!SCOPE&&canWrite){const del=evs.find(e=>e.kind==='education'&&e.status==='completed'&&/lab-ev-3\d/.test(e.id));if(del){await byId('deleteCompletedEvent',del.id);await Promise.all(P.map(p=>settle(p,900)));await compare('completed deleted');}
 const own=await P[0].evaluate(()=>state.events.find(e=>e.title==='비교 eduCommon')?.id);if(own){await byId('openEventModal',own);await click('deleteEventBtn',900);await compare('deleted');}}
await both(p=>p.reload().then(()=>p.waitForFunction(()=>state.ready&&state.rosterReady,null,{timeout:25000})),800);await ev(()=>{state.showAllEvents=true;renderScheduleList();if(scoped==='education_history'){document.getElementById('eduHistoryScopedSearch').value='김';document.getElementById('eduHistoryScopedSearch').dispatchEvent(new Event('input',{bubbles:true}));}});await compare('reloaded');
// stored data
const data=async d=>{const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:d});await c.connect();const e=(await c.query("select items,documents from hanyang_safety_store_base where id='main_v1_edu_schedule'")).rows[0],w=(await c.query('select uid,item from she_v24_roster_workers order by uid')).rows,h=(await c.query('select worker_uid,status from she_v24_health_followup_cases order by 1,2')).rows,hist=(await c.query('select count(*) n from she_edu_history_v1.attendance')).rows;await c.end();
 const t=new Set(['confirmedAt','createdAt','updatedAt']),cl=v=>Array.isArray(v)?v.map(cl):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!t.has(k)).sort().map(([k,x])=>[k,cl(x)])):v;return cl({events:e.items,reports:e.documents[0].reports,head:Object.keys(e.documents[0]).sort(),count:e.documents[0].itemCount,workers:w,health:h,hist});};
const [da,db]=[await data(DA),await data(DB_)];eq('stored event count',da.events.length,db.events.length);const m=new Map(db.events.map(e=>[e.id,e]));for(const e of da.events)eq('stored event '+e.id,e,m.get(e.id));eq('stored order',da.events.map(e=>e.id),db.events.map(e=>e.id));eq('stored reports',da.reports,db.reports);eq('stored head',[da.head,da.count],[db.head,db.count]);for(let i=0;i<Math.max(da.workers.length,db.workers.length);i++)eq('stored worker',da.workers[i],db.workers[i]);eq('health',da.health,db.health);eq('history',da.hist,db.hist);
eq('errors',logs[0].filter(x=>!/status of 409|WebSocket/.test(x)),logs[1].filter(x=>!/status of 409|WebSocket/.test(x)));
console.log(`${ok} checks equal, ${bad.length} different; bytes ${bytes.join(' / ')}`);for(const x of bad.slice(0,14))console.log(' -',x.slice(0,900));
if(process.env.USE)console.log(Object.entries(use).sort((a,b)=>b[1][1]-a[1][1]).slice(0,14).map(([k,v])=>k+' '+v.join('x ')).join('\n'));
await Promise.all(S.map(s=>s.b.close()));process.exit(bad.length?1:0);

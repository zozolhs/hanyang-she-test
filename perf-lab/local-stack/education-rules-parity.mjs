// Compares the education server functions with the browser rules of the real source files on difficult data.
// usage: DB=e1 node education-rules-parity.mjs [rows] [rounds] [seed]
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {createRequire} from 'node:module';import {difficultRoster} from './difficult-roster.mjs';
const root=process.env.ROOT||path.resolve(import.meta.dirname,'../..');const pg=createRequire(process.env.PG_FROM||'/opt/lab/')('pg');
const N=Number(process.argv[2]||1200),ROUNDS=Number(process.argv[3]||300);const {rnd,pick,item,comps,terms}=difficultRoster(Number(process.argv[4]||3));
const db=new pg.Client({host:process.env.PGHOST||'/tmp',port:Number(process.env.PGPORT||55432),user:'postgres',database:process.env.DB||'e1'});await db.connect();
const day='2026-12-27';
const els=new Map();const node=()=>({value:'',style:{},dataset:{},hidden:true,textContent:'',classList:{add(){},remove(){},toggle(){}},addEventListener(){},setAttribute(){},removeAttribute(){},append(){},appendChild(){},replaceChildren(){},querySelector:()=>node(),querySelectorAll:()=>[],options:[],add(){},isConnected:false,focus(){}});
const el=id=>{if(!els.has(id))els.set(id,node());return els.get(id);};
const document={getElementById:el,createElement:node,createDocumentFragment:node,createTextNode:node,addEventListener(){},dispatchEvent(){},querySelector:()=>null,querySelectorAll:()=>[],documentElement:node(),body:node(),readyState:'complete',activeElement:null};
const FixedDate=class extends Date{constructor(...a){if(a.length)super(...a);else super(day+'T10:00:00+09:00');}static now(){return new Date(day+'T10:00:00+09:00').getTime();}};
const box={document,console,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,performance,crypto:globalThis.crypto,Event:class{},Option:class{},matchMedia:()=>({matches:false}),sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},localStorage:{getItem:()=>null,setItem(){}},URLSearchParams,URL,location:{search:'',href:'https://x/'},history:{},navigator:{},requestAnimationFrame:()=>0,addEventListener(){},Date:FixedDate,alert(){}};
box.window=box;vm.createContext(box);
const src=f=>fs.readFileSync(path.join(root,f),'utf8');
let core=src('education-dashboard-core.js');
vm.runInContext(core+'\n;globalThis.X={state,rebuildWorkerIndex,calculateStats,regularMonthlyData,participantWindow,workerEligible,normalizeEvent,extractEvents,attendeeKey,importWorkerNumber,importClean,importBirth,importCompany,matchImportRow,importWorkerIndex,compareEvents,educationState,strictDate,formatDate,isWelder,addCalendarMonths,isIris:null};',box);
const hook=(f,a,b)=>{const s=src(f);if(s.split(a).length!==2)throw Error(f+' hook');vm.runInContext(s.replace(a,b+a),box);};
hook('education-workflow.js','function init(){','globalThis.WF={metrics,suggestCourseAttendees};\n');
hook('education-dashboard-lookup.js','window.SHEEducationLookup=','globalThis.LK={run(m,s,d,q){mode=m;status=s;historyDue=d;title=title||e("a");search={value:q};filters=summary=tableHead=tableBody=description=title;pagerInfo=title;prev=next={};pageRows=rows=>{globalThis.LK.rows=rows;return [];};if(m==="history")renderHistory();else renderIrisCandidates();return globalThis.LK.rows;}};\n');
hook('education-monthly-quickview.js','window.SHERegularMonthlyQuickView=','globalThis.QV={entries(m){month=m;return entries();}};\n');
const X=box.X,state=X.state;state.authorized=true;state.ready=true;state.rosterReady=true;state.rosterAllowed=true;state.user={id:'u'};
box.SHESEC={canWrite:()=>true,permit:()=>true};
let bad=0,checks=0;const same=(what,a,b)=>{checks++;if(JSON.stringify(a)!==JSON.stringify(b)&&++bad<20){const x=JSON.stringify(a)||'',y=JSON.stringify(b)||'';let i=0;while(i<x.length&&x[i]===y[i])i++;i=Math.max(0,i-60);console.log('DIFF',what,'…'+x.slice(i,i+260),'\n   …'+y.slice(i,i+260));}};
await db.query('begin');await db.query("set local session_replication_role=replica");
const uid4=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const held=new Set();
let clock=Date.parse('2027-01-01T00:00:00Z');const rev=()=>new Date(clock+=1000).toISOString();
const items=Array.from({length:N},(_,i)=>{const o=item(i);if(rnd()<.35)for(const k of ['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho'])o[k]=pick(['2026-12-01 8h','2026-11-01 16h','8h (2026-12-01)','2026-10-01 8H']);return o;});
for(const o of items.slice(0,60))if(rnd()<.5)held.add(o.uid);
await db.query("set local session_replication_role=origin");
await db.query("update public.hanyang_safety_store set items=$1::jsonb,updated_at=$2 where id='main_v1_roster_master'",[JSON.stringify(items),rev()]);
// health cases: written without the workflow checks, this test only needs the uids
await db.query("set local session_replication_role=replica");
await db.query("delete from public.she_v24_health_followup_cases");
const cols=(await db.query("select column_name c,data_type t,is_nullable n,column_default d from information_schema.columns where table_schema='public' and table_name='she_v24_health_followup_cases'")).rows;
const acct=(await db.query('select id from public.she_v24_accounts limit 1')).rows[0].id;
{let i=0;for(const u of held){i++;const v={worker_uid:u,status:pick(['hold','retest','results']),opened_on:day,planned_entry:day};
 for(const c of cols)if(!(c.c in v)&&c.n==='NO'&&!c.d)v[c.c]=/uuid/.test(c.t)?(c.c==='id'?uid4(i):acct):/date|time/.test(c.t)?day:/int|num/.test(c.t)?1:c.c==='reason'?'bp':'x';
 const k=Object.keys(v);await db.query(`insert into public.she_v24_health_followup_cases(${k.join()}) values(${k.map((_,j)=>'$'+(j+1)).join()})`,k.map(x=>v[x]));}}
const keysAll=items.map((w,i)=>X.attendeeKey(w,i));
const events=Array.from({length:120},(_,i)=>{const keys=[...new Set(Array.from({length:Math.floor(rnd()*60)},()=>rnd()<.03?'worker:none':pick(keysAll)))];const st=pick(['completed','completed','scheduled','cancelled']),iris=rnd()<.2;
 return {id:'ev-'+i,kind:iris?'iris':pick(['education','education',undefined]),title:pick(['정기 안전교육','신규 교육','MSDS','가','나 교육']),category:pick(['regular','regular','new','special','?']),status:st,irisProgress:iris?pick(['scheduled','completed']):undefined,date:'2026-'+pick(['09','10','11','12'])+'-'+String(1+Math.floor(rnd()*28)).padStart(2,'0'),startTime:pick(['09:00','13:00']),endTime:'15:00',hours:2,courseKey:pick(['eduRegular','eduCommon','']),attendeeKeys:keys,confirmedKeys:st==='completed'?keys.filter(()=>rnd()<.8):null,confirmedAt:st==='completed'&&rnd()<.9?'2026-12-01T00:00:00Z':'',guests:rnd()<.2?['외부']:[]};});
await db.query("update public.hanyang_safety_store_base set items=$1::jsonb,updated_at=$2 where id='main_v1_edu_schedule'",[JSON.stringify(events),rev()]);
await db.query("select she_v24_internal.edu_events_sync(items,updated_at) from public.hanyang_safety_store_base where id='main_v1_edu_schedule'");
await db.query("set local session_replication_role=origin");
await db.query('analyze public.she_v24_roster_list');
const birth=process.env.BIRTH!=='0';
const call=async p=>(await db.query('select public.she_v24_education_people($1::jsonb,$2) r',[JSON.stringify({today:day,...p}),birth])).rows[0].r;
// what the whole roster read of the edge function sends today
const edge=fs.readFileSync(path.join(root,'supabase/functions/she-v24-store/index.ts'),'utf8');
const pj=edge.slice(edge.indexOf('  const safe=new Set(["uid","workerNo","name","company","job","resignDate"'),edge.indexOf('  // V2 covers insertion/removal')).replaceAll(':Record<string,unknown>','');
const project=new Function('includeBirth','held',pj+';return projectWorker;')(birth,held);
state.roster=items.map(project);state.events=X.extractEvents({items:events});state.events.sort(X.compareEvents);X.rebuildWorkerIndex();
const strip=({__key,__fiveComplete,...w})=>Object.fromEntries(Object.entries(w).sort());const srt=w=>Object.fromEntries(Object.entries(w).sort());
const o=await call({mode:'overview',by_company:true}),st=X.calculateStats(state.roster),m=box.WF.metrics();
same('stats',[st.total,st.active,st.completed,st.expired],[o.facets.total,o.facets.active,o.facets.completed,o.facets.expired]);
same('companies',st.companies,[...o.facets.companies].sort((a,b)=>b.total-a.total||a.company.localeCompare(b.company,'ko')).map(c=>({company:c.company,total:c.total,completed:c.completed,expired:c.expired})));
same('index',[m.active,m.incomplete],[o.facets.index,o.facets.incomplete]);
for(const mo of ['2026-08','2026-09','2026-10','2026-11','2026-12','all'])same('month '+mo,X.regularMonthlyData(mo).complete,mo==='all'?o.facets.regular_all:(o.facets.months[mo]||0));
same('unchanged','unchanged',(await call({mode:'overview',if_view:o.view,if_updated_at:o.updated_at,if_schedule:o.schedule,if_day:day})).status);
const eq=['zzz','—',...terms];
for(let i=0;i<ROUNDS;i++){
 const raw=pick(eq),q=raw.trim().toLocaleLowerCase('ko'),sel=new Set(Array.from({length:Math.floor(rnd()*70)},()=>pick([...state.workerIndex.keys()])));
 for(const kind of ['education','iris']){
  const w=X.participantWindow(state.workerSearch,sel,q,kind==='iris'?x=>X.workerEligible(x,'','iris'):null),r=await call({mode:'window',kind,search:q});
  const first=r.rows.map(x=>x.worker),key=x=>X.attendeeKey(x);let vis=first;
  if(!q){const picked=state.workerSearch.filter(e=>sel.has(e.worker.__key)&&(kind!=='iris'||X.workerEligible(e.worker,'','iris'))).map(e=>srt(strip(e.worker)));vis=picked.concat(first.filter(x=>!sel.has(key(x))).slice(0,Math.max(0,55-picked.length)));}
  same('window '+kind+' '+q,[w.count,w.visible.map(e=>srt(strip(e.worker)))],[r.count,vis.map(srt)]);
 }
 const course=pick(['','eduCrane','eduCommon','edu2ho','eduMsds','eduRegular']);
 same('select',state.workerSearch.filter(x=>(!q||x.search.includes(q))&&X.workerEligible(x.worker,course)).map(x=>x.worker.__key),(await call({mode:'select',search:q,course})).keys);
 const ks=[...new Set(Array.from({length:40},()=>pick([...keysAll,'worker:none'])))],kr=await call({mode:'keys',keys:ks});
 same('keys',state.roster.filter((w,j)=>ks.includes(X.attendeeKey(w,j))).map(srt),kr.rows.map(x=>srt(x.worker)));
 const status=pick(['all','active','resigned','complete','incomplete']),due=pick(['all','nearest','week','month1','month2','expired']),nq=raw.trim().normalize('NFKC').toLocaleLowerCase('ko');
 const h=box.LK.run('history',status,due,raw),hp=Math.floor(rnd()*4),hr=await call({mode:'history',status,due,search:nq,page:hp}),pg=Math.max(0,Math.min(hp,Math.max(1,Math.ceil(h.length/35))-1));
 same(`history ${status} ${due} ${raw}`,[h.length,pg,h.slice(pg*35,pg*35+35).map(srt)],[hr.matched,hr.page,hr.rows.map(srt)]);
 const c=box.LK.run('iris','','',raw),ir=await call({mode:'iris',search:nq});same('iris '+raw,[c.length,c.slice(0,35).map(srt)],[ir.matched,ir.rows.map(srt)]);same('iris all',box.LK.run('iris','','','').length,ir.all);
 const lq=raw.trim().toLowerCase(),sc=state.roster.filter(w=>!lq||[w.name,w.company,w.job,w.workerNo].some(v=>String(v||'').toLowerCase().includes(lq))),sr=await call({mode:'scoped',search:lq,page:1}),sp=Math.min(1,Math.max(1,Math.ceil(sc.length/25))-1);
 same('scoped '+lq,[sc.length,sp,sc.slice(sp*25,sp*25+25).map(srt)],[sr.matched,sr.page,sr.rows.map(srt)]);
 const mo=pick(['2026-09','2026-10','2026-11','2026-12']),qs=pick(['all','completed','pending']),norm=v=>String(v??'').normalize('NFKC').toLocaleLowerCase('ko').trim(),s=norm(raw),cn=new Intl.Collator('ko',{numeric:true}).compare;
 const all=box.QV.entries(mo),f=all.filter(p=>(qs==='all'||(qs==='completed')===p.completed)&&(!s||[p.workerNo,p.name,p.company,p.birth].some(v=>norm(v).includes(s)))).sort((a,b)=>Number(a.completed)-Number(b.completed)||a.company.localeCompare(b.company,'ko')||cn(a.workerNo,b.workerNo));
 const qr=await call({mode:'month',month:mo,status:qs,search:s});
 same('quick '+[mo,qs,s],[all.length,all.filter(p=>p.completed).length,f.length,f.slice(0,50).map(p=>[p.workerNo,p.name,p.company,p.birth,p.date])],[qr.index,qr.done,qr.matched,qr.rows.map(w=>[String(w.workerNo||'—'),String(w.name||'—'),String(w.company||'—'),String(w.birth||'—'),w.regular||'—'])]);
 state.draftAttendees=new Set();const sg=pick(['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane','eduRegular']);el('eventCourse').value=sg;el('eventDate').value=mo+'-05';box.WF.suggestCourseAttendees();
 same('suggest '+sg,[...state.draftAttendees],(await call({mode:'suggest',course:sg,month:mo})).keys);
 // Excel matching: the same decision on the reduced set
 const src2=Array.from({length:12},()=>{const w=pick(items);return {workerNo:rnd()<.4?String(w.workerNo??''):'',name:rnd()<.8?String(w.name??''):'없음',birth:rnd()<.7?String(w.birth??''):'',company:rnd()<.7?String(w.company??''):pick(comps),phone:rnd()<.1?'01012345678':''};});
 const u=f=>[...new Set(src2.map(f).filter(Boolean))];
 const mr=await call({mode:'match',numbers:u(x=>X.importWorkerNumber(x.workerNo)),names:u(x=>X.importClean(x.name)),births:u(x=>X.importBirth(x.birth)),companies:u(x=>X.importCompany(x.company))});
 const full=src2.map((x,j)=>{const z=X.matchImportRow(x,j);return z.worker?srt(strip(z.worker)):z.reason;});
 const keep=state.roster;state.roster=mr.rows.map(x=>x.worker);const part=src2.map((x,j)=>{const z=X.matchImportRow(x,j);return z.worker?srt(strip(z.worker)):z.reason;});state.roster=keep;
 same('import',full,part);
}
// schedule: light copies and whole events
const sch=(await db.query('select public.she_v24_education_schedule($1::jsonb) r',[JSON.stringify({today:day,from:'2026-10-01',to:'2026-10-31'})])).rows[0].r;
same('events',events.length,sch.events.length);let light=0;
sch.events.forEach((e,i)=>{if(e.item)same('event',srt(JSON.parse(JSON.stringify(events[i]))),srt(e.item));else{light++;const {attendeeKeys,confirmedKeys,...r}=JSON.parse(JSON.stringify(events[i]));same('light',srt({...r,people:attendeeKeys.length}),srt(e.light));}});
const ids=events.filter(()=>rnd()<.3).map(e=>e.id),some=(await db.query('select public.she_v24_education_schedule($1::jsonb) r',[JSON.stringify({ids})])).rows[0].r;same('ids',events.filter(e=>ids.includes(e.id)).map(e=>srt(JSON.parse(JSON.stringify(e)))),some.events.map(e=>srt(e.item)));
await db.query('rollback');await db.end();
console.log(`${checks} checks, ${bad} differences, ${light} light events`);process.exit(bad?1:0);

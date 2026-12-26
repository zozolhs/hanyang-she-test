// Compares the server list query with the browser rules on the same difficult data.
// usage: DB=rl node roster-list-parity.mjs [rows] [rounds] [seed]
// The browser rules are taken from the real source files; nothing is re-implemented here.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {createRequire} from 'node:module';
const root=process.env.ROOT||path.resolve(import.meta.dirname,'../..');
const pg=createRequire('/opt/lab/')('pg');
const N=Number(process.argv[2]||1500),ROUNDS=Number(process.argv[3]||400);let seed=Number(process.argv[4]||7);
const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},pick=a=>a[Math.floor(rnd()*a.length)];
const db=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:process.env.DB||'rl'});await db.connect();
const day=process.env.DAY||'2026-12-27';
// ---- browser side
const els=new Map();const el=id=>{if(!els.has(id))els.set(id,{id,value:'',options:[],dataset:{},style:{setProperty(){}},classList:{add(){},remove(){},toggle(){}},addEventListener(){},querySelectorAll:()=>[],replaceChildren(){},closest:()=>null,append(){},hidden:false});return els.get(id);};
let eduChecked=[];
const document={getElementById:el,addEventListener(){},dispatchEvent(){},querySelector:()=>null,querySelectorAll:s=>s==='.edu-filter:checked'?eduChecked.map(value=>({value})):[],documentElement:{classList:{contains:()=>false}},body:{classList:{toggle(){}}}};
const FixedDate=class extends Date{constructor(...a){if(a.length)super(...a);else super(day+'T10:00:00');}static now(){return new Date(day+'T10:00:00').getTime();}};
const sandbox={document,window:null,console,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,performance,crypto:globalThis.crypto,Event:class{},matchMedia:()=>({matches:false}),sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},URLSearchParams,location:{search:''},requestAnimationFrame(){},Date:FixedDate,Intl,Option:class{},addEventListener(){}};
sandbox.window=sandbox;vm.createContext(sandbox);
const core=fs.readFileSync(path.join(root,'roster-dashboard-core.js'),'utf8');
vm.runInContext(core+`\n;showRosterPage=()=>{};globalThis.X={rosterView,rosterState,renderRows,filterTable,normalizeRecord,recordState,rosterIdentity,rosterCurrentlyResigned,updateFilterDropdowns,populateSelect,rebuildRosterIndex,parseEducation,rosterBatchValue};`,sandbox);
const smart=fs.readFileSync(path.join(root,'roster-smart-view.js'),'utf8');
vm.runInContext(`{const must=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];let smartMemo=null,quick='active';const healthLabel=rec=>globalThis.HEALTH.has(rec.uid)?'보건관리 대상':'';
${smart.slice(smart.indexOf('function getSmartMemo'),smart.indexOf('document.addEventListener("she:session-reset"'))}
${smart.slice(smart.indexOf('function matches('),smart.indexOf('function hideDetail('))}
globalThis.SMART=(q,term,company)=>{quick=q;const memo=getSmartMemo(rosterView.records);return {rows:rosterView.records.filter(r=>matches(r,term,company)),memo};};}`,sandbox);
const X=sandbox.X;
// ---- difficult data
const dates=['2026-12-27','2026-12-28','2026-10-27','2026-10-28','2026-11-03','2026-11-04','2026-11-27','2026-11-26','2026-12-31','2026-10-31','2024-02-29','2026-02-30','2026-13-01','0050-01-01','2026-1-5','','2025-08-31','2026-12-01','2026-10-26','2027-01-15'];
const hrs=['8h','4h','8 h','8H','0h','2.5h','10h','7.9h','16h','','h','8hh','8h!','08h','8.0h'];
const eduVal=()=>{const r=rnd();if(r<.3)return '';if(r<.75)return pick(dates)+' '+pick(hrs);if(r<.8)return pick(hrs)+' ('+pick(dates)+')';if(r<.84)return '이수'+pick(dates)+' '+pick(hrs);if(r<.87)return ' '+pick(dates)+'\u00a0'+pick(hrs)+' ';if(r<.9)return pick(dates)+'  '+pick(hrs);if(r<.93)return 'x'+pick(dates)+'_ 8h';if(r<.96)return pick(dates);return pick(hrs);};
const jobs=['배관공','용접공',' 용 접공','용접공\u200b','ＷＥＬＤＥＲ','관리감독자(협력사)','관리감독자（협력사）','공사관리자(협력사)','공사관리자 (협력사)','신호수','','밀폐작업감시자'];
const comps=['한양건설',' 한양건설','㈜대림','(주)대림','ABC Eng','abc eng','ＡＢＣ Eng','','  ','삼원 전기','한빛도장'];
const names=['김민준','이서연','김민준','박 지호','Kim','KIM','İbrahim','ß','ﬁn','홍\u3000길동','','\t'];
const nos=()=>pick(['','12345678','1234-5678',' 0001 ','ab-1','AB1','１２３',String(Math.floor(rnd()*300)).padStart(8,'0'),String(Math.floor(rnd()*99999999))]);
const phones=['01012345678','010-1234-5678','010-12345678','01012345678 ','02-123-4567','','0161234567','016-1234-5678','010 1234 5678','１２３'];
const item=i=>{const o={uid:'u'+i+'-'+Math.floor(rnd()*1e9).toString(36)};
 for(const k of ['workerNo','name','birth','gender','blood','educationType','process','company','job','educationBatch','educationStartDate','samsungStartDate','phone','phoneModel','eduCommonSupervisor','eduCommonOther','edu13ho','edu38ho','eduMsds','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed','eduRegular','rehireDate','resignDate','experienceUnder1','qualificationStatus','notes','employeeId','eduCommon']){
  if(rnd()<.03)continue;let v;
  if(k.startsWith('edu')&&!['educationType','educationBatch','educationStartDate','eduRegular'].includes(k))v=eduVal();
  else v={workerNo:nos,name:()=>pick(names),birth:()=>pick(['900101','19900101','1990-01-01','','90.1.1','900102','19900102']),gender:()=>pick(['남','여','']),blood:()=>pick(['A+','B+','']),educationType:()=>pick(['입문','수료','보수','']),process:()=>pick(['배관','전기','','배관 ']),company:()=>pick(comps),job:()=>pick(jobs),
   educationBatch:()=>pick(['','8차','8','12차','8 차수','８차','0차','abc','9차수','10000','3차 ','3\u00a0차']),educationStartDate:()=>pick(dates),samsungStartDate:()=>pick(['','',' ',...dates]),phone:()=>pick(phones),phoneModel:()=>pick(['갤럭시','아이폰','']),
   eduRegular:()=>pick(dates),rehireDate:()=>rnd()<.6?'':pick(dates),resignDate:()=>rnd()<.6?'':pick([...dates,'퇴사','2026-05-01','2026-06-01 ']),experienceUnder1:()=>pick(['','Y']),qualificationStatus:()=>pick(['','용접기능사']),notes:()=>pick(['','a\\_%b','비고 100%','"따옴표"',"'"]),employeeId:()=>pick(['','E1'])}[k]();
  if(rnd()<.01)v=null;else if(rnd()<.01&&k==='birth')v=900101;o[k]=v;}
 if(rnd()<.05)o.employmentHistory=[{next:{},type:'rehire',previous:{}}];return o;};
const items=Array.from({length:N},(_,i)=>item(i));
await db.query('begin');
const write=async(list,rev)=>db.query("update public.hanyang_safety_store set items=$1::jsonb,updated_at=$2::timestamptz where id='main_v1_roster_master'",[JSON.stringify(list),rev]);
let clock=new Date('2027-01-01T00:00:00Z').getTime();const rev=()=>new Date(clock+=1000).toISOString();
await write(items,rev());
let bad=0,checks=0;const fail=(what,a,b)=>{bad++;if(bad<25)console.log('DIFF',what,JSON.stringify(a)?.slice(0,300),JSON.stringify(b)?.slice(0,300));};
const same=(what,a,b)=>{checks++;if(JSON.stringify(a)!==JSON.stringify(b))fail(what,a,b);};
const call=async p=>(await db.query('select public.she_v24_roster_query($1::jsonb) r',[JSON.stringify({today:day,...p})])).rows[0].r;
const CLASS=['col-common','col-13ho','col-38ho','col-4ho','col-35ho','col-closed','col-crane','col-2ho','col-msds','col-common-super','col-common-other'];
const KEY={'col-common':'eduCommon','col-13ho':'edu13ho','col-38ho':'edu38ho','col-4ho':'edu4ho','col-35ho':'edu35ho','col-closed':'eduClosed','col-crane':'eduCrane','col-2ho':'edu2ho','col-msds':'eduMsds','col-common-super':'eduCommonSupervisor','col-common-other':'eduCommonOther'};
const terms=['','','','김','김민준','KIM','kim','010-1234','01012345678','2026','용접','abc','ａｂｃ','%','_','\\','8h','ß','ss','fin','i̇','한양 ',' 전기','900101','"',"'",'zzz없음','차','19900101'];
let current=items,overlay=[],deleted=[];
const setBrowser=()=>{const over=new Map(overlay.map(x=>[x.uid,x])),gone=new Set(deleted);const base=current.filter(x=>!gone.has(x.uid)).map(x=>over.get(x.uid)||x);const have=new Set(current.map(x=>x.uid));sandbox.LIST=[...base,...overlay.filter(x=>!have.has(x.uid))];X.renderRows(sandbox.LIST);};
const browserFacets=()=>{const c=new Set(),j=new Set(),p=new Set(),b=new Set();for(const r of X.rosterView.records){if(r.company)c.add(r.company.trim());if(r.job)j.add(r.job.trim());if(r.process)p.add(r.process.trim());const v=X.rosterBatchValue(r.educationBatch);if(v)b.add(v);}return {companies:[...c].sort(),jobs:[...j].sort(),processes:[...p].sort(),batches:[...b].sort()};};
async function round(i){
 const f={search:pick(terms),company:rnd()<.25?pick(comps):'',job:rnd()<.2?pick(jobs):'',process:rnd()<.15?pick(['배관','전기']):'',batch:rnd()<.2?pick(['8차','12차','__empty','3차','9차']):'',resign:pick(['','','active','resigned']),due:rnd()<.6?pick(['expired','soon','month1','month2','active']):'',hours:rnd()<.25?pick(['8','4','2.5','10']):'',sort:rnd()<.5?pick(['__no','educationBatch','eduCommonSupervisor','eduCommonOther','samsungStartDate']):'',dir:pick([1,-1])};
 eduChecked=rnd()<.25?[...new Set([pick(CLASS),pick(CLASS)])].slice(0,1+Math.floor(rnd()*2)):[];
 el('searchInput').value=f.search;el('filterCompany').value=f.company;el('filterJob').value=f.job;el('filterProcess').value=f.process;el('filterBatch').value=f.batch;el('filterResign').value=f.resign;el('filterDueDate').value=f.due;el('filterEducationHours').value=f.hours;
 X.rosterView.dateSortKey=f.sort;X.rosterView.dateSortDirection=f.dir;X.rosterView.lastFilterEpoch=-1;X.filterTable();
 const want=X.rosterView.filtered.map(r=>r.uid);
 const p={search:f.search.normalize('NFKC').toLowerCase().trim(),company:f.company,job:f.job,process:f.process,batch:f.batch,resign:f.resign,due:f.due,hours:Number(f.hours)||0,edu:eduChecked.map(c=>KEY[c]),sort:f.sort,dir:f.dir,edits:overlay,deleted};
 const size=pick([1,7,50,200]),got=[],rows=[];
 for(let off=0;off<Math.max(1,want.length)&&off<size*6;off+=size){const r=await call({...p,offset:off,limit:size});if(off===0)same('count '+JSON.stringify(f),want.length,r.matched);rows.push(...r.rows);}
 same('page '+JSON.stringify(f)+eduChecked,want.slice(0,rows.length||0),rows.map(r=>r.item.uid));
 same('no',rows.map(r=>X.rosterView.byIndex.get(r.item.uid)+1),rows.map(r=>r.no));
 for(const r of rows){const a=X.rosterView.byId.get(r.item.uid),b=X.normalizeRecord(r.item);for(const k of new Set([...Object.keys(a),...Object.keys(b)]))same('item '+k,a[k],b[k]);}
 const sel=X.rosterView.records.filter(()=>rnd()<.05).map(r=>r.uid).concat('missing');
 const u=await call({...p,limit:0,want_uids:true,selected:sel});same('uids',want,u.uids);const w=new Set(want);same('selected',sel.filter(x=>w.has(x)).length,u.selected);same('gone',['missing'],u.selected_gone);
 // quick view
 const quick=pick(['active','resigned','iris','health','expired','soon','month1','month2','incomplete','']),term=pick(terms).normalize('NFKC').toLowerCase().trim(),company=rnd()<.3?pick(comps):'';
 const s=sandbox.SMART(quick,term,company),sr=await call({view:'smart',quick,search:term,company,health_uids:[...sandbox.HEALTH],limit:300,want_uids:true,selected:sel,edits:overlay,deleted});
 same('smart '+quick,[s.rows.length,s.rows.slice(0,300).map(r=>r.uid)],[sr.matched,sr.rows.map(r=>r.item.uid)]);
 const act=s.rows.filter(r=>!X.rosterCurrentlyResigned(r));same('smart selectable',[act.length,act.map(r=>r.uid)],[sr.selectable,sr.uids]);
 same('smart gone',sel.filter(x=>{const r=X.rosterView.byId.get(x);return !r||X.rosterCurrentlyResigned(r);}),sr.selected_gone);
 same('smart counts',s.memo.counts,(({active,expired,soon,incomplete})=>({active,expired,soon,incomplete}))(sr.facets.counts));
 same('smart companies',[...s.memo.companies].sort(),[...sr.facets.companies_raw].sort());
 const bf=browserFacets();for(const k of Object.keys(bf))same('facet '+k,bf[k],[...sr.facets[k]].sort());same('total',X.rosterView.records.length,sr.facets.total);
}
sandbox.HEALTH=new Set(items.filter(()=>rnd()<.04).map(x=>x.uid));
const phase=async(name,n)=>{setBrowser();const b=bad;for(let i=0;i<n;i++)await round(i);console.log(name,'rounds',n,'differences',bad-b);};
await phase('stored rows',ROUNDS);
overlay=items.filter(()=>rnd()<.03).map(x=>({...item(0),uid:x.uid})).concat(Array.from({length:5},(_,i)=>item(90000+i)));deleted=items.filter(x=>!overlay.some(o=>o.uid===x.uid)&&rnd()<.02).map(x=>x.uid);
await phase('with unsaved edits',Math.ceil(ROUNDS/2));overlay=[];deleted=[];
// saves through the real write path: edit, add in the middle, delete, reorder
current=items.filter(()=>rnd()<.9).map(x=>rnd()<.1?{...item(0),uid:x.uid}:x);current.push(item(95001));await write(current,rev());await phase('after edit+delete+append',Math.ceil(ROUNDS/3));
current=[...current.slice(700),item(95002),...current.slice(0,700)];await write(current,rev());await phase('after reorder+insert',Math.ceil(ROUNDS/3));
// identity keys
const ids=(await db.query('select uid,number_key,person_key from public.she_v24_roster_list')).rows,by=new Map(ids.map(r=>[r.uid,r]));for(const r of X.rosterView.records){const k=X.rosterIdentity(r);same('identity',[k.numberKey,k.personKey],[by.get(r.uid)?.number_key,by.get(r.uid)?.person_key]);}
await db.query('rollback');await db.end();
console.log('checks',checks,'differences',bad);process.exit(bad?1:0);

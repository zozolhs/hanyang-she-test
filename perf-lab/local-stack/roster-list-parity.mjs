// Compares the server list query with the browser rules on the same difficult data.
// usage: DB=rl node roster-list-parity.mjs [rows] [rounds] [seed]
// The browser rules are taken from the real source files; nothing is re-implemented here.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {createRequire} from 'node:module';import {difficultRoster} from './difficult-roster.mjs';
const root=process.env.ROOT||path.resolve(import.meta.dirname,'../..');
const pg=createRequire(process.env.PG_FROM||'/opt/lab/')('pg');
const N=Number(process.argv[2]||1500),ROUNDS=Number(process.argv[3]||400);
const {rnd,pick,item,jobs,comps,names,nos,terms}=difficultRoster(Number(process.argv[4]||7));
const db=new pg.Client({host:process.env.PGHOST||'/tmp',port:Number(process.env.PGPORT||55432),user:'postgres',database:process.env.DB||'rl'});await db.connect();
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

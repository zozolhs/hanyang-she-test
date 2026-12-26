// One roster grown through the real save path to each boundary size; at every size: read, search, sort, edit, add, delete, download, integrity.
// usage: node roster-capacity.mjs STACK DB [sizes]     (the lab's authenticator role has the production limits: statement_timeout 8s, lock_timeout 8s)
import {open} from './labbrowser.mjs';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';
const pg=createRequire('/opt/lab/')('pg');const [,,N,DB,LIST='592,5000,10000,19999,20000,20001,25000,30000,50000']=process.argv,sizes=LIST.split(',').map(Number);
const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:DB});await c.connect();
let ok=0,bad=0;const check=(n,v,x)=>{if(v)ok++;else{bad++;console.log('FAIL',n,JSON.stringify(x)?.slice(0,300)??'');}};
const b=await open(+N),x=await b.newContext({viewport:{width:1440,height:900}});await x.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},'T002x'.padEnd(43,'A'));
const p=await x.newPage(),msgs=[];p.on('dialog',d=>{msgs.push(d.message());d.accept();});p.on('pageerror',e=>msgs.push('ERR '+e.message));let sent=0,most=0;p.on('request',r=>{if(r.method()==='POST'){const n=(r.postData()||'').length;sent+=n;most=Math.max(most,n);}});
await p.goto('https://zozolhs.github.io/hanyang-she-test/roster.html');await p.waitForFunction(()=>document.getElementById('tableBody').rows.length>5,null,{timeout:20000});
const template=(await c.query('select item from she_v24_roster_workers order by uid limit 500')).rows.map(r=>r.item);
await p.evaluate(t=>{window.T=t;const g=[..."김이박최정강조윤장임한오서신권황안송류홍"],m=[..."민서준지우하은도현예진수아시유찬호영재경태"];
 window.made=i=>{const uid='00000000-0000-4000-9000-'+String(i).padStart(12,'0');return {...T[i%T.length],uid,workerNo:'7'+String(i).padStart(7,'0'),name:g[i%20]+m[(i*7)%20]+m[(i*13+3)%20],phone:'010-'+String(1000+i%9000)+'-'+String(1000+(i*37)%9000)};};
 const day=()=>new Date().toLocaleDateString('sv');window.Q=q=>SHESEC.rosterSplit.query({today:day(),offset:0,limit:60,...q});window.meta=()=>({updatedBy:'시험',updatedAt:new Date().toISOString()});
 window.timed=async f=>{const t=performance.now();let r,e;try{r=await f();}catch(error){e={status:error.status,message:error.message,partial:error.partial};}return {ms:Math.round(performance.now()-t),r,e};};},template);
const want=new Map((await c.query('select uid,item from she_v24_roster_workers')).rows.map(r=>[r.uid,JSON.stringify(sorted(r.item))]));
function sorted(v){return Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;}
const uid=i=>'00000000-0000-4000-9000-'+String(i).padStart(12,'0');let next=1;const order=(await c.query("select order_uids o from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1")).rows[0].o;
const integrity=async n=>{const rows=(await c.query('select uid,item,item_md5=md5(item::text) ok from she_v24_roster_workers')).rows,o=(await c.query("select order_uids o from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1")).rows[0].o,
 l=(await c.query('select array_agg(uid order by ord) u,count(*) filter(where bad is not null) bad from she_v24_roster_list')).rows[0],r=(await c.query('select item_count n from she_v24_roster_revisions order by rev desc limit 1')).rows[0];
 check(n+' stored rows',rows.length===want.size&&rows.every(x=>x.ok&&want.get(x.uid)===JSON.stringify(sorted(x.item))),[rows.length,want.size]);check(n+' order',JSON.stringify(o)===JSON.stringify(order),[o.length,order.length]);check(n+' list',JSON.stringify(l.u)===JSON.stringify(order)&&+l.bad===0,[l.u.length,l.bad]);check(n+' count',r.n===want.size,r.n);};
const out=[];
for(const n of sizes){
 const row={n};
 if(want.size<n){ // grow through the save path in one save
  const from=next,add=n-want.size;next+=add;sent=0;most=0;
  const g=await p.evaluate(([from,add])=>timed(()=>{window.steps=[];return SHESEC.rosterSplit.commit(Array.from({length:add},(_,k)=>{const item=made(from+k);return {kind:'add',uid:item.uid,item};}),meta(),(q,r)=>steps.push(q.length));}),[from,add]);
  check(n+' grown',g.r?.item_count===n,[g.r?.item_count,g.e]);row.bulk_add=add;row.bulk_ms=g.ms;row.groups=await p.evaluate(()=>steps.length);row.biggest_request_kb=Math.round(most/1024);
  for(let i=from;i<from+add;i++){order.push(uid(i));}for(const it of await p.evaluate(([from,add])=>Array.from({length:add},(_,k)=>JSON.stringify(made(from+k))),[from,add])){const v=JSON.parse(it);want.set(v.uid,JSON.stringify(sorted(v)));}
 }
 await integrity(n);
 const first=await p.evaluate(()=>timed(()=>Q({})));row.first_ms=first.ms;check(n+' total',first.r?.total===n,first.r?.total);
 const lastNo=JSON.parse(want.get(order.at(-1))).workerNo,s=await p.evaluate(v=>timed(()=>Q({search:v})),lastNo);row.search_ms=s.ms;check(n+' last worker found',s.r?.rows.some(r=>r.item.uid===order.at(-1)),s.r?.count??s.e);
 const deep=await p.evaluate(o=>timed(()=>Q({offset:o})),n-60);row.last_page_ms=deep.ms;check(n+' last page',JSON.stringify(deep.r?.rows.map(r=>r.item.uid))===JSON.stringify(order.slice(-60)),deep.e);
 const sort=await p.evaluate(()=>timed(()=>Q({sort:'samsungStartDate',dir:'desc'})));row.sort_ms=sort.ms;check(n+' sort',sort.r?.rows?.length===60,sort.e);
 // edit, add, delete one
 const id=order[Math.floor(n/2)],item={...JSON.parse(want.get(id)),notes:'수정 '+n};const e1=await p.evaluate(([uid,item])=>timed(()=>SHESEC.rosterSplit.commit([{kind:'replace',uid,item,at:new Date(Date.now()+60000).toISOString()}],meta())),[id,item]);row.edit_ms=e1.ms;check(n+' edit',!!e1.r,e1.e);if(e1.r)want.set(id,JSON.stringify(sorted(item)));
 const i=next++,a1=await p.evaluate(i=>timed(()=>{const item=made(i);return SHESEC.rosterSplit.commit([{kind:'add',uid:item.uid,item}],meta());}),i);row.add_ms=a1.ms;
 if(n>=50000)check(n+' limit refused, nothing changed',a1.e?.status===400&&/한도/.test(a1.e.message),a1);else{check(n+' add',a1.r?.item_count===n+1,a1.e);const d1=await p.evaluate(u=>timed(()=>SHESEC.rosterSplit.commit([{kind:'delete',uid:u,at:new Date(Date.now()+60000).toISOString()}],meta())),uid(i));row.delete_ms=d1.ms;check(n+' delete',d1.r?.item_count===n,d1.e);}
 // many at once: 4,000 edits, then the same rows back
 if(n>=5000){const u=order.slice(-4000),e4=await p.evaluate(([rows])=>timed(()=>SHESEC.rosterSplit.commit(rows.map(r=>({kind:'replace',uid:r.uid,item:{...r,notes:'일괄'},at:new Date(Date.now()+60000).toISOString()})),meta())),[u.map(k=>JSON.parse(want.get(k)))]);row.bulk_edit4000_ms=e4.ms;check(n+' bulk edit',!!e4.r,e4.e);if(e4.r)for(const k of u)want.set(k,JSON.stringify(sorted({...JSON.parse(want.get(k)),notes:'일괄'})));}
 await integrity(n+' after');
 // whole download through the screen's own function
 await p.evaluate(()=>loadRoster(true,false));const dl=await p.evaluate(()=>timed(async()=>{const r=await EHSRosterPaged.exportRows(new Set());return {n:(r.rows||r.items||r).length,last:(r.rows||r.items||r).at(-1).uid};}));row.download_ms=dl.ms;check(n+' download',dl.r?.n===n&&dl.r.last===order.at(-1),dl.r||dl.e);
 row.browser_mb=await p.evaluate(()=>Math.round(performance.memory.usedJSHeapSize/1048576));row.loaded=await p.evaluate(()=>EHSRosterPaged.loaded);
 row.order_kb=+(await c.query("select round(pg_column_size(order_uids)/1024.0) k from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1")).rows[0].k;row.db_mb=+(await c.query("select round(pg_total_relation_size('she_v24_roster_workers')/1048576.0+pg_total_relation_size('she_v24_roster_list')/1048576.0) k")).rows[0].k;
 out.push(row);console.log(JSON.stringify(row));}
check('no page errors',!msgs.some(m=>m.startsWith('ERR')),msgs);console.log(`${ok} ok, ${bad} bad`);await c.end();await b.close();process.exit(bad?1:0);

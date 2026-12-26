// Saves of changed workers only, checked against a simple model of the roster after every step.
// usage: DB=rl node roster-rows-integrity.mjs [steps] [parallel writers]
import {createRequire} from 'node:module';import crypto from 'node:crypto';
const pg=createRequire(process.env.PG_FROM||'/opt/lab/')('pg'),cfg={host:process.env.PGHOST||'/tmp',port:Number(process.env.PGPORT||55432),user:'postgres',database:process.env.DB||'rl'};
const STEPS=Number(process.argv[2]||400),WRITERS=Number(process.argv[3]||12);
const db=new pg.Client(cfg);await db.connect();const q=async(s,p)=>(await db.query(s,p)).rows;
const actor=(await q("select id from she_v24_accounts where login_id='lab-super'"))[0].id,ses=crypto.randomBytes(32).toString('hex');
const R=n=>crypto.randomInt(n);let ok=0;const bad=[];const same=(n,a,b)=>{const x=JSON.stringify(a),y=JSON.stringify(b);if(x===y)ok++;else bad.push(n+': '+x?.slice(0,200)+' <> '+y?.slice(0,200));};
const all=async()=>(await q("select l.uid,md5(w.item::text) h from she_v24_roster_list l join she_v24_roster_workers w using(uid) order by l.ord")).map(r=>r.uid+r.h);
const view=async()=>(await q("select l.uid,md5(w.item::text) h from she_v24_roster_list l join she_v24_roster_workers w using(uid) order by l.ord"));
const store=async()=>(await q("select (select jsonb_array_length(order_uids) from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1) ord,(select item_count from she_v24_roster_revisions order by rev desc limit 1) cnt,(select count(*)::int from she_v24_roster_workers) w,(select count(*)::int from she_v24_roster_list) l,(select md5(string_agg(e,',' order by n)) from jsonb_array_elements_text((select order_uids from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1)) with ordinality x(e,n)) oh,(select md5(string_agg(uid,',' order by ord)) from she_v24_roster_list) lh,(select (documents->0->>'itemCount')::int from hanyang_safety_store_base where id='main_v1_roster_master') head"))[0];
const now=async()=>(await q("select updated_at::text u from hanyang_safety_store_base where id='main_v1_roster_master'"))[0].u;
const commit=async(ops,c=db)=>(await c.query("select she_v24_roster_commit_rows($1,$2,null,$3::jsonb,$4::jsonb) r",[actor,ses,JSON.stringify(ops),JSON.stringify({updatedBy:'t',updatedAt:new Date().toISOString()})])).rows[0].r;
const get=async u=>(await q('select item from she_v24_roster_workers where uid=$1',[u]))[0]?.item;
const clean=(await q("select count(bad)::int b from she_v24_roster_list"))[0].b;same('no bad rows in the seed',0,clean);
// two screens that each know only a handful of workers
const screens=[{},{}];for(const s of screens)s.rows=new Map();
const load=async s=>{const at=await now(),n=(await store()).l;s.at=at;s.rows=new Map();for(const r of await q('select w.uid,w.item from she_v24_roster_workers w order by random() limit 25'))s.rows.set(r.uid,{item:r.item,at});};
for(const s of screens)await load(s);
let conflicts=0,saves=0;
for(let i=0;i<STEPS;i++){
 const s=screens[R(2)];if(R(6)===0||s.rows.size<6)await load(s);
 const before=await view(),bm=new Map(before.map(r=>[r.uid,r.h]));const ops=[],k=[...s.rows.keys()].sort(()=>R(3)-1);
 for(let j=0,n=1+R(4);j<n;j++){const u=k[j],r=s.rows.get(u);if(!r)continue;if(R(5)===0)ops.push({kind:'delete',uid:u,at:r.at});else ops.push({kind:'replace',uid:u,at:r.at,item:{...r.item,notes:'n'+i+'-'+j}});}
 if(R(3)===0){const u='new-'+i+'-'+R(1e6);ops.push({kind:'add',uid:u,item:{uid:u,name:'신규'+i,workerNo:'N'+i}});}
 if(!ops.length)continue;
 const stale=[];for(const o of ops){const w=(await q("select valid_from>$2::timestamptz late from she_v24_roster_workers where uid=$1",[o.uid,o.at||'epoch']))[0];if(o.kind==='replace'&&(!w||w.late))stale.push(o.uid);if(o.kind==='delete'&&w?.late)stale.push(o.uid);}
 const r=await commit(ops),after=await view(),st=await store();
 same('order '+i,st.oh,st.lh);same('count '+i,[st.w,st.w,st.w],[st.l,st.cnt,st.ord]);
 if(stale.length){conflicts++;same('refused '+i,['conflict',stale],[r.status,r.uids]);same('refused save wrote nothing '+i,before,after);for(const o of ops){s.rows.delete(o.uid);}continue;}
 saves++;same('saved '+i,'ok',r.status);
 const gone=new Set(ops.filter(o=>o.kind==='delete').map(o=>o.uid)),want=before.filter(x=>!gone.has(x.uid)).map(x=>x.uid).concat(ops.filter(o=>o.kind==='add').map(o=>o.uid));
 same('order kept '+i,want,after.map(x=>x.uid));const touched=new Set(ops.map(o=>o.uid));
 same('others untouched '+i,[],after.filter(x=>!touched.has(x.uid)&&bm.get(x.uid)!==x.h));
 same('head '+i,st.w,st.head);
 for(const o of ops)if(o.kind!=='delete'){same('stored '+i,true,JSON.stringify(Object.entries(await get(o.uid)).sort())===JSON.stringify(Object.entries(o.item).sort()));s.rows.set(o.uid,{item:o.item,at:r.updated_at});}else s.rows.delete(o.uid);
 if(R(4)===0){const again=await commit(ops);same('repeat '+i,['ok',true,JSON.stringify(after)],[again.status,again.unchanged,JSON.stringify(await view())]);}
 if(R(15)===0){ // an old client saves the whole list between
  const items=(await q("select items from hanyang_safety_store where id='main_v1_roster_master'"))[0].items;items[3]={...items[3],notes:'old '+i};const x=items.splice(R(items.length),1)[0];
  const b=await now();const rr=(await q("select she_v24_internal.cas_update_store('main_v1_roster_master',$1::timestamptz,(select documents from hanyang_safety_store_base where id='main_v1_roster_master'),$2::jsonb,(select users from hanyang_safety_store_base where id='main_v1_roster_master'),$3) r",[b,JSON.stringify(items),actor]))[0].r;
  if(rr.status==='ok')same('list follows an old client '+i,items.map(x=>x.uid),(await view()).map(x=>x.uid));else same('old client '+i,'ok (cap 10000)',rr.status+' '+items.length);}
}
// refusals
const b0=await view();
for(const [n,ops] of [['empty',[]],['no at',[{kind:'replace',uid:b0[0].uid,item:{uid:b0[0].uid}}]],['uid mismatch',[{kind:'add',uid:'x1',item:{uid:'x2'}}]],['twice',[{kind:'delete',uid:b0[0].uid,at:await now()},{kind:'delete',uid:b0[0].uid,at:await now()}]],['unknown kind',[{kind:'clear',uid:'a',at:await now()}]],['whole list',{items:[]}]])same('invalid '+n,'invalid',(await commit(ops)).status);
same('revival of a deleted worker','conflict',(await commit([{kind:'replace',uid:'gone-worker',at:await now(),item:{uid:'gone-worker',name:'x'}}])).status);
same('add over an existing worker','conflict',(await commit([{kind:'add',uid:b0[0].uid,item:{uid:b0[0].uid,name:'x'}}])).status);
same('nothing written by refusals',b0,await view());
// parallel writers: everyone edits different workers, adds and deletes at once
const pool=Array.from({length:WRITERS},()=>new pg.Client(cfg));await Promise.all(pool.map(c=>c.connect()));
const at=await now(),mine=b0.filter(x=>!x.uid.startsWith('new-')).slice(0,WRITERS*10);const t0=performance.now();
const rs=await Promise.all(pool.map(async(c,w)=>{const out=[];for(let j=0;j<8;j++){const u=mine[w*10+j].uid,item=(await c.query('select item from she_v24_roster_workers where uid=$1',[u])).rows[0].item,a='par-'+w+'-'+j;out.push((await commit([{kind:'replace',uid:u,at,item:{...item,notes:a}},{kind:'add',uid:a,item:{uid:a,name:a}}],c)).status);}out.push((await commit([{kind:'delete',uid:mine[w*10+9].uid,at}],c)).status);return out;}));
same('parallel all saved',[],rs.flat().filter(x=>x!=='ok'));const end=await view(),em=new Set(end.map(x=>x.uid)),st=await store();
same('parallel count',b0.length+WRITERS*8-WRITERS,end.length);same('parallel order',st.oh,st.lh);same('parallel counts',[st.w,st.w,st.w],[st.l,st.cnt,st.ord]);
for(let w=0;w<WRITERS;w++)for(let j=0;j<8;j++)same('parallel edit kept','par-'+w+'-'+j,(await get(mine[w*10+j].uid)).notes);
// same worker at once: exactly one wins
const u=mine[8].uid,it=await get(u),n2=await now();const race=await Promise.all(pool.map((c,w)=>commit([{kind:'replace',uid:u,at:n2,item:{...it,notes:'race '+w}}],c)));
same('race one winner',1,race.filter(x=>x.status==='ok').length);same('race winner stored','race '+race.findIndex(x=>x.status==='ok'),(await get(u)).notes);
console.log({steps:STEPS,saves,conflicts,checks:ok,failed:bad.length,parallel_ms:Math.round(performance.now()-t0)});console.log(bad.slice(0,15).join('\n'));process.exit(bad.length?1:0);

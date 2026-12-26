// Old vs new SQL on random edits: same answers, same stored rows. node sql-parity.mjs DB REPO [rounds]
import pg from 'pg';import fs from 'node:fs';import crypto from 'node:crypto';
const [db,repo,R='60']=process.argv.slice(2);const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:db});await c.connect();
const q=async(s,p)=>(await c.query(s,p)).rows;
const old=f=>fs.readFileSync(repo+'/supabase/rollback/'+f,'utf8').replace(/drop table[^;]*;/g,'').replace(/FUNCTION public\.(she_v24_roster_read_delta_v2|she_v24_roster_commit_v2|she_v24_read_store_delta|she_v24_statistics)\(/g,'FUNCTION public.old_$1(');
for(const f of ['20261226_roster_order_shortcut_rollback.sql','20261226_statistics_cache_rollback.sql'])await c.query(old(f));
for(const f of ['20261226_roster_order_shortcut.sql','20261226_statistics_cache.sql'])await c.query(fs.readFileSync(repo+'/supabase/migrations/'+f,'utf8'));
const actor=(await q("select id from she_v24_accounts where login_id='lab-super'"))[0].id,ses=crypto.randomBytes(32).toString('hex');
const rnd=n=>crypto.randomInt(n);let ok=0;const bad=[];
const same=(n,a,b)=>{const x=JSON.stringify(a),y=JSON.stringify(b);if(x===y)ok++;else bad.push(n+': '+x.slice(0,300)+' <> '+y.slice(0,300));};
const state=async()=>(await q("select md5(string_agg(uid||item::text,'|' order by uid)) h,(select md5(order_uids::text) from she_v24_roster_revisions where order_uids is not null order by rev desc limit 1) o,(select count(*) from she_v24_roster_revisions)::int n from she_v24_roster_workers"))[0];
const base=async()=>(await q("select id,documents,users,updated_at::text u,(select item_count from she_v24_roster_revisions order by rev desc limit 1) n from hanyang_safety_store_base where id='main_v1_roster_master'"))[0];
const revs=[(await base())];const strip=r=>{const{updated_at,...x}=r||{};return r?{...x,moved:!!updated_at}:r;};
const uids=async()=>(await q("select uid,item from she_v24_roster_workers order by random() limit 40"));
const T={old:0,new:0},D={old:0,new:0};
for(let k=0;k<+R;k++){
 // one real save, by the current function
 const b=k%4===3&&revs.length>3?revs[revs.length-1-rnd(Math.min(3,revs.length))]:revs.at(-1);const w=await uids();const ops=[];
 const n=1+rnd(5);for(let i=0;i<n;i++)ops.push({kind:'replace',uid:w[i].uid,item:{...w[i].item,notes:'p'+k+'-'+i}});
 let count=b.n;if(k%5===1){const u='new-'+k;ops.push({kind:'add',uid:u,item:{uid:u,name:'추가'+k,workerNo:'N'+k}});count++;}if(k%7===2){ops.push({kind:'delete',uid:w[10].uid});count--;}
 const args=[actor,ses,b.u,JSON.stringify(b.documents),JSON.stringify(b.users),JSON.stringify(ops),null,count,null,true];
 const sql=f=>`select ${f}($1,$2,$3::timestamptz,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9::uuid,$10) r`;
 await c.query('begin');let t=performance.now();const o=(await q(sql('old_she_v24_roster_commit_v2'),args))[0].r;T.old+=performance.now()-t;const so=await state();await c.query('rollback');
 t=performance.now();const nw=(await q(sql('she_v24_roster_commit_v2'),args))[0].r;T.new+=performance.now()-t;const sn=await state();
 same('commit '+k,strip(o),strip(nw));same('state '+k,so,sn);if(nw.status==='ok')revs.push(await base());
 for(const r of [revs.at(-2),revs[rnd(revs.length)]].filter(Boolean)){const age=revs.length-1-revs.indexOf(r);if(age>29)continue;
  t=performance.now();const a=(await q('select old_she_v24_roster_read_delta_v2($1::timestamptz) r',[r.u]))[0].r;D.old+=performance.now()-t;t=performance.now();const d=(await q('select she_v24_roster_read_delta_v2($1::timestamptz) r',[r.u]))[0].r;D.new+=performance.now()-t;same('delta '+k,a,d);}
 if(k%6===0){const r=revs[rnd(revs.length)];same('v1 '+k,(await q("select old_she_v24_read_store_delta('main_v1_roster_master',$1::timestamptz) r",[r.u]))[0].r,(await q("select she_v24_read_store_delta('main_v1_roster_master',$1::timestamptz) r",[r.u]))[0].r);
  for(const m of ['2026-12','2026-11','2026-01']){const a=(await q('select old_she_v24_statistics($1,$2) r',[actor,m]))[0].r;for(const x of [1,2])same('stat '+m+x+' '+k,a,(await q('select she_v24_statistics($1,$2) r',[actor,m]))[0].r);}}
}
// A base older than 30 saves: old gives nothing, new gives changes that rebuild the exact current roster.
const r0=revs[0],d=(await q('select she_v24_roster_read_delta_v2($1::timestamptz) r',[r0.u]))[0].r;
if(revs.length>32){same('old base old fn',(await q('select old_she_v24_roster_read_delta_v2($1::timestamptz) r',[r0.u]))[0].r,null);
 const was=(await q('select she_v24_internal.roster_items_at($1::timestamptz) r',[r0.u]))[0].r,m=new Map(was.map(x=>[x.uid,x]));for(const o of d.ops)o.kind==='delete'?m.delete(o.uid):m.set(o.uid,o.item);
 const now=(await q('select public.she_v24_roster_items() r'))[0].r;same('old base rebuild',(d.order?d.order.map(u=>m.get(u)):[...m.values()]),now);}
// Bulk change
const b=revs.at(-1),five=(await q('select uid,item from she_v24_roster_workers limit 5000')).map(x=>({kind:'replace',uid:x.uid,item:{...x.item,process:'bulk'}}));
const batch=crypto.randomUUID();
for(let p=0;p<5;p++)await q("insert into she_v24_roster_delta_parts(actor_id,batch_id,session_hash,expected_at,part_index,part_count,ops,op_bytes,op_count,expires_at) values($1,$2,$3,$4::timestamptz,$5,5,$6::jsonb,1000,1000,now()+interval '5 min')",[actor,batch,ses,b.u,p,JSON.stringify(five.slice(p*1000,p*1000+1000))]);
const br=await q('select she_v24_roster_commit_v2($1,$2,$3::timestamptz,$4::jsonb,$5::jsonb,null,null,$6,$7::uuid) r',[actor,ses,b.u,JSON.stringify(b.documents),JSON.stringify(b.users),b.n,batch]);
if(br[0].r.status!=='ok')console.log('bulk',br[0].r,b,bad);let t=performance.now();const nb=(await q('select she_v24_roster_read_delta_v2($1::timestamptz) r',[b.u]))[0].r,tn=performance.now()-t;t=performance.now();const ob=(await q('select old_she_v24_roster_read_delta_v2($1::timestamptz) r',[b.u]))[0].r,to=performance.now()-t;same('bulk delta',ob,nb);
console.log(JSON.stringify({ok,bad:bad.length,saves:revs.length-1,commitMs:{old:+(T.old/R).toFixed(1),new:+(T.new/R).toFixed(1)},deltaMsTotal:{old:+D.old.toFixed(0),new:+D.new.toFixed(0)},bulkDeltaMs:{old:+to.toFixed(0),new:+tn.toFixed(0),ops:nb?.ops.length}}));for(const x of bad.slice(0,8))console.log(x);await c.end();process.exit(bad.length?1:0);

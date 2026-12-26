// Roster size sweep inside PostgreSQL, old functions beside new ones. node sizes.mjs REPO TEMPLATE_DB  (needs pg on 55432)
import fs from 'node:fs';import crypto from 'node:crypto';import pg from 'pg';
const [,,repo,tpl='n10k']=process.argv;const conn=d=>({host:'127.0.0.1',port:55432,user:'postgres',database:d});
const adm=new pg.Client(conn('postgres'));await adm.connect();const out={};
const med=a=>+a.sort((x,y)=>x-y)[a.length>>1].toFixed(1);
for(const n of [592,1000,5000,10000,20000,50000]){
 await adm.query('drop database if exists sz with (force)');await adm.query('create database sz template '+tpl);
 const c=new pg.Client(conn('sz'));await c.connect();const q=async(s,a)=>(await c.query(s,a)).rows;await c.query('set jit=off');
 const old=f=>fs.readFileSync(repo+'/supabase/rollback/'+f,'utf8').replace(/drop table[^;]*;/g,'').replace(/FUNCTION public\.(she_v24_roster_read_delta_v2|she_v24_roster_commit_v2|she_v24_read_store_delta|she_v24_statistics)\(/g,'FUNCTION public.old_$1(').replace(/public\.she_v24_roster_commit_v2\(p_actor/g,'public.old_she_v24_roster_commit_v2(p_actor');
 await c.query(old('20261226_roster_order_shortcut_rollback.sql'));
 await q("select 1 from pg_proc where proname='old_she_v24_roster_commit_v2'");
 if(!(await q("select count(*)::int n from pg_proc where proname='old_she_v24_roster_commit_v2' and pronargs=9"))[0].n){const d=(await q("select pg_get_functiondef(oid) d from pg_proc where proname='she_v24_roster_commit_v2' and pronargs=9"))[0].d;await c.query(d.replace('FUNCTION public.she_v24_roster_commit_v2','FUNCTION public.old_she_v24_roster_commit_v2'));}
 const have=(await q('select count(*)::int n from she_v24_roster_workers'))[0].n;
 await c.query('alter table she_v24_roster_workers disable trigger user');
 if(n<have)await c.query('delete from she_v24_roster_workers where uid not in (select uid from she_v24_roster_workers order by uid limit $1)',[n]);
 else if(n>have)await c.query(`insert into she_v24_roster_workers select (jsonb_populate_record(w,jsonb_build_object('uid',w.uid||'-x'||g,'item',w.item||jsonb_build_object('uid',w.uid||'-x'||g),'item_md5',md5((w.item||jsonb_build_object('uid',w.uid||'-x'||g))::text)))).* from she_v24_roster_workers w,generate_series(1,$1) g`,[n/have-1]);
 await c.query('alter table she_v24_roster_workers enable trigger user');
 await c.query("update she_v24_roster_revisions set order_uids=(select jsonb_agg(uid order by uid) from she_v24_roster_workers),item_count=(select count(*) from she_v24_roster_workers) where rev=(select max(rev) from she_v24_roster_revisions)");
 await c.query('delete from she_v24_roster_revisions where rev<(select max(rev) from she_v24_roster_revisions)');await c.query('vacuum analyze');
 const time=async(s,a,k=7)=>{const t=[];let r;for(let i=0;i<k+1;i++){const b=performance.now();r=await c.query(s,a);if(i)t.push(performance.now()-b);}return [med(t),r.rows];};
 const V="select id,documents,items,users,updated_at from hanyang_safety_store where id='main_v1_roster_master'";
 const [ro,a]=await time(V),[rn,b]=await time('select she_v24_roster_read_full() r');
 const equal=JSON.stringify(a[0].items)===JSON.stringify(b[0].r.items)&&a[0].items.length===n;
 const actor=(await q("select id from she_v24_accounts where login_id='lab-super'"))[0].id,ses=crypto.randomBytes(32).toString('hex');
 const u=async()=>(await q("select updated_at::text u,documents d,users us from hanyang_safety_store_base where id='main_v1_roster_master'"))[0];
 const res={workers:n,read_old_ms:ro,read_new_ms:rn,read_identical:equal};const uids=a[0].items;
 for(const [name,fn,dl] of [['old','old_she_v24_roster_commit_v2','old_she_v24_roster_read_delta_v2'],['new','she_v24_roster_commit_v2','she_v24_roster_read_delta_v2']]){
  for(const m of [1,100,1000,10000]){if(m>n)continue;const t=[],d=[],st=new Set();
   for(let k=0;k<5;k++){const base=await u(),stale=base;const one=[{kind:'replace',uid:uids[n-1].uid,item:{...uids[n-1],notes:name+k+'z'+m}}];
    const go=(x,ops)=>q(`select ${fn}($1,$2,$3::timestamptz,$4::jsonb,$5::jsonb,$6::jsonb,null,$7,null,true) r`,[actor,ses,x.u,JSON.stringify(x.d),JSON.stringify(x.us),JSON.stringify(ops),n]);
    await go(base,one);const ops=uids.slice(0,m===n?m-1:m).map(i=>({kind:'replace',uid:i.uid,item:{...i,notes:name+k+'m'+m}}));
    let s=performance.now();const r=(await go(stale,ops))[0].r;t.push(performance.now()-s);st.add(r.status);s=performance.now();await q(`select ${dl}($1::timestamptz) r`,[base.u]);d.push(performance.now()-s);}
   res[`${name}_merge_save_${m}_ms`]=med(t);res[`${name}_refresh_${m}_ms`]=med(d);res[`${name}_status_${m}`]=[...st].join();}}
 out[n]=res;console.log(JSON.stringify(res));await c.end();}
await adm.query('drop database if exists sz with (force)');await adm.end();fs.writeFileSync('/opt/lab/work/sizes.json',JSON.stringify(out,null,1));

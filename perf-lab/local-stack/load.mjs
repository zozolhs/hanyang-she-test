// API load test against the isolated stack only (127.0.0.1). node load.mjs TAG BASE DB users,users scenario,scenario [seconds]
import http from 'node:http';import fs from 'node:fs';import {execSync} from 'node:child_process';import {createRequire} from 'node:module';
const pg=createRequire('/opt/lab/')('pg');
const [,,tag,base,dbn,usersArg='1,5,10,25,50,100',scArg='all',secArg='5']=process.argv;const PORT=8543+(+base),SEC=+secArg;
const db=new pg.Client({host:'127.0.0.1',port:55432,user:'postgres',database:dbn});await db.connect();
const agent=new http.Agent({keepAlive:true,maxSockets:400});
const tok=i=>('T'+String(i).padStart(3,'0')+'x').padEnd(43,'A');
let rec=[];
function call(fn,body,i,label){return new Promise(res=>{const t0=performance.now(),b=JSON.stringify(body);let n=0;const parts=[];
 const q=http.request({host:'127.0.0.1',port:PORT,path:'/functions/v1/she-v24-'+fn,method:'POST',agent,headers:{origin:'https://zozolhs.github.io','content-type':'application/json','content-length':Buffer.byteLength(b),'accept-encoding':'identity',...(i===null?{}:{authorization:'Bearer '+tok(i)})}},r=>{r.on('data',d=>{n+=d.length;parts.push(d);});r.on('end',()=>{const ms=performance.now()-t0;let v={};try{v=JSON.parse(Buffer.concat(parts));}catch{}rec.push({l:label||fn+':'+body.action,ms,s:r.statusCode,n});res({s:r.statusCode,v});});});
 q.setTimeout(60000,()=>q.destroy(new Error('timeout')));q.on('error',()=>{rec.push({l:label||fn+':'+body.action,ms:performance.now()-t0,s:0,n:0});res({s:0,v:{}});});q.end(b);});}
const roster=async i=>(await call('store',{action:'store_get',id:'main_v1_roster_master'},i,'roster_full')).v.row;

const ver=new Map();// each client keeps its own last seen version, as the browser does
const at=(i,base)=>{const s=ver.get(i);if(s&&s.b===base)return s;const n={b:base,v:base.updated_at};ver.set(i,n);return n;};
const cond=async(i,base)=>{const s=at(i,base);const r=await call('store',{action:'store_get',id:'main_v1_roster_master',if_updated_at:s.v,if_view:'full',delta_v1:true,delta_v2:true},i,'roster_cond');const u=r.v.updated_at||r.v.delta?.updated_at||r.v.row?.updated_at;if(u)s.v=u;return r;};
const save=(i,base,items,label='roster_save')=>call('store',{action:'roster_delta_commit',id:'main_v1_roster_master',expected_updated_at:at(i,base).v,documents:base.documents,users:base.users,item_count:base.items.length,merge:true,ops:items.map(it=>({kind:'replace',uid:it.uid,item:it}))},i,label);
const acked=new Map();let seq=0,conflicts=0;
async function saveNote(i,base,idx,label){const it={...base.items[idx%base.items.length]};const mark='L'+(++seq)+'u'+i;const t=performance.now();const r=await save(i,base,[{...it,notes:mark}],label);if(r.s===200){const a=acked.get(it.uid)||[];a.push({mark,t,end:performance.now()});acked.set(it.uid,a);const u=r.v.updated_at||r.v.row?.updated_at;if(u)at(i,base).v=u;}else if(r.s===409){conflicts++;await cond(i,base);}return r;}
const SC={
 login_storm:{once:true,run:async i=>{await call('auth',{action:'login',login_id:i===0?'lab-super':'lab-u'+String(i).padStart(3,'0'),password:'LabTest!2026x',presence_v1:true},null,'login');}},
 roster_read:{run:async i=>{await roster(i);}},
 edu_read:{run:async i=>{await Promise.all([call('store',{action:'store_get',id:'main_v1_edu_schedule'},i,'edu_schedule'),call('store',{action:'store_education_roster'},i,'edu_roster')]);}},
 diff_save:{prep:true,run:async(i,c,k)=>{await saveNote(i,c.base,i*97+k%97);}},
 same_edit:{prep:true,run:async(i,c)=>{await saveNote(i,c.base,7,'roster_same_save');}},
 search_save:{prep:true,run:async(i,c,k)=>{await call('community',{action:'list',board:'announcements',search:'점검',category:'',offset:0},i,'community_search');await call('nonconformity-v2',{action:'list',month:'202612',offset:0,search:'안전'},i,'nc_list');if(k%2===0)await saveNote(i,c.base,i*97+k%97);}},
 bulk_and_read:{prep:true,run:async(i,c,k)=>{if(i===2){const b=c.base,batch=crypto.randomUUID(),ops=b.items.slice(0,5000).map(it=>({kind:'replace',uid:it.uid,item:{...it,process:'P'+k}}));const N=Math.ceil(ops.length/1000);for(let p=0;p<N;p++)await call('store',{action:'roster_delta_part',batch_id:batch,expected_updated_at:b.updated_at,part_index:p,part_count:N,ops:ops.slice(p*1000,p*1000+1000)},i,'bulk_part');const r=await call('store',{action:'roster_delta_commit',id:'main_v1_roster_master',expected_updated_at:b.updated_at,documents:b.documents,users:b.users,item_count:b.items.length,merge:true,batch_id:batch},i,'bulk_commit');if(r.s===200)c.base={...b,updated_at:r.v.updated_at};else{c.base=await roster(i);}}else await cond(i,c.base);}},
 edu_confirm:{prep:true,run:async(i,c)=>{if(i%5===2){const s=(await call('store',{action:'store_get',id:'main_v1_edu_schedule'},i,'edu_schedule')).v.row;const e=s?.items.filter(x=>x.kind==='education'&&x.status==='scheduled')[i%7];if(e)await call('store',{action:'store_confirm_education',event_id:e.id,expected_updated_at:s.updated_at,attendance:Object.fromEntries(e.attendeeKeys.map(k=>[k,'attended']))},i,'edu_confirm');}else await cond(i,c.base);}},
 stats_mix:{prep:true,run:async(i,c,k)=>{await call('statistics',{action:k%2?'home':'monthly',month:'2026-12'},i,k%2?'stat_home':'stat_monthly');await cond(i,c.base);}},
 perm_change:{prep:true,run:async(i,c,k)=>{if(i===2&&k%3===0){const id=c.ids['lab-u003'];await db.query("update she_v24_accounts set permissions=jsonb_set(permissions,'{roster}',$1::jsonb) where id=$2",[k%2?'true':'false',id]);}await cond(i,c.base);}},
 mixed_client:{prep:true,run:async(i,c,k)=>{if(i%2)await cond(i,c.base);else if(k%4===0)await roster(i);else await Promise.all([call('auth',{action:'me'},i,'me'),call('auth',{action:'presence',activity_age_ms:1000},i,'presence')]);}},
 realistic:{prep:true,think:300,run:async(i,c,k)=>{const x=(i*7+k*3)%20;await call('auth',{action:'me'},i,'me');if(x<6)await cond(i,c.base);else if(x<8)await roster(i);else if(x<11)await call('statistics',{action:'home'},i,'stat_home');else if(x<13)await call('store',{action:'store_education_roster'},i,'edu_roster');else if(x<15)await call('community',{action:'list',board:'announcements',search:'',category:'',offset:0},i,'community_list');else if(x<17)await call('extension-v2',{action:'health_flags'},i,'health_flags');else await saveNote(i,c.base,i*97+k%97);}}
};
// journey_STEP: replays the requests a browser made for that step (journey.mjs). JOURNEY=file, all of a step's requests at once, as the page sends them.
if(process.env.JOURNEY){const J=JSON.parse(fs.readFileSync(process.env.JOURNEY)).reqs;const vary=(o,i,k)=>{const b=structuredClone(o);const w=['김','이','박','최','정','강'][(i+k)%6];(function f(x){if(x&&typeof x==='object')for(const y in x)if(x[y]==='김')x[y]=w;else f(x[y]);})(b);return b;};
 for(const [n,list] of Object.entries(J)){const l=list.filter(([f,b])=>!/commit|save|confirm|login|logout/.test(b.action||''));SC['journey_'+n]={run:async(i,c,k)=>{await Promise.all(l.map(([f,b])=>call(f,vary(b,i,k),i)));}};}}
const cpu=()=>{const o=execSync("cat /proc/[0-9]*/stat 2>/dev/null | awk '{c=$2; if(c ~ /postgres|postgrest|deno/){k=(c~/postgrest/)?\"rest\":(c~/deno/)?\"edge\":\"db\"; a[k]+=$14+$15; r[k]+=$24}} END{for(k in a)print k,a[k],r[k]}'",{shell:'/bin/bash'}).toString();return Object.fromEntries(o.trim().split('\n').map(l=>{const[a,b,c]=l.split(' ');return[a,[+b/100,+c*4/1024]];}));};
const p=(a,q)=>a.length?+a[Math.min(a.length-1,Math.floor(q*a.length))].toFixed(1):null;
const f='/opt/lab/work/load-'+tag+'.json';const out=fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):{};
const ids=Object.fromEntries((await db.query('select login_id,id from she_v24_accounts')).rows.map(r=>[r.login_id,r.id]));
for(const sc of scArg==='all'?Object.keys(SC):scArg.split(',')){const S=SC[sc];
 for(const U of usersArg.split(',').map(Number)){
  await db.query('select extensions.pg_stat_statements_reset()').catch(()=>{});await db.query("delete from she_v24_auth_rate_limits").catch(()=>{});
  const ctx={ids};acked.clear();conflicts=0;if(S.prep)ctx.base=await roster(2);const n0=+(await db.query('select count(*) c from she_v24_roster_workers')).rows[0].c;
  const us=Array.from({length:U},(_,k)=>k+2);
  if(!S.once)await Promise.all(us.slice(0,8).map(i=>S.run(i,ctx,0)));// warm-up, not counted
  rec=[];const c0=cpu(),t0=performance.now(),end=t0+SEC*1000;let conn=0,wait=0;const samp=setInterval(async()=>{try{const r=(await db.query("select count(*) filter (where state='active') a,count(*) filter (where wait_event_type='Lock') w from pg_stat_activity where datname=$1 and pid<>pg_backend_pid()",[dbn])).rows[0];conn=Math.max(conn,+r.a);wait=Math.max(wait,+r.w);}catch{}},150);
  await Promise.all(us.map(async i=>{let k=1;do{await S.run(i,ctx,k++);if(S.think)await new Promise(r=>setTimeout(r,S.think*(.5+Math.random())));}while(!S.once&&performance.now()<end);}));
  clearInterval(samp);const dt=(performance.now()-t0)/1000,c1=cpu();
  const st=(await db.query("select round(sum(total_exec_time)) t, sum(calls) c, sum(temp_blks_written) tw, sum(wal_bytes) w from extensions.pg_stat_statements s join pg_database d on d.oid=s.dbid where d.datname=$1",[dbn])).rows[0];
  if(sc==='perm_change')await db.query("update she_v24_accounts set permissions=jsonb_set(permissions,'{roster}','true') where login_id='lab-u003'");
  // integrity: every worker still there, and for each saved worker the stored value is one of the acknowledged saves that no other acknowledged save strictly followed
  const n1=+(await db.query('select count(*) c from she_v24_roster_workers')).rows[0].c;let lost=0,checked=0;
  for(const [uid,a] of acked){checked++;const v=(await db.query("select item->>'notes' n from she_v24_roster_workers where uid=$1",[uid])).rows[0]?.n;const m=a.find(x=>x.mark===v);if(!m||a.some(x=>x.t>m.end))lost++;}
  const by={};for(const r of rec)(by[r.l]??=[]).push(r);const all=rec.map(r=>r.ms).sort((x,y)=>x-y);const err=rec.filter(r=>r.s===0||r.s>=500).length;
  const row={users:U,sec:+dt.toFixed(1),calls:rec.length,rps:+(rec.length/dt).toFixed(1),avg:+(all.reduce((x,y)=>x+y,0)/all.length).toFixed(1),p50:p(all,.5),p90:p(all,.9),p95:p(all,.95),p99:p(all,.99),max:p(all,1),err,conflict409:rec.filter(r=>r.s===409).length,s403:rec.filter(r=>r.s===403).length,mb:+(rec.reduce((x,y)=>x+y.n,0)/1048576).toFixed(1),cpu:Object.fromEntries(Object.keys(c1).map(k=>[k,+((c1[k][0]-c0[k][0])/dt*100).toFixed(0)])),rssMB:Object.fromEntries(Object.keys(c1).map(k=>[k,Math.round(c1[k][1])])),dbMs:+st.t,dbCalls:+st.c,tempBlk:+st.tw,walMB:+(st.w/1048576).toFixed(1),maxActive:conn,maxLockWait:wait,integrity:{workersBefore:n0,workersAfter:n1,savedWorkers:checked,ackedSaves:[...acked.values()].reduce((x,y)=>x+y.length,0),lost},by:Object.fromEntries(Object.entries(by).map(([l,a])=>{const m=a.map(r=>r.ms).sort((x,y)=>x-y);return[l,{n:a.length,p50:p(m,.5),p95:p(m,.95),err:a.filter(r=>r.s===0||r.s>=500).length,...(l==='roster_cond'?{full:a.filter(r=>r.n>200000).length}:{})}];}))};
  (out[sc]??={})[U]=row;fs.writeFileSync(f,JSON.stringify(out,null,1));
  console.log(sc.padEnd(14),String(U).padStart(3),'rps',row.rps,'p50',row.p50,'p95',row.p95,'p99',row.p99,'err',err,'409',row.conflict409,'403',row.s403,'mb',row.mb,'cpu',JSON.stringify(row.cpu),'db',row.dbMs,'act',conn,'lk',wait,'lost',lost+'/'+checked,n0===n1?'':'COUNT!',JSON.stringify(Object.fromEntries(Object.entries(row.by).map(([a,b])=>[a,[b.n,b.p50,b.p95]]))));
 }}
await db.end();process.exit(0);

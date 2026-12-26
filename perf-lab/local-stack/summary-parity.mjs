// Old vs new main-screen summary and monthly statistics over random education values. node summary-parity.mjs DB REPO [rounds]
import pg from 'pg';import fs from 'node:fs';
const [db,repo,R='8']=process.argv.slice(2);const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:db});await c.connect();const rd=f=>fs.readFileSync(repo+'/supabase/'+f,'utf8');
await c.query(rd('rollback/20261226_home_summary_narrow_rollback.sql').replace('FUNCTION public.she_v24_home_summary(','FUNCTION public.old_home('));
await c.query(rd('rollback/20261226_statistics_cache_rollback.sql').replace('FUNCTION public.she_v24_statistics(','FUNCTION public.old_stat(').replace(/drop table[^;]*;/,''));
for(const f of ['home_summary_narrow','statistics_cache','roster_read_full'])await c.query(rd('migrations/20261226_'+f+'.sql'));
const a=(await c.query("select id from she_v24_accounts where login_id='lab-super'")).rows[0].id;let ok=0,soon=0;const bad=[];
const vals=`(array['',' ','8h (2026-10-15)','2026-10-30 4h','2026-10-31 4h','2026-11-01 7.5h',' 2026-10-28 2h ','2026-10-27  8 h','2026-10-26 4H','2026-02-30 4h','2026-13-01 1h','x2026-10-28 4h','(2026-10-28)','2026-10-28','4h','10h','2026-10-29 0h','2026-10-29 4hours','20261028 4h','2026-12-31 4h','2026-10-28 4h/2026-10-29 8h'])[1+floor(random()*21)::int]`;
for(let k=0;k<+R;k++){await c.query('begin');
 await c.query(`update she_v24_roster_workers set item=item||jsonb_build_object('eduCommon',${vals},'edu13ho',${vals},'edu38ho',${vals},'edu4ho',${vals},'edu35ho',${vals},'eduClosed',${vals},'edu2ho',${vals},'eduCrane',${vals},'job',(array['용접공','용'||chr(160)||'접 공','용'||chr(8203)||'접공','배관공',''])[1+floor(random()*5)::int],'company',(array['A사','B사 ','','한양이엔지'])[1+floor(random()*4)::int],'resignDate',case when random()<.2 then '2026-12-03' else '' end)`);
 if(k%2)await c.query("update she_v24_roster_workers set item=item-'eduCommon'-'job'-'company' where random()<.3");
 const q=async(s)=>(await c.query(s,[a])).rows[0].r;await c.query('delete from she_v24_home_summary_cache');const o=await q('select old_home($1) r');await c.query('delete from she_v24_home_summary_cache');const n=await q('select she_v24_home_summary($1) r');soon+=n.education.expiring_count;
 JSON.stringify(o)===JSON.stringify(n)?ok++:bad.push([JSON.stringify(o),JSON.stringify(n)]);
 await c.query('delete from she_v24_statistics_cache');const so=await q("select old_stat($1,'2026-12') r");for(const x of [1,2]){const sn=await q("select she_v24_statistics($1,'2026-12') r");JSON.stringify(so)===JSON.stringify(sn)?ok++:bad.push(['stat',JSON.stringify(so).slice(0,300),JSON.stringify(sn).slice(0,300)]);}
 const [{r}]=(await c.query("select (she_v24_roster_read_full()->'items')::jsonb=public.she_v24_roster_items() r")).rows;r?ok++:bad.push('full');
 await c.query('rollback');}
console.log(JSON.stringify({ok,bad:bad.length,expiringSeen:soon}));for(const b of bad.slice(0,3))console.log(b);await c.end();process.exit(bad.length?1:0);

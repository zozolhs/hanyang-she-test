import crypto from 'node:crypto';import pg from 'pg';
const [,,db,n]=process.argv;const c=new pg.Client({host:'127.0.0.1',port:55432,user:'postgres',database:db});await c.connect();
const salt='00112233445566778899aabbccddeeff';const h=crypto.pbkdf2Sync('LabTest!2026x',Buffer.from(salt,'hex'),310000,32,'sha256').toString('hex');
const all=Object.fromEntries((await c.query(`select permissions p from public.she_v24_accounts limit 1`)).rows[0]?Object.entries({}):[]);
const perms=JSON.stringify(Object.fromEntries(['safety','roster','education','health'].flatMap(m=>[[m,true],[m+'_write',true]])));
for(let i=0;i<+n;i++){const id=i===0?'lab-super':i===1?'lab-worker':'lab-u'+String(i).padStart(3,'0');
 await c.query(`insert into public.she_v24_accounts(login_id,display_name,department,pwd_salt,pwd_hash,pwd_iterations,role,status,permissions) values($1,$2,'시험',$3,$4,310000,$5,'approved',$6) on conflict do nothing`,[id,'시험'+i,salt,h,i===0?'super_admin':i===1?'worker':'admin',i===1?JSON.stringify(Object.fromEntries(['safety','roster','education','health'].flatMap(m=>[[m,false],[m+'_write',false]]))):perms]);
 // pre-issued session for load tests: token = 43 chars deterministic
 const tok=('T'+String(i).padStart(3,'0')+'x').padEnd(43,'A');const hs=crypto.createHash('sha256').update(tok).digest('hex');
 if(i>1)await c.query(`insert into public.she_v24_sessions(account_id,refresh_hash,expires_at,last_activity_at) select id,$2,now()+interval '7 days',now() from public.she_v24_accounts where login_id=$1`,[id,hs]);}
await c.end();

// 구글 드라이브 백업 전체 과정 (가상 데이터, 버리는 PostgreSQL):
//   DB 스냅샷 -> 실제 Edge Function(Deno) -> 실제 Apps Script(drive-backup.gs, 구글 서비스만 흉내) -> 가짜 드라이브
//   -> 복원 도구 -> 새 DB -> 모든 표 대조. 권한, 실패, 보관 기간도 확인한다.
// 먼저 qa/roster-split-lab.sh 로 시험 DB를 만든다. 필요: PGHOST/PGPORT/PGUSER, DENO, POSTGREST 실행 파일 경로.
import assert from 'node:assert/strict';
import {spawn, spawnSync, execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {Worker} from 'node:worker_threads';
import '../drive-backup-core.js';
const Core = globalThis.EHSDriveBackup, env = process.env;
env.PGHOST ??= '/tmp'; env.PGPORT ??= '55432'; env.PGUSER ??= 'postgres';
assert.ok(/^\/|^127\.0\.0\.1$|^localhost$/.test(env.PGHOST), 'local databases only');
const LAB = env.LAB_DB || 'roster_split_lab', SRC = LAB + '_backup_src', NEW = LAB + '_backup_new', T = fs.mkdtempSync(path.join(os.tmpdir(), 'ehs-backup-'));
const psql = (db, q, args = []) => execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db, ...args, ...(q ? ['-c', q] : [])], {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe']}).trim();
const kids = [], P = {rest: 3900, gw: 3901, fn: 3902};
const stop = () => { for (const k of kids) k.kill('SIGKILL'); for (const d of [SRC, NEW]) spawnSync('dropdb', ['--if-exists', '-f', d]); fs.rmSync(T, {recursive: true, force: true}); };
process.on('exit', stop);

for (const d of [SRC, NEW]) execFileSync('dropdb', ['--if-exists', '-f', d], {stdio: 'ignore'});
execFileSync('createdb', ['-T', LAB, SRC]);
const actor = psql(SRC, "select id from she_v24_accounts where login_id='lab-super'");
// 까다로운 값: 줄바꿈, 탭, 역슬래시, 따옴표, 이모지, 큰 숫자, 마이크로초 시각, bytea.
psql(SRC, `alter table storage.objects add if not exists metadata jsonb, add if not exists updated_at timestamptz default now(), add if not exists version text;
 insert into storage.buckets(id,name) values('she-theme-private','she-theme-private') on conflict do nothing;
 insert into cron.job(jobname,schedule,command) values('lab','* * * * *','select 1');
 create table public.she_v24_backup_probe(id bigint generated always as identity primary key,v text,j jsonb,b bytea,n numeric,ts timestamptz,d date,a text[],g text generated always as (upper(v)) stored);
 alter table public.she_v24_backup_probe enable row level security;
 insert into public.she_v24_backup_probe(v,j,b,n,ts,d,a) values(E'줄\\n바꿈\\t탭\\\\역슬래시 "따옴표" \\r 😀',E'{"a\\\\nb":"c\\\\\\\\d","t":"x\\\\ty","n":12345678901234567890.123456789}',decode('00ff0a0d5c09','hex'),12345678901234567890.1234567890,'2026-12-29 03:04:05.678901+09','2026-12-29',array['가,나',null,'"x"']),(null,null,null,'NaN','infinity',null,'{}');
 insert into public.she_v24_store_history(store_id,actor_id,previous_row,created_at) values('lab-new','${actor}','{"x":1}',now()),('lab-old','${actor}','{"x":1}',now()-interval '5 days');`);
const objects = {};
for (const [name, size] of [['photos/a/한글 사진.jpg', 50000], ['forms/x.pptx', 300000], ['photos/b/zero.jpg', 1]]) {
  const id = crypto.randomUUID(); objects[name] = {id, data: crypto.randomBytes(size)};
  psql(SRC, `insert into storage.objects(id,bucket_id,name,metadata,version) values('${id}','she-theme-private','${name}','{"size":${size},"mimetype":"image/jpeg"}','v1')`);
}
psql(SRC, null, ['-1', '-f', 'supabase/migrations/20261229_drive_backup.sql']);
const schema = d => execFileSync('sh', ['-c', `pg_dump -s -d ${d} | grep -vE '^(--|\\\\|SET |$)' | md5sum`], {encoding: 'utf8'});
{ // 되돌리기와 재적용
  psql(SRC, null, ['-1', '-f', 'supabase/rollback/20261229_drive_backup_rollback.sql']);
  assert.equal(psql(SRC, "select count(*) from pg_namespace where nspname='she_backup_private'"), '0');
  const before = schema(SRC); psql(SRC, null, ['-1', '-f', 'supabase/migrations/20261229_drive_backup.sql']); assert.notEqual(schema(SRC), before);
  psql(SRC, null, ['-1', '-f', 'supabase/rollback/20261229_drive_backup_rollback.sql']); assert.equal(schema(SRC), before, 'rollback is exact');
  psql(SRC, null, ['-1', '-f', 'supabase/migrations/20261229_drive_backup.sql']);
  psql(SRC, null, ['-1', '-f', 'supabase/migrations/20261229_drive_backup_safe_delete.sql']);
  // 운영 API 연결(safeupdate)은 조건 없는 DELETE와 UPDATE를 거부한다. 시험 DB에는 없으므로 함수 글로 확인한다.
  for (const st of psql(SRC, "select string_agg(prosrc,';') from pg_proc where proname like 'she_backup%'").split(';')) if (/\b(delete\s+from|update\s+\S+\s+set)\b/i.test(st)) assert.match(st, /\bwhere\b/i, 'safeupdate would refuse: ' + st);
}
execFileSync('createdb', ['-T', SRC, NEW]); // 구조가 같은 새 DB. 아래에서 내용을 모두 지운다.

// --- 서버
fs.writeFileSync(T + '/rest.conf', `db-uri="postgres://authenticator:${env.PGPASSWORD || 'x'}@${env.PGHOST.startsWith('/') ? '127.0.0.1' : env.PGHOST}:${env.PGPORT}/${SRC}"\ndb-schemas="public"\ndb-anon-role="service_role"\nserver-port=${P.rest}\nserver-host="127.0.0.1"\n`);
psql('postgres', "alter role authenticator login password '" + (env.PGPASSWORD || 'x') + "'; grant service_role to authenticator; alter role authenticator set statement_timeout='8s'");
const log = fs.openSync(T + '/log', 'a'), start = (c, a, e = {}) => { const k = spawn(c, a, {stdio: ['ignore', log, log], env: {...env, ...e}}); kids.push(k); return k; };
start(env.POSTGREST || '/opt/lab/postgrest', [T + '/rest.conf']);
// 게이트웨이 흉내는 따로 띄운 스레드에서 돈다(아래 Apps Script 호출이 동기식이라 이 스레드를 막기 때문).
const setState = o => fs.writeFileSync(T + '/state.json', JSON.stringify(Object.assign(state, o))), state = {actor: null, failStorage: false};
fs.mkdirSync(T + '/obj'); for (const o of Object.values(objects)) fs.writeFileSync(T + '/obj/' + o.id, o.data);
fs.writeFileSync(T + '/names.json', JSON.stringify(Object.fromEntries(Object.entries(objects).map(([n, o]) => [n, o.id])))); setState({});
new Worker(`const http=require('http'),fs=require('fs'),{T,P}=require('worker_threads').workerData,names=JSON.parse(fs.readFileSync(T+'/names.json'));
 http.createServer((q,r)=>{const u=decodeURIComponent(q.url),st=JSON.parse(fs.readFileSync(T+'/state.json'));
  if(u.startsWith('/storage/v1/object/')){const id=names[u.replace(/^\\/storage\\/v1\\/object\\/(authenticated\\/)?she-theme-private\\//,'').split('?')[0]];if(!id||st.failStorage){r.writeHead(id?500:404);return r.end('{}');}return r.end(fs.readFileSync(T+'/obj/'+id));}
  // 로그인 확인은 기존 공용 코드의 몫이라 여기서는 역할만 바꿔 가며 흉내 낸다.
  if(u.startsWith('/rest/v1/rpc/she_v24_gateway_auth_net')){q.resume();r.setHeader('content-type','application/json');return r.end(JSON.stringify(st.actor?{code:200,account:st.actor}:{code:401}));}
  const h={...q.headers};delete h.authorization;delete h.apikey;
  const f=http.request({host:'127.0.0.1',port:P.rest,path:q.url.replace('/rest/v1',''),method:q.method,headers:h},x=>{r.writeHead(x.statusCode,x.headers);x.pipe(r);});f.on('error',()=>{r.writeHead(502);r.end('{}');});q.pipe(f);
 }).listen(P.gw,'127.0.0.1');`, {eval: true, workerData: {T, P}}).unref();
start(env.DENO || '/opt/lab/node_modules/.bin/deno', ['run', '-A', '--no-check', '--no-config', '--node-modules-dir=none', '--no-lock', 'supabase/functions/she-v24-backup/index.ts'], {DENO_SERVE_ADDRESS: 'tcp:127.0.0.1:' + P.fn, SUPABASE_URL: 'http://127.0.0.1:' + P.gw, SUPABASE_SERVICE_ROLE_KEY: 'lab', NO_PROXY: '127.0.0.1,localhost'});
const FN = `http://127.0.0.1:${P.fn}/`, ORIGIN = 'https://zozolhs.github.io', LOGIN = 'Bearer ' + 'A'.repeat(43);
const call = (body, h = {}) => fetch(FN, {method: 'POST', headers: {'content-type': 'application/json', ...h}, body: JSON.stringify(body)});
for (let i = 0; ; i++) { try { await fetch(FN); await fetch(`http://127.0.0.1:${P.rest}/`); break; } catch { if (i > 240) { console.error(fs.readFileSync(T + '/log', 'utf8')); throw Error('server did not start'); } await new Promise(r => setTimeout(r, 250)); } }

// --- 연결 만들기: 최고관리자만
const keys = await Core.createKeys(), admin = b => call(b, {Origin: ORIGIN, Authorization: LOGIN});
assert.equal((await admin({action: 'status'})).status, 401);
for (const role of ['admin', 'viewer_admin', 'worker']) { setState({actor: {id: actor, role, status: 'approved'}}); assert.equal((await call({action: 'create', public_key: keys.publicKey}, {Origin: ORIGIN, Authorization: 'Bearer ' + role[0].repeat(43)})).status, 403, role); }
setState({actor: {id: actor, role: 'super_admin', status: 'approved'}});
const sup = b => call(b, {Origin: ORIGIN, Authorization: 'Bearer ' + 'S'.repeat(43)});
assert.equal((await sup({action: 'create', public_key: 'AAAA'})).status, 400);
assert.equal((await call({action: 'status'}, {Origin: 'https://evil.example', Authorization: LOGIN})).status, 403);
const made = await (await sup({action: 'create', public_key: keys.publicKey})).json(), KEY = made.key;
assert.match(KEY, /^ehsb_[0-9a-f]{64}$/); assert.equal(psql(SRC, `select count(*) from she_backup_private.links where key_hash like '%${KEY.slice(5, 30)}%'`), '0', 'key itself is not stored');
assert.equal((await call({action: 'start'}, {Authorization: 'Bearer ehsb_' + '0'.repeat(64)})).status, 401);
assert.equal((await call({action: 'start'}, {Origin: ORIGIN, Authorization: 'Bearer ' + KEY})).status, 401, 'key does not work from a browser');
for (const role of ['anon', 'authenticated']) for (const fn of ['she_backup_run(text,text,jsonb)', 'she_backup_admin(uuid,text,jsonb)']) assert.equal(psql(SRC, `select has_function_privilege('${role}','public.${fn}','execute')`), 'f');
assert.equal(psql(SRC, "select has_schema_privilege('service_role','she_backup_private','usage')"), 'f');

// --- 구글 흉내
let clock = Date.parse('2026-12-29T19:30:00Z'), seq = 0, shared = false, breakCall = null; const mails = [], alerts = [], triggers = [], rows = [];
class File { constructor(b, p) { this.id = 'f' + ++seq; this.b = b.data; this.name = b.name; this.p = p; this.t = false; this.d = ''; } getId() { return this.id; } getName() { return this.name; } setName(n) { this.name = n; return this; } getSize() { return this.b.length; } setTrashed(t) { this.t = t; return this; } isTrashed() { return this.t; } getDescription() { return this.d || null; } setDescription(d) { this.d = d; return this; } }
const folders = {}, iter = a => { let i = 0; return {hasNext: () => i < a.length, next: () => a[i++]}; };
class Folder { constructor(n) { this.id = 'd' + ++seq; this.name = n; this.f = []; folders[this.id] = this; } getId() { return this.id; } isTrashed() { return false; } createFolder(n) { return new Folder(n); } createFile(b) { const f = new File(b, this); this.f.push(f); return f; } getFiles() { return iter(this.f.filter(f => !f.t)); } getSharingAccess() { return shared ? 'LINK' : 'PRIVATE'; } getEditors() { return []; } getViewers() { return []; } }
const blob = (data, name) => ({data, name, getBytes: () => data, setName(n) { this.name = n; return this; }});
// Apps Script(자바)처럼 크기를 뒤에 적는 압축 파일을 만든다.
const ZIP = `import sys,struct,zipfile
class W:
 def write(s,b): return sys.stdout.buffer.write(b)
 def flush(s): pass
d=sys.stdin.buffer.read();p=0
with zipfile.ZipFile(W(),'w',zipfile.ZIP_DEFLATED) as z:
 while p<len(d):
  n,m=struct.unpack_from('<II',d,p);p+=8;z.writestr(d[p:p+n].decode(),d[p+n:p+n+m]);p+=n+m`;
function zip(list) {
  const r = spawnSync('python3', ['-c', ZIP], {input: Buffer.concat(list.flatMap(({name, data}) => { const n = Buffer.from(name), h = Buffer.alloc(8); h.writeUInt32LE(n.length, 0); h.writeUInt32LE(data.length, 4); return [h, n, data]; })), maxBuffer: 1 << 28});
  assert.equal(r.status, 0, String(r.stderr)); return r.stdout;
}
const store = {}, props = {getProperty: k => store[k] ?? null, setProperty: (k, v) => void (store[k] = v), deleteProperty: k => void delete store[k]};
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
const seoul = (d, f) => { const s = new Date(+d + 9 * 3600000).toISOString(); return f.replace('yyyy-MM-dd', s.slice(0, 10)).replace('HHmm', s.slice(11, 16).replace(':', '')).replace('HH:mm', s.slice(11, 16)); };
const sheet = {getLastRow: () => rows.length, appendRow: r => rows.push(r), setFrozenRows() {}, setColumnWidth() {}, insertRowAfter: () => rows.splice(1, 0, []), getRange: () => ({setValues(v) { rows[1] = v[0]; return this; }, setFontWeight() { return this; }, setFontColor() { return this; }}), deleteRows() {}};
const book = {getId: () => 'book', getSheetByName: () => sheet, getUrl: () => 'https://sheet'}, rootFolder = new Folder('root');
const g = vm.createContext({Date: FakeDate, JSON, Math, Number, String, Object, Error, console,
  SpreadsheetApp: {getUi: () => ({ButtonSet: {OK_CANCEL: 1}, Button: {OK: 'ok'}, prompt: () => ({getSelectedButton: () => 'ok', getResponseText: () => ' ' + g.KEY + ' '}), alert: t => alerts.push(t)}), getActiveSpreadsheet: () => book, openById: () => book},
  PropertiesService: {getUserProperties: () => props}, LockService: {getUserLock: () => ({tryLock: () => true, releaseLock() {}})}, Session: {getEffectiveUser: () => ({getEmail: () => 'me@example.com'})}, MailApp: {sendEmail: (...a) => mails.push(a)},
  Utilities: {sleep() {}, formatDate: (d, z, f) => seoul(d, f), zip: (l, n) => blob(zip(l), n)}, DriveApp: {Access: {PRIVATE: 'PRIVATE'}, getRootFolder: () => rootFolder, getFolderById: id => folders[id]},
  ScriptApp: {getProjectTriggers: () => [...triggers], deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: n => { const t = {getHandlerFunction: () => n}, c = {timeBased: () => c, everyDays: () => c, atHour: () => c, inTimezone: () => c, after: () => c, create: () => triggers.push(t)}; return c; }},
  UrlFetchApp: {fetch: (u, o) => { assert.equal(u, 'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-backup'); const why = breakCall?.(JSON.parse(o.payload)); if (why) return {getResponseCode: () => why, getContentText: () => '{"error":"시험 장애"}'};
    const r = spawnSync('curl', ['-s', '--noproxy', '*', '-w', '%{http_code}', '-o', T + '/body', '-X', 'POST', '-H', 'content-type: application/json', '-H', 'Authorization: ' + o.headers.Authorization, '--data-binary', o.payload, g.TARGET], {encoding: 'utf8'}), body = fs.readFileSync(T + '/body');
    return {getResponseCode: () => Number(r.stdout), getContentText: () => body.toString(), getBlob: () => blob(body)}; }}});
g.KEY = KEY; g.TARGET = FN; vm.runInContext(fs.readFileSync('drive-backup.gs', 'utf8'), g);

const dbFolder = () => folders[store.BK_DB], files = () => folders[store.BK_FILES], live = f => f.f.filter(x => !x.t), DAY = 86400000;
const content = d => psql(d, null, ['-c', "select format('select %L||%L||count(*)||%L||coalesce(md5(string_agg(md5(t::text),%L order by md5(t::text))),%L) from %I.%I t;',schemaname||'.'||tablename,' ',' ','','-',schemaname,tablename) from pg_tables where schemaname='public' or schemaname like 'she%' and schemaname<>'she_backup_private' order by 1"]).split('\n').map(q => psql(d, q));

// --- 1. 첫 백업
const before = content(SRC), t1 = Date.now(); g.bkStart();
assert.match(alerts.at(-1), /첫 백업을 저장했습니다/, alerts.at(-1)); assert.deepEqual(triggers.map(t => t.getHandlerFunction()), ['bkDaily']);
assert.equal(live(dbFolder()).length, 1); assert.equal(live(files()).length, 3); assert.equal(rows[1][1], '정상');
assert.equal(psql(SRC, 'select count(*) from she_backup_private.chunks'), '0', 'temporary copy is emptied');
const day1 = live(dbFolder())[0];
console.log('백업', Date.now() - t1 + 'ms', alerts.at(-1).split('\n').at(-1));
for (const secret of ['lab-super', '근로자', 'she_v24_roster']) for (const f of [day1, ...live(files())]) assert.ok(!f.b.includes(secret), 'nothing readable in Drive');
const status = await (await sup({action: 'status'})).json(); assert.equal(status.link.last_result.files, 3); assert.equal(status.link.last_result.kept, 1); assert.ok(!JSON.stringify(status).includes('key'));

// --- 2. 열쇠, 손상, 누락 확인
const key = await Core.readKey(Core.keyFile(keys.privateKey, '2026-12-29')), m = await Core.verify([day1.b], key);
assert.ok(!Object.keys(m.tables).some(t => /sessions|throttle|she_backup_private/.test(t))); assert.ok(m.tables['public.she_v24_accounts'] && m.tables['cron.job'] && m.tables['storage.objects'] === 3 && m.tables['public.she_v24_backup_probe'] === 2);
await assert.rejects(Core.verify([day1.b], await Core.readKey(Core.keyFile((await Core.createKeys()).privateKey, 'x'))), /맞는 복구 열쇠가 아닙니다/);
{ const bad = Buffer.from(day1.b); const at = Math.floor(bad.length / 2); bad[at] ^= 1; await assert.rejects(Core.verify([bad], key)); }
const parts = await Core.unzip(day1.b); assert.ok(parts.size >= 2);
await assert.rejects(Core.verify([zip([...parts].filter(([n]) => n !== 'part-0001.ehsb').map(([name, data]) => ({name, data})))], key), /1번이 없습니다/);

// --- 3. 새 DB에 되살리고 모든 표 대조
fs.writeFileSync(T + '/key.txt', '\ufeff' + Core.keyFile(keys.privateKey, '2026-12-29')); fs.writeFileSync(T + '/db.zip', day1.b); fs.mkdirSync(T + '/att'); for (const f of live(files())) fs.writeFileSync(T + '/att/' + f.name, f.b);
const tool = (...a) => execFileSync('node', ['scripts/restore-drive-backup.mjs', '--key', T + '/key.txt', ...a, T + '/db.zip'], {encoding: 'utf8'});
console.log(tool('--out', T + '/out', '--files', T + '/att').trim());
for (const [n, o] of Object.entries(objects)) assert.ok(fs.readFileSync(T + '/out/files/she-theme-private/' + n).equals(o.data), n);
psql(NEW, "set session_replication_role=replica; do $$declare t record;begin for t in select schemaname s,tablename n from pg_tables where schemaname='public' or schemaname like 'she%' loop execute format('delete from %I.%I',t.s,t.n);end loop;end$$");
const t2 = Date.now(); psql(NEW, null, ['-f', T + '/out/restore.sql']); console.log('복원', Date.now() - t2 + 'ms');
const skip = /^public\.(she_v24_(sessions|login_throttle|signup_throttle|roster_delta_parts|safety_import_parts|store_history)) |^she_realtime_private\./, a = before.filter(x => !skip.test(x)), b = content(NEW).filter(x => !skip.test(x));
assert.deepEqual(b, a); console.log('표', a.length + '개 내용이 모두 같음');
assert.equal(psql(NEW, "select count(*) filter(where store_id='lab-new')||' '||count(*) filter(where store_id='lab-old') from she_v24_store_history"), '1 0');
assert.equal(psql(NEW, "insert into she_v24_backup_probe(v) values('next') returning id"), '3', 'identity continues');
const check = psql(NEW, null, ['-f', 'qa/restore-check.sql']); assert.ok(!check.includes('확인 필요'), check);
// 명단만 되살리기: 백업 뒤에 생긴 다른 기록은 남는다.
const roster = ['she_v24_roster_workers', 'she_v24_roster_revisions', 'she_v24_roster_list'];
psql(NEW, "set session_replication_role=replica; delete from she_v24_roster_workers; delete from she_v24_roster_list");
tool('--out', T + '/out2', '--tables', roster.join(',')); psql(NEW, null, ['-f', T + '/out2/restore.sql']);
assert.equal(psql(NEW, "select count(*) from she_v24_backup_probe"), '3'); const only = x => roster.some(r => x.startsWith('public.' + r + ' ')); assert.deepEqual(content(NEW).filter(only), before.filter(only));

// --- 4. 다음 날: 새 첨부만 받고, 지운 첨부는 1년 뒤 휴지통
const gone = Object.keys(objects)[2]; psql(SRC, `delete from storage.objects where id='${objects[gone].id}'`);
set(clock + DAY); g.bkDaily(); assert.match(rows[1][2], /첨부 2개 중 새로 0개/); assert.equal(live(files()).length, 3); assert.equal(live(dbFolder()).length, 2);
set(clock + 366 * DAY); g.bkDaily(); assert.equal(live(files()).length, 2);

// --- 5. 실패: 이전 백업은 그대로, 두 번 더 해 보고 메일
const n0 = live(dbFolder()).length; breakCall = x => x.action === 'part' && x.part === 1 ? 503 : 0; mails.length = 0; psql(SRC, 'update she_backup_private.links set run_count=0');
g.bkDaily(); assert.equal(mails.length, 0); assert.ok(triggers.some(t => t.getHandlerFunction() === 'bkRetry')); g.bkRetry(); g.bkRetry(); assert.equal(mails.length, 1); assert.match(mails[0][2], /업무 기록 저장 단계: 시험 장애/);
assert.equal(live(dbFolder()).length, n0); assert.ok(!triggers.some(t => t.getHandlerFunction() === 'bkRetry')); assert.equal(rows[1][1], '실패');
assert.match((await (await sup({action: 'status'})).json()).link.error, /시험 장애/);
breakCall = null; g.bkNow(); assert.equal((await (await sup({action: 'status'})).json()).link.error_at, null);
shared = true; g.bkNow(); assert.match(alerts.at(-1), /공유되어 있습니다/); shared = false;

// --- 6. 보관 기간: 2년치를 매일 저장했다고 치고
const all = Array.from({length: 730}, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * DAY).toISOString().slice(0, 10)), keep = Object.keys(g.bkKeep_(all, new FakeDate(Date.parse(all.at(-1) + 'T04:00:00+09:00')))).sort();
assert.deepEqual(keep.slice(-31), all.slice(-31)); const monthly = keep.slice(0, -31); assert.ok(monthly.every(d => d.endsWith('-01')) && monthly.length >= 11 && monthly.length <= 12, monthly.join());
assert.deepEqual(Object.keys(g.bkKeep_(all.slice(0, 10), new FakeDate(Date.parse('2026-12-01')))).sort(), all.slice(3, 10), 'an old set is never emptied');

// --- 7. 중지하면 키가 바로 멈춘다
const runs = await call({action: 'start'}, {Authorization: 'Bearer ' + KEY}); assert.equal(runs.status, 200);
assert.equal((await call({action: 'part', run: crypto.randomUUID(), part: 1}, {Authorization: 'Bearer ' + KEY})).status, 409);
psql(SRC, 'update she_backup_private.links set run_count=20'); assert.equal((await call({action: 'start'}, {Authorization: 'Bearer ' + KEY})).status, 429);
assert.equal((await (await sup({action: 'revoke'})).json()).link, null); assert.equal((await call({action: 'start'}, {Authorization: 'Bearer ' + KEY})).status, 401);
assert.equal(psql(SRC, 'select count(*) from she_backup_private.chunks'), '0');
console.log('PASS drive backup lab'); process.exit(0);
function set(t) { clock = t; }

// Google OTP login, end to end: the real she-v24-auth handler (transpiled) on a local PostgreSQL built by
// qa/security-guard-setup.sh, then the real site in Chromium talking to that handler. The numbers are made by
// an independent TOTP implementation (node:crypto), checked against the RFC 6238 vectors.
// Run: PGHOST=/tmp PGPORT=55432 PGUSER=postgres PGDATABASE=sg [SHOT_DIR=dir] node qa/otp-login.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire((process.env.RUNNER_TEMP || '/tmp') + '/ehsqa/package.json');
const ts = req('typescript'), {Pool} = req('pg');
const pool = new Pool({max: 6});
const q = (sql, args = []) => pool.query(sql, args);

// --- supabase-js adapter (same shape as qa/security-guard-edge.mjs) ---
const rpc = (name, args = {}) => {
  const keys = Object.keys(args);
  return q(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(',')}) as r`, keys.map(k => args[k] ?? null))
    .then(r => ({data: r.rows[0].r, error: null}), e => { console.error('RPC', name, e.message); return {data: null, error: e}; });
};
function from(table) {
  const st = {cols: '*', where: [], patch: null, limit: null};
  const run = async single => {
    const vals = [], cond = st.where.map(([c, v]) => v === null ? `${c} is null` : (vals.push(v), `${c} = $${vals.length}`)), w = cond.length ? ' where ' + cond.join(' and ') : '';
    try {
      if (st.patch) { const sets = Object.entries(st.patch).map(([k, v]) => { vals.push(v); return `${k} = $${vals.length}`; }); await q(`update public.${table} set ${sets.join(',')}${w}`, vals); return {data: null, error: null}; }
      const r = await q(`select ${st.cols} from public.${table}${w}${st.limit ? ' limit ' + st.limit : ''}`, vals);
      return {data: single ? r.rows[0] || null : r.rows, error: null};
    } catch (e) { console.error('FROM', table, e.message); return {data: null, error: e}; }
  };
  const b = {select(c) { st.cols = c; return b; }, update(p) { st.patch = p; return b; }, eq(c, v) { st.where.push([c, v]); return b; }, is(c) { st.where.push([c, null]); return b; },
    order: () => b, limit(n) { st.limit = n; return b; }, maybeSingle: () => run(true), single: () => run(true), then: (a, z) => run(false).then(a, z)};
  return b;
}
const realFetch = globalThis.fetch;
globalThis.__mock = {createClient: () => ({rpc, from})};
globalThis.fetch = async (u, i) => String(u).startsWith('http://local') ? {ok: true} : realFetch(u, i);
const env = {SUPABASE_URL: 'http://local', SUPABASE_SERVICE_ROLE_KEY: 'service', SHE_V24_OTP_KEY: crypto.randomBytes(32).toString('hex')};
let handler;
globalThis.Deno = {env: {get: k => env[k]}, serve: h => { handler = h; }};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-'));
const load = (file, out) => {
  const src = fs.readFileSync(file, 'utf8').replace(/import \{ createClient \} from "npm:@supabase\/supabase-js@2";/, 'const { createClient } = globalThis.__mock;').replace('"./otp.ts"', '"./otp.mjs"');
  fs.writeFileSync(path.join(dir, out), ts.transpileModule(src, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText);
  return import(path.join(dir, out));
};
const otp = await load('supabase/functions/she-v24-auth/otp.ts', 'otp.mjs');
await load('supabase/functions/she-v24-auth/index.ts', 'auth.mjs');
const withKey = handler; delete env.SHE_V24_OTP_KEY;
await load('supabase/functions/she-v24-auth/index.ts', 'auth-nokey.mjs');
const noKey = handler;

// --- helpers ---
let skew = 0; const realNow = Date.now.bind(Date); Date.now = () => realNow() + skew;
const nextStep = () => { skew += 30000; }; // a number works once, so each new use moves the server clock one step
const un32 = s => { let bits = ''; for (const c of s) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))); };
function app(secret, at = Date.now()) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = crypto.createHmac('sha1', un32(secret)).update(c).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const wrong = secret => { const ok = [-30000, 0, 30000].map(d => app(secret, Date.now() + d)); return ['000000', '111111', '222222', '333333'].find(c => !ok.includes(c)); };
const call = async (action, body = {}, token, h = withKey) => {
  const r = await h(new Request('https://x/', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'https://zozolhs.github.io', ...(token ? {Authorization: 'Bearer ' + token} : {})}, body: JSON.stringify({action, ...body})}));
  return {status: r.status, ...await r.json()};
};
const O = '00000000-0000-0000-0000-000000000001', A = '00000000-0000-0000-0000-000000000002', W = '00000000-0000-0000-0000-000000000003';
const PW = 'secret-pass-1', SALT = '0123456789abcdef0123456789abcdef', HASH = crypto.pbkdf2Sync(PW, Buffer.from(SALT, 'hex'), 310000, 32, 'sha256').toString('hex');
const clean = async () => { await q(`delete from public.she_v24_otp; delete from public.she_v24_login_throttle; update public.she_v24_sessions set revoked_at=now() where revoked_at is null`);
  await q(`update public.she_v24_accounts set status='approved',locked_until=null,failed_attempts=0,pwd_salt=$1,pwd_hash=$2,pwd_iterations=310000,permissions=permissions||jsonb_build_object('roster_write',id=$3::uuid)`, [SALT, HASH, A]); };
const policy = (e, scope = 'editors', days = 30) => q('update public.she_v24_otp_policy set enabled=$1,scope=$2,trust_days=$3', [e, scope, days]);
const unlock = () => q(`delete from public.she_v24_login_throttle; update public.she_v24_accounts set locked_until=null,failed_attempts=0`);
const free = id => q('update public.she_v24_sessions set revoked_at=now() where revoked_at is null and account_id=$1', [id]);
const login = (id, extra = {}, h) => call('login', {login_id: id, password: PW, ...extra}, null, h);
let n = 0; const ok = (name, v, extra) => { assert.ok(v, name + ' ' + JSON.stringify(extra ?? '')); n++; };
async function enroll(id) { const s = await login(id); nextStep(); const c = await login(id, {otp_code: app(s.secret)}); const r = await login(id, {otp_pass: c.otp_pass}); return {secret: s.secret, codes: c.backup_codes, token: r.token}; }

// 0. crypto
const RFC = otp.toBase32(Buffer.from('12345678901234567890'));
for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [2000000000, '279037']]) { ok('RFC 6238 ' + t, await otp.totp(RFC, Math.floor(t / 30)) === code); ok('test app ' + t, app(RFC, t * 1000) === code); }
const sealed = await otp.sealSecret('k'.repeat(40), O, RFC);
ok('sealed value hides the secret', !sealed.includes(RFC) && await otp.openSecret('k'.repeat(40), O, sealed) === RFC);
await assert.rejects(otp.openSecret('k'.repeat(40), A, sealed)); await assert.rejects(otp.openSecret('x'.repeat(40), O, sealed)); await assert.rejects(otp.sealSecret('', O, RFC));

// 1. off: nothing changes
await clean(); await policy(false);
let r = await login('owner'); ok('off: password alone', r.token && r.otp_enabled === false, r);
r = await login('user1', {}, noKey); ok('off: no key needed', !!r.token, r);
await free(A);
// 2. on, required account, not enrolled
await policy(true);
r = await login('user1', {}, noKey); ok('no key: refused, no session', r.status === 500 && !r.token, r);
ok('wrong password never reveals OTP', (await call('login', {login_id: 'user1', password: 'nope-nope'})).otp === undefined);
r = await login('user2'); ok('worker outside the scope logs in as before', !!r.token, r);
let s = await login('user1'); ok('setup step without a session', s.otp === 'setup' && !s.token && s.uri.includes(s.secret), s);
r = await login('user1', {otp_code: wrong(s.secret)}); ok('setup: wrong number', r.status === 401 && !r.token, r);
r = await login('user1', {otp_code: app(s.secret)}); ok('setup: backup codes, still no session', r.otp === 'codes' && r.backup_codes.length === 8 && !r.token, r);
const codes = r.backup_codes, secret = s.secret;
r = await login('user1', {otp_pass: r.otp_pass}); ok('pass ends the login', !!r.token && !r.otp_device, r); let tA = r.token;
const stored = (await q('select secret_enc from public.she_v24_otp where account_id=$1', [A])).rows[0].secret_enc, hashes = (await q('select code_hash from public.she_v24_otp_backup')).rows.map(x => x.code_hash).join();
ok('secret and codes are not stored in the clear', !stored.includes(secret) && !codes.some(c => hashes.includes(c)));
// 3. next login
await free(A);
ok('number is asked', (await login('user1')).otp === 'code');
r = await login('user1', {otp_code: app(secret)}); ok('used number refused', r.status === 401 && /이미 사용/.test(r.error), r);
ok('made-up pass and device refused', (await login('user1', {otp_pass: 'A'.repeat(43), otp_device: 'B'.repeat(43)})).otp === 'code');
nextStep(); await unlock();
const race = await Promise.all([1, 2, 3].map(() => login('user1', {otp_code: app(secret)})));
ok('same number three times at once: one login', race.filter(x => x.token || x.duplicate_session).length === 1, race);
// 4. duplicate session + remember
nextStep();
r = await login('user1', {otp_code: app(secret), otp_remember: true}); ok('duplicate question carries a pass', r.duplicate_session && r.otp_pass && !r.token, r);
r = await login('user1', {otp_pass: r.otp_pass, otp_remember: true, replace_session_id: r.session_id}); ok('confirmed takeover remembers the device', r.token && r.otp_device, r);
const device = r.otp_device; tA = r.token;
await free(A); r = await login('user1', {otp_device: device}); ok('remembered device skips the number', !!r.token, r);
r = await call('login', {login_id: 'user1', password: 'nope-nope', otp_device: device}); ok('remembered device still needs the password', r.status === 401, r);
await policy(true, 'editors', 0); await free(A); ok('trust period 0 applies at once', (await login('user1', {otp_device: device})).otp === 'code'); await policy(true);
await q(`update public.she_v24_otp_devices set created_at=now()-interval '31 days'`); ok('device expires after 30 days', (await login('user1', {otp_device: device})).otp === 'code');
// 5. backup codes and lockout
await unlock();
r = await login('user1', {otp_backup: codes[0].toLowerCase().replace('-', ' ')}); ok('backup code works', !!r.token, r); tA = r.token;
await free(A); r = await login('user1', {otp_backup: codes[0]}); ok('backup code works once', r.status === 401, r);
await unlock(); for (let i = 0; i < 5; i++) r = await login('user1', {otp_code: wrong(secret)});
ok('5th wrong number', r.status === 401); nextStep(); r = await login('user1', {otp_code: app(secret)}); ok('then locked even with the right number', r.status === 423, r);
await unlock();
// 6. own settings
nextStep(); r = await login('user1', {otp_code: app(secret)}); tA = r.token;
ok('status', (r = await call('otp_status', {}, tA)).enrolled && r.required && r.backup_left === 7, r);
ok('settings need a session', (await call('otp_status')).status === 401);
ok('required account cannot switch off', (await call('otp_disable', {password: PW}, tA)).status === 403);
ok('new codes need the password', (await call('otp_codes', {password: 'nope-nope', otp_code: app(secret)}, tA)).status === 403);
r = await call('otp_begin', {password: PW}, tA); ok('password alone cannot move the OTP', r.status === 400, r);
nextStep(); r = await call('otp_begin', {password: PW, otp_code: app(secret)}, tA); const second = r.secret; ok('new phone starts', !!second && second !== secret, r);
await free(A); nextStep(); r = await login('user1', {otp_code: app(secret)}); ok('old phone works until the new one is confirmed', !!r.token, r); tA = r.token;
r = await call('otp_confirm', {otp_code: app(second)}, tA); ok('new phone confirmed', r.backup_codes?.length === 8, r); const codes2 = r.backup_codes;
await free(A); nextStep(); ok('old phone and old codes are dead', (await login('user1', {otp_code: app(secret)})).status === 401 && (await login('user1', {otp_backup: codes[1]})).status === 401);
await unlock(); r = await login('user1', {otp_backup: codes2[0]}); tA = r.token; ok('new code works', !!tA, r);
// 7. super administrator
ok('admin role cannot manage OTP', (await call('otp_overview', {}, tA)).status === 403 && (await call('otp_reset', {account_id: W}, tA)).status === 403);
await free(O); const own = await enroll('owner');
r = await call('otp_overview', {}, own.token); ok('overview', r.accounts.length === 3 && r.accounts.filter(a => a.editor).length === 2 && r.key_ready && !JSON.stringify(r).includes('v1.'), r);
ok('reset asks for the super administrator’s own number', (await call('otp_reset', {account_id: A}, own.token)).status === 400);
nextStep(); r = await call('otp_reset', {account_id: A, otp_code: app(own.secret)}, own.token); ok('reset', r.accounts.find(a => a.id === A).enrolled_at === null, r);
ok('reset ends the session', (await call('me', {}, tA)).status === 401);
ok('after a reset the login starts from registration', (await login('user1')).otp === 'setup');
ok('policy off asks for the number', (await call('otp_set_policy', {enabled: false, scope: 'editors', trust_days: 30}, own.token)).status === 400);
nextStep(); r = await call('otp_set_policy', {enabled: true, scope: 'optional', trust_days: 7, otp_code: app(own.secret)}, own.token); ok('policy saved', r.scope === 'optional' && r.trust_days === 7, r);
await free(A); r = await login('user1'); ok('optional: not registered, not asked', !!r.token && r.otp_enabled, r); tA = r.token;
r = await call('otp_begin', {password: PW}, tA); r = {...await call('otp_confirm', {otp_code: app(r.secret)}, tA), secret: r.secret}; ok('optional: own registration', r.backup_codes.length === 8, r);
nextStep(); ok('optional: can switch off', (await call('otp_disable', {password: PW, otp_code: app(r.secret)}, tA)).removed);
// 8. password change forgets devices, events, grants
await free(O); nextStep(); r = await login('owner', {otp_code: app(own.secret), otp_remember: true}); ok('device for the owner', !!r.otp_device);
await call('change_password', {old_password: PW, new_password: 'another-long-Passw0rd'}, r.token); ok('password change forgets devices', (await q('select count(*)::int c from public.she_v24_otp_devices')).rows[0].c === 0);
const kinds = (await q(`select distinct event_type t from public.she_v24_security_events where event_type like 'otp%' order by 1`)).rows.map(x => x.t);
assert.deepEqual(kinds, ['otp_backup_used', 'otp_enrolled', 'otp_policy_change', 'otp_removed']); n++;
r = await q(`select count(*)::int c from pg_proc p, unnest(array['anon','authenticated']) r where proname like 'she\\_v24\\_otp\\_%' and has_function_privilege(r,p.oid,'execute')`); ok('browser roles cannot run the functions', r.rows[0].c === 0);
r = await q(`select count(*)::int c from unnest(array['she_v24_otp','she_v24_otp_policy','she_v24_otp_backup','she_v24_otp_devices']) t, unnest(array['anon','authenticated']) r where has_table_privilege(r,'public.'||t,'select')`); ok('browser roles cannot read the tables', r.rows[0].c === 0);
// 운영 API 연결(safeupdate)은 조건 없는 UPDATE와 DELETE를 거부한다. 시험 DB에는 없으므로 함수 글로 확인한다.
r = (await q(`select proname, prosrc from pg_proc where proname like 'she\\_v24\\_otp\\_%'`)).rows.flatMap(x => x.prosrc.split(';').filter(t => /\b(delete\s+from|update\s+public\.\S+.*?\sset)\b/is.test(t) && !/\bwhere\b/i.test(t)).map(() => x.proname));
ok('every update and delete has a condition', r.length === 0, r);
console.log('OTP_EDGE ' + n + ' PASS');

// --- the real pages ---
await clean(); await policy(true);
await q(`update public.she_v24_accounts set display_name=case id when $1::uuid then '홍길동' when $2::uuid then '김안전' else '이현장' end, department='안전팀'`, [O, A]);
const {chromium} = req('playwright-core');
const server = http.createServer((rq, rs) => { const f = decodeURIComponent(new URL(rq.url, 'http://x').pathname.slice(1)); if (f.includes('..') || !fs.existsSync(f) || !fs.statSync(f).isFile()) return rs.writeHead(404).end();
  rs.writeHead(200, {'Content-Type': {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'}[path.extname(f)] || 'application/octet-stream'}); rs.end(fs.readFileSync(f)); });
await new Promise(d => server.listen(0, '127.0.0.1', d)); const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox']});
const shots = process.env.SHOT_DIR, shot = async (p, name) => { if (shots) { await p.waitForTimeout(250); await p.screenshot({path: `${shots}/${name}.png`}); } };
const errors = [];
async function open(opts) {
  const c = await browser.newContext({deviceScaleFactor: shots ? 2 : 1, serviceWorkers: 'block', ...opts});
  await c.route('**/*', async rt => {
    const u = rt.request().url(); if (u.startsWith(base)) return rt.continue();
    const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'};
    if (/functions\/v1\//.test(u) && rt.request().method() === 'OPTIONS') return rt.fulfill({status: 204, headers: cors});
    if (/she-v24-auth/.test(u)) { const h = rt.request().headers(); const z = await withKey(new Request('https://x/', {method: 'POST', headers: {'Content-Type': 'application/json', ...(h.authorization ? {Authorization: h.authorization} : {})}, body: rt.request().postData()})); return rt.fulfill({status: z.status, headers: {...cors, 'Content-Type': 'application/json'}, body: await z.text()}); }
    if (/functions\/v1\//.test(u)) return rt.fulfill({status: 200, headers: {...cors, 'Content-Type': 'application/json'}, body: '{"users":[]}'});
    return rt.abort();
  });
  const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => void d.accept()); await p.goto(base + 'index.html'); return p;
}
const gate = async (p, id) => { await p.fill('#sheGateName', id); await p.fill('#sheGateBirth', PW); await p.click('#sheGateSubmit'); };
const inside = p => p.waitForFunction(() => document.body.classList.contains('she-portal-active') && !document.querySelector('.ehs-otp-back'));
const box = p => p.locator('.ehs-otp-box');
try {
  // PC: registration at the first login
  let p = await open({viewport: {width: 1280, height: 860}});
  await gate(p, 'owner'); await p.locator('svg.ehs-otp-qr').waitFor(); await shot(p, '1-setup-pc');
  { const png = await p.locator('svg.ehs-otp-qr').screenshot(); const px = await p.evaluate(async b => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return [i.width, i.height, [...c.getImageData(0, 0, i.width, i.height).data]]; }, png.toString('base64'));
    const read = req('jsqr')(new Uint8ClampedArray(px[2]), px[0], px[1])?.data; ok('QR on screen reads as the registration address', read?.startsWith('otpauth://totp/') && read.includes('issuer='), read); }
  const key = (await p.locator('.ehs-otp-key code').textContent()).replace(/\s/g, '');
  await p.locator('.ehs-otp-code').fill(wrong(key)); await p.getByRole('button', {name: '등록하고 계속'}).click();
  await p.getByText('번호가 맞지 않습니다').waitFor(); ok('wrong number stays on the same screen and key', (await p.locator('.ehs-otp-key code').textContent()).replace(/\s/g, '') === key);
  await p.locator('.ehs-otp-code').fill(app(key)); await p.locator('.ehs-otp-check input').check(); await p.keyboard.press('Enter');
  await p.locator('.ehs-otp-codes li').first().waitFor(); await shot(p, '2-codes-pc');
  await box(p).getByRole('button', {name: '로그인', exact: true}).click(); await p.getByText('비상 코드를 보관한 뒤').waitFor();
  const backup = await p.locator('.ehs-otp-codes li').allTextContents(); ok('8 codes on screen', backup.length === 8);
  await p.locator('.ehs-otp-check input').check(); await box(p).getByRole('button', {name: '로그인', exact: true}).click(); await inside(p); ok('logged in after registration', true);
  // the same PC does not ask again
  await p.click('#sheLogoutBtn'); await p.waitForFunction(() => !document.getElementById('sheAuthOverlay').classList.contains('hidden')); await gate(p, 'owner'); await inside(p); ok('remembered PC logs in with the password', true);
  // own settings
  await p.click('#sheOtpSettings'); await p.getByText('남은 비상 코드').waitFor(); await shot(p, '4-my-otp'); await box(p).getByRole('button', {name: '닫기'}).click();
  // another PC: number, then duplicate confirmation
  nextStep(); const p2 = await open({viewport: {width: 1280, height: 860}});
  await gate(p2, 'owner'); await p2.locator('.ehs-otp-code').waitFor(); await shot(p2, '3-code-pc');
  await p2.locator('.ehs-otp-code').fill(app(key)); await p2.keyboard.press('Enter'); await inside(p2); ok('other PC: number then takeover', true); await p.context().close();
  // administrator screen
  await p2.evaluate(() => window.SHEIndex.openModule('admin')); await p2.locator('#sheSecureAdmin').waitFor(); await p2.click('#sheSettingsPermission'); await p2.click('#sheOtpAdminButton');
  await p2.locator('#sheOtpAdmin tbody tr').nth(2).waitFor(); ok('admin table', /2명 중 1명 등록/.test(await p2.locator('.ehs-otp-status').textContent()), await p2.locator('.ehs-otp-status').textContent());
  await p2.locator('#sheOtpAdmin').scrollIntoViewIfNeeded(); await shot(p2, '5-admin');
  // phone: registration on the same phone
  const m = await open({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  await gate(m, 'user1'); await m.locator('.ehs-otp-add').waitFor(); await shot(m, '6-setup-phone');
  const href = await m.locator('.ehs-otp-add').getAttribute('href'); ok('phone gets a register button', href.startsWith('otpauth://totp/'));
  ok('phone screen fits', await m.evaluate(() => { const b = document.querySelector('.ehs-otp-box'); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
  const mk = new URL(href).searchParams.get('secret'); await m.locator('.ehs-otp-code').fill(app(mk)); await m.getByRole('button', {name: '등록하고 계속'}).click();
  await m.locator('.ehs-otp-codes li').first().waitFor(); await shot(m, '7-codes-phone'); const mb = await m.locator('.ehs-otp-codes li').allTextContents();
  await m.locator('.ehs-otp-check input').check(); await box(m).getByRole('button', {name: '로그인', exact: true}).click(); await inside(m);
  // super administrator resets that phone; it is asked to register again
  nextStep(); await p2.locator('#sheOtpAdmin').getByRole('button', {name: '새로고침'}).click(); await p2.getByRole('button', {name: 'OTP 초기화'}).click(); await p2.locator('.ehs-otp-code').waitFor(); await shot(p2, '8-reset');
  await p2.locator('.ehs-otp-code').fill(app(key)); await p2.getByRole('button', {name: '확인', exact: true}).click(); await p2.locator('.ehs-otp-back').waitFor({state: 'detached'}); ok('reset from the screen', (await q('select count(*)::int c from public.she_v24_otp where account_id=$1', [A])).rows[0].c === 0);
  // lost phone: backup code on a phone
  await free(O); const m2 = await open({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  await gate(m2, 'owner'); await m2.locator('.ehs-otp-code').waitFor(); await shot(m2, '9-code-phone'); await m2.getByRole('button', {name: /비상 코드 쓰기/}).click(); await m2.locator('.ehs-otp-field input').fill(backup[0]); await box(m2).getByRole('button', {name: '로그인', exact: true}).click(); await inside(m2); ok('backup code from the screen', true);
  // cancel, risk page login, account outside the scope
  const w = await open({viewport: {width: 1280, height: 860}}); await gate(w, 'user1'); await w.getByRole('button', {name: '취소'}).click(); await w.getByText('로그인을 취소했습니다').waitFor(); ok('cancel returns to the login form', await w.locator('.ehs-otp-back').count() === 0);
  await gate(w, 'user2'); await inside(w); ok('worker is not asked', true);
  assert.deepEqual(errors, []);
  console.log('OTP_LOGIN ' + n + ' PASS');
} finally { await browser.close(); server.close(); await pool.end(); }

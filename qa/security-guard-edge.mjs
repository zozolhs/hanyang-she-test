// End-to-end test of the 12~13단계 security guard: the real she-v24-auth handler and the shared
// business gateway (transpiled from TypeScript) run against a local PostgreSQL that has the prod
// schema + supabase/migrations/20261221_security_guard.sql. supabase-js is replaced by a thin
// adapter that calls the same SQL functions; Realtime broadcasts are captured.
// Run: PGPORT=55432 PGHOST=/tmp PGUSER=pgtest node qa/security-guard-edge.mjs
// (needs RUNNER_TEMP/ehsqa with typescript and pg; see package.json qa:deps + pg)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire((process.env.RUNNER_TEMP || '/tmp') + '/ehsqa/package.json');
const ts = req('typescript'), {Pool} = req('pg');
const pool = new Pool({max: 2});
const q = (sql, args = []) => pool.query(sql, args);

// --- supabase-js adapter -----------------------------------------------------------------
function rpcCall(name, args = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(',')}) as r`;
  const vals = keys.map(k => args[k] === undefined ? null : Array.isArray(args[k]) ? args[k] : args[k]);
  return q(sql, vals).then(r => ({data: r.rows[0].r, error: null}), e => { console.error('RPC', name, e.message); return {data: null, error: e}; });
}
function from(table) {
  const st = {table, op: 'select', cols: '*', where: [], patch: null, limit: null};
  const run = async single => {
    const vals = [], cond = st.where.map(([c, op, v]) => { if (op === 'is') return `${c} is null`; vals.push(v); return `${c} = $${vals.length}`; });
    const w = cond.length ? ' where ' + cond.join(' and ') : '';
    try {
      if (st.op === 'update') {
        const sets = Object.entries(st.patch).map(([k, v]) => { vals.push(v); return `${k} = $${vals.length}`; });
        await q(`update public.${table} set ${sets.join(',')}${w}`, vals); return {data: null, error: null};
      }
      const r = await q(`select ${st.cols} from public.${table}${w}${st.limit ? ' limit ' + st.limit : ''}`, vals);
      return {data: single ? (r.rows[0] || null) : r.rows, error: null};
    } catch (e) { console.error('FROM', table, e.message); return {data: null, error: e}; }
  };
  const b = {
    select(c) { st.cols = c; return b; }, update(p) { st.op = 'update'; st.patch = p; return b; },
    eq(c, v) { st.where.push([c, 'eq', v]); return b; }, is(c) { st.where.push([c, 'is']); return b; },
    order() { return b; }, limit(n) { st.limit = n; return b; },
    maybeSingle() { return run(true); }, then(res, rej) { return run(false).then(res, rej); },
  };
  return b;
}
const broadcasts = [];
globalThis.__mock = {createClient: () => ({rpc: rpcCall, from})};
globalThis.fetch = async (url, init) => { broadcasts.push(JSON.parse(init.body)); return {ok: true}; };
const env = {SUPABASE_URL: 'http://local', SUPABASE_SERVICE_ROLE_KEY: 'service', SHE_V24_ALLOWED_ORIGIN: 'https://zozolhs.github.io'};
let handler = null;
globalThis.Deno = {env: {get: k => env[k]}, serve: h => { handler = h; }};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secguard-'));
function load(file, out) {
  let src = fs.readFileSync(file, 'utf8').replace(/import \{ createClient \} from "npm:@supabase\/supabase-js@2";/, 'const { createClient } = globalThis.__mock;').replace('"./otp.ts"', '"./otp.mjs"');
  const js = ts.transpileModule(src, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
  const p = path.join(dir, out); fs.writeFileSync(p, js); return import(p);
}
await load('supabase/functions/she-v24-auth/otp.ts', 'otp.mjs');
await load('supabase/functions/she-v24-auth/index.ts', 'auth.mjs');
const gateway = await load('supabase/functions/_shared/gateway.ts', 'gateway.mjs');
assert.ok(handler, 'auth handler registered');

// --- fixtures ---------------------------------------------------------------------------
const O = '00000000-0000-0000-0000-000000000001', A = '00000000-0000-0000-0000-000000000002', W = '00000000-0000-0000-0000-000000000003';
const tok = () => crypto.randomBytes(32).toString('base64url');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const pbk = (pw, salt) => crypto.pbkdf2Sync(pw, Buffer.from(salt, 'hex'), 310000, 32, 'sha256').toString('hex');
const SALT = '0123456789abcdef0123456789abcdef', PWH = pbk('secret-pass-1', SALT);
async function newSession(account) {
  const t = tok();
  await q('update public.she_v24_sessions set revoked_at=now() where account_id=$1 and revoked_at is null', [account]);
  await q(`insert into public.she_v24_sessions(account_id,refresh_hash,expires_at,last_activity_at) values($1,$2,now()+interval '8h',now())`, [account, sha(t)]);
  return t;
}
await q(`delete from public.she_v24_security_incidents; delete from public.she_v24_ip_blocks;
  update public.she_v24_security_policy set devtools_guard=true, devtools_action='block', ip_guard=true, allowed_countries='{}';
  update public.she_v24_accounts set status='approved', locked_until=null, failed_attempts=0, pwd_salt='${SALT}', pwd_hash='${PWH}', pwd_iterations=310000;
  update public.she_settings set maintenance_mode=false;`);
const perms = (await q('select role, permissions from public.she_v24_accounts where id=$1', [W])).rows[0];
const tO = await newSession(O), tA = await newSession(A);
let tW = await newSession(W);

async function call(action, body = {}, token, headers = {}) {
  const r = await handler(new Request('https://x/functions/v1/she-v24-auth', {method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: 'https://zozolhs.github.io', ...(token ? {Authorization: 'Bearer ' + token} : {}), ...headers},
    body: JSON.stringify({action, ...body})}));
  return {status: r.status, body: await r.json()};
}
const results = [];
const check = (name, ok, extra) => { results.push([name, !!ok]); if (!ok) console.log('FAIL', name, extra ?? ''); };
const statusOf = async id => (await q('select status from public.she_v24_accounts where id=$1', [id])).rows[0].status;

// 1. policy + exemption
let r = await call('devtools_policy', {}, tW);
check('worker policy', r.status === 200 && r.body.enabled === true && r.body.exempt === false, r);
r = await call('devtools_policy', {}, tO);
check('owner exempt policy', r.body.exempt === true, r);
r = await call('devtools_signal', {signal: 'f12', module: 'index.html'}, tO);
check('owner F12 exempt', r.body.status === 'exempt' && await statusOf(O) === 'approved', r);
// 2. validation
check('no token 401', (await call('devtools_signal', {signal: 'f12'})).status === 401);
check('bad signal 400', (await call('devtools_signal', {signal: 'rm_rf'}, tW)).status === 400);
// 3. low confidence: record only
r = await call('devtools_signal', {signal: 'ctrl_u_editable', module: 'community.html'}, tW, {'cf-connecting-ip': '203.0.113.9', 'cf-ipcountry': 'KR'});
check('editable ctrl+u record only', r.body.status === 'recorded' && await statusOf(W) === 'approved', r);
// 4. forgery: worker sends admin's id in body -> only the worker (token owner) is blocked
broadcasts.length = 0;
r = await call('devtools_signal', {signal: 'ctrl_shift_i', module: 'roster.html', account_id: A, account: A, session_id: 'x'}, tW, {'cf-connecting-ip': '203.0.113.9', 'cf-ipcountry': 'KR'});
check('worker blocked', r.body.status === 'blocked' && await statusOf(W) === 'blocked', r);
check('admin untouched by forged id', await statusOf(A) === 'approved');
check('session_revoked broadcast', broadcasts.some(b => b.messages?.[0]?.event === 'session_revoked'), broadcasts);
const inc = (await q("select * from public.she_v24_security_incidents where kind='devtools_block'")).rows[0];
check('incident fields', inc && inc.ip === '203.0.113.9' && inc.country === 'KR' && inc.module === 'roster.html' && inc.signal === 'ctrl_shift_i' && inc.prev_status === 'approved' && inc.new_status === 'blocked' && /^sessions_revoked:1$/.test(inc.logout_result), inc);
// 5. old token refused everywhere
check('old token me 401', (await call('me', {}, tW)).status === 401);
check('old token session_check 401', (await call('session_check', {}, tW)).status === 401);
let gw = await gateway.authenticate(new Request('https://x', {headers: {Authorization: 'Bearer ' + tW}})).then(() => 200, e => e.status);
check('old token business API 401', gw === 401, gw);
// a fresh session for a blocked account (e.g. another device that skipped login checks) is 403
const tW2 = await newSession(W);
gw = await gateway.authenticate(new Request('https://x', {headers: {Authorization: 'Bearer ' + tW2}})).then(() => 200, e => e.status);
check('blocked account other device 403', gw === 403, gw);
// login refused
r = await call('login', {login_id: 'user2', password: 'secret-pass-1'});
check('blocked login refused', r.status === 403, r);
// 6. non-super admin cannot manage
for (const [a, b] of [['security_overview', {}], ['security_review', {incident_id: Number(inc.id), decision: 'restore'}],
  ['set_security_policy', {devtools_guard: false, devtools_action: 'record', ip_guard: false, allowed_countries: []}],
  ['ip_block_add', {cidr: '198.51.100.0/24'}], ['ip_block_remove', {id: 1}]])
  check('admin forbidden ' + a, (await call(a, b, tA)).status === 403);
check('still blocked', await statusOf(W) === 'blocked');
// 7. owner reviews: keep, then restore; permissions preserved
r = await call('security_overview', {}, tO, {'cf-connecting-ip': '203.0.113.5', 'cf-ipcountry': 'KR'});
check('overview', r.status === 200 && r.body.incidents.some(i => i.kind === 'devtools_block') && r.body.your_ip === '203.0.113.5' && r.body.exempt.length === 1, r.body);
check('keep', (await call('security_review', {incident_id: Number(inc.id), decision: 'keep'}, tO)).status === 200 && await statusOf(W) === 'blocked');
check('restore', (await call('security_review', {incident_id: Number(inc.id), decision: 'restore'}, tO)).status === 200 && await statusOf(W) === 'approved');
const after = (await q('select role, permissions from public.she_v24_accounts where id=$1', [W])).rows[0];
check('role/permissions preserved', JSON.stringify(after) === JSON.stringify(perms), [perms, after]);
r = await call('login', {login_id: 'user2', password: 'secret-pass-1'});
// the extra session created above for the blocked-device check asks for the usual confirmation
if (r.body.duplicate_session) r = await call('login', {login_id: 'user2', password: 'secret-pass-1', replace_session_id: r.body.session_id});
check('login after restore', r.status === 200 && typeof r.body.token === 'string', r);
tW = r.body.token;
check('restored session works', (await call('session_check', {}, tW)).status === 200);
// 8. IP block
check('self-ip refused', (await call('ip_block_add', {cidr: '203.0.113.0/24'}, tO, {'cf-connecting-ip': '203.0.113.5'})).status === 409);
check('too broad refused', (await call('ip_block_add', {cidr: '10.0.0.0/8'}, tO, {'cf-connecting-ip': '203.0.113.5'})).status === 400);
r = await call('ip_block_add', {cidr: '198.51.100.0/24', reason: 'test', minutes: 60}, tO, {'cf-connecting-ip': '203.0.113.5'});
check('ip block added', r.status === 200, r);
const blockId = r.body.id;
const bad = {'cf-connecting-ip': '198.51.100.7', 'cf-ipcountry': 'KR'};
r = await call('session_check', {}, tW, bad);
check('blocked ip session_check 403', r.status === 403 && /네트워크/.test(r.body.error), r);
check('blocked ip me 403', (await call('me', {}, tW, bad)).status === 403);
gw = await gateway.authenticate(new Request('https://x', {headers: {Authorization: 'Bearer ' + tW, ...bad}})).then(() => 200, e => e.status + ':' + e.message);
check('blocked ip business API 403', String(gw).startsWith('403:') && /네트워크/.test(gw), gw);
check('other ip ok', (await call('session_check', {}, tW, {'cf-connecting-ip': '198.51.101.7'})).status === 200);
check('owner exempt from ip block', (await call('session_check', {}, tO, bad)).status === 200);
r = await call('login', {login_id: 'user1', password: 'secret-pass-1'}, null, bad);
check('blocked ip login refused + recorded', r.status === 403 && (await q("select count(*)::int n from public.she_v24_security_incidents where kind='network_denied' and signal='ip_blocked'")).rows[0].n === 1, r);
check('spoofed x-forwarded-for ignored', (await call('session_check', {}, tW, {...bad, 'x-forwarded-for': '1.1.1.1'})).status === 403);
check('ip unblock', (await call('ip_block_remove', {id: blockId}, tO)).status === 200 && (await call('session_check', {}, tW, bad)).status === 200);
// 9. country allow-list
const us = {'cf-connecting-ip': '192.0.2.10', 'cf-ipcountry': 'US'};
check('owner sets KR from abroad (exempt)', (await call('set_security_policy', {devtools_guard: true, devtools_action: 'block', ip_guard: true, allowed_countries: ['KR']}, tO, us)).status === 200);
check('US worker refused', (await call('session_check', {}, tW, us)).status === 403);
check('KR worker ok', (await call('session_check', {}, tW, {'cf-ipcountry': 'KR'})).status === 200);
check('unknown country not blocked', (await call('session_check', {}, tW, {})).status === 200);
check('owner abroad ok', (await call('session_check', {}, tO, us)).status === 200);
check('anonymous still 401 (CI smoke unaffected)', (await call('session_check', {}, null, us)).status === 401);
// 10. record mode and guard off
await call('set_security_policy', {devtools_guard: true, devtools_action: 'record', ip_guard: true, allowed_countries: []}, tO);
r = await call('devtools_signal', {signal: 'f12', module: 'index.html'}, tW);
check('record mode does not block', r.body.status === 'recorded' && await statusOf(W) === 'approved', r);
await call('set_security_policy', {devtools_guard: false, devtools_action: 'block', ip_guard: true, allowed_countries: []}, tO);
check('guard off', (await call('devtools_signal', {signal: 'f12'}, tW)).body.status === 'disabled');
check('policy events logged', (await q("select count(*)::int n from public.she_v24_security_events where event_type='security_policy_change'")).rows[0].n >= 3);
await call('set_security_policy', {devtools_guard: true, devtools_action: 'block', ip_guard: true, allowed_countries: []}, tO);
// 11. super admin (not exempt) is never auto-blocked: lockout guard
await q('delete from public.she_v24_security_exempt where account_id=$1', [O]);
r = await call('devtools_signal', {signal: 'f12'}, tO);
check('non-exempt super admin recorded, not blocked', r.body.status === 'recorded' && await statusOf(O) === 'approved', r);
await q("insert into public.she_v24_security_exempt(account_id,note) values($1,'owner')", [O]);

await pool.end();
const failed = results.filter(x => !x[1]);
console.log(`SECURITY_GUARD_EDGE ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);

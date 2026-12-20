// Behaviour test (real browser, real she-v24-index.js and nonconformity page): page-to-page boot profile.
// A profile verified on the previous page of the same tab (< 2 min, same token) lets the page send its
// data read without waiting for the auth check; the auth check still runs, and a refusal or a changed
// profile is applied. Server responses are mocked; nothing reaches Supabase.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', webp: 'image/webp'};
const server = http.createServer(async (q, res) => { try { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); if (p.includes('..')) throw 0; const b = await fs.readFile(path.join(process.cwd(), p)); res.writeHead(200, {'Content-Type': types[p.split('.').pop()] || 'application/octet-stream'}); res.end(b); } catch { res.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const TOKEN = 'a'.repeat(40) + 'bootTEST', TAG = TOKEN.slice(-16);
const ACCOUNT = {id: 'qa', login_id: 'qa', name: '검증', role: 'admin', status: 'approved', permissions: {nonconformity: true, safety: true}};
async function run({boot, meStatus = 200, meAccount = ACCOUNT, meDelay = 900}) {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(([t, b]) => {
    sessionStorage.setItem('she_v24_opaque_session_test', t);
    if (b) sessionStorage.setItem('she_v24_boot_profile', JSON.stringify(b));
    window.__hints = 0; window.__resets = 0;
    document.addEventListener('she:permission-hint', () => window.__hints++);
    document.addEventListener('she:session-reset', () => window.__resets++);
  }, [TOKEN, boot || null]);
  const log = [], t0 = Date.now();
  await c.route(/supabase\.co|posthog|jsdelivr|netlify/, r => r.abort());
  await c.route(/supabase\.co\/functions\/v1\/she-v24-auth/, async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204});
    const action = JSON.parse(r.request().postData() || '{}').action;
    log.push({ev: 'auth:' + action + ':start', t: Date.now() - t0});
    if (action === 'me') await new Promise(x => setTimeout(x, meDelay));
    log.push({ev: 'auth:' + action + ':end', t: Date.now() - t0});
    return r.fulfill({status: action === 'me' ? meStatus : 200, contentType: 'application/json', body: JSON.stringify(meStatus === 200 || action !== 'me' ? {account: meAccount, ok: true} : {error: '로그인 세션이 만료되었습니다.'})}).catch(() => {});
  });
  await c.route(/supabase\.co\/functions\/v1\/she-v24-(?!auth)[a-z0-9-]+/, r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204});
    log.push({ev: 'data:' + (JSON.parse(r.request().postData() || '{}').action || ''), t: Date.now() - t0});
    return r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], total: 0})});
  });
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + 'nonconformity.html');
  await p.waitForTimeout(meDelay + 1200);
  const state = await p.evaluate(() => ({hints: window.__hints, resets: window.__resets, token: sessionStorage.getItem('she_v24_opaque_session_test'), boot: sessionStorage.getItem('she_v24_boot_profile')}));
  await c.close();
  return {log, state, errors};
}
const at = (log, ev) => log.find(x => x.ev === ev)?.t;
let passed = 0; const ok = n => { passed++; console.log('PASS ' + n); };
try {
  const fresh = {t: TAG, at: Date.now(), p: ACCOUNT};
  let r = await run({boot: fresh});
  assert.ok(at(r.log, 'data:list') !== undefined, 'data read sent');
  assert.ok(at(r.log, 'data:list') < at(r.log, 'auth:me:end'), 'data read starts before the auth check returns: ' + JSON.stringify(r.log));
  assert.ok(at(r.log, 'auth:me:start') !== undefined, 'auth check still runs');
  assert.equal(r.state.resets, 0); assert.equal(r.state.hints, 0); assert.deepEqual(r.errors, []);
  assert.ok(JSON.parse(r.state.boot).at > fresh.at, 'boot profile refreshed by the server check');
  ok('fresh boot profile: data read in parallel with the auth check, which still runs');

  r = await run({});
  assert.ok(at(r.log, 'data:list') > at(r.log, 'auth:me:end'), 'without a boot profile the read waits for the auth check');
  assert.ok(r.state.boot, 'server-verified profile saved for the next page');
  ok('no boot profile: unchanged order (auth check, then data read)');

  for (const [name, b] of [['stale', {...fresh, at: Date.now() - 130000}], ['other token', {...fresh, t: 'x'.repeat(16)}], ['future', {...fresh, at: Date.now() + 60000}], ['not approved', {...fresh, p: {...ACCOUNT, status: 'pending'}}]]) {
    r = await run({boot: b});
    assert.ok(!(at(r.log, 'data:list') < at(r.log, 'auth:me:end')), name + ' boot profile must not be used');
  }
  ok('stale, other-token, future-dated and unapproved boot profiles are ignored');

  r = await run({boot: fresh, meStatus: 401});
  assert.equal(r.state.token, null, 'refused check ends the session'); assert.ok(r.state.resets >= 1); assert.equal(r.state.boot, null, 'boot profile cleared');
  ok('auth check refused in the background: session reset, boot profile cleared');

  r = await run({boot: fresh, meAccount: {...ACCOUNT, permissions: {safety: true}}});
  assert.ok(r.state.hints >= 1, 'changed profile re-runs module permission checks');
  ok('profile changed since the previous page: permission re-check event fired');
  console.log('AUTH_BOOT_BROWSER ' + passed + ' checks');
} finally { await browser.close(); server.close(); }

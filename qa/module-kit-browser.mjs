// Behaviour test (real browser, real she-v24-index.js): SHESEC.edge(), the one HTTP path that module
// pages use for their own Edge Function, and the requests the 법령·국가법령·현장기준·재발방지 pages send.
// Server responses are mocked; nothing reaches Supabase.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png'};
const server = http.createServer(async (q, res) => { try { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); if (p.includes('..')) throw 0; const b = await fs.readFile(path.join(process.cwd(), p)); res.writeHead(200, {'Content-Type': types[p.split('.').pop()] || 'application/octet-stream'}); res.end(b); } catch { res.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const TOKEN = 'a'.repeat(43);
const FN = 'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/';
async function context(onModule) {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(t => sessionStorage.setItem('she_v24_opaque_session_test', t), TOKEN);
  await c.route(/supabase\.co|posthog|jsdelivr|netlify/, r => r.abort()); // registered first = lowest priority
  await c.route(/supabase\.co\/functions\/v1\/she-v24-auth/, r => r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({account: {id: 'qa', name: '검증', role: 'super_admin', status: 'approved', permissions: {}}, presence_ok: true})}));
  await c.route(/supabase\.co\/functions\/v1\/she-v24-(?!auth)[a-z0-9-]+/, onModule);
  return c;
}
let passed = 0;
const ok = name => { passed++; console.log('PASS ' + name); };
try {
  // 1. SHESEC.edge contract.
  const seen = [];
  const c = await context(async r => {
    const q = r.request(), u = new URL(q.url()), h = q.headers();
    seen.push({path: u.pathname, query: u.search, auth: h.authorization, ct: h['content-type'] || '', body: q.postData()});
    const mode = u.searchParams.get('mode');
    if (mode === 'slow') { await new Promise(x => setTimeout(x, 800)); return r.fulfill({status: 200, contentType: 'application/json', body: '{}'}).catch(() => {}); }
    if (mode === 'denied') return r.fulfill({status: 401, contentType: 'application/json', body: JSON.stringify({error: '세션 만료'})});
    if (mode === 'fail') return r.fulfill({status: 500, contentType: 'text/plain', body: 'boom'});
    if (mode === 'bin') return r.fulfill({status: 200, contentType: 'application/octet-stream', body: Buffer.from([1, 2, 3])});
    return r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({ok: true})});
  });
  const p = await c.newPage();
  await p.goto(base + 'site-standards.html');
  await p.waitForFunction(() => typeof window.SHESEC?.edge === 'function');
  const r = await p.evaluate(async () => {
    const E = window.SHESEC.edge, out = {};
    const err = async f => { try { await f(); return 'no error'; } catch (e) { return e.message; } };
    out.json = await E('she-v24-qa-echo', {json: {action: 'list', n: 1}});
    out.bin = Array.from(await E('she-v24-qa-echo', {query: {mode: 'bin', part: '2'}, body: new Uint8Array([9]), contentType: 'application/octet-stream', binary: true}));
    out.blob = (await E('she-v24-qa-echo', {query: {mode: 'bin'}, binary: 'blob'})).size;
    const fd = new FormData(); fd.append('k', 'v'); await E('she-v24-qa-echo', {body: fd});
    let denied = 0; out.denied = await err(() => E('she-v24-qa-echo', {query: {mode: 'denied'}, onDenied: s => { denied = s; }})); out.deniedStatus = denied;
    out.fail = await err(() => E('she-v24-qa-echo', {query: {mode: 'fail'}, failMessage: '조회 실패'}));
    out.stale = await err(() => E('she-v24-qa-echo', {json: {}, isCurrent: () => false, staleMessage: '접속 종료'}));
    out.timeout = await err(() => E('she-v24-qa-echo', {query: {mode: 'slow'}, timeoutMs: 100}));
    const ac = new AbortController(); setTimeout(() => ac.abort(), 50);
    out.aborted = await err(() => E('she-v24-qa-echo', {query: {mode: 'slow'}, signal: ac.signal}));
    const swap = E('she-v24-qa-echo', {query: {mode: 'slow'}});
    setTimeout(() => sessionStorage.setItem('she_v24_opaque_session_test', 'b'.repeat(43)), 100);
    out.tokenSwap = await err(() => swap);
    sessionStorage.setItem('she_v24_opaque_session_test', 'a'.repeat(43));
    out.badName = await err(() => E('../she-v24-auth', {json: {}}));
    sessionStorage.removeItem('she_v24_opaque_session_test');
    out.noLogin = await err(() => E('she-v24-qa-echo', {json: {}}));
    return out;
  });
  assert.deepEqual(r.json, {ok: true});
  assert.deepEqual(r.bin, [1, 2, 3]); assert.equal(r.blob, 3);
  assert.equal(r.denied, '세션 만료'); assert.equal(r.deniedStatus, 401);
  assert.equal(r.fail, '조회 실패'); assert.equal(r.stale, '접속 종료');
  assert.match(r.timeout, /abort/i); assert.match(r.aborted, /abort/i);
  assert.equal(r.tokenSwap, '접속 권한이 변경되었습니다.');
  assert.equal(r.badName, '지원하지 않는 서버 기능입니다.'); assert.equal(r.noLogin, '로그인이 필요합니다.');
  const echo = seen.filter(s => s.path.endsWith('/she-v24-qa-echo'));
  assert.ok(echo.every(s => s.auth === 'Bearer ' + TOKEN || s.auth === 'Bearer ' + 'b'.repeat(43)));
  assert.deepEqual(echo[0], {path: '/functions/v1/she-v24-qa-echo', query: '', auth: 'Bearer ' + TOKEN, ct: 'application/json', body: '{"action":"list","n":1}'});
  assert.equal(echo[1].query, '?mode=bin&part=2'); assert.equal(echo[1].ct, 'application/octet-stream');
  assert.match(echo[3].ct, /^multipart\/form-data; boundary=/);
  ok('SHESEC.edge: JSON, query+binary body, blob, FormData, 401 → onDenied, failure message, stale, timeout, abort, token change, name check');
  await c.close();

  // 2. Module pages send the same requests as before the change (captured from the previous code).
  const expected = {
    'site-standards.html': {url: FN + 'she-v24-site-standards', ct: 'application/json', body: '{"action":"list"}'},
    'recurrence.html': {url: FN + 'she-v24-recurrence-v2', ct: 'application/json', body: '{"action":"list"}'},
    'law.html': {url: FN + 'she-v24-law?action=status&edition=original', ct: '', body: null},
    'national-law.html': {url: FN + 'she-v24-national-law', ct: 'application/json', body: '{"action":"search","query":"산업안전","scope":"name","page":1}'},
  };
  for (const [page, want] of Object.entries(expected)) for (const status of [200, 401, 500]) {
    const reqs = [];
    const warms = [];
    const m = await context(r => { const q = r.request(), h = q.headers(); if (q.method() === 'OPTIONS') { warms.push({url: q.url(), auth: h.authorization, body: q.postData()}); return r.fulfill({status: 204}); } reqs.push({url: q.url(), ct: h['content-type'] || '', body: q.postData(), auth: h.authorization}); return r.fulfill({status, contentType: 'application/json', body: JSON.stringify(status === 200 ? {} : {error: '검증 오류 ' + status})}); });
    const pg = await m.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message)); pg.on('dialog', d => d.dismiss());
    await pg.goto(base + page);
    if (page === 'national-law.html') { await pg.locator('#nlQuery').waitFor({state: 'visible'}); await pg.fill('#nlQuery', '산업안전'); await pg.press('#nlQuery', 'Enter'); }
    await pg.waitForTimeout(1500);
    assert.equal(reqs.length, 1, page + ' ' + status);
    // Warm-up requests carry no token and no body (she-v24-index.js warm-up, 20261221).
    assert.ok(warms.every(w => w.url === want.url.split('?')[0] && !w.auth && !w.body), page + ' warm-up');
    assert.deepEqual({url: reqs[0].url, ct: reqs[0].ct, body: reqs[0].body}, want, page);
    assert.equal(reqs[0].auth, 'Bearer ' + TOKEN);
    assert.deepEqual(errors, [], page + ' page errors');
    if (status !== 200) assert.ok((await pg.locator('body').innerText()).includes('검증 오류 ' + status) || status === 401, page + ' shows the server error');
    await m.close();
  }
  ok('4 module pages: request URL, headers and body unchanged; server errors shown; no page errors');
} finally { await browser.close(); server.close(); }
console.log('MODULE_KIT_BROWSER ' + passed + ' checks');

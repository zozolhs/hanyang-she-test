// Behaviour test (real browser, real she-v24-index.js): how many server calls one tab makes.
// The realtime round trip is proven once per login and tab, then trusted for 10 minutes; a refused
// join, a dropped channel, another login or an old proof is probed again. A screen nobody touches
// checks in every 2 minutes. Server and realtime are mocked; nothing reaches Supabase.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', webp: 'image/webp'};
const server = http.createServer(async (q, res) => { try { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); if (p.includes('..')) throw 0; const b = await fs.readFile(path.join(process.cwd(), p)); res.writeHead(200, {'Content-Type': types[p.split('.').pop()] || 'application/octet-stream'}); res.end(b); } catch { res.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const TOKEN = 'a'.repeat(35) + 'rtTEST01', SID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = {id: 'qa', login_id: 'qa', name: '검증', role: 'super_admin', status: 'approved', permissions: {}};
const sha = v => createHash('sha256').update(v).digest('hex');
const topicOf = t => 'realtime:ehs-session-v1:' + sha('she-v24-rt-v1:' + sha(t));
const PROOF = 'she_v24_rt_proof';

async function tab({clock = false} = {}) {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}, serviceWorkers: 'block'});
  const calls = [], joins = [], s = {refuse: () => false, sockets: [], calls, joins, posts: [{id: 'p', title: '첫 공지', created_at: '2026-12-20T00:00:00Z'}]};
  await c.addInitScript(t => { if (!sessionStorage.getItem('she_v24_opaque_session_test')) sessionStorage.setItem('she_v24_opaque_session_test', t); }, TOKEN);
  const say = (topic, event, payload) => { for (const w of s.sockets) if (w.topics.has(topic)) w.ws.send(JSON.stringify({topic, event: 'broadcast', payload: {event, payload}})); };
  s.say = say;
  await c.route(/posthog|jsdelivr|netlify/, r => r.abort());
  await c.route(/supabase\.co\/functions\/v1\//, async r => {
    const q = r.request(), headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
    if (q.method() === 'OPTIONS') return r.fulfill({status: 204, headers});
    const body = JSON.parse(q.postData() || '{}'), fn = q.url().split('she-v24-')[1], bearer = (q.headers().authorization || '').slice(7);
    calls.push(fn + ':' + body.action);
    if (body.action === 'realtime_probe') say(topicOf(bearer), 'session_probe', {nonce: body.nonce});
    if (body.action === 'realtime_sync_watch') say(topicOf(bearer) + ':' + body.scope, 'sync_probe', {nonce: body.nonce});
    const json = body.action === 'me' ? {account: ACCOUNT, session_id: SID, last_activity_at: new Date().toISOString(), presence_ok: false} : fn === 'community' ? {posts: s.posts} : {ok: true, items: [], rows: [], total: 0};
    return r.fulfill({status: 200, headers, contentType: 'application/json', body: JSON.stringify(json)}).catch(() => {});
  });
  await c.routeWebSocket(/realtime\/v1\/websocket/, ws => {
    const w = {ws, topics: new Set()}; s.sockets.push(w);
    ws.onMessage(raw => {
      const m = JSON.parse(raw);
      if (m.event === 'phx_join') { joins.push(m.topic); const no = s.refuse(m.topic); if (!no) w.topics.add(m.topic); ws.send(JSON.stringify({topic: m.topic, event: 'phx_reply', ref: m.ref, payload: {status: no ? 'error' : 'ok'}})); }
      else if (m.event === 'heartbeat') ws.send(JSON.stringify({topic: 'phoenix', event: 'phx_reply', ref: m.ref, payload: {status: 'ok'}}));
    });
    ws.onClose(() => { s.sockets = s.sockets.filter(x => x !== w); });
  });
  const p = await c.newPage(); s.errors = []; p.on('pageerror', e => s.errors.push(e.message));
  if (clock) await p.clock.install();
  s.p = p; s.c = c;
  s.open = async (page, ready = 'realtimeReady') => { calls.length = joins.length = 0; await p.goto(base + page); if (ready) await p.waitForFunction(k => window.SHESEC?.[k] === true, ready, {timeout: 15000}); };
  s.count = name => calls.filter(x => x === 'auth:' + name).length;
  return s;
}
let passed = 0; const ok = n => { passed++; console.log('PASS ' + n); };
try {
  let s = await tab();
  await s.open('nonconformity.html');
  assert.equal(s.count('realtime_probe'), 1); assert.equal(s.joins.length, 1);
  for (const page of ['recurrence.html', 'community.html?board=announcements', 'nonconformity.html']) {
    await s.open(page);
    assert.equal(s.count('realtime_probe'), 0, page + ' must not probe again'); assert.deepEqual(s.joins, [topicOf(TOKEN)], page + ' still joins the private channel');
    assert.equal(s.count('me'), 1, page + ' still checks the session');
  }
  ok('one probe per login and tab; every page still joins the private channel and checks the session');

  await s.open('health_followup.html', 'syncReady');
  assert.equal(s.count('realtime_sync_watch'), 1); assert.equal(s.count('realtime_probe'), 0);
  await s.p.evaluate(() => 0);
  await s.p.addInitScript(() => { window.__sync = []; document.addEventListener('she:sync-change', e => window.__sync.push(...e.detail.keys)); });
  await s.open('health_followup.html', 'syncReady');
  assert.equal(s.count('realtime_sync_watch'), 0, 'data channel registered once'); assert.equal(s.joins.length, 2);
  await s.p.waitForFunction(() => window.__sync.length >= 2);
  await s.p.evaluate(() => { window.__sync.length = 0; });
  s.say(topicOf(TOKEN) + ':health_followup', 'data_committed', {keys: ['health_list']});
  await s.p.waitForFunction(() => window.__sync.includes('health_list'));
  ok('data channel: registered once, missed changes still reconciled on open, live changes still arrive');

  // An ended session: the hint is checked with the server at once, with a reused proof too.
  s.calls.length = 0; s.say(topicOf(TOKEN), 'session_revoked', {kind: 'session_revoked'});
  await s.p.waitForTimeout(400); assert.equal(s.count('session_check'), 1);
  ok('session end signal is received and checked on a page that reused the proof');

  s.refuse = () => true;
  await s.open('nonconformity.html', null); await s.p.waitForTimeout(2500);
  assert.equal(await s.p.evaluate(() => window.SHESEC.realtimeReady), false, 'refused join is never treated as proven');
  assert.equal(await s.p.evaluate(k => sessionStorage.getItem(k), PROOF), null, 'refused join drops the proof');
  s.refuse = () => false;
  await s.open('nonconformity.html'); assert.equal(s.count('realtime_probe'), 1);
  ok('refused join: not proven, proof dropped, next page probes again');

  await Promise.all(s.sockets.map(w => w.ws.close())); await s.p.waitForFunction(() => window.SHESEC.realtimeReady === false);
  assert.equal(await s.p.evaluate(k => sessionStorage.getItem(k), PROOF), null);
  ok('dropped connection: proof dropped');

  for (const [name, v] of [['old', {t: TOKEN.slice(-16), at: {session: Date.now() - 601000}}], ['future', {t: TOKEN.slice(-16), at: {session: Date.now() + 60000}}], ['other login', {t: 'x'.repeat(16), at: {session: Date.now()}}], ['broken', 5]]) {
    await s.p.evaluate(([k, x]) => sessionStorage.setItem(k, JSON.stringify(x)), [PROOF, v]);
    await s.open('nonconformity.html'); assert.equal(s.count('realtime_probe'), 1, name + ' proof must not be used');
  }
  assert.deepEqual(s.errors, []); await s.c.close();
  ok('old, future-dated, other-login and broken proofs are ignored');

  s = await tab({clock: true});
  await s.open('nonconformity.html', null);
  for (let i = 0; i < 20 && !await s.p.evaluate(() => window.SHESEC?.realtimeReady); i++) { await s.p.clock.runFor(500); await s.p.waitForTimeout(50); }
  assert.equal(await s.p.evaluate(() => window.SHESEC.realtimeReady), true);
  const run = async sec => { for (let i = 0; i < sec; i += 5) { await s.p.clock.runFor(5000); await s.p.waitForTimeout(8); } };
  const checks = () => s.count('presence') + s.count('session_check');
  await s.p.mouse.move(50, 50); s.calls.length = 0;
  for (let m = 0; m < 6; m++) { await run(60); await s.p.mouse.move(60 + m, 60); }
  const active = checks();
  await run(180); s.calls.length = 0; await run(600);
  const quiet = checks();
  console.log(`  server checks: ${active} in 6 min in use, ${quiet} in 10 min untouched`);
  assert.ok(active >= 5 && active <= 8, 'in use: about one a minute, got ' + active);
  assert.ok(quiet >= 4 && quiet <= 6, 'untouched: about one every two minutes, got ' + quiet);
  await run(100); s.calls.length = 0; await s.p.mouse.move(200, 200); await s.p.waitForTimeout(200);
  const since = s.count('presence'); await run(65); assert.ok(since + s.count('presence') >= 1);
  assert.ok(checks() >= 1, 'first input returns to the one-minute rhythm');
  await s.c.close();
  ok('visible screen: every minute in use, every two minutes when untouched, back at once on input');

  // Main screen notice bar: one read a minute per tab; a new post or an announcement asks again.
  s = await tab();
  const title = () => s.p.locator('[data-notice-title]').textContent();
  const shown = t => s.p.waitForFunction(x => document.querySelector('[data-notice-title]')?.textContent === x, t, {timeout: 15000});
  const reads = () => s.calls.filter(x => x === 'community:list').length;
  await s.open('index.html'); await shown('첫 공지'); assert.equal(reads(), 1);
  s.posts = [{id: 'q', title: '둘째 공지', created_at: '2026-12-21T00:00:00Z'}];
  await s.open('index.html'); await shown('첫 공지'); assert.equal(reads(), 0, 'kept for a minute');
  s.say(topicOf(TOKEN), 'community_announcement', {kind: 'community_announcement', id: SID});
  await s.p.waitForFunction(() => !sessionStorage.getItem('ehs_home_notice_v1'));
  await s.open('index.html'); await shown('둘째 공지'); assert.equal(reads(), 1, 'announcement asks again');
  await s.p.evaluate(() => window.SHESEC.community('create', {board: 'announcements'}).catch(() => {}));
  assert.equal(await s.p.evaluate(() => sessionStorage.getItem('ehs_home_notice_v1')), null, 'own post asks again');
  await s.open('index.html'); await shown('둘째 공지');
  await s.p.evaluate(() => { const k = 'ehs_home_notice_v1', v = JSON.parse(sessionStorage.getItem(k)); v.at -= 61000; sessionStorage.setItem(k, JSON.stringify(v)); });
  await s.open('index.html'); await shown('둘째 공지'); assert.equal(reads(), 1, 'after a minute it asks again');
  assert.deepEqual(s.errors, []); await s.c.close();
  ok('notice bar: kept one minute, refreshed by an announcement, an own post or age');
  console.log('REALTIME_ECONOMY ' + passed + ' checks');
} finally { await browser.close(); server.close(); }

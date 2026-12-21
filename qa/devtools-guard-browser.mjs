// Behaviour test (real browser, real she-v24-index.js on nonconformity.html): developer-tools
// shortcut guard. Server responses are mocked; nothing reaches Supabase.
//  - designated shortcuts are stopped and reported once (repeat ignored); "blocked" ends the session
//  - ordinary shortcuts, right-click, resize and synthetic events are never reported
//  - an exempt account keeps F12; a signed-out page reports nothing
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
const TOKEN = 'b'.repeat(35) + 'guardTEST';
const ACCOUNT = {id: 'qa', login_id: 'qa', name: '검증', role: 'admin', status: 'approved', permissions: {safety: true}};

async function open({exempt = false, signedIn = true, verdict = 'blocked'} = {}) {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(([t, s]) => {
    if (s) sessionStorage.setItem('she_v24_opaque_session_test', t);
    window.__seen = [];
    document.addEventListener('keydown', e => window.__seen.push((e.ctrlKey ? 'C-' : '') + (e.shiftKey ? 'S-' : '') + (e.metaKey ? 'M-' : '') + (e.altKey ? 'A-' : '') + e.code));
  }, [TOKEN, signedIn]);
  const signals = [];
  await c.route(/supabase\.co|posthog|jsdelivr|netlify/, r => r.abort());
  await c.route(/supabase\.co\/functions\/v1\/she-v24-auth/, async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204});
    const body = JSON.parse(r.request().postData() || '{}');
    let out = {account: ACCOUNT, ok: true};
    if (body.action === 'devtools_policy') out = {enabled: true, action: 'block', exempt};
    if (body.action === 'devtools_signal') { signals.push(body); out = {status: body.signal === 'webdriver' || body.signal === 'ctrl_u_editable' ? 'recorded' : exempt ? 'exempt' : verdict}; }
    return r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(out)}).catch(() => {});
  });
  await c.route(/supabase\.co\/functions\/v1\/she-v24-(?!auth)[a-z0-9-]+/, r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204}) : r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], total: 0})}));
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + 'nonconformity.html');
  await p.waitForTimeout(5200); // auth check + policy fetch (after load + 4 s at the latest)
  return {c, p, signals, errors, keys: () => signals.filter(s => s.signal !== 'webdriver').map(s => s.signal)};
}
let passed = 0; const ok = n => { passed++; console.log('PASS ' + n); };
try {
  // 1. ordinary use is never reported
  let t = await open();
  const pg = t.p;
  await pg.mouse.click(300, 300);
  for (const k of ['Control+c', 'Control+v', 'Control+x', 'Control+a', 'Control+z', 'Control+s', 'Control+f', 'Control+p', 'Control+Shift+v', 'Control+Shift+Tab', 'Shift+F10', 'Alt+ArrowLeft', 'Meta+c', 'Control+Shift+k'])
    await pg.keyboard.press(k).catch(() => {});
  await pg.mouse.click(300, 300, {button: 'right'});
  await pg.setViewportSize({width: 900, height: 700}); await pg.setViewportSize({width: 1280, height: 900});
  await pg.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'F12', code: 'F12', bubbles: true})));
  await pg.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {key: 'I', code: 'KeyI', ctrlKey: true, shiftKey: true, bubbles: true})));
  await pg.waitForTimeout(400);
  assert.deepEqual(t.keys(), [], 'no report for ordinary keys: ' + JSON.stringify(t.keys()));
  assert.ok((await pg.evaluate(() => window.__seen)).includes('C-KeyC'), 'page still receives Ctrl+C');
  assert.ok(t.signals.some(s => s.signal === 'webdriver'), 'automation flag recorded once');
  assert.equal(t.signals.filter(s => s.signal === 'webdriver').length, 1);
  ok('ordinary keys, right-click, resize, synthetic events: no report; webdriver recorded once');

  // 2. editable Ctrl+U = low confidence, page stays usable
  await pg.evaluate(() => { const i = document.createElement('textarea'); i.id = 'qaEdit'; document.body.prepend(i); });
  await pg.focus('#qaEdit'); await pg.keyboard.press('Control+u'); await pg.waitForTimeout(300);
  assert.deepEqual(t.keys(), ['ctrl_u_editable']);
  assert.equal(await pg.evaluate(() => !!document.getElementById('sheSecurityBlock')), false);
  ok('Ctrl+U in a text field: recorded as low confidence, no block');

  // 3. F12 held down: one report, default stopped, blocked screen, token cleared
  await pg.mouse.click(600, 600); await pg.evaluate(() => { window.__seen = []; });
  await pg.keyboard.down('F12'); await pg.keyboard.down('F12'); await pg.keyboard.up('F12');
  await pg.waitForTimeout(500);
  assert.deepEqual(t.keys(), ['ctrl_u_editable', 'f12']);
  assert.equal(t.keys().at(-1), 'f12'); assert.equal(t.signals.at(-1).module, 'nonconformity.html');
  { const seen = await pg.evaluate(() => window.__seen); assert.ok(!seen.includes('F12'), 'F12 stopped before the page ' + JSON.stringify(seen)); }
  const after = await pg.evaluate(() => ({shield: document.getElementById('sheSecurityBlock')?.textContent || '', token: sessionStorage.getItem('she_v24_opaque_session_test')}));
  assert.match(after.shield, /차단/); assert.equal(after.token, null);
  assert.ok(!('account_id' in t.signals.at(-1)), 'client never sends an account id');
  ok('F12: one report even when held, blocked screen, session cleared');
  assert.deepEqual(t.errors, []); await t.c.close();

  // 4. each designated shortcut (Korean input mode uses the same physical key codes)
  const combos = [['Control+Shift+KeyI', 'ctrl_shift_i'], ['Control+Shift+KeyJ', 'ctrl_shift_j'], ['Control+Shift+KeyC', 'ctrl_shift_c'], ['Control+KeyU', 'ctrl_u'],
    ['Meta+Alt+KeyI', 'cmd_opt_i'], ['Meta+Alt+KeyJ', 'cmd_opt_j'], ['Meta+Alt+KeyC', 'cmd_opt_c'], ['Meta+Alt+KeyU', 'cmd_opt_u'], ['Meta+Shift+KeyC', 'cmd_shift_c']];
  for (const [key, sig] of combos) {
    t = await open({verdict: 'recorded'});
    await t.p.mouse.click(300, 300); await t.p.keyboard.press(key); await t.p.waitForTimeout(300);
    assert.deepEqual(t.keys(), [sig], key);
    await t.c.close();
  }
  ok('all 9 designated shortcuts map to their signal');

  // 5. exempt account keeps developer tools; nothing reported
  t = await open({exempt: true});
  await t.p.mouse.click(300, 300); await t.p.keyboard.press('F12'); await t.p.keyboard.press('Control+Shift+KeyI'); await t.p.waitForTimeout(300);
  assert.deepEqual(t.keys(), []);
  assert.ok((await t.p.evaluate(() => window.__seen)).includes('F12'), 'F12 reaches the browser for the exempt account');
  assert.equal(await t.p.evaluate(() => localStorage.getItem('ehs_dev_device')), '1');
  await t.c.close();
  ok('exempt account: F12 allowed, no report');

  // 6. signed out: shortcut stopped, nothing sent
  t = await open({signedIn: false});
  await t.p.mouse.click(300, 300); await t.p.keyboard.press('F12'); await t.p.waitForTimeout(300);
  assert.deepEqual(t.signals, []);
  assert.ok(!(await t.p.evaluate(() => window.__seen)).includes('F12'));
  await t.c.close();
  ok('signed out: F12 stopped, no request');
} finally { await browser.close(); server.close(); }
console.log('DEVTOOLS_GUARD_BROWSER ' + passed + ' checks passed');

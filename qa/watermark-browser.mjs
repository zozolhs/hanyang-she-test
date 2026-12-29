// Behaviour test (real browser, real pages and scripts): screen watermark (she-watermark.js).
// Server responses are mocked; nothing reaches Supabase.
//  - signed-in pages show name (login ID) and date/time, faint, diagonal, repeated, fixed
//  - the overlay never takes clicks or text selection; page controls still work
//  - it prints (PDF with background graphics off still carries it)
//  - signed-out pages and a session reset show none; the ONE-PAGE frame page shows it
//  - names are escaped (no markup injection through the display name)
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
const TOKEN = 'w'.repeat(35) + 'markTEST1';
const NAME = '홍길동<b>&"';
const ACCOUNT = {id: 'qa', login_id: 'qa.wm', name: NAME, role: 'admin', status: 'approved', permissions: {safety: true, nonconformity: true}};

async function open(page, {signedIn = true, boot = false} = {}) {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(([t, s, b, a]) => {
    if (s) sessionStorage.setItem('she_v24_opaque_session_test', t);
    if (b) sessionStorage.setItem('she_v24_boot_profile', JSON.stringify({t: t.slice(-16), at: Date.now(), p: a}));
  }, [TOKEN, signedIn, boot, ACCOUNT]);
  await c.route(/supabase\.co|posthog|jsdelivr|netlify/, r => r.abort());
  await c.route(/supabase\.co\/functions\/v1\/she-v24-auth/, async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204});
    const body = JSON.parse(r.request().postData() || '{}');
    let out = {account: ACCOUNT, ok: true};
    if (body.action === 'devtools_policy') out = {enabled: true, action: 'block', exempt: false};
    if (body.action === 'devtools_signal') out = {status: 'recorded'};
    return r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(out)}).catch(() => {});
  });
  await c.route(/supabase\.co\/functions\/v1\/she-v24-(?!auth)[a-z0-9-]+/, r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204}) : r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], total: 0, rows: []})}));
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + page);
  await p.waitForTimeout(2500);
  return {c, p, errors};
}
const svgText = p => p.evaluate(() => { const el = document.getElementById('sheWatermark'); if (!el) return null; const m = /data:image\/svg\+xml;charset=utf-8,([^"]+)/.exec(el.style.backgroundImage); return m ? decodeURIComponent(m[1]) : ''; });
let passed = 0; const ok = n => { passed++; console.log('PASS ' + n); };
try {
  // 1. signed-in page: overlay present, fixed, faint, rotated, with name, login ID and time
  let t = await open('nonconformity.html');
  const svg = await svgText(t.p);
  assert.ok(svg, 'watermark layer exists');
  assert.ok(svg.includes('홍길동&lt;b&gt;&amp;&quot; (qa.wm)'), 'escaped name and login id: ' + svg.slice(0, 400));
  assert.ok(!svg.includes('<b>'), 'no raw markup from the name');
  assert.match(svg, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/, 'date and time');
  assert.match(svg, /rotate\(-28/, 'diagonal');
  assert.match(svg, /fill-opacity="0\.13"/, 'faint');
  const st = await t.p.evaluate(() => { const s = getComputedStyle(document.getElementById('sheWatermark')); return {pe: s.pointerEvents, pos: s.position, rep: s.backgroundRepeat, us: s.userSelect, aria: document.getElementById('sheWatermark').getAttribute('aria-hidden')}; });
  assert.deepEqual(st, {pe: 'none', pos: 'fixed', rep: 'repeat', us: 'none', aria: 'true'});
  if (process.env.WM_SHOT) await t.p.screenshot({path: process.env.WM_SHOT});
  ok('signed-in page shows faint diagonal name/ID/date-time watermark');
  // 2. clicks and selection go to the page, not the overlay
  const hit = await t.p.evaluate(() => { const el = document.elementFromPoint(640, 450); return el && el.id !== 'sheWatermark'; });
  assert.ok(hit, 'elementFromPoint ignores the overlay');
  await t.p.evaluate(() => { const b = document.createElement('button'); b.id = 'qaBtn'; b.textContent = 'qa'; b.style.cssText = 'position:fixed;left:20px;top:200px;z-index:10'; b.onclick = () => { window.__clicked = (window.__clicked || 0) + 1; }; document.body.append(b); });
  await t.p.mouse.click(30, 210);
  assert.equal(await t.p.evaluate(() => window.__clicked), 1, 'button under the watermark is clickable');
  ok('overlay never intercepts clicks');
  // 3. print: emulated print keeps it visible, and a PDF without background graphics still carries it
  await t.p.emulateMedia({media: 'print'});
  assert.equal(await t.p.evaluate(() => getComputedStyle(document.getElementById('sheWatermark')).display), 'block');
  const withMark = (await t.p.pdf({format: 'A4', printBackground: false})).length;
  await t.p.evaluate(() => document.getElementById('sheWatermark').style.backgroundImage = 'none');
  const without = (await t.p.pdf({format: 'A4', printBackground: false})).length;
  assert.ok(withMark > without + 500, 'PDF carries the watermark: ' + withMark + ' vs ' + without);
  ok('watermark prints (PDF ' + withMark + ' bytes vs ' + without + ' without)');
  await t.p.emulateMedia({media: 'screen'});
  // 4. capture keys still pass straight through to the page (nothing is blocked)
  await t.p.evaluate(() => { window.__keys = []; window.addEventListener('keydown', e => window.__keys.push(e.code)); });
  for (const k of ['PrintScreen', 'Meta+Shift+KeyS', 'Meta+Shift+Digit3', 'Meta+Shift+Digit4', 'Meta+Shift+Digit5']) await t.p.keyboard.press(k);
  const keys = await t.p.evaluate(() => window.__keys);
  for (const k of ['PrintScreen', 'KeyS', 'Digit3', 'Digit4', 'Digit5']) assert.ok(keys.includes(k), 'key reaches page: ' + k);
  ok('screen capture keys are not stopped');
  // 5. session reset removes it
  await t.p.evaluate(() => document.dispatchEvent(new Event('she:session-reset')));
  assert.equal(await t.p.evaluate(() => !!document.getElementById('sheWatermark')), false);
  ok('session reset removes the watermark');
  assert.deepEqual(t.errors, []);
  await t.c.close();
  // 6. signed-out page: nothing
  t = await open('index.html', {signedIn: false});
  assert.equal(await t.p.evaluate(() => !!document.getElementById('sheWatermark')), false);
  ok('signed-out page shows no watermark');
  await t.c.close();
  // 7. ONE-PAGE frame page (no she-v24-index.js): uses this tab's saved profile for the same token
  t = await open('onepage-integrated.html', {boot: true});
  assert.ok((await svgText(t.p) || '').includes('(qa.wm)'), 'frame page watermark');
  await t.c.close();
  t = await open('onepage-integrated.html', {boot: false});
  assert.equal(await svgText(t.p), null, 'no saved profile, no watermark');
  await t.c.close();
  ok('ONE-PAGE page watermark from the same-session profile only');
  // 8. every page that signs in carries the script
  const pages = (await fs.readdir('.')).filter(f => f.endsWith('.html'));
  for (const f of pages) { const s = await fs.readFile(f, 'utf8'); if (/http-equiv="refresh"/.test(s)) continue;
    // 업체용 신청 화면은 로그인이 없어 표시할 이름도 없다. 로그인 코드가 들어오면 예외가 사라진다.
    if (f === 'newcomer-apply.html') { assert.doesNotMatch(s + await fs.readFile('newcomer-apply.js', 'utf8'), /she-v24-index|she_v24_opaque_session/, f); continue; }
    assert.match(s, /<script defer src="\.\/she-watermark\.js\?v=[\w.-]+"><\/script>/, f); }
  ok('all ' + pages.length + ' pages (minus redirects and the newcomer form, which has no EHS login) load the watermark script');
  console.log(passed + ' passed');
} finally { await browser.close(); server.close(); }

// Phone Back button on 위험성평가 (risk.html). The page used to carry its own copy of the main screen
// (the design before 2026-12-16) and Back showed it. Back must leave for the real previous page, or for
// index.html when risk.html was opened directly, and must never show a main screen inside risk.html.
//   RISK_ROOT=/path/to/checkout   checks another checkout;   RISK_SHOTS=/dir   saves screenshots
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const root = process.env.RISK_ROOT || process.cwd(), site = 'https://risk-back-qa.invalid/', ver = '2026-12-10T00:00:00.000Z';
const doc = {id: 'qa-doc', title: '검증 위험성평가', evalType: '최초 평가', itemCount: 1, displayCount: 1};
const item = {id: 'qa-1', docId: 'qa-doc', docName: doc.title, evalType: '최초 평가', taskTitle: '배관 설치 검증', hazardText: '낙하', measureText: '안전고리 체결', causeObj: '배관', itemNo: '1', rowNo: '10'};
const rows = {
  main_v10_meta: {id: 'main_v10_meta', documents: [doc], items: [{__v10Meta: true, chunkCount: 1, totalItems: 1}], users: [], updated_at: ver},
  main_v10_chunk_0: {id: 'main_v10_chunk_0', documents: [], items: [item], users: [], updated_at: ver}
};
const types = {html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css', svg: 'image/svg+xml'};

async function open({width = 390, role = 'viewer_admin'} = {}) {
  const context = await browser.newContext({viewport: {width, height: 800}, locale: 'ko-KR'});
  await context.addInitScript(() => sessionStorage.setItem('she_v24_opaque_session_test', 'q'.repeat(43)));
  await context.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (u.href.startsWith(site)) {
      const p = decodeURIComponent(u.pathname.slice(1));
      // Previous pages are plain stand-ins: only where Back lands matters here.
      if (['index.html', 'safety_menu.html', 'outside.html'].includes(p)) return route.fulfill({status: 200, contentType: types.html, body: `<!doctype html><title>${p}</title><h1>${p}</h1>`});
      try { return await route.fulfill({status: 200, contentType: types[p.split('.').pop()] || 'application/octet-stream', body: await fs.readFile(path.join(root, p))}); }
      catch { return route.fulfill({status: 404, body: ''}); }
    }
    if (u.hostname.endsWith('.supabase.co') && u.pathname.startsWith('/functions/v1/')) {
      const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json'};
      if (r.method() === 'OPTIONS') return route.fulfill({status: 204, headers, body: ''});
      let x = {}; try { x = r.postDataJSON() || {}; } catch {}
      const send = (data, status = 200) => route.fulfill({status, headers, body: JSON.stringify(data)});
      if (['me', 'presence', 'session_check', 'presence_ping'].includes(x.action)) return send({account: {id: 'qa', login_id: 'qa', name: '검증', status: 'approved', role, permissions: role === 'viewer_admin' ? {safety: true} : {}}, presence_ok: true});
      if (x.action === 'store_get') return send({row: rows[x.id] || null});
      if (x.action === 'store_get_batch') return send({rows: (x.ids || []).map(id => rows[id]).filter(Boolean)});
      return send({error: 'fixture unavailable'}, 400);
    }
    return route.fulfill({status: 200, contentType: u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: ''});
  });
  const page = await context.newPage(), dialogs = [], errors = [];
  page.on('dialog', d => { dialogs.push(d.message()); void d.dismiss(); });
  page.on('pageerror', e => errors.push(e.message));
  return {context, page, dialogs, errors};
}
const ready = page => page.waitForFunction(() => window.sheV32?.isRiskDataReady?.() && document.querySelector('main')?.getClientRects().length, {}, {timeout: 20000});
const at = page => page.evaluate(() => {
  const el = document.getElementById('shePortal');
  return {file: location.pathname.split('/').pop(), oldMain: !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'};
});
async function back(page) { await page.evaluate(() => { history.back(); }); await page.waitForTimeout(900); }
const enter = async (page, marker = true) => {
  await page.goto(site + 'safety_menu.html');
  await page.evaluate(m => { if (m) sessionStorage.setItem('she_nav_from_portal', 'risk.html'); location.href = 'risk.html?view=risk'; }, marker);
  await page.waitForURL('**/risk.html*'); await ready(page);
};
let failed = 0;
async function check(name, options, fn) {
  const s = await open(options);
  try { await fn(s); assert.deepEqual(s.errors, []); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message.split('\n').join(' ')); }
  if (process.env.RISK_SHOTS) await s.page.screenshot({path: path.join(process.env.RISK_SHOTS, name.replace(/\W+/g, '-') + '.png')}).catch(() => {});
  await s.context.close();
}
try {
  await check('safety menu to risk, one Back', {}, async ({page, dialogs}) => {
    await enter(page); await back(page);
    assert.deepEqual(await at(page), {file: 'safety_menu.html', oldMain: false}); assert.deepEqual(dialogs, []);
  });
  await check('document open, Back twice', {}, async ({page, dialogs}) => {
    await enter(page);
    await page.getByText(doc.title).first().click(); await page.waitForTimeout(300);
    await back(page); assert.deepEqual(await at(page), {file: 'risk.html', oldMain: false});
    await back(page); assert.deepEqual(await at(page), {file: 'safety_menu.html', oldMain: false}); assert.deepEqual(dialogs, []);
  });
  await check('reload, then Back', {}, async ({page, dialogs}) => {
    await enter(page); await page.reload(); await ready(page); await back(page);
    assert.deepEqual(await at(page), {file: 'safety_menu.html', oldMain: false}); assert.deepEqual(dialogs, []);
  });
  await check('opened directly, Back goes to index', {}, async ({page, dialogs}) => {
    await page.goto(site + 'outside.html'); await page.goto(site + 'risk.html'); await ready(page); await back(page);
    assert.deepEqual(await at(page), {file: 'index.html', oldMain: false}); assert.deepEqual(dialogs, []);
  });
  await check('opened directly, reload, Back goes to index', {}, async ({page}) => {
    await page.goto(site + 'outside.html'); await page.goto(site + 'risk.html'); await ready(page);
    await page.reload(); await ready(page); await back(page);
    assert.deepEqual(await at(page), {file: 'index.html', oldMain: false});
  });
  await check('history entry left by the old version', {}, async ({page}) => {
    await enter(page);
    await page.evaluate(() => { history.replaceState({hySheIndex: 'view', route: {view: 'portal', category: '전체', doc: null}}, ''); history.pushState({hySheIndex: 'view', route: {view: 'search', category: '전체', doc: null}}, ''); });
    await back(page); assert.deepEqual(await at(page), {file: 'index.html', oldMain: false});
  });
  for (const width of [390, 1440]) await check(`no risk permission ${width}px`, {width, role: 'viewer'}, async ({page}) => {
    await page.goto(site + 'risk.html'); await page.waitForTimeout(2500);
    const now = await at(page); assert.equal(now.oldMain, false);
    if (now.file === 'risk.html') assert.ok(await page.locator('#sheAuthOverlay').isVisible(), 'either the gate or the real main screen');
  });
  await check('desktop Back unchanged', {width: 1440}, async ({page, dialogs}) => {
    await enter(page); await back(page);
    assert.deepEqual(await at(page), {file: 'safety_menu.html', oldMain: false}); assert.deepEqual(dialogs, []);
  });
} finally { await browser.close(); }
assert.equal(failed, 0, failed + ' scenarios failed');

// Behaviour baseline for the 위험성평가 page (risk.html), driven through the real UI in a real browser.
// Records what a person sees and what the page sends for three roles and two widths: document list,
// opening a document, search, the item detail modal, editing and saving, and the old entry points that
// are kept for compatibility. The server is a fixture; nothing reaches Supabase.
//   node qa/risk-behavior-browser.mjs                  asserts the expected behaviour
//   RISK_COMPARE_ROOT=/path/to/old/checkout node ...   also requires identical records and screenshots
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none']});
const site = 'https://risk-qa.invalid/';
const ver = '2026-12-10T00:00:00.000Z';
const docs = [
  {id: 'qa-doc', title: '검증 위험성평가', evalType: '최초 평가', areaTag: 'FAB', fileName: 'qa.xlsx', revNo: 'Rev.1', revDate: '2026-12-01', itemCount: 3, displayCount: 3},
  {id: 'qa-doc2', title: '정기 점검 평가', evalType: '정기 평가', areaTag: 'SUP', fileName: 'qa2.xlsx', revNo: 'Rev.2', revDate: '2026-12-02', itemCount: 1, displayCount: 1}
];
const items = [
  {id: 'qa-1', docId: 'qa-doc', docName: docs[0].title, evalType: '최초 평가', taskTitle: '배관 설치 검증', hazardText: '낙하', measureText: '안전고리 체결', causeObj: '배관', itemNo: '1', rowNo: '10'},
  {id: 'qa-2', docId: 'qa-doc', docName: docs[0].title, evalType: '최초 평가', taskTitle: '덕트 운반', hazardText: '협착', measureText: '신호수 배치', causeObj: '지게차', itemNo: '2', rowNo: '11'},
  {id: 'qa-3', docId: 'qa-doc', docName: docs[0].title, evalType: '최초 평가', taskTitle: '고소 작업', hazardText: '추락', measureText: '안전대 착용', causeObj: '사다리', itemNo: '3', rowNo: '12'},
  {id: 'qa-4', docId: 'qa-doc2', docName: docs[1].title, evalType: '정기 평가', taskTitle: '배관 점검', hazardText: '전도', measureText: '정리정돈', causeObj: '바닥', itemNo: '1', rowNo: '5'}
];
const rows = {
  main_v10_meta: {id: 'main_v10_meta', documents: docs, items: [{__v10Meta: true, chunkCount: 1, totalItems: items.length}], users: [], updated_at: ver},
  main_v10_chunk_0: {id: 'main_v10_chunk_0', documents: [], items, users: [], updated_at: ver},
  main_v12_users_master: {id: 'main_v12_users_master', documents: [], items: [], users: [], updated_at: ver}
};
const types = {html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2'};

async function record(root, role, width) {
  const context = await browser.newContext({viewport: {width, height: 900}, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce'});
  const log = [], errors = [], shots = {}, reads = new Set();
  // Freeze transitions so screenshots are comparable run to run.
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}'; document.head.append(st); }));
  if (role !== 'guest') await context.addInitScript(() => sessionStorage.setItem('she_v24_opaque_session_test', 'q'.repeat(43)));
  await context.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (u.href.startsWith(site)) {
      const p = decodeURIComponent(u.pathname.slice(1));
      if (p.includes('..')) return route.fulfill({status: 404, body: ''});
      try { return await route.fulfill({status: 200, contentType: types[p.split('.').pop()] || 'application/octet-stream', body: await fs.readFile(path.join(root, p))}); }
      catch { log.push('404 ' + p); return route.fulfill({status: 404, body: ''}); }
    }
    if (u.hostname === 'ahmqthuympannqsrszvv.supabase.co' && u.pathname.startsWith('/functions/v1/')) {
      const headers = {'access-control-allow-origin': '*', 'content-type': 'application/json'};
      if (r.method() === 'OPTIONS') return route.fulfill({status: 204, headers, body: ''});
      let x = {}; try { x = r.postDataJSON() || {}; } catch {}
      const a = x.action, fn = u.pathname.split('/').pop(), send = (data, status = 200) => route.fulfill({status, headers, body: JSON.stringify(data)});
      if (role === 'guest') return send({error: 'QA no session'}, 401);
      if (['me', 'presence', 'session_check', 'presence_ping'].includes(a)) return send({account: {id: 'qa', login_id: 'qa', name: '검증 담당자', status: 'approved', role, permissions: {safety: true, safety_write: role !== 'viewer_admin'}}, presence_ok: true});
      if (a === 'store_get') { reads.add(x.id); return send({row: rows[x.id] || null}); }
      if (a === 'store_get_batch') { (x.ids || []).forEach(id => reads.add(id)); return send({rows: (x.ids || []).map(id => rows[id]).filter(Boolean)}); }
      if (a === 'safety_import_part') { log.push(`write ${fn}:${a} part=${x.part_index}/${x.part_count} mode=${x.import_mode} base=${x.base_meta_updated_at} docs=${x.document?.documents?.length} items=${JSON.stringify(x.items)}`); return send({ok: true}); }
      if (a === 'safety_snapshot_commit') { log.push(`write ${fn}:${a}`); return send({ok: true, total_items: items.length}); }
      log.push(`other ${fn}:${a}`);
      return send({error: 'fixture unavailable'}, 400);
    }
    return route.fulfill({status: 200, contentType: u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: ''});
  });
  const page = await context.newPage();
  await page.clock.install({time: new Date('2026-12-18T10:00:00+09:00')});
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { log.push('dialog ' + d.type() + ': ' + d.message()); void (d.type() === 'confirm' ? d.accept() : d.dismiss()); });
  const shot = async name => {
    await page.evaluate(() => document.activeElement?.blur?.()); await page.waitForTimeout(600);
    const png = await page.screenshot({fullPage: false, animations: 'disabled', caret: 'hide'});
    shots[name] = png;
    if (process.env.RISK_SHOTS) await fs.writeFile(path.join(process.env.RISK_SHOTS, `${path.basename(root)}-${role}-${name}.png`), png);
  };
  const view = () => page.evaluate(() => {
    const visible = el => el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
    const modals = [...document.querySelectorAll('[id$="Modal"],dialog')].filter(visible).map(m => m.id || m.className);
    return {modals, text: document.body.innerText.replace(/\s+/g, ' ').replace(/(오전|오후) \d+:\d+:\d+/g, '$1 시각').trim().slice(0, 4000), cards: [...new Set([...document.querySelectorAll('[data-item-id]')].filter(visible).map(n => n.dataset.itemId))].sort()};
  });
  const out = {steps: {}}, retired = [];
  await page.goto(site + 'risk.html', {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => window.SHEIndex && window.sheV32);
  if (role === 'guest') {
    await page.waitForFunction(() => !document.getElementById('sheAuthOverlay').classList.contains('hidden'));
    out.steps.gate = await view(); await shot('gate');
  } else {
    await page.waitForFunction(() => window.sheV32.isRiskDataReady(), {}, {timeout: 20000});
    out.steps.home = await view(); await shot('home');
    await page.getByText('검증 위험성평가', {exact: false}).first().click();
    await page.waitForTimeout(300); out.steps.openDoc = await view(); await shot('openDoc');
    await page.fill('#searchInput', '배관'); await page.press('#searchInput', 'Enter');
    await page.waitForTimeout(1800); out.steps.search = await view(); await shot('search');
    await page.locator('[data-item-id="qa-1"]').first().click();
    await page.waitForTimeout(300); out.steps.detail = await view(); await shot('detail');
    out.steps.editButtonVisible = await page.locator('#toggleEditModeBtn').isVisible();
    if (out.steps.editButtonVisible) await page.click('#toggleEditModeBtn');
    else await page.evaluate(() => window.saveItemEdit({preventDefault() {}})); // a viewer can't reach the form; the save entry point must refuse
    await page.waitForTimeout(300); out.steps.edit = await view(); await shot('edit');
    if (await page.locator('#modalEditForm').isVisible()) {
      await page.fill('#editMeasureText', '안전고리 체결 + 2인 1조');
      await page.locator('#modalEditForm button[type="submit"]').first().click();
      await page.waitForTimeout(2500); out.steps.saved = await view(); await shot('saved');
    }
    out.steps.status = await page.evaluate(() => (document.getElementById('sheSafetySyncStatus')?.textContent || '').replace(/(오전|오후) \d+:\d+:\d+/g, '$1 시각'));
    await page.keyboard.press('Escape');
    out.steps.legacy = await page.evaluate(() => {
      const r = {};
      for (const name of ['isServerAdmin', 'requireServerAdmin']) {
        try { r[name] = String(window[name]?.({preventDefault() {}})); } catch (e) { r[name] = 'throw ' + e.message; }
      }
      return r;
    });
    await page.evaluate(() => { document.querySelectorAll('[id$="Modal"]').forEach(m => m.classList.add('hidden')); window.openAdminModal('excel'); });
    await page.waitForTimeout(300); out.steps.adminExcel = await view(); await shot('adminExcel');
    await page.evaluate(() => document.querySelectorAll('[id$="Modal"]').forEach(m => m.classList.add('hidden')));
    // The account, password and logout controls live on the main screen; this page has the common header and menu.
    out.steps.shell = await page.evaluate(() => ({
      home: document.querySelector('.portal-header > a')?.getAttribute('href'),
      oldControls: document.querySelectorAll('#sheLogoutBtn,#sheV24PasswordChange,#sheMobileMenuToggle,button[title="현재 계정 및 업무 권한 상세보기"]').length,
      current: document.querySelector('[data-ehs-workspace="risk"] .side-current')?.dataset.ehsModule,
      locked: document.querySelector('[data-ehs-workspace="risk"] [data-ehs-module="safety"]')?.disabled,
    }));
    // The retired name+birthdate gate, master password and local member list must stay removed.
    retired.push(...await page.evaluate(() => ['openWorkerGateModal', 'handleWorkerGateSubmit', 'openServerAdminAuthModal', 'handleServerAdminPasswordSubmit', 'quickSwitchToServerAdmin', 'approvePendingUser', 'deleteUserById', 'clearSampleTestUsers', 'switchActiveUser', 'renderUserList']
      .filter(n => typeof window[n] === 'function').concat(['workerGateModal', 'serverAdminAuthModal', 'loginSwitchModal', 'userEditModal', 'adminTab_users', 'accessDeniedOverlay'].filter(id => document.getElementById(id)))));
  }
  out.log = log; out.errors = errors; out.shots = shots;
  Object.defineProperty(out, 'retired', {value: retired, enumerable: false}); // checked on the new code only
  Object.defineProperty(out, 'reads', {value: [...reads].sort(), enumerable: false});
  await context.close();
  return out;
}

// Screens count as the same when no more than 0.1% of pixels differ by more than 16 levels in any
// channel: text anti-aliasing in a focused input varies by 1-2 levels from run to run.
async function pixelDiff(a, b) {
  if (a.equals(b)) return {changed: 0, total: 1};
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ([x, y]) => {
      const load = async src => { const img = new Image(); img.src = 'data:image/png;base64,' + src; await img.decode(); const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height); };
      const [p, q] = [await load(x), await load(y)];
      if (p.width !== q.width || p.height !== q.height) return {changed: Infinity, total: 0};
      let changed = 0;
      for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - q.data[i]) > 16 || Math.abs(p.data[i + 1] - q.data[i + 1]) > 16 || Math.abs(p.data[i + 2] - q.data[i + 2]) > 16) changed++;
      return {changed, total: p.width * p.height};
    }, [a.toString('base64'), b.toString('base64')]);
  } finally { await page.close(); }
}

const scenarios = [['super_admin', 1440], ['viewer_admin', 390], ['guest', 1440]];
const compareRoot = process.env.RISK_COMPARE_ROOT;
try {
  for (const [role, width] of scenarios) {
    const now = await record(process.cwd(), role, width);
    assert.deepEqual(now.errors, [], role + ' page errors');
    assert.ok(!now.log.some(l => l.startsWith('404 ')), 'missing files: ' + now.log.filter(l => l.startsWith('404 ')));
    if (role === 'guest') assert.ok(now.steps.gate.text.length > 0);
    else {
      assert.ok(now.steps.home.text.includes('검증 위험성평가') && now.steps.home.text.includes('정기 점검 평가'));
      assert.deepEqual(now.steps.search.cards.sort(), ['qa-1', 'qa-4']);
      assert.ok(now.steps.detail.modals.includes('itemDetailModal') && now.steps.detail.text.includes('안전고리 체결'));
      assert.deepEqual(now.retired, [], 'retired legacy code is back');
      assert.deepEqual(now.reads, ['main_v10_chunk_0', 'main_v10_meta'], 'only the risk rows are read (not the retired member list)');
      assert.deepEqual(now.steps.shell, {home: 'index.html', oldControls: 0, current: 'safety', locked: false});
      if (role === 'super_admin') {
        assert.equal(now.steps.legacy.isServerAdmin, 'true');
        const parts = now.log.filter(l => l.includes('safety_import_part'));
        assert.equal(parts.length, 1); assert.ok(parts[0].includes('안전고리 체결 + 2인 1조') && parts[0].includes(`base=${ver}`) && parts[0].includes('mode=snapshot') && parts[0].includes('docs=2'));
        assert.ok(now.log.includes('write she-v24-store:safety_snapshot_commit'));
        assert.ok(now.steps.adminExcel.modals.includes('adminModal'), JSON.stringify(now.steps.adminExcel.modals));
      } else {
        assert.equal(now.steps.legacy.isServerAdmin, 'false');
        assert.ok(!now.log.some(l => l.startsWith('write ')), 'viewer must not write');
        assert.equal(now.steps.editButtonVisible, false);
        assert.ok(now.log.includes('dialog alert: SAFETY 수정 권한이 없습니다.'));
        assert.ok(!now.steps.adminExcel.modals.includes('adminModal'));
      }
    }
    if (compareRoot) {
      const before = await record(compareRoot, role, width);
      if (process.env.RISK_DUMP) { await fs.writeFile(`/tmp/chk/now-${role}.json`, JSON.stringify({...now, shots: 0}, null, 1)); await fs.writeFile(`/tmp/chk/before-${role}.json`, JSON.stringify({...before, shots: 0}, null, 1)); }
      assert.deepEqual({...now, shots: Object.keys(now.shots)}, {...before, shots: Object.keys(before.shots)}, `${role} ${width}: behaviour differs from ${compareRoot}`);
      for (const name of Object.keys(now.shots)) {
        const d = await pixelDiff(now.shots[name], before.shots[name]);
        assert.ok(d.changed <= d.total * 0.001, `${role} ${width} screen "${name}" differs from ${compareRoot}: ${d.changed} of ${d.total} pixels`);
      }
      console.log(`SAME_AS_BEFORE ${role} ${width}px: ${Object.keys(now.shots).length} screenshots, ${now.log.length} requests/dialogs`);
    }
    console.log(`PASS risk behaviour ${role} ${width}px`);
  }
} finally { await browser.close(); }

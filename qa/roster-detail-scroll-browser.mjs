// 휴대폰 연명부 간편 조회: 인원 상세정보의 어디를 밀어도 화면이 스크롤된다 (2026-12-26).
// Real touch drags on the real page. Synthetic data only; every server request is replaced.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core');
const root = process.cwd(), types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'};
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, {'Content-Type': types[path.extname(f)] || 'application/octet-stream'}).end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}/`;
const items = Array.from({length: 60}, (_, i) => ({uid: 'qa-' + i, workerNo: String(100000 + i), name: '가상근로자' + i, birth: '900101', phone: '01000000000', company: '가상업체', job: '배관공', process: '배관', educationBatch: '1차', eduCommon: '2026-11-01 8h', notes: '가상 테스트'}));
const row = {id: 'main_v1_roster_master', updated_at: '2026-12-09T00:00:00.000Z', documents: [{__schema: 'hanyang_roster_v1', itemCount: items.length}], users: [], items};
const history = {accident_allowed: true, penalty_allowed: true, held: false,
  accidents: Array.from({length: 4}, (_, i) => ({occurred_on: '2026-11-0' + (i + 1), circumstance: '가상 사고 내용 '.repeat(8)})),
  penalties: [{id: 'p1', level: '1OUT', issued_on: '2026-11-05', reason: '가상 사유'}]};

const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : fs.existsSync('/opt/pw-browsers/chromium') ? {executablePath: '/opt/pw-browsers/chromium'} : {channel: 'chrome'});
try {
  for (const viewport of [{width: 390, height: 844}, {width: 360, height: 640}]) {
    const context = await browser.newContext({viewport, isMobile: true, hasTouch: true, timezoneId: 'Asia/Seoul', locale: 'ko-KR'}), page = await context.newPage(), errors = [], at = viewport.width + 'x' + viewport.height;
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => sessionStorage.setItem('she_v24_opaque_session_test', 'a'.repeat(43)));
    await page.route('**/*', r => {
      const q = r.request();
      if (q.url().startsWith(site)) return r.continue();
      if (!q.url().includes('.supabase.co/functions/')) return r.abort();
      const headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': '*, authorization, content-type'};
      if (q.method() === 'OPTIONS') return r.fulfill({status: 204, headers, body: ''});
      const {action} = q.postDataJSON() || {};
      return r.fulfill({headers, json: action === 'store_get' ? {row, roster_delta_v2: true} : action === 'worker_history' ? history : action === 'health_flags' ? {flags: []}
        : {account: {id: 'qa', login_id: 'qa', name: '가상 담당자', status: 'approved', role: 'super_admin', permissions: {roster: true, accident: true, penalty: true}}}});
    });
    await page.goto(site + 'roster.html');
    await page.locator('#sheSmartMode').click();
    await page.locator('.she-smart-person-main').first().tap();
    await page.locator('#sheRosterDetail .she-perf-row').first().waitFor();
    const cdp = await context.newCDPSession(page);
    const drag = async (x, y, distance) => {
      const before = await page.evaluate(() => scrollY);
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
      await touch('touchStart', [{x, y}]);
      for (let i = 1; i <= 10; i++) { await touch('touchMove', [{x, y: y + distance * i / 10}]); await page.waitForTimeout(16); }
      await touch('touchEnd', []); await page.waitForTimeout(150);
      return await page.evaluate(() => scrollY) - before;
    };
    const top = async () => { await page.evaluate(() => document.getElementById('sheRosterDetail').scrollIntoView({block: 'start', behavior: 'instant'})); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
    await top();
    const box = await page.locator('#sheRosterDetail').boundingBox();
    const moved = {};
    for (const [name, x] of [['left edge', 2], ['left', box.x + 20], ['centre', viewport.width / 2], ['right', box.x + box.width - 20]])
      for (const part of [.45, .8]) { await top(); moved[`${name} ${part}`] = await drag(x, viewport.height * part, -200); }
    // A drag that starts on a control (닫기, a history row) and a drag back up scroll too.
    for (const sel of ['.she-smart-detail-head button', '.she-perf-row']) {
      await top(); const el = page.locator('#sheRosterDetail ' + sel).first(); await el.scrollIntoViewIfNeeded();
      const b = await el.boundingBox(); moved[sel] = await drag(b.x + b.width / 2, b.y + b.height / 2, sel.includes('row') ? 150 : -40);
    }
    console.log(at, JSON.stringify(moved));
    for (const [name, d] of Object.entries(moved)) assert.ok(Math.abs(d) >= 25, `${at}: dragging "${name}" moved the page ${d}px`);
    assert.ok(await page.locator('#sheRosterDetail').isVisible(), 'dragging does not close the detail');
    // A short result list (one person found) has nothing to scroll inside, so a drag on it must move the page.
    const list = page.locator('#sheSmartList');
    await list.evaluate(e => { while (e.children.length > 1) e.lastChild.remove(); e.scrollIntoView({block: 'center', behavior: 'instant'}); });
    const lb = await list.boundingBox(), listMoved = await drag(lb.x + lb.width / 2, lb.y + lb.height / 2, 150);
    assert.ok(Math.abs(listMoved) >= 25, `${at}: dragging a one-person result list moved the page ${listMoved}px`);
    assert.deepEqual(errors, []); await context.close();
  }
  console.log('PASS roster detail scrolls wherever it is touched');
} finally { await browser.close(); server.close(); }

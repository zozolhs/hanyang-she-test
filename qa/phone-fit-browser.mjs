// 휴대폰에서 밀지 않고 보기: 현장기준(OPS) 목록·본문과 교육일정 상세 달력 (2026-12-26).
// Synthetic data only; the session script or every request to the server is replaced, so nothing reaches the live server.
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

// A long document: text, a 21-row 8-column table with merged first cells, and text again.
const rows = 21, cols = 8, cells = [];
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  if (c === 0 && r > 0) { if (r % 5 === 1) cells.push([r, 0, Math.min(5, rows - r), 1, '직종' + r]); continue; }
  cells.push([r, c, 1, 1, r ? '방진마스크(1급이상)' + r : '머리글' + c]);
}
const table = {rows, cols, start: 3, end: 4, before: '', after: '', cells};
const text = i => `${i} 작업 전 안전대 체결 상태와 안전난간 설치 여부를 확인하고 이상이 있으면 즉시 작업을 중지한다.`;
const body = ['□ 목적', text(1), text(2), cells.map(c => c[4]).join(' '), '□ 기타', ...Array.from({length: 24}, (_, i) => text(i + 3))].join('\n');
const list = Array.from({length: 60}, (_, i) => ({document_no: '보호구-' + String(i + 1).padStart(2, '0'), title: '시험 기준 ' + (i + 1), category: i % 2 ? '보호구' : '공도구', revision: 'Rev.08', printed_page: i + 1}));
const record = {...list[0], revision_date: '2024-11-25', pdf_page: 20, source_name: '시험', body, extracted_tables: [table]};
const stub = `(()=>{const profile={status:'approved',role:'worker',name:'시험',permissions:{}};window.SHESEC={profile,permit:()=>true,routineCheckDue:()=>false,guard:async()=>({ok:true,profile}),
 edge:async(n,o)=>o.json.action==='list'?{rows:${JSON.stringify(list)}}:{record:{...${JSON.stringify(record)},document_no:o.json.document_no}}};})();`;

const events = [];
for (const day of [14, 15, 16, 17, 18, 21, 22, 23]) for (const [time, title] of [['07:00', '특별교육 (공통)'], ['13:00', '오후 특별교육 (허가)']])
  events.push({id: `e${day}${time}`, kind: 'education', category: 'special', title, educationBatch: '3차', date: '2026-12-' + day, startTime: time, endTime: '15:00', hours: 4, status: 'completed', attendeeIds: [], attendeeKeys: [], attendees: [], courses: []});

const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : fs.existsSync('/opt/pw-browsers/chromium') ? {executablePath: '/opt/pw-browsers/chromium'} : {channel: 'chrome'});
async function open(viewport, real) {
  const phone = viewport.width < 768, context = await browser.newContext({viewport, isMobile: phone, hasTouch: phone, timezoneId: 'Asia/Seoul', locale: 'ko-KR'}), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  if (real) await page.addInitScript(() => sessionStorage.setItem('she_v24_opaque_session_test', 'fixture'));
  await page.route('**/*', r => {
    const url = r.request().url();
    if (url.startsWith(site)) return !real && url.includes('/she-v24-index.js') ? r.fulfill({contentType: 'text/javascript', body: stub}) : !real && url.includes('/she-watermark.js') ? r.fulfill({contentType: 'text/javascript', body: ''}) : r.continue();
    if (real && url.includes('.supabase.co/')) return r.fulfill({headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}, json: {account: {id: 'qa', name: 'QA', status: 'approved', role: 'viewer_admin', permissions: {education_schedule: true}}, workers: [], data: {events, reports: []}, updated_at: '2026-12-01T01:00:00Z'}});
    return r.abort();
  });
  return {context, page, errors};
}
const settle = page => page.evaluate(() => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 60)));
const fits = async (page, what) => {
  const m = await page.evaluate(() => ({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight,
    side: [...document.querySelectorAll('.table-scroll,.st-table-wrap')].filter(e => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).length}));
  assert.ok(m.w <= m.iw && m.h <= m.ih && !m.side, `${what}: ${JSON.stringify(m)}`);
};
try {
  for (const viewport of [{width: 390, height: 844}, {width: 360, height: 640}]) {
    const {context, page, errors} = await open(viewport), at = viewport.width + 'x' + viewport.height;
    await page.goto(site + 'site-standards.html'); await page.locator('#stRows .post-link').first().waitFor(); await settle(page);
    // 목록: 넘기면서 60건이 한 번씩 모두 보인다.
    const seen = [], next = page.locator('#stList .fit-pager button').last();
    for (;;) { await fits(page, at + ' list'); seen.push(...await page.locator('#stRows .post-link:visible').allTextContents()); if (await next.isDisabled()) break; await next.click(); await settle(page); }
    assert.deepEqual(seen, list.map(r => r.title));
    await page.locator('#stSearch').fill('시험'); await page.locator('#stFind').click(); await settle(page);
    assert.match(await page.locator('#stList .fit-pager span').innerText(), /^1 \//, 'a search starts at the first page');
    // 본문: 줄이 잘리지 않고, 모든 줄이 한 번은 온전히 보이고, 이어지는 표에는 머리글이 다시 나온다.
    await page.locator('#stRows .post-link').first().click(); await page.locator('#stDetail').waitFor(); await settle(page);
    for (const font of ['', '#stFontUp']) {
      if (font) { await page.locator(font).click(); await settle(page); }
      const on = page.locator('#stDetail .fit-pager button').last(), whole = new Set(); let total = 0, pages = 0, repeated = 0;
      for (;;) {
        pages++; await fits(page, at + ' document');
        const v = await page.evaluate(() => {
          const f = document.querySelector('.fit-window').getBoundingClientRect(), top = f.top + document.querySelector('.fit-head').offsetHeight, walk = document.createTreeWalker(document.getElementById('stBody'), NodeFilter.SHOW_TEXT), range = document.createRange(), whole = [], cut = []; let n = 0;
          while (walk.nextNode()) { range.selectNodeContents(walk.currentNode); for (const r of range.getClientRects()) { const k = n++; if (r.bottom <= top + 1.5 || r.top >= f.bottom - 1.5) continue; (r.top >= top - 1.5 && r.bottom <= f.bottom + 1.5 ? whole : cut).push(k); } }
          return {n, whole, cut, head: document.querySelector('.fit-head').textContent};
        });
        assert.deepEqual(v.cut, [], `${at} page ${pages} cuts a line`); v.whole.forEach(k => whole.add(k)); total = v.n; if (v.head) { repeated++; assert.match(v.head, /머리글0.*머리글7/); }
        if (await on.isDisabled()) break; await on.click(); await settle(page);
      }
      assert.equal(whole.size, total, at + ' every line is shown'); assert.ok(pages > 1 && repeated > 0);
      while (await page.locator('#stDetail .fit-pager button').first().isEnabled()) await page.locator('#stDetail .fit-pager button').first().click();
    }
    await page.locator('#stMobileBack').click(); await page.locator('#stList').waitFor(); await settle(page); await fits(page, at + ' back to list');
    assert.deepEqual(errors, []); await context.close();

    // 교육일정 상세 달력: 7일이 화면 너비 안에, 한 달이 화면 높이 안에 들어온다.
    const cal = await open(viewport, true), p = cal.page;
    await p.goto(site + 'dashboard.html?scope=education_schedule'); await p.locator('#monthCompact .has-event').first().waitFor();
    await p.locator('#monthMode').click(); await p.waitForFunction(() => Math.abs(document.querySelector('.calendar-card').getBoundingClientRect().top) < 3); // scrolls into place
    const m = await p.evaluate(() => { const g = document.getElementById('calendarGrid').getBoundingClientRect(), s = document.querySelector('.calendar-scroll'); return {left: g.left, right: g.right, top: g.top, bottom: g.bottom, scroll: s.scrollWidth - s.clientWidth, w: innerWidth, h: innerHeight, page: document.documentElement.scrollWidth}; });
    assert.ok(m.left >= 0 && m.right <= m.w && m.scroll <= 0 && m.page <= m.w && m.top >= 0 && m.bottom <= m.h, `${at} calendar ${JSON.stringify(m)}`);
    assert.deepEqual(await p.locator('.cal-event').first().evaluate(e => [e.dataset.time, e.dataset.short, e.textContent]), ['07:00', '3차 공통', '07:00 · 3차 특별교육 (공통)']);
    await p.locator('.cal-event').first().click(); await p.locator('#dayAgendaModal').waitFor(); await p.locator('#dayAgendaCloseBtn').click();
    await p.locator('#monthMode').click(); assert.equal(await p.locator('#monthCompact').isVisible(), true);
    assert.equal(await p.locator('.cal-fit').count(), 0); assert.deepEqual(cal.errors, []); await cal.context.close();
    console.log(`PASS ${at}: standards list and document, detailed calendar`);
  }
  // PC는 그대로: 넘김 버튼도 줄인 달력도 없다.
  const pc = await open({width: 1440, height: 900}); await pc.page.goto(site + 'site-standards.html'); await pc.page.locator('#stRows .post-link').first().waitFor(); await settle(pc.page);
  assert.equal(await pc.page.locator('#stRows .post-link:visible').count(), 60); assert.equal(await pc.page.locator('.fit-pager:visible').count(), 0);
  await pc.page.locator('#stRows .post-link').first().click(); await pc.page.locator('#stDetail').waitFor(); await settle(pc.page);
  assert.equal(await pc.page.locator('.fit-pager:visible').count(), 0); assert.equal(await pc.page.locator('.fit-window').evaluate(e => e.style.height), ''); assert.deepEqual(pc.errors, []);
  const wide = await open({width: 1440, height: 900}, true); await wide.page.goto(site + 'dashboard.html?scope=education_schedule'); await wide.page.locator('#calendarGrid .cal-event').first().waitFor();
  assert.equal(await wide.page.locator('.cal-fit').count(), 0); assert.deepEqual(wide.errors, []);
  console.log('PASS 1440: unchanged');
} finally { await browser.close(); server.close(); }

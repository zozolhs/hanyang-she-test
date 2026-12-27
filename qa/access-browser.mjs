// 접근성·휴대폰 검사 (실제 브라우저, 가짜 서버 응답): 모든 화면을 PC와 휴대폰 크기로 열어
//   1. axe-core WCAG 2.1 AA와 권장 규칙 위반 0건
//   2. 휴대폰에서 누르는 곳 40px 이상, 입력 글자 16px 이상 (iOS 자동 확대 방지)
//   3. 가로로 넘치지 않음, 스크립트 오류 없음
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const axe = await fs.readFile(req.resolve('axe-core/axe.min.js'), 'utf8');
const PAGES = ['index', 'risk', 'health_menu', 'health_check', 'health_followup', 'safety_menu', 'nonconformity', 'recurrence', 'performance', 'performance-detail.html?tab=accident',
  'performance-detail.html?tab=penalty', 'statistics', 'theme-check', 'site-standards', 'safety-library', 'law', 'national-law', 'kosha-resources.html?mode=smart', 'community.html?board=announcements', 'weather', 'ehs-preview.html?module=library'];
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png'};
const server = http.createServer(async (q, res) => {
  try {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); if (p.includes('..')) throw 0;
    const b = await fs.readFile(path.join(process.cwd(), p)); res.writeHead(200, {'content-type': types[p.split('.').pop()] || 'application/octet-stream'}); res.end(b);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'};
const account = {id: 'qa', name: '검증', role: 'super_admin', status: 'approved', permissions: {}};
const empty = {rows: [], items: [], cases: [], workers: [], documents: [], list: [], events: [], total: 0, active: 3, retest: 1, overdue: 0, due: 0};
const problems = [];
async function check(page, phone) {
  const context = await browser.newContext(phone ? {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, bypassCSP: true} : {viewport: {width: 1440, height: 900}, bypassCSP: true});
  await context.addInitScript(() => { try { sessionStorage.setItem('she_v24_opaque_session_test', 'a'.repeat(43)); } catch { /* 외부 화면 틀 */ } });
  await context.route(u => !u.href.startsWith(base) && !/^(blob|data):/.test(u.href), r => r.abort());
  await context.route(/supabase\.co\/functions\/v1\//, r => r.fulfill({headers, json: /she-v24-auth/.test(r.request().url()) ? {account} : empty}));
  const p = await context.newPage(), errors = [], name = page + (phone ? ' (휴대폰)' : ' (PC)');
  p.on('pageerror', e => errors.push(e.message));
  try {
    await p.goto(base + (page.includes('.html') ? page : page + '.html'), {waitUntil: 'load'});
    await p.waitForFunction(() => window.SHESEC?.profile, null, {timeout: 10000});
    await p.waitForTimeout(700);
    await p.evaluate(axe);
    const found = await p.evaluate(async phone => {
      const result = await window.axe.run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']});
      const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + e.className) + ' "' + (e.textContent || '').trim().slice(0, 14) + '"';
      const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({visibilityProperty: true, opacityProperty: true}); };
      const out = result.violations.map(v => v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', '));
      if (phone) {
        for (const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,summary')) {
          if (!seen(e)) continue;
          const box = (e.matches('[type=checkbox],[type=radio]') && e.closest('label') || e).getBoundingClientRect();
          const min = e.matches('[type=checkbox],[type=radio]') ? 24 : 40;
          if (Math.min(box.width, box.height) < min - .5) out.push(`누르는 곳 ${Math.round(box.width)}x${Math.round(box.height)}: ${name(e)}`);
          if (e.matches('input:not([type=checkbox],[type=radio]),select') && parseFloat(getComputedStyle(e).fontSize) < 16) out.push('입력 글자 16px 미만: ' + name(e));
        }
      }
      if (document.documentElement.scrollWidth > innerWidth) out.push('가로로 넘침 ' + (document.documentElement.scrollWidth - innerWidth) + 'px');
      return out;
    }, phone);
    for (const x of [...found, ...errors.map(e => '스크립트 오류: ' + e)]) problems.push(name + ' ' + x);
  } catch (e) { problems.push(name + ' 열지 못함: ' + e.message.split('\n')[0]); }
  await context.close();
}
try {
  const jobs = PAGES.flatMap(p => [[p, false], [p, true]]);
  await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) await check(...j); }));
  assert.deepEqual(problems, []);
  console.log(`PASS access: ${PAGES.length} pages on PC and phone, 0 WCAG violations, touch targets, input size, no overflow`);
} finally { await browser.close(); server.close(); }

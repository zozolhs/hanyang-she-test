// OPS detail: redrawn pictures under the text, on PC and phone, under the page's own CSP.
// Pictures here are made up; the real ones are not in this public repository.
// Optional: SP_PACK=<pack.json> SP_RECORDS=<{document_no: record}.json> SP_DOCS=<문서번호,...> SP_OUT=<directory> takes screenshots with the real pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core');
const root = process.cwd(), OUT = process.env.SP_OUT;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'};
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, {'Content-Type': types[path.extname(f)] || 'application/octet-stream'}).end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : fs.existsSync('/opt/pw-browsers/chromium') ? {executablePath: '/opt/pw-browsers/chromium'} : {channel: 'chrome'});
const blank = await browser.newPage();
const image = await blank.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#8ab'; x.fillRect(0, 0, 400, 300); return c.toDataURL('image/webp'); });
await blank.close();
const pictures = {
  '시험-01': [
    {caption: '이름표와 지시선', image, tags: [{t: '단부 인식대', c: 'pt', x: 40, y: 40, dx: 10, dy: -20}, {t: '<b>금지</b>', c: 'no', x: 50, y: 80, dx: 0, dy: 0}]},
    {caption: '표시', image, tags: [{t: '', c: 'ring', x: 50, y: 50, r: 12}, {t: '', c: 'no', x: 20, y: 20, r: 9}, {t: '', c: 'hit', x: 80, y: 60, r: 9}]},
    {caption: '바깥 주소', image: 'https://example.com/x.webp', tags: []}],
  '시험-02': null, '시험-03': [], '시험-04': [{caption: '그림', image, tags: []}], '시험-05': [{caption: '그림', image, tags: []}], '시험-06': []};
// 겹치는 글 정리: 0 번호부터의 줄. '' hides, text replaces; a table goes when its first line is listed.
const cell = (r, c, t) => [r, c, 1, 1, t];
const body = ['□ 기준', '본문 한 줄', '사진 이름 하나     사진 이름 둘', '② 지킬 내용      【사진 이름】', '사진 칸 하나', '남는 표 글', '남는 칸     남는 칸 둘     표 아래 사진 이름', '마지막 줄'].join('\n');
const extracted_tables = [{start: 4, end: 6, rows: 1, cols: 2, cells: [cell(0, 0, '사진 칸 하나'), cell(0, 1, '남는 표 글')]}, {start: 6, end: 7, rows: 1, cols: 2, after: '표 아래 사진 이름', cells: [cell(0, 0, '남는 칸'), cell(0, 1, '남는 칸 둘')]}];
// Scattered text redrawn as steps and a table; a line cut by the page width; a note inside a heading.
const flowBody = ['□ 절차 * 덧붙임', '신청      점검', '담당 가      불량', '일반      결속', '① 앞 줄에서', '이어지는 글', '* 참고', '나. 표시   하나     둘', '【작은 제목】', '- 항목'].join('\n');
const edits = {length: body.length, lines: {2: '', 3: '② 지킬 내용', 4: ''}, tables: {6: ''}};
const records = {'시험-01': {body, extracted_tables, picture_edits: edits}, '시험-02': {body, extracted_tables, picture_edits: edits}, '시험-03': {body, extracted_tables, picture_edits: edits},
  '시험-04': {body: body + ' 개정', extracted_tables, picture_edits: edits}, '시험-05': {body, extracted_tables, picture_edits: {length: body.length, lines: {2: 7}}},
  '시험-06': {body: flowBody, extracted_tables: [], picture_edits: {length: flowBody.length, lines: {}, blocks: [{start: 1, end: 3, parts: [{flow: [['담당 가', '신청', '', 0], ['', '점검', '불량 → 신청', 1]]}, '* 함께 볼 글']}, {start: 3, end: 4, parts: [{rows: 1, cols: 2, cells: [cell(0, 0, '일반'), cell(0, 1, '결속')]}]}]}}};
const stub = `(()=>{const profile={status:"approved",role:"worker",name:"시험",permissions:{}};
const pictures=${JSON.stringify(pictures)},records=${JSON.stringify(records)},rows=Object.keys(pictures).map((d,i)=>({document_no:d,category:"시험",title:d+" 기준",revision:"Rev",printed_page:i+1,pdf_page:i+1}));
window.SHESEC={profile,permit:()=>true,guard:async()=>({ok:true,profile}),routineCheckDue:()=>false,edge:async(n,o)=>o.json.action==="list"?{rows}:{record:{...rows.find(r=>r.document_no===o.json.document_no),revision_date:"2026-01-01",source_name:"시험",body:"□ 기준",extracted_tables:[],...records[o.json.document_no]},pictures:pictures[o.json.document_no]}};})();`;
async function open(viewport, script) {
  const context = await browser.newContext({viewport, deviceScaleFactor: OUT ? 2 : 1}), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
  await context.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('data:')) return r.continue();
    if (!u.startsWith(site)) return r.abort();
    if (u.includes('/she-v24-index.js')) return r.fulfill({contentType: 'text/javascript', body: script});
    if (u.includes('/she-watermark.js')) return r.fulfill({contentType: 'text/javascript', body: ''});
    return r.continue(); });
  await page.goto(site + 'site-standards.html'); await page.locator('#stRows .post-link').first().waitFor();
  return {context, page, errors};
}
const devices = [['wide', {width: 1920, height: 1000}], ['pc', {width: 1440, height: 900}], ['mobile', {width: 390, height: 844}]];
const noOverflow = (page, name) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth).then(ok => assert.ok(ok, name + ' sideways scroll'));
try {
  await Promise.all(devices.map(async ([device, viewport]) => {
    const {context, page, errors} = await open(viewport, stub);
    await page.getByText('시험-01 기준').click(); await page.locator('.st-picture').nth(1).waitFor();
    assert.equal(await page.locator('.st-picture').count(), 2, 'a picture from another address is dropped');
    assert.equal(await page.locator('#stPictureJump').innerText(), '그림 2개 보기');
    assert.deepEqual(await page.locator('.st-tag').allTextContents(), ['단부 인식대', '<b>금지</b>']);
    assert.equal(await page.locator('.st-lead').count(), 1); assert.equal(await page.locator('.st-mark-ring,.st-mark-no,.st-mark-hit').count(), 3);
    // The label sits where the data says (50 %, 20 %), which needs the position to survive the CSP.
    const at = await page.evaluate(() => { const b = document.querySelector('.st-pic').getBoundingClientRect(), t = document.querySelector('.st-tag').getBoundingClientRect(); return [(t.x + t.width / 2 - b.x) / b.width, (t.y + t.height / 2 - b.y) / b.height].map(v => Math.round(v * 100)); });
    assert.deepEqual(at, [50, 20]);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.st-pic img')].every(i => i.naturalWidth === 400)));
    const wide = viewport.width >= 1600;
    assert.ok(await page.evaluate(wide => { const b = document.getElementById('stBody').getBoundingClientRect(), p = document.getElementById('stPictures').getBoundingClientRect(); return wide ? b.right <= p.left && Math.abs(b.width - p.width) < 2 : b.bottom <= p.top; }, wide));
    await noOverflow(page, device);
    // Text that repeats the pictures is left out, everything else stays.
    const text = () => page.locator('#stBody').innerText(), tables = () => page.locator('#stBody table').count();
    const whole = async name => { const t = await text(); for (const w of ['사진 이름 하나', '【사진 이름】', '사진 칸 하나', '남는 칸 둘', '표 아래 사진 이름', '마지막 줄']) assert.ok(t.includes(w), name + ': ' + w); assert.equal(await tables(), 2, name); };
    const t = await text(); for (const w of ['기준', '본문 한 줄', '지킬 내용', '남는 표 글', '남는 칸 둘', '마지막 줄']) assert.ok(t.includes(w), w); assert.ok(!/사진/.test(t), t); assert.equal(await tables(), 1);
    // 크게 보기: button, keyboard, backdrop.
    await page.locator('.st-picture').first().click(); await page.locator('#stZoom .st-tag').first().waitFor(); assert.match(await page.locator('#stZoomBody .st-caption').innerText(), /이름표와 지시선/);
    await page.locator('#stZoomClose').click(); assert.equal(await page.locator('#stZoom').isVisible(), false); await page.waitForFunction(() => !document.getElementById('stZoomBody').childElementCount);
    await page.locator('.st-picture').nth(1).press('Enter'); assert.ok(await page.locator('#stZoom').isVisible()); await page.keyboard.press('Escape'); assert.equal(await page.locator('#stZoom').isVisible(), false);
    // Pictures unreadable: the text stays and the reader is told. None registered: nothing is shown.
    await page.locator('#stNext').click(); await page.getByText('그림을 불러오지 못했습니다').waitFor(); await whole('no pictures'); assert.equal(await page.locator('#stPictureJump').isVisible(), false);
    await page.locator('#stNext').click(); await page.locator('#stTitle', {hasText: '시험-03'}).waitFor(); assert.equal(await page.locator('#stPictures').isVisible(), false); await whole('none registered');
    // A revised text, or edits that cannot be read: nothing is left out.
    for (const d of ['시험-04', '시험-05']) { await page.locator('#stNext').click(); await page.locator('#stTitle', {hasText: d}).waitFor(); await page.locator('.st-picture').waitFor(); await whole(d); }
    await page.locator('#stNext').click(); await page.locator('#stTitle', {hasText: '시험-06'}).waitFor();
    assert.deepEqual(await page.locator('.st-step').evaluateAll(l => l.map(s => [...s.children].map(c => c.textContent))), [['1', '담당 가', '신청'], ['2', '점검', '불량 → 신청']]);
    assert.equal(await page.locator('.st-step-key').count(), 1); assert.equal(await tables(), 1); assert.ok(!(await text()).includes('신청      점검'));
    assert.deepEqual(await page.locator('.st-item').evaluateAll(l => l.map(s => [...s.children].map(c => c.textContent))), [['1', '앞 줄에서 이어지는 글', '참고'].map((v, i) => i === 2 ? '* ' + v : v)]);
    assert.equal(await page.locator('.st-head-note').first().innerText(), '* 덧붙임'); assert.equal(await page.locator('.st-sub').innerText(), '작은 제목'); assert.ok((await text()).includes('* 함께 볼 글')); await noOverflow(page, device + ' steps');
    await page.locator('#stPrev').click(); await page.locator('#stTitle', {hasText: '시험-05'}).waitFor();
    await page.locator('#stPrev').click(); await page.locator('#stTitle', {hasText: '시험-04'}).waitFor(); await page.locator('#stPrev').click(); await page.locator('#stTitle', {hasText: '시험-03'}).waitFor();
    // Leaving and losing access both take the pictures off the page.
    await page.locator('#stPrev').click(); await page.locator('#stTitle', {hasText: '시험-02'}).waitFor(); await page.locator('#stPrev').click(); await page.locator('.st-picture').first().click();
    await page.evaluate(() => document.dispatchEvent(new Event('she:session-reset'))); assert.equal(await page.locator('.st-pic').count(), 0); assert.ok(await page.locator('#access').isVisible());
    assert.deepEqual(errors, []); await context.close();
  }));
  if (process.env.SP_PACK) {
    const real = JSON.parse(fs.readFileSync(process.env.SP_PACK)), group = {};
    for (const p of real) if (!process.env.SP_DOCS || process.env.SP_DOCS.split(',').includes(p.document_no)) (group[p.document_no] ||= []).push(p);
    if (process.env.SP_RECORDS) for (const d of (process.env.SP_DOCS || '').split(',').filter(Boolean)) group[d] ||= [];
    await Promise.all(devices.map(async ([device, viewport]) => {
      const {context, page, errors} = await open(viewport, stub.replace(JSON.stringify(pictures), () => JSON.stringify(group)).replace(JSON.stringify(records), () => process.env.SP_RECORDS ? fs.readFileSync(process.env.SP_RECORDS, 'utf8') : '{}'));
      for (const d of Object.keys(group)) {
        await page.getByText(d + ' 기준').click(); await page.locator(group[d].length ? '.st-picture' : '#stBody .st-card').first().waitFor();
        assert.equal(await page.locator('.st-picture').count(), group[d].length, d);
        const cut = await page.evaluate(() => [...document.querySelectorAll('.st-pic')].flatMap(b => { const r = b.getBoundingClientRect(); return [...b.querySelectorAll('.st-tag')].filter(t => { const q = t.getBoundingClientRect(); return q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1; }).map(t => t.textContent); }));
        if (cut.length) console.log('CUT', device, d, cut.join(' / '));
        await noOverflow(page, device + d);
        if (OUT && process.env.SP_DOCS) { await page.evaluate(() => Promise.all([...document.querySelectorAll('.st-pic img')].map(i => i.decode()))); await page.screenshot({path: path.join(OUT, `${device}-${d}.png`), fullPage: true}); if (group[d].length) { await page.locator('.st-picture').first().click(); await page.screenshot({path: path.join(OUT, `${device}-${d}-zoom.png`)}); await page.keyboard.press('Escape'); } }
        await page.locator(device === 'mobile' ? '#stMobileBack' : '#stBack').click();
      }
      assert.deepEqual(errors, []); await context.close();
    }));
  }
  console.log('SITE_STANDARDS_PICTURES_BROWSER PASS labels, repeated text, enlarge, unreadable, none, leave');
} finally { await browser.close(); server.close(); }

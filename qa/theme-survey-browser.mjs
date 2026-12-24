// The survey page of theme-sheet-sync.gs (Apps Script web app) in a real browser: the page asks for a
// nonconformity only on failed items, and what it sends is checked again and written by the real script.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core'), OUT = process.env.THEME_OUT;
const sheet = (name, grid) => ({name, grid, getName: () => name, getLastRow: () => grid.length, getMaxRows: () => 500, getDataRange: () => ({getValues: () => { const w = Math.max(...grid.map(r => r.length)); return grid.map(r => Array.from({length: w}, (_, i) => r[i] ?? '')); }}),
  getRange: (r, c, h = 1, w = 1) => { const a = {setNumberFormat: () => a, setFormulaR1C1: () => a, setValue: v => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = v; return a; }, getFormulasR1C1: () => [Array(w).fill('')]}; return a; }});
const checks = sheet('실적 DB', [['관리번호', '일자', '구분', '테마명', '공종', '점검구간', '점검팀', '점검자', '점검수(팀)', '양호(팀)', '불량(팀)', '불합리 요약', '비고', '항목결과']]), issues = sheet('불합리 DB', [['관리번호', '일시', '구분', '테마명', '공종', '위치', '적발자', '적발소속', '내용', '조치사항', '조치상태', '조치담당자', '비고']]);
const sheets = [checks, issues, sheet('목록', [['구분', '테마명', '공종', '조치상태'], ['일일', '가 테마', '덕트'], ['주간', '나 테마', '배관']]), sheet('점검항목', [['테마명', '점검 항목'], ['가 테마', '안전모 </script><b>착용'], ['가 테마', '소화기 비치'], ['가 테마', '통로 정리'], ['가 테마', '사다리 고정']])];
const book = {getId: () => 'B', getSheets: () => sheets, getSpreadsheetTimeZone: () => 'Asia/Seoul'}, props = {EHS_BOOK: 'B'}, cache = {}, store = o => ({getProperty: k => o[k] ?? null, setProperty: (k, v) => { o[k] = v; }, get: k => o[k] ?? null, put: (k, v) => { o[k] = v; }});
const g = vm.createContext({SpreadsheetApp: {getActiveSpreadsheet: () => null, openById: () => book, getUi: () => { throw Error('no screen in a web app'); }}, PropertiesService: {getScriptProperties: () => store(props), getUserProperties: () => store(props)}, CacheService: {getScriptCache: () => store(cache)}, LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
  Utilities: {formatDate: (d, z, f) => new Intl.DateTimeFormat('sv-SE', {timeZone: z, ...(/HH/.test(f) ? {dateStyle: 'short', timeStyle: 'medium'} : {})}).format(d), parseDate: s => s}, ScriptApp: {getProjectTriggers: () => { throw Error('a visitor reached the triggers'); }},
  HtmlService: {createHtmlOutput: html => { const o = {html, setTitle: () => o, addMetaTag: () => o}; return o; }}});
new vm.Script(fs.readFileSync('theme-sheet-sync.gs', 'utf8')).runInContext(g);
const call = (f, d) => JSON.parse(JSON.stringify(g[f](d === undefined ? undefined : vm.runInContext('(' + JSON.stringify(d) + ')', g)) ?? null));
// Everything without a trailing underscore can be called by any visitor: the menu functions stop at once.
for (const f of ['ehsStop', 'ehsStart', 'ehsSendNow', 'ehsMakeForm']) assert.throws(() => g[f](), /no screen/, f);
const html = g.doGet().html, sent = []; let drop = false;
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 2}), errors = []; page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
  await page.exposeFunction('gsSave', d => { sent.push(d); const r = call('ehsSurveySave', d); if (drop) { drop = false; throw Error('lost'); } return r; });
  await page.addInitScript(() => { const mk = (ok, no) => ({withSuccessHandler: f => mk(f, no), withFailureHandler: f => mk(ok, f), ehsSurveySave: d => { window.gsSave(d).then(ok, no); }}); window.google = {script: {run: mk()}}; });
  await page.route('**/*', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: html.replace('<head>', '<head><meta name="viewport" content="width=device-width,initial-scale=1">')})); await page.goto('http://survey.test/');
  const next = page.locator('#next'), shot = n => OUT ? page.screenshot({path: OUT + '/' + n, fullPage: true}) : null, mark = (n, t) => page.locator('#p2 .card').nth(n).locator('.seg label', {hasText: t}).click(), msg = t => page.locator('#msg', {hasText: t}).waitFor(), titles = () => page.locator('#p3 h2').allInnerTexts();
  await next.click(); await msg('테마명을'); await page.locator('#theme').selectOption('[일일] 가 테마'); await page.locator('#trade').selectOption('덕트'); await page.locator('#zone').fill('2F'); await page.locator('#team').fill('A팀'); await page.locator('#inspector').fill('=나'); await page.locator('#org').fill('우리'); await shot('survey-1.png'); await next.click();
  assert.deepEqual(await page.locator('#p2 h2').allInnerTexts(), ['1. 안전모 </script><b>착용', '2. 소화기 비치', '3. 통로 정리', '4. 사다리 고정']);
  await mark(0, '양호'); await mark(1, '불량'); await mark(2, '해당없음'); await next.click(); await msg('고르지 않은 문항'); assert.equal(await page.locator('.card.miss').count(), 1); await mark(3, '불량'); await shot('survey-2.png'); await next.click();
  // only the failed items are there: nothing to write or tick for the others
  assert.deepEqual(await titles(), ['2. 소화기 비치', '4. 사다리 고정']); assert.equal(await page.locator('#p3 textarea[data-k=content]').count(), 2); assert.equal(await page.locator('#p3 .seg').count(), 2);
  await page.locator('[data-k=content]').nth(0).fill('게이지 노랑'); await next.click(); await msg('부적합 내용을 입력하세요'); await page.locator('[data-k=content]').nth(1).fill('고정 안 됨'); await page.locator('[data-k=measure]').nth(1).fill('고정함'); await page.locator('#p3 .card').nth(1).locator('.seg label', {hasText: '종결'}).click(); await shot('survey-3.png');
  // changing an answer back to 양호 takes its box away, and the text of the other stays
  await page.locator('#back').click(); await mark(1, '양호'); await next.click(); assert.deepEqual(await titles(), ['4. 사다리 고정']); assert.equal(await page.locator('[data-k=content]').inputValue(), '고정 안 됨');
  // the answer got lost on the way: pressing again does not write twice
  drop = true; await next.click(); await msg('제출하지 못했습니다'); await next.click(); await page.getByText('제출되었습니다').waitFor(); assert.equal(sent.length, 2); assert.equal(checks.grid.length, 2);
  assert.match(checks.grid[1][0], /^테마-\d{6}-001$/); assert.deepEqual(checks.grid[1].slice(2, 12), ['일일', '가 테마', '덕트', '2F', 'A팀', '나', 1, 0, 1, '고정 안 됨']); assert.equal(checks.grid[1][13], '○○-×'); assert.match(checks.grid[1][12], /^설문화면 /);
  assert.equal(issues.grid.length, 2); assert.deepEqual(issues.grid[1].slice(5, 12), ['2F', '나', '우리', '고정 안 됨', '고정함', '종결', '']); assert.equal(issues.grid[1][12], '실적 ' + checks.grid[1][0]);
  // all good: no third step. A weekly theme has no table: findings are added freely. Several teams ask how many failed.
  await next.click(); assert.equal(await page.locator('#inspector').inputValue(), '=나'); await page.locator('#theme').selectOption('[일일] 가 테마'); await next.click(); for (let i = 0; i < 4; i++) await mark(i, '양호'); assert.equal(await next.innerText(), '제출'); await next.click(); await page.getByText('제출되었습니다').waitFor(); assert.equal(checks.grid[2][13], '○○○○'); assert.equal(issues.grid.length, 2);
  await next.click(); await page.locator('#theme').selectOption('[주간] 나 테마'); await page.locator('#teams').fill('3'); await next.click(); await next.click(); await msg('불합리가 있었는지'); await page.locator('.seg label', {hasText: '있음'}).click(); await page.getByRole('button', {name: '불합리 추가'}).click(); await page.locator('[data-k=content]').nth(0).fill('하나'); await page.locator('[data-k=content]').nth(1).fill('둘'); await next.click(); await msg('불량이 나온 팀 수'); await page.locator('#badTeams').fill('2'); await next.click(); await page.getByText('제출되었습니다').waitFor();
  assert.deepEqual(checks.grid[3].slice(8, 11), [3, 1, 2]); assert.deepEqual(issues.grid.slice(2).map(r => r[8]), ['하나', '둘']); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(errors, []);
  // the same rules hold for someone who calls the script without the page
  const ok = {...sent[0], id: 'another-id-1'}, rows = checks.grid.length, bad = (o, t) => { const r = call('ehsSurveySave', {...ok, ...o}); assert.equal(r.ok, false); assert.match(r.error, t); };
  bad({theme: '[일일] 없는 테마'}, /테마명/); bad({day: '2999-01-01'}, /점검일/); bad({marks: '○○×'}, /항목이 바뀌/); bad({marks: '○○○○'}, /수가 다릅니다/); bad({finds: [{content: ' = '}]}, /부적합 내용/); bad({teams: '0'}, /점검한 팀 수/); bad({teams: '2', badTeams: '3'}, /불량이 나온 팀/); bad({id: 'x'}, /새로고침/); assert.equal(call('ehsSurveySave', null).ok, false); assert.equal(checks.grid.length, rows);
  console.log('THEME survey page: failed items only, resend, weekly, refused input PASS');
} finally { await browser.close(); }

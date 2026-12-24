// Survey form of theme-sheet-sync.gs: a fake Google Form and grid sheets, then the rows it writes are
// read by the same parser EHS uses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(f, 'utf8');
new vm.Script(read('theme-check-data.js')).runInThisContext();
const props = {}, triggers = [], alerts = [];
const makeSheet = (name, grid, max = 12) => ({name, grid, max, formulas: {}, getName: () => name, getLastRow() { return this.grid.length; }, getMaxRows() { return this.max; }, insertRowAfter() { this.max++; }, clearContents() { this.grid.length = 0; }, setColumnWidth() { return this; },
  getDataRange() { return {getValues: () => { const w = Math.max(...this.grid.map(r => r.length)); return this.grid.map(r => Array.from({length: w}, (_, i) => r[i] ?? '')); }}; },
  getRange(r, c, h = 1, w = 1) { const s = this; assert.ok(r + h - 1 <= Math.max(s.max, 3)); return {setNumberFormat() { return this; }, setFormulaR1C1(f) { s.formulas[r + ',' + c] = f; return this; }, setValue(v) { while (s.grid.length < r) s.grid.push([]); s.grid[r - 1][c - 1] = v; return this; }, setValues(v) { v.forEach((row, i) => row.forEach((x, j) => s.getRange(r + i, c + j).setValue(x))); return this; }, getFormulasR1C1: () => [Array.from({length: w}, (_, i) => s.formulas[r + ',' + (c + i)] || '')]}; }});
const CH = ['관리번호', '일자', '주차', '요일', '구분', '테마명', '공종', '점검구간', '점검팀', '점검자', '점검수\n(팀)', '양호\n(팀)', '불량\n(팀)', '불량률', '불합리 요약', '사진', '비고', '예시구분'], IH = ['관리번호', '일시', '구분', '테마명', '공종', '위치', '적발자', '적발소속', '내용', '조치사항', '조치상태', '조치담당자', '사진', '비고', '예시구분'];
const checks = makeSheet('실적 DB', [['제목'], [], CH, ['예시-테마-202612-001', new Date('2026-12-21'), 4, '월', '일일', '가 테마', '덕트', '', '', '', 1, 1, 0, 0, '', '', '', '예시']], 5), issues = makeSheet('불합리 DB', [['제목'], [], IH]);
checks.formulas['4,3'] = '=W'; const lists = makeSheet('목록', [['선택 목록'], [], ['구분', '테마명', '공종', '조치상태'], ['일일', '가 테마', '덕트', '접수'], ['주간', '나 테마', '배관', '조치중'], ['', '', '', '종결']]);
const sheets = [checks, issues, lists], book = {getId: () => 'B', getSheets: () => sheets, getSheetByName: n => sheets.find(s => s.name === n) || null, getNumSheets: () => sheets.length, insertSheet: n => { const s = makeSheet(n, []); sheets.push(s); return s; }, getSpreadsheetTimeZone: () => 'Asia/Seoul'};
// ---- form
let seq = 1; const forms = {};
const makeForm = () => { const f = {id: 'FORM_ID_000000000000000' + seq++, items: [], responses: [], published: false}; const add = kind => () => { const it = {kind, id: seq++, title: '', choices: [], getId: () => it.id, asListItem: () => it, createChoice: (v, to) => ({v, to}), getTitle: () => it.title, setChoices: c => (it.choices = c, it), setChoiceValues: v => (it.choices = v, it)}; for (const m of ['Title', 'HelpText', 'Required', 'Validation']) it['set' + m] = v => (it[m.toLowerCase()] = v, it); f.items.push(it); return it; };
  for (const k of ['Date', 'List', 'Text', 'ParagraphText', 'MultipleChoice', 'PageBreak']) f['add' + k + 'Item'] = add(k);
  Object.assign(f, {getId: () => f.id, getItems: () => f.items, setDescription: () => f, setConfirmationMessage: () => f, setPublished: v => (f.published = v, f), setAcceptingResponses: () => f, getPublishedUrl: () => 'https://form/view', getEditUrl: () => 'https://docs.google.com/forms/d/' + f.id + '/edit', getItemById: i => f.items.find(x => x.id === i) || null, getResponses: d => f.responses.filter(r => r.at > d.getTime()).map(r => ({getTimestamp: () => new Date(r.at), getItemResponses: () => Object.entries(r.a).map(([i, v]) => ({getItem: () => ({getId: () => Number(i)}), getResponse: () => v}))}))}); return forms[f.id] = f; };
let away = false, busy = false; const validation = {setHelpText: () => validation, requireTextMatchesPattern: p => (validation.p = p, validation), build: () => validation};
const g = vm.createContext({Date, JSON, String, Math, Number, Object, Error, SpreadsheetApp: {getActiveSpreadsheet: () => (away ? null : book), openById: i => { assert.equal(i, 'B'); return book; }, getUi: () => ({Button: {OK: 1}, ButtonSet: {OK_CANCEL: 1}, alert: t => { alerts.push(t); return 1; }})}, PropertiesService: {getScriptProperties: () => ({getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }}), getUserProperties: () => ({getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }})}, LockService: {getScriptLock: () => ({tryLock: () => !busy, releaseLock() {}})},
  Utilities: {formatDate: (d, z, f) => new Intl.DateTimeFormat('sv-SE', {timeZone: z, ...(/HH/.test(f) ? {dateStyle: 'short', timeStyle: 'medium'} : {})}).format(d), parseDate: s => new Date(s + 'T00:00:00+09:00')}, FormApp: {create: makeForm, openById: i => { if (!forms[i]) throw Error('gone'); return forms[i]; }, PageNavigationType: {SUBMIT: 'SUBMIT'}, createTextValidation: () => validation},
  ScriptApp: {getProjectTriggers: () => [...triggers], deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: n => ({forForm: f => ({onFormSubmit: () => ({create: () => triggers.push({f, getHandlerFunction: () => n})})})})}});
new vm.Script(read('theme-sheet-sync.gs')).runInContext(g); const run = c => vm.runInContext(c, g);
sheets.pop(); run('ehsMakeForm()'); assert.match(alerts.pop(), /목록 시트/); assert.equal(Object.keys(forms).length, 0); sheets.push(lists);
busy = true; run('ehsMakeForm()'); assert.match(alerts.pop(), /이미 진행 중/); assert.equal(Object.keys(forms).length, 0, 'a second click makes no second form'); busy = false; run('ehsMakeForm()'); const form = Object.values(forms)[0], q = JSON.parse(props.EHS_FORM_B).items, item = i => form.getItemById(i);
assert.ok(form.published); assert.equal(triggers.length, 1); assert.deepEqual([...item(q.theme).choices], ['[일일] 가 테마', '[주간] 나 테마']); assert.equal(book.getSheetByName('설문 링크').grid[0][1], 'https://form/view');
const asks = form.items.filter(i => i.kind === 'MultipleChoice'), pages = form.items.filter(i => i.kind === 'PageBreak'); assert.equal(asks.length, 3); assert.equal(pages.length, 3); asks.forEach((a, i) => { assert.equal(a.choices[0].to, 'SUBMIT'); assert.equal(a.choices[1].to, pages[i]); });
assert.ok(new RegExp(validation.p).test('12')); assert.ok(!new RegExp(validation.p).test('0'));
// ---- answers
let t = Date.now() + 1000; const send = a => form.responses.push({at: t += 1000, a}), base = {[q.date]: '2026-12-21', [q.theme]: '[일일] 가 테마', [q.trade]: '덕트', [q.zone]: '3-2', [q.team]: 'A팀', [q.inspector]: '나', [q.teams]: '2', [q.found]: '없음'}, F = q.finds;
send(base); away = true; run('ehsFormSubmit()'); away = false; send({...base, [q.found]: '있음', [q.bad]: '1', [F[0].content]: '=IMPORTXML("x")\n누락', [F[0].status]: '종결', [F[0].measure]: '즉시 조치', [F[1].content]: '둘째', [F[1].status]: '접수', [F[1].place]: '옥상'}); run('ehsFormSubmit()'); run('ehsFormSubmit()');
assert.deepEqual(checks.grid.slice(4).map(r => r[0]), ['테마-202612-001', '테마-202612-002']); assert.equal(checks.formulas['6,3'], '=W'); assert.equal(checks.grid[4][2], undefined, 'calculated cells stay untouched'); assert.equal(issues.grid.length, 5); assert.equal(issues.grid[3][8], 'IMPORTXML("x") 누락'); assert.equal(issues.grid[3][5], '3-2'); assert.equal(issues.grid[4][5], '옥상');
// a removed row's number is not used again; a weekly theme and a missing date work; more bad than checked teams is reported, not hidden
checks.grid.pop(); send({...base, [q.found]: '있음', [q.bad]: '5', [F[0].content]: '셋째', [F[0].status]: '접수'}); send({...base, [q.theme]: '[주간] 나 테마', [q.date]: undefined}); run('ehsFormSubmit()');
assert.deepEqual(checks.grid.slice(4).map(r => r[0].slice(-3)), ['001', '003', checks.grid[6][0].startsWith('테마-202612') ? '004' : '001']);
const cells = s => ({name: s.name, rows: s.grid.map(r => Array.from(r, v => v instanceof Date ? new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(v) : v ?? ''))}), d = EHSThemeData.readTables([cells(checks), cells(issues)], null, '2099-01-01', false);
assert.deepEqual(d.checks.map(c => [c.kind, c.theme_name, c.teams, c.good, c.bad]), [['일일', '가 테마', 2, 2, 0], ['주간', '나 테마', 2, 2, 0]]); assert.equal(d.issues.length, 3); assert.equal(d.problems.length, 1); assert.match(d.problems[0], /점검수와 다릅니다/); assert.equal(EHSThemeData.linked(d.issues[0].remark)[0], '테마-202612-002');
// again: only the lists change; after the form is gone a new one is made
lists.grid.push(['일일', '다 테마', '보온', '']); run('ehsMakeForm()'); assert.equal(Object.keys(forms).length, 1); assert.equal(item(q.theme).choices.length, 3); assert.equal(triggers.length, 1);
delete forms[form.id]; run('ehsMakeForm()'); assert.equal(Object.keys(forms).length, 1); assert.equal(triggers.length, 1);
// the script watches another form than the one in the link tab: it moves to the linked one, and rows already copied are not doubled
const linked = Object.values(forms)[0], before = checks.grid.length; props.EHS_FORM_B = JSON.stringify({form: 'OTHER', items: {}, last: Date.now(), done: []});
const it = vm.runInContext('ehsItems_', g)(linked), ans = who => ({[it.theme]: '[일일] 가 테마', [it.trade]: '덕트', [it.team]: 'A', [it.inspector]: who, [it.teams]: '1', [it.found]: '없음'}), old = Date.now() - 9e6;
linked.responses.push({at: old, a: ans('이미')}, {at: old + 5000, a: ans('새로')}); const stamp = '설문 ' + new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium'}).format(old);
checks.max = 40; checks.grid.push(['테마-202612-090', new Date(), '', '', '일일', '가 테마', '덕트', '', 'A', '이미', 1, 1, 0, '', '', '', stamp, '']);
run('ehsMakeForm()'); assert.equal(Object.keys(forms).length, 1); assert.equal(triggers[0].f, linked); assert.equal(JSON.parse(props.EHS_FORM_B).form, linked.id); run('ehsFormSubmit()'); run('ehsFormSubmit()');
assert.deepEqual(checks.grid.slice(before).map(r => r[9]), ['이미', '새로']);
// a failure while collecting is written where the person can see it
linked.getResponses = () => { throw Error('막힘'); }; run('ehsFormSubmit()'); assert.match(book.getSheetByName('EHS 연동 상태').grid[2][1], /막힘/);
console.log('THEME survey form: questions, branching, rows, numbers PASS');

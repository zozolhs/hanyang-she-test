// Google Sheet → EHS: the real Apps Script against the real edge function source, with stand-ins for
// Google's services and the database. Also checks that browser and server parse with the same code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(f, 'utf8');
assert.equal(read('supabase/functions/she-v24-theme-sync/theme-data.js'), read('theme-check-data.js'), 'copy theme-check-data.js to the edge function after a change');
new vm.Script(read('theme-check-data.js')).runInThisContext();
const KEY = 'ehs_' + 'a'.repeat(64), items = n => Array.from({length: n}, (_, i) => ({no: i ? '' : '1', text: ['안전모 착용 상태', '소화기 비치 여부', '통로 정리 상태'][i]}));
const forms = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(k => [k, {title: '( ' + k + ' 테마 · 가 — 설명 )', items: items(3)}]));
// ---- edge function
const calls = [], invalid = new Set(); let active = true, handler;
class ApiError extends Error { constructor(status, m) { super(m); this.status = status; } }
const db = {rpc: async (name, a) => { assert.equal(name, 'she_theme_sync'); calls.push(a); if (!active || a.p_hash !== 'h:' + KEY) return {data: {code: 401}}; if (a.p_action === 'context') return {data: {code: 200, form: {id: 'F', forms}, today: '2026-12-24'}}; const n = l => ({added: l.length, changed: 0, same: 0}); return {data: {code: 200, checks: n(a.p_data.checks), issues: n(a.p_data.issues)}}; }};
const source = read('supabase/functions/she-v24-theme-sync/index.ts').replace(/^import .*$/gm, '').replace(/^type .*$/gm, '').replace('(globalThis as unknown as {EHSThemeData:{readTables:(t:Table[],form:unknown,today:string,strict:boolean)=>Parsed;weekly:(l:unknown)=>unknown}})', 'globalThis').replace(/\(e as Error\)/g, 'e').replace(/ as Table\[\]/g, '').replace('let x:{sheets?:unknown}', 'let x').replace('let d:Parsed', 'let d')
  .replace(/\((status):number,body:Record<string,unknown>\)/, '(status,body)').replace('(hash:string,action:string,data:Record<string,unknown>={})', '(hash,action,data={})').replace('(raw:string):Table[]', '(raw)').replace('(r:unknown)', '(r)').replace('(req:Request)', '(req)');
new Function('db', 'ApiError', 'readBounded', 'hashToken', 'knownInvalid', 'rememberInvalid', 'setTrafficService', 'Deno', source)(db, ApiError, r => r.text(), async k => 'h:' + k, h => invalid.has(h), h => invalid.add(h), () => {}, {serve: f => { handler = f; }});
const post = (body, headers = {Authorization: 'Bearer ' + KEY}) => handler(new Request('https://x/', {method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)}));
assert.equal((await post({}, {})).status, 401); assert.equal((await post({}, {Authorization: 'Bearer ehs_' + 'b'.repeat(64)})).status, 401); assert.equal((await post({}, {Authorization: 'Bearer ' + KEY, Origin: 'https://evil.example'})).status, 405);
assert.equal((await post('{')).status, 400); assert.equal((await post({sheets: [{name: 'x', rows: [1]}]})).status, 400); assert.equal((await post({sheets: []})).status, 400);
// ---- Apps Script on a fake spreadsheet
const day = new Date(Date.UTC(2026, 11, 21, 0)), checkHead = ['관리번호', '일자', '주차', '요일', '구분', '테마명', '공종', '점검구간', '점검팀', '점검자', '점검수\n(팀)', '양호\n(팀)', '불량\n(팀)', '불량률', '불합리 요약', '사진', '비고', '예시구분'], issueHead = ['관리번호', '일시', '구분', '테마명', '공종', '위치', '적발자', '적발소속', '내용', '조치사항', '조치상태', '조치담당자', '사진', '비고', '예시구분'];
const row = (no, d, o = {}) => { const r = [no, d, 4, '월', '일일', 'mon 테마·가', '덕트', '2F', 'A팀', '가', 1, 0, 1, 1, '', 'X', '', '']; for (const [i, v] of Object.entries(o)) r[i] = v; return r; }, blank = ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''];
const sheet = (name, rows) => ({getName: () => name, getLastRow: () => rows.length, getDataRange: () => ({getValues: () => rows}), clearContents() { this.out = null; }, getRange() { const s = this; return {setNumberFormat() { return this; }, setValues(v) { s.out = v; return this; }}; }, setColumnWidth() { return this; }});
const sheets = [sheet('실적 DB', [['제목'], ['안내'], checkHead, row('예시-1', day, {17: '예시'}), row('T-202612-001', day), row('T-202612-002', '', {}), row('T-202612-003', day, {10: 5}), ...Array(900).fill(blank)]), sheet('불합리 DB', [['제목'], ['안내'], issueHead, ['F-1', day, '일일', 'mon 테마·가', '덕트', '2F', '나', '소속', '소화기 비치 누락', '즉시 비치', '종결', '', 'X', '실적 T-202612-001', '']]), sheet('대시보드', [['테마점검 실적 대시보드']])];
const props = {}, triggers = [], alerts = []; let typed = KEY, sent;
const book = {getId: () => 'B', getSheets: () => sheets, getSpreadsheetTimeZone: () => 'Asia/Seoul', getSheetByName: n => sheets.find(s => s.getName() === n) || null, getNumSheets: () => sheets.length, insertSheet: n => { const s = sheet(n, []); sheets.push(s); return s; }};
const g = vm.createContext({Date, JSON, String, Math, SpreadsheetApp: {getActiveSpreadsheet: () => book, getUi: () => ({Button: {OK: 1}, ButtonSet: {OK_CANCEL: 1}, prompt: () => ({getSelectedButton: () => 1, getResponseText: () => ' ' + typed + ' '}), alert: t => alerts.push(t)})},
  PropertiesService: {getScriptProperties: () => ({getProperty: () => null, setProperty() {}}), getUserProperties: () => ({getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }})}, LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
  Utilities: {formatDate: (d, z, f) => { const s = new Intl.DateTimeFormat('sv-SE', {timeZone: z, dateStyle: 'short', timeStyle: 'short'}).format(d); return f === 'yyyy-MM-dd' ? s.slice(0, 10) : s; }},
  ScriptApp: {getProjectTriggers: () => [...triggers], deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: f => ({timeBased: () => ({everyHours: h => ({create: () => triggers.push({h, getHandlerFunction: () => f})})})})},
  UrlFetchApp: {fetch: (url, o) => { sent = {url, o}; return g.answer; }}});
new vm.Script(read('theme-sheet-sync.gs')).runInContext(g);
// UrlFetchApp is synchronous, so the request is taken from the script first and its real answer handed back on a second run.
const exchange = async fn => { g.answer = {getResponseCode: () => 503, getContentText: () => ''}; sent = null; vm.runInContext('ehsSend_()', g); if (!sent) return vm.runInContext(fn, g); const r = await post(sent.o.payload, sent.o.headers), t = await r.text(); g.answer = {getResponseCode: () => r.status, getContentText: () => t}; return vm.runInContext(fn, g); };
typed = 'wrong'; vm.runInContext('ehsStart()', g); assert.match(alerts.pop(), /형식/); assert.equal(Object.keys(props).length, 0);
props.EHS_KEY_B = KEY; typed = KEY; await exchange('ehsStart()');
assert.match(sent.url, /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/she-v24-theme-sync$/); assert.equal(triggers.length, 1); assert.equal(triggers[0].h, 1); assert.match(alerts.pop(), /1시간마다/);
const payload = JSON.parse(sent.o.payload); assert.deepEqual(payload.sheets.map(s => [s.name, s.rows.length]), [['실적 DB', 7], ['불합리 DB', 4]], 'only the two data sheets, without blank rows'); assert.equal(payload.sheets[0].rows[4][1], '2026-12-21');
const data = calls.filter(c => c.p_action === 'import').at(-1).p_data;
assert.deepEqual(data.checks.map(c => c.no), ['T-202612-001']); assert.equal(data.issues.length, 1); assert.equal(data.checks[0].theme, 'mon'); assert.equal(data.checks[0].items[1].n, '소화기 비치 누락 → 즉시 비치'); assert.equal(data.problems.length, 2);
const status = sheets.find(s => s.getName() === 'EHS 연동 상태').out; assert.equal(status[1][1], '일부 행 확인 필요'); assert.ok(status.some(r => /7행.*점검수/.test(r[1]))); assert.ok(!JSON.stringify(status).includes(KEY));
await exchange('ehsStart()'); assert.equal(triggers.length, 1, 'starting twice keeps one trigger');
active = false; await exchange('ehsHourly()'); assert.equal(sheets.at(-1).out[1][1], '실패'); assert.match(sheets.at(-1).out[2][1], /새 키/);
vm.runInContext('ehsStop()', g); assert.equal(triggers.length, 0); assert.equal(Object.keys(props).length, 0);
// 불량팀: an item counts the teams its findings name, and a sheet without the column sends nothing for it.
{
  const D = globalThis.EHSThemeData, form = {id: 'F', forms}, H = ['관리번호', '일자', '구분', '테마명', '공종', '점검구간', '점검팀', '점검자', '점검수', '양호', '불량', '불합리요약', '비고', '항목결과'], I = ['관리번호', '일시', '구분', '테마명', '공종', '위치', '적발자', '적발소속', '내용', '조치사항', '조치상태', '조치담당자', '비고', '불량팀'];
  const f = (no, text, team) => [no, '2026-12-21', '일일', 'mon 테마·가', '', '', '', '', text, '', '접수', '', '실적 T-202612-001', team];
  const parse = (finds, cols = 14) => D.readTables([{name: '실적', rows: [H, ['T-202612-001', '2026-12-21', '일일', 'mon 테마·가', '', '', '', '', 3, 1, 2, '', '', '×○×']]}, {name: '불합리', rows: [I, ...finds].map(r => r.slice(0, cols))}], form, '2026-12-24', true);
  const a = parse([f('F-1', '가', '홍길동팀'), f('F-2', '나', '임꺽정팀, 홍길동 팀, 홍길동')]); assert.deepEqual(a.checks[0].items, [{t: 3, g: 2, b: 1, n: '가', w: '홍길동팀'}, {t: 3, g: 3, b: 0, n: ''}, {t: 3, g: 1, b: 2, n: '나', w: '임꺽정팀, 홍길동 팀'}]); assert.equal(a.issues[0].bad_team, '홍길동팀');
  // Weekly: the closest weekly form, the newest file of a title, and never a daily one.
  const wk = (id, version, text) => ({id, version, forms: {w1: {title: '( 가나다라 · 마바사아 · 자차블럭  전수점검 )', items: [{no: '1', text}]}, w2: {title: '( 전혀 다른 것 )', items: items(2)}}}), weekly = D.weekly([wk('W2', 3, '새'), wk('W1', 2, '옛')]); assert.deepEqual(weekly.map(w => [w.id, w.theme]), [['W2', 'w1'], ['W2', 'w2']]);
  const w = D.readTables([{name: '실적', rows: [H, ['T-202612-001', '2026-12-21', '주간', '가나다라·마바사아·자차블록', '', '', '', '', 2, 1, 1, '', '', '×'], ['T-202612-002', '2026-12-21', '주간', '없는 테마', '', '', '', '', 1, 1, 0, '', '', '']]}, {name: '불합리', rows: [I, ['F-1', '2026-12-21', '주간', '가나다라·마바사아·자차블록', '', '', '', '', '내용', '', '접수', '', '실적 T-202612-001', '']]}], {weekly}, '2026-12-24', true);
  assert.deepEqual([w.checks[0].form_id, w.checks[0].theme, w.checks[0].theme_name, w.checks[0].items], ['W2', 'w1', '가나다라 · 마바사아 · 자차블럭 전수점검', [{t: 2, g: 1, b: 1, n: '내용'}]]); assert.equal(w.issues[0].theme_name, w.checks[0].theme_name); assert.equal(w.checks[1].form_id, null);
  // The sheet may lose its 점검팀 column.
  const slim = r => r.filter((_, i) => i !== 6), s = D.readTables([{name: '실적', rows: [H, ['T-202612-001', '2026-12-21', '일일', 'mon 테마·가', '덕트', '2F', '', '나', 1, 1, 0, '', '', '○○○']].map(slim)}], form, '2026-12-24', true).checks[0]; assert.deepEqual([s.team, s.zone, s.inspector, s.teams], ['', '2F', '나', 1]);
  const old = parse([f('F-1', '가', ''), f('F-2', '나', '')]); assert.deepEqual(old.checks[0].items[0], {t: 3, g: 1, b: 2, n: '가'}); assert.ok(!('bad_team' in old.issues[0])); assert.deepEqual(parse([f('F-1', '가', ''), f('F-2', '나', '')], 13), old);
}
console.log('THEME sheet sync: script, key, parsing, partial rows PASS');

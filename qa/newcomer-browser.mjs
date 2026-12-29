// 신규자 신청과 퇴사 요청 전체 흐름: 실제 화면 2개 + 실제 서버 함수 소스 + 시험용 저장소(qa/newcomer-memory.js).
// NEWCOMER_OUT=<폴더>를 주면 화면 그림을 남긴다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const need = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json');
const {chromium} = need('playwright-core'), ts = need('typescript'), ExcelJS = need('exceljs');
const axe = fs.readFileSync(need.resolve('axe-core/axe.min.js'), 'utf8'), OUT = process.env.NEWCOMER_OUT;
new vm.Script(fs.readFileSync('qa/newcomer-memory.js', 'utf8')).runInThisContext();
new vm.Script(fs.readFileSync('newcomer-rules.js', 'utf8')).runInThisContext();
const store = globalThis.newcomerMemory([{name: '이미있음', birth: '850505', company: '(주)시험업체', job: '덕트공', workerNo: '26000001'}]);
const accounts = {editor: {id: 'e', role: 'admin', status: 'approved', permissions: {roster: true, roster_write: true}}, viewer: {id: 'v', role: 'viewer_admin', status: 'approved', permissions: {roster: true}}};
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
let handler, base, down = false; const calls = [];
{
  const src = ts.transpileModule(fs.readFileSync('supabase/functions/she-v24-newcomer/index.ts', 'utf8'), {compilerOptions: {target: 'ES2022', module: 'ESNext'}}).outputText
    .replace(/import \{[^}]*\} from "\.\.\/_shared\/gateway\.ts";/, '').replace('import "./newcomer-rules.js";', '').replaceAll('ORIGIN', 'ORIGIN()');
  const rpc = (name, a) => {
    calls.push([name, a]);
    const r = name === 'she_newcomer_public' ? store.public(a) : name === 'she_newcomer_api' ? store.api(a, a.p_actor === 'e') : [];
    const p = Promise.resolve({data: structuredClone(r), error: null}); p.abortSignal = () => p; return p;
  };
  new Function('ORIGIN', 'BASE', 'SECRET', 'db', 'ApiError', 'headers', 'send', 'readBounded', 'authenticate', 'hashToken', 'clientNet', 'observeRead', 'setTrafficService', 'Deno', src)(
    () => base.slice(0, -1), base, 'x', {rpc}, ApiError, () => ({}), (q, status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}}), async r => r.text(),
    async r => { const a = accounts[(r.headers.get('Authorization') || '').slice(7)]; if (!a) throw new ApiError(401, '로그인이 필요합니다.'); return a; },
    async v => createHash('sha256').update(v).digest('hex'), () => ({ip: '192.0.2.1', country: 'KR'}), async () => {}, () => {}, {serve: f => { handler = f; }});
}
const mime = {html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'application/javascript; charset=utf-8', png: 'image/png', ico: 'image/x-icon'};
const server = http.createServer((q, res) => {
  const name = decodeURIComponent(new URL(q.url, 'http://x').pathname.slice(1)), file = path.join(process.cwd(), name);
  if (name.includes('..') || !fs.existsSync(file) || !mime[name.split('.').pop()]) return void res.writeHead(404).end();
  res.writeHead(200, {'Content-Type': mime[name.split('.').pop()]}).end(fs.readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
base = 'http://127.0.0.1:' + server.address().port + '/';
const edge = async (body, auth) => handler(new Request(base + 'fn', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: base.slice(0, -1), ...(auth ? {Authorization: 'Bearer ' + auth} : {})}, body: JSON.stringify(body)}));
const exe = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const errors = [];
async function open(url, who, phone) {
  const c = await browser.newContext(phone ? {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {viewport: {width: 1440, height: 900}});
  c.setDefaultTimeout(10000);
  await c.route(u => !u.href.startsWith(base) && !/^(blob|data):/.test(u.href), r => r.abort());
  await c.route('**/functions/v1/she-v24-newcomer', async r => { if (down) return r.abort(); const x = await edge(r.request().postDataJSON()); await r.fulfill({status: x.status, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: await x.text()}); });
  await c.exposeFunction('newcomerEdge', async body => { const x = await edge(body, who); return {ok: x.ok, body: await x.json()}; });
  if (who) await c.addInitScript(p => {
    Object.defineProperty(window, 'SHESEC', {value: Object.freeze({profile: p, permit: (x, m) => x.permissions[m] === true, canWrite: (x, m) => x.role === 'admin' && x.permissions[m + '_write'] === true, guard: async m => ({ok: p.permissions[m] === true, profile: p}),
      edge: async (name, o) => { const r = await window.newcomerEdge(o.json); if (!r.ok) throw Error(r.body.error); return r.body; }})});
  }, accounts[who]);
  await c.route('**/she-v24-index.js*', r => r.fulfill({contentType: 'application/javascript', body: ''}));
  const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (/Content Security/.test(m.text())) errors.push(m.text()); }); p.on('dialog', d => void d.accept());
  await p.goto(base + url);
  return p;
}
async function access(p, name) {
  const bad = await p.evaluate(async src => { const s = new Function(src + ';return window.axe||axe'); const a = s.call(window); const r = await (window.axe || a).run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']}); return r.violations.map(v => v.id + ' ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')); }, axe);
  const phone = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...(innerWidth < 500 ? [...document.querySelectorAll('button,a[href],input:not([type=checkbox]),select')].filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 0 && (e.getBoundingClientRect().height < 39.5 || (e.matches('input,select') && parseFloat(getComputedStyle(e).fontSize) < 16))).map(e => e.id || e.className || e.textContent) : [])]);
  assert.deepEqual([bad, phone], [[], [0]], name);
}
const shot = async (p, name) => { if (OUT) await p.screenshot({path: path.join(OUT, name + '.png'), fullPage: true}); };
// 양식과 같은 모양의 엑셀. 날짜 칸, 숫자 칸, 글자 칸을 섞는다.
async function workbook(rows) {
  const b = new ExcelJS.Workbook(), s = b.addWorksheet('신규자');
  s.addRow(['신규자 교육 신청 명단']); s.mergeCells('A1:S1');
  s.addRow(['이름', '생년월일', '성별', '혈액형', '교육구분', '업체명', '직종', '차수', '교육시작일', '흥채등록일', '연락처', '기종', '재입사여부', '건설업경력\n1년미만 여부', '안전모', '조끼', '안전화\n사이즈', '자격인증(교육예정포함)', '비고']);
  s.addRow(['홍길동', '960711', '남', 'O(+) 형', '수료', '한양이엔지', '공사관리자 (협력사)', '1차수', '20260101', '', '01012341234', '삼성', 'O , X', 'O']);
  for (const r of rows) s.addRow(r);
  s.getCell('B5').numFmt = '000000'; s.getCell('I5').numFmt = 'm/d/yy'; s.getCell('B6').numFmt = 'yyyy-mm-dd';
  return {name: '신규자 신청.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await b.xlsx.writeBuffer())};
}
const file = await workbook([
  ['가상하나', '900101', '남', 'A(+) 형', '수료', '시험업체', '배관공', '1차수', '20270104', '', '01000000001', '삼성', 'X', 'O', '흰색', 'L', 265, '', ''],
  ['가상둘', 10203, '여', '', '입문', '시험업체', '보통인부', '1차', new Date(Date.UTC(2027, 0, 4)), '', '010-0000-0002', '아이폰', 'O , X', 'X', '', '', 240, '화재감시자', ''],
  ['가상셋', new Date(Date.UTC(1984, 10, 15)), '남', '', '보수', '시험업체', '용접공', 1, 20270104, '', '0100000', '', 'O', 'X'],
  ['이미있음', '850505', '남', '', '수료', '시험업체', '덕트공', '1차수', '20270104', '', '01000000004', '', 'O', 'X'],
]);
try {
  // 주소를 만들기 전에는 신청할 수 없다.
  let p = await open('newcomer-apply.html#k=' + 'a'.repeat(22));
  await p.getByText('지금은 신청을 받지 않는 주소입니다').waitFor(); assert.ok(await p.locator('#form').isHidden());

  const staff = await open('newcomer-review.html', 'editor');
  await staff.getByText('기다리는 신청이 없습니다.').waitFor();
  await staff.click('#linkOpen'); await staff.click('text=신청 주소 만들기');
  await staff.locator('.new-link img').waitFor();
  const address = await staff.inputValue('[aria-label="신청 주소"]'); assert.match(address, /newcomer-apply\.html#k=[\w-]{22}$/);
  await access(staff, '담당자 주소'); await shot(staff, '담당자_주소');

  // 업체: 엑셀을 올리고 틀린 칸만 고친다.
  p = await open(address.slice(base.length));
  await p.locator('#form').waitFor(); await access(p, '신청 빈 화면');
  await p.setInputFiles('#file', file);
  await p.getByText('4명을 읽었어요').waitFor();
  assert.match(await p.textContent('#read'), /홍길동 예시 줄은 뺐어요/);
  assert.equal(await p.inputValue('#company'), '시험업체');
  assert.equal(await p.textContent('#count'), '모두 4명 · 고칠 사람 2명');
  const values = await p.$$eval('#people tr', trs => trs.map(t => [1, 8, 9, 13].map(i => t.cells[i + 1].querySelector('input,select').value)));
  assert.deepEqual(values.map(v => v[0]), ['900101', '010203', '841115', '850505'], '생년월일');
  assert.deepEqual(values.map(v => v[1]), Array(4).fill('2027-01-04'), '교육시작일');
  await access(p, '신청 명단'); await shot(p, '업체_엑셀');
  await p.fill('#manager', '담당자'); await p.fill('#managerPhone', '010-0000-0000');
  await p.click('#send'); assert.match(await p.textContent('#error'), /고칠 사람이 2명/); assert.equal(store.people.length, 0);
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), '재입사여부');
  await p.selectOption('#people tr:nth-child(2) [aria-label="재입사여부"]', 'X');
  await p.fill('#people tr:nth-child(3) [aria-label="연락처"]', '010 0000 0003'); await p.keyboard.press('Tab');
  assert.equal(await p.inputValue('#people tr:nth-child(3) [aria-label="연락처"]'), '01000000003');
  assert.equal(await p.textContent('#count'), '모두 4명 · 모두 확인됨');
  await p.click('#send'); assert.match(await p.textContent('#error'), /개인정보 안내/);
  await p.check('#agree');
  down = true; await p.click('#send'); await p.getByText('인터넷 연결이 고르지 않아요').waitFor(); assert.equal(await p.locator('#people tr').count(), 4, '적은 내용은 남는다'); down = false;
  await p.click('#send'); await p.getByText('시험업체 4명 · 접수번호').waitFor(); assert.equal(store.people.length, 4);

  // 업체: 휴대폰에서 한 명씩 적는다.
  const phone = await open(address.slice(base.length), null, true);
  await phone.locator('#form').waitFor(); await phone.fill('#company', '시험업체'); await phone.fill('#manager', '담당자'); await phone.fill('#managerPhone', '01000000000');
  await phone.click('#add'); await phone.click('#more');
  for (const [i, name] of ['가상넷', '가상다섯'].entries()) {
    const r = phone.locator('#people tr').nth(i);
    for (const [k, v] of Object.entries({'이름': name, '생년월일': '92030' + (i + 1), '직종': '도장공', '연락처': '0100000001' + i})) await r.getByLabel(k, {exact: true}).fill(v);
    await r.getByLabel('성별').selectOption('남'); await r.getByLabel('건설업경력 1년미만').selectOption('X'); await r.getByLabel('재입사여부').selectOption('X'); await r.getByLabel('교육구분').selectOption('입문'); await r.getByLabel('교육시작일').fill('2027-01-04');
  }
  await phone.selectOption('#fillKey', 'educationBatch'); await phone.fill('#fillValue', '3'); await phone.click('#fill');
  assert.equal(await phone.textContent('#count'), '모두 2명 · 모두 확인됨');
  await access(phone, '신청 휴대폰'); await shot(phone, '업체_휴대폰');
  await phone.check('#agree'); await phone.click('#send'); await phone.getByText('시험업체 2명 · 접수번호').waitFor();

  // 서버는 화면을 거치지 않은 잘못된 신청도 막고, 명단에 있는지 알려 주지 않는다.
  const key = address.split('#k=')[1], good = {...store.people[0].data}, send = people => edge({action: 'submit', kind: 'join', key, request_id: crypto.randomUUID(), company: '가', manager: '나', phone: '01000000000', agreed: true, people});
  assert.equal((await send([{...good, birth: '991399'}])).status, 400); assert.equal((await send([])).status, 400); assert.equal((await send(Array(201).fill(good))).status, 400);
  assert.equal((await edge({action: 'list'})).status, 401); assert.equal((await edge({action: 'approve', kind: 'join', ids: [crypto.randomUUID()]}, 'viewer')).status, 403);
  await send([{...good, name: '<img src=x onerror=alert(1)>', extra: 'x'}]);
  assert.ok(!('extra' in store.people.at(-1).data), '모르는 칸은 버린다');

  // 담당자: 새 사람만 골라 등록하고 나머지는 반려한다.
  await staff.click('#refresh'); await staff.getByText('등록 대기 7명').waitFor();
  assert.equal(await staff.locator('.new-tag.stop').count(), 1); assert.equal(await staff.locator('#pending img').count(), 0, '적은 글자는 글자로만 보인다');
  await staff.click('#linkOpen'); await staff.locator('[data-batch]').first().check(); assert.ok(await staff.isDisabled('#approve')); await staff.getByText('1명은 빨간 표시').waitFor();
  await staff.click('#pickNew'); assert.equal(await staff.textContent('#approve'), '6명 연명부에 등록');
  await access(staff, '담당자 대기'); await shot(staff, '담당자_대기');
  await staff.click('#approve'); await staff.click('#ask button:has-text("취소")'); assert.equal(store.roster.length, 1);
  await staff.click('#approve'); await staff.click('#askYes'); await staff.getByText('6명을 연명부에 등록했습니다').waitFor(); assert.equal(store.roster.length, 7);
  assert.ok(calls.some(c => c[0] === 'she_v24_sync_targets'), '열려 있는 연명부 화면에 알린다');
  await staff.locator('[data-id]').check(); await staff.click('#reject'); await staff.fill('#askReason', '명단에 이미 있음'); await staff.click('#askYes'); await staff.getByText('1명을 반려했습니다').waitFor();
  await staff.click('#tabDone'); assert.equal(await staff.locator('#done tbody tr').count(), 7); await shot(staff, '담당자_처리');

  // 퇴사 요청: 탭을 바꿔도 적던 신규자 명단이 남고, 다른 양식은 어느 탭인지 알려 준다.
  p = await open(address.slice(base.length)); await p.locator('#form').waitFor();
  await p.click('#add'); await p.getByLabel('이름', {exact: true}).fill('가상여섯'); await p.keyboard.press('Tab');
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('퇴사');
  sheet.addRow(['퇴사 요청서']); sheet.mergeCells('A1:F1'); sheet.addRow(['NO.', '근로번호', '이름', '생년월일', '핸드폰번호', '퇴사일']);
  sheet.addRow([1, 26000001, '이미있음', '850505', '010-0000-0004', new Date(Date.UTC(2026, 11, 1))]); sheet.addRow([2, '', '없는사람', 900101, '', '2026-12-02']); sheet.addRow([3, '', '가상하나', '900101', '', '2099-01-01']); sheet.addRow([4]);
  const leaving = {name: '퇴사 요청서.xlsx', mimeType: file.mimeType, buffer: Buffer.from(await book.xlsx.writeBuffer())};
  await p.setInputFiles('#file', leaving); await p.getByText('이 파일은 퇴사 요청서예요').waitFor();
  await p.click('[data-kind=leave]'); assert.equal(await p.textContent('h1'), '퇴사 요청'); assert.equal(await p.locator('#people tr').count(), 0); assert.ok(await p.locator('#read').isHidden());
  await p.setInputFiles('#file', file); await p.getByText('이 파일은 신규자 신청 양식이에요').waitFor();
  await p.setInputFiles('#file', leaving); await p.getByText('3명을 읽었어요').waitFor(); assert.equal(await p.textContent('#count'), '모두 3명 · 모두 확인됨');
  assert.deepEqual(await p.$$eval('#people tr', trs => trs.map(t => [...t.querySelectorAll('input')].map(i => i.value).join('|'))), ['이미있음|850505|2026-12-01|26000001|01000000004', '없는사람|900101|2026-12-02||', '가상하나|900101|2099-01-01||']);
  await access(p, '퇴사 요청'); await shot(p, '업체_퇴사');
  await p.click('[data-kind=join]'); assert.equal(await p.inputValue('#people [aria-label="이름"]'), '가상여섯'); await p.click('[data-kind=leave]'); assert.equal(await p.locator('#people tr').count(), 3);
  await p.fill('#company', '시험업체'); await p.fill('#manager', '담당자'); await p.fill('#managerPhone', '01000000000'); await p.check('#agree'); await p.click('#send'); await p.getByText('퇴사 요청을 보냈어요').waitFor();
  assert.equal((await edge({action: 'submit', key, request_id: crypto.randomUUID(), company: '가', manager: '나', phone: '01000000000', agreed: true, people: [good]})).status, 400, '종류가 없으면 거절');

  // 담당자: 명단과 맞는 사람만 퇴사 승인된다.
  await staff.click('#tabPending'); await staff.click('[data-kind=leave]'); await staff.getByText('승인 대기 3명').waitFor();
  assert.deepEqual(await staff.locator('#pending .new-tag').allTextContents(), ['명단과 일치', '명단에 없음', '퇴사일 전']);
  await access(staff, '담당자 퇴사'); await staff.click('#pickNew'); assert.equal(await staff.textContent('#approve'), '1명 퇴사 승인'); await shot(staff, '담당자_퇴사');
  await staff.click('#approve'); await staff.click('#askYes'); await staff.getByText('1명을 퇴사 처리했습니다').waitFor(); assert.equal(store.roster[0].resignDate, '2026-12-01');
  await staff.click('#tabDone'); assert.equal(await staff.locator('#done tbody tr').count(), 1); assert.equal(await staff.textContent('#done .new-tag'), '퇴사 처리');
  await staff.click('[data-kind=join]'); await staff.locator('#done tbody tr').nth(6).waitFor();

  await staff.click('#linkOpen'); await staff.click('text=신청 그만 받기'); await staff.click('#askYes'); await staff.getByText('신청을 닫았습니다').waitFor(); assert.equal(store.link, null);

  // 열람만 하는 관리자는 단추가 없다. 휴대폰에서도 넘치지 않는다.
  const viewer = await open('newcomer-review.html', 'viewer', true);
  await viewer.getByText('기다리는 신청이').waitFor(); assert.ok(await viewer.locator('#linkOpen').isHidden() && await viewer.locator('#approve').isHidden());
  await viewer.click('#tabDone'); await access(viewer, '담당자 휴대폰');
  assert.deepEqual(errors, []);
  console.log('PASS newcomer and leave request flow: excel, phone, tabs, server checks, approve, reject, close');
} finally { await browser.close(); server.close(); }

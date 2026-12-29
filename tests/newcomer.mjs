// 신규자 신청: 값 확인 규칙, 양식 읽기, 서버 사본 일치, 떼어 낼 수 있는 구조.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(f, 'utf8');
assert.equal(read('supabase/functions/she-v24-newcomer/newcomer-rules.js'), read('newcomer-rules.js'), 'newcomer-rules.js를 서버 함수 폴더에 그대로 복사하세요');
new vm.Script(read('newcomer-rules.js')).runInThisContext();
const {check, checkAll, shownSheets, readSheets, KINDS} = globalThis.EHSNewcomer;
const ok = {name: '가상하나', birth: '900101', gender: '남', educationType: '수료', company: '시험업체', job: '배관공', educationBatch: '1차수', educationStartDate: '20270104', phone: '010-0000-0001', rehire: 'x', experienceUnder1: '○'};
const one = (k, v) => { const r = check({...ok, [k]: v}); return r.errors[k] ? null : r.value[k]; };
assert.deepEqual(check(ok).errors, {});
assert.deepEqual([check(ok).value.educationBatch, check(ok).value.educationStartDate, check(ok).value.phone, check(ok).value.rehire, check(ok).value.experienceUnder1], ['1차', '2027-01-04', '01000000001', 'X', 'O']);
for (const [k, v, want] of [
  ['birth', '90.01.01', '900101'], ['birth', '1990-01-01', '900101'], ['birth', '19900101', '900101'], ['birth', '50711', '050711'], ['birth', '000229', '000229'],
  ['birth', '900101-1234567', '900101'], ['birth', '9001011234567', '900101'], ['birth', '901301', null], ['birth', '99', null],
  ['rehire', 'O , X', null], ['rehire', '', null], ['educationType', '', ''], ['educationType', '다른값', null], ['gender', '여자', '여'], ['gender', '납', null], ['blood', 'O(+) 형', 'O(+) 형'], ['blood', 'rh+ ab형', 'AB(+) 형'], ['blood', 'A + 형', 'A(+) 형'], ['blood', 'C', null], ['blood', '', ''],
  ['job', '공사관리자 (협력사)', '공사관리자(협력사)'], ['educationBatch', '12', '12차'], ['educationBatch', '첫차', null],
  ['educationStartDate', '2027.1.4', '2027-01-04'], ['educationStartDate', '2027년 1월 4일', '2027-01-04'], ['educationStartDate', '2027-02-30', null],
  ['phone', '1000000001', '01000000001'], ['phone', '02-123-4567', null], ['name', '가'.repeat(41), null],
]) assert.equal(one(k, v), want, `${k} ${v}`);
assert.ok(!check({...ok, birth: '901301-1234567'}).errors.birth.includes('1234567'), '주민등록번호를 안내 문구에 되풀이하지 않는다');
assert.match(checkAll([ok, {...ok, name: '가상 하나'}])[1].errors.name, /1번과 같은 사람/);

// 업체에 나눠 준 양식 모양: 제목 줄, 머리글, 예시 줄, 아래쪽 안내 표
const heads = ['이름', '생년월일', '성별', '혈액형', '교육구분', '업체명', '직종', '차수', '교육시작일', '흥채등록일', '연락처', '기종', '재입사여부', '건설업경력\n1년미만 여부', '안전모', '조끼', '안전화\n사이즈', '자격인증(교육예정포함)', '비고'];
const example = ['홍길동', '960711', '남', 'O(+) 형', '수료', '한양이엔지', '공사관리자 (협력사)', '1차수', '20260101', '', '01012341234', '삼성', 'O , X', 'O'];
const person = ['가상둘', '010203', '여', '', '입문', '시험업체', '보통인부', '2차수', '20270104', '', '01000000002', '아이폰', 'X', 'X', '', 'M', '240', '', '메모'];
const got = readSheets([{rows: [['', '안내']]}, {rows: [['신규자 신청 명단'], heads, example, person, [], ['', '입문', '보수', '수료'], ['', '설명', '설명', '설명']]}]);
assert.equal(got.examples, 1); assert.equal(got.people.length, 1); assert.deepEqual(got.missing, []);
assert.deepEqual(check(got.people[0]).errors, {});
assert.deepEqual([got.people[0].shoes, got.people[0].vest, got.people[0].notes, got.people[0].experienceUnder1], [undefined, undefined, '메모', 'X'], '예전 양식의 안전용품 칸은 읽지 않는다');
assert.throws(() => readSheets([{rows: [heads, example]}]), /잘 읽었지만 홍길동 예시 줄만/);
assert.throws(() => readSheets([{rows: [['품명', '수량']]}]), /찾지 못했어요/);
assert.deepEqual(shownSheets({SheetNames: ['명단', '숨김', '더숨김'], Workbook: {Sheets: [{Hidden: 0}, {Hidden: 1}, {Hidden: 2}]}}), ['명단'], '숨긴 시트는 읽지 않는다');
assert.deepEqual(shownSheets({SheetNames: ['명단']}), ['명단']);
assert.equal(KINDS.join.fields.length, 16);

// 퇴사 요청서: 큰 제목 줄, NO. 칸, 숫자·날짜 칸
const leaveHeads = ['NO.', '근로번호', '이름', '생년월일', '핸드폰번호', '퇴사일'];
const left = readSheets([{rows: [['퇴사 요청서'], leaveHeads, ['1', '26000001', '가상하나', '900101', '010-0000-0001', '2026-12-23'], ['2', '', '가상둘', '010203', '', '2026.12.24'], ['3']]}], 'leave');
assert.deepEqual([left.people.length, left.missing], [2, []]);
assert.deepEqual(checkAll(left.people, 'leave').map(r => [r.value, r.errors]), [[{name: '가상하나', birth: '900101', leaveDate: '2026-12-23', workerNo: '26000001', phone: '01000000001'}, {}], [{name: '가상둘', birth: '010203', leaveDate: '2026-12-24', workerNo: '', phone: ''}, {}]]);
assert.deepEqual(Object.keys(check({name: '가'}, 'leave').errors), ['birth', 'leaveDate']);
assert.throws(() => readSheets([{rows: [leaveHeads, ['1', '', '가상하나', '900101', '', '2026-12-23']]}]), /퇴사 요청서예요.*‘퇴사 요청’ 탭/);
assert.throws(() => readSheets([{rows: [heads, person]}], 'leave'), /신규자 신청 양식이에요.*‘신규자 신청’ 탭/);

// 떼어 낼 수 있는 구조: 기존 화면에는 연명부의 버튼 하나만 있고(수정 권한이 있을 때만 보임), DB 변경은 새로 만들기만 한다.
const users = fs.readdirSync('.').filter(f => /\.(html|m?js|css)$/.test(f) && !f.startsWith('newcomer-') && read(f).includes('newcomer-'));
assert.deepEqual(users, ['roster.html'], '기존 화면은 신규자 신청 파일을 쓰지 않는다');
assert.equal(read('roster.html').split('newcomer-').length, 2);
assert.match(read('roster.html'), /id="rosterNewcomer" data-href="newcomer-review\.html" hidden/);
assert.match(read('roster-dashboard-core.js'), /const allowed=canEditRoster\(\);\n  \$\('rosterNewcomer'\)\.hidden=!allowed;/);
const sql = read('supabase/migrations/20261229_newcomer_requests.sql').replace(/--.*$/gm, ''), back = read('supabase/rollback/20261229_newcomer_requests_rollback.sql');
assert.doesNotMatch(sql, /create or replace|drop |alter table public\.(?!she_v24_newcomer_)/i);
// 운영 API 연결(safeupdate)은 조건 없는 UPDATE와 DELETE를 거부한다. 시험 DB에는 없으므로 글로 확인한다.
for (const st of sql.split(';')) if (/\b(delete\s+from|update\s+\S+\s+(\w+\s+)?set)\b/i.test(st)) assert.match(st, /\bwhere\b/i, 'safeupdate would refuse: ' + st);
for (const m of sql.matchAll(/create (?:table|function) (public\.\w+)/g)) assert.ok(back.includes(m[1]), m[1] + ' 되돌리기');
// 업체 화면은 EHS 로그인과 분석 모듈을 쓰지 않고, 기기에는 업체 로그인 값만 남긴다.
const page = read('newcomer-apply.html') + read('newcomer-apply.js');
assert.doesNotMatch(page, /she-v24-index|posthog|she_v24|sessionStorage|innerHTML/);
assert.deepEqual([...new Set(page.match(/localStorage\.\w+\([^,)]*/g))], ['localStorage.getItem(SAVED', 'localStorage.setItem(SAVED', 'localStorage.removeItem(SAVED']);
assert.match(page, /noindex/);
console.log('PASS newcomer rules, form reading, isolation');

// 업체용 주소에는 신청 화면만 올라가고 EHS 주소가 남지 않는다.
{
  const {execFileSync} = await import('node:child_process'), os = await import('node:os'), path = await import('node:path');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-site-'));
  execFileSync(process.execPath, ['scripts/vendor-site.mjs', out]);
  const files = fs.readdirSync(out, {recursive: true}).map(String).filter(f => fs.statSync(path.join(out, f)).isFile()).sort();
  assert.deepEqual(files, ['404.html', '_headers', 'assets/app-icon/ehs-32.png', 'assets/app-icon/ehs-apple-180.png', 'ehs-deferred-libs.js', 'favicon.ico', 'index.html', 'newcomer-apply.css', 'newcomer-apply.js', 'newcomer-rules.js', 'robots.txt', 'vendor/xlsx-0.20.3.full.min.js']);
  assert.match(fs.readFileSync(path.join(out, '_headers'), 'utf8'), /frame-ancestors 'none'\n/);
  fs.rmSync(out, {recursive: true});
}

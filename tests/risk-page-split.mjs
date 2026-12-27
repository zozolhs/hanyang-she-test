// An item cut by a page break must return to its own number, and nothing else may change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context = {window: {}, console, document: {getElementById: id => id === 'mapperForwardFillCheckbox' ? {checked: true} : null}};
vm.createContext(context);
for (const f of ['vendor/xlsx-0.20.3.full.min.js', 'risk-excel.js', 'risk-excel-parser.js'])
  vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), context, {filename: f});
const {XLSX} = context, plain = v => JSON.parse(JSON.stringify(v));

// The approved form: the hazard title covers the cause and the hazard, and a badge column precedes the measure.
const HEAD = ['순서', '작업단계 및 내용', '유해위험요인', '', '위험성\n결정', '위험성 감소대책', '', '잔여\n위험성', '조치자', '확인자'];
function read(rows, bookType = 'xlsx', head = HEAD) {
  const ws = XLSX.utils.aoa_to_sheet([['최초 위험성평가표'], [], head, ...rows]), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'sheet1');
  const sheet = XLSX.read(XLSX.write(wb, {type: 'array', bookType}), {type: 'array'}).Sheets.sheet1;
  const grid = context.extract2DRowsWithUnmergedCells(sheet), at = context.detectBestHeaderRowIndex(grid);
  const map = context.autoGuessColumns(context.buildCombinedColumnHeaders(grid, at), grid, at);
  const items = context.extractItemsFromSheet2D(grid, 'sheet1', at, map, {evalType: '최초 평가', areaTag: 'T', revNo: '', revDate: '', fileName: 't.xls'});
  return {map: plain(map), items: plain([...items]), joined: plain(items.splitReport.joined), review: plain(items.splitReport.review)};
}
const item = (n, body, o = {}) => Object.assign([n, '타공/마킹', '고소작업대', '끼임', '★★', '', body, '★', '이조치', '박확인'], o);
const tail = (body, o = {}) => Object.assign(['', '타공/마킹', '고소작업대', '끼임', '', '', body, '', '', ''], o);
const filler = from => [0, 1, 2, 3].map(i => item(from + i, `채움 대책 ${from + i}번 원상복구 확인`));
const body = (r, n) => r.items.find(i => i.sourceSerialNo === n).excelSourceParts.body;

// Columns: the cause must not be read as the hazard.
let r = read([item(1, '방지봉 원상'), [], HEAD, tail('복구 실시'), ...filler(2)]);
assert.deepEqual(r.map, {taskCol: 1, causeCol: 2, hazardCol: 3, measureCol: 5});
assert.equal(r.items[0].causeObj, '고소작업대'); assert.equal(r.items[0].hazardText, '끼임');
// A word cut in two is closed again when the file knows the word; people and row stay those of the numbered row.
assert.equal(body(r, 1), '방지봉 원상복구 실시');
assert.deepEqual([r.items[0].excelSourceParts.actionBy, r.items[0].excelSourceParts.checkedBy, r.items[0].rowNo], ['이조치', '박확인', '4행']);
assert.deepEqual([r.joined, r.review], [[{no: 1, rowNo: '7행'}], []]);
assert.deepEqual(r.items.map(i => i.sourceSerialNo), [1, 2, 3, 4, 5]);
// Separate words keep a space; text repeated on the next page is kept once; three pages in a row are one item.
assert.equal(body(read([item(1, '내림 진행 시'), HEAD, tail('의사소통 사전 협의'), ...filler(2)]), 1), '내림 진행 시 의사소통 사전 협의');
assert.equal(body(read([item(1, '작업 실시, 전담팀 외 절단시 1-OUT 적용'), HEAD, tail('전담팀 외 절단시 1-OUT 적용'), ...filler(2)]), 1), '작업 실시, 전담팀 외 절단시 1-OUT 적용');
assert.equal(body(read([item(1, '융착기 구동부'), HEAD, tail('에 발이 끼임'), ...filler(2)]), 1), '융착기 구동부에 발이 끼임');
r = read([item(1, '첫 쪽'), HEAD, tail('둘째 쪽'), HEAD, tail('셋째 쪽'), ...filler(2)]);
assert.equal(body(r, 1), '첫 쪽 둘째 쪽 셋째 쪽'); assert.equal(r.items.length, 5);

// Not a cut item: left as it is and reported.
for (const [name, rows] of Object.entries({
  'no page break': [item(1, '대책 내용'), tail('번호 없는 줄')],
  'has a person': [item(1, '대책 내용'), HEAD, tail('번호 없는 줄', {8: '이조치'})],
  'has a rating': [item(1, '대책 내용'), HEAD, tail('번호 없는 줄', {4: '★'})],
  'other hazard': [item(1, '대책 내용'), HEAD, tail('번호 없는 줄', {3: '떨어짐'})],
  'other cause': [item(1, '대책 내용'), HEAD, tail('번호 없는 줄', {2: '사다리'})],
  'other task': [item(1, '대책 내용'), HEAD, tail('번호 없는 줄', {1: '정리정돈'})],
})) {
  r = read([...rows, ...filler(2)]);
  assert.equal(r.joined.length, 0, name); assert.equal(r.review.length, 1, name); assert.equal(r.items.length, 6, name);
  assert.equal(body(r, 1), '대책 내용', name);
}
// A sheet without any number is not judged at all.
r = read([tail('번호 없는 가'), tail('번호 없는 나'), HEAD, tail('번호 없는 다')]);
assert.deepEqual([r.items.length, r.joined, r.review], [3, [], []]);

// Long files with many cut items, .xlsx and .xls: every number once, in order, all text kept, other items untouched.
let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (const [count, cuts, type] of [[1200, 12, 'xlsx'], [1893, 60, 'biff8'], [3000, 150, 'xlsx'], [1000, 0, 'biff8']]) {
  const at = new Set(); while (at.size < cuts) at.add(5 + Math.floor(random() * (count - 10)));
  const rows = [], whole = [], expected = []; let line = 0;
  for (let n = 1; n <= count; n++) {
    const kind = {1: '작업' + Math.floor(n / 90), 2: '기인물' + Math.floor(n / 9), 3: '위험' + Math.floor(n / 4), 5: n % 3 ? '' : '지침'}, text = `대책 ${n}번 본문을 확인한다`;
    if (at.has(n)) { rows.push(item(n, text, kind), [], HEAD, tail(`이어지는 글 ${n}`, {...kind, 5: ''})); line = 0; expected.push(`${text} 이어지는 글 ${n}`); }
    else { rows.push(item(n, text, kind)); expected.push(text); if (++line === 15) { rows.push([], HEAD); line = 0; } }
    whole.push(kind);
  }
  r = read(rows, type);
  assert.deepEqual(r.items.map(i => i.sourceSerialNo), Array.from({length: count}, (_, i) => i + 1));
  assert.deepEqual(r.items.map(i => i.excelSourceParts.body.replace(/^\[지침\] /, '').replace(/^지침 /, '')), expected);
  r.items.forEach((i, k) => assert.deepEqual([i.taskTitle, i.causeObj, i.hazardText], [whole[k][1], whole[k][2], whole[k][3]]));
  assert.deepEqual([r.joined.length, r.review.length], [cuts, 0]);
}
console.log('PASS risk page split: cut items rejoin their own number');

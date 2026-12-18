// SheetJS 0.18.5 (old cdnjs build) -> 0.20.3 (vendor/) parity for every way the site uses it:
// read options, sheet_to_json options, cell objects the roster/risk importers inspect, and
// the export path (aoa_to_sheet/json_to_sheet -> write -> read back).
// Workbooks come from ExcelJS (a different writer than SheetJS), in xlsx, xls and csv forms.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const KST = process.env.TZ === 'Asia/Seoul';
const require = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json');
const ExcelJS = require('exceljs');
const load = file => { const ctx = {console}; ctx.self = ctx; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(file, 'utf8'), ctx); return ctx.XLSX; };
const OLD = load(require.resolve('xlsx/dist/xlsx.full.min.js'));
const NEW = load('vendor/xlsx-0.20.3.full.min.js');
assert.equal(OLD.version, '0.18.5'); assert.equal(NEW.version, '0.20.3');

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('명단');
ws.addRow(['번호', '성명', '생년월일', '입사일', '직종', '연락처', '비율', '금액', '확인', '비고']);
for (let i = 1; i <= 400; i++) {
  ws.addRow([i, '근로자' + i, new Date(Date.UTC(1960 + i % 40, i % 12, 1 + i % 28)),
    new Date(Date.UTC(2024, i % 12, 1 + i % 27, 9, 30)), i % 7 ? '형틀목공' : '용접공',
    '010-' + String(1000 + i).padStart(4, '0') + '-' + String(i).padStart(4, '0'),
    (i % 100) / 100, i * 12345.5, i % 2 === 0, i % 9 ? '' : '  공백 포함 ' + i]);
  if (i % 50 === 0) ws.addRow([]);
}
ws.getColumn(7).numFmt = '0%'; ws.getColumn(8).numFmt = '#,##0.00'; ws.getColumn(3).numFmt = 'yyyy-mm-dd';
ws.getColumn(4).numFmt = 'yyyy-mm-dd hh:mm';
ws.mergeCells('J2:J4');
ws.getCell('L1').value = {formula: 'SUM(A2:A10)', result: 45};
const risk = wb.addWorksheet('위험성평가');
risk.addRow(['공정', '세부작업', '유해위험요인', '가능성', '중대성', '위험성', '감소대책']);
for (let i = 0; i < 120; i++) risk.addRow(['배관', '행거 설치 ' + i, '추락\n(고소작업)', 1 + i % 5, 1 + i % 4, {formula: 'D' + (i + 2) + '*E' + (i + 2), result: (1 + i % 5) * (1 + i % 4)}, '안전대 착용']);
risk.mergeCells('A2:A20');
const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
const csv = Buffer.concat([Buffer.from('\uFEFF'), Buffer.from(await wb.csv.writeBuffer({sheetName: '명단'}))]);
const xls = OLD.write(OLD.read(xlsx, {type: 'buffer'}), {type: 'buffer', bookType: 'biff8'});

// [old options, new options]. The roster import drops cellNF with 0.20.3: in 0.20.3 sheet_to_json(raw)
// turns a text or boolean cell that carries a date number format into an Invalid Date, and only
// cellNF:true stores that format on text cells. The roster code never reads cell.z.
const READS = [[{type: 'array'}, {type: 'array'}], [{type: 'array', cellDates: true, cellNF: true, cellText: true}, {type: 'array', cellDates: true, cellText: true}]];
const JSONS = [{header: 1, defval: '', raw: true, blankrows: true}, {header: 1, raw: false, defval: '', blankrows: false}, {header: 1, defval: '', blankrows: true}, {}];
const plain = v => JSON.parse(JSON.stringify(v));
const cells = s => Object.fromEntries(Object.entries(s).map(([k, c]) => [k, k[0] === '!' ? c : {t: c.t, v: Object.prototype.toString.call(c.v) === '[object Date]' ? c.v.toISOString() : c.v, w: c.t === 's' && c.w === c.v ? undefined : c.w}]));
let checks = 0;
if (!KST) for (const [name, bytes] of [['xlsx', xlsx], ['xls', xls], ['csv', csv]]) {
  for (const [opts, nopts] of READS) {
    const a = OLD.read(new Uint8Array(bytes), {...opts}), b = NEW.read(new Uint8Array(bytes), {...nopts});
    assert.deepEqual(plain(b.SheetNames), plain(a.SheetNames), name);
    for (const sn of a.SheetNames) {
      assert.deepEqual(plain(cells(b.Sheets[sn])), plain(cells(a.Sheets[sn])), `${name} ${sn} cells ${JSON.stringify(nopts)}`);
      for (const j of JSONS) { assert.deepEqual(plain(NEW.utils.sheet_to_json(b.Sheets[sn], j)), plain(OLD.utils.sheet_to_json(a.Sheets[sn], j)), `${name} ${sn} json ${JSON.stringify(j)}`); checks++; }
      assert.deepEqual(plain(NEW.utils.decode_range(b.Sheets[sn]["!ref"])), plain(OLD.utils.decode_range(a.Sheets[sn]["!ref"])));
    }
  }
}
// Export path used by the roster/risk downloads.
const rows = [['성명', '생년월일', '금액'], ['홍길동', '1980-01-02', 1234.5], ['김안전', new Date(Date.UTC(1990, 4, 6)), 0]];
const objs = [{성명: '홍길동', 직종: '용접공', 인원: 3}, {성명: '김안전', 직종: '', 인원: 0}];
for (const L of [OLD, NEW]) assert.equal(L.utils.encode_col(27), 'AB');
const exported = L => { const book = L.utils.book_new(); L.utils.book_append_sheet(book, L.utils.aoa_to_sheet(rows), '명단'); L.utils.book_append_sheet(book, L.utils.json_to_sheet(objs), '요약'); return L.write(book, {type: 'array', bookType: 'xlsx'}); };
if (!KST) for (const [w, r] of [[OLD, NEW], [NEW, OLD], [NEW, NEW]]) {
  const book = r.read(new Uint8Array(exported(w)), {type: 'array', cellDates: true});
  const ref = OLD.read(new Uint8Array(exported(OLD)), {type: 'array', cellDates: true});
  for (const sn of ['명단', '요약']) assert.deepEqual(plain(r.utils.sheet_to_json(book.Sheets[sn], {header: 1, raw: false, defval: ''})), plain(OLD.utils.sheet_to_json(ref.Sheets[sn], {header: 1, raw: false, defval: ''})), 'export ' + sn);
  checks++;
}
// Korea time: 0.18.5 returns Excel dates 52 seconds early (1899 Seoul local mean time); 0.20.3
// returns the exact instant. The roster importer gives the same day with both
// (qa/roster-export-xlsx.mjs runs it in Asia/Seoul).
if (KST) {
  const day = (L, o) => { const v = L.utils.sheet_to_json(L.read(new Uint8Array(xlsx), {...o}).Sheets['명단'], {header: 1, defval: '', raw: true, blankrows: true})[1][2]; return `${v.getFullYear()}-${v.getMonth() + 1}-${v.getDate()}`; };
  assert.equal(day(NEW, READS[1][1]), '1961-2-2');
  assert.equal(day(OLD, READS[1][0]), '1961-2-1');
  console.log('KST library level: 0.18.5 1961-2-1 23:59:08, 0.20.3 1961-2-2 00:00');
  process.exit(0);
}
assert.equal(new Date(0).getTimezoneOffset(), 0, 'run the parity part in UTC');
const kst = spawnSync(process.execPath, [new URL(import.meta.url).pathname], {env: {...process.env, TZ: 'Asia/Seoul'}, encoding: 'utf8'});
process.stdout.write(kst.stdout + kst.stderr); assert.equal(kst.status, 0, 'KST check');
console.log(`XLSX_UPGRADE_PARITY 0.18.5 -> 0.20.3: ${checks} identical outputs (xlsx/xls/csv reads, cells, sheet_to_json, export round-trip)`);

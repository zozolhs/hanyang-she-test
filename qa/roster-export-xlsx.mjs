import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(process.env.ROSTER_QA_DEPS+'/package.json');
const ExcelJS=require('exceljs');
// The site's own SheetJS build (vendor/), loaded the way the browser loads it.
const XLSX=(()=>{const c={};c.self=c;vm.createContext(c);vm.runInContext(fs.readFileSync('vendor/xlsx-0.20.3.full.min.js','utf8'),c);return c.XLSX;})();
const html=readRosterSource();
const part=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return html.slice(i,j);};
const ctx=vm.createContext({window:{crypto:{randomUUID:()=>Math.random().toString()},XLSX},XLSX,isWelderJob:j=>j==='용접공',getTodayDate:()=> '2026-12-09',setTimeout});
vm.runInContext(part('const FIELD_DEFS =','const CLASS_TO_EDU')+part('function strictDate(s) {','function addCalendarMonths')+part('function rosterCommonKey','function readServerRecords')+part('function rosterEducationParts','function paintRosterEducationParts')+part('const ROSTER_EXPORT_COLUMNS','async function exportRosterExcel')+part('const ROSTER_IMPORT_ALIASES','/* 중복 방지:')+part('function normalizedRosterNumber','function rosterAuditSummary')+part('function rosterBatchText','function bindTableEvents')+';globalThis.api={normalizeRecord,writeRosterDownloadWorkbook,parseExcelWorkbook,rosterExportRecords,ROSTER_EXPORT_KEYS}',ctx);
const a=ctx.api;
const rows=[a.normalizeRecord({uid:'a',workerNo:'00123456',name:'가상A',birth:'900101',job:'관리감독자 (협력사)',educationType:'입문',educationBatch:'8차',eduCommon:'2026-12-01 8h',eduClosed:'2026-12-01 4h',eduRegular:'2026-12-05',phone:'01000000001',process:'배관',employeeId:'직변 테스트'}),a.normalizeRecord({uid:'b',workerNo:'00123457',name:'가상B',birth:'900102',job:'배관공',educationType:'보수',eduCommon:'2026-12-02 4h'})];
for(const selected of [new Set(),new Set(['a']),new Set(['none'])]){
 const chosen=a.rosterExportRecords(rows,selected);const wb=new ExcelJS.Workbook();const sh=await a.writeRosterDownloadWorkbook(wb,chosen);const buffer=await wb.xlsx.writeBuffer();
 const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(buffer);const r=reopened.worksheets[0];
 assert.equal(r.getCell('B2').value,'근로번호');assert.equal(r.getCell('B2').fill.fgColor.argb,'FFD0CECE');assert.equal(r.getCell('B2').border.bottom.style,'thin');
 assert.equal(r.getCell(12,2).value,'총 인원');assert.equal(Number(r.getCell(13,2).value.result),chosen.length);
 assert.equal(r.getCell(10,2).value,'입문');assert.equal(Number(r.getCell(11,2).value.result),chosen.filter(x=>x.educationType==='입문').length);
 const hour=a.ROSTER_EXPORT_KEYS.indexOf('eduCommonOther:hours')+1;
 if(!chosen.length)assert.throws(()=>a.parseExcelWorkbook(XLSX.read(buffer,{type:'buffer',cellDates:true,cellText:true})),/근로자 데이터가 없습니다/);
 if(chosen.length){assert.equal(r.getCell('B3').value,'00123456');assert.equal(r.getCell(3,hour).value,0);assert.equal(r.getCell(3,hour).fill.fgColor.argb,'FFFFC7CE');
 const imported=a.parseExcelWorkbook(XLSX.read(buffer,{type:'buffer',cellDates:true,cellText:true}));assert.equal(imported.records.length,chosen.length);assert.equal(imported.records[0].workerNo,'00123456');assert.equal(imported.records[0].eduCommonSupervisor,'2026-12-01 8h');assert.equal(imported.records[0].eduClosed,'2026-12-01 4h');assert.equal(imported.records[0].eduRegular,'2026-12-05');assert.equal(imported.records[0].employeeId,'직변 테스트');}
}
console.log('Actual XLSX bytes round-trip, selection, gray header, borders, zero fill and summaries PASS');

const supplierSheet=XLSX.utils.aoa_to_sheet([
 ['NO','근로번호','이름','생년월일','성별','혈액형','교육구분','업체명','직종','차수','교육시작일','홍채등록일','연락처','기종','재입사여부','건설업경력 1년미만 여부','안전모','조끼','안전화 사이즈','자격인증(교육예정포함)','비고'],
 [1,'','가상협력사A',960711,'남','O(+) 형','수료','가상업체','공사관리자 (협력사)','1차수',20260101,20260102,'01012341234','삼성','O','o','제외1','제외2',270,'자격예정','비고'],
 [2,'','가상협력사B',960712,'남','','입문','가상업체','배관공','','','','','','X','X','','','','','']
]);
const supplierWb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(supplierWb,supplierSheet,'1차수');
const supplierBytes=XLSX.write(supplierWb,{type:'buffer',bookType:'xlsx'});
const importedSupplier=a.parseExcelWorkbook(XLSX.read(supplierBytes,{type:'buffer',cellDates:true,cellText:true}));
assert.equal(importedSupplier.records.length,2);
const [sa,sb]=importedSupplier.records;
assert.equal(sa.educationBatch,'1차');assert.equal(sb.educationBatch,'1차');assert.equal(sa.experienceUnder1,'O');assert.equal(sb.experienceUnder1,'X');assert.equal(sa.qualificationStatus,'자격예정');assert.equal(sa.rehireDate,'');assert.equal(sb.rehireDate,'');assert.equal(sa.educationStartDate,'2026-01-01');assert.equal(sa.samsungStartDate,'2026-01-02');assert.equal(sa.phone,'01012341234');assert.equal(sa.eduCommon,'');assert.equal(sa.__importIssues.length,0);assert.equal(sb.__importIssues.length,0);
const exportWb=new ExcelJS.Workbook();await a.writeRosterDownloadWorkbook(exportWb,importedSupplier.records);const exportBytes=await exportWb.xlsx.writeBuffer();
const back=a.parseExcelWorkbook(XLSX.read(exportBytes,{type:'buffer',cellDates:true,cellText:true}));
assert.equal(back.records.length,2);assert.equal(back.records[0].experienceUnder1,'O');assert.equal(back.records[1].experienceUnder1,'X');assert.equal(back.records[0].qualificationStatus,'자격예정');
console.log('Real supplier XLSX and EHS export/reimport PASS');

// Supplier file whose dates are real Excel date cells (not text), read in Korea time as well.
// At library level SheetJS 0.18.5 returns these 52 seconds early in Asia/Seoul and 0.20.3 returns
// the exact instant; the importer must give the same day with either.
{
 const wb=new ExcelJS.Workbook(),sh=wb.addWorksheet('1차수');
 sh.addRow(['NO','근로번호','이름','생년월일','성별','교육구분','업체명','직종','차수','교육시작일','홍채등록일','연락처']);
 sh.addRow([1,'','가상날짜A',960711,'남','수료','가상업체','배관공','1차수',new Date(Date.UTC(2026,0,1)),new Date(Date.UTC(2026,0,2)),'01012341234']);
 sh.getColumn(10).numFmt='yyyy-mm-dd';sh.getColumn(11).numFmt='yyyy-mm-dd';
 const r=a.parseExcelWorkbook(XLSX.read(Buffer.from(await wb.xlsx.writeBuffer()),{type:'buffer',cellDates:true,cellText:true})).records[0];
 assert.equal(r.educationStartDate,'2026-01-01',process.env.TZ);assert.equal(r.samsungStartDate,'2026-01-02',process.env.TZ);
 console.log('Excel date cells keep their day ('+(process.env.TZ||'local')+') PASS');
}
if(process.env.TZ!=='Asia/Seoul'){const {spawnSync}=await import('node:child_process');const k=spawnSync(process.execPath,[new URL(import.meta.url).pathname],{env:{...process.env,TZ:'Asia/Seoul'},encoding:'utf8'});process.stdout.write(k.stdout+k.stderr);assert.equal(k.status,0,'Asia/Seoul run');}

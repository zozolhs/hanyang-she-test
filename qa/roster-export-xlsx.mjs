import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(process.env.ROSTER_QA_DEPS+'/package.json');
const ExcelJS=require('exceljs'),XLSX=require('xlsx');
const html=fs.readFileSync('roster.html','utf8');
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
 if(!chosen.length)assert.throws(()=>a.parseExcelWorkbook(XLSX.read(buffer,{type:'buffer',cellDates:true,cellNF:true,cellText:true})),/근로자 데이터가 없습니다/);
 if(chosen.length){assert.equal(r.getCell('B3').value,'00123456');assert.equal(r.getCell(3,hour).value,0);assert.equal(r.getCell(3,hour).fill.fgColor.argb,'FFFFC7CE');
 const imported=a.parseExcelWorkbook(XLSX.read(buffer,{type:'buffer',cellDates:true,cellNF:true,cellText:true}));assert.equal(imported.records.length,chosen.length);assert.equal(imported.records[0].workerNo,'00123456');assert.equal(imported.records[0].eduCommonSupervisor,'2026-12-01 8h');assert.equal(imported.records[0].eduClosed,'2026-12-01 4h');assert.equal(imported.records[0].eduRegular,'2026-12-05');assert.equal(imported.records[0].employeeId,'직변 테스트');}
}
console.log('Actual XLSX bytes round-trip, selection, gray header, borders, zero fill and summaries PASS');

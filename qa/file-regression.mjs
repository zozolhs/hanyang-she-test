import fs from "node:fs/promises";
import {createRequire} from "node:module";
const require=createRequire(process.env.RUNNER_TEMP+"/ehsqa/package.json");
const XLSX=require("xlsx"),ExcelJS=require("exceljs"),pdfjs=require("pdfjs-dist/legacy/build/pdf.js"),{PDFDocument,StandardFonts}=require("pdf-lib");
let ok=0,fail=0;
function check(name,v){console.log("CHECK",name,v?"PASS":"FAIL");v?ok++:fail++;if(!v)throw Error(name);}
async function section(name,fn){try{await fn()}catch(e){console.log("SECTION_FAILED",name,String(e.message).slice(0,200));fail++;}}
const read=name=>fs.readFile(name,"utf8");
function funcs(src,names,indent=""){return names.map(n=>{const re=new RegExp("^"+indent+"(?:async )?function "+n+"\\(","m"),m=re.exec(src);if(!m)throw Error("missing "+n);const end=src.indexOf("\n"+indent+"}",m.index);if(end<0)throw Error("end "+n);return src.slice(m.index,end+indent.length+2)}).join("\n");}
function slice(src,a,b){const i=src.indexOf(a),j=src.indexOf(b,i+1);if(i<0||j<0)throw Error("anchor "+a);return src.slice(i,j)}
function downloaded(){let blob=null,blocked=false;const els=new Map(),document={getElementById(id){if(!els.has(id))els.set(id,{});return els.get(id)},createElement:()=>({click(){},remove(){}}),body:{appendChild(){},removeChild(){}}};const URL={createObjectURL(b){blob=b;return "blob:qa"},revokeObjectURL(){}};return {document,URL,els,get:()=>blob,block:()=>blocked,setBlock:v=>blocked=v};}
await section("roster",async()=>{
 const src=await read("roster.html");
 const start=src.indexOf("const FIELD_DEFS = "),defs=src.slice(start,src.indexOf("\n];",start)+3)+"\n"+src.match(/^const EDU_KEYS\s*=\s*\[[^\n]*\];/m)[0]+"\n"+slice(src,"const ROSTER_IMPORT_ALIASES","function cleanedHeader")+"\n"+slice(src,"const ROSTER_EXPORT_HEADERS","function makeRosterExportMatrix")+"\n"+slice(src,"const ROSTER_EXCEL_WIDTHS","function rosterExcelConditionalRules")+"\n"+slice(src,"const ROSTER_EXPORT_EDUCATION_COLORS","function applyRosterExportEducationColor");
 const template=src.match(/const ROSTER_TEMPLATE_BASE64 = '[A-Za-z0-9+/=]+';/)[0];
 const names=["makeUid","strictDate","normalizeRecord","normalizeRosterJob","isWelderJob","normalizedRosterNumber","normalizedRosterName","normalizedRosterBirth","rosterIdentity","rosterLabel","isSameRosterField","latestRosterEducation","mergeRosterImport","makeRosterExportMatrix","cleanedHeader","getHeaderMatch","isDateSubheading","isHourSubheading","excelColLabel","getExcelCell","getRawCell","expandedHeaderRows","candidateHeaderMap","findSheetHeader","dateToIso","excelInputDate","cellTextPreservingZeros","normalizeExcelImportedValue","readEducationImport","parseExcelWorkbook","decodeTemplateBase64","rosterExcelConditionalRules","applyRosterExportEducationColor","formatRosterDownloadSheet","getTodayDate","exportRosterExcel"];
 const dl=downloaded();let records=[];
 const window={XLSX,SHEMobileExportGuard:{block:dl.block},EHSLibs:{ensure:async()=>ExcelJS}};
 const m=new Function("window","XLSX","ExcelJS","document","URL","$","requireAccess","collectRows","buildExcelFilename","alert","setTimeout",defs+"\n"+template+"\n"+funcs(src,names)+"\nreturn {parseExcelWorkbook,mergeRosterImport,exportRosterExcel};")(window,XLSX,ExcelJS,dl.document,dl.URL,id=>dl.document.getElementById(id),()=>true,()=>records,()=>"qa.xlsx",e=>{throw Error(e)},(f,ms)=>ms===0?globalThis.setTimeout(f,0):0);
 const wb=XLSX.utils.book_new();const head=["근로번호","성명","생년월일","업체","직종","핸드폰 기종","교육구분","공통","신규자교육일자"];
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([head,["00123456","가상가","810101","QA","배관공","QA phone","수료",8,"2026-08-28"],["00123457","가상나","820101","QA","배관공","","입문",2,""]]),"첫번째");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([head,["00123456","가상가","810101","QA","배관공","QA phone","수료",8,"2026-08-28"],["00123458","가상다","830101","QA","용접공","","보수",0,"2026-08-28"]]),"두번째");
 for(const bookType of ["xlsx","biff8"]){
 const bytes=XLSX.write(wb,{type:"buffer",bookType});const parsed=m.parseExcelWorkbook(XLSX.read(bytes,{type:"buffer",cellDates:true,cellNF:true,cellText:true}));
 check(bookType+"_multisheet",parsed.records.length===4&&parsed.details.length===2);
 check(bookType+"_date_missing",parsed.records[1].eduCommon===""&&parsed.records[1].__importIssues.length===1);
 check(bookType+"_zero",parsed.zeroIgnored===1);
 const result=m.mergeRosterImport([{uid:"qa",workerNo:"00123456",name:"가상가",birth:"810101",eduCommon:"2026-08-28 2h"}],parsed.records,{mode:"latest"});
 check(bookType+"_same_date_and_duplicate",result.records.length===3&&result.records[0].eduCommon==="2026-08-28 8h"&&result.records[0].uid==="qa"&&result.stats.inFileDuplicates===1);
 records=result.records;
 }
 await m.exportRosterExcel();check("roster_real_export",dl.get() instanceof Blob);
 const output=new ExcelJS.Workbook();await output.xlsx.load(await dl.get().arrayBuffer());const sh=output.worksheets[0];
 check("roster_export_fields",sh.getCell("B2").value==="00123456"&&sh.getCell("K1").value==="핸드폰 기종"&&sh.getCell("K2").value==="QA phone"&&sh.getCell("R2").value==="2026-08-28 8h");
 check("roster_export_color",sh.getCell("M2").fill.fgColor.argb==="FFB5E61D");
 const previous=dl.get();dl.setBlock(true);await m.exportRosterExcel();check("roster_mobile_block",dl.get()===previous);
});
await section("risk",async()=>{
 const src=await read("risk.html"),names=["cleanHeaderToken","computeColumnSpans","readSpanText","riskSourceColumns","riskSourceSerialColumn","riskExtractSourceParts","riskReadSourceSerial","isRepeatingHeaderOrMetaRow","extractItemsFromSheet2D","extract2DRowsWithUnmergedCells"];
 const m=new Function("XLSX","document",funcs(src,names,"    ")+"\nreturn {extractItemsFromSheet2D,extract2DRowsWithUnmergedCells};")(XLSX,{getElementById:()=>({checked:true})});
 const ws=XLSX.utils.aoa_to_sheet([["순서","작업명","기인물","위험요인","위험성감소대책","조치자","확인자"],[1,"작업A","공구","위험 A","테스트 감소 대책","가상조치","가상확인"],[2,"","","","테스트 두 번째 대책","가상조치","가상확인"],[3,"작업B","","","테스트 감소 대책","가상조치","가상확인"]]);ws["!merges"]=[{s:{r:1,c:1},e:{r:2,c:1}},{s:{r:1,c:2},e:{r:2,c:2}},{s:{r:1,c:3},e:{r:2,c:3}}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"QA");
 for(const bookType of ["xlsx","biff8"]){const book=XLSX.read(XLSX.write(wb,{type:"buffer",bookType}),{type:"buffer"});const rows=m.extract2DRowsWithUnmergedCells(book.Sheets.QA);const a=m.extractItemsFromSheet2D(rows,"QA",0,{taskCol:1,causeCol:2,hazardCol:3,measureCol:4},{evalType:"최초 평가",areaTag:"QA",fileName:"QA.xlsx",revNo:"1",revDate:"2026-12-03"});check(bookType+"_risk_merged",a.length===3&&a[1].taskTitle==="작업A"&&a[1].hazardText==="위험 A");check(bookType+"_risk_category",a[2].taskTitle==="작업B"&&a[2].hazardText==="위험요인 미기재");check(bookType+"_risk_original_row",a[2].sourceSerialNo===3&&a[2].rowNo==="4행"&&a[0].excelSourceParts.actionBy==="가상조치");}
});
await section("health",async()=>{
 const src=await read("health_check.html"),dl=downloaded();let parsedRecords=[];
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 for(const label of ["QA page one","QA page two"]){const page=pdf.addPage();page.drawText(label,{x:30,y:700,font,size:12});}
 const bytes=await pdf.save();
 const window={EHSLibs:{ensure:async key=>key==="pdfjs"?{GlobalWorkerOptions:pdfjs.GlobalWorkerOptions,getDocument(options){pdfjs.GlobalWorkerOptions.workerSrc=require.resolve("pdfjs-dist/legacy/build/pdf.worker.js");return pdfjs.getDocument(options)}}:ExcelJS},SHEMobileExportGuard:{block:dl.block}};
 const code=funcs(src,["extractPagesTextFromPdf","extractBirthDate","parseHealthGrades","hcIsEcgTarget","parseEcgStatus","extractExplicitRiskLevel","parseHealthDataFromPages","downloadCompletedExcel"],"    ");
 const m=new Function("window","ExcelJS","document","URL","hcAccess","hcRequireWrite","hcBatchBusy","hcMode","parsedRecords","alert","setTimeout",code+"\nreturn {extractPagesTextFromPdf,parseHealthDataFromPages,downloadCompletedExcel};")(window,ExcelJS,dl.document,dl.URL,{allowed:true},()=>true,false,"legacy",parsedRecords,e=>{throw Error(e)},(f,ms)=>ms===0?globalThis.setTimeout(f,0):0);
 const lines=await m.extractPagesTextFromPdf(bytes.buffer);check("actual_pdf_text_extract",lines.length===2&&lines[0].includes("QA page one")&&lines[1].includes("QA page two"));
 parsedRecords.push(m.parseHealthDataFromPages(["수검자성명 가상인\n주민등록번호 810101-1******\n검진일자 2026-11-20\n성모병원\n120/80 mmHg\n공복혈당 95\nD1 고혈압","발병 위험 수준은 고위험군으로 평가되었습니다."],"qa.pdf"));
 await m.downloadCompletedExcel();check("health_real_export",dl.get() instanceof Blob);const out=new ExcelJS.Workbook();await out.xlsx.load(await dl.get().arrayBuffer());const ws=out.getWorksheet("Chkup");check("health_export_grade",ws.getCell("L7").value==="질환D1"&&ws.getCell("Y7").value===120&&ws.getCell("AB7").value==="평택성모병원");
 const prev=dl.get();dl.setBlock(true);await m.downloadCompletedExcel();check("health_mobile_block",prev===dl.get());
});
console.log("TOTAL",ok,fail);if(fail)process.exitCode=1;

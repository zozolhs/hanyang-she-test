import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const rules={"sharedRanges":[["    // 지정된 가로 열 범위","    function riskSourceSerialColumn("],["    function riskHasSourceSerial(","    function riskSourceColumns("],["    function riskSaveDisplayedMeasure(","    function readSpanText("]],"ready":"\nwindow.EHSRiskExcelParserReady='20261210-risk-split4';\n","oldReader":"    async function handleExcelFileUpload(file) {\n      try {await window.EHSLibs.ensure(\"xlsx\");} catch(err){showToast(err.message);return;}\n      if(!requireServerAdmin())return;\n      const reader = new FileReader();\n      reader.onload = function (e) {\n        try {\n          const data = new Uint8Array(e.target.result);\n          const workbook = XLSX.read(data, { type: 'array' });\n          openSmartExcelMapperWithWorkbook(workbook, file.name);\n        } catch (err) {\n          showToast('엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.');\n        }\n      };\n      reader.readAsArrayBuffer(file);\n    }\n\n","newReader":"    // Only the worksheet parser is deferred; source identity helpers stay eager.\n    let riskExcelParserPending=null;\n    let riskExcelReadSerial=0;\n    function invalidateRiskExcelRead(){riskExcelReadSerial++;}\n    document.addEventListener('she:session-reset',invalidateRiskExcelRead);\n    document.addEventListener('she:permission-hint',invalidateRiskExcelRead);\n    window.addEventListener('pagehide',invalidateRiskExcelRead);\n    function ensureRiskExcelParser(){\n      if(window.EHSRiskExcelParserReady==='20261210-risk-split4')return Promise.resolve();\n      if(riskExcelParserPending)return riskExcelParserPending;\n      riskExcelParserPending=new Promise((resolve,reject)=>{\n        const script=document.createElement('script');\n        script.src='./risk-excel-parser.js?v=20261210-risk-split4';\n        script.async=true;\n        let done=false,timer=null;\n        const finish=error=>{\n          if(done)return;done=true;clearTimeout(timer);\n          script.onload=script.onerror=null;\n          if(error){script.remove();reject(error);}else resolve();\n        };\n        script.onload=()=>finish(window.EHSRiskExcelParserReady==='20261210-risk-split4'?null:new Error('엑셀 분석 모듈을 초기화하지 못했습니다.'));\n        script.onerror=()=>finish(new Error('엑셀 분석 모듈을 불러오지 못했습니다. 파일을 다시 선택하세요.'));\n        timer=setTimeout(()=>finish(new Error('엑셀 분석 모듈 로딩 시간이 초과되었습니다. 파일을 다시 선택하세요.')),25000);\n        try{document.head.appendChild(script);}catch(error){finish(error);}\n      }).finally(()=>{riskExcelParserPending=null;});\n      return riskExcelParserPending;\n    }\n    async function handleExcelFileUpload(file) {\n      if(!requireServerAdmin())return;\n      const serial=++riskExcelReadSerial;\n      const token=sessionStorage.getItem('she_v24_opaque_session_test');\n      const current=()=>serial===riskExcelReadSerial&&!!token&&token===sessionStorage.getItem('she_v24_opaque_session_test')&&\n        window.SHEIndex?.canWrite('safety')&&!document.getElementById('adminModal').classList.contains('hidden')&&\n        !document.getElementById('adminTab_excel').classList.contains('hidden');\n      try {\n        await Promise.all([window.EHSLibs.ensure(\"xlsx\"),ensureRiskExcelParser()]);\n        if(!current())return;\n        const reader = new FileReader();\n        reader.onload = function (e) {\n          if(!current())return;\n          try {\n            const data = new Uint8Array(e.target.result);\n            const workbook = XLSX.read(data, { type: 'array' });\n            openSmartExcelMapperWithWorkbook(workbook, file.name);\n          } catch (err) {\n            showToast('엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.');\n          }\n        };\n        reader.onerror=()=>{if(current())showToast('엑셀 파일을 읽지 못했습니다. 다시 선택하세요.');};\n        reader.readAsArrayBuffer(file);\n      }catch(err){if(current())showToast(err.message);}\n    }\n\n"};
const base='ce237b651312c29e57285bb4479172e6e0194d71';
const original=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
// 2026-12-17 perf: the in-browser Tailwind compiler was replaced by a prebuilt stylesheet. Undo exactly
// that one allowlisted edit so the earlier byte-for-byte reconstructions still apply to the rest of risk.html.
const PERF_CSS=[['  <!-- Tailwind CSS (prebuilt static file; was the cdn.tailwindcss.com in-browser compiler) -->\n  <link rel="stylesheet" href="./risk-tailwind.css?v=20261217-perf1">\n','  <!-- Tailwind CSS CDN -->\n  <script src="https://cdn.tailwindcss.com"></script>\n']];
const read=p=>{let s=fs.readFileSync(p,'utf8');if(p==='risk.html')for(const [now,before] of PERF_CSS)s=once(s,now,before);return s;};
function once(s,a,b){assert.equal(s.split(a).length,2,a.slice(0,100));return s.replace(a,()=>b);}
function part(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
export function verifyPhase4(){
 const old=original('risk-excel.js');const shared=rules.sharedRanges.map(([a,b])=>part(old,a,b));
 let parser=old;for(const s of shared)parser=once(parser,s,'');
 assert.equal(read('risk-excel.js'),shared.join(''));
 assert.equal(read('risk-excel-parser.js'),parser+rules.ready);
 let imp=once(original('risk-import.js'),rules.oldReader,rules.newReader);
 imp=once(imp,'    function cancelExcelMapper() {\n','    function cancelExcelMapper() {\n      invalidateRiskExcelRead();\n');
 imp=once(imp,'      if (files.length === 0) return;\n','      if (files.length === 0) return;\n      invalidateRiskExcelRead(); // Any new file selection supersedes pending Excel analysis.\n');
 assert.equal(read('risk-import.js'),imp);
 let core=once(original('risk-core.js'),'    function closeAdminModal() {\n','    function closeAdminModal() {\n      invalidateRiskExcelRead();\n');
 core=once(core,'    function switchAdminTab(tabName) {\n',"    function switchAdminTab(tabName) {\n      if(tabName!=='excel')invalidateRiskExcelRead();\n");
 assert.equal(read('risk-core.js'),core);
 let html=original('risk.html');
 for(const [p,v] of [['risk-core.js',3],['risk-excel.js',2],['risk-import.js',3]])html=once(html,'src="./'+p+'?v=20261210-risk-split'+v+'"','src="./'+p+'?v=20261210-risk-split4"');
 assert.equal(read('risk.html'),html);assert.ok(!html.includes('risk-excel-parser.js'));
}
let checked=false;
export function readPhase3(p){
 if(['risk.html','risk-core.js','risk-excel.js','risk-import.js'].includes(p)){
  if(!checked){verifyPhase4();checked=true;}return original(p);
 }
 return read(p);
}

// 건강검진 변환기 "PDF 합쳐서 다운로드": the merged file follows the Excel row order, stays in the
// browser, and is never saved with a person missing. Synthetic people and PDFs only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
const require=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json'),{chromium}=require('playwright-core'),ExcelJS=require('exceljs');
const lib={};new Function('exports','module',await fs.readFile('vendor/pdf-lib-cantoo-2.11.1.min.js','utf8'))(lib,{});
const {PDFDocument}=lib;

// Page width identifies the person; the trailing comment is what the pdf.js stand-in "reads".
const people={'가상가':{width:301,pages:2},'가상나':{width:302,pages:1},'가상다':{width:303,pages:3,encrypt:true},'가상라':{width:304,pages:1}};
const pdfFile=(name,buffer)=>({name:name+'.pdf',mimeType:'application/pdf',buffer});
async function makePdf(name){
 const {width,pages,encrypt}=people[name],d=await PDFDocument.create();
 for(let i=0;i<pages;i++)d.addPage([width,500+i]);
 if(encrypt)d.encrypt({ownerPassword:'owner-only',userPassword:'',permissions:{printing:'highResolution'}});
 return pdfFile(name,Buffer.concat([Buffer.from(await d.save()),Buffer.from('\n%QA:'+encodeURIComponent(name)+'\n')]));
}
const files={};for(const n of Object.keys(people))files[n]=await makePdf(n);
files.broken=pdfFile('깨진',Buffer.from('%PDF-1.4\n%QA:'+encodeURIComponent('가상마')+'\n'));
const mockPdf=`window.pdfjsLib={GlobalWorkerOptions:{},getDocument({data}){const m=/%QA:(\\S+)/.exec(new TextDecoder('latin1').decode(data)),name=decodeURIComponent(m[1]);
 const lines=['수검자성명 '+name,'주민등록번호 810101-1******','검진일자 2026-12-10','평가기관: 가상검진기관','120 / 80 mmHg','공복혈당 95',name==='가상나'?'D2 고혈압':'C1 간기능','소견 및 조치'];
 return {promise:Promise.resolve({numPages:1,async getPage(){return {async getTextContent(){return {items:lines.map((str,i)=>({str,transform:[1,0,0,1,10,800-i*20]}))};},cleanup(){}};},async destroy(){}})};}};`;

const server=http.createServer(async(req,res)=>{try{const n=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^(vendor\/)?[\w.-]+\.(html|js|css)$/.test(n))return res.writeHead(404).end();const body=await fs.readFile(n);res.writeHead(200,{'Content-Type':(n.endsWith('.js')?'application/javascript':n.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8'}).end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,LC_ALL:'C.UTF-8'}}); // Korean download names need a UTF-8 locale
async function open(role,width=1440){
 const c=await browser.newContext({viewport:{width,height:900},acceptDownloads:true}),state={libRequests:0,uploads:0,dialogs:[],errors:[]};
 await c.addInitScript(()=>sessionStorage.setItem('she_v24_opaque_session_test','fixture-token'));
 await c.route('**/she-v24-index.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.SHESEC={client:{},guard:async()=>({ok:true,profile:{id:"qa",name:"가상검증",role:'+JSON.stringify(role)+'}}),canWrite:p=>p.role==="super_admin",permit:()=>true};'}));
 await c.route('**/vendor/pdf-3*',r=>r.fulfill({contentType:'application/javascript',body:mockPdf}));
 await c.route('https://**/*',r=>r.abort());
 c.on('request',r=>{if(r.url().includes('pdf-lib-'))state.libRequests++;if(r.method()!=='GET')state.uploads++;});
 const p=await c.newPage();p.on('dialog',d=>{state.dialogs.push(d.message());void d.accept();});p.on('pageerror',e=>state.errors.push(e.message));
 await p.goto(base+'health_check.html');await p.waitForFunction(()=>!document.documentElement.classList.contains('hc-locked'));
 return {c,p,state};
}
const add=async(p,list,total)=>{await p.locator('#hcPdfInput').setInputFiles(list);await p.waitForFunction(n=>!hcBatchBusy&&parsedRecords.length===n,total,{timeout:8000}).catch(async e=>{throw Error(e.message+" "+await p.locator("#hcProgressLabel,#hcErrorBox").allTextContents());});};
const download=async(p,id)=>{const [d]=await Promise.all([p.waitForEvent('download'),p.locator(id).click()]);await p.waitForFunction(()=>!hcExportBusy);return {name:d.suggestedFilename(),bytes:await fs.readFile(await d.path())};};
try{
 const {c,p,state}=await open('super_admin');
 // Second batch sorts before the first one by name, so row order is not plain name order.
 await add(p,[files['가상라'],files['가상다']],2);await add(p,[files['가상나'],files['가상가']],4);
 assert.equal(state.libRequests,0,'conversion must not load the merge library');
 const before=await p.evaluate(()=>JSON.stringify(parsedRecords));
 // Excel ignores the on-screen filter, so the merged PDF does too.
 await p.locator('[data-filter="DISEASE"]').click();assert.equal(await p.locator('#hcTableBody tr').count(),1);
 const xlsx=await download(p,'#hcDownloadExcelBtn'),wb=new ExcelJS.Workbook();await wb.xlsx.load(xlsx.bytes);
 const excelOrder=[];wb.worksheets[0].eachRow((row,n)=>{if(n>=7)excelOrder.push(row.getCell(3).value);});
 assert.deepEqual(excelOrder,['가상다','가상라','가상가','가상나']);
 const pdf=await download(p,'#hcMergePdfBtn');assert.match(pdf.name,/^건강검진_결과지_합본_\d{8}\.pdf$/);
 const merged=await PDFDocument.load(pdf.bytes);
 assert.deepEqual(merged.getPages().map(x=>[x.getWidth(),x.getHeight()]),excelOrder.flatMap(n=>Array.from({length:people[n].pages},(_,i)=>[people[n].width,500+i])));
 assert.equal(await p.evaluate(()=>JSON.stringify(parsedRecords)),before,'merging must not change converted data');
 assert.equal(await p.locator('#hcMergePdfBtn').textContent(),'PDF 합쳐서 다운로드');
 assert.equal(state.uploads,0);assert.deepEqual(state.dialogs,[]);
 // One unreadable PDF: nothing is saved and the file is named.
 await add(p,[files.broken],5);let saved=0;p.on('download',()=>saved++);
 await p.locator('#hcMergePdfBtn').click();await p.waitForFunction(()=>!hcExportBusy);
 assert.equal(saved,0);assert.equal(state.dialogs.length,1);assert.ok(state.dialogs[0].includes('깨진.pdf'));
 // Session ends while merging: nothing is saved.
 await p.evaluate(()=>parsedRecords.pop());
 assert.equal(await p.evaluate(async()=>{let clicked=0;const old=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=()=>{clicked++;};
  try{const run=downloadMergedPdf();document.dispatchEvent(new Event('she:session-reset'));await run;}finally{HTMLAnchorElement.prototype.click=old;}return clicked;}),0);
 assert.deepEqual(state.errors,[]);await c.close();

 const viewer=await open('viewer_admin');assert.equal(await viewer.p.locator('#hcMergePdfBtn').isDisabled(),true);await viewer.c.close();
 const phone=await open('super_admin',390);await add(phone.p,[files['가상가']],1);
 assert.equal(await phone.p.locator('#hcMergePdfBtn').isVisible(),false,'hidden on phones like the Excel button');await phone.c.close();
 console.log('HEALTH_PDF_MERGE order, encrypted source, failure, session reset, viewer, phone OK');
}finally{await browser.close();server.close();}

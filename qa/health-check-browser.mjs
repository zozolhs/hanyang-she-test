import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json'),{chromium}=require('playwright-core'),JSZip=require('jszip');
const old=execFileSync('git',['show','b0a769fdfbd66758c72c6eed4747aa2c922e9693:health_check.html'],{encoding:'utf8'});
const server=http.createServer(async(req,res)=>{try{const n=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[\w.-]+\.(html|js|css)$/.test(n))return res.writeHead(404).end();const body=n==='baseline.html'?old:await fs.readFile(n);res.writeHead(200,{'Content-Type':n.endsWith('.js')?'application/javascript; charset=utf-8':n.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'}).end(body);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const fixture=['수검자성명 가상검증','주민등록번호 810101-1******','검진일자 2026-12-10','평가기관: 가상검진기관','120 / 80 mmHg','공복혈당 95','심전도 정상','C1 간기능','D2 고혈압','소견 및 조치'];
const mockPdf=`window.pdfjsLib={GlobalWorkerOptions:{},getDocument(){return {promise:Promise.resolve({numPages:2,async getPage(n){return {async getTextContent(){return {items:(n===1?${JSON.stringify(fixture)}:${JSON.stringify(['발병위험수준은 고위험군으로 평가되었습니다.'])}).map((str,i)=>({str,transform:[1,0,0,1,10,800-i*20]}))};},cleanup(){window.__cleanups++;}}},async destroy(){window.__destroyed++;}})}}};`;
async function scenario(file,width,role){
 const c=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});
 let pdfRequests=0,excelRequests=0,external=0,rendererRequests=0;
 await c.route('**/health-check-excel-renderer.js*',r=>{rendererRequests++;if(rendererRequests===1)return r.abort();return r.continue();});
 await c.addInitScript(()=>{window.__cleanups=0;window.__destroyed=0;window.__guardDelay=0;window.__guardOk=true;sessionStorage.setItem('she_v24_opaque_session_test','fixture-token');});
 await c.route('**/she-v24-index.js*',r=>r.fulfill({contentType:'application/javascript',body:'window.SHESEC={client:{},guard:async()=>{await new Promise(r=>setTimeout(r,window.__guardDelay));return window.__guardOk?{ok:true,profile:{id:"qa",name:"가상검증",role:'+JSON.stringify(role)+'}}:{ok:false,reason:"login"};},canWrite:p=>p.role==="super_admin",permit:()=>true};'}));
 await c.route('**/vendor/*',r=>{const u=r.request().url();if(u.includes('/vendor/pdf-')){pdfRequests++;return r.fulfill({contentType:'application/javascript',body:mockPdf});}if(u.includes('/vendor/exceljs-')){excelRequests++;return r.fulfill({contentType:'application/javascript',path:'vendor/exceljs-4.4.0.min.js'});}return r.continue();});
 await c.route('https://**/*',r=>{const u=r.request().url();if(u.includes('/pdf.js/')){pdfRequests++;return r.fulfill({contentType:'application/javascript',body:mockPdf});}if(u.includes('/exceljs/')){excelRequests++;return r.fulfill({contentType:'application/javascript',path:require.resolve('exceljs/dist/exceljs.min.js')});}external++;return r.abort();});
 const p=await c.newPage(),errors=[];p.on('dialog',d=>void d.accept());p.on('pageerror',e=>errors.push(e.message));await p.goto(base+file);await p.waitForFunction(()=>!document.documentElement.classList.contains('hc-locked'));
 assert.equal(pdfRequests,0);assert.equal(excelRequests,0);assert.equal(rendererRequests,0);assert.equal(await p.locator('#hcModeV2').isDisabled(),true);
 if(role!=='super_admin'){assert.equal(await p.locator('#hcSelectPdfBtn').isDisabled(),true);assert.equal(await p.locator('#hcDownloadExcelBtn').isDisabled(),true);await p.evaluate(()=>document.dispatchEvent(new Event('she:session-reset')));assert.equal(await p.locator('#hcAccessOverlay').isVisible(),true);assert.deepEqual(errors,[]);await c.close();return null;}
 await p.locator('#hcPdfInput').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF synthetic fixture')});await p.waitForFunction(()=>document.getElementById('hcProgressLabel').textContent.includes('완료'));
 const record=await p.evaluate(()=>JSON.parse(JSON.stringify(parsedRecords)));assert.equal(record.length,1);assert.equal(record[0].근로자명,'가상검증');assert.equal(record[0].검진결과,'질환D2');assert.equal(record[0].위험도,'고위험');assert.equal(await p.evaluate(()=>window.__cleanups),2);assert.equal(await p.evaluate(()=>window.__destroyed),1);assert.equal(pdfRequests,1);
 assert.equal(rendererRequests,0,'PDF conversion must not request workbook renderer');
 if(file==='health_check.html'&&width===1440){await p.evaluate(()=>downloadCompletedExcel());assert.equal(rendererRequests,1);assert.equal(await p.evaluate(()=>typeof window.EHSHealthExcelRenderer),'undefined');}
 let xml={};
 if(width===1440){const [d]=await Promise.all([p.waitForEvent('download'),p.locator('#hcDownloadExcelBtn').click()]);const z=await JSZip.loadAsync(await fs.readFile(await d.path()));for(const n of Object.keys(z.files).filter(n=>n.startsWith('xl/')&&!z.files[n].dir).sort())xml[n]=await z.file(n).async('string');assert.ok(Object.keys(xml).length>=5);assert.equal(excelRequests,1);assert.equal(rendererRequests,file==='health_check.html'?2:0);}
 if(file==='health_check.html'&&width===1440){
  const race=await p.evaluate(async()=>{
   const rec=parsedRecords[0],Original=window.ExcelJS.Workbook;let clicked=0;const oldClick=HTMLAnchorElement.prototype.click;
   HTMLAnchorElement.prototype.click=function(){clicked++;};
   try{
    window.ExcelJS.Workbook=class extends Original{constructor(){super();const x=this.xlsx,write=x.writeBuffer.bind(x);x.writeBuffer=async(...args)=>{const bytes=await write(...args);document.dispatchEvent(new Event('she:session-reset'));return bytes;};}};
    await downloadCompletedExcel();const blockedDownload=clicked===0&&parsedRecords.length===0;
    window.ExcelJS.Workbook=Original;await hcVerifyAccess(true);parsedRecords.push(rec);
    window.__guardDelay=40;const pending=hcVerifyAccess(true);document.dispatchEvent(new Event('she:session-reset'));const verified=await pending;window.__guardDelay=0;
    const staleGuardBlocked=!verified&&!hcAccess.allowed&&document.documentElement.classList.contains('hc-locked')&&parsedRecords.length===0;
    await hcVerifyAccess(true);
    const orig=extractPagesTextFromPdf;extractPagesTextFromPdf=async()=>{document.dispatchEvent(new Event('she:session-reset'));return ['수검자성명 가상검증\nD2 고혈압'];};
    try{await handlePdfFiles([new File(['synthetic'],'late.pdf',{type:'application/pdf'})]);}finally{extractPagesTextFromPdf=orig;}
    return {blockedDownload,staleGuardBlocked,blockedParse:parsedRecords.length===0&&!hcAccess.allowed,searchCleared:document.getElementById('hcSearchInput').value==='',progressCleared:!document.getElementById('hcProgressLabel').textContent.includes('late.pdf')};
   }finally{window.ExcelJS.Workbook=Original;HTMLAnchorElement.prototype.click=oldClick;}
  });assert.deepEqual(race,{blockedDownload:true,staleGuardBlocked:true,blockedParse:true,searchCleared:true,progressCleared:true});console.log('HEALTH_ACCESS_RACE',JSON.stringify(race));
 }
 await p.evaluate(()=>document.dispatchEvent(new Event('she:session-reset')));assert.equal(await p.evaluate(()=>parsedRecords.length),0);assert.equal(await p.locator('#hcAccessOverlay').isVisible(),true);assert.deepEqual(errors,[]);
 console.log('HEALTH_BROWSER',JSON.stringify({file,width,role,pdfRequests,excelRequests,xmlParts:Object.keys(xml).length,rendererRequests,synthetic:true}));await c.close();return {record,xml};
}
try{assert.deepEqual(await scenario('health_check.html',1440,'super_admin'),await scenario('baseline.html',1440,'super_admin'));await scenario('health_check.html',390,'viewer_admin');console.log('HEALTH_BROWSER_PARITY exact parser records and actual XLSX XML; no production medical data');}finally{await browser.close();server.close();}

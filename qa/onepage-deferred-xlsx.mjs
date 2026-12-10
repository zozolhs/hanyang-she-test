import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json'),{chromium}=require('playwright-core'),XLSX=require('xlsx');
const source=fs.readFileSync('onepage-integrated.html','utf8'),old=execFileSync('git',['show','021c4169a29ae05bf1256cebc4a79dc8e31e4874:onepage-integrated.html'],{encoding:'utf8'});
const xlsxPath=require.resolve('xlsx/dist/xlsx.full.min.js');
const server=http.createServer((req,res)=>{try{const p=new URL(req.url,'http://localhost').pathname.slice(1);const value=p==='baseline.html'?old:p==='onepage-integrated.html'?source: /^[a-zA-Z0-9_.-]+\.(js|css)$/.test(p)?fs.readFileSync(p):null;if(!value)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css':'application/javascript'}).end(value);}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const input=XLSX.utils.book_new();XLSX.utils.book_append_sheet(input,XLSX.utils.aoa_to_sheet([['분류','일자','공종','내용'],['26.12_N1','26.12.10','배관','검증용 신규 행']]),'업로드');const bytes=XLSX.write(input,{type:'buffer',bookType:'xlsx'});
async function scenario(file,expectedInitial,exportFirst=false){
 const c=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 await c.addInitScript(()=>{sessionStorage.setItem('she_v24_opaque_session_test','fixture-session');window.calls=[];const fetchReal=window.fetch;window.fetch=async (url,options)=>{if(String(url).includes('supabase.co/functions/v1/')){const d=JSON.parse(options.body);window.calls.push(d.action);const out=d.action==='me'?{account:{id:'test',status:'approved',role:'super_admin'}}:d.action==='onepage_get'?{data:{rows:[],extraMonths:[]},updated_at:'v1'}:d.action==='onepage_photo_list'?{photos:[]}:d.action==='onepage_put'?{updated_at:'v2'}:{};return new Response(JSON.stringify(out),{status:200});}return fetchReal(url,options);};});
 let requests=0;await c.route('https://**/*',route=>{if(route.request().url().includes('/xlsx/')){requests++;return route.fulfill({path:xlsxPath,contentType:'application/javascript'});}return route.fulfill({status:200,contentType:'text/css',body:''});});
 const page=await c.newPage();page.on('dialog',d=>void d.accept());await page.goto(base+file);await page.waitForFunction(()=>document.body.dataset.v24Ready==='true');assert.equal(requests,expectedInitial);
 let emptyData=null;
 if(exportFirst){
  const [emptyDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#bExport').click()]);
  const empty=XLSX.readFile(await emptyDownload.path());emptyData=XLSX.utils.sheet_to_json(empty.Sheets[empty.SheetNames[0]],{header:1,defval:''});assert.ok(emptyData.some(row=>row.includes('위험성평가 실시 내용')));
  assert.equal(requests,1);assert.equal(await page.evaluate(()=>window.calls.filter(x=>x==='onepage_put').length),0);
  assert.equal(await page.locator('#toast').evaluate(n=>getComputedStyle(n).display),'none');
 }
 await page.locator('#fx').setInputFiles({name:'test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
 await page.waitForFunction(()=>window.__op.D.rows.length===1);assert.equal(requests,1);
 await page.waitForFunction(()=>window.calls.filter(x=>x==='onepage_put').length===1);
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#bExport').click()]);const p=await download.path();const sheet=XLSX.readFile(p);const data=XLSX.utils.sheet_to_json(sheet.Sheets[sheet.SheetNames[0]],{header:1,defval:''});
 const row=await page.evaluate(()=>{const {id,...r}=window.__op.D.rows[0];return r;});assert.equal(row.content,'검증용 신규 행');assert.equal(requests,1);assert.equal(await page.evaluate(()=>window.calls.filter(x=>x==='onepage_put').length),1);await c.close();return {row,data,emptyData};
}
try{const before=await scenario('baseline.html',1),after=await scenario('onepage-integrated.html',0);assert.deepEqual(after,before);const oldFirstExport=await scenario('baseline.html',1,true),firstExport=await scenario('onepage-integrated.html',0,true);assert.deepEqual(firstExport,oldFirstExport);assert.deepEqual(firstExport.row,before.row);assert.deepEqual(firstExport.data,before.data);console.log('ONEPAGE_BROWSER_PARITY startup XLSX requests 1 -> 0; real XLSX import/export exact parity; one save; no additional production requests');}finally{await browser.close();server.close();}

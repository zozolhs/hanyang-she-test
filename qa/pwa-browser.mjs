import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const root=process.cwd(), base='/hanyang-she-test/';
let disconnected=false;
const server=http.createServer(async(req,res)=>{
 if(disconnected){req.socket.destroy();return;}
 const url=new URL(req.url,'http://localhost');
 if(!url.pathname.startsWith(base)){res.writeHead(404).end();return;}
 const relative=url.pathname.slice(base.length)||'index.html';
 const file=path.resolve(root,relative);
 if(!file.startsWith(root+'/')){res.writeHead(404).end();return;}
 try{const content=await fs.readFile(file);const ext=path.extname(file);res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'})[ext]||'application/octet-stream','Cache-Control':'no-store'});res.end(content);}catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
try {
 const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 let page=await context.newPage();
 await page.goto(origin+base+'index.html',{waitUntil:'load'});
 await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.active,{},{timeout:20000});
 console.log('Service worker active');
 // A normal second navigation, not a hard reload, must be under the worker scope.
 await page.close();page=await context.newPage();
 await page.goto(origin+base+'index.html',{waitUntil:'load'});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller,undefined,{timeout:10000});
 console.log('Service worker controls new launch');
 assert.equal(await page.locator('#sheGateForm').count(),1);
 const cdp=await context.newCDPSession(page);
 const manifest=await cdp.send('Page.getAppManifest');
 assert.equal(manifest.errors.filter(e=>e.critical).length,0);
 assert.equal(JSON.parse(manifest.data).short_name,'한양EHS');
 for(const n of [180,192,512])assert.equal(await page.evaluate(async n=>{const i=new Image();i.src='./pwa/icon-'+n+'.png';await i.decode();return i.naturalWidth},n),n);
 assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
 // Interrupt the actual origin socket, including worker fetches (CDP page offline does not cover separate workers).
 disconnected=true;
 await page.goto(origin+base+'roster.html',{waitUntil:'load'});
 assert.match(await page.locator('body').innerText(),/업무 데이터는 오프라인에서 열람하거나 저장할 수 없습니다/);
 assert.equal(await page.locator('a').getAttribute('href'),'./index.html');
 assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
 disconnected=false;
 await page.locator('a').click();await page.waitForURL('**/index.html');
 assert.equal(await page.locator('#sheGateForm').count(),1);
 console.log('Chromium manifest parsing, icon decoding, service worker control, offline denial, cache empty, reconnect PASS');
 await context.close();
}finally{await browser.close();server.close();}

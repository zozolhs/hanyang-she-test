import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
assert.equal(manifest.start_url,'./index.html');assert.equal(manifest.scope,'./');assert.equal(manifest.display,'standalone');
for(const n of [180,192,512]){const b=fs.readFileSync('pwa/icon-'+n+'.png');assert.equal(b.subarray(1,4).toString(),'PNG');assert.equal(b.readUInt32BE(16),n);assert.equal(b.readUInt32BE(20),n);}
const html=fs.readFileSync('index.html','utf8');
for(const x of ['manifest.webmanifest','pwa/icon-180.png','pwa/install.js','pwa/install.css','sheGateForm','sheAuthOverlay','she-v24-index.js','mobile-export-guard.js'])assert.ok(html.includes(x),x);
assert.equal((html.match(/class="ehs-pwa-install"/g)||[]).length,2);
const worker=fs.readFileSync('ehs-pwa-sw.js','utf8');assert.ok(!/caches\s*\.|indexedDB|skipWaiting\(/.test(worker));
let listener;let calls=0;let fail=false;let status=200;
vm.runInNewContext(worker,{URL,Response,self:{registration:{scope:'https://example.com/hanyang-she-test/'},addEventListener(n,f){if(n==='fetch')listener=f;else assert.equal(n,'activate');}},fetch:async(r,o)=>{calls++;assert.equal(o.cache,'no-store');if(fail)throw Error('offline');return new Response('network',{status});}});
function invoke(url,method='GET',mode='navigate'){let p;listener({request:{url,method,mode},respondWith(v){p=v;}});return p;}
assert.equal(await invoke('https://example.com/hanyang-she-test/index.html').then(r=>r.text()),'network');
status=403;assert.equal((await invoke('https://example.com/hanyang-she-test/roster.html')).status,403);
status=200;fail=true;const offline=await invoke('https://example.com/hanyang-she-test/roster.html');assert.equal(offline.status,503);assert.equal(offline.headers.get('Cache-Control'),'no-store');assert.match(await offline.text(),/오프라인에서 열람하거나 저장할 수 없습니다/);
for(const [u,m,mode] of [['https://supabase.example/functions/v1/auth','POST','cors'],['https://example.com/hanyang-she-test/she-secure.js','GET','no-cors'],['https://example.com/other/index.html','GET','navigate'],['https://example.com/hanyang-she-test/index.html','POST','navigate']])assert.equal(invoke(u,m,mode),undefined);
assert.equal(calls,3);
console.log('PWA manifest, icons, portal integration, network-only navigation, API pass-through and offline denial: PASS');

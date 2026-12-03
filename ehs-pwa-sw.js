/* Online-only EHS worker. No Cache Storage, offline data, background writes, or auth interception. */
"use strict";
const scope=new URL(self.registration.scope);
const offline=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#16286e"><title>한양EHS 연결 확인</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f7fc;color:#16286e;font:16px system-ui,sans-serif}main{max-width:350px;margin:24px;padding:30px;background:white;border:1px solid #dbe6f5;border-radius:18px;text-align:center}p{color:#52617a;line-height:1.6}a{display:block;padding:12px;background:#16286e;color:white;text-decoration:none;border-radius:9px}</style></head><body><main><h1>한양EHS</h1><h2>서버에 연결할 수 없습니다.</h2><p>인터넷 연결을 확인한 뒤 다시 접속해 주세요. 업무 데이터는 오프라인에서 열람하거나 저장할 수 없습니다.</p><a href="./index.html">다시 접속</a></main></body></html>`;
// Activation does not reload or navigate open tabs; it only enables network-only handling.
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const r=event.request;
 if(r.method!=="GET"||r.mode!=="navigate")return;
 const url=new URL(r.url);
 if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 // Network first, never store protected pages in the worker. HTTP errors retain their original status.
 event.respondWith(fetch(r,{cache:"no-store"}).catch(()=>new Response(offline,{status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer"}})));
});

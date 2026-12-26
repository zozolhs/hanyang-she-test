// The same user actions timed on one site: node journey.mjs STACK TAG [rounds] [mobile]
// Writes /opt/lab/work/journey-TAG.json: per step ms, API calls, transferred KB, heap, and the request bodies (replayed by load.mjs journey_*).
import {open} from './labbrowser.mjs';import fs from 'node:fs';
const [,,stack,tag,N='3',MOB='']=process.argv,out={},reqs={};const site='https://zozolhs.github.io/hanyang-she-test/';
const b=await open(+stack,['--enable-precise-memory-info']);
const c=await b.newContext(MOB?{viewport:{width:390,height:844},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'}:{viewport:{width:1440,height:900}});
await c.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},'T002x'.padEnd(43,'A'));
const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
async function page(name){const p=await c.newPage();p.busy=0;p.last=0;p.bytes=0;p.log=[];p.errs=[];const s=await c.newCDPSession(p);await s.send('Network.enable');await s.send('Emulation.setCPUThrottlingRate',{rate:MOB?4:1});const ids=new Set();
 s.on('Network.requestWillBeSent',e=>{const m=/functions\/v1\/she-v24-([a-z0-9-]+)/.exec(e.request.url);if(m&&e.request.method==='POST'){ids.add(e.requestId);p.busy++;let body={};try{body=JSON.parse(e.request.postData);}catch{}p.log.push([m[1],body]);}});
 const end=e=>{if(ids.delete(e.requestId)){p.busy--;p.last=Date.now();p.bytes+=e.encodedDataLength||0;}};s.on('Network.loadingFinished',end);s.on('Network.loadingFailed',end);p.on('pageerror',e=>p.errs.push(e.message));p.on('dialog',d=>d.accept());return p;}
async function step(p,n,act,ready){p.bytes=0;p.log=[];const t0=Date.now();await act();if(ready)await p.waitForFunction(ready,null,{timeout:60000,polling:16});const shown=Date.now()-t0;
 let q=Date.now();while(p.busy>0||Date.now()-Math.max(q,p.last)<700){await p.waitForTimeout(40);if(Date.now()-t0>60000)break;}
 const settled=p.last>t0?p.last-t0:0;await s_gc(p);const heap=await p.evaluate(()=>performance.memory.usedJSHeapSize/1048576);
 (out[n]??=[]).push({shown,settled,api:p.log.length,kb:p.bytes/1024,heap});reqs[n]??=p.log;}
const s_gc=async p=>{const s=await c.newCDPSession(p);await s.send('HeapProfiler.collectGarbage').catch(()=>{});await s.detach();};
const set=(p,id,v)=>p.evaluate(([id,v])=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},[id,v]);
const errs=[];
for(let k=0;k<=+N;k++){// round 0 fills the file cache and is not counted
 let p=await page();await step(p,'roster_open',()=>p.goto(site+'roster.html'),()=>document.getElementById('tableBody')?.rows.length>0||document.querySelectorAll('.she-smart-person-main').length>0);
 if(!MOB){await step(p,'roster_scroll',()=>p.evaluate(()=>{const s=document.getElementById('tableBody').closest('div');s.scrollTop=s.scrollHeight*.6;}));
  await step(p,'roster_search',()=>p.fill('#searchInput','김'));await step(p,'roster_sort',()=>p.evaluate(()=>{document.getElementById('sortRosterNo').click();}));
  await step(p,'roster_detail',()=>p.evaluate(()=>document.querySelector('.roster-person-number').click()),()=>document.getElementById('rosterPersonPopup')?.innerText.length>20);}
 else{await step(p,'roster_search',()=>p.fill('#sheSmartSearch','김'));await step(p,'roster_detail',()=>p.evaluate(()=>document.querySelector('.she-smart-person-main').click()),()=>document.getElementById('sheRosterDetail')?.innerText.length>20);}
 errs.push(...p.errs);await p.close();
 p=await page();await step(p,'edu_open',()=>p.goto(site+'dashboard.html'),()=>{try{return state.ready&&state.rosterReady;}catch{return false;}});
 await step(p,'edu_event',()=>p.evaluate(()=>{const e=state.events.find(e=>e.kind==='education'&&e.status==='scheduled')||state.events[0];openEventModal(e.id);}),()=>document.querySelectorAll('#attendeeList input[type=checkbox]').length>0);
 await step(p,'edu_search',()=>set(p,'attendeeSearch','김'));errs.push(...p.errs);await p.close();}
const res={};for(const [n,a] of Object.entries(out)){const x=a.slice(1),r=res[n]={first:a[0]};for(const f of ['shown','settled','api','kb','heap'])r[f]=+med(x.map(v=>v[f])).toFixed(1);console.log(tag.padEnd(10),n.padEnd(14),'shown',r.shown,'settled',r.settled,'api',r.api,'kb',r.kb,'heap',r.heap);}
if(errs.length)console.log('ERR',[...new Set(errs)].slice(0,5));fs.writeFileSync('/opt/lab/work/journey-'+tag+'.json',JSON.stringify({res,reqs}));await b.close();process.exit(0);

import {open} from './labbrowser.mjs';import fs from 'node:fs';
const [,,tag='base',users='2',base='0',only='']=process.argv;const B=+base;
const spki=fs.readFileSync('/opt/lab/spki.txt','utf8').trim();
const ALL=['index.html','risk.html','roster.html','dashboard.html','ehs-preview.html','safety_menu.html','health_menu.html','health_check.html','health_followup.html','nonconformity.html','recurrence.html','performance.html','performance-detail.html?type=accident','statistics.html','community.html','weather.html','law.html','national-law.html','kosha-resources.html','site-standards.html','safety-library.html','theme-check.html','onepage-integrated.html'];
const pages=only?only.split(','):ALL;
const THR=+(process.env.THR||4),MOB=process.env.MOB==='1',N=+(process.env.N||3);
const browser=await open(B,['--enable-precise-memory-info']);
const out={};const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
for(const p of pages){const rec={cold:[],warm:[]};
 for(let k=0;k<N;k++){
 const ctx=await browser.newContext(MOB?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}});
 const tok=('T'+String(users).padStart(3,'0')+'x').padEnd(43,'A');
 await ctx.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}
  window.__m={lt:0,ltn:0,cls:0,lcp:0,last:0};
  try{new PerformanceObserver(l=>{for(const e of l.getEntries()){__m.lt+=e.duration;__m.ltn=Math.max(__m.ltn,e.duration);}}).observe({type:'longtask',buffered:true});
  new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__m.cls+=e.value;}).observe({type:'layout-shift',buffered:true});
  new PerformanceObserver(l=>{for(const e of l.getEntries())__m.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
  new MutationObserver(ms=>{for(const m of ms){if(m.type==='childList'&&m.addedNodes.length){__m.last=performance.now();break;}}}).observe(document,{childList:true,subtree:true});},tok);
 for(const mode of ['cold','warm']){
  const pg=await ctx.newPage();const cdp=await ctx.newCDPSession(pg);await cdp.send('Network.enable');if(THR>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:THR});
  let bytes=0,reqs=0,api=0,apiKb=0,errs=[];const fnn={};const ids={};
  cdp.on('Network.requestWillBeSent',e=>{ids[e.requestId]=e.request;reqs++;const m=/functions\/v1\/she-v24-([a-z0-9-]+)/.exec(e.request.url);if(m&&e.request.method==='POST'){api++;let a='';try{a=JSON.parse(e.request.postData).action;}catch{}fnn[m[1]+':'+a]=(fnn[m[1]+':'+a]||0)+1;}});
  cdp.on('Network.loadingFinished',e=>{const r=ids[e.requestId];bytes+=e.encodedDataLength;if(/functions\/v1/.test(r?.url||''))apiKb+=e.encodedDataLength;});
  pg.on('pageerror',e=>errs.push(e.message.slice(0,150)));
  await pg.goto('https://zozolhs.github.io/hanyang-she-test/'+p+(p.includes('?')?'&':'?')+'x=1',{waitUntil:'load'}).catch(e=>errs.push(String(e).slice(0,100)));
  // settle: no DOM additions for 1.2s (max 12s)
  const t0=Date.now();for(;;){await pg.waitForTimeout(250);let q;try{q=await pg.evaluate(()=>performance.now()-__m.last);}catch{q=0;}if((q>3500)||Date.now()-t0>30000)break;}
  const r=await pg.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return {fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0),lcp:Math.round(__m.lcp),load:Math.round(n.loadEventEnd),settle:Math.round(__m.last),lt:Math.round(__m.lt),ltmax:Math.round(__m.ltn),cls:+__m.cls.toFixed(3),heap:Math.round((performance.memory?.usedJSHeapSize||0)/1048576),dom:document.getElementsByTagName('*').length,url:location.pathname.split('/').pop()};}).catch(()=>({}));
  rec[mode].push({...r,kb:Math.round(bytes/1024),apiKb:Math.round(apiKb/1024),reqs,api,fnn,errs});await pg.close();}
 await ctx.close();}
 out[p]={};for(const m of ['cold','warm']){const a=rec[m];out[p][m]={};for(const k of ['fcp','lcp','load','settle','lt','ltmax','cls','heap','dom','kb','apiKb','reqs','api'])out[p][m][k]=med(a.map(x=>x[k]??0));out[p][m].fnn=a[0].fnn;out[p][m].errs=a.flatMap(x=>x.errs).slice(0,3);out[p][m].url=a[0].url;}
 const c=out[p].cold,w=out[p].warm;console.log(p.padEnd(26),['cold',c.fcp,c.lcp,c.load,c.settle,'lt',c.lt,c.ltmax,'cls',c.cls,'h',c.heap,'dom',c.dom,c.kb+'kb',c.apiKb+'akb',c.reqs+'r',c.api+'api','| warm',w.fcp,w.load,w.settle,'lt',w.lt,w.kb+'kb',w.apiKb+'akb',w.api+'api'].join(' '),c.url!==p.split('?')[0]?'->'+c.url:'',JSON.stringify(c.fnn),c.errs.join('|'));
}
fs.writeFileSync('/opt/lab/work/pages-recheck-'+tag+'.json',JSON.stringify(out,null,1));await browser.close();

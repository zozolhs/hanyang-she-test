// Same-tab module switching, as people really use it. node nav.mjs TAG user BASE rounds [MOB=1]
import {open} from './labbrowser.mjs';import fs from 'node:fs';
const [,,tag,user='2',base='0',rounds='4']=process.argv;const MOB=process.env.MOB==='1',THR=+(process.env.THR||4);
const seq=(process.env.SEQ||'index.html,roster.html,dashboard.html,risk.html,health_check.html,statistics.html,nonconformity.html,performance.html,safety-library.html,theme-check.html').split(',');
const b=await open(+base,['--enable-precise-memory-info']);const ctx=await b.newContext(MOB?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}});
await ctx.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}window.__m={last:0,lcp:0,cls:0,lt:0};
 try{new PerformanceObserver(l=>{for(const e of l.getEntries())__m.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__m.cls+=e.value;}).observe({type:'layout-shift',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())__m.lt+=e.duration;}).observe({type:'longtask',buffered:true});}catch{}
 new MutationObserver(ms=>{for(const m of ms)if(m.type==='childList'&&m.addedNodes.length){__m.last=performance.now();break;}}).observe(document,{childList:true,subtree:true});},('T'+user.padStart(3,'0')+'x').padEnd(43,'A'));
const pg=await ctx.newPage();const cdp=await ctx.newCDPSession(pg);await cdp.send('Network.enable');await cdp.send('Emulation.setCPUThrottlingRate',{rate:THR});
let api=0,opt=0,bytes=0,err=[],live=0,lastNet=0;pg.on('pageerror',e=>err.push(e.message.slice(0,120)));
cdp.on('Network.requestWillBeSent',e=>{if(/functions\/v1/.test(e.request.url)){if(e.request.method==='OPTIONS')opt++;else api++;}});cdp.on('Network.loadingFinished',e=>{bytes+=e.encodedDataLength;});
const st=async a=>JSON.parse(await(await fetch('http://127.0.0.1:'+(8543+(+base))+'/lab/'+a)).text());
const R={};const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
for(let k=0;k<=+rounds;k++)for(const p of seq){api=0;bytes=0;await st('reset');await pg.goto('https://zozolhs.github.io/hanyang-she-test/'+p,{waitUntil:'load'});
 // Settled = no new nodes for 700 ms.
 for(let i=0;i<40;i++){await pg.waitForTimeout(150);const q=await pg.evaluate(()=>performance.now()-__m.last);if(q>700)break;}
 const m=await pg.evaluate(()=>({...__m,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0,heap:performance.memory?.usedJSHeapSize||0}));const s=await st('stat');let O=0,P=0;for(const[x,v]of Object.entries(s)){if(/^OPTIONS/.test(x))O+=v.c;if(/^POST/.test(x))P+=v.c;}
 if(k===0)continue;const r=R[p]??={fcp:[],settle:[],lcp:[],cls:[],lt:[],heap:[],post:[],opt:[],kb:[]};r.fcp.push(m.fcp);r.settle.push(m.last);r.lcp.push(m.lcp);r.cls.push(m.cls);r.lt.push(m.lt);r.heap.push(m.heap/1048576);r.post.push(P);r.opt.push(O);r.kb.push(bytes/1024);}
const o={};for(const p in R){o[p]=Object.fromEntries(Object.entries(R[p]).map(([k,v])=>[k,+med(v).toFixed(k==='cls'?3:0)]));console.log(p.padEnd(22),JSON.stringify(o[p]));}
fs.writeFileSync('/opt/lab/work/nav-'+tag+'.json',JSON.stringify(o));if(err.length)console.log('ERR',[...new Set(err)].slice(0,5));await b.close();

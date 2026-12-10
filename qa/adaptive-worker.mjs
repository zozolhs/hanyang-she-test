import {readRosterSource} from '../tests/roster-source.mjs';
import {readEducationSource} from '../tests/education-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('ehs-adaptive-worker.js','utf8');
const workerSrc=fs.readFileSync('ehs-xlsx-worker.js','utf8');
let passed=0;
function fixture({cores=8,ram=8,mobile=false,unsupported=false,behavior='ok'}={}){
 const events={},timers=new Map(),workers=[];let seq=0,fallbacks=0;
 class FakeWorker{
  constructor(url){if(behavior==='constructor')throw Error('blocked');this.url=url;workers.push(this);this.ended=false;}
  postMessage({kind,buffer}){this.buffer=buffer;this.kind=kind;if(behavior==='throw')throw Error('blocked');
   queueMicrotask(()=>{if(this.ended)return;if(behavior==='ok')this.onmessage?.({data:{ok:true,value:kind==='roster'?{SheetNames:['A'],Sheets:{A:{}}}:[[1]]}});
   if(behavior==='error')this.onerror?.({});if(behavior==='messageerror')this.onmessageerror?.({});if(behavior==='invalid')this.onmessage?.({data:{ok:true,value:{}}});});}
  terminate(){assert.equal(this.ended,false);this.ended=true;}
 }
 const window={matchMedia:()=>({matches:mobile}),addEventListener:(k,f)=>events[k]=f};
 const context={window,document:{baseURI:'https://example.test/ehs/',addEventListener:(k,f)=>events[k]=f},navigator:{hardwareConcurrency:cores,deviceMemory:ram},Worker:unsupported?undefined:FakeWorker,URL,ArrayBuffer,
  setTimeout:f=>{timers.set(++seq,f);return seq;},clearTimeout:k=>timers.delete(k)};
 vm.runInNewContext(src,context);
 const buffer=new ArrayBuffer(800000);
 return{workers,timers,events,buffer,parse:(kind='attendee',b=buffer)=>window.EHSAdaptiveWorker.parse(kind,b,()=>{assert.ok(workers.every(w=>w.ended));fallbacks++;assert.ok(b.byteLength>0);return 'fallback';}),fallbacks:()=>fallbacks,fireTimers:()=>{for(const f of [...timers.values()])f();}};
}
async function test(name,f){await f();passed++;console.log('PASS',name);}
await test('small file uses original parser without creating worker',async()=>{const f=fixture();assert.equal(await f.parse('roster',new ArrayBuffer(1000)),'fallback');assert.equal(f.workers.length,0);});
await test('adaptive threshold: low memory and mobile avoid medium worker jobs',async()=>{for(const config of [{ram:2},{cores:2},{mobile:true}]){const f=fixture(config);assert.equal(await f.parse('roster',new ArrayBuffer(350000)),'fallback');assert.equal(f.workers.length,0);}const f=fixture();await f.parse('attendee',new ArrayBuffer(250000));assert.equal(f.workers.length,1);});
for(const kind of ['roster','attendee'])await test(kind+' success terminates worker and timer, no fallback',async()=>{const f=fixture();const value=await f.parse(kind);assert.ok(value);assert.equal(f.workers.length,1);assert.ok(f.workers[0].ended);assert.equal(f.timers.size,0);assert.equal(f.fallbacks(),0);assert.equal(f.buffer.byteLength,800000);});
for(const behavior of ['constructor','throw','error','messageerror','invalid','hang'])await test(behavior+' retries pure parser exactly once after termination',async()=>{const f=fixture({behavior});const result=f.parse();if(behavior==='hang')f.fireTimers();assert.equal(await result,'fallback');assert.equal(f.fallbacks(),1);assert.equal(f.timers.size,0);assert.ok(f.workers.every(w=>w.ended));assert.equal(f.buffer.byteLength,800000);});
await test('unsupported Worker fallback',async()=>{const f=fixture({unsupported:true});assert.equal(await f.parse(),'fallback');assert.equal(f.fallbacks(),1);});
for(const name of ['she:session-reset','pagehide'])await test(name+' cancels without fallback and permits later job',async()=>{const f=fixture({behavior:'hang'});const result=f.parse();f.events[name]();await assert.rejects(result,{name:'AbortError'});assert.equal(f.fallbacks(),0);assert.equal(f.timers.size,0);assert.ok(f.workers[0].ended);const next=f.parse();f.fireTimers();assert.equal(await next,'fallback');});
await test('concurrent worker jobs rejected, original task remains intact',async()=>{const f=fixture({behavior:'hang'});const one=f.parse();await assert.rejects(f.parse());assert.equal(f.workers.length,1);f.fireTimers();assert.equal(await one,'fallback');assert.equal(f.fallbacks(),1);});
await test('parser source retains identical options and does not include server API calls',async()=>{assert.match(workerSrc,/cellDates:true,cellNF:true,cellText:true/);assert.match(workerSrc,/header:1,raw:false,defval:"",blankrows:false/);for(const code of [src,workerSrc])assert.doesNotMatch(code,/\bfetch\s*\(|SHESEC\.|saveRoster\(|saveSchedule\(|localStorage|sessionStorage/);});
for(const p of ['roster.html','dashboard.html'])await test(p+' keeps worker fallback local to existing parser, not server save',async()=>{const h=p==='roster.html'?readRosterSource():readEducationSource();assert.match(h,/ehs-adaptive-worker\.js/);assert.match(h,/window\.EHSAdaptiveWorker\.parse\(/);assert.doesNotMatch(h,/new Worker\(/);if(p==='roster.html')assert.match(h,/saved=await saveRoster\(false\)/);else assert.match(h,/await applyAttendeeMatrix\(matrix,kind\)/);});
console.log('ADAPTIVE_WORKER_TOTAL',passed);

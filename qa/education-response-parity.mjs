import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const baseline=process.argv[2];if(!baseline)throw Error('Baseline worktree required');
const noRegression=process.argv[3]==='--refactor-no-regression';
if(process.argv[3]&&!noRegression)throw Error('Unknown comparison mode');
let passed=0;
for(const file of ['education-dashboard-lookup.js','education-monthly-quickview.js']){
 const lookup=file.includes('lookup');
 const sources=[fs.readFileSync(path.join(baseline,file),'utf8'),fs.readFileSync(file,'utf8')];
 function fixture(s){
  const els=new Map(),frames=[];let calls=0;
  class N{
   constructor(t){this.tag=t;this.children=[];this.style={};this.hidden=false;this.value='';this.textContent='';this.dataset={};this.isConnected=true;this.listeners={};}
   append(...v){this.children.push(...v.flatMap(n=>n.tag==='fragment'?n.children:[n]));}
   replaceChildren(...v){this.children=[];this.append(...v);}
   setAttribute(){} addEventListener(t,f){this.listeners[t]=f;} focus(){}
   set id(x){els.set(x,this);} get id(){return '';} get classList(){return {add(){},remove(){},toggle(){}};}
  }
  const document={createElement:t=>new N(t),createDocumentFragment:()=>new N('fragment'),body:new N('body'),activeElement:new N('button'),addEventListener(){},readyState:'loading',getElementById:id=>els.get(id)||new N('missing')};
  const roster=Array.from({length:500},(_,i)=>({workerNo:String(i),name:'QA'+i,company:'업체'+i%7,birth:'',resignDate:i%13?'':'2026-01-01',irisEligible:i%2===0,samsungStartDate:'',...Object.fromEntries(['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane'].map(k=>[k,i%3?'8h':'2h']))}));
  const state={authorized:true,ready:true,rosterReady:true,rosterAllowed:true,roster,workerIndex:new Map(roster.filter(w=>!w.resignDate).map(w=>['worker:'+w.workerNo,w])),events:[{kind:'education',category:'regular',status:'completed',confirmedAt:'2026-12-01',confirmedKeys:['worker:2','worker:3'],date:'2026-12-01'}]};
  const src=s.replace(/\}\)\(\);\s*$/,';globalThis.__responseFixture={render,'+(lookup?'open,close,setStatus,setHistoryDue':'open,close,changeMonth')+'};})();');
  const f=new Function('window','document','state','strictDate','todayString','educationState','formatDate','addCalendarMonths','requestAnimationFrame','Intl','kstClock',src+';return globalThis.__responseFixture;')({},document,state,v=>new Date(v),()=> '2026-12-04',(v,t)=>{calls++;return {completed:v==='8h',dueDate:new Date('2026-12-10'),expired:false}},d=>d.toISOString().slice(0,10),(d,n)=>new Date(d.getFullYear(),d.getMonth()+n,d.getDate()),fn=>{frames.push(fn);return frames.length},Intl,()=>({date:'2026-12-04'}));
  const serialize=n=>[n.tag,n.className||'',n.textContent,n.hidden,!!n.disabled,n.children.map(serialize)];
  return {f,els,state,calls:()=>calls,flush:()=>{while(frames.length)frames.shift()()},snapshot:()=>JSON.stringify(serialize(document.body))};
 }
 const [x,y]=sources.map(fixture);
 const equal=label=>{assert.equal(y.snapshot(),x.snapshot(),file+' '+label);passed++;console.log('PARITY PASS',file,label);};
 const query=(z,v)=>{const search=z.els.get(lookup?'sheLookupSearch':'sheRegularQuickSearch');search.value=v;search.listeners.input();z.flush();};
 for(const z of [x,y])z.f.open(lookup?'history':undefined);equal('initial');
 if(lookup){
  for(const z of [x,y])z.f.setStatus('complete');equal('complete');
  const before=[x.calls(),y.calls()];for(const z of [x,y])query(z,'QA12');equal('search complete');
  console.log('EDUCATION_EVALUATION_CALLS',JSON.stringify([x.calls()-before[0],y.calls()-before[1]]));if(noRegression)assert.ok(y.calls()-before[1]<=x.calls()-before[0],'Refactor must not increase evaluation calls');else assert.ok(y.calls()-before[1]<x.calls()-before[0]);
  for(const z of [x,y]){z.f.setStatus('all');z.f.setHistoryDue('week');}equal('expiry');
  for(const z of [x,y]){z.f.close();z.f.open('iris');}equal('iris');for(const z of [x,y])query(z,'QA2');equal('iris search');
 }else{
  for(const z of [x,y])query(z,'QA12');equal('monthly search');for(const z of [x,y])z.f.changeMonth(-1);equal('previous month');
  for(const z of [x,y]){const select=z.els.get('sheRegularQuickStatus');select.value='pending';select.listeners.change();}equal('pending filter');
 }
 for(const z of [x,y])z.state.authorized=false;for(const z of [x,y])z.f.render();equal('authorization state parity');
}
console.log('EDUCATION_PARITY_TOTAL',passed);

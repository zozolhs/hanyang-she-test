import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {verifyPhase4,read,marker,loader} from './roster-refactor-phase4-verify.mjs';
const {old,block,renderer,controller}=verifyPhase4();
const core=read('roster-dashboard-core.js');
new vm.Script(core);new vm.Script(renderer);
const scripts=[],timers=new Map();let seq=0;const window={};
const context=vm.createContext({window,document:{createElement(){return {remove(){this.removed=true;}};},head:{appendChild(s){scripts.push(s);}}},setTimeout(fn,ms){assert.equal(ms,20000);timers.set(++seq,fn);return seq;},clearTimeout(i){timers.delete(i);}});
vm.runInContext(loader+'\nthis.ensure=ensureRosterExcelRenderer;',context);
const first=context.ensure();assert.equal(context.ensure(),first);assert.equal(scripts.length,1);
const late=scripts[0].onload;[...timers.values()][0]();await assert.rejects(first,/시간 초과/);assert.equal(scripts[0].removed,true);assert.equal(timers.size,0);
const fail=context.ensure();scripts[1].onerror();await assert.rejects(fail,/로딩 실패/);assert.equal(scripts[1].removed,true);
const retry=context.ensure();late();window.EHSRosterExcelRenderer={version:'20261210-roster-split4',write(){}};scripts[2].onload();assert.equal(await retry,window.EHSRosterExcelRenderer);await context.ensure();assert.equal(scripts.length,3);assert.equal(timers.size,0);
for(const mode of ['ok','mobile','permission','session','account','during-write','mobile-late','loader-fail']){
 let allowed=true,token='one',blocked=mode==='mobile',downloads=0,writes=0,libResolve,rendererResolve,rendererReject,writeResolve;
 const button={disabled:false,textContent:'download'},state={user:{id:'qa'},exportInProgress:false},view={pendingEducationParts:new Map(),selected:new Set(),selectedFilteredCount:0,records:[{uid:'qa'}]};
 const c=vm.createContext({window:{SHEMobileExportGuard:{block:()=>blocked},EHSLibs:{ensure:()=>new Promise(r=>libResolve=r)}},rosterState:state,rosterView:view,sessionStorage:{getItem:()=>token},requireAccess:()=>allowed,rosterSelectionNotice:()=>'',rosterExportRecords:r=>r,normalizeRecord:r=>({...r}),$:()=>button,ensureRosterExcelRenderer:()=>new Promise((r,j)=>{rendererResolve=r;rendererReject=j;}),ExcelJS:{Workbook:class{constructor(){this.xlsx={writeBuffer:()=>new Promise(r=>writeResolve=r)};}}},buildExcelFilename:()=> 'qa.xlsx',Blob:class{},URL:{createObjectURL:()=> 'blob:qa',revokeObjectURL(){}},document:{body:{appendChild(){}},createElement:()=>({click(){downloads++;},remove(){}})},setTimeout:()=>0,alert:()=>{},console:{error(){}}});
 vm.runInContext(controller+'\nthis.run=exportRosterExcel;',c);const task=c.run();
 if(mode!=='mobile'){
   assert.equal(button.disabled,true);
   if(mode==='permission')allowed=false;if(mode==='session')token='two';if(mode==='account')state.user={id:'other'};
   libResolve({});
   if(mode==='loader-fail')rendererReject(new Error('mock'));else rendererResolve({write:async(w,rows)=>{writes++;assert.equal(rows.length,1);}});
   await new Promise(r=>setImmediate(r));
   if(['ok','during-write','mobile-late'].includes(mode)){assert.equal(writes,1,mode);assert.equal(typeof writeResolve,'function');if(mode==='during-write')token='two';if(mode==='mobile-late')blocked=true;writeResolve({});}
 }
 await task;assert.equal(downloads,mode==='ok'?1:0,mode);assert.equal(writes,['ok','during-write','mobile-late'].includes(mode)?1:0,mode);assert.equal(button.disabled,false);assert.equal(state.exportInProgress,false);
}
const require=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json'),ExcelJS=require('exceljs'),JSZip=require('jszip');
const shared=old.slice(old.indexOf('const ROSTER_EXPORT_COLUMNS'),old.indexOf('function rosterExcelConditionalRules('));
const make=()=>vm.createContext({window:{},setTimeout,rosterEducationParts:v=>{const [date,hours]=String(v??'').split(' ');return {date:date||'',hours:parseInt(hours)||0};},isWelderJob:j=>j==='용접공',excelColLabel:i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}});
const a=make(),b=make();vm.runInContext(shared+block+'\nthis.write=writeRosterDownloadWorkbook;',a);vm.runInContext(shared,b);assert.equal(b.window.EHSRosterExcelRenderer,undefined);vm.runInContext(renderer,b);
const rows=Array.from({length:321},(_,i)=>({uid:'w'+i,workerNo:String(i+1),name:'가상 근로자'+i,job:i%2?'용접공':'배관공',educationType:['입문','수료','보수'][i%3],eduCommonOther:'2026-12-01 4h',eduMsds:'2026-12-02 2h',eduCrane:'2026-12-03 8h',notes:'가상 자료'}));
const x=new ExcelJS.Workbook(),y=new ExcelJS.Workbook();await a.write(x,rows);await b.window.EHSRosterExcelRenderer.write(y,rows);
const zx=await JSZip.loadAsync(await x.xlsx.writeBuffer()),zy=await JSZip.loadAsync(await y.xlsx.writeBuffer());
const paths=z=>Object.keys(z.files).filter(p=>p.startsWith('xl/')&&!z.files[p].dir).sort();assert.deepEqual(paths(zx),paths(zy));assert.ok(paths(zx).length>=5);
for(const p of paths(zx))assert.equal(await zx.file(p).async('string'),await zy.file(p).async('string'),p);
console.log('ROSTER_PHASE4_PARITY',JSON.stringify({rows:rows.length,xmlParts:paths(zx).length,exactWorkbookParts:true,loaderRetry:true,sessionAndMobileGuard:true,initialSaved:Buffer.byteLength(old)-Buffer.byteLength(core)}));

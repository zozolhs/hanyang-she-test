import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs/promises';
import http from 'node:http';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const {chromium}=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('playwright-core');
const html=readRosterSource(),bridge=await fs.readFile('she-v24-index.js','utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const normal=vm.createContext({window:{crypto:webcrypto},isWelderJob:job=>job==='용접공'});
vm.runInContext(part(html,'const FIELD_DEFS =','const CLASS_TO_EDU')+part(html,'function rosterCommonKey','function readServerRecords')+';globalThis.normal=normalizeRecord',normal);
const id='main_v1_roster_master',version='2026-12-09T00:00:00.000Z';
let state={id,updated_at:version,documents:[{__schema:'hanyang_roster_v1',itemCount:9999}],users:[],items:Array.from({length:9999},(_,i)=>normal.normal({uid:'browser-'+i,workerNo:String(100000+i),name:'가상근로자'+i,birth:'900101',company:'가상업체',job:'배관공',educationBatch:'1차',eduCommon:'2026-11-01 8h',notes:'가상 테스트'}))};
const ctx=vm.createContext({Date,Map,Set,WeakSet,TextEncoder});
vm.runInContext(part(bridge,'function deltaKey(id)','async function fetchRow')+';globalThis.api={buildRosterDeltaV2,applyRosterDeltaV2}',ctx);
const history=new Map(),calls=[];let failWrite=false,viewer=false,seq=0;
const scheduleRows=new Map();
const server=http.createServer(async(req,res)=>{try{
 const p=new URL(req.url,'http://localhost').pathname.slice(1);
 if(!/^[A-Za-z0-9_.-]+\.(html|js|css)$/.test(p)){res.writeHead(404).end();return;}
 const body=await fs.readFile(p);res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8'});res.end(body);
 }catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/',b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function make(label,width){
 const c=await b.newContext({viewport:{width,height:900}});
 await c.addInitScript(({label})=>sessionStorage.setItem('she_v24_opaque_session_test',label.repeat(43)),{label});
 await c.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.href.startsWith(base))return route.continue();
  if(u.hostname!=='ahmqthuympannqsrszvv.supabase.co'||!u.pathname.startsWith('/functions/v1/'))return route.abort();
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type','content-type':'application/json'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const input=req.postDataJSON(),action=input.action;calls.push({label,action,bytes:Buffer.byteLength(JSON.stringify(input))});
  const respond=(data,status=200)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(action==='me'||action==='session_check'||action==='presence')return respond({account:{id:'qa-'+label,login_id:'qa-'+label,name:'가상 담당자',status:'approved',role:viewer&&label==='a'?'viewer_admin':'super_admin',permissions:{roster:true}}});
  if(action==='health_flags')return respond({flags:[]});
  if(action==='store_education_roster')return respond({workers:[{uid:'iris-qa',workerNo:'888888',name:'가상 홍채 대상자',company:'가상업체',job:'배관공',irisEligible:true,eduCommon:'2026-11-01 8h',edu13ho:'2026-11-01 8h',edu38ho:'2026-11-01 8h',edu4ho:'2026-11-01 8h',edu35ho:'2026-11-01 8h'}],updated_at:version,view:'education'});
  if(action==='store_get'&&input.id==='main_v1_edu_schedule'){
    if(scheduleRows.has(label))return respond({row:scheduleRows.get(label)});
    const items=Array.from({length:9},(_,i)=>({id:'cal-'+i,title:'검증 교육 '+i,kind:i===6?'iris':'education',category:['new','regular','special','health','other','regular','other','special','regular'][i],date:'2026-12-09',startTime:i===6?'08:00':'09:0'+i,endTime:'10:00',hours:1,location:'가상 교육장',educationBatch:i%2?'2차':'1차',status:'scheduled',attendeeKeys:[],guests:[]}));
    return respond({row:{id:input.id,items,documents:[{reports:[]}],users:[],updated_at:version}});
  }
  if(action==='store_patch'&&input.id==='main_v1_edu_schedule'){
    const old=scheduleRows.get(label);
    if(!old||old.updated_at!==input.expected_updated_at)return respond({error:'version conflict'},409);
    if(input.item_count!==old.items.length||!Array.isArray(input.changes))return respond({error:'invalid patch'},400);
    const items=old.items.slice(),seen=new Set();
    for(const change of input.changes){
      if(seen.has(change.index)||items[change.index]?.id!==change.key||change.item?.id!==change.key)return respond({error:'invalid patch key'},400);
      seen.add(change.index);items[change.index]=change.item;
    }
    const updated_at=new Date(Date.parse(version)+1000*(++seq)).toISOString();
    scheduleRows.set(label,{id:input.id,items,documents:input.documents,users:input.users,updated_at});
    return respond({status:'ok',updated_at});
  }
  if(action==='store_put'&&input.id==='main_v1_edu_schedule'){
    const updated_at=new Date(Date.parse(version)+1000*(++seq)).toISOString();
    scheduleRows.set(label,{id:input.id,items:input.items,documents:input.documents,users:input.users,updated_at});
    return respond({status:'ok',updated_at});
  }
  if(action==='store_get'){
    if(input.if_updated_at===state.updated_at)return respond({not_modified:true,id,updated_at:state.updated_at,view:'full',roster_delta_v2:true});
    const old=history.get(input.if_updated_at);
    if(old&&input.delta_v2){
      const patch=ctx.api.buildRosterDeltaV2(old,{...state,expected_updated_at:old.updated_at});
      if(patch)return respond({delta:{protocol:2,...patch,base_updated_at:old.updated_at,base_count:old.items.length,updated_at:state.updated_at},view:'full',roster_delta_v2:true});
    }
    return respond({row:state,roster_delta_v2:true});
  }
  if(action==='roster_delta_commit'){
    if(failWrite)return respond({error:'가상 저장 오류'},503);
    if(input.expected_updated_at!==state.updated_at)return respond({error:'version conflict'},409);
    const updated_at=new Date(Date.parse(version)+1000*(++seq)).toISOString();
    const next=ctx.api.applyRosterDeltaV2(state,{...input,protocol:2,base_updated_at:state.updated_at,base_count:state.items.length,updated_at},id);
    assert.ok(next);history.set(state.updated_at,state);state=next;return respond({status:'ok',updated_at});
  }
  return respond({error:'isolated unknown action'},400);
 });
 const p=await c.newPage();p.on('dialog',d=>void d.accept());p.on('pageerror',e=>console.log('ROSTER_BROWSER_PAGEERROR',e.message));
 let rendererRequests=0;p.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/roster-excel-renderer.js'))rendererRequests++;});
 await p.goto(base+'roster.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>rosterState.ready&&rosterState.authorized&&rosterView.records.length>=9999,{},{timeout:30000});
 if(process.env.ROSTER_REFACTOR_PHASE4==='1'){
   assert.equal(rendererRequests,0,'renderer not requested during ordinary roster view');
   assert.equal(await p.evaluate(()=>typeof window.EHSRosterExcelRenderer),'undefined');
   if(width>=900){
     assert.equal(await p.evaluate(async()=>{const a=ensureRosterExcelRenderer(),b=ensureRosterExcelRenderer();if(a!==b)return false;const [x,y]=await Promise.all([a,b]);return x===y&&typeof x.write==='function'&&x.version==='20261210-roster-split4';}),true);
     await p.evaluate(async()=>{await ensureRosterExcelRenderer();});assert.equal(rendererRequests,1);
   }
   console.log('ROSTER_RENDERER_BROWSER',JSON.stringify({width,initialRequests:0,onDemandRequests:rendererRequests}));
 }
 return {c,p};
}
try{
 const x=await make('a',1440),y=await make('b',390),p=x.p,q=y.p;
 assert.equal(await p.evaluate(()=>rosterView.records.length),9999);
 assert.equal(await q.evaluate(()=>rosterView.records.length),9999);
 assert.ok(await p.locator('#tableBody tr').count()<=25);
 // Real scroll with bounded DOM and independent MSDS no-expiry.
 for(const page of [p,q]){
   await page.locator('#sheFullMode').click();
   await page.locator('.table-container').waitFor({state:'visible'});
   await page.evaluate(()=>{const el=document.querySelector('.table-container');el.scrollTop=el.scrollHeight;});
   await page.waitForFunction(()=>[...document.querySelectorAll('#tableBody tr')].some(r=>r.dataset.uid==='browser-9998'),{},{timeout:15000});
   assert.ok(await page.locator('#tableBody tr').count()<=25);
   console.log('VIRTUAL_SCROLL_BOTTOM',await page.evaluate(()=>({width:innerWidth,top:rosterVirtualScroller().scrollTop,start:rosterView.virtualStart,rows:$('tableBody').rows.length})));
   await page.evaluate(()=>{document.querySelector('.table-container').scrollTop=0;});
   await page.waitForFunction(()=>document.querySelector('#tableBody tr')?.dataset.uid==='browser-0');
   assert.ok(await page.evaluate(()=>{const a=parseEducation('2025-01-01 2h','eduMsds'),b=parseEducation('2025-01-01 2h','edu13ho');return !a.expired&&!a.soon&&a.dueDate===null&&b.expired&&a.hours===2;}));
   assert.equal(await page.locator('#rosterPagePrev').count(),0);
 }
 console.log('PASS bounded infinite scroll desktop/mobile and independent MSDS no-expiry cache');
 const uid=await p.evaluate(()=>{addNewRow();const r=rosterView.records.at(-1);r.workerNo='999999';r.name='가상 신규';r.company='가상업체';invalidateRecordCache(r.uid);markDirty();return r.uid;});
 await p.evaluate(()=>saveRoster(true));await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving);
 assert.equal(state.items.length,10000);assert.equal(state.items.at(-1).uid,uid);assert.equal(state.items.at(-1).name,'가상 신규');
 const sync=async(page,count,target,present)=>{await page.evaluate(()=>{document.dispatchEvent(new CustomEvent('she:sync-change',{detail:{keys:['roster']}}));});await page.waitForFunction(({count,target,present})=>rosterView.records.length===count&&rosterView.byId.has(target)===present,{count,target,present},{timeout:15000});};
 await sync(q,10000,uid,true);
 failWrite=true;
 await p.evaluate(()=>{const r=rosterView.records.at(-1);r.notes='가상 변경';invalidateRecordCache(r.uid);markDirty();return saveRoster(true);});
 assert.equal(await p.evaluate(()=>rosterState.dirty),true);assert.notEqual(state.items.at(-1).notes,'가상 변경');
 failWrite=false;await p.evaluate(()=>saveRoster(true));await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving);
 assert.equal(state.items.at(-1).notes,'가상 변경');
 await p.evaluate(target=>{rosterView.selected.add(target);deleteSelectedRows();},uid);await p.waitForFunction(()=>!rosterState.dirty&&!rosterState.saving&&rosterView.records.length===9999);
 assert.equal(state.items.length,9999);assert.ok(!state.items.some(r=>r.uid===uid));await sync(q,9999,uid,false);
 viewer=true;await p.evaluate(()=>verifyRosterAccess(true));assert.equal(await p.evaluate(()=>canEditRoster()),false);
 const writes=calls.filter(c=>c.action==='roster_delta_commit');assert.ok(writes.length>=4);assert.ok(writes.every(c=>c.bytes<10000));assert.ok(!calls.some(c=>c.action==='store_put'));
 console.log('PASS actual desktop/mobile Chromium roster UI with real client bridge: 9999→10000→9999, cross-tab event sync, failed save retained, viewer denied; synthetic transport only');
 console.log('ROSTER_BROWSER',JSON.stringify({writes:writes.length,maxWriteBytes:Math.max(...writes.map(c=>c.bytes)),productionRequests:0}));
 viewer=false;
 // Exercise the real calendar DOM on both desktop and mobile, using the same isolated transport.
 for(const context of [x.c,y.c]){
   const cal=await context.newPage();cal.on('dialog',d=>{console.log('CALENDAR_DIALOG',d.message());void d.accept();});cal.on('pageerror',e=>console.log('CALENDAR_PAGEERROR',e.message));
   // On phones the edit dialog shows one tab at a time (ehs-mobile-fit.js).
   const eventTab=async name=>{if(cal.viewportSize().width<=767)await cal.locator('#eventForm .fit-tabs button',{hasText:name}).click();};
   const openDetailedCalendar=async()=>{
     if(cal.viewportSize().width<=767){
       await cal.locator('#monthCompact .mv-day').first().waitFor({state:'visible'});
       await cal.locator('#monthMode').click();
     }
     await cal.locator('#calendarGrid').waitFor({state:'visible'});
   };
   await cal.goto(base+'dashboard.html',{waitUntil:'domcontentloaded'});
   await cal.waitForFunction(()=>state.ready&&state.authorized,{},{timeout:30000});
   await openDetailedCalendar();
   if(process.env.EDU_REFACTOR_PHASE4==='1'){
     assert.equal(await cal.evaluate(()=>typeof window.batchPptxBuild),'undefined');
     assert.equal(await cal.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('education-dashboard-pptx-renderer.js')).length),0);
     await cal.evaluate(()=>Promise.all([ensureBatchPptxRenderer(),ensureBatchPptxRenderer()]));
     assert.equal(await cal.evaluate(()=>typeof window.batchPptxBuild),'function');
     assert.equal(await cal.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('education-dashboard-pptx-renderer.js')).length),1);
     console.log('EDU_RENDERER_BROWSER',JSON.stringify({width:cal.viewportSize().width,initialRequests:0,onDemandRequests:1}));
   }
   await cal.evaluate(()=>{state.calendarMonth=new Date(2026,11,1);renderCalendar();});
   const cell=cal.locator('.cal-cell[aria-label="2026-12-09 일정 9건"]');
   assert.deepEqual(await cal.locator('#eduScopeNav button').allTextContents(),['통합 교육관리','교육일정','홍채일정']);
   assert.equal(await cell.locator('.cal-event').count(),7);
   assert.equal(await cell.locator('.cal-group').count(),4);
   assert.equal(await cell.locator('.cal-more').textContent(),'+ 2건 더 보기');
   assert.deepEqual(await cal.locator('#eventCategory option').evaluateAll(nodes=>nodes.map(n=>n.value)),['special','regular','other']);
   const h=await cell.evaluate(e=>parseFloat(getComputedStyle(e).minHeight));
   assert.equal(h,cal.viewportSize().width<=767?150:208);
   assert.ok(await cell.locator('.cal-date').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=23));
   assert.equal(await cal.locator('#calendarBatchSelect').count(),0);
   await cal.locator('#addFromCalendarBtn').click();
   assert.equal(await cal.locator('#eventBatchColor').isDisabled(),true);
   await cal.locator('#eventCategory').selectOption('special');
   await cal.locator('#eventEducationBatch').fill('1차');
   assert.equal(await cal.locator('#eventBatchColor').isEnabled(),true);
   const originalColor=await cal.locator('#eventBatchColor').inputValue();
   await eventTab('색상');
   const layout=await cal.evaluate(()=>{
     const section=document.querySelector('#eventForm .event-color-settings'),panels=[...section.querySelectorAll('.event-color-panel')],form=section.parentElement;
     const r=section.getBoundingClientRect(),a=panels[0].getBoundingClientRect(),b=panels[1].getBoundingClientRect(),p=form.getBoundingClientRect();
     return {width:innerWidth,full:Math.abs(r.width-p.width)<2,sideBySide:Math.abs(a.top-b.top)<2&&b.left>=a.right,stacked:b.top>=a.bottom,overflow:panels.some(el=>el.scrollWidth>el.clientWidth+2),rowWidth:r.width};
   });
   assert.equal(layout.full,true);assert.equal(layout.overflow,false);
   assert.equal(layout.width>850?layout.sideBySide:layout.stacked,true);
   console.log('PASS full-width responsive color layout',JSON.stringify(layout));

   assert.equal(await cal.locator('#eventBatchPalette option:not([disabled])').count(),12);
   assert.equal(await cal.locator('#eventForm input[type="color"]').count(),0);
   await cal.locator('#eventBatchRgb').click();
   assert.equal(await cal.locator('#calendarRgbDialog').isVisible(),true);
   await cal.locator('#calendarRgbHex').fill('#123456');
   await cal.locator('#calendarRgbApply').click();
   assert.equal(await cal.locator('#eventBatchColor').inputValue(),'#123456');
   await cal.locator('#eventBatchRgb').click();
   await cal.locator('#calendarRgbHex').fill('#abcdef');
   await cal.locator('#calendarRgbCancel').click();
   assert.equal(await cal.locator('#eventBatchColor').inputValue(),'#123456');
   await cal.locator('#eventBatchPalette').selectOption('#dc2626');
   assert.equal(await cal.locator('#eventBatchColor').inputValue(),'#dc2626');
   assert.equal(await cal.locator('#eventBatchPalette').inputValue(),'#dc2626');
   assert.equal(await cal.locator('#eventBatchColorPreview').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(220, 38, 38)');

   await cal.locator('#eventBatchColor').evaluate(e=>{e.value='#abcdef';e.dispatchEvent(new Event('change',{bubbles:true}));});
   await cal.locator('#closeEventBtn').click();
   await cal.locator('#addFromCalendarBtn').click();
   await cal.locator('#eventCategory').selectOption('special');
   await cal.locator('#eventEducationBatch').fill('1차');
   assert.equal(await cal.locator('#eventBatchColor').inputValue(),originalColor);
   await cal.locator('#eventBatchColor').evaluate(e=>{e.value='#123456';e.dispatchEvent(new Event('change',{bubbles:true}));});
   await cal.locator('#eventTitle').fill('검증 차수 색상 등록');
   await cal.locator('#eventDate').fill('2026-12-10');
   await cal.locator('#eventCategory').selectOption('special');
   await cal.locator('#eventHours').fill('1');
   await cal.locator('#eventStart').fill('09:00');
   await cal.locator('#eventEnd').fill('10:00');
   await cal.locator('#submitEventBtn').click();
   console.log('CALENDAR_SUBMIT',await cal.evaluate(()=>({valid:$('eventForm').checkValidity(),dirty:state.dirty,saving:state.saving,status:$('saveStatus').textContent,events:state.events.length,modal:$('eventModal').hidden})));
   await cal.waitForFunction(()=>!state.dirty&&!state.saving&&state.events.some(e=>e.title==='검증 차수 색상 등록'));
   assert.equal(await cell.locator('.cal-event.has-batch').first().evaluate(e=>e.style.getPropertyValue('--batch-color')),'#123456');
   await cal.reload({waitUntil:'domcontentloaded'});await cal.waitForFunction(()=>state.ready&&state.authorized);
   await openDetailedCalendar();
   await cal.evaluate(()=>{state.calendarMonth=new Date(2026,11,1);renderCalendar();});
   assert.equal(await cell.locator('.cal-event.has-batch').first().evaluate(e=>e.style.getPropertyValue('--batch-color')),'#123456');
   await cal.locator('#calendarDisplaySettings summary').click();
   await cal.locator('#calendarGroupMode').selectOption('selected');
   await cal.locator('#calendarGroupChoices input[value="1차"]').check();
   assert.equal(await cell.locator('.cal-batch-track[data-batch="1차"]').count(),1);
   assert.equal(await cell.locator('.cal-batch-track.join-right').count(),1);
   const next=cal.locator('.cal-cell[aria-label="2026-12-10 일정 1건"]');
   assert.equal(await next.locator('.cal-batch-track.join-left').count(),1);
   assert.equal(await cell.locator('.cal-event').count(),7);
   await cal.locator('#calendarGroupMode').selectOption('off');
   assert.equal(await cal.locator('.cal-batch-track').count(),0);
   await cal.evaluate(()=>openEventModal('cal-0'));
   assert.equal(await cal.locator('#eventBatchColor').inputValue(),'#123456');
   await cal.locator('#closeEventBtn').click();
   // Save each audience on consecutive dates through the real registration flow.
   for(const detail of ['supervisor','worker']){
     for(const date of ['2026-12-14','2026-12-15']){
       const title='검증 정기 '+detail+' '+date;
       await cal.locator('#addFromCalendarBtn').click();
       await cal.locator('#eventCategory').selectOption('regular');
       assert.equal(await cal.locator('#eventEducationBatch').isVisible(),false);
       assert.equal(await cal.locator('#eventRegularDetail').isVisible(),true);
       assert.equal(await cal.locator('#eventBatchFieldLabel').textContent(),'상세구분');
       await cal.locator('#eventRegularDetail').selectOption(detail);
       assert.equal(await cal.locator('#eventBatchColor').inputValue(),detail==='supervisor'?'#7c3aed':'#0d9488');
       await cal.locator('#eventTitle').fill(title);
       await cal.locator('#eventDate').fill(date);
       await cal.locator('#eventHours').fill('1');
       await cal.locator('#eventStart').fill(detail==='supervisor'?'09:00':'14:00');
       await cal.locator('#eventEnd').fill(detail==='supervisor'?'10:00':'15:00');
       await cal.locator('#submitEventBtn').click();
       await cal.waitForFunction(title=>!state.dirty&&!state.saving&&state.events.some(e=>e.title===title),title);
     }
   }
   await cal.reload({waitUntil:'domcontentloaded'});await cal.waitForFunction(()=>state.ready&&state.authorized);
   await openDetailedCalendar();
   await cal.evaluate(()=>{state.calendarMonth=new Date(2026,11,1);renderCalendar();});
   await cal.locator('#calendarDisplaySettings summary').click();
   await cal.locator('#calendarGroupMode').selectOption('all');
   await cal.locator('#calendarGroupTextColor').selectOption('#ffffff');
   assert.equal(await cal.locator('.cal-batch-track').first().evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
   assert.deepEqual(await cal.locator('#calendarGroupTextColor option').evaluateAll(nodes=>nodes.map(n=>n.value)),['#ffffff','#000000']);
   assert.equal(await cal.locator('#calendarEventTextColor').count(),0);
   await cal.locator('#calendarGroupTextColor').selectOption('#000000');
   assert.equal(await cal.locator('.cal-batch-track').first().evaluate(e=>getComputedStyle(e).color),'rgb(0, 0, 0)');
   await cal.locator('#calendarGroupTextColor').selectOption('#ffffff');
   const originalEventColor=await cell.locator('.cal-event').first().evaluate(e=>getComputedStyle(e).color);
   const targetDate=cal.locator('.cal-cell[aria-label="2026-12-10 일정 1건"]');
   await cal.evaluate(()=>openEventModal(state.events.find(e=>e.title==='검증 차수 색상 등록').id));
   await eventTab('색상');
   await cal.locator('#eventTextRgb').click();
   await cal.locator('#calendarRgbR').fill('18');
   await cal.locator('#calendarRgbG').fill('52');
   await cal.locator('#calendarRgbB').fill('86');
   assert.equal(await cal.locator('#calendarRgbHex').inputValue(),'#123456');
   await cal.locator('#calendarRgbApply').click();
   await cal.locator('#closeEventBtn').click();
   assert.notEqual(await targetDate.locator('.cal-event').evaluate(e=>getComputedStyle(e).color),'rgb(18, 52, 86)');
   await cal.evaluate(()=>openEventModal(state.events.find(e=>e.title==='검증 차수 색상 등록').id));
   await eventTab('색상');
   await cal.locator('#eventTextRgb').click();
   await cal.locator('#calendarRgbHex').fill('#123456');
   await cal.locator('#calendarRgbApply').click();
   await cal.locator('#submitEventBtn').click();
   await cal.waitForFunction(()=>!state.dirty&&!state.saving&&state.events.some(e=>e.title==='검증 차수 색상 등록'&&e.eventTextColor==='#123456'));
   assert.equal(await targetDate.locator('.cal-event').evaluate(e=>getComputedStyle(e).color),'rgb(18, 52, 86)');
   assert.equal(await cell.locator('.cal-event').first().evaluate(e=>getComputedStyle(e).color),originalEventColor);
   await cal.reload({waitUntil:'domcontentloaded'});await cal.waitForFunction(()=>state.ready&&state.authorized);
   await openDetailedCalendar();
   await cal.evaluate(()=>{state.calendarMonth=new Date(2026,11,1);renderCalendar();});
   assert.equal(await cal.locator('.cal-batch-track').first().evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
   assert.equal(await targetDate.locator('.cal-event').evaluate(e=>getComputedStyle(e).color),'rgb(18, 52, 86)');
   await cal.locator('#calendarDisplaySettings summary').click();
   console.log('PASS per-event text color, RGB popup, cancel and server round trip; binary group colors');

   const regularDay=cal.locator('.cal-cell[aria-label="2026-12-14 일정 2건"]');
   assert.equal(await regularDay.locator('.cal-batch-track[data-batch="regular:supervisor"].join-right').count(),1);
   assert.equal(await regularDay.locator('.cal-batch-track[data-batch="regular:worker"].join-right').count(),1);
   assert.equal(await regularDay.locator('.cal-event').count(),2);
   assert.ok(await regularDay.locator('.cal-event').first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));
   await cal.locator('#calendarGroupMode').selectOption('selected');
   await cal.locator('#calendarGroupChoices input[value="regular:supervisor"]').check();
   assert.equal(await regularDay.locator('.cal-batch-track[data-batch="regular:supervisor"]').count(),1);
   assert.equal(await regularDay.locator('.cal-batch-track[data-batch="regular:worker"]').count(),0);
   console.log('PASS regular detail registration, persistence, separate grouping and readable calendar');
   // New iris registrations, with zero or one participant, without any location/status choice.
   assert.equal(await cell.locator('.cal-event').filter({hasText:'홍채일정 (0명)'}).count(),1);
   for(const [date,count] of [['2026-12-17',0],['2026-12-18',1]]){
     await cal.locator('#addIrisCalendarBtn').click();
     assert.equal(await cal.locator('#irisLocation').count(),0);
     assert.equal(await cal.locator('#irisProgress').inputValue(),'예정');
     assert.equal(await cal.locator('#irisProgress').getAttribute('readonly'),'');
     await cal.locator('#irisDate').fill(date);
     if(count)await cal.locator('#irisAttendees input[type="checkbox"]').first().check();
     await cal.locator('#irisForm button[type="submit"]').click();
     await cal.waitForFunction(({date,count})=>!state.dirty&&!state.saving&&state.events.some(e=>e.kind==='iris'&&e.date===date&&e.attendeeKeys.length===count&&e.irisProgress==='scheduled'&&e.location===''),{date,count});
     const irisCell=cal.locator('.cal-cell[aria-label="'+date+' 일정 1건"]');
     assert.equal(await irisCell.locator('.cal-event').textContent(),'홍채일정 ('+count+'명)');
   }
   await cal.reload({waitUntil:'domcontentloaded'});await cal.waitForFunction(()=>state.ready&&state.authorized);
   await openDetailedCalendar();
   await cal.evaluate(()=>{state.calendarMonth=new Date(2026,11,1);renderCalendar();});
   assert.equal(await cal.locator('.cal-cell[aria-label="2026-12-18 일정 1건"] .cal-event').textContent(),'홍채일정 (1명)');
   assert.equal(await cal.evaluate(()=>state.events.find(e=>e.id==='cal-6').location),'가상 교육장');
   assert.equal(await cal.locator('.cal-cell[aria-label="2026-12-18 일정 1건"] .iris-event').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(242, 155, 109)');
   assert.equal(await cal.locator('.cal-cell[aria-label="2026-12-18 일정 1건"] .iris-event').evaluate(e=>getComputedStyle(e).color),'rgb(23, 35, 59)');
   console.log('PASS fixed iris scheduled background RGB 242 155 109');
   console.log('PASS iris registration without location, zero/one participant count, reload and legacy location preservation');
   await cell.locator('.cal-more').click();
   assert.equal(await cal.locator('#dayAgendaModal').isVisible(),true);
   await cal.locator('#dayAgendaCloseBtn').click();
   await cal.evaluate(()=>{
     const prototype=state.events.find(e=>e.kind==='education');
     const rows=[['4차','07:00','D'],['3차','13:00','B'],['10차','07:00','F'],['3차','07:00','A'],['5차','07:00','E'],['4차','13:00','C'],['','06:00','G']];
     state.events=state.events.concat(rows.map(([educationBatch,startTime,title],i)=>({...prototype,id:'qa-order-'+i,date:'2026-12-21',category:'special',kind:'education',status:'scheduled',educationBatch,startTime,endTime:'15:00',title:'QA-'+title})));
     renderCalendar();
   });
   const orderDay=cal.locator('.cal-cell[aria-label="2026-12-21 일정 7건"]');
   const expectedOrder=['A','B','C','D','E','F','G'];
   // D is 4차 07:00 and C is 4차 13:00.
   expectedOrder.splice(2,2,'D','C');
   const order=xs=>xs.map(v=>v.match(/QA-([A-G])/)[1]);
   assert.deepEqual(order(await orderDay.locator('.cal-event').allTextContents()),expectedOrder);
   await orderDay.locator('.cal-date').click();
   assert.deepEqual(order(await cal.locator('#dayAgendaList .day-agenda-event h3').allTextContents()),expectedOrder);
   console.log('PASS actual calendar and day agenda batch-first time-second numeric order');
   await cal.locator('#dayAgendaCloseBtn').click();
   await cal.evaluate(()=>{
     const e=state.events.find(e=>e.id==='qa-order-0');
     e.attendeeKeys=[attendeeKey(state.roster[0],0)];
     window.SHEEducationAttendees.open(e.id);
   });
   const wordButton=cal.locator('#sheAttendeeWordDownload');
   assert.equal(await wordButton.isVisible(),cal.viewportSize().width>900);
   if(cal.viewportSize().width>900)assert.equal(await wordButton.isEnabled(),true);
   await cal.evaluate(()=>{window.SHEEducationAttendees.close();state.events.find(e=>e.id==='qa-order-0').category='regular';window.SHEEducationAttendees.open('qa-order-0');});
   assert.equal(await wordButton.isVisible(),false);
   await cal.evaluate(()=>{window.SHEEducationAttendees.close();state.events.find(e=>e.id==='qa-order-0').category='special';state.rosterAllowed=false;window.SHEEducationAttendees.open('qa-order-0');});
   assert.equal(await wordButton.isVisible(),false);
   console.log('PASS Word download PC special only, mobile and no-roster permission hidden');

   await cal.close();
 }
 console.log('PASS real desktop/mobile education calendar: seven events, four group sections, persistent color, three choices and full agenda');
 await x.c.close();await y.c.close();
}finally{await b.close();server.close();}

// Also exercise touch gestures and the read-only mobile overview in an isolated context.
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['qa/education-mobile.cjs'],{stdio:'inherit'});

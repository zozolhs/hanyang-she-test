import {readRosterSource} from '../tests/roster-source.mjs';
import {readEducationSource} from '../tests/education-source.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const old={"filter":"function filterTable(resetPage = true) {\n  const began = performance.now();\n  todayCacheInvalidation();\n  const query = $('searchInput').value.normalize('NFKC').toLowerCase().trim();\n  const company = $('filterCompany').value;\n  const batch = $('filterBatch').value;\n  const job = $('filterJob').value;\n  const process = $('filterProcess').value;\n  const resign = $('filterResign').value;\n  const due = $('filterDueDate').value;\n  const filterHourValue = $('filterEducationHours').value;\n  const selectedHour = Number(filterHourValue) || 0;\n  const eduFilters = Array.from(document.querySelectorAll('.edu-filter:checked'))\n    .map(el => CLASS_TO_EDU[el.value]).filter(Boolean);\n  const signature = [company, batch, job, process, resign, due, selectedHour, rosterView.dateSortKey, rosterView.dateSortDirection, ...eduFilters].join('\\u0002');\n  const progressive = Boolean(query && rosterView.lastSearchQuery &&\n    query.startsWith(rosterView.lastSearchQuery) &&\n    signature === rosterView.lastFilterSignature &&\n    rosterView.lastFilterEpoch === rosterView.filterEpoch);\n  const source = progressive ? rosterView.filtered : rosterView.records;\n  const checkEducation = eduFilters.length > 0;\n  const checkState = Boolean(resign || due);\n  const matches = [];\n  for (const rec of source) {\n    if (company && rec.company !== company) continue;\n    if(batch && (batch==='__empty'?Boolean(rosterBatchValue(rec.educationBatch)):rosterBatchValue(rec.educationBatch)!==batch))continue;\n    if (job && rec.job !== job) continue;\n    if (process && rec.process !== process) continue;\n    if (query && !recordSearchText(rec).includes(query)) continue;\n    if (checkEducation) {\n      // Multiple selected education types keep their existing AND semantics.\n      // With a time filter, every selected education type must have that exact hour.\n      let educationMatch = true;\n      for (const key of eduFilters) {\n        if ((key === 'eduCrane' && isWelderJob(rec.job)) ||\n            !hasValidEducationEntry(rec[key]) ||\n            (selectedHour && !matchesEducationHours(rec[key],selectedHour))) {\n          educationMatch = false;\n          break;\n        }\n      }\n      if (!educationMatch) continue;\n    } else if (selectedHour) {\n      // No education type selected: any eligible education column may match.\n      const welding = isWelderJob(rec.job);\n      if (!EDU_KEYS.some(key =>\n          !(welding && key === 'eduCrane') && matchesEducationHours(rec[key],selectedHour))) continue;\n    }\n    if (checkState) {\n      const state = recordState(rec);\n      if (resign === 'active' && state.resigned) continue;\n      if (resign === 'resigned' && !state.resigned) continue;\n      if (due === 'expired' && !state.expired) continue;\n      if (due === 'soon' && !state.soon) continue;\n      if (due === 'month1' && !state.month1) continue;\n      if (due === 'month2' && !state.month2) continue;\n      if (due === 'active' && state.expired) continue;\n    }\n    matches.push(rec);\n  }\n  if (['expired','soon','month1','month2'].includes(due)) {\n    const dateField = due === 'month1' || due === 'month2' ? 'earliestUpcomingDue' : 'earliestDue';\n    matches.sort((a,b) => recordState(a)[dateField] - recordState(b)[dateField]);\n  }\n  rosterView.filtered = rosterView.dateSortKey ? rosterDateSort(matches,rosterView.dateSortKey,rosterView.dateSortDirection,rosterView.byIndex) : matches;\n  rosterView.selectedFilteredCount = matches.reduce((count, rec) => count + Number(rosterView.selected.has(rec.uid)), 0);\n  rosterView.lastSearchQuery = query;\n  rosterView.lastFilterSignature = signature;\n  rosterView.lastFilterEpoch = rosterView.filterEpoch;\n  if (resetPage) {rosterView.page=0;resetRosterVirtualScroll();}\n  rosterView.lastFilterMs = performance.now() - began;\n  showRosterPage();\n  document.dispatchEvent(new Event(\"she:roster-view-updated\"));\n}\n\n","stats":"function calculateStats(workers) {\n      const statDate=todayString();if(state.statMemo?.source===workers&&state.statMemo.date===statDate)return state.statMemo.value;\n      const result={total:0,active:0,completed:0,expired:0,companies:[]};\n      const companies=new Map(),referenceDate=strictDate(todayString());\n      // 동일한 교육 날짜·시간은 직원마다 반복됩니다. 이번 통계 계산 내에서만 결과를 재사용합니다.\n      const parsedEducation=new Map();\n      const getEducationStatus=value=>{\n        const key=String(value??'');\n        if(!parsedEducation.has(key))parsedEducation.set(key,educationState(key,referenceDate));\n        return parsedEducation.get(key);\n      };\n      for(const w of workers||[]) {\n        if(!w||typeof w!=='object')continue;\n        result.total++;\n        if(!String(w.resignDate||'').trim())result.active++;\n        const statuses=Object.fromEntries(EDU_FIELDS.map(key=>[key,getEducationStatus(w[key])]));\n        const complete=REQUIRED_FIVE.every(k=>statuses[k]?.completed);\n        const expired=EDU_FIELDS.some(k=>statuses[k]?.expired);\n        if(complete)result.completed++;\n        if(expired)result.expired++;\n        const company=String(w.company||'').trim()||'업체 미입력';\n        if(!companies.has(company))companies.set(company,{company,total:0,completed:0,expired:0});\n        const row=companies.get(company);row.total++;\n        if(complete)row.completed++;if(expired)row.expired++;\n      }\n      result.companies=[...companies.values()].sort((a,b)=>b.total-a.total||a.company.localeCompare(b.company,'ko'));\n      state.statMemo={source:workers,date:statDate,value:result};return result;\n    }\n    ","participant":"function selectedFirstParticipants(results,draft,search,limit=55){\n      if(search)return results.slice(0,limit);\n      const selected=[],others=[];\n      for(const entry of results)(draft.has(entry.worker.__key)?selected:others).push(entry);\n      return selected.concat(others.slice(0,Math.max(0,limit-selected.length)));\n    }\n    ","lookup":"function rosterLookup(){\n const map=new Map();\n if(!Array.isArray(state.roster))return map;\n state.roster.forEach((raw,index)=>{\n  if(!raw || typeof raw!==\"object\")return;\n  const key=typeof attendeeKey===\"function\"?attendeeKey(raw,index):\n   (raw.workerNo?\"worker:\"+String(raw.workerNo).trim():raw.uid?\"uid:\"+String(raw.uid).trim():\"legacy:\"+index);\n  if(!map.has(key))map.set(key,raw);\n });\n return map;\n}\n","offsets":"function rosterVirtualOffsets(){\n  const mobile=matchMedia('(max-width:767px)').matches;\n  if(rosterView.virtualMobile!==mobile){rosterView.virtualMobile=mobile;rosterView.virtualHeights.clear();}\n  const guess=mobile?132:62,a=[0];\n  for(const r of rosterView.filtered)a.push(a.at(-1)+(rosterView.virtualHeights.get(r.uid)||guess));\n  rosterView.virtualOffsets=a;rosterView.virtualSource=rosterView.filtered;\n}\n"};

const roster=readRosterSource(),edu=readEducationSource(),attendee=fs.readFileSync('education-attendee-view.js','utf8');
const part=(s,a,b)=>{let i=s.lastIndexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const median=x=>x.sort((a,b)=>a-b)[Math.floor(x.length/2)];
function bench(label,before,after,reps=15){
 const a=[],b=[];for(let i=0;i<3;i++){before();after();}
 for(let i=0;i<reps;i++)for(const fn of (i%2?[after,before]:[before,after])){const t=performance.now();fn();(fn===before?a:b).push(performance.now()-t);}
 const oldMs=median(a),newMs=median(b);
 console.log('RESP_BENCH',label,JSON.stringify({old_ms:+oldMs.toFixed(3),new_ms:+newMs.toFixed(3),reduction_pct:+((oldMs-newMs)/oldMs*100).toFixed(2)}));
}
const codes=['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho','eduClosed','edu2ho','eduCrane'],five=codes.slice(0,5);
const rows=Array.from({length:10000},(_,i)=>({uid:'u'+i,name:'가상 '+i,workerNo:'W'+i,company:'업체'+i%25,job:i%6?'배관':'용접공',process:'P'+i%4,educationBatch:(i%10+1)+'차',resignDate:i%7===0?'2026-11-01':'',rehireDate:i%21===0?'2026-11-20':'',...Object.fromEntries(codes.map((k,j)=>[k,i%13===0?'':(i%3===0?'2026-09-01':'2026-12-01')+' '+((i+j)%3===0?4:8)+'h']))}));
const dateCode=part(roster,'function strictDate(s)','// V17:');
const eduState=part(edu,'function educationState(raw,','function workerEducation(');
const statsNew=part(edu,'function calculateStats(workers)','// 월별 정기안전교육');
const getStats=code=>new Function('EDU_FIELDS','REQUIRED_FIVE',dateCode+eduState+'const state={};const todayString=()=>"2026-12-10";'+code+';return workers=>{state.statMemo=null;return calculateStats(workers)};')(codes,five);
const oldStats=getStats(old.stats),newStats=getStats(statsNew);
assert.deepEqual(oldStats(rows),newStats(rows));
bench('education_stats_10000',()=>oldStats(rows),()=>newStats(rows));
const prevSelect=new Function(old.participant+';return selectedFirstParticipants')();
const newSelect=new Function(part(edu,'function selectedFirstParticipants(','function eligibleWorkers(')+';return participantWindow')();
const entries=rows.map(w=>({worker:{...w,__key:w.uid},search:[w.name,w.company,w.workerNo,w.job].join(' ')}));
const eligible=w=>!w.resignDate&&w.job!=='용접공';
for(const n of [0,1,150,10000])for(const search of ['','가상 12','없음'])for(const pred of [null,eligible]){
 const draft=new Set(rows.slice(rows.length-n).map(w=>w.uid));
 const matches=entries.filter(e=>(!pred||pred(e.worker))&&(!search||e.search.includes(search)));
 assert.deepEqual(newSelect(entries,draft,search,pred),{count:matches.length,visible:prevSelect(matches,draft,search)});
}
const draft=new Set(rows.slice(9930).map(w=>w.uid));
bench('education_participants_10000',()=>prevSelect(entries.filter(x=>eligible(x.worker)),draft,''),()=>newSelect(entries,draft,'',eligible));
const keys=new Set(rows.slice(0,39).map(w=>'worker:'+w.workerNo));
const getLookup=code=>new Function('state','attendeeKey',code+';return rosterLookup')({roster:rows},w=>'worker:'+w.workerNo);
const beforeLookup=getLookup(old.lookup),afterLookup=getLookup(part(attendee,'function rosterLookup(','function attendeeRows('));
const found=afterLookup(keys),beforeMap=beforeLookup();
assert.equal(found.size,39);for(const k of keys)assert.equal(found.get(k),beforeMap.get(k));
assert.equal(afterLookup(new Set()).size,0);
rows.push({...rows[1],uid:'duplicate'});assert.equal(afterLookup(keys,true).get('worker:W1'),null);assert.equal(afterLookup(keys).get('worker:W1').uid,'u1');rows.pop();
bench('attendee_lookup_39_of_10000',()=>beforeLookup(),()=>afterLookup(keys));
for(const [label,keys] of [['last39',new Set(rows.slice(-39).map(w=>'worker:'+w.workerNo))],['spread39',new Set(Array.from({length:39},(_,i)=>'worker:'+rows[Math.floor(i*9999/38)].workerNo))],['all10000',new Set(rows.map(w=>'worker:'+w.workerNo))]]){
 const result=afterLookup(keys);assert.equal(result.size,keys.size);for(const k of keys)assert.equal(result.get(k),beforeMap.get(k));
 bench('attendee_lookup_'+label,()=>beforeLookup(),()=>afterLookup(keys));
}
assert.equal(afterLookup(null).size,10000);
bench('attendee_export_strict_spread39',()=>{const m=beforeLookup();return [...keys].map(k=>m.get(k));},()=>afterLookup(keys,true));
console.log('RESP_ALLOCATION participant_candidates_old=10000 new_max_unselected=55; attendee_map_old=10000 new=39');
const filterNew=part(roster,'function filterTable(','function debounceRosterSearch(');
const parseCode=part(roster,'const rosterEducationCache = new Map();','function rosterEducationParts('),recordStateCode=part(roster,'let rosterEducationWindow=null;','/* V13:');
const resignFn=part(roster,'function rosterCurrentlyResigned(record)','// A confirmed manual employment change');
function setupFilter(code){
 const values={searchInput:{value:''},filterCompany:{value:''},filterBatch:{value:''},filterJob:{value:''},filterProcess:{value:''},filterResign:{value:''},filterDueDate:{value:''},filterEducationHours:{value:''}};
 const view={records:rows,filtered:[],selected:new Set(['u1','u21','u9999']),lastSearchQuery:'',lastFilterSignature:'',lastFilterEpoch:-1,filterEpoch:0,dateSortKey:'',dateSortDirection:1,todayDate:new Date(2026,11,10),cache:new Map(),byIndex:new Map(rows.map((r,i)=>[r.uid,i]))};
 const stub=[
 'const getTodayDate=()=>"2026-12-10",todayString=getTodayDate;',
 'const $=id=>values[id],CLASS_TO_EDU={},EDU_KEYS=codes,rosterView=view;',
 'const rosterBatchValue=v=>v,isWelderJob=v=>v==="용접공",recordSearchText=r=>r.name.toLowerCase();',
 'const hasValidEducationEntry=v=>!!v,matchesEducationHours=(v,h)=>v.endsWith(" "+h+"h");',
 'const cache=view.cache,CORE_EDU_KEYS=codes;let stateCalls=0;const pagedRoster=()=>null;',
 parseCode,recordStateCode.replace('function recordState(record) {','function recordState(record) {stateCalls++;'),
 'const document={querySelectorAll:()=>[],dispatchEvent:()=>{}};',
 'const todayCacheInvalidation=()=>{},showRosterPage=()=>{},resetRosterVirtualScroll=()=>{};',
 'const rosterDateSort=(rows,key,dir,byIndex)=>rows.slice().sort((a,b)=>(a[key].localeCompare(b[key])*dir||byIndex.get(a.uid)-byIndex.get(b.uid)));'
 ].join('\n');
 const source=dateCode+resignFn+eduState+stub+code+';return {run(filters,keepCache=false){for(const id of Object.keys(values))values[id].value=filters[id]||"";if(!keepCache){cache.clear();rosterEducationCache.clear();}stateCalls=0;view.lastSearchQuery="";filterTable();return {uids:view.filtered.map(r=>r.uid),selected:view.selectedFilteredCount,stateCalls,cache:cache.size};}}';
 return new Function('values','view','codes','performance','Event',source)(values,view,codes,performance,Event);
}
const prevFilter=setupFilter(old.filter),nextFilter=setupFilter(filterNew);
for(const resign of ['','active','resigned'])for(const due of ['','expired','active'])for(const company of ['','업체2']){
 const args={filterResign:resign,filterDueDate:due,filterCompany:company};
 const b=prevFilter.run(args),a=nextFilter.run(args);assert.deepEqual(a.uids,b.uids);assert.equal(a.selected,b.selected);
 if(!due)assert.equal(a.cache,0);
}
const args={filterResign:'active'};console.log('RESP_STATE_CACHE',JSON.stringify({old:prevFilter.run(args).cache,new:nextFilter.run(args).cache}));
bench('roster_resignation_filter_10000',()=>prevFilter.run(args),()=>nextFilter.run(args),9);
prevFilter.run({filterDueDate:'active'});nextFilter.run({filterDueDate:'active'});
assert.deepEqual(nextFilter.run(args,true).uids,prevFilter.run(args,true).uids);
bench('roster_resignation_warm_cache',()=>prevFilter.run(args,true),()=>nextFilter.run(args,true),15);
const offsetFn=code=>new Function('rosterView','matchMedia','const pagedRoster=()=>null;'+code+';return rosterVirtualOffsets');
const beforeOffsets=offsetFn(old.offsets),afterOffsets=offsetFn(part(roster,'function rosterVirtualOffsets()','function rosterVirtualIndex('));
for(const mobile of [false,true]){
 const view=()=>({filtered:rows,virtualMobile:mobile,virtualHeights:new Map(rows.slice(0,25).map((r,i)=>[r.uid,50+i]))});
 const b=view(),a=view(),match=()=>({matches:mobile});
 const x=beforeOffsets(b,match),y=afterOffsets(a,match);x();y();assert.deepEqual(b.virtualOffsets,a.virtualOffsets);
 bench('roster_scroll_offsets_'+(mobile?'mobile':'pc'),x,y,25);
}
console.log('PASS responsive optimization parity: 10k roster, mixed filters, full statistics, 0/1/150/10000 selection, duplicate export protection, offsets');

const oldProcedure="function isProcedureTable(t){\n if(t.cols!==3||t.rows<2)return false;\n const first=t.cells.filter(c=>c[0]===0);\n if(first.length!==2||first[0][1]!==0||first[0][2]!==1||first[0][3]!==2||first[1][1]!==2||first[1][2]!==1||first[1][3]!==1)return false;\n return Array.from({length:t.rows-1},(_,i)=>i+1).every(i=>{\n const row=t.cells.filter(c=>c[0]===i).sort((a,b)=>a[1]-b[1]);\n return row.length===3&&row.every((c,j)=>c[1]===j&&c[2]===1&&c[3]===1)&&/^[①-⑳]|^\\d+[.)]?$/.test(row[0][4].trim());\n });\n}\n";

const recurrence=fs.readFileSync('recurrence.js','utf8'),notices=fs.readFileSync('notices.js','utf8'),standards=fs.readFileSync('site-standards.js','utf8');
const recFn=new Function(part(recurrence,'function recurrenceListData(','function renderList(')+';return recurrenceListData')();
const ntFn=new Function(part(notices,'function noticeListData(','function renderList(')+';return noticeListData')();
const oldProc=new Function(oldProcedure+';return isProcedureTable')();
const newProc=new Function(part(standards,'function isProcedureTable(','function buildTable(')+';return isProcedureTable')();
const sample=Array.from({length:1000},(_,i)=>({id:i,status:i%7?'ready':'draft',title:'시험 '+i,category:i%3?'배관':'덕트',incident_date:i%4?'2026-12-10':'2025-01-01',created_at:i%5===0?'invalid':i%3===0?'2026-11-30T15:00:00Z':'2026-11-30T14:59:00Z',original_size:i*73,has_separate_preview:i%2===0,preview_size:12}));
function oldRecFn(rows,year,term,month){
 const ready=rows.filter(r=>r.status==='ready');
 return {ready:ready.length,monthCount:ready.filter(r=>new Date(r.created_at).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).slice(0,7)===month).length,bytes:ready.reduce((n,r)=>n+Number(r.original_size)+(r.has_separate_preview?Number(r.preview_size):0),0),filtered:rows.filter(r=>(!year||r.incident_date.startsWith(year))&&(!term||(r.title+' '+r.category).toLowerCase().includes(term)))};
}
for(const year of ['','2025','2026'])for(const term of ['','배관','시험 8'])assert.deepEqual(recFn(sample,year,term,'2026-12'),oldRecFn(sample,year,term,'2026-12'));
bench('recurrence_1000',()=>oldRecFn(sample,'2026','','2026-12'),()=>recFn(sample,'2026','','2026-12'),5);
function oldNotice(rows,admin,term){const filtered=rows.filter(r=>(admin||r.status==='ready')&&(!term||r.title.toLowerCase().includes(term)));return {total:rows.filter(r=>r.status==='ready').length,matched:filtered.filter(r=>r.status==='ready').length,filtered};}
for(const admin of [false,true])for(const term of ['','시험 8','없음'])assert.deepEqual(ntFn(sample,admin,term),oldNotice(sample,admin,term));
bench('notices_1000',()=>oldNotice(sample,true,'시험'),()=>ntFn(sample,true,'시험'));
const table={rows:100,cols:3,cells:[[0,0,1,2,'단계'],[0,2,1,1,'설명'],...Array.from({length:99},(_,i)=>[[i+1,2,1,1,'설명'],[i+1,0,1,1,String(i+1)],[i+1,1,1,1,'작업']]).flat()]};
const group=t=>{const buckets=Array.from({length:t.rows},()=>[]);for(const c of t.cells)buckets[c[0]].push(c);return buckets;};
for(const t of [table,{...table,cols:4},{...table,cells:table.cells.slice(0,-1)},{...table,cells:[table.cells[1],table.cells[0],...table.cells.slice(2)]},{...table,cells:table.cells.map(c=>c[0]===10&&c[1]===0?[...c.slice(0,4),'잘못된 번호']:c)}]){
 const before=JSON.stringify(t);assert.equal(newProc(t,group(t)),oldProc(t));assert.equal(JSON.stringify(t),before);
}
const buckets=group(table);
bench('standards_procedure_100_rows',()=>oldProc(table),()=>newProc(table,buckets),25);
console.log('PASS recurrence counts/date boundary/bytes, notice permission filters, standards procedure classification parity');

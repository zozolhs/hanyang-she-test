// The same user actions on the previous site and on this one, compared screen by screen, then the saved data.
// usage: node roster-browser-parity.mjs BASE_STACK NEW_STACK DB_BASE DB_NEW [steps] [seed]
import {open} from './labbrowser.mjs';import {createRequire} from 'node:module';import fs from 'node:fs';
const pg=createRequire('/opt/lab/')('pg');const [,,A,B,DA,DB_,STEPS='60',SEED='5']=process.argv;let seed=+SEED;
const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},pick=a=>a[Math.floor(rnd()*a.length)];
const tok='T002x'.padEnd(43,'A'),logs=[[],[]],dialogs=[[],[]];
async function site(stack,i){const b=await open(+stack),c=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true});await c.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);localStorage.setItem('x','1');}catch{}},tok);
 const p=await c.newPage();p.busy=0;p.on('request',r=>{if(/functions\/v1/.test(r.url()))p.busy++;});const done=r=>{if(/functions\/v1/.test(r.url()))p.busy--;};p.on('requestfinished',done);p.on('requestfailed',done);
 p.on('pageerror',e=>logs[i].push(e.message));p.on('dialog',d=>{dialogs[i].push(d.message());d.accept();});
 await p.goto('https://zozolhs.github.io/hanyang-she-test/roster.html');return {b,p};}
const S=await Promise.all([site(A,0),site(B,1)]);const P=S.map(s=>s.p);
const settle=async(p,ms=420)=>{let quiet=0;for(let k=0;k<200&&quiet<ms;k++){await p.waitForTimeout(60);quiet=p.busy<=0?quiet+60:0;}};
const both=async(f,ms)=>{const r=await Promise.all(P.map(async p=>{const v=await f(p);await settle(p,ms);return v;}));return r;};
const shot=()=>{const t=id=>document.getElementById(id)?.textContent??null,o=id=>[...document.getElementById(id).options].map(x=>x.value);
 return {smart:document.body.classList.contains('she-roster-smart'),info:t('rosterPageInfo'),count:t('rowCount'),total:t('rosterTotalCount'),selected:t('rosterSelectedCount'),all:[document.getElementById('selectAll').checked,document.getElementById('selectAll').indeterminate],
 filters:['filterCompany','filterJob','filterProcess','filterBatch'].map(o),
 rows:[...document.getElementById('tableBody').rows].map(r=>[r.className,r._rosterNumberButton.textContent,r._rosterCheckbox.checked,...[...r.querySelectorAll('input')].map(i=>i.value+'|'+i.className+'|'+i.disabled),...[...r.querySelectorAll('.roster-required-warning:not([hidden]),.roster-crane-na:not([hidden])')].map(x=>x.textContent)]),
 list:[...document.querySelectorAll('#sheSmartList>*')].map(x=>x.className+x.innerText+(x.querySelector('input')?.checked??'')+(x.querySelector('input')?.disabled??'')),sum:t('sheSmartSummary'),cnt:t('sheSmartCounters'),page:t('sheSmartPage'),ssel:t('sheSmartSelectedCount'),smaster:[document.getElementById('sheSmartSelectAll')?.checked,document.getElementById('sheSmartSelectAll')?.indeterminate],tr:t('sheSmartTransfer'),scomp:o('sheSmartCompany'),
 status:(t('rosterSaveStatus')||'').replace(/·.*(오전|오후).*/,'')};};
let ok=0;const bad=[];const eq=(n,a,b)=>{if(JSON.stringify(a)===JSON.stringify(b))ok++;else{let d='';if(a&&b&&typeof a==='object')for(const k of Object.keys(a))if(JSON.stringify(a[k])!==JSON.stringify(b[k]))d+=k+': '+JSON.stringify(a[k])?.slice(0,260)+' <> '+JSON.stringify(b[k])?.slice(0,260)+'; ';bad.push(n+' '+(d||JSON.stringify(a)?.slice(0,200)+' <> '+JSON.stringify(b)?.slice(0,200)));}};
const compare=async n=>{let [a,b]=await Promise.all(P.map(p=>p.evaluate(shot)));if(JSON.stringify(a)!==JSON.stringify(b)){await Promise.all(P.map(p=>settle(p,700)));[a,b]=await Promise.all(P.map(p=>p.evaluate(shot)));}
 // hidden view: only the shown one is compared
 if(a.smart&&b.smart)for(const x of [a,b]){delete x.rows;delete x.info;delete x.count;delete x.selected;delete x.all;}else if(!a.smart)for(const x of [a,b]){delete x.list;delete x.sum;delete x.cnt;delete x.page;delete x.ssel;delete x.smaster;delete x.tr;delete x.scomp;}
 eq(n,a,b);eq(n+' dialogs',dialogs[0].splice(0),dialogs[1].splice(0));};
await both(p=>p.waitForFunction(()=>document.getElementById('tableBody').rows.length>0,null,{timeout:20000}),900);await compare('first');
const opts=await P[0].evaluate(()=>Object.fromEntries(['filterCompany','filterJob','filterProcess','filterBatch','filterResign','filterDueDate','filterEducationHours'].map(id=>[id,[...document.getElementById(id).options].map(o=>o.value)])));
const setSel=(id,v)=>both(p=>p.selectOption('#'+id,v)),clear=()=>both(p=>p.evaluate(()=>{document.getElementById('searchInput').value='';for(const id of ['filterCompany','filterBatch','filterJob','filterProcess','filterResign','filterDueDate','filterEducationHours'])document.getElementById(id).value='';document.querySelectorAll('.edu-filter:checked').forEach(e=>e.checked=false);filterTable();}));
const words=['김','이서연','010','2026','한양','배관','0000','없는말','8h','남','철근'];
const names=[];
for(let i=0;i<+STEPS;i++){const r=rnd();let n=i+' ';
 if(r<.2){const w=pick(words);n+='search '+w;await both(p=>p.fill('#searchInput',w),600);}
 else if(r<.42){const id=pick(Object.keys(opts)),v=pick(opts[id]);n+=id+'='+v;await setSel(id,v);}
 else if(r<.5){const k=await P[0].evaluate(()=>document.querySelectorAll('.edu-filter').length),j=Math.floor(rnd()*k);n+='edu box '+j;await both(p=>p.evaluate(j=>{const e=document.querySelectorAll('.edu-filter')[j];e.checked=!e.checked;e.dispatchEvent(new Event('change',{bubbles:true}));},j));}
 else if(r<.62){const id=pick(['sortRosterNo','sortEducationBatch','sortEduCommon','sortEduCommonSupervisor','sortSamsungStart']);n+=id;await both(p=>p.evaluate(id=>document.getElementById(id).click(),id));}
 else if(r<.74){const f=rnd();n+='scroll '+f.toFixed(2);await both(p=>p.evaluate(f=>{const e=document.querySelector('.table-container');e.scrollTop=f*(e.scrollHeight-e.clientHeight);},f),700);}
 else if(r<.8){n+='select all toggle';await both(p=>p.evaluate(()=>{const e=document.getElementById('selectAll');e.click();}));}
 else if(r<.86){const j=Math.floor(rnd()*8);n+='tick '+j;await both(p=>p.evaluate(j=>{document.querySelectorAll('#tableBody .row-checkbox')[j]?.click();},j));}
 else {n+='clear';await clear();}
 await compare(n);names.push(n);}
await clear();await both(p=>p.evaluate(()=>{for(let i=0;i<3&&rosterView.dateSortKey;i++)toggleRosterDateSort(rosterView.dateSortKey);rosterView.selected.clear();filterTable();}));await compare('cleared');
// edits through the real inputs, saved by the page itself
const type=async(uidIndex,field,value)=>{await both(async p=>{const h=p.locator('#tableBody tr').nth(uidIndex).locator('input[data-field="'+field+'"]');await h.scrollIntoViewIfNeeded();await h.fill(value);await h.press('Tab');},2300);};
await type(3,'notes','메모 시험');await compare('note');await type(5,'phone','01099998888');await compare('phone');await type(2,'company','새 업체명');await compare('company');await type(6,'educationBatch','12');await compare('batch');await type(1,'job','용접공');await compare('welder');
await both(p=>p.evaluate(()=>{const r=document.getElementById('tableBody').rows[4],i=r.querySelector('input[data-edu-key="edu13ho"][data-edu-part="date"]'),h=r.querySelector('input[data-edu-key="edu13ho"][data-edu-part="hours"]');i.value='2026-12-01';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));h.value='4';h.dispatchEvent(new Event('input',{bubbles:true}));h.dispatchEvent(new Event('change',{bubbles:true}));}),2400);await compare('course');
await type(7,'resignDate','2026-12-20');await compare('resign');await type(7,'rehireDate','2026-12-22');await compare('rehire');
await setSel('filterCompany','새 업체명');await compare('new company filter');await clear();
// bulk: whole search result
await both(p=>p.fill('#searchInput','이서연'),600);await both(p=>p.evaluate(()=>document.getElementById('selectAll').click()));await compare('select result');
await both(p=>p.evaluate(()=>applyDateToSelected('col-38ho')),2600);await compare('bulk course');await clear();await compare('bulk course cleared');
await both(p=>p.evaluate(()=>applyDateToSelected('col-crane')),2600);await compare('bulk outside the result');
// delete three, one new worker
await both(p=>p.evaluate(()=>{rosterView.selected.clear();rosterView.selectedFilteredCount=0;document.querySelectorAll('#tableBody .row-checkbox').forEach(c=>{c.checked=false;});for(const i of [8,9,11])document.querySelectorAll('#tableBody .row-checkbox')[i].click();}));await compare('three ticked');
await both(p=>p.evaluate(()=>deleteSelectedRows()),1500);await compare('deleted');
await both(p=>p.evaluate(()=>{makeUid=()=>'fixed-new-uid';addNewRow();}),2600);await compare('new row');
await both(async p=>{const h=p.locator('#tableBody tr').last().locator('input[data-field="name"]');await h.fill('신규인원');await h.press('Tab');},2600);await compare('named');
// quick view
await both(p=>p.evaluate(()=>document.getElementById('sheSmartMode').click()));await compare('quick view');
for(let i=0;i<Math.ceil(+STEPS/2);i++){const r=rnd();let n='quick '+i+' ';
 if(r<.3){const w=pick(words);n+='search '+w;await both(p=>p.fill('#sheSmartSearch',w));}
 else if(r<.6){const v=pick(['active','resigned','iris','expired','soon','month1','month2','incomplete']);n+=v;await both(p=>p.evaluate(v=>document.querySelector('[data-she-roster-quick="'+v+'"]')?.click(),v));}
 else if(r<.7){const c=await P[0].evaluate(()=>[...document.getElementById('sheSmartCompany').options].map(o=>o.value)),v=pick(c);n+='company '+v;await both(p=>p.selectOption('#sheSmartCompany',v));}
 else if(r<.8){n+='select all';await both(p=>p.evaluate(()=>document.getElementById('sheSmartSelectAll').click()));}
 else if(r<.88){const j=Math.floor(rnd()*5);n+='tick '+j;await both(p=>p.evaluate(j=>document.querySelectorAll('.she-smart-check')[j]?.click(),j));}
 else if(r<.95){n+='scroll';await both(p=>p.evaluate(()=>{const e=document.getElementById('sheSmartList');e.scrollTop=e.scrollHeight;}),500);}
 else {n+='empty';await both(p=>p.fill('#sheSmartSearch',''));}
 await compare(n);}
await both(p=>p.selectOption('#sheSmartCompany',''));await both(p=>p.evaluate(()=>document.querySelector('[data-she-roster-quick="active"]').click()));await both(p=>p.fill('#sheSmartSearch','김'));await compare('quick reset');
await both(p=>p.evaluate(()=>document.querySelector('.she-smart-person-main').click()));eq('quick detail',...await Promise.all(P.map(p=>p.evaluate(()=>document.getElementById('sheRosterDetail').innerText))));
await both(p=>p.evaluate(()=>[...document.querySelectorAll('#sheRosterDetail button')].find(b=>b.textContent==='전체 표에서 수정').click()),700);await compare('edit in table');await clear();
await both(p=>p.evaluate(()=>document.querySelector('.roster-person-number').click()),700);eq('popup',...await Promise.all(P.map(p=>p.evaluate(()=>document.getElementById('rosterPersonPopup')?.innerText))));await both(p=>p.evaluate(()=>closeRosterPersonPopup()));
// Excel: everything, then a selection
const xl=async n=>{const f=await Promise.all(P.map(async p=>{const [d]=await Promise.all([p.waitForEvent('download',{timeout:60000}),p.evaluate(()=>{exportRosterExcel();})]);const f='/tmp/x'+Math.random()+'.xlsx';await d.saveAs(f);return f;}));
 const v=await Promise.all(P.map((p,i)=>p.evaluate(async b64=>{await EHSLibs.ensure('xlsx');const w=XLSX.read(b64,{type:'base64',cellDates:false});return w.SheetNames.map(s=>XLSX.utils.sheet_to_json(w.Sheets[s],{header:1,raw:true}));},fs.readFileSync(f[i]).toString('base64'))));
 eq('excel '+n+' rows '+v[0][0].length,v[0],v[1]);await compare('excel '+n);f.forEach(x=>fs.unlinkSync(x));return v[0];};
const sheet=await xl('all').catch(e=>{bad.push('excel all '+e.message);});
await both(p=>p.fill('#searchInput','김'),600);await both(p=>p.evaluate(()=>{const s=document.getElementById('selectAll');if(!s.checked)s.click();}));await clear();await xl('selected').catch(e=>bad.push('excel selected '+e.message));
// Excel upload: matches, blanks, conflicts, duplicates, a new worker, both modes
if(sheet){const h=sheet[0].findIndex?sheet[0].findIndex(r=>r.includes('근로번호')):0,head=sheet[0][h],rows=sheet[0].slice(h+1).filter(r=>r[1]).map(r=>r.slice());const c=n=>head.indexOf(n);
 const up=rows.slice(10,60).map(r=>r.slice());up.forEach((r,i)=>{if(i%5===0)r[c('비고')]='업로드 '+i;if(i%7===0)r[c('업체명')]='다른업체';if(i%9===0){r[c('운반')]='2026-12-15';r[c('운반')+1]=8;}});up.push(up[3].slice());const nw=up[4].slice();nw[c('근로번호')]='NEW-777';nw[c('이름')]='업로드신규';nw[c('생년월일')]='880808';up.push(nw);const amb=up[6].slice();amb[c('이름')]='다른이름';up.push(amb);
 const b64=await P[0].evaluate(({head,up})=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([head,...up]),'명단');return XLSX.write(w,{type:'base64',bookType:'xlsx'});},{head,up});
 fs.writeFileSync('/tmp/up.xlsx',Buffer.from(b64,'base64'));await both(p=>p.evaluate(()=>{let n=0;makeUid=()=>'up-'+(++n);rosterView.selected.clear();filterTable(false);}));
 for(const m of ['excelUpload','overwriteExcelUpload']){await both(p=>p.setInputFiles('#'+m,'/tmp/up.xlsx'),1800);for(let k=0;k<3;k++)await both(p=>p.evaluate(()=>{const d=document.querySelector('dialog[open]');if(d)[...d.querySelectorAll('button')].at(-1).click();}),900);
  eq('upload report '+m,...await Promise.all(P.map(p=>p.evaluate(()=>[document.getElementById('rosterImportAuditSummary').textContent,document.getElementById('rosterImportAuditDetails').textContent,document.getElementById('rosterImportStatus').textContent]))));await compare('upload '+m);}}
// what ended up in the database
await both(()=>{},2600);const dump=async d=>{const c=new pg.Client({host:'/tmp',port:55432,user:'postgres',database:d});await c.connect();const r=(await c.query("select items from hanyang_safety_store where id='main_v1_roster_master'")).rows[0].items;const n=(await c.query("select documents->0 d,(select count(*)::int from she_v24_roster_list) l from hanyang_safety_store_base where id='main_v1_roster_master'")).rows[0];await c.end();return {r,n};};
const [da,db]=await Promise.all([dump(DA),dump(DB_)]);
// The previous page rewrote every worker in the display form with each save; the new one writes the edited ones only. Compare the form both show.
for(const [i,x] of [da,db].entries())x.r=await P[i].evaluate(r=>r.map(normalizeRecord),x.r);const srt=o=>Object.fromEntries(Object.entries(o).sort());
eq('stored count',da.r.length,db.r.length);let diffs=0;for(let i=0;i<da.r.length;i++)if(JSON.stringify(srt(da.r[i]))!==JSON.stringify(srt(db.r[i]||{}))){if(diffs++<4){const a=srt(da.r[i]),b=srt(db.r[i]||{});bad.push('stored row '+i+' '+Object.keys({...a,...b}).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(k=>k+':'+JSON.stringify(a[k])+'<>'+JSON.stringify(b[k])));}}else ok++;
eq('list rows',db.r.length,db.n.l);const hd=x=>{const {updatedAt,...y}=x;return srt(y);};eq('document head',hd(da.n.d),hd(db.n.d));
eq('page errors',[],logs.flat());console.log({checks:ok,differences:bad.length+Math.max(0,diffs-4)});console.log(bad.slice(0,20).join('\n'));await Promise.all(S.map(s=>s.b.close()));process.exit(bad.length?1:0);

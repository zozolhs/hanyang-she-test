/* HANYANG SHE - 연명부 분할 조회
 * 화면에 필요한 행만 서버에서 읽고, 검색·필터·정렬·건수는 서버가 전체 명단으로 계산합니다.
 * 저장은 바뀐 사람만 보냅니다. 불러오지 않은 사람은 요청에 들어가지 않으므로 바뀌거나 지워질 수 없습니다.
 * 서버가 분할 조회를 지원하지 않으면 roster-dashboard-core.js의 기존 전체 조회로 동작합니다.
 */
(()=>{
'use strict';
const PAGE=60,CHUNK=100,KEEP=1500,MAX_SELECTED=5000,MAX_OVERLAY=900000,ROWS_AT_ONCE=2000;
const api=()=>window.SHESEC?.rosterSplit;
const S={active:false,unsupported:false,
  version:null,          // roster version of the rows on screen
  seen:null,             // newest version whose changes by others this screen has applied
  total:0,facets:null,facetsFor:'',
  win:null,              // current result: length + the uids loaded so far
  meta:new Map(),        // uid -> {no, at, raw}: position, version it was read at, stored item
  edits:new Map(),       // uid -> {kind:'add'|'replace', at}
  deleted:new Map(),     // uid -> version
  seq:0,abort:null,chunkAbort:null,want:null,shown:0,fullStale:true,smartFirst:null,
  cache:new Map(),editMark:0,facetsStale:false,refilter:false,pinned:new Set()};

class RosterWindow{
  constructor(key,length){this.key=key;this.length=length;this.uids=new Array(length);}
  uidAt(i){return this.uids[i];}
  has(a,b){for(let i=a;i<Math.min(b,this.length);i++)if(this.uids[i]===undefined||!rosterView.byId.has(this.uids[i]))return false;return true;}
  slice(a,b){return this.uids.slice(a,b).map(uid=>rosterView.byId.get(uid)).filter(Boolean);}
}
const smartMode=()=>window.EHSRosterSmart?.isSmart?.()===true;
const byteSize=v=>new TextEncoder().encode(JSON.stringify(v)).length;
const copy=v=>JSON.parse(JSON.stringify(v));

/* ---- unsaved changes of this screen ---- */
function touch(uid){
  S.editMark++;S.cache.clear();
  if(!S.edits.has(uid)&&rosterView.byId.has(uid))S.edits.set(uid,{kind:'replace',at:S.meta.get(uid)?.at||S.seen});
}
// Only real differences count: a value typed and put back is not a change.
function changed(uid,edit){
  if(edit.kind==='add')return true;
  const raw=S.meta.get(uid)?.raw,rec=rosterView.byId.get(uid);
  return Boolean(rec)&&(!raw||JSON.stringify(normalizeRecord(raw))!==JSON.stringify(normalizeRecord(rec)));
}
function overlay(){
  const edits=[];
  for(const [uid,edit] of S.edits)if(changed(uid,edit))edits.push(normalizeRecord(rosterView.byId.get(uid)));
  const out={...(edits.length?{edits}:{}),...(S.deleted.size?{deleted:[...S.deleted.keys()]}:{})};
  return edits.length>2000||byteSize(out)>MAX_OVERLAY?null:out;
}

/* ---- reading ---- */
function ingest(rows,version){
  for(const row of rows||[]){
    const uid=row.item?.uid;if(!uid)continue;
    if(row.no)rosterView.byIndex.set(uid,row.no-1);
    if(S.edits.has(uid)){const m=S.meta.get(uid);if(m&&row.no)m.no=row.no;continue;} // never replace unsaved input
    const no=row.no||S.meta.get(uid)?.no;S.meta.delete(uid);S.meta.set(uid,{no,at:version,raw:row.item});
    const record=normalizeRecord(row.item),prior=rosterView.byId.get(uid);
    if(!prior||JSON.stringify(prior)!==JSON.stringify(record)){rosterView.byId.set(uid,record);rosterView.cache.delete(uid);rosterView.searchIndex.delete(uid);}
    for(const key of EDU_KEYS){
      const val=String(key===rosterCommonKey(row.item.job)&&Object.hasOwn(row.item,'eduCommon')?row.item.eduCommon:row.item[key]||'').trim();
      if(val&&parseEducation(val).hours>8)rosterState.serverEducationOver8.set(uid+'::'+key,val);else rosterState.serverEducationOver8.delete(uid+'::'+key);
    }
  }
}
function forget(uid){
  rosterView.byId.delete(uid);rosterView.byIndex.delete(uid);rosterView.cache.delete(uid);rosterView.searchIndex.delete(uid);S.meta.delete(uid);
  for(const key of EDU_KEYS)rosterState.serverEducationOver8.delete(uid+'::'+key);
}
const pinned=uid=>S.edits.has(uid)||S.pinned.has(uid)||rosterView.pendingEducationParts.size>0&&[...rosterView.pendingEducationParts.keys()].some(k=>k.startsWith(uid+'::'));
// Memory stays bounded however far the list is scrolled.
function prune(){
  if(rosterView.byId.size<=KEEP)return;
  const visible=new Set([...$('tableBody').rows].map(row=>row.dataset.uid));
  for(const uid of S.meta.keys()){
    if(rosterView.byId.size<=KEEP-300)break;
    if(!visible.has(uid)&&!pinned(uid)&&!window.EHSRosterSmart?.uses?.(uid))forget(uid);
  }
}
// The roster changed on the server: rows read before that are read again. Unsaved input stays.
function newVersion(version){
  if(version===S.version)return;
  S.version=S.seen=version;rosterState.serverTimestamp=version;S.cache.clear();
  for(const uid of [...rosterView.byId.keys()])if(!pinned(uid))forget(uid);
  const again=[...S.pinned].filter(uid=>rosterView.byId.has(uid)&&!S.edits.has(uid));
  if(again.length)void rowsOf(again).then(()=>document.dispatchEvent(new Event('she:roster-view-updated'))).catch(()=>{});
}
function takeFacets(res){
  if(res.facets){S.facets=res.facets;S.facetsFor=res.facets_for||'';S.facetsStale=false;}
  if(res.total!==undefined)S.total=res.total;
}
async function ask(q,signal){
  const own=S.edits.size||S.deleted.size?overlay():{};
  if(own===null)throw Object.assign(new Error('저장되지 않은 변경이 많아 저장이 끝난 뒤 조회합니다.'),{overlay:true});
  const body={today:getTodayDate(),...q,...own};
  const key=JSON.stringify(body),hit=S.cache.get(key);
  if(hit&&hit.updated_at===S.version){S.cache.delete(key);S.cache.set(key,hit);return hit;}
  const mark=S.editMark,res=await api().query({...body,...(S.facetsFor&&!S.facetsStale?{facets_for:S.facetsFor}:{})},signal);
  if(res.status==='ok'&&mark===S.editMark&&S.active&&!q.if_updated_at){S.cache.set(key,res);if(S.cache.size>12)S.cache.delete(S.cache.keys().next().value);}
  return res;
}
// A selection is counted by the server; a very large one is compared here with the uids of the result.
function withSelection(q,selected){
  if(!selected.size)return q;
  return selected.size<=MAX_SELECTED?{...q,selected:[...selected]}:{...q,want_uids:true};
}
function countSelection(res,selected){
  if(!selected.size)return 0;
  if(res.selected!==undefined)return res.selected;
  return (res.uids||[]).reduce((n,uid)=>n+(selected.has(uid)?1:0),0);
}
function conditions(){
  const query=$('searchInput').value.normalize('NFKC').toLowerCase().trim(),q={};
  if(query)q.search=query;
  for(const [key,id] of [['company','filterCompany'],['batch','filterBatch'],['job','filterJob'],['process','filterProcess'],['resign','filterResign'],['due','filterDueDate']])if($(id).value)q[key]=$(id).value;
  const hours=Number($('filterEducationHours').value)||0;if(hours)q.hours=hours;
  const edu=Array.from(document.querySelectorAll('.edu-filter:checked')).map(el=>CLASS_TO_EDU[el.value]).filter(Boolean);if(edu.length)q.edu=edu;
  if(rosterView.dateSortKey){q.sort=rosterView.dateSortKey;q.dir=String(rosterView.dateSortDirection);}
  return q;
}
function announce(){document.dispatchEvent(new Event('she:roster-view-updated'));}
function setWindow(key,res,offset,q){
  const keep=S.win&&S.win.key===key&&S.win.length===res.matched&&S.win.version===res.updated_at&&S.win.mark===S.editMark;
  if(!keep){S.win=new RosterWindow(key,res.matched);S.win.q=q;S.win.version=res.updated_at;S.win.mark=S.editMark;rosterView.virtualSource=null;}
  (res.rows||[]).forEach((row,i)=>{S.win.uids[offset+i]=row.item.uid;});
  rosterView.filtered=S.win;
}
// Runs the current search, filters and sort over the whole roster. The newest request wins.
async function filter(resetPage=true){
  if(smartMode()){S.fullStale=true;announce();return true;}
  const q=conditions(),key=JSON.stringify([q,getTodayDate()]);
  if(!resetPage&&S.win&&!S.fullStale&&S.win.key===key&&S.win.version===S.version&&S.win.mark===S.editMark){paint();announce();return true;}
  // Edits cannot change a result that has no condition and no sort: repaint what is loaded.
  if(!resetPage&&S.win&&!S.fullStale&&S.win.key===key&&S.win.version===S.version&&!Object.keys(q).length&&S.win.shape===shape()){S.win.mark=S.editMark;paint();announce();return true;}
  const seq=++S.seq;S.abort?.abort();S.chunkAbort?.abort();S.want=null;
  const abort=S.abort=new AbortController();
  const slow=setTimeout(()=>{if(seq===S.seq)$('rosterPageInfo').textContent='조회 중…';},400);
  try{
    let offset=resetPage?0:Math.max(0,rosterView.virtualStart-15);
    const sent=new Set(rosterView.selected);
    let res=await ask(withSelection({...q,offset,limit:PAGE},sent),abort.signal);
    if(seq!==S.seq)return false;
    if(offset&&res.matched<=offset+rosterView.pageSize){offset=Math.max(0,res.matched-PAGE);res=await ask(withSelection({...q,offset,limit:PAGE},sent),abort.signal);if(seq!==S.seq)return false;}
    apply(res,key,offset,resetPage,sent,q);S.refilter=false;
    return true;
  }catch(error){
    if(seq!==S.seq||error.status===499)return false;
    if(error.overlay){S.refilter=true;paint();announce();return false;}
    console.warn('연명부 조회 실패',error.status||'');
    $('rosterPageInfo').textContent='조회 실패 · 기존 화면 유지';
    if(error.status!==401&&error.status!==403)setSaveStatus('⚠ 연명부 조회 실패 · 다시 검색하거나 새로고침하세요.','error');
    return false;
  }finally{clearTimeout(slow);}
}
const shape=()=>[...S.edits].filter(([,e])=>e.kind==='add').map(([u])=>u).join()+'|'+[...S.deleted.keys()].join();
function apply(res,key,offset,resetPage,sent,q){
  newVersion(res.updated_at);takeFacets(res);ingest(res.rows,res.updated_at);
  for(const uid of res.selected_gone||[])rosterView.selected.delete(uid);
  setWindow(key,res,offset,q);S.win.shape=shape();S.fullStale=false;
  let count=countSelection(res,sent);
  // Boxes ticked while the request travelled are on loaded rows of the previous result.
  for(const uid of rosterView.selected)if(!sent.has(uid)&&S.win.uids.includes(uid))count++;
  for(const uid of sent)if(!rosterView.selected.has(uid)&&S.win.uids.includes(uid)&&!(res.selected_gone||[]).includes(uid))count--;
  rosterView.selectedFilteredCount=count;
  if(resetPage){rosterView.page=0;resetRosterVirtualScroll();}
  paintFacets();paint();prune();announce();
}
function paint(){if(!smartMode()&&S.win)showRosterPage();}
function paintFacets(){
  const f=S.facets;if(!f)return;
  const sets={companies:new Set(f.companies),jobs:new Set(f.jobs),processes:new Set(f.processes),batches:new Set(f.batches)};
  for(const uid of S.edits.keys()){
    const rec=rosterView.byId.get(uid);if(!rec)continue;
    if(rec.company)sets.companies.add(rec.company.trim());if(rec.job)sets.jobs.add(rec.job.trim());if(rec.process)sets.processes.add(rec.process.trim());
    const batch=rosterBatchValue(rec.educationBatch);if(batch)sets.batches.add(batch);
  }
  populateSelect('filterCompany',sets.companies);populateSelect('filterJob',sets.jobs);populateSelect('filterProcess',sets.processes);populateRosterBatchFilter(sets.batches);
}
// Called before a page of the table is drawn. Missing rows are fetched, then the page is drawn;
// until then the rows already on screen stay where they are.
function ensure(start,end){
  if(!S.win||S.win.has(start,end)){S.shown=start;S.want=null;return true;}
  const running=S.want!==null;S.want=start;rosterView.virtualStart=S.shown;
  if(!running)void loadChunks();
  return false;
}
async function loadChunks(){
  const seq=S.seq,abort=S.chunkAbort=new AbortController();
  let failures=0;
  while(S.want!==null&&seq===S.seq&&S.win){
    const win=S.win,want=S.want,from=Math.max(0,Math.min(want-Math.floor((CHUNK-rosterView.pageSize)/2),win.length-CHUNK));
    try{
      const res=await ask({...win.q,offset:from,limit:CHUNK},abort.signal);
      if(seq!==S.seq||S.win!==win)return;
      if(res.updated_at!==win.version||res.matched!==win.length){S.want=null;S.fullStale=true;rosterView.virtualStart=want;void filter(false);return;}
      takeFacets(res);ingest(res.rows,res.updated_at);
      (res.rows||[]).forEach((row,i)=>{win.uids[from+i]=row.item.uid;});
      if(S.want!==null&&win.has(S.want,S.want+rosterView.pageSize)){rosterView.virtualStart=S.want;S.want=null;showRosterPage();prune();}
      failures=0;
    }catch(error){
      if(seq!==S.seq||error.status===499)return;
      if(++failures>=3||error.status===401||error.status===403){S.want=null;$('rosterPageInfo').textContent='조회 실패 · 다시 스크롤하거나 새로고침하세요.';return;}
      await new Promise(resolve=>setTimeout(resolve,400*2**failures));
    }
  }
}
async function showIndex(index){
  if(index<0||!S.win)return;
  if(rosterView.virtualSource!==rosterView.filtered)rosterVirtualOffsets();
  const start=Math.max(0,Math.min(index,S.win.length-rosterView.pageSize));
  if(!S.win.has(start,start+rosterView.pageSize)){
    const from=Math.max(0,Math.min(start,S.win.length-CHUNK)),win=S.win,res=await ask({...win.q,offset:from,limit:CHUNK});
    if(S.win!==win)return;
    if(res.updated_at!==win.version||res.matched!==win.length){await filter(false);return;}
    ingest(res.rows,res.updated_at);(res.rows||[]).forEach((row,i)=>{win.uids[from+i]=row.item.uid;});
  }
  rosterView.virtualStart=start;showRosterPage();const el=rosterVirtualScroller();if(el)el.scrollTop=rosterView.virtualOffsets[index]||0;
}
// Whole records of specific workers (bulk edits, transfers): the stored rows, with unsaved input kept.
async function rowsOf(uids){
  const missing=[...new Set(uids)].filter(uid=>!S.edits.has(uid)&&!S.deleted.has(uid)&&(!rosterView.byId.has(uid)||S.meta.get(uid)?.at!==S.version));
  for(let i=0;i<missing.length;i+=ROWS_AT_ONCE){
    const part=missing.slice(i,i+ROWS_AT_ONCE),res=await api().rows({uids:part});
    const got=new Set(res.items.map(item=>item.uid));
    ingest(res.items.map(item=>({item})),res.updated_at);
    for(const uid of part)if(!got.has(uid)){forget(uid);rosterView.selected.delete(uid);}
  }
  return uids.map(uid=>rosterView.byId.get(uid)).filter(Boolean);
}

/* ---- loading and synchronisation: the same guards as loadRoster() ---- */
async function load({automatic,serial,revision,base,owner,drafts}){
  if(S.unsupported||!api()||rosterState.ready&&!S.active)return null;
  const smart=smartMode(),q=smart?window.EHSRosterSmart.request():conditions();
  const keep=automatic||S.active&&rosterState.ready,offset=smart?0:keep&&automatic?Math.max(0,rosterView.virtualStart-15):0;
  const key=JSON.stringify([q,getTodayDate()]),sent=new Set(smart?[]:rosterView.selected);
  let res;
  try{
    // An explicit reload discards unsaved input, exactly as before; nothing of it may reach the request.
    const ask0=smart?{today:getTodayDate(),...q}:{today:getTodayDate(),...withSelection({...q,offset,limit:PAGE},sent)};
    const stale=S.version!==S.seen;
    res=await api().query({...ask0,...(automatic&&!stale&&S.version?{if_updated_at:S.version}:{}),...(S.facetsFor&&!S.facetsStale?{facets_for:S.facetsFor}:{})});
    if(res.status!=='unchanged'&&!Array.isArray(res.rows))throw Object.assign(new Error('연명부 조회 형식 오류'),{status:400});
  }catch(error){
    // Only a server that does not know this request falls back to the whole-roster path of the core;
    // an overloaded one must not be asked for more.
    if(S.active||error.status!==400)throw error;
    S.unsupported=true;console.warn('연명부 분할 조회 미지원 · 전체 조회 사용',error.status||'');return null;
  }
  if(!rosterReadStillCurrent(serial,revision,base,owner,drafts))return false;
  if(automatic&&(!rosterAutoSyncSafe()||rosterState.revision!==revision||rosterState.serverTimestamp!==base))return false;
  if(res.status==='unchanged'){rosterLastCatchup=Date.now();return true;}
  const focused=automatic?rosterFocusedInput():null;
  const focusUid=focused?.closest('tr')?.dataset.uid,focusField=focused?.dataset.field,focusPart=focused?.dataset.eduPart,focusEduKey=focused?.dataset.eduKey;
  if(focused){focused.blur();if(!rosterAutoSyncSafe()||rosterState.revision!==revision||rosterState.serverTimestamp!==base)return false;}
  activate();
  S.seq++;S.abort?.abort();S.chunkAbort?.abort();S.want=null;
  if(!automatic){S.edits.clear();S.deleted.clear();S.editMark++;rosterView.selected.clear();rosterView.pendingEducationParts.clear();rosterView.virtualHeights.clear();rosterView.virtualOpen.clear();S.version=null;}
  else S.version=S.version===res.updated_at?null:S.version;
  rosterState.hasServerRow=true;rosterState.ready=true;rosterState.serverDataLoaded=true;rosterState.dirty=false;rosterState.autosavePaused=false;rosterState.mergeResync=false;
  todayCacheInvalidation();rosterView.filterEpoch++;
  const scrollers=[...document.querySelectorAll('.table-container,.table-scroll,.table-wrap')].map(el=>[el,el.scrollTop,el.scrollLeft]),x=window.scrollX,y=window.scrollY;
  if(smart){
    newVersion(res.updated_at);takeFacets(res);ingest(res.rows,res.updated_at);S.fullStale=true;S.smartFirst={key:JSON.stringify(q),res};
    paintFacets();$('rosterTotalCount').textContent=String(S.total);announce();
  }else if(offset&&res.matched<=offset+rosterView.pageSize){newVersion(res.updated_at);takeFacets(res);S.fullStale=true;await filter(false);}
  else apply(res,key,offset,!automatic,sent,q);
  if(automatic){
    for(const [el,top,left] of scrollers){el.scrollTop=top;el.scrollLeft=left;}
    window.scrollTo(x,y);
    if(focusUid&&rosterView.byId.has(focusUid)&&!document.querySelector('dialog[open]')){
      const row=[...$('tableBody').rows].find(r=>r.dataset.uid===focusUid);
      const input=focusPart?row?._rosterInputs?.[focusEduKey]?._rosterParts?.[focusPart]:row?._rosterInputs?.[focusField];
      input?.focus({preventScroll:true});
    }
  }
  rosterLastCatchup=Date.now();
  setSaveStatus(`✓ 서버 동기화 완료 · ${new Date().toLocaleTimeString('ko-KR')}`,'success');
  return true;
}
// From here on nothing may use the roster as one array: it is not in the browser.
function activate(){
  if(S.active)return;
  S.active=true;
  Object.defineProperty(rosterView,'records',{configurable:true,get(){throw new Error('분할 조회 중에는 전체 명단을 한꺼번에 사용할 수 없습니다.');},set(){throw new Error('분할 조회 중에는 전체 명단을 한꺼번에 바꿀 수 없습니다.');}});
}

/* ---- saving: only what this screen changed ---- */
function operations(){
  const ops=[],sent=new Map();
  for(const [uid,at] of S.deleted)ops.push({kind:'delete',uid,at});
  for(const [uid,edit] of S.edits){
    if(!changed(uid,edit))continue;
    const item=normalizeRecord(rosterView.byId.get(uid));sent.set(uid,JSON.stringify(item));
    ops.push(edit.kind==='add'?{kind:'add',uid,item}:{kind:'replace',uid,item,at:edit.at});
  }
  return {ops,sent};
}
function validate(ops){
  const items=ops.filter(op=>op.item).map(op=>({item:op.item,no:(rosterView.byIndex.get(op.uid)??S.total)+1})).sort((a,b)=>a.no-b.no);
  validateRecordsForSave(items.map(x=>x.item),index=>items[index].no);
}
// What the server confirmed is no longer unsaved. Input typed while the save was running stays unsaved.
function keep(group,sent,version){
  for(const {uid,kind} of group){
    if(kind==='delete'){S.deleted.delete(uid);continue;}
    const json=sent.get(uid),m=S.meta.get(uid)||{no:(rosterView.byIndex.get(uid)??S.total)+1};
    m.at=version;m.raw=JSON.parse(json);S.meta.set(uid,m);
    const rec=rosterView.byId.get(uid);
    if(!rec||JSON.stringify(normalizeRecord(rec))===json)S.edits.delete(uid);
    else S.edits.set(uid,{kind:'replace',at:version});
  }
}
async function save(){
  const {ops,sent}=operations();
  if(!ops.length){for(const uid of [...S.edits.keys()])if(!changed(uid,S.edits.get(uid)))S.edits.delete(uid);return {updated_at:S.version,merged:false};}
  validate(ops);
  const meta={updatedBy:rosterState.user?.name||'',updatedAt:new Date().toISOString(),educationKeys:EDU_KEYS.slice(),
    expiryRule:'incomplete_and_education_date_plus_2_calendar_months',completeRule:'at_least_8h'};
  setSaveStatus('↻ 서버에 저장 중…');
  const seen=S.seen;let stored=0,res;
  try{res=await api().commit(ops,meta,(group,part)=>{
    stored+=group.length;if(stored<ops.length)setSaveStatus(`↻ 서버에 저장 중… (${stored.toLocaleString('ko-KR')}/${ops.length.toLocaleString('ko-KR')})`);
    keep(group,sent,part.updated_at);
  });}catch(error){
    if(error.partial){
      S.cache.clear();S.editMark++;S.facetsStale=true;
      error.message+=`\n${error.partial.total.toLocaleString('ko-KR')}건 중 ${error.partial.saved.toLocaleString('ko-KR')}건은 저장되었습니다. 나머지는 화면에 남아 있으며, 다시 저장하면 나머지만 저장합니다.`;
    }
    throw error;
  }
  for(const uid of sent.keys()){const m=S.meta.get(uid);if(m){m.at=res.updated_at;if(S.edits.get(uid)?.at)S.edits.get(uid).at=res.updated_at;}}
  // Nobody else saved in between: the rows on screen are current. Otherwise read them again.
  const merged=res.base!==seen&&res.unchanged!==true;
  S.cache.clear();S.editMark++;
  if(S.win&&S.win.version===S.version)S.win.version=res.updated_at;
  if(S.win){S.win.mark=S.editMark;S.win.shape=shape();}
  for(const m of S.meta.values())if(!merged&&m.at===S.version)m.at=res.updated_at;
  S.version=res.updated_at;if(!merged)S.seen=res.updated_at;
  S.total=res.item_count;S.facetsStale=true;
  if(S.refilter||smartMode())setTimeout(()=>void filter(false),0);else if(!merged)setTimeout(()=>void refreshFacets(),0);
  return {updated_at:res.updated_at,merged};
}
// Drop-down values and counts after a save; the rows on screen are already current.
async function refreshFacets(){
  try{const res=await ask({offset:0,limit:0});if(!S.facetsStale||res.updated_at!==S.version)return;takeFacets(res);paintFacets();$('rosterTotalCount').textContent=String(S.total);}
  catch{/* the next search brings them */}
}
const pending=()=>S.deleted.size>0||[...S.edits].some(([uid,e])=>changed(uid,e));

/* ---- screen actions that used the whole array ---- */
async function selectAll(on){
  const q=conditions(),win=S.win;
  if(!on&&!rosterView.selected.size)return;
  $('selectAll').disabled=true;
  try{
    const res=await ask({...q,offset:0,limit:0,want_uids:true});
    if(S.win!==win)return;
    if(res.updated_at!==win.version){S.fullStale=true;await filter(false);return selectAll(on);}
    for(const uid of res.uids){if(on)rosterView.selected.add(uid);else rosterView.selected.delete(uid);}
    rosterView.selectedFilteredCount=on?res.uids.length:0;
  }catch(error){if(error.status!==499)alert('전체 선택에 실패했습니다. '+(error.message||''));}
  finally{
    $('selectAll').disabled=false;
    document.querySelectorAll('#tableBody tr').forEach(row=>{if(row._rosterCheckbox)row._rosterCheckbox.checked=rosterView.selected.has(row.dataset.uid);});
    updateSelectAllCheck();$('rosterSelectedCount').textContent=`선택 ${rosterView.selected.size}명`;
  }
}
function removeSelected(){
  for(const uid of rosterView.selected){
    const edit=S.edits.get(uid);S.edits.delete(uid);
    if(edit?.kind!=='add')S.deleted.set(uid,S.meta.get(uid)?.at||S.seen);
    forget(uid);
  }
  rosterView.selected.clear();rosterView.selectedFilteredCount=0;S.editMark++;S.cache.clear();S.facetsStale=true;S.fullStale=true;
}
async function addRow(rec){
  rosterView.byId.set(rec.uid,rec);rosterView.byIndex.set(rec.uid,S.total);S.edits.set(rec.uid,{kind:'add'});S.total++;S.editMark++;S.cache.clear();
  if(!(await filter(true)))return;
  await showIndex(rosterView.dateSortKey==='__no'&&rosterView.dateSortDirection===-1?0:S.win.length-1);
}
// Every worker in roster order with this screen's unsaved input applied, read in parts of one version.
async function exportRows(selected,progress){
  const mark=new Set(selected);
  for(let attempt=0;attempt<4;attempt++){
    const out=[];let after=-1,version=null,again=false;
    if(mark.size&&mark.size<=ROWS_AT_ONCE){const res=await api().rows({uids:[...mark]});out.push(...res.items);}
    else for(;;){
      const res=await api().rows({after,limit:ROWS_AT_ONCE});
      if(version!==null&&res.updated_at!==version){again=true;break;}
      version=res.updated_at;for(const item of res.items)if(!mark.size||mark.has(item.uid))out.push(item);
      progress?.(out.length);
      if(res.next===null||res.next===undefined)break;after=res.next;
    }
    if(again)continue;
    const rows=out.filter(item=>!S.deleted.has(item.uid)).map(item=>S.edits.has(item.uid)?rosterView.byId.get(item.uid):item);
    for(const [uid,e] of S.edits)if(e.kind==='add'&&(!mark.size||mark.has(uid)))rows.push(rosterView.byId.get(uid));
    return rows;
  }
  throw new Error('다운로드하는 동안 명단이 계속 변경되었습니다. 잠시 후 다시 시도하세요.');
}
async function matchKeys(ids,duplicates=false){
  const numbers=[...new Set(ids.map(i=>i.numberKey).filter(Boolean))],people=[...new Set(ids.map(i=>i.personKey).filter(Boolean))];
  for(let attempt=0;attempt<4;attempt++){
    const rows=new Map();let version=null,dup=null,again=false;
    for(let i=0;i===0||i<Math.max(numbers.length,people.length);i+=ROWS_AT_ONCE){
      const res=await api().match({number_keys:numbers.slice(i,i+ROWS_AT_ONCE),person_keys:people.slice(i,i+ROWS_AT_ONCE),duplicates:duplicates&&i===0});
      if(version!==null&&res.updated_at!==version){again=true;break;}
      version=res.updated_at;if(i===0)dup=res.duplicates;
      for(const row of res.rows)rows.set(row.item.uid,row);
    }
    if(!again)return {version,duplicates:dup||[],rows:[...rows.values()].sort((a,b)=>a.ord-b.ord).map(r=>r.item)};
  }
  throw new Error('비교하는 동안 명단이 계속 변경되었습니다. 잠시 후 다시 시도하세요.');
}
// Another row with the same worker number, or the same name and birth date, anywhere in the roster.
async function sameIdentity(rec,numberOnly=false){
  const id=rosterIdentity(rec);if(numberOnly)id.personKey='';
  if(!id.numberKey&&!id.personKey)return false;
  const hit=other=>{const o=rosterIdentity(other);return Boolean(id.numberKey&&o.numberKey===id.numberKey||id.personKey&&o.personKey===id.personKey);};
  for(const uid of S.edits.keys())if(uid!==rec.uid&&rosterView.byId.has(uid)&&hit(rosterView.byId.get(uid)))return true;
  const {rows}=await matchKeys([id]);
  return rows.some(item=>item.uid!==rec.uid&&!S.deleted.has(item.uid)&&!S.edits.has(item.uid)&&hit(normalizeRecord(item)));
}
// An upload is compared with the workers it can match; mergeRosterImport() then runs unchanged on them.
async function importBase(uploaded){
  if(pending()&&!(await saveRoster(false)))throw new Error('저장되지 않은 변경사항을 먼저 저장한 뒤 다시 업로드하세요.');
  const base=await matchKeys(uploaded.map(r=>rosterIdentity(normalizeRecord(r))),true);
  return {version:base.version,raw:base.rows,records:base.rows.map(normalizeRecord),existingDuplicates:base.duplicates};
}
function importChanges(base,records){
  const kept=new Map(base.records.map(r=>[r.uid,JSON.stringify(r)]));
  return records.filter(r=>JSON.stringify(normalizeRecord(r))!==kept.get(r.uid)).map(normalizeRecord);
}
function applyImport(base,changes){
  const raw=new Map(base.raw.map(item=>[item.uid,item]));
  rosterView.selected.clear();rosterView.pendingEducationParts.clear();
  for(const rec of changes){
    if(raw.has(rec.uid))S.meta.set(rec.uid,{no:S.meta.get(rec.uid)?.no,at:base.version,raw:raw.get(rec.uid)});
    rosterView.byId.set(rec.uid,rec);rosterView.cache.delete(rec.uid);rosterView.searchIndex.delete(rec.uid);
    S.edits.set(rec.uid,raw.has(rec.uid)?{kind:'replace',at:base.version}:{kind:'add'});
  }
  S.editMark++;S.cache.clear();S.fullStale=true;S.refilter=true;S.facetsStale=true;
}
function reset(){
  S.seq++;S.abort?.abort();S.chunkAbort?.abort();S.want=null;S.win=null;S.facets=null;S.facetsFor='';S.version=S.seen=null;S.fullStale=true;S.smartFirst=null;
  S.cache.clear();S.edits.clear();S.deleted.clear();S.meta.clear();S.pinned.clear();
  if(S.active){rosterView.byId.clear();rosterView.byIndex.clear();rosterView.cache.clear();rosterView.searchIndex.clear();rosterView.filtered=[];}
}
document.addEventListener('she:session-reset',reset);

window.EHSRosterPaged=Object.freeze({
  get active(){return S.active;},get total(){return S.total;},get version(){return S.version;},get facets(){return S.facets;},get facetsStale(){return S.facetsStale;},get win(){return S.win;},
  get loaded(){return rosterView.byId.size;},pending,
  touch,filter,paintFacets,ensure,showIndex,rowsOf,load,save,selectAll,removeSelected,addRow,exportRows,sameIdentity,importBase,importChanges,applyImport,
  // quick view
  ask:(q,signal)=>{const first=S.smartFirst;S.smartFirst=null;return first&&first.key===JSON.stringify(q)&&first.res.updated_at===S.version&&!S.edits.size&&!S.deleted.size?Promise.resolve(first.res):ask(q,signal);},
  take:res=>{newVersion(res.updated_at);takeFacets(res);ingest(res.rows,res.updated_at);prune();},
  openFull:()=>{if(S.fullStale)return filter(false);paint();return Promise.resolve(true);},
  pin:(uid,on)=>{if(on)S.pinned.add(uid);else S.pinned.delete(uid);},
  withSelection,countSelection
});
})();

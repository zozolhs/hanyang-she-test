
/* HANYANG ENG SHE V24 Index Master | Edge gateway is the server access gate */
(() => {
'use strict';
const CFG={size:35};
let firstRiskEntry=true;
const state={current:null,authorized:false,view:'search',pagination:null,listObserver:null,maintenance:false};
let riskRefreshBusy=false, lastRiskRefreshAt=0;
let indexNavReady=false, indexNavRestoring=false, indexNavLastRoute='';
const mobileHistoryMode=()=>window.matchMedia('(max-width:767px)').matches;
// The EHS main screen lives only in index.html; this page never draws its own copy.
const goMain=()=>location.replace('./index.html');
// Set by the menu that opened this page (a navigation hint only, never an access-control flag).
let openedFromMenu=false;
try{
 if(mobileHistoryMode()){
  openedFromMenu=sessionStorage.getItem('she_nav_from_portal')==='risk.html';
  sessionStorage.removeItem('she_nav_from_portal');
 }
}catch(_){}
function indexRouteSnapshot(){
 return {view:state.view,category:currentCategory,subtab:workplaceSubtab,
         doc:selectedDocumentId||null,query:currentSearchQuery||'',
         modalItem:!$('itemDetailModal')?.classList.contains('hidden') ? currentEditingItemId : null};
}
function indexRouteKey(route){
 return JSON.stringify({view:route.view,category:route.category,subtab:route.subtab,doc:route.doc,
                        modalItem:route.modalItem||null});
}
function recordIndexView(){
 if(!indexNavReady || indexNavRestoring || !state.authorized)return;
 const route=indexRouteSnapshot(), signature=indexRouteKey(route);
 if(signature===indexNavLastRoute){
   // Search wording is not a separate screen; replace the current snapshot.
   if(history.state?.hySheIndex==='view')history.replaceState({hySheIndex:'view',route},'',location.href);
   return;
 }
 indexNavLastRoute=signature;
 history.pushState({hySheIndex:'view',route},'',location.href);
}
function restoreIndexView(route){
 if(!state.authorized)return;
 const r=route||{};
 // Entries saved by the version that still had a main screen here use view 'portal'.
 if(r.view!=='search'||!canSafetyView()){goMain();return;}
 indexNavRestoring=true;
 try{
  currentCategory=typeof r.category==='string'?r.category:'전체';
  workplaceSubtab='onepage';
  selectedDocumentId=r.category==='작업장 평가'?null:(r.doc||null);
  currentSearchQuery=r.query||'';
  const input=$('searchInput');
  if(input)input.value=currentSearchQuery;
  $('clearSearchBtn')?.classList.toggle('hidden',!currentSearchQuery);
  if(typeof updateCategoryTabStyles==='function')updateCategoryTabStyles();
  window.sheV32?.ensureRiskLoaded();if(typeof renderAll==='function')renderAll();
  $('itemDetailModal')?.classList.add('hidden');
  currentEditingItemId=null;
  if(r.modalItem && typeof openItemDetailModal==='function')
    openItemDetailModal(r.modalItem);
  reconcileHeader();
  window.scrollTo(0,0);
 }finally{
  indexNavRestoring=false;
  indexNavLastRoute=indexRouteKey(indexRouteSnapshot());
 }
}
function closeDetailFromUI(){
 if(!indexNavReady || indexNavRestoring)return false;
 if(history.state?.hySheIndex==='view' && history.state.route?.modalItem){
   history.back();return true;
 }
 return false;
}
function initializeIndexHistory(){
 if(indexNavReady || !mobileHistoryMode() || !state.authorized)return;
 indexNavReady=true;
 const current=history.state;
 if(current?.hySheIndex==='view' && current.route){
   indexNavLastRoute=indexRouteKey(current.route);
   // On browser reload, restore the displayed view without requesting new business data.
   restoreIndexView(current.route);
 }else{
   const route=indexRouteSnapshot();
   // Opened from a menu: Back simply returns to that menu. Opened directly: one Back goes to the main screen.
   if(openedFromMenu)history.replaceState({hySheIndex:'view',route},'',location.href);
   else{
    history.replaceState({hySheIndex:'exit-guard'},'',location.href);
    history.pushState({hySheIndex:'view',route},'',location.href);
   }
   indexNavLastRoute=indexRouteKey(route);
 }
 window.addEventListener('popstate',event=>{
  if(!indexNavReady)return;
  if(event.state?.hySheIndex==='view'){
    restoreIndexView(event.state.route);return;
  }
  if(event.state?.hySheIndex==='exit-guard')goMain();
 });
}
const $=id=>document.getElementById(id);
const safeStr=s=>String(s==null?'':s);
const esc=s=>safeStr(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hasAccess=module=>state.authorized&&window.SHESEC.permit(state.current,module);
const canSafetyView=()=>hasAccess('safety');
const canEditSafety=()=>state.authorized&&window.SHESEC.canWrite(state.current,'safety');
function showGate(message){
 window.SHEWorkspace?.clear();
 state.authorized=false;state.current=null;
 document.body.classList.add('she-locked');
 $('sheAuthOverlay')?.removeAttribute('data-ehs-entry-pending');$('sheAuthOverlay')?.classList.remove('hidden');$('sheMaintenanceOverlay')?.classList.add('hidden');
 if($('sheAuthMessage'))$('sheAuthMessage').textContent=message||'아이디와 비밀번호로 로그인하세요.';
 reconcileHeader();
}
function showMaintenance(){
 window.SHEWorkspace?.clear();
 state.authorized=false;
 document.body.classList.add('she-locked');
 $('sheAuthOverlay')?.classList.add('hidden');$('sheMaintenanceOverlay')?.classList.remove('hidden');
}
function reconcileHeader(){
 if($('sheRiskRefreshBtn'))$('sheRiskRefreshBtn').style.display=state.authorized&&state.view==='search'&&canSafetyView()?'inline-flex':'none';
 const edit=$('toggleEditModeBtn');if(edit)edit.style.display=canEditSafety()?'inline-flex':'none';
 const manual=$('adminManualAddItemBtn');if(manual)manual.style.display=canEditSafety()?'inline-flex':'none';
 // Both the legacy header and module cards now use the verified V24 identity.
 if (typeof updateCurrentUserHeader === 'function') updateCurrentUserHeader();
}
function showRiskView(){
 if(!state.authorized)return;
 window.sheV32?.ensureRiskLoaded();
 reconcileHeader();
 recordIndexView();
}
let authTransition=0;
let endedNotice=new URLSearchParams(location.search).get('session_ended')==='1';
async function checkAccess(force=true){
 const generation=authTransition;
 const res=await window.SHESEC.guard('safety_view',force);
 if(generation!==authTransition)return false;
 if(!res.ok){
   if(res.reason==='maintenance'){showMaintenance();return false;}
   if(endedNotice&&res.reason==='login'){endedNotice=false;showGate('이전 로그인 세션이 종료되었습니다. 다시 로그인하세요. 다른 기기가 접속 중이면 중복 접속 확인창이 표시됩니다.');return false;}
   showGate(res.reason==='not-approved'?'서버관리자 승인을 기다리는 계정입니다.':
     res.reason==='login'?'아이디로 로그인해야 합니다.':'접속 권한이 없습니다.');return false;
 }
 state.current=res.profile;state.authorized=true;state.maintenance=!!res.profile.maintenance;
 // Signed in without 위험성평가 permission: the main screen shows what this account can open.
 if(!canSafetyView()){goMain();return false;}
 window.SHEWorkspace?.apply(res.profile);
 $('sheAuthOverlay')?.classList.add('hidden');$('sheMaintenanceOverlay')?.classList.add('hidden');
 document.body.classList.remove('she-locked');
 try {if(typeof currentLoggedInUser!=='undefined') currentLoggedInUser={
   id:res.profile.id,name:res.profile.name,allowed:true,
   isAdmin:window.SHESEC.canWrite(res.profile,'safety'),
   role:res.profile.role,status:'approved',
   birth:'',dept:res.profile.department||'',permissions:res.profile.permissions};}
 catch(_){ }
 showRiskView();
 initializeIndexHistory();
 if(firstRiskEntry){firstRiskEntry=false;if(state.view==='search'&&canSafetyView()&&typeof renderAll==='function')renderAll();}
 return true;
}
async function onAuthSubmit(e){
 e.preventDefault();
 if($('sheGateSubmit').disabled)return;
 authTransition++;endedNotice=false;
 const mode=$('sheGateMode').value,loginId=$('sheGateName').value.trim(),
       password=$('sheGateBirth').value,
       displayName=$('sheGatePin').value.trim(),department=$('sheGateDept').value.trim();
 const submit=$('sheGateSubmit');submit.disabled=true;
 try{
  if(!/^[a-z0-9][a-z0-9._-]{3,31}$/.test(loginId))
    throw Error('아이디는 영문 소문자·숫자로 시작하는 4~32자리여야 합니다.');
  if([...password].length<6||[...password].length>128)
    throw Error('비밀번호는 6자리 이상이어야 합니다.');
  if(mode==='register'){
    if(!displayName)throw Error('회원가입 신청에는 성명이 필요합니다.');
    const result=await window.SHESEC.register(loginId,password,displayName,department);
    $('sheGateMode').value='login';
    $('sheGateMode').dispatchEvent(new Event('change'));
    $('sheAuthMessage').textContent=(result.message||'가입 신청이 접수되었습니다.')+' 승인 완료 후 이 화면에서 로그인하세요. 별도 대기시간은 없습니다.';
    return;
  }
  const p=await window.SHESEC.login(loginId,password);
  if(p.status!=='approved')throw Error('가입 승인 대기 또는 차단 상태입니다.');
  if(!await checkAccess(true)&&!state.maintenance&&$('sheAuthOverlay')&&!$('sheAuthOverlay').classList.contains('hidden')){
    $('sheAuthMessage').textContent='로그인 정보는 확인됐으나 서버 권한 확인에 실패했습니다. 네트워크 상태를 확인하고 다시 로그인하세요.';
  }
 }catch(err){$('sheAuthMessage').textContent=err.message||'로그인 오류';}
 finally{submit.disabled=false;$('sheGateBirth').value='';}
}
function initLoginForm(){
 const name=$('sheGateName'),pwd=$('sheGateBirth'),person=$('sheGatePin');
 if(!name||!pwd||!person)return;
 name.type='text';name.placeholder='고유 아이디';name.autocomplete='username';name.autocapitalize='none';name.spellcheck=false;
 name.minLength=4;name.maxLength=32;name.pattern='[a-z0-9][a-z0-9._-]{3,31}';
 pwd.type='password';pwd.placeholder='비밀번호 (최소 6자리)';pwd.required=true;
 pwd.minLength=6;pwd.maxLength=128;pwd.removeAttribute('pattern');pwd.autocomplete='current-password';
 person.type='text';person.placeholder='가입 신청자 성명';person.maxLength=100;
 person.removeAttribute('pattern');person.removeAttribute('inputmode');
 name.closest('label').firstChild.textContent='아이디 ';
 pwd.closest('label').firstChild.textContent='비밀번호 ';
 person.closest('label').firstChild.textContent='성명 (가입 신청 전용) ';
 const setMode=()=>{
  const reg=$('sheGateMode').value==='register';
  person.closest('label').hidden=!reg;person.required=reg;
  $('sheGateDeptWrap').hidden=!reg;
  $('sheGateSubmit').textContent=reg?'가입 승인 신청':'로그인';
  pwd.autocomplete=reg?'new-password':'current-password';
 };
 $('sheGateMode').addEventListener('change',setMode);setMode();
 $('sheGateForm').addEventListener('submit',onAuthSubmit);
}
async function refreshSafetyReadOnly(){
 if(!state.authorized||state.view!=='search'||!canSafetyView()||riskRefreshBusy)return;
 const status=$('sheSafetySyncStatus');
 if(Date.now()-lastRiskRefreshAt<10000){if(status)status.textContent='최근 새로고침 완료 · 잠시 후 다시 시도해 주세요.';return;}
 const button=$('sheRiskRefreshBtn');riskRefreshBusy=true;
 if(button){button.disabled=true;button.textContent='불러오는 중';}
 try{
  if(!await checkAccess(true))return;
  if(typeof window.sheV32?.reloadSafetyDataReadOnly!=='function')throw Error('자료 새로고침을 사용할 수 없습니다.');
  const count=await window.sheV32.reloadSafetyDataReadOnly();
  lastRiskRefreshAt=Date.now();
  if(status){status.textContent='서버 자료 새로고침 완료 ('+count.toLocaleString('ko-KR')+'건)';status.style.color='#15803d';}
 }catch(err){
  if(status){status.textContent=err?.message||'자료 조회에 실패했습니다.';status.style.color='#b91c1c';}
 }finally{
  riskRefreshBusy=false;
  if(button){button.disabled=false;button.textContent='자료 새로고침';}
 }
}
  const {numberFrom,fieldsOf,select:selectRiskItems}=window.EHSRiskSearch;
  function createRiskCard(item, idx) {
    const f = fieldsOf(item);
    const sourceParts = riskSourceParts(item);
    let correctNo = f.no;
    if (!riskHasSourceSerial(item) && window.sheV32?.lookupSerial) {
      try {
        const n = window.sheV32.lookupSerial(f.doc, numberFrom(f.row), f.title, f.measure, f.no);
        if (n !== null && n !== undefined && String(n).trim() !== '') correctNo = String(n);
      } catch (e) {console.warn(e);}
    }
    const numberLabel = riskOriginalNumberLabel(item, correctNo);
    const card = document.createElement('article');
    card.className = 'she-risk-card bg-white rounded-xl border border-slate-200/90 item-card-accent p-5 sm:p-6 shadow-sm hover:shadow-md hover:border-blue-300 transition cursor-pointer';
    card.tabIndex = 0;
    card.setAttribute('role','button');
    card.dataset.itemId = safeStr(f.id);
    card.innerHTML = `
      <div class="she-risk-top"><h4>${esc(f.title || '작업명 미기재')}</h4><span>${idx+1}번째 결과 · 원본 ${esc(numberLabel)}</span></div>
      <div class="she-risk-badges">
        <span class="she-badge she-badge-blue">${esc(f.eval || '위험성평가')}</span>
        <span class="she-badge she-badge-slate">기인물 · ${esc(f.cause)}</span>
        <span class="she-badge she-badge-red">위험요인 · ${esc(f.hazard)}</span>
        ${sourceParts ? `<span class="she-badge she-badge-slate">조치자 · ${esc(sourceParts.actionBy || '미기재')}</span><span class="she-badge she-badge-slate">확인자 · ${esc(sourceParts.checkedBy || '미기재')}</span>` : ''}
        ${f.rev ? `<span class="she-badge she-badge-green">${esc(f.rev)} · ${esc(f.approved)}</span>` : ''}
      </div>
      <div class="she-measure"><strong>원본 안전대책</strong><p>${esc(riskDisplayedMeasure(item) ?? f.measure)}</p></div>
      ${f.image && /^(data:image\/|https:\/\/)/.test(f.image)
        ? `<div class="she-image-row"><img loading="lazy" src="${esc(f.image)}" alt="첨부 원본 이미지"><span>${esc(f.imageName || '첨부 원본 이미지')} · 상세보기에서 확대 가능</span></div>` : ''}
      <div class="she-risk-meta"><span>원본 ${esc(f.doc)} · 항목 ${esc(numberLabel)} · 페이지 ${esc(f.page)} · 원본행 ${esc(f.row)}</span><b>원본 위치 및 상세보기 →</b></div>`;
    const open = () => {
      if (!canSafetyView()) return;
      if (typeof openItemDetailModal === 'function') {
        openItemDetailModal(item.id);
        window.sheV32?.enhanceDetailModal?.();
      }
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e)=>{ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    card.querySelector('.she-image-row img')?.addEventListener('click', e => {
      e.stopPropagation();
      if (typeof openOriginalImageViewer === 'function') openOriginalImageViewer(item.id, e);
    });
    return card;
  }
  function finishPage() {
    const p = state.pagination;
    if (!p || !p.list || !p.container.isConnected || state.view !== 'search') return;
    const count = Math.min(CFG.size, p.list.length - p.index);
    if (count <= 0) return;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < count; i++) fragment.append(createRiskCard(p.list[p.index+i], p.index+i));
    p.index += count;
    p.container.append(fragment);
    const button = $('sheLoadMore');
    const label = $('shePaginationCount');
    if (label) label.textContent = `${p.index.toLocaleString()} / ${p.list.length.toLocaleString()}건 표시`;
    if (button) {
      button.hidden = p.index >= p.list.length;
      button.textContent = `다음 ${Math.min(CFG.size,p.list.length-p.index)}건 더 보기`;
    }
    if (p.index >= p.list.length && state.listObserver) state.listObserver.disconnect();
  }
  function startPagination(items, container) {
    if (state.listObserver) { state.listObserver.disconnect(); state.listObserver=null; }
    container.replaceChildren();
    state.pagination = {list:items,container,index:0};
    let bar = $('shePaginationBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'shePaginationBar';
      bar.innerHTML = '<span id="shePaginationCount"></span><button type="button" id="sheLoadMore">다음 35건 더 보기</button>';
      container.insertAdjacentElement('afterend',bar);
    }
    bar.hidden = items.length === 0;
    $('sheLoadMore').onclick = finishPage;
    finishPage();
    if ('IntersectionObserver' in window && items.length > CFG.size) {
      state.listObserver = new IntersectionObserver(entries => {
        if (entries.some(e=>e.isIntersecting)) finishPage();
      },{rootMargin:'170px'});
      state.listObserver.observe($('sheLoadMore'));
    }
  }
  // Detailed search within the current result.
  let safetyDetailQuery = '';
  let safetyDetailScope = '';
  let safetyDetailTimer = null;
  function ensureSafetyDetailSearch(container) {
    const scope = [currentCategory, selectedDocumentId || 'ALL', currentSearchQuery || ''].join('\\u001f');
    if (scope !== safetyDetailScope) {
      safetyDetailScope = scope;
      safetyDetailQuery = '';
      const existing = $('sheSafetyDetailInput');
      if (existing) existing.value = '';
    }
    let panel = $('sheSafetyDetailPanel');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'sheSafetyDetailPanel';
      panel.setAttribute('aria-label', '위험성평가 상세 검색');
      panel.style.cssText = 'background:#fff;border:1px solid #bfdbfe;border-radius:12px;padding:14px 16px;margin:0 0 16px;box-shadow:0 2px 5px rgba(15,23,42,.04)';
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px';
      const label = document.createElement('label');
      label.htmlFor = 'sheSafetyDetailInput';
      label.textContent = '상세 검색 · 현재 평가 결과 내 재검색';
      label.style.cssText = 'font-size:14px;font-weight:800;color:#1e3a8a';
      const count = document.createElement('span');
      count.id = 'sheSafetyDetailCount';
      count.style.cssText = 'font-size:12px;color:#64748b';
      head.append(label, count);
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
      const input = document.createElement('input');
      input.id = 'sheSafetyDetailInput';
      input.type = 'text';
      input.autocomplete = 'off';
      input.placeholder = '안전대책 / 위험요인 / 기인물 / 원본번호 / 문서명';
      input.setAttribute('aria-label','상세 검색어: 작업명, 안전대책, 위험요인, 기인물, 원본번호, 문서명');
      input.style.cssText = 'flex:1 1 260px;min-width:0;padding:11px 13px;border:1px solid #cbd5e1;border-radius:9px;font-size:14px;outline-offset:2px';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.id = 'sheSafetyDetailClear';
      clear.textContent = '초기화';
      clear.style.cssText = 'padding:9px 15px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:9px;color:#1d4ed8;font-size:13px;font-weight:750';
      clear.addEventListener('click', () => {
        clearTimeout(safetyDetailTimer);
        input.value = '';
        safetyDetailQuery = '';
        fastRenderItemCards();
        input.focus();
      });
      input.addEventListener('input', () => {
        clearTimeout(safetyDetailTimer);
        safetyDetailTimer = setTimeout(() => {
          safetyDetailQuery = input.value.trim().toLocaleLowerCase('ko');
          fastRenderItemCards();
        }, 180);
      });
      row.append(input, clear);
      panel.append(head,row);
    }
    if (panel.parentElement !== container.parentElement || panel.nextElementSibling !== container) {
      container.parentElement.insertBefore(panel,container);
    }
    return panel;
  }
  // Search result identity is owned by risk-search.js.
  function fastRenderItemCards() {
    const container = $('itemCardsContainer');
    if (!container) return;
    ensureSafetyDetailSearch(container);
    if (!window.sheV32?.isRiskDataReady?.()){
      const phase=window.sheV32?.getRiskLoadPhase?.();
      container.innerHTML='<div class="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-600">' +
        (phase==='error'
          ? '서버에서 세부 평가항목을 확인하지 못했습니다. 기존 자료는 보존되며, 자료 새로고침으로 재시도하세요.'
          : '서버 문서 목록을 확인했습니다. 세부 평가항목을 검증하여 불러오는 중입니다. 자료가 삭제된 것은 아닙니다.') +
        '</div>';
      const resultCount=$('sheSafetyDetailCount');
      if(resultCount) resultCount.textContent=phase==='error'?'자료 검증 실패':'세부 자료 불러오는 중';
      return;
    }
    const {query,detailQuery,list,duplicatesHidden,primaryMatchCount}=selectRiskItems({
      riskItemsData,currentSearchQuery,safetyDetailQuery,currentCategory,selectedDocumentId,currentItemSortField,currentItemSortOrder
    });
    const countEl = $('sheSafetyDetailCount');
    if (countEl) countEl.textContent = detailQuery
      ? '상세 검색 ' + list.length.toLocaleString() + '건 / 전체 ' + primaryMatchCount.toLocaleString() + '건'
      : '현재 결과 ' + primaryMatchCount.toLocaleString() + '건';
    if (duplicatesHidden) console.warn('[EHS SAFETY] 화면 중복 레코드 ' + duplicatesHidden + '건 제외 (서버 데이터 변경 없음)');
    const title = $('selectedDocTitle'), sub = $('selectedDocSubtitle'), edit=$('editSelectedDocBtn');
    if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH') {
      const doc=(Array.isArray(documentsData)?documentsData:[]).find(d=>d.id===selectedDocumentId);
      if (title) title.textContent = doc?.title || '선택 위험성평가';
      if (sub) sub.textContent = `${doc?.areaTag||''} · ${doc?.evalType||''} · 검색 결과 ${list.length.toLocaleString()}건 · ${doc?.revNo||''} (${doc?.revDate||''})`;
      if (edit) edit.classList.toggle('hidden', !canEditSafety());
    } else {
      if (title) title.textContent = query ? `'${currentSearchQuery}' 검색 결과` : '전체 위험성평가 등록 항목';
      if (sub) sub.textContent = `관련 위험성평가 항목 ${list.length.toLocaleString()}건`;
      if (edit) edit.classList.add('hidden');
    }
    if (!list.length) {
      state.pagination=null;
      container.innerHTML='<div class="she-empty-items">검색 조건에 일치하는 위험성평가 항목이 없습니다.</div>';
      if ($('shePaginationBar')) $('shePaginationBar').hidden=true;
      return;
    }
    startPagination(list,container);
  }

let ehsRiskDeletionBusy=false;
function ehsAskDocumentRemoval(doc,totalCount) {
 return new Promise(resolve => {
  const prev=document.getElementById('ehsRiskDeleteConfirm');
  if(prev)prev.remove();
  const root=document.createElement('div');
  root.id='ehsRiskDeleteConfirm';
  root.setAttribute('role','presentation');
  root.style.cssText='position:fixed;inset:0;z-index:120000;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:18px';
  const panel=document.createElement('div');
  panel.setAttribute('role','alertdialog');
  panel.setAttribute('aria-modal','true');
  panel.setAttribute('aria-labelledby','ehsDeleteWarningHeading');
  panel.style.cssText='width:100%;max-width:520px;max-height:88vh;overflow:auto;background:white;border-radius:16px;padding:24px;box-shadow:0 22px 70px rgba(0,0,0,.35);font-family:inherit';
  const heading=document.createElement('h2');
  heading.id='ehsDeleteWarningHeading';
  const estimated=Math.max(0,Number(doc.displayCount)||0);
  const isLarge=totalCount>=100 && estimated>totalCount*0.2;
  heading.textContent=isLarge?'⚠️ 자료 대량 감소가 감지되었습니다. 저장을 차단할까요?':'⚠️ 문서 삭제로 자료가 감소합니다. 저장을 차단할까요?';
  heading.style.cssText='font-size:19px;font-weight:850;color:#991b1b;line-height:1.5;margin:0 0 14px';
  const summary=document.createElement('p');
  summary.textContent='삭제 대상: '+doc.title+' ('+estimated.toLocaleString('ko-KR')+'건 예상)\n문서 ID: '+doc.id+'\n서버 전체: '+totalCount.toLocaleString('ko-KR')+'건\n선택한 문서와 관련 평가 항목만 삭제됩니다. 다른 문서는 유지됩니다.';
  summary.style.cssText='white-space:pre-line;font-size:14px;color:#334155;line-height:1.8;margin:0 0 14px';
  const help=document.createElement('p');
  help.textContent='예를 누르면 아무것도 삭제하지 않습니다. 아니오를 누르면 선택한 문서만 서버에서 삭제합니다. 삭제 이전 상태는 관리자 복구 이력에 보관됩니다.';
  help.style.cssText='font-size:12px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;line-height:1.6;margin:0 0 20px';
  const buttons=document.createElement('div');
  buttons.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px';
  const yes=document.createElement('button');
  yes.type='button';yes.textContent='예, 저장 차단';
  yes.style.cssText='background:#1d4ed8;color:white;border:0;border-radius:9px;padding:11px 16px;font-weight:800;font-size:14px;cursor:pointer';
  const no=document.createElement('button');
  no.type='button';no.textContent='아니오, 삭제 진행';
  no.style.cssText='background:#fff;color:#b91c1c;border:1px solid #ef4444;border-radius:9px;padding:11px 16px;font-weight:800;font-size:14px;cursor:pointer';
  const finish=answer => {
   document.removeEventListener('keydown',handleKey,true);
   root.remove();
   resolve(answer);
  };
  const handleKey=e=>{if(e.key==='Escape'){e.preventDefault();finish(false);}};
  yes.addEventListener('click',()=>finish(false));
  no.addEventListener('click',()=>finish(true));
  root.addEventListener('click',e=>{if(e.target===root)finish(false);});
  buttons.append(yes,no);panel.append(heading,summary,help,buttons);root.append(panel);
  document.body.append(root);
  document.addEventListener('keydown',handleKey,true);
  yes.focus();
 });
}
async function ehsDeleteRiskDocument(docId,expectedTitle) {
 if(!canEditSafety())return alert('SAFETY 문서 삭제 권한이 없습니다.');
 if(ehsRiskDeletionBusy)return alert('이미 문서 삭제 작업을 진행 중입니다.');
 if(!window.SHESEC?.deleteSafetyDocument)
  return alert('최신 문서 삭제 기능이 없습니다. Ctrl+Shift+R로 새로고침 후 다시 실행하세요.');
 ehsRiskDeletionBusy=true;
 const status=document.getElementById('sheSafetySyncStatus');
 try {
  // Do not delete on a stale, unsaved editor state.
  if(typeof window.sheV32?.reloadSafetyDataReadOnly==='function') {
   try {await window.sheV32.reloadSafetyDataReadOnly();}
   catch(e){throw new Error('저장 중이거나 아직 반영되지 않은 변경사항이 있습니다. 자동저장 완료 후 새로고침하고 다시 시도하세요. ('+e.message+')');}
  }
  const {data:meta,error}=await window.SHESEC.client.from('hanyang_safety_store')
   .select('id,documents,items,updated_at').eq('id','main_v10_meta').maybeSingle();
  if(error||!meta||!Array.isArray(meta.documents))
   throw new Error('서버 문서 목록을 확인할 수 없습니다.');
  const doc=meta.documents.find(d=>d&&d.id===docId);
  if(!doc||doc.title!==expectedTitle)
   throw new Error('삭제 대상 문서가 바뀌었습니다. 새로고침하고 다시 선택하세요.');
  const total=Number(meta.items?.[0]?.totalItems||0);
  const allow=await ehsAskDocumentRemoval(doc,total);
  if(!allow) {
   if(status){status.textContent='✅ 삭제 차단 · 서버 자료 유지';status.style.color='#15803d';}
   return;
  }
  if(status){status.textContent='선택한 문서를 서버에서 삭제 중...';status.style.color='#92400e';}
  const deleted=await window.SHESEC.deleteSafetyDocument(docId,doc.title);
  if(typeof window.closeDocumentEditModal==='function')window.closeDocumentEditModal();
  if(typeof window.switchToDocumentGrid==='function')window.switchToDocumentGrid();
  try {
   if(typeof window.sheV32?.reloadSafetyDataReadOnly==='function')
    await window.sheV32.reloadSafetyDataReadOnly();
   else throw new Error('새로고침 함수 미지원');
  }catch(err){
   alert('서버 삭제가 완료됐습니다. 화면을 최신 상태로 다시 불러옵니다. ('+deleted.deleted_items+'건 삭제)');
   location.reload();
   return;
  }
  if(status){
   status.textContent='✅ 문서 삭제 완료 · '+Number(deleted.total_items).toLocaleString('ko-KR')+'건 유지';
   status.style.color='#15803d';
  }
  alert('서버 문서 삭제가 완료됐습니다.\n'+doc.title+'\n삭제 항목 '+Number(deleted.deleted_items).toLocaleString('ko-KR')+'건 · 남은 항목 '+Number(deleted.total_items).toLocaleString('ko-KR')+'건');
 }catch(err){
  if(status){status.textContent='❌ 문서 삭제 미완료 · 서버 자료 확인 필요';status.style.color='#b91c1c';}
  alert('문서 삭제 실패: '+(err?.message||'알 수 없는 오류')+'\n저장된 자료를 다시 확인하세요.');
 }finally{ehsRiskDeletionBusy=false;}
}
window.EHSDeleteRiskDoc=ehsDeleteRiskDocument;

function bindLegacy(){
 // risk-core.js renders the page; these entry points replace its permission checks with server roles.
 window.renderItemCards=fastRenderItemCards;
 window.isServerAdmin=()=>canEditSafety();
 window.requireServerAdmin=()=>canEditSafety()|| (alert('SAFETY 수정 권한이 없습니다.'),false);
 const originalOpenAdmin=window.openAdminModal;
 window.openAdminModal=function(tab){
  if(!canEditSafety())return alert('SAFETY 수정 권한이 없습니다.');
  return originalOpenAdmin?.call(this,tab);
 };
 // 수정 기능은 기존 위험성평가 로직을 유지하되 서버 RLS로 쓰기 제한.
 for(const name of ['saveItemEdit','saveDocumentModalForm','deleteCurrentItem',
  'handleManualAddItem','handleImageFilesUpload']){
  const original=window[name];if(typeof original!=='function')continue;
  window[name]=function(...args){if(!canEditSafety())return alert('SAFETY 수정 권한이 없습니다.');
    const result=original.apply(this,args);document.dispatchEvent(new Event('she:risk-data-changed'));return result;};
 }
}
function attachEvents(){
$('sheRiskRefreshBtn')?.addEventListener('click',refreshSafetyReadOnly);
 $('sheRefreshAccess')?.addEventListener('click',()=>checkAccess(true));
 document.addEventListener('she:permission-hint',()=>{if(state.authorized)void checkAccess(true);});
 let safetySyncPending=false,safetySyncTimer=null,safetySyncRunning=false,safetyLastCheck=0;
 function queueSafetySync(delay=850){
   safetySyncPending=true;
   if(safetySyncTimer||safetySyncRunning||document.hidden||state.view!=='search')return;
   safetySyncTimer=setTimeout(async()=>{
     safetySyncTimer=null;
     if(document.hidden||!state.authorized||state.view!=='search'||!canSafetyView())return;
     if(riskRefreshBusy){queueSafetySync(3000);return;}
     safetySyncRunning=true;safetySyncPending=false;
     try{
       const changed=await window.sheV32?.checkSafetyRemoteVersion?.();
       if(changed===null||changed===undefined){safetySyncPending=true;return;}
       safetyLastCheck=Date.now();
       if(!changed)return;
       const status=$('sheSafetySyncStatus');
       if(canEditSafety()){
         if(status){status.textContent='서버 자료 변경 감지 · 작업 저장 후 자료 새로고침';status.style.color='#9a3412';}
         return;
       }
       const visibleDialog=[...document.querySelectorAll('[id$="Modal"],[role="dialog"],dialog[open]')].some(el=>!el.hidden&&!el.classList.contains('hidden')&&el.getClientRects().length);
       if(visibleDialog||Date.now()-lastRiskRefreshAt<10000){safetySyncPending=true;return;}
       if(state.authorized&&state.view==='search'&&!canEditSafety())await refreshSafetyReadOnly();
     }catch(error){console.warn('안전 자료 변경 확인 실패',error);safetyLastCheck=Date.now();}
     finally{safetySyncRunning=false;if(safetySyncPending)queueSafetySync(5000);}
   },delay);
 }
 document.addEventListener('she:sync-change',e=>{if(e.detail?.keys?.includes('safety'))queueSafetySync();});
 setInterval(()=>{if(!document.hidden&&state.authorized&&state.view==='search'&&canSafetyView()&&
   Date.now()-safetyLastCheck>=(window.SHESEC?.syncReady?180000:60000))queueSafetySync();},45000);
 window.addEventListener('focus',()=>{if(state.authorized&&window.SHESEC?.routineCheckDue?.()!==false)checkAccess(true);});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.authorized)checkAccess(true);});
}
async function init(){
 document.body.classList.add('she-locked');
 initLoginForm();bindLegacy();attachEvents();reconcileHeader();
 await checkAccess(true);
}
window.SHEIndex=Object.freeze({hasAccess,checkAccess,isRiskView:()=>state.authorized&&state.view==='search',
 recordView:recordIndexView,
 canWrite:module=>state.authorized&&window.SHESEC.canWrite(state.current,module),
 closeDetailFromUI});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();


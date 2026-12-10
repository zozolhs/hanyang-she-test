
/* HANYANG ENG SHE V24 Index Master | Edge gateway is the server access gate */
(() => {
'use strict';
const CFG={size:35,modules:['safety','health','roster','education']};
const previewModules=new Set(['performance','statistics','library']);
const requestedEntry='risk';
let pendingAdminEntry=requestedEntry==='admin';
let pendingRiskEntry=requestedEntry==='risk';
const state={current:null,authorized:false,view:requestedEntry==='risk'?'search':'portal',pagination:null,listObserver:null,tabTimer:null,maintenance:false};
let permissionDialog=null, riskRefreshBusy=false, lastRiskRefreshAt=0;
let indexNavReady=false, indexNavRestoring=false, indexNavLastRoute='';
const mobileHistoryMode=()=>window.matchMedia('(max-width:767px)').matches;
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
 indexNavRestoring=true;
 try{
  const r=route||{};
  state.view=r.view==='search'&&canSafetyView()?'search':'portal';
  currentCategory=typeof r.category==='string'?r.category:'전체';
  workplaceSubtab='onepage';
  selectedDocumentId=r.category==='작업장 평가'?null:(r.doc||null);
  currentSearchQuery=r.query||'';
  const input=$('searchInput');
  if(input)input.value=currentSearchQuery;
  $('clearSearchBtn')?.classList.toggle('hidden',!currentSearchQuery);
  if(typeof updateCategoryTabStyles==='function')updateCategoryTabStyles();
  document.body.classList.toggle('she-portal-active',state.view==='portal');
  if($('sheSearchBackButton'))$('sheSearchBackButton').style.display=state.view==='search'?'inline-flex':'none';
  if(state.view==='search'){window.sheV32?.ensureRiskLoaded();if(typeof renderAll==='function')renderAll();}
  $('itemDetailModal')?.classList.add('hidden');
  currentEditingItemId=null;
  if(r.modalItem && state.view==='search' && typeof openItemDetailModal==='function')
    openItemDetailModal(r.modalItem);
  if($('sheHeaderToolbar'))$('sheHeaderToolbar').dataset.mobileOpen='false';
  if($('sheMobileMenuToggle')){
    $('sheMobileMenuToggle').setAttribute('aria-expanded','false');
    $('sheMobileMenuToggle').textContent='☰ 메뉴';
  }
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
   history.replaceState({hySheIndex:'exit-guard'},'',location.href);
   const route=indexRouteSnapshot();
   history.pushState({hySheIndex:'view',route},'',location.href);
   indexNavLastRoute=indexRouteKey(route);
 }
 window.addEventListener('popstate',event=>{
  if(!indexNavReady)return;
  if(event.state?.hySheIndex==='view'){
    restoreIndexView(event.state.route);return;
  }
  if(event.state?.hySheIndex==='exit-guard'){
    // An index opened directly should not close unexpectedly on the first Back.
    if(state.view!=='portal')restoreIndexView({view:'portal',category:'전체',subtab:'documents'});
    const leave=window.confirm('EHS 플랫폼 메인 화면입니다. 사이트를 종료하고 이전 페이지로 이동하시겠습니까?');
    if(leave)history.back();
    else{
      const route=indexRouteSnapshot();
      history.pushState({hySheIndex:'view',route},'',location.href);
      indexNavLastRoute=indexRouteKey(route);
    }
  }
 });
}
const $=id=>document.getElementById(id);
const safeStr=s=>String(s==null?'':s);
const esc=s=>safeStr(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isSuper=()=>state.authorized&&state.current?.role==='super_admin';
const hasAccess=module=>state.authorized&&window.SHESEC.permit(state.current,module);
const canSafetyView=()=>hasAccess('safety');
const canEditSafety=()=>state.authorized&&window.SHESEC.canWrite(state.current,'safety');
const canControlUsers=()=>isSuper();
function showGate(message){
 window.SHEWorkspace?.clear();
 state.authorized=false;state.current=null;
 document.body.classList.add('she-locked');document.body.classList.remove('she-portal-active');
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
 const u=state.current;
 if($('currentUserBadge'))$('currentUserBadge').textContent=state.authorized?`접속중: ${u.name}`:'로그인 필요';
 if($('currentUserRoleBadge'))$('currentUserRoleBadge').textContent=isSuper()?'최고관리자':u?.role==='admin'?'관리자':u?.role==='viewer_admin'?'조회관리자':'기술인';
 updateAdminMaintenanceUI();
 if($('sheLogoutBtn'))$('sheLogoutBtn').style.display=state.authorized?'inline-flex':'none';
 if($('sheV24PasswordChange'))$('sheV24PasswordChange').style.display=state.authorized?'inline-flex':'none';
if($('sheRiskRefreshBtn'))$('sheRiskRefreshBtn').style.display=state.authorized&&state.view==='search'&&canSafetyView()?'inline-flex':'none';
 for(const mod of [...CFG.modules,...previewModules,'community','admin']){
  const c=document.querySelector(`[data-she-module="${mod}"]`);
  if(c){const preview=previewModules.has(mod),yes=mod==='community'?state.authorized:preview||mod==='admin'?canControlUsers():mod==='safety'?canSafetyView():hasAccess(mod);
    c.classList.toggle('is-disabled',!yes);c.setAttribute('aria-disabled',String(!yes));
     if(preview||mod==='community'){const b=c.querySelector('button'),status=c.querySelector('.she-preview-status');if(b){b.disabled=!yes;b.setAttribute('aria-label',c.querySelector('.she-module-label').textContent+(yes?(mod==='community'?' 열기':' 개발 화면 열기'):' 준비중'));}if(status){status.hidden=mod==='community'&&yes;status.textContent=yes?(mod==='community'?'':'최고관리자 개발 전용'):'준비중';}}}
 }
 const edit=$('toggleEditModeBtn');if(edit)edit.style.display=canEditSafety()?'inline-flex':'none';
 const manual=$('adminManualAddItemBtn');if(manual)manual.style.display=canEditSafety()?'inline-flex':'none';
 if($('adminTabBtn_users'))$('adminTabBtn_users').style.display='none';
 // Both the legacy header and module cards now use the verified V24 identity.
 if (typeof updateCurrentUserHeader === 'function') updateCurrentUserHeader();
}
function applyPortalView(view){
 if(!state.authorized)return;
 const changed=state.view!==view||document.body.classList.contains('she-portal-active')!==(view==='portal');
 state.view=view;document.body.classList.toggle('she-portal-active',view==='portal');
 if($('sheSearchBackButton'))$('sheSearchBackButton').style.display=view==='search'?'inline-flex':'none';
 if(view==='portal'&&changed)window.scrollTo(0,0);
 if(view==='search')window.sheV32?.ensureRiskLoaded();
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
   closeSecureAdmin();
   if(res.reason==='maintenance'){showMaintenance();return false;}
   if(endedNotice&&res.reason==='login'){endedNotice=false;showGate('이전 로그인 세션이 종료되었습니다. 다시 로그인하세요. 다른 기기가 접속 중이면 중복 접속 확인창이 표시됩니다.');return false;}
   showGate(res.reason==='not-approved'?'서버관리자 승인을 기다리는 계정입니다.':
     res.reason==='login'?'아이디로 로그인해야 합니다.':'접속 권한이 없습니다.');return false;
 }
 state.current=res.profile;state.authorized=true;state.maintenance=!!res.profile.maintenance;if(res.profile.role!=='super_admin')closeSecureAdmin();
 window.SHEWorkspace?.apply(res.profile);
 $('sheAuthOverlay')?.classList.add('hidden');$('sheMaintenanceOverlay')?.classList.add('hidden');
 document.body.classList.remove('she-locked');
 try {if(typeof currentLoggedInUser!=='undefined') currentLoggedInUser={
   id:res.profile.id,name:res.profile.name,allowed:true,
   isAdmin:window.SHESEC.canWrite(res.profile,'safety'),
   role:res.profile.role,status:'approved',
   birth:'',dept:res.profile.department||'',permissions:res.profile.permissions};}
 catch(_){ }
 if(state.view==='search'&&!canSafetyView())state.view='portal';
 applyPortalView(state.view);
 initializeIndexHistory();
 if(pendingRiskEntry){pendingRiskEntry=false;if(state.view==='search'&&canSafetyView()&&typeof renderAll==='function')renderAll();}
 if(pendingAdminEntry){pendingAdminEntry=false;if(canControlUsers())void openSecureAdmin();}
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
function el(tag,text,style){
 const node=document.createElement(tag);
 if(text!==undefined&&text!==null)node.textContent=String(text);
 if(style)node.style.cssText=style;
 return node;
}
function closePermissionDialog(){
 const dlg=permissionDialog;if(!dlg)return;
 permissionDialog=null;document.removeEventListener('keydown',dlg._esc);dlg.remove();
}
async function showCurrentPermissions(){
 if(!state.authorized)return showGate();
 if(permissionDialog)return;
 const dlg=el('div',null,'position:fixed;inset:0;z-index:100080;background:#020617b5;display:flex;align-items:center;justify-content:center;padding:18px;');
 dlg.setAttribute('role','dialog');dlg.setAttribute('aria-modal','true');dlg.setAttribute('aria-label','내 권한 보기');
 const box=el('section',null,'background:white;border-radius:18px;width:min(450px,100%);max-height:90vh;overflow:auto;padding:24px;box-shadow:0 20px 60px #02061755');
 const heading=el('h2','🔐 내 업무 권한','color:#16286e;font-weight:900;font-size:21px;margin:0 0 12px');
 const content=el('div','서버에서 권한을 확인하는 중입니다.','color:#475569;font-size:13px');
 const actions=el('div',null,'display:flex;flex-wrap:wrap;gap:8px;margin-top:18px');
 const close=el('button','닫기','border:1px solid #cbd5e1;border-radius:9px;background:white;color:#334155;padding:9px 15px;font-weight:800;cursor:pointer');
 close.type='button';close.onclick=closePermissionDialog;actions.append(close);
 box.append(heading,content,actions);dlg.append(box);document.body.append(dlg);
 dlg.addEventListener('click',event=>{if(event.target===dlg)closePermissionDialog()});
 dlg._esc=event=>{if(event.key==='Escape')closePermissionDialog()};
 document.addEventListener('keydown',dlg._esc);
 permissionDialog=dlg;close.focus();
 try{
  const result=await window.SHESEC.guard('safety_view',true);
  if(permissionDialog!==dlg)return;
  if(!result.ok){closePermissionDialog();await checkAccess(true);return;}
  const p=result.profile;state.current=p;state.authorized=true;state.maintenance=!!p.maintenance;reconcileHeader();
  const labels={super_admin:'최고관리자',admin:'관리자',viewer_admin:'조회관리자',worker:'일반 사용자'};
  content.replaceChildren(
   el('strong',(p.name||p.login_id)+' · '+(labels[p.role]||p.role),'display:block;color:#0f172a;font-size:16px;margin-bottom:4px'),
   el('div','아이디: '+p.login_id+(p.department?' · 소속: '+p.department:''),'font-size:12px;color:#64748b;margin-bottom:14px')
  );
  const grid=el('div',null,'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px');
  for(const [mod,label] of [['safety','SAFETY 안전'],['health','HEALTH 보건'],['roster','ROSTER 인원'],['education','EDUCATION 교육'],['admin','ADMIN CONSOLE']]){
   const read=window.SHESEC.permit(p,mod);
   const write=mod==='admin'?p.role==='super_admin':window.SHESEC.canWrite(p,mod);
   const card=el('div',null,'border:1px solid #dbe5f4;border-radius:10px;background:#f8fbff;padding:10px 12px');
   card.append(el('strong',label,'display:block;font-size:12px;color:#16286e;margin-bottom:4px'),
    el('span',read?(write?'조회 · 수정 가능':'조회 가능'):'권한 없음',
     'font-size:12px;font-weight:800;color:'+(read?'#15803d':'#64748b')));
   grid.append(card);
  }
  content.append(grid,el('p','현재 승인된 권한을 표시합니다. 업무 데이터 접근과 저장은 서버에서 별도 검증합니다.',
   'color:#64748b;font-size:11px;margin:12px 0 0;line-height:1.5'));
  const change=el('button','로그아웃 후 계정 변경·가입','padding:9px 13px;border-radius:9px;border:1px solid #bfdbfe;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:800;cursor:pointer');
  change.type='button';
  change.onclick=async()=>{change.disabled=true;closePermissionDialog();
   try{await logout()}catch{showGate('다른 아이디로 다시 로그인해 주세요.')}};
  actions.prepend(change);
 }catch(err){
  if(permissionDialog===dlg)content.textContent='현재 권한을 확인할 수 없습니다. '+(err?.message||'잠시 후 다시 시도해 주세요.');
 }
}
async function refreshSafetyReadOnly(){
 if(!state.authorized||state.view!=='search'||!canSafetyView()||riskRefreshBusy)return;
 const status=$('sheSafetySyncStatus');
 if(Date.now()-lastRiskRefreshAt<10000){if(status)status.textContent='최근 새로고침 완료 · 잠시 후 다시 시도해 주세요.';return;}
 const button=$('sheRiskRefreshBtn');riskRefreshBusy=true;
 if(button){button.disabled=true;button.textContent='⏳ 불러오는 중';}
 try{
  if(!await checkAccess(true))return;
  if(typeof window.sheV32?.reloadSafetyDataReadOnly!=='function')throw Error('자료 새로고침을 사용할 수 없습니다.');
  const count=await window.sheV32.reloadSafetyDataReadOnly();
  lastRiskRefreshAt=Date.now();
  if(status){status.textContent='✅ 서버 자료 새로고침 완료 ('+count.toLocaleString('ko-KR')+'건)';status.style.color='#15803d';}
 }catch(err){
  if(status){status.textContent='⚠️ '+(err?.message||'자료 조회에 실패했습니다.');status.style.color='#b91c1c';}
 }finally{
  riskRefreshBusy=false;
  if(button){button.disabled=false;button.textContent='🔄 자료 새로고침';}
 }
}
function openPasswordChange(){
 if(!state.authorized)return showGate();
 const backdrop=document.createElement('div');
 backdrop.className='she-modal-backdrop';backdrop.style.zIndex='100070';
 backdrop.setAttribute('role','dialog');backdrop.setAttribute('aria-modal','true');
 backdrop.setAttribute('aria-label','비밀번호 변경');
 const box=document.createElement('div');box.className='she-gate-box';
 const title=document.createElement('h2');title.textContent='🔑 비밀번호 변경';
 const form=document.createElement('form');form.className='she-gate-form';
 const input=(label,auto)=>{
  const wrap=document.createElement('label');wrap.append(document.createTextNode(label+' '));
  const ctrl=document.createElement('input');ctrl.type='password';ctrl.required=true;
  ctrl.minLength=6;ctrl.maxLength=128;ctrl.autocomplete=auto;wrap.append(ctrl);form.append(wrap);return ctrl;
 };
 const old=input('현재 비밀번호','current-password');
 const minPassword=isSuper()?15:6;
 const pwd=input('새 비밀번호 (최소 '+minPassword+'자리)','new-password');
 const same=input('새 비밀번호 확인','new-password');
 pwd.minLength=same.minLength=minPassword;
 const buttons=document.createElement('div');
 buttons.style.cssText='display:flex;gap:8px;margin-top:12px';
 const save=document.createElement('button');save.type='submit';save.textContent='비밀번호 변경';
 const close=document.createElement('button');close.type='button';close.textContent='닫기';
 close.onclick=()=>backdrop.remove();
 buttons.append(save,close);form.append(buttons);box.append(title,form);backdrop.append(box);
 document.body.append(backdrop);
 form.onsubmit=async event=>{
  event.preventDefault();save.disabled=true;
  try{
   if(pwd.value!==same.value)throw Error('새 비밀번호가 서로 다릅니다.');
   if([...pwd.value].length<minPassword)throw Error('새 비밀번호는 최소 '+minPassword+'자리여야 합니다.');
   await window.SHESEC.changePassword(old.value,pwd.value);
   backdrop.remove();stopUserTimer();state.authorized=false;state.current=null;
   showGate('비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해 주세요.');
  }catch(err){alert(err.message||'비밀번호 변경 실패');}
  finally{save.disabled=false;old.value='';pwd.value='';same.value='';}
 };
 old.focus();
}
async function logout(){
 await window.SHESEC.logout();
 if($('sheSecureAdmin'))$('sheSecureAdmin').hidden=true;
 stopUserTimer();state.authorized=false;state.current=null;
 showGate('로그아웃됐습니다. 다시 로그인해 주세요.');
}
function openModule(module){
 if(!state.authorized)return showGate();
 if(module==='community'){location.href='ehs-preview.html?module=community';return;}
 if(previewModules.has(module)){if(!canControlUsers())return;location.href='ehs-preview.html?module='+encodeURIComponent(module);return;}
 if(module==='safety'&&!canSafetyView())return alert('SAFETY 열람 권한이 없습니다.');
 if(module==='admin'){if(!canControlUsers())return alert('최고관리자 전용입니다.');return openSecureAdmin();}
 if(!hasAccess(module))return alert(`🔒 ${module.toUpperCase()} 권한이 없습니다.`);
 const urls={safety:'safety_menu.html?v=20261202-structure1',health:'health_menu.html',roster:'roster.html',education:'dashboard.html'};
 if(urls[module]){
  // UI-only marker helps module pages distinguish portal navigation from direct entry.
  try{sessionStorage.setItem('she_nav_from_portal',urls[module].split('?')[0]);}catch(_){}
  location.href=urls[module];
 }
}
  function numberFrom(s) {
    const raw = String(s || '').replace(/[^\d.\-]/g, '');
    if (!raw) return Number.MAX_SAFE_INTEGER;
    const n = Number(raw);
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
  }
  function fieldsOf(item) {
    return {
      id:item.id, title:safeStr(item.taskTitle || item.task || item.work || item.workName),
      hazard:safeStr(item.hazardText || item.hazard || item.risk),
      measure:safeStr(item.measureText || item.measure || item.countermeasure),
      cause:safeStr(item.causeObj || item.cause || ''), doc:safeStr(item.docName || item.documentName || ''),
      eval:safeStr(item.evalType || item.category || ''), row:safeStr(item.rowNo || item.excelRowNum || ''),
      no:safeStr(riskHasSourceSerial(item) ? (item.sourceSerialNo ?? '') : (item.itemNo || item.serialNo || '')), page:safeStr(item.pageNo || ''),
      image:safeStr(item.imageUrl || ''), imageName:safeStr(item.imageFileName || item.fileName || ''),
      rev:safeStr(item.revInfo || ''), approved:safeStr(item.approvalDate || '')
    };
  }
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
    card._hyManagedCard = true;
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
        ? `<div class="she-image-row"><img loading="lazy" src="${esc(f.image)}" alt="첨부 원본 이미지"><span>🖼️ ${esc(f.imageName || '첨부 원본 이미지')} · 상세보기에서 확대 가능</span></div>` : ''}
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
  // Detailed search lives in the V24 renderer. The old DOM virtualizer is
  // intentionally disabled by __sheManagedPagination, so its filter bar cannot run.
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
      label.textContent = '🔍 상세 검색 · 현재 평가 결과 내 재검색';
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
  function riskResultIdentity(item, f) {
    const sourceKey = riskExcelRowIdentity(item);
    if (sourceKey) return sourceKey;
    // Retain legacy fallback for non-Excel records.
    const doc = String(item?.docId ?? '').trim();
    const norm = v => String(v ?? '').normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('ko');
    const key = [doc,norm(item?.evalType ?? f.eval),norm(f.title),
      norm(f.cause),norm(f.hazard),norm(f.measure)];
    if (doc && key[2] && key[5]) return 'scope:' + JSON.stringify(key);
    const id = String(item?.id ?? '').trim();
    return id ? 'id:' + id : null;
  }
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
    const all = Array.isArray(riskItemsData) ? riskItemsData : [];
    const query = safeStr(currentSearchQuery).trim().toLocaleLowerCase('ko');
    const detailQuery = safetyDetailQuery;
    const seenIds = new Set();
    let duplicatesHidden = 0;
    let primaryMatchCount = 0;
    // Compute field projections once per item. Previously the sort recomputed
    // them on each comparison (O(N log N) additional object allocations).
    const projected=[];
    for (const item of all) {
      const f=fieldsOf(item);
      if (f.eval === '작업장 평가') continue;
      if (currentCategory !== '전체' && f.eval !== currentCategory) continue;
      if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH' && safeStr(item.docId) !== safeStr(selectedDocumentId)) continue;
      const primaryFields=[f.title,f.hazard,f.measure,f.cause,f.doc];
      const normalized=(query&&detailQuery)?primaryFields.map(s=>s.toLocaleLowerCase('ko')):null;
      if (query && !(normalized?normalized.some(s=>s.includes(query)):primaryFields.some(s=>s.toLocaleLowerCase('ko').includes(query)))) continue;
      // Remove duplicate search-result cards without deleting or rewriting source data.
      const key = riskResultIdentity(item,f);
      if (key && seenIds.has(key)) { duplicatesHidden++; continue; }
      if (key) seenIds.add(key);
      primaryMatchCount++;
      if(detailQuery&&!(normalized?normalized.some(s=>s.includes(detailQuery))||[f.no,f.row,f.page,f.rev].some(s=>s.toLocaleLowerCase('ko').includes(detailQuery)):[...primaryFields,f.no,f.row,f.page,f.rev].some(s=>s.toLocaleLowerCase('ko').includes(detailQuery))))continue;
      projected.push({item,f,rowSort:numberFrom(f.row),noSort:numberFrom(f.no)});
    }
    const method = safeStr(currentItemSortField || 'itemNo');
    const desc = currentItemSortOrder === 'desc';
    projected.sort((a,b)=>{
      const f=a.f, g=b.f;
      let cmp = method === 'taskTitle' ? f.title.localeCompare(g.title,'ko')
        : method === 'rowNo' ? a.rowSort-b.rowSort : a.noSort-b.noSort;
      if (cmp === 0) cmp = a.rowSort-b.rowSort;
      return desc ? -cmp : cmp;
    });
    const list = projected.map(({item})=>item);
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

function setupSecureAdmin(){
 const div=document.createElement('div');div.id='sheSecureAdmin';div.hidden=true;
 div.style.cssText='position:fixed;inset:0;z-index:100050;background:#fff;padding:0;overflow:auto';
 div.innerHTML=`<div class="she-admin-panel">
 <div style="display:flex;align-items:center;justify-content:space-between;gap:15px"><h2 id="sheSettingsTitle" style="font-size:21px;font-weight:850">설정</h2><button id="sheSecureClose" type="button" style="padding:8px 15px;background:#16286e;color:white;border-radius:9px">닫기</button></div>
 <div id="sheSettingsCards" class="she-settings-cards"><button id="sheSettingsApproval" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3m0-11 2 2 4-4"/></svg><strong>승인</strong><span>계정 가입 요청 처리</span></button><button id="sheSettingsPermission" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6zM8 12l3 3 5-6"/></svg><strong>권한</strong><span>승인 계정 권한 관리</span></button><button id="sheSettingsServer" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.1M7 17.5h.1"/></svg><strong>서버</strong><span id="sheSettingsServerStatus">정상 운영 중</span></button></div><section id="sheSettingsApprovePanel" hidden><h3>계정 가입 승인 및 인사정보</h3><div class="she-settings-actions" style="justify-content:flex-start;margin:12px 0"><button id="sheApprovalPendingTab" type="button" class="she-settings-primary" aria-pressed="true">승인 대기</button><button id="sheApprovalApprovedTab" type="button" aria-pressed="false">승인 완료</button><input id="sheApprovalSearch" type="search" placeholder="성명 · 부서 검색" aria-label="성명 및 부서 검색" style="padding:9px 12px;border:1px solid #c5d6ee;border-radius:7px;min-width:130px;flex:1"></div><div class="she-settings-approval-wrap"><table class="she-settings-approval-table"><thead><tr><th>성명</th><th>부서</th><th>역할</th><th>상태</th><th id="sheApprovalPresenceHeader" hidden>접속 상태</th></tr></thead><tbody id="sheSettingsPending"></tbody></table></div><div id="sheSettingsApprovalEditor" hidden></div></section><p id="sheSettingsPermInfo" style="margin:12px 0;font-size:12px;color:#475569">승인된 계정의 시스템 역할 및 업무 권한을 관리합니다. <label><input id="sheSettingsIncludeBlocked" type="checkbox"> 차단 계정 포함</label></p>
 <p id="sheSettingsPermHelp" style="font-size:12px;color:#475569;margin:8px 0">모듈별 열람·수정 권한을 따로 설정합니다. 수정 권한에는 열람 권한이 필요합니다.</p>
 <div class="she-admin-table-wrap"><table class="she-admin-mobile-table"><colgroup>
 <col style="width:11%"><col class="she-perm-department"><col class="she-perm-role"><col class="she-perm-status">
 <col span="8"><col style="width:14%">
 </colgroup><thead>
 <tr style="background:#eff6ff;text-align:center"><th rowspan="2">성명</th><th rowspan="2">부서</th><th rowspan="2">역할</th><th rowspan="2">상태</th><th colspan="2">SAFETY</th><th colspan="2">HEALTH</th><th colspan="2">ROSTER</th><th colspan="2">EDUCATION</th><th rowspan="2">동작</th></tr>
 <tr style="background:#f5f8ff;text-align:center"><th>열람</th><th>수정</th><th>열람</th><th>수정</th><th>열람</th><th>수정</th><th>열람</th><th>수정</th></tr></thead>
 <tbody id="sheSecureUsers"></tbody></table></div>
 <p id="sheSecureMsg" class="she-admin-table-note" role="status" aria-live="polite"></p></div>`;
 const panel=div.querySelector('.she-admin-panel');const shell=document.createElement('div');shell.className='she-settings-shell';const header=document.createElement('header');header.className='she-settings-header';header.textContent='한양EHS | EHS 통합 플랫폼';const sidebar=document.createElement('aside');sidebar.className='she-settings-sidebar';const details=document.createElement('details');details.open=true;const summary=document.createElement('summary');summary.textContent='WORKSPACE';const original=document.querySelector('[data-ehs-workspace="risk"]');if(original){const nav=original.cloneNode(true);nav.dataset.ehsWorkspace='admin';details.append(summary,nav);}else details.append(summary);sidebar.append(details);shell.append(sidebar,panel);div.append(header,shell);document.body.appendChild(div);
 const signupBar=document.createElement('div');
 signupBar.id='sheSettingsSignupBar';signupBar.style.cssText='padding:12px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:12px;margin:14px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
 const signupStatus=document.createElement('span');
 signupStatus.id='sheV24SignupStatus';signupStatus.textContent='회원가입 접수 상태 확인 중';
 signupStatus.style.cssText='font-size:12px;font-weight:750;color:#1e3a8a;flex:1';
 const signupToggle=document.createElement('button');signupToggle.type='button';
 signupToggle.id='sheV24SignupToggle';signupToggle.textContent='가입 신청 상태 확인';
 signupToggle.style.cssText='padding:8px 12px;border:1px solid #93c5fd;border-radius:9px;background:white;color:#1d4ed8;font-weight:800';
 const refreshMembers=document.createElement('button');
 refreshMembers.type='button';refreshMembers.textContent='↻ 회원 목록 새로고침';
 refreshMembers.id='sheSecureRefreshMembers';
 refreshMembers.style.cssText='padding:8px 12px;border:1px solid #cbd5e1;border-radius:9px;background:white;color:#334155;font-weight:800';
 const securityButton=document.createElement('button');
 securityButton.type='button';securityButton.textContent='🛡 보안 이력';
 securityButton.style.cssText=refreshMembers.style.cssText;
 signupBar.append(signupStatus,refreshMembers,signupToggle,securityButton);
 div.querySelector('.she-admin-table-wrap').before(signupBar);
 const maintenanceBox=document.createElement('section');
 maintenanceBox.id='sheAdminMaintenancePanel';
 maintenanceBox.style.cssText='border:1px solid #fbbf24;background:#fffbeb;border-radius:12px;padding:14px;margin:12px 0 16px';
 maintenanceBox.innerHTML='<div style="display:flex;gap:12px;justify-content:space-between;align-items:center;flex-wrap:wrap"><div><strong style="font-size:14px;color:#92400e">🔧 서버 점검 관리 · 최고관리자 전용</strong><p style="font-size:12px;color:#92400e;margin-top:6px">점검을 켜면 최고관리자를 제외한 사용자의 데이터 접근이 차단됩니다. 실수 방지를 위해 확인 문구를 입력해야 합니다.</p><span id="sheAdminMaintenanceStatus" role="status" style="font-size:12px;font-weight:800;color:#475569">현재 상태 확인 중</span></div><button id="sheAdminMaintenanceButton" type="button" style="padding:10px 14px;background:#fff;border:1px solid #d97706;border-radius:9px;color:#92400e;font-size:13px;font-weight:800">상태 변경</button></div>';
 signupBar.insertAdjacentElement('afterend',maintenanceBox);
 setupSecurityMonitor(div,maintenanceBox,securityButton);
 $('sheSettingsApproval').addEventListener('click',()=>void switchSettings('approval'));
 $('sheSettingsPermission').addEventListener('click',()=>void switchSettings('permission'));
 $('sheSettingsServer').addEventListener('click',toggleMaintenance);
 $('sheSettingsIncludeBlocked').addEventListener('change',()=>void switchSettings('permission',true));
 $('sheApprovalPendingTab').addEventListener('click',()=>switchApprovalFilter('pending'));$('sheApprovalApprovedTab').addEventListener('click',()=>switchApprovalFilter('approved'));$('sheApprovalSearch').addEventListener('input',()=>renderApprovalAccounts());
 setSettingsView('home');
 $('sheAdminMaintenanceButton').addEventListener('click',toggleMaintenance);
 updateAdminMaintenanceUI();
 signupToggle.addEventListener('click',async()=>{
  const current=signupToggle.dataset.enabled==='true';
  signupToggle.disabled=true;
  try{
   await window.SHESEC.setRegistration(!current);
   await refreshSignupStatus();
  }catch(err){signupStatus.textContent='⚠️ '+(err.message||'가입 접수 설정 오류');}
  finally{signupToggle.disabled=false;}
 });
 refreshMembers.addEventListener('click',async()=>{
  const unsaved=div.querySelector('#sheSecureUsers tr[data-she-dirty="1"]');
  if(unsaved && !window.confirm('저장되지 않은 권한 변경사항이 있습니다. 목록을 새로고침하면 사라집니다. 계속하시겠습니까?'))return;
  refreshMembers.disabled=true;
  try{await Promise.all([settingsView==='approval'?refreshPendingAccounts():refreshUsers(),refreshSignupStatus()]);}
  finally{refreshMembers.disabled=false;}
 });
 $('sheSecureClose').addEventListener('click',closeSecureAdmin);
 div.addEventListener('click',e=>{if(e.target===div)closeSecureAdmin();});
}
let settingsView='home',settingsSerial=0,approvalSaving=false,approvalFilter='pending',approvalAccounts=[];
function setSettingsView(view){stopUserTimer();settingsView=view;settingsSerial++;const admin=$('sheSecureAdmin');if(!admin)return;const perm=view==='permission',approve=view==='approval';$('sheSettingsTitle').textContent='설정'+(approve?' · 승인':perm?' · 권한':'');$('sheSettingsApprovePanel').hidden=!approve;$('sheSettingsPermInfo').hidden=!perm;$('sheSettingsPermHelp').hidden=!perm;admin.querySelector('.she-admin-table-wrap').hidden=!perm;$('sheSettingsSignupBar').hidden=!(approve||perm);$('sheAdminMaintenancePanel').hidden=true;$('sheSecurityMonitor').hidden=true;$('sheSettingsApprovalEditor').hidden=true;$('sheSettingsApprovalEditor').replaceChildren();$('sheSecureMsg').textContent='';$('sheV24SignupStatus').hidden=!approve;$('sheV24SignupToggle').hidden=!approve;for(const b of ['sheSettingsApproval','sheSettingsPermission'])$(b).classList.toggle('settings-active',b===(approve?'sheSettingsApproval':perm?'sheSettingsPermission':''));}
async function switchSettings(view,force=false){if(!canControlUsers()||approvalSaving)return;const unsaved=$('sheSecureAdmin').querySelector('#sheSecureUsers tr[data-she-dirty="1"]');if(settingsView==='permission'&&unsaved&&!confirm('저장하지 않은 권한 변경사항이 있습니다. 이동하시겠습니까?')){if(force)$('sheSettingsIncludeBlocked').checked=!$('sheSettingsIncludeBlocked').checked;return;}setSettingsView(view);if(view==='approval')await Promise.all([refreshPendingAccounts(),refreshSignupStatus()]);if(view==='permission')await refreshUsers();}
function switchApprovalFilter(filter){if(approvalSaving||!canControlUsers()||settingsView!=='approval')return;approvalFilter=filter;$('sheSettingsApprovalEditor').hidden=true;$('sheSettingsApprovalEditor').replaceChildren();renderApprovalAccounts();}
function renderApprovalAccounts(){if(!canControlUsers()||settingsView!=='approval')return;for(const [id,filter] of [['sheApprovalPendingTab','pending'],['sheApprovalApprovedTab','approved']]){const b=$(id);b.classList.toggle('she-settings-primary',approvalFilter===filter);b.setAttribute('aria-pressed',String(approvalFilter===filter));b.textContent=(filter==='pending'?'승인 대기':'승인 완료')+' ('+approvalAccounts.filter(u=>u.status===filter).length+')';}const approved=approvalFilter==='approved';$('sheApprovalPresenceHeader').hidden=!approved;const body=$('sheSettingsPending'),query=$('sheApprovalSearch').value.trim().toLocaleLowerCase('ko-KR');body.replaceChildren();const shown=approvalAccounts.filter(u=>u.status===approvalFilter&&(!query||(u.name+' '+u.department).toLocaleLowerCase('ko-KR').includes(query)));for(const u of shown){const row=body.insertRow(),b=document.createElement('button');b.type='button';b.className='she-settings-name';b.textContent=u.name;b.addEventListener('click',()=>editPendingAccount(u));row.insertCell().append(b);row.insertCell().textContent=u.department||'—';row.insertCell().textContent=u.job_rank||'미설정';row.insertCell().textContent=u.status==='approved'?'승인 완료':'승인 대기';if(approved){const presence=row.insertCell();presence.dataset.presenceAccount=u.id;presence.style.whiteSpace='nowrap';presence.textContent='—';}}if(!shown.length){const td=body.insertRow().insertCell();td.colSpan=approved?5:4;td.textContent='표시할 계정이 없습니다.';}$('sheSecureMsg').textContent='조회 '+shown.length+'명';syncApprovalPresence();}
async function refreshPendingAccounts(){if(!canControlUsers()||settingsView!=='approval')return;const n=++settingsSerial;try{const users=await window.SHESEC.users();if(n!==settingsSerial||settingsView!=='approval'||!canControlUsers())return;approvalAccounts=users.filter(u=>u.status==='pending'||u.status==='approved');renderApprovalAccounts();if(approvalFilter==='approved')void refreshPresence();}catch(e){if(n===settingsSerial)$('sheSecureMsg').textContent='조회 실패: '+e.message;}}
function editPendingAccount(u){if(!canControlUsers()||approvalSaving||settingsView!=='approval')return;const existing=u.status==='approved';const editor=$('sheSettingsApprovalEditor');editor.replaceChildren();editor.hidden=false;const form=document.createElement('form');form.className='she-settings-editor';const heading=document.createElement('h3');heading.textContent=(existing?'인사정보 수정 · ':'가입 신청 정보 · ')+u.name;const label=(t,node)=>{const l=document.createElement('label');l.textContent=t;l.append(node);return l;};const dept=document.createElement('input');dept.value=u.department||'';dept.maxLength=100;dept.required=true;dept.setAttribute('list','sheKnownDepartments');const options=document.createElement('datalist');options.id='sheKnownDepartments';for(const name of [...new Set(approvalAccounts.filter(x=>x.status==='approved').map(x=>String(x.department||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'))){const o=document.createElement('option');o.value=name;options.append(o);}const rank=document.createElement('select');rank.add(new Option('직급을 선택하세요',''));for(const r of ['선임','책임','수석'])rank.add(new Option(r,r));rank.value=u.job_rank||'';rank.required=true;const actions=document.createElement('div');actions.className='she-settings-actions';const reject=document.createElement('button');reject.type='button';reject.textContent='가입 거절';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';const approve=document.createElement('button');approve.type='submit';approve.textContent=existing?'변경 저장':'가입 승인';approve.className='she-settings-primary';const sync=()=>approve.disabled=approvalSaving||!dept.value.trim()||!rank.value;dept.addEventListener('input',sync);rank.addEventListener('change',sync);cancel.onclick=()=>{if(!approvalSaving){editor.hidden=true;editor.replaceChildren();}};const save=async status=>{if(approvalSaving||!canControlUsers()||settingsView!=='approval')return;if(status==='approved'&&(!dept.value.trim()||!rank.value))return;if(!existing&&status==='rejected'&&!confirm(u.name+' 계정의 가입 요청을 거절하시겠습니까?'))return;approvalSaving=true;for(const x of [dept,rank,reject,cancel,approve])x.disabled=true;try{const r=existing?await window.SHESEC.editAccountProfile(u.id,dept.value.trim(),rank.value,u.department||'',u.job_rank||''):await window.SHESEC.approveAccount(u.id,dept.value.trim(),rank.value,status);if(!r?.verified)throw Error('서버 확인 필요');if(!canControlUsers()||settingsView!=='approval')return;editor.hidden=true;editor.replaceChildren();await refreshPendingAccounts();$('sheSecureMsg').textContent=u.name+' · '+(existing?'부서 및 직급 변경 완료':status==='approved'?'가입 승인 완료':'가입 거절 완료');}catch(e){$('sheSecureMsg').textContent='저장 실패: '+e.message;}finally{approvalSaving=false;for(const x of [dept,rank,reject,cancel])x.disabled=false;sync();}};form.addEventListener('submit',e=>{e.preventDefault();void save('approved');});reject.onclick=()=>void save('rejected');if(!existing)actions.append(reject);actions.append(cancel,approve);form.append(heading,label('부서',dept),options,label('직급',rank),actions);editor.append(form);sync();}
function stopUserTimer(){if(state.tabTimer){clearInterval(state.tabTimer);state.tabTimer=null;}presenceEpoch++;presencePending=null;presenceSnapshot=null;}
function closeSecureAdmin(){const panel=$('sheSecureAdmin');if(panel){panel.dispatchEvent(new Event('she:admin-close'));panel.hidden=true;}settingsSerial++;stopUserTimer();}
async function refreshSignupStatus(){
 if(!canControlUsers())return;
 const status=$('sheV24SignupStatus'),toggle=$('sheV24SignupToggle');
 if(!status||!toggle)return;
 const value=await window.SHESEC.registrationStatus();
 const enabled=value.enabled===true;
 toggle.dataset.enabled=String(enabled);
 toggle.textContent=enabled?'신규 가입 접수 닫기':'신규 가입 접수 2시간 열기';
 const ending=enabled&&value.expires_at?new Date(value.expires_at).toLocaleString('ko-KR'):'';
 status.textContent=enabled?'✅ 신규 가입 접수 중 (자동 종료: '+ending+')':'🔒 현재 신규 회원가입 접수 중지';
}
// On-demand security audit: independent of the permission editor, no automatic polling.
let securityActorNames=new Map();
function setupSecurityMonitor(admin,anchor,trigger){
 const panel=document.createElement('section');panel.id='sheSecurityMonitor';panel.hidden=true;
 panel.style.cssText='border:1px solid #bfdbfe;border-radius:12px;background:#f8fafc;padding:14px;margin:12px 0';
 const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);return el;};
 const heading=make('div');heading.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';
 const title=make('strong','보안 감시 및 권한 변경 이력');title.style.flex='1';
 const filter=make('select');for(const [key,label] of [['all','전체'],['warning','주의 감지'],['permission_change','권한 변경']])filter.add(new Option(label,key));
 const reload=make('button','새로고침'),close=make('button','닫기');
 for(const btn of [reload,close]){btn.type='button';btn.style.cssText='padding:7px 12px;border:1px solid #cbd5e1;border-radius:7px;background:white;font-weight:700';}
 heading.append(title,filter,reload,close);
 const notice=make('p','최근 200건의 보안 이벤트 · 반복 조회 경고는 관찰된 요청 패턴이며 실제 유출을 뜻하지 않습니다.');
 notice.style.cssText='font-size:12px;color:#475569;margin:8px 0';
 const status=make('p','');status.setAttribute('role','status');status.style.cssText='font-size:12px;color:#334155';
 const wrap=make('div');wrap.style.cssText='overflow:auto;max-height:420px';
 const table=make('table');table.style.cssText='width:100%;min-width:680px;border-collapse:collapse;font-size:12px';
 const head=table.createTHead().insertRow();
 for(const label of ['발생시각','계정','대상','이벤트','상세']){const th=make('th',label);th.style.cssText='text-align:left;padding:8px;background:#eaf0fa;position:sticky;top:0';head.append(th);}
 const body=table.createTBody();wrap.append(table);panel.append(heading,notice,status,wrap);anchor.after(panel);
 let rows=[],serial=0;
 const labels={permission_change:'권한 변경',permission_change_burst:'권한 변경 집중',sensitive_read_burst:'민감정보 반복 조회',permission_denied_burst:'권한 없는 반복 접근',duplicate_login_replaced:'중복 로그인 기존 세션 종료'};
 const role={worker:'일반',viewer_admin:'조회관리자',admin:'관리자',super_admin:'최고관리자'};
 const stateLabel={pending:'승인대기',approved:'승인완료',blocked:'차단',rejected:'거절'};
 const scopes={roster:'연명부',health:'보건',education_roster:'교육 연명부',health_candidates:'보건 대상자',health_list:'보건 목록',health_history:'보건 이력',health_flags:'보건 상태'};
 const modules={safety:'위험성평가',health:'보건',roster:'연명부',education:'교육'};
 const identity=id=>id?(securityActorNames.get(id)||'계정 '+String(id).slice(0,8)):'—';
 const permissionText=p=>Object.entries(modules).map(([key,label])=>label+':'+(p?.[key]===true?(p?.[key+'_write']===true?'수정':'열람'):'없음')).join(' / ');
 const side=x=>[role[x?.role]||x?.role||'—',stateLabel[x?.status]||x?.status||'—',permissionText(x?.permissions)].join(' · ');
 function detail(e){
  const d=e.details||{};
  if(e.event_type==='duplicate_login_replaced')return '기존 세션 '+String(d.revoked_count||0)+'개 종료 · '+(d.reason==='policy_rollout'?'단일 세션 정책 적용':'새 기기 로그인 확인');
  if(e.event_type==='permission_change')return '변경 전: '+side(d.before)+'\n변경 후: '+side(d.after);
  if(e.event_type==='permission_change_burst')return '5분 내 '+String(d.changes_at_least||0)+'건 이상 변경';
  if(e.event_type==='sensitive_read_burst')return (scopes[d.scope]||String(d.scope||''))+' · '+String(d.requests||0)+'회 / '+String(d.rows||0)+'건';
  return '추가 확인 필요';
 }
 function render(){
  body.replaceChildren();const list=rows.filter(e=>filter.value==='all'||(filter.value==='warning'?e.severity==='warning':e.event_type===filter.value));
  status.textContent=list.length+'건 표시';
  for(const e of list){
   const tr=body.insertRow();const date=new Date(e.created_at);const values=[Number.isNaN(date.getTime())?'—':date.toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),identity(e.actor_id),identity(e.target_id),labels[e.event_type]||'보안 이벤트',detail(e)];
   for(let i=0;i<values.length;i++){const td=tr.insertCell();td.textContent=values[i];td.style.cssText='padding:9px 8px;border-bottom:1px solid #e2e8f0;white-space:pre-wrap;overflow-wrap:anywhere';if(i===3&&e.severity==='warning')td.style.color='#b45309';}
  }
 }
 function clear(){serial++;rows=[];body.replaceChildren();status.textContent='';panel.hidden=true;reload.disabled=false;}
 async function load(){
  if(!canControlUsers()||admin.hidden||panel.hidden)return clear();
  const n=++serial;reload.disabled=true;status.textContent='조회 중…';
  try{const events=await window.SHESEC.securityEvents();
   if(n!==serial||!canControlUsers()||admin.hidden||panel.hidden)return;
   rows=events;render();
  }catch(e){if(n===serial){rows=[];body.replaceChildren();status.textContent='조회 실패: '+(e.message||'다시 시도하세요.');}}
  finally{if(n===serial)reload.disabled=false;}
 }
 trigger.addEventListener('click',()=>{if(!canControlUsers())return;if(!panel.hidden){clear();return;}panel.hidden=false;void load();});
 reload.addEventListener('click',load);close.addEventListener('click',clear);filter.addEventListener('change',render);
 document.addEventListener('she:session-reset',()=>{securityActorNames.clear();clear();});
 admin.addEventListener('she:admin-close',clear);
}
async function openSecureAdmin(){
 if(!canControlUsers())return;
 if(!$('sheSecureAdmin'))setupSecureAdmin();
 $('sheSecureAdmin').hidden=false;stopUserTimer();
 setSettingsView('home');window.SHEWorkspace?.apply(state.current);updateAdminMaintenanceUI();
 // Presence starts only inside the approved-account tab.
}
let presencePending=null,presenceSnapshot=null,presenceEpoch=0;
function approvalPresenceVisible(){return canControlUsers()&&settingsView==='approval'&&approvalFilter==='approved'&&$('sheSecureAdmin')?.hidden===false;}
function paintApprovalPresence(){
 if(!approvalPresenceVisible())return;
 for(const td of $('sheSettingsPending').querySelectorAll('[data-presence-account]')){
  if(!presenceSnapshot){td.textContent='—';td.style.color='#94a3b8';td.title='접속 상태 확인 중 또는 조회 실패';continue;}
  const online=presenceSnapshot.has(td.dataset.presenceAccount);
  td.textContent=online?'● 접속 중':'● 미접속';
  td.style.color=online?'#15803d':'#94a3b8';td.style.fontWeight=online?'750':'600';td.title='최근 접속 신호 기준';
 }
}
function syncApprovalPresence(){
 if(!approvalPresenceVisible()){stopUserTimer();return;}
 paintApprovalPresence();
 if(!state.tabTimer){state.tabTimer=setInterval(()=>{if(!document.hidden)void refreshPresence();},60000);void refreshPresence();}
}
async function refreshPresence(){
 if(!approvalPresenceVisible()||document.hidden)return;
 if(presencePending)return presencePending;
 const epoch=presenceEpoch;
 const task=(async()=>{
  try{const ids=new Set(await window.SHESEC.connectedUsers());if(epoch!==presenceEpoch||!approvalPresenceVisible())return;presenceSnapshot=ids;paintApprovalPresence();}
  catch(e){if(epoch===presenceEpoch&&approvalPresenceVisible()){presenceSnapshot=null;paintApprovalPresence();}}
 })();
 presencePending=task;
 try{await task;}finally{if(presencePending===task)presencePending=null;}
}
function renderLoginLock(node,account){
 node.textContent='';node.hidden=true;
 const until=Date.parse(account?.locked_until||''),serverNow=Date.parse(account?.server_now||'');
 if(!Number.isFinite(until)||!Number.isFinite(serverNow)||until<=serverNow)return false;
 const minutes=Math.max(1,Math.ceil((until-serverNow)/60000));
 const clock=new Date(until).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 node.textContent='로그인 잠금 · 약 '+minutes+'분 남음 (조회 시점) / '+clock+' 해제 예정';
 node.hidden=false;return true;
}
function fitPermissionDepartment(){
 const table=$('sheSecureUsers')?.closest('table');if(!table||!window.matchMedia('(min-width:1181px)').matches)return;
 let max=0;for(const span of table.querySelectorAll('.she-perm-dept-text'))max=Math.max(max,span.offsetWidth);
 // 14px cell padding + small border/rounding allowance; never truncate long names.
 table.style.setProperty('--she-perm-dept-width',Math.max(68,Math.ceil(max)+18)+'px');
}
window.addEventListener('resize',()=>{if(settingsView==='permission'&&$('sheSecureAdmin')?.hidden===false)fitPermissionDepartment();});
async function refreshUsers(){
 if(!canControlUsers())return;
 const body=$('sheSecureUsers');if(!body)return;
 try{
  const users=await window.SHESEC.users();if(!canControlUsers()||settingsView!=='permission')return;securityActorNames=new Map(users.map(u=>[u.id,u.name]));body.replaceChildren();
  const visibleUsers=users.filter(u=>u.status==='approved'||($('sheSettingsIncludeBlocked')?.checked&&u.status==='blocked'));
  for(const u of visibleUsers){
   const row=document.createElement('tr');row.style.borderBottom='1px solid #e2e8f0';
   row.dataset.sheDirty='0';
   const markDirty=()=>{if(u.id!==state.current.id)row.dataset.sheDirty='1';};
   const cell=t=>{const td=row.insertCell();td.textContent=t||'';return td;};
   cell(u.name+(u.job_rank?' · '+u.job_rank:''));const deptCell=cell(''),deptText=document.createElement('span');deptText.className='she-perm-dept-text';deptText.textContent=u.department||'';deptCell.append(deptText);
   const mySelf=u.id===state.current.id;
   const role= document.createElement('select');
   // 한글 표시는 선택지의 label에만 적용하고 서버로 전달하는 value는 유지합니다.
   const roleLabels={worker:'일반 사용자',viewer_admin:'조회관리자',admin:'관리자',super_admin:'최고관리자'};
   for(const v of ['worker','viewer_admin','admin',...(u.role==='super_admin'?['super_admin']:[])])role.add(new Option(roleLabels[v]||v,v));
   role.value=u.role;role.disabled=mySelf;cell('').appendChild(role);
   const status=document.createElement('select');
   const statusLabels={pending:'승인 대기',approved:'승인 완료',blocked:'접속 차단',rejected:'승인 거절'};
   for(const v of ['approved','blocked'])status.add(new Option(statusLabels[v]||v,v));
   status.value=u.status;status.disabled=mySelf;const statusCell=cell('');statusCell.appendChild(status);
   const lockInfo=el('div','','font-size:12px;color:#b45309;line-height:1.4;margin-top:4px;white-space:normal');
   statusCell.appendChild(lockInfo);renderLoginLock(lockInfo,u);
   const checks={};
   for(const m of CFG.modules){
    const view=document.createElement('input');view.type='checkbox';
    view.setAttribute('aria-label',m.toUpperCase()+' 열람 권한: '+u.name);
    view.checked=u.role==='super_admin'||u.permissions?.[m]===true;
    const write=document.createElement('input');write.type='checkbox';
    write.setAttribute('aria-label',m.toUpperCase()+' 수정 권한: '+u.name);
    write.checked=u.role==='super_admin'||u.permissions?.[m+'_write']===true;
    checks[m]={view,write};
    const sync=()=>{
      if(!view.checked)write.checked=false;
      write.disabled=mySelf||u.role==='super_admin'||role.value!=='admin'||!view.checked;
    };
    view.disabled=mySelf||u.role==='super_admin';
    view.addEventListener('change',()=>{sync();markDirty();});
    write.addEventListener('change',()=>{if(write.checked)view.checked=true;sync();markDirty();});
    cell('').appendChild(view);
    cell('').appendChild(write);
    checks[m].sync=sync;sync();
   }
   status.addEventListener('change',markDirty);
   role.addEventListener('change',()=>{
    markDirty();
    for(const m of CFG.modules){
      if(role.value!=='admin')checks[m].write.checked=false;
      checks[m].sync();
    }
   });
   const save=document.createElement('button');save.textContent='저장';save.disabled=mySelf;
   save.style.cssText='background:#1d6ce0;color:white;border-radius:7px;padding:7px 12px;font-weight:bold';
   save.onclick=async()=>{
    if(save.disabled||!canControlUsers())return;
    const submittedRole=role.value,submittedStatus=status.value;
    const perm=Object.fromEntries(CFG.modules.flatMap(m=>[
      [m,checks[m].view.checked],
      [m+'_write',submittedRole==='admin'&&checks[m].view.checked&&checks[m].write.checked]
    ]));
    const controls=[role,status,...Object.values(checks).flatMap(c=>[c.view,c.write]),...row.querySelectorAll('button')];
    const disabledBefore=controls.map(c=>c.disabled);
    controls.forEach(c=>c.disabled=true);save.disabled=true;
    try{
     const result=await window.SHESEC.setUser(u.id,submittedRole,submittedStatus,perm);
     if(!canControlUsers()||!row.isConnected)return;
     const confirmed=result?.account;
     if(result?.verified!==true||confirmed?.id!==u.id){
       row.dataset.sheDirty='1';
       $('sheSecureMsg').textContent='⚠️ '+(result?.message||'저장 후 최신 서버 상태 확인이 필요합니다. 회원 목록을 새로고침하세요.');
       return;
     }
     u.role=confirmed.role;u.status=confirmed.status;u.permissions=confirmed.permissions;
     u.locked_until=confirmed.locked_until||null;u.server_now=result.server_now;
     const locked=renderLoginLock(lockInfo,u);
     row.dataset.sheDirty='0';
     $('sheSecureMsg').textContent='✅ '+u.name+' 계정의 상태·권한이 서버에서 확인됐습니다.'+
       (u.status==='approved'?(locked?' 단, 기존 보안 잠금이 해제된 후 로그인할 수 있습니다.':' 승인 완료 · 즉시 로그인 가능 (점검 모드 및 인증 제한 제외).'):'');
    }catch(err){$('sheSecureMsg').textContent='⚠️ '+err.message;}
    finally{controls.forEach((c,i)=>c.disabled=disabledBefore[i]);save.disabled=mySelf;}
   };
   const actions=cell('');
   const group=document.createElement('div');
   group.className='she-admin-actions';
   group.appendChild(save);
   if(!mySelf&&u.role!=='super_admin'){
    const remove=document.createElement('button');
    remove.type='button';remove.textContent='🗑 삭제';
    remove.title=u.login_id+' 계정 영구 삭제';
    remove.setAttribute('aria-label',u.name+' ('+u.login_id+') 계정 삭제');
    remove.style.cssText='background:#fff1f2;color:#be123c;border:1px solid #fecdd3;border-radius:7px;padding:7px 10px;font-weight:bold';
    remove.onclick=async()=>{
     const otherUnsaved=Array.from(body.querySelectorAll('tr[data-she-dirty="1"]')).some(r=>r!==row);
     if(otherUnsaved && !window.confirm('다른 회원의 저장되지 않은 권한 변경사항이 있습니다. 삭제 후 목록을 새로고침하면 사라집니다. 계속하시겠습니까?'))return;
     const typed=prompt('⚠️ 계정을 영구 삭제합니다.\n\n대상: '+u.name+' ('+u.login_id+')\n삭제하면 해당 아이디로 다시 로그인할 수 없으며 기존 세션도 종료됩니다.\n\n삭제하려면 아이디를 정확히 입력하세요:', '');
     if(typed===null)return;
     if(typed!==u.login_id){alert('아이디가 일치하지 않아 삭제를 취소했습니다.');return;}
     if(!confirm(u.login_id+' 계정을 정말 영구 삭제하시겠습니까?\n삭제된 계정은 복구할 수 없습니다.'))return;
     remove.disabled=true;save.disabled=true;
     try{
      await window.SHESEC.deleteUser(u.id,u.login_id);
      await refreshUsers();
      $('sheSecureMsg').textContent='✅ '+u.login_id+' 계정이 영구 삭제됐습니다. 기존 로그인 세션도 종료됐습니다.';
     }catch(err){
      $('sheSecureMsg').textContent='⚠️ 계정 삭제 실패: '+(err.message||String(err));
      remove.disabled=false;save.disabled=false;
     }
    };
    group.appendChild(remove);
   }
   actions.appendChild(group);
   // 모바일 카드에서 각 권한 열의 의미를 유지하며 표시합니다.
   const mobileLabels=['성명','부서','역할','상태','SAFETY 열람','SAFETY 수정','HEALTH 열람','HEALTH 수정','ROSTER 열람','ROSTER 수정','EDUCATION 열람','EDUCATION 수정','동작'];
   Array.from(row.cells).forEach((td,i)=>{td.dataset.mobileLabel=mobileLabels[i]||'권한';});
   body.appendChild(row);
  }
  fitPermissionDepartment();
  $('sheSecureMsg').textContent=`권한 관리 계정 ${visibleUsers.length}명 · 권한 변경 시 즉시 DB 반영`;
 }catch(err){$('sheSecureMsg').textContent='⚠️ 인원 조회 실패: '+err.message;}
}
let maintenanceChangeBusy=false;
function updateAdminMaintenanceUI(){
 const status=$('sheAdminMaintenanceStatus'),button=$('sheAdminMaintenanceButton');
 if($('sheSettingsServerStatus'))$('sheSettingsServerStatus').textContent=state.maintenance?'서버 점검 중':'정상 운영 중';
 if($('sheSettingsServer'))$('sheSettingsServer').disabled=maintenanceChangeBusy;
 if(status)status.textContent=state.maintenance?'🔴 서버 점검 중 · 일반 사용자 접근 제한':'🟢 정상 운영 중 · 서버 점검 OFF';
 if(button){
  button.textContent=state.maintenance?'서버 점검 종료':'서버 점검 시작';
  button.disabled=maintenanceChangeBusy;
  button.style.opacity=maintenanceChangeBusy?'.55':'1';
 }
}
async function toggleMaintenance(){
 if(!canControlUsers() || maintenanceChangeBusy || $('sheSecureAdmin')?.hidden!==false)return;
 const enabling=!state.maintenance;
 const question=enabling?'서버 점검을 활성화할까요?':'서버 점검을 해제할까요?';
 const warning=enabling?'최고관리자를 제외한 모든 사용자의 접속이 종료됩니다. 미저장 작업은 유실될 수 있습니다.':'승인된 계정의 정상 접속을 다시 허용합니다.';
 const confirmed=await new Promise(resolve=>{const d=document.createElement('dialog');d.className='she-settings-dialog';const title=document.createElement('h3');title.textContent=question;const p=document.createElement('p');p.textContent=warning;const group=document.createElement('div');group.className='she-settings-actions';const no=document.createElement('button'),yes=document.createElement('button');no.type=yes.type='button';no.textContent='아니오';yes.textContent='네';yes.className='she-settings-primary';const finish=v=>{d.close();d.remove();resolve(v);};no.onclick=()=>finish(false);yes.onclick=()=>finish(true);d.addEventListener('cancel',e=>{e.preventDefault();finish(false);});group.append(no,yes);d.append(title,p,group);document.body.append(d);d.showModal();no.focus();});
 if(!confirmed||!canControlUsers()||maintenanceChangeBusy)return;
 maintenanceChangeBusy=true;updateAdminMaintenanceUI();
 try{
  const p=await window.SHESEC.maintenance(enabling);
  state.current=p;state.maintenance=!!p.maintenance;reconcileHeader();
  alert(state.maintenance?'서버 점검 시작 완료':'서버 점검 종료 완료');
 }catch(err){alert('서버 점검 저장 실패: '+err.message);}
 finally{maintenanceChangeBusy=false;updateAdminMaintenanceUI();}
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
 window.renderItemCards=fastRenderItemCards;
 window.isServerAdmin=()=>canEditSafety();
 window.requireServerAdmin=()=>canEditSafety()|| (alert('SAFETY 수정 권한이 없습니다.'),false);
 const originalOpenAdmin=window.openAdminModal;
 window.openAdminModal=function(tab){
  if(tab==='users')return canControlUsers()?openSecureAdmin():alert('최고관리자 권한이 필요합니다.');
  if(!canEditSafety())return alert('SAFETY 수정 권한이 없습니다.');
  return originalOpenAdmin?.call(this,tab);
 };
 window.handleHeaderAdminClick=()=>window.openAdminModal('excel');
 window.resetToHome=()=>{location.href='index.html';};
 window.openWorkerGateModal=()=>{if(state.authorized)void showCurrentPermissions();else showGate();};
 window.openLoginSwitchModal=()=>{if(state.authorized)void showCurrentPermissions();else showGate();};
 window.quickSwitchToServerAdmin=()=>alert('관리자 자동 전환은 허용되지 않습니다.');
 window.openServerAdminAuthModal=()=>alert('기존 마스터 비밀번호 로그인은 폐기됐습니다.');
 window.handleWorkerGateSubmit=e=>{e?.preventDefault();showGate();};
 window.loginAsSuperAdminUser=()=>alert('최고관리자 아이디로 로그인해야 합니다.');
 // 수정 기능은 기존 위험성평가 로직을 유지하되 서버 RLS로 쓰기 제한.
 for(const name of ['saveItemEdit','saveDocumentModalForm','deleteCurrentItem',
  'handleManualAddItem','applyUploadedItemsByMode','handleImageFilesUpload']){
  const original=window[name];if(typeof original!=='function')continue;
  window[name]=function(...args){if(!canEditSafety())return alert('SAFETY 수정 권한이 없습니다.');
    const result=original.apply(this,args);document.dispatchEvent(new Event('she:risk-data-changed'));return result;};
 }
 // 구형 회원관리 버튼은 작동시키지 않고 서버 인증 기반 관리 화면만 사용.
 for(const name of ['approvePendingUser','approveAllPendingUsers','toggleUserAdminRole','toggleUserAccess',
  'handleAddUser','saveUserEditForm','deleteUserById','clearSampleTestUsers']){
  window[name]=()=>{alert('EHS 사용자 권한 관리에서 변경하세요.');return false;};
 }
}
function attachEvents(){
 document.querySelectorAll('[data-she-module]').forEach(el=>el.addEventListener('click',()=>openModule(el.dataset.sheModule)));
 $('sheLogoutBtn')?.addEventListener('click',logout);
 $('sheV24PasswordChange')?.addEventListener('click',openPasswordChange);
 $('sheSearchBackButton')?.addEventListener('click',()=>{if(requestedEntry==='risk')location.href='index.html';else applyPortalView('portal');});
$('sheRiskRefreshBtn')?.addEventListener('click',refreshSafetyReadOnly);
 $('sheRefreshAccess')?.addEventListener('click',()=>checkAccess(true));
 document.addEventListener('she:session-reset',()=>{closeSecureAdmin();approvalAccounts=[];$('sheSecureUsers')?.replaceChildren();$('sheSettingsPending')?.replaceChildren();$('sheSettingsApprovalEditor')?.replaceChildren();document.querySelector('.she-settings-dialog')?.dispatchEvent(new Event('cancel',{cancelable:true}));});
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
 window.addEventListener('focus',()=>{if(state.authorized)checkAccess(true);});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.authorized)checkAccess(true);});
}
async function init(){
 document.body.classList.add('she-locked');
 initLoginForm();bindLegacy();attachEvents();reconcileHeader();
 await checkAccess(true);
}
window.SHEIndex=Object.freeze({hasAccess,canControlUsers,checkAccess,logout,isRiskView:()=>state.authorized&&state.view==='search',
 openModule,showPortal:()=>{location.href='index.html';},refreshUsers,recordView:recordIndexView,
 canWrite:module=>state.authorized&&window.SHESEC.canWrite(state.current,module),
 closeDetailFromUI});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();




/* HANYANG ENG SHE V24 Index Master | Edge gateway is the server access gate */
(() => {
'use strict';
const CFG={size:35,modules:['safety','health','roster','education','performance','statistics']};
const previewModules=new Set(['library']);
const requestedEntry=new URLSearchParams(location.search).get('view');
if(requestedEntry==='risk'){location.replace('risk.html'+location.search+location.hash);return;}
let pendingAdminEntry=requestedEntry==='admin';
const state={current:null,authorized:false,view:'portal',pagination:null,listObserver:null,tabTimer:null,maintenance:false};
let permissionDialog=null, riskRefreshBusy=false, lastRiskRefreshAt=0;
let indexNavReady=false, indexNavRestoring=false, indexNavLastRoute='';
const mobileHistoryMode=()=>window.matchMedia('(max-width:767px)').matches;
function recordIndexView(){}
function closeDetailFromUI(){return false;}
function initializeIndexHistory(){
 if(indexNavReady||!mobileHistoryMode()||!state.authorized)return;
 indexNavReady=true;
 const route={view:'portal',category:'전체',subtab:'onepage',doc:null,query:'',modalItem:null};
 if(history.state?.hySheIndex!=='view'){
  history.replaceState({hySheIndex:'exit-guard'},'',location.href);
  history.pushState({hySheIndex:'view',route},'',location.href);
 }else history.replaceState({hySheIndex:'view',route},'',location.href);
 window.addEventListener('popstate',event=>{
  if(!state.authorized||event.state?.hySheIndex!=='exit-guard')return;
  if(window.confirm('EHS 플랫폼 메인 화면입니다. 사이트를 종료하고 이전 페이지로 이동하시겠습니까?'))history.back();
  else history.pushState({hySheIndex:'view',route},'',location.href);
 });
}
const $=id=>document.getElementById(id);
const safeStr=s=>String(s==null?'':s);
const esc=s=>safeStr(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isSuper=()=>state.authorized&&state.current?.role==='super_admin';
const hasAccess=module=>state.authorized&&window.SHESEC.permit(state.current,module==='safety'?'safety_menu':module==='health'?'health_menu':module==='education'?'education_menu':module);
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
 paintMobileGreeting();
 document.body.classList.add('she-locked');
 $('sheAuthOverlay')?.classList.add('hidden');$('sheMaintenanceOverlay')?.classList.remove('hidden');
}
function paintMobileGreeting(){
 const el=$('sheMobileGreeting');if(!el)return;
 const name=state.authorized&&typeof state.current?.name==='string'?state.current.name.trim():'';
 el.textContent=name?'반갑습니다, '+name+'님':'';
 el.hidden=!name;
}
function reconcileHeader(){
 const u=state.current;
 paintMobileGreeting();
 if($('currentUserBadge'))$('currentUserBadge').textContent=state.authorized?`접속중: ${u.name}`:'로그인 필요';
 if($('currentUserRoleBadge'))$('currentUserRoleBadge').textContent=isSuper()?'최고관리자':u?.role==='admin'?'관리자':u?.role==='viewer_admin'?'조회관리자':'기술인';
 updateAdminMaintenanceUI();
 if($('sheLogoutBtn'))$('sheLogoutBtn').style.display=state.authorized?'inline-flex':'none';
 if($('sheV24PasswordChange'))$('sheV24PasswordChange').style.display=state.authorized?'inline-flex':'none';
if($('sheRiskRefreshBtn'))$('sheRiskRefreshBtn').style.display=state.authorized&&state.view==='search'&&canSafetyView()?'inline-flex':'none';
 for(const mod of [...CFG.modules,...previewModules,'community','admin']){
  const c=document.querySelector(`[data-she-module="${mod}"]`);
  if(c){const preview=previewModules.has(mod),yes=['community','library'].includes(mod)?state.authorized:preview||mod==='admin'?canControlUsers():mod==='safety'?canSafetyView():hasAccess(mod);
    c.classList.toggle('is-disabled',!yes);c.setAttribute('aria-disabled',String(!yes));
    if(mod==='performance'||mod==='statistics'){const b=c.querySelector('button');if(b){b.disabled=!yes;b.setAttribute('aria-label',yes?c.querySelector('.she-module-label').textContent+' 열기':c.querySelector('.she-module-label').textContent+' 접속 권한 없음');}}
     if(preview||mod==='community'){const b=c.querySelector('button'),status=c.querySelector('.she-preview-status');if(b){b.disabled=!yes;b.setAttribute('aria-label',c.querySelector('.she-module-label').textContent+(yes?(['community','library'].includes(mod)?' 열기':' 개발 화면 열기'):' 준비중'));}if(status){status.hidden=['community','library'].includes(mod)&&yes;status.textContent=yes?(['community','library'].includes(mod)?'':'최고관리자 개발 전용'):'준비중';}}}
 }
 const edit=$('toggleEditModeBtn');if(edit)edit.style.display=canEditSafety()?'inline-flex':'none';
 const manual=$('adminManualAddItemBtn');if(manual)manual.style.display=canEditSafety()?'inline-flex':'none';
 if($('adminTabBtn_users'))$('adminTabBtn_users').style.display='none';
 // Both the legacy header and module cards now use the verified V24 identity.
 const dot=$('currentUserDot'),role=$('currentUserRoleBadge');
 if(dot)dot.className='w-2 h-2 rounded-full '+(state.authorized?'bg-emerald-500':'bg-slate-400');
 if(role){role.textContent=!state.authorized?'미로그인':isSuper()?'최고관리자':u?.role==='admin'?'관리자':u?.role==='viewer_admin'?'조회관리자':'일반 사용자';role.className='px-1.5 py-0.5 rounded text-[10px] '+(isSuper()?'font-extrabold bg-blue-600 text-white':'font-bold bg-slate-200 text-slate-700');}
}
function applyPortalView(view){
 if(!state.authorized)return;
 if(view==='search'){if(state.authorized&&window.SHESEC.permit(state.current,'safety'))location.href='risk.html?view=risk';return;}
 const changed=!document.body.classList.contains('she-portal-active');
 state.view='portal';document.body.classList.add('she-portal-active');
 if(changed)window.scrollTo(0,0);
 reconcileHeader();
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
 applyPortalView(state.view);
 initializeIndexHistory();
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
  $('sheGateTitle').textContent=reg?'신규 회원가입':'EHS 플랫폼 로그인';
  $('sheGateMobileSwitch').textContent=reg?'로그인 화면으로 돌아가기':'신규 회원가입';
 };
 $('sheGateMode').addEventListener('change',setMode);$('sheGateMobileSwitch').onclick=()=>{if($('sheGateSubmit').disabled)return;const mode=$('sheGateMode');mode.value=mode.value==='login'?'register':'login';pwd.value='';mode.dispatchEvent(new Event('change'));$('sheAuthMessage').textContent=mode.value==='register'?'가입 후 최고관리자 승인이 필요합니다.':'아이디와 비밀번호로 로그인하세요.';name.focus();};setMode();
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
  for(const [mod,label] of [...window.SHEPermissionV2.modules.map(m=>[m.id,m.label]),['admin','설정']]){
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
 if(['community','library'].includes(module)){location.href='ehs-preview.html?module='+encodeURIComponent(module)+'&v=20261207-announcements';return;}
 if(previewModules.has(module)){if(!canControlUsers())return;location.href='ehs-preview.html?module='+encodeURIComponent(module);return;}
 if(module==='safety'&&!canSafetyView())return alert('SAFETY 열람 권한이 없습니다.');
 if(module==='admin'){if(!canControlUsers())return alert('최고관리자 전용입니다.');return openSecureAdmin();}
 if(!hasAccess(module))return alert(`🔒 ${module.toUpperCase()} 권한이 없습니다.`);
 const urls={safety:'safety_menu.html?v=20261202-structure1',health:'health_menu.html',roster:'roster.html',education:'dashboard.html',performance:'performance.html',statistics:'statistics.html'};
 if(urls[module]){
  // UI-only marker helps module pages distinguish portal navigation from direct entry.
  try{sessionStorage.setItem('she_nav_from_portal',urls[module].split('?')[0]);}catch(_){}
  location.href=urls[module];
 }
}
function setupSecureAdmin(){
 const div=document.createElement('div');div.id='sheSecureAdmin';div.hidden=true;
 div.style.cssText='position:fixed;inset:0;z-index:100050;background:#fff;padding:0;overflow:auto';
 div.innerHTML=`<div class="she-admin-panel">
 <div style="display:flex;align-items:center;justify-content:space-between;gap:15px"><h2 id="sheSettingsTitle" style="font-size:21px;font-weight:850">설정</h2><button id="sheSecureClose" type="button" style="padding:8px 15px;background:#16286e;color:white;border-radius:9px">닫기</button></div>
 <div id="sheSettingsCards" class="she-settings-cards"><button id="sheSettingsApproval" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3m0-11 2 2 4-4"/></svg><strong>승인</strong><span>계정 가입 요청 처리</span></button><button id="sheSettingsPermission" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6zM8 12l3 3 5-6"/></svg><strong>권한</strong><span>승인 계정 권한 관리</span></button><button id="sheSettingsServer" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.1M7 17.5h.1"/></svg><strong>서버</strong><span id="sheSettingsServerStatus">정상 운영 중</span></button></div><section id="sheSettingsApprovePanel" hidden><h3>계정 가입 승인 및 인사정보</h3><div class="she-settings-actions" style="justify-content:flex-start;margin:12px 0"><button id="sheApprovalPendingTab" type="button" class="she-settings-primary" aria-pressed="true">승인 대기</button><button id="sheApprovalApprovedTab" type="button" aria-pressed="false">승인 완료</button><input id="sheApprovalSearch" type="search" placeholder="성명 · 부서 검색" aria-label="성명 및 부서 검색" style="padding:9px 12px;border:1px solid #c5d6ee;border-radius:7px;min-width:130px;flex:1"></div><div class="she-settings-approval-wrap"><table class="she-settings-approval-table"><thead><tr><th>성명</th><th>부서</th><th>역할</th><th>상태</th><th id="sheApprovalPresenceHeader" hidden>접속 상태</th></tr></thead><tbody id="sheSettingsPending"></tbody></table></div><div id="sheSettingsApprovalEditor" hidden></div></section><p id="sheSettingsPermInfo" style="margin:12px 0;font-size:12px;color:#475569">승인된 계정의 시스템 역할 및 업무 권한을 관리합니다. <label><input id="sheSettingsIncludeBlocked" type="checkbox"> 차단 계정 포함</label></p>
 <p id="sheSettingsPermHelp" style="font-size:12px;color:#475569;margin:8px 0">계정별 권한 요약 · 세부 설정에서 대분류 권한과 프리셋을 적용합니다. 수정 권한에는 열람 권한이 필요합니다. 교육이력·정기안전교육은 열람 전용이며 기존 통합 권한은 호환됩니다.</p>
 <div class="she-admin-table-wrap"><div class="perm-v2-filter"><input id="permV2Search" type="search" placeholder="성명 · 부서 검색" aria-label="계정 검색"><select id="permV2Role" aria-label="역할 필터"><option value="">전체 역할</option><option value="admin">관리자</option><option value="viewer_admin">조회관리자</option><option value="worker">일반 사용자</option><option value="super_admin">최고관리자</option></select><select id="permV2Module" aria-label="모듈별 권한 필터"><option value="">전체 모듈</option><option value="safety">안전</option><option value="health">보건</option><option value="roster">연명부</option><option value="education">교육</option><option value="performance">실적</option></select><select id="permV2Level" aria-label="권한 종류"><option value="">모든 권한</option><option value="열람">열람</option><option value="수정">수정</option><option value="제한">제한</option></select><span id="permV2Count" role="status"></span></div><table class="she-admin-mobile-table perm-v2-table"><colgroup>
 <col style="width:11%"><col class="she-perm-department"><col class="she-perm-role"><col class="she-perm-status">
 <col span="5"><col style="width:24%">
 </colgroup><thead>
 <tr><th>성명</th><th>부서</th><th>역할</th><th>상태</th><th>안전</th><th>보건</th><th>연명부</th><th>교육</th><th>실적</th><th>동작</th></tr></thead>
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
 const accessBox=document.createElement('section');accessBox.id='sheAdminAccessPanel';accessBox.hidden=true;
 accessBox.style.cssText='margin:14px 0;padding:14px;border:1px solid #dce7f6;border-radius:12px;background:#fff';
 accessBox.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="font-size:17px;font-weight:800;color:#16286e">계정별 최근 접속 시간</h3><button type="button" id="sheAdminAccessRefresh" class="she-settings-primary" style="padding:9px 12px;border-radius:8px">새로고침</button></div><p style="font-size:12px;color:#64748b;margin:10px 0">최고관리자 전용 · 미접속 인원의 최근 활동 기록(KST) · 화면 진입 및 새로고침 시에만 조회합니다.</p><label style="display:flex;gap:7px;align-items:center;margin:10px 0"><input type="checkbox" id="sheAdminOfflineOnly"> 미접속 인원만 보기</label><p id="sheAdminAccessStatus" role="status" style="font-size:13px;color:#475569;margin:8px 0"></p><div class="she-settings-approval-wrap" style="overflow-x:auto"><table class="she-settings-approval-table"><thead><tr><th>성명</th><th>부서</th><th>접속 상태</th><th>최근 접속 (KST)</th></tr></thead><tbody id="sheAdminAccessRows"></tbody></table></div>';
 maintenanceBox.insertAdjacentElement('afterend',accessBox);
 $('sheAdminAccessRefresh').onclick=()=>void refreshAdminAccess();
 $('sheAdminOfflineOnly').onchange=paintAdminAccess;
 setupSecurityMonitor(div,maintenanceBox,securityButton);
 $('sheSettingsApproval').addEventListener('click',()=>void switchSettings('approval'));
 $('sheSettingsPermission').addEventListener('click',()=>void switchSettings('permission'));
 $('sheSettingsServer').addEventListener('click',()=>void switchSettings('server'));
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
let settingsView='home',settingsSerial=0,approvalSaving=false,approvalFilter='pending',approvalAccounts=[],adminAccessRows=null,adminAccessPending=null;
function setSettingsView(view){stopUserTimer();settingsView=view;settingsSerial++;const admin=$('sheSecureAdmin');if(!admin)return;const perm=view==='permission',approve=view==='approval',server=view==='server';$('sheSettingsTitle').textContent='설정'+(approve?' · 승인':perm?' · 권한':server?' · 서버':'');$('sheSettingsApprovePanel').hidden=!approve;$('sheSettingsPermInfo').hidden=!perm;$('sheSettingsPermHelp').hidden=!perm;admin.querySelector('.she-admin-table-wrap').hidden=!perm;$('sheSettingsSignupBar').hidden=!(approve||perm);$('sheAdminMaintenancePanel').hidden=!server;$('sheAdminAccessPanel').hidden=!server;clearAdminAccess();$('sheSecurityMonitor').hidden=true;$('sheSettingsApprovalEditor').hidden=true;$('sheSettingsApprovalEditor').replaceChildren();$('sheSecureMsg').textContent='';$('sheV24SignupStatus').hidden=!approve;$('sheV24SignupToggle').hidden=!approve;for(const b of ['sheSettingsApproval','sheSettingsPermission','sheSettingsServer'])$(b).classList.toggle('settings-active',b===(approve?'sheSettingsApproval':perm?'sheSettingsPermission':server?'sheSettingsServer':''));}
async function switchSettings(view,force=false){if(!canControlUsers()||approvalSaving)return;const unsaved=$('sheSecureAdmin').querySelector('#sheSecureUsers tr[data-she-dirty="1"]');if(settingsView==='permission'&&unsaved&&!confirm('저장하지 않은 권한 변경사항이 있습니다. 이동하시겠습니까?')){if(force)$('sheSettingsIncludeBlocked').checked=!$('sheSettingsIncludeBlocked').checked;return;}setSettingsView(view);if(view==='approval')await Promise.all([refreshPendingAccounts(),refreshSignupStatus()]);if(view==='permission')await refreshUsers();if(view==='server'){updateAdminMaintenanceUI();await refreshAdminAccess();}}
function adminAccessVisible(){return canControlUsers()&&settingsView==='server'&&$('sheSecureAdmin')?.hidden===false;}
function clearAdminAccess(){
 adminAccessRows=null;adminAccessPending=null;
 $('sheAdminAccessRows')?.replaceChildren();if($('sheAdminAccessStatus'))$('sheAdminAccessStatus').textContent='';
 if($('sheAdminAccessRefresh'))$('sheAdminAccessRefresh').disabled=false;
}
function formatAdminLastAccess(value){
 const date=new Date(value||'');
 if(!Number.isFinite(date.getTime()))return '기록 없음';
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
}
function paintAdminAccess(){
 if(!adminAccessVisible()||!adminAccessRows)return;
 const body=$('sheAdminAccessRows');body.replaceChildren();
 const rows=$('sheAdminOfflineOnly').checked?adminAccessRows.filter(r=>!r.online):adminAccessRows;
 const online=adminAccessRows.filter(r=>r.online).length;
 $('sheAdminAccessStatus').textContent='승인 '+adminAccessRows.length+'명 · 접속 중 '+online+'명 · 미접속 '+(adminAccessRows.length-online)+'명';
 for(const item of rows){const row=body.insertRow();row.insertCell().textContent=item.display_name||'—';row.insertCell().textContent=item.department||'—';const status=row.insertCell();status.textContent=item.online?'● 접속 중':'● 미접속';status.style.color=item.online?'#15803d':'#64748b';const last=row.insertCell();last.textContent=item.online?'—':formatAdminLastAccess(item.last_access_at);last.style.whiteSpace='nowrap';}
 if(!rows.length){const cell=body.insertRow().insertCell();cell.colSpan=4;cell.textContent='표시할 계정이 없습니다.';}
}
async function refreshAdminAccess(){
 if(!adminAccessVisible()||document.hidden)return;
 if(adminAccessPending)return adminAccessPending;
 const serial=settingsSerial;
 $('sheAdminAccessRefresh').disabled=true;$('sheAdminAccessStatus').textContent='접속 기록 조회 중';
 const task=(async()=>{
  try{const rows=await window.SHESEC.adminAccessSnapshot();if(serial!==settingsSerial||!adminAccessVisible())return;adminAccessRows=rows;paintAdminAccess();}
  catch(e){if(serial!==settingsSerial||!adminAccessVisible())return;adminAccessRows=null;$('sheAdminAccessRows').replaceChildren();$('sheAdminAccessStatus').textContent='조회 실패: '+(e.message||'서버 확인 필요');}
 })();
 adminAccessPending=task;
 try{await task;}finally{if(adminAccessPending===task){adminAccessPending=null;$('sheAdminAccessRefresh').disabled=false;}}
}
function switchApprovalFilter(filter){if(approvalSaving||!canControlUsers()||settingsView!=='approval')return;approvalFilter=filter;$('sheSettingsApprovalEditor').hidden=true;$('sheSettingsApprovalEditor').replaceChildren();renderApprovalAccounts();}
function renderApprovalAccounts(){if(!canControlUsers()||settingsView!=='approval')return;for(const [id,filter] of [['sheApprovalPendingTab','pending'],['sheApprovalApprovedTab','approved']]){const b=$(id);b.classList.toggle('she-settings-primary',approvalFilter===filter);b.setAttribute('aria-pressed',String(approvalFilter===filter));b.textContent=(filter==='pending'?'승인 대기':'승인 완료')+' ('+approvalAccounts.filter(u=>u.status===filter).length+')';}const approved=approvalFilter==='approved';$('sheApprovalPresenceHeader').hidden=!approved;const body=$('sheSettingsPending'),query=$('sheApprovalSearch').value.trim().toLocaleLowerCase('ko-KR');body.replaceChildren();const shown=approvalAccounts.filter(u=>u.status===approvalFilter&&(!query||(u.name+' '+u.department).toLocaleLowerCase('ko-KR').includes(query)));for(const u of shown){const row=body.insertRow(),b=document.createElement('button');b.type='button';b.className='she-settings-name';b.textContent=u.name;b.addEventListener('click',()=>editPendingAccount(u));row.insertCell().append(b);row.insertCell().textContent=u.department||'—';row.insertCell().textContent=u.job_rank||'미설정';row.insertCell().textContent=u.status==='approved'?'승인 완료':'승인 대기';if(approved){const presence=row.insertCell();presence.dataset.presenceAccount=u.id;presence.style.whiteSpace='nowrap';presence.textContent='—';}}if(!shown.length){const td=body.insertRow().insertCell();td.colSpan=approved?5:4;td.textContent='표시할 계정이 없습니다.';}$('sheSecureMsg').textContent='조회 '+shown.length+'명';syncApprovalPresence();}
async function refreshPendingAccounts(){if(!canControlUsers()||settingsView!=='approval')return;const n=++settingsSerial;try{const users=await window.SHESEC.users();if(n!==settingsSerial||settingsView!=='approval'||!canControlUsers())return;approvalAccounts=users.filter(u=>u.status==='pending'||u.status==='approved');renderApprovalAccounts();if(approvalFilter==='approved')void refreshPresence();}catch(e){if(n===settingsSerial)$('sheSecureMsg').textContent='조회 실패: '+e.message;}}
function editPendingAccount(u){if(!canControlUsers()||approvalSaving||settingsView!=='approval')return;const existing=u.status==='approved';const editor=$('sheSettingsApprovalEditor');editor.replaceChildren();editor.hidden=false;const form=document.createElement('form');form.className='she-settings-editor';const heading=document.createElement('h3');heading.textContent=(existing?'인사정보 수정 · ':'가입 신청 정보 · ')+u.name;const label=(t,node)=>{const l=document.createElement('label');l.textContent=t;l.append(node);return l;};const dept=document.createElement('input');dept.value=u.department||'';dept.maxLength=100;dept.required=true;dept.setAttribute('list','sheKnownDepartments');const options=document.createElement('datalist');options.id='sheKnownDepartments';for(const name of [...new Set(approvalAccounts.filter(x=>x.status==='approved').map(x=>String(x.department||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'))){const o=document.createElement('option');o.value=name;options.append(o);}const rank=document.createElement('select');rank.add(new Option('직급을 선택하세요',''));for(const r of ['선임','책임','수석'])rank.add(new Option(r,r));rank.value=u.job_rank||'';rank.required=true;const actions=document.createElement('div');actions.className='she-settings-actions';const reject=document.createElement('button');reject.type='button';reject.textContent='가입 거절';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';const approve=document.createElement('button');approve.type='submit';approve.textContent=existing?'변경 저장':'가입 승인';approve.className='she-settings-primary';const sync=()=>approve.disabled=approvalSaving||!dept.value.trim()||!rank.value;dept.addEventListener('input',sync);rank.addEventListener('change',sync);cancel.onclick=()=>{if(!approvalSaving){editor.hidden=true;editor.replaceChildren();}};const save=async status=>{if(approvalSaving||!canControlUsers()||settingsView!=='approval')return;if(status==='approved'&&(!dept.value.trim()||!rank.value))return;if(!existing&&status==='rejected'&&!confirm(u.name+' 계정의 가입 요청을 거절하시겠습니까?'))return;approvalSaving=true;for(const x of [dept,rank,reject,cancel,approve])x.disabled=true;try{const r=existing?await window.SHESEC.editAccountProfile(u.id,dept.value.trim(),rank.value,u.department||'',u.job_rank||''):await window.SHESEC.approveAccount(u.id,dept.value.trim(),rank.value,status);if(!r?.verified)throw Error('서버 확인 필요');if(!canControlUsers()||settingsView!=='approval')return;editor.hidden=true;editor.replaceChildren();await refreshPendingAccounts();$('sheSecureMsg').textContent=u.name+' · '+(existing?'부서 및 직급 변경 완료':status==='approved'?'가입 승인 완료':'가입 거절 완료');}catch(e){$('sheSecureMsg').textContent='저장 실패: '+e.message;}finally{approvalSaving=false;for(const x of [dept,rank,reject,cancel])x.disabled=false;sync();}};form.addEventListener('submit',e=>{e.preventDefault();void save('approved');});reject.onclick=()=>void save('rejected');if(!existing)actions.append(reject);actions.append(cancel,approve);form.append(heading,label('부서',dept),options,label('직급',rank),actions);editor.append(form);sync();}
function stopUserTimer(){if(state.tabTimer){clearInterval(state.tabTimer);state.tabTimer=null;}presenceEpoch++;presencePending=null;presenceSnapshot=null;}
function closeSecureAdmin(){const panel=$('sheSecureAdmin');if(panel){panel.dispatchEvent(new Event('she:admin-close'));panel.hidden=true;}settingsSerial++;stopUserTimer();clearAdminAccess();}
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
let permissionResizeFrame=0;window.addEventListener('resize',()=>{if(permissionResizeFrame)return;permissionResizeFrame=requestAnimationFrame(()=>{permissionResizeFrame=0;if(settingsView==='permission'&&$('sheSecureAdmin')?.hidden===false)fitPermissionDepartment();});});
let permissionListGeneration=0;
async function refreshUsers(){
 if(!canControlUsers())return;
 const body=$('sheSecureUsers');if(!body)return;
 try{
  const generation=++permissionListGeneration;const users=await window.SHEPermissionV2.list();if(generation!==permissionListGeneration||!canControlUsers()||settingsView!=='permission')return;securityActorNames=new Map(users.map(u=>[u.id,u.name]));
  const fragment=document.createDocumentFragment();
  const visibleUsers=users.filter(u=>u.status==='approved'||($('sheSettingsIncludeBlocked')?.checked&&u.status==='blocked'));
  for(const u of visibleUsers){
   const row=document.createElement('tr');row.style.borderBottom='1px solid #e2e8f0';
   row.dataset.sheDirty='0';
   const markDirty=()=>{if(u.id!==state.current.id)row.dataset.sheDirty='1';};
   const cell=t=>{const td=row.insertCell();td.textContent=t||'';return td;};
   cell(u.name+(u.job_rank?' · '+u.job_rank:''));const deptCell=cell(''),deptText=document.createElement('span');deptText.className='she-perm-dept-text';deptText.textContent=u.department||'';deptCell.append(deptText);
   const mySelf=u.id===state.current.id||u.role==='super_admin';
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
   for(const m of window.SHEPermissionV2.modules.map(x=>x.id)){
    const view=document.createElement('input');view.type='checkbox';
    view.setAttribute('aria-label',m.toUpperCase()+' 열람 권한: '+u.name);
    view.checked=window.SHEPermissionV2.level(u.permissions,m,u.role)>0;
    const write=document.createElement('input');write.type='checkbox';
    write.setAttribute('aria-label',m.toUpperCase()+' 수정 권한: '+u.name);
    write.checked=window.SHEPermissionV2.level(u.permissions,m,u.role)===2&&!window.SHEPermissionV2.readonly.has(m);
    checks[m]={view,write};
    const sync=()=>{
      if(!view.checked)write.checked=false;
      write.disabled=mySelf||u.role==='super_admin'||role.value!=='admin'||!view.checked||window.SHEPermissionV2.readonly.has(m);
    };
    view.disabled=mySelf||u.role==='super_admin';
    view.addEventListener('change',()=>{sync();markDirty();});
    write.addEventListener('change',()=>{if(write.checked)view.checked=true;sync();markDirty();});
    const parent=window.SHEPermissionV2.groups.find(g=>g.keys.includes(m)).id;
    let permCell=row.querySelector('[data-perm-module="'+parent+'"]');
    if(!permCell){permCell=cell('');permCell.dataset.permModule=parent;}
    const inputs=document.createElement('div');inputs.hidden=true;inputs.append(view,write);permCell.append(inputs);
    checks[m].sync=sync;sync();
   }
   for(const g of window.SHEPermissionV2.groups)window.SHEPermissionV2.bindSummary(g.id,checks,role,row.querySelector('[data-perm-module="'+g.id+'"]'));status.addEventListener('change',markDirty);
   role.addEventListener('change',()=>{
    markDirty();
    for(const m of Object.keys(checks)){
      if(role.value==='worker')checks[m].view.checked=m==='safety';
      if(role.value!=='admin')checks[m].write.checked=false;
      checks[m].sync();
    }
   });
   const save=document.createElement('button');save.textContent='저장';save.disabled=mySelf;
   save.style.cssText='background:#1d6ce0;color:white;border-radius:7px;padding:7px 12px;font-weight:bold';
   save.onclick=async()=>{
    if(save.disabled||!canControlUsers())return;
    const submittedRole=role.value,submittedStatus=status.value;
    const perm=Object.fromEntries(Object.keys(checks).map(m=>[m,checks[m].view.checked?(submittedRole==='admin'&&checks[m].write.checked?2:1):0]));
    const controls=[role,status,...Object.values(checks).flatMap(c=>[c.view,c.write]),...row.querySelectorAll('button')];
    const disabledBefore=controls.map(c=>c.disabled);
    controls.forEach(c=>c.disabled=true);save.disabled=true;
    try{
     const result=await window.SHEPermissionV2.save(u,submittedRole,submittedStatus,perm);
     if(!canControlUsers()||!row.isConnected)return;
     const confirmed=result?.account;
     if(result?.verified!==true||confirmed?.id!==u.id){
       row.dataset.sheDirty='1';
       $('sheSecureMsg').textContent='⚠️ '+(result?.message||'저장 후 최신 서버 상태 확인이 필요합니다. 회원 목록을 새로고침하세요.');
       return;
     }
     u.role=confirmed.role;u.status=confirmed.status;u.permissions=confirmed.permissions;u.updated_at=confirmed.updated_at;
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
   const detail=document.createElement('button');detail.type='button';detail.textContent='세부 설정';detail.className='perm-v2-detail';detail.disabled=mySelf;detail.onclick=()=>window.SHEPermissionV2.openEditor({user:u,users,checks,role,onApply:markDirty,allowed:()=>canControlUsers()&&settingsView==='permission'&&row.isConnected&&!save.disabled});group.append(detail,save);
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
   const mobileLabels=['성명','부서','역할','상태','안전','보건','연명부','교육','동작'];
   Array.from(row.cells).forEach((td,i)=>{td.dataset.mobileLabel=mobileLabels[i]||'권한';});
   row.dataset.permSearch=(u.name+' '+(u.department||'')+' '+(u.job_rank||'')).toLowerCase();row.dataset.permRole=u.role;role.addEventListener('change',()=>{row.dataset.permRole=role.value;});fragment.appendChild(row);
  }
  body.replaceChildren(fragment);
  const filter=()=>{let n=0;const term=$('permV2Search').value.trim().toLowerCase(),r=$('permV2Role').value,m=$('permV2Module').value,l=$('permV2Level').value;for(const tr of body.rows){const levels=[...tr.querySelectorAll('[data-perm-module]')].filter(c=>!m||c.dataset.permModule===m).map(c=>c.querySelector('.perm-v2-level')?.textContent);const yes=(!term||tr.dataset.permSearch.includes(term))&&(!r||tr.dataset.permRole===r)&&(!l||levels.includes(l));tr.hidden=!yes;if(yes)n++;}$('permV2Count').textContent=n+'명 표시';};for(const id of ['permV2Search','permV2Role','permV2Module','permV2Level'])$(id).oninput=filter;filter();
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

function bindLegacy(){
 window.resetToHome=()=>applyPortalView('portal');
 window.openLoginSwitchModal=()=>{if(state.authorized)void showCurrentPermissions();else showGate();};
}
function attachEvents(){
 document.querySelectorAll('[data-she-module]').forEach(el=>el.addEventListener('click',()=>openModule(el.dataset.sheModule)));
 $('sheLogoutBtn')?.addEventListener('click',logout);
 $('sheV24PasswordChange')?.addEventListener('click',openPasswordChange);
 $('sheRefreshAccess')?.addEventListener('click',()=>checkAccess(true));
 document.addEventListener('she:session-reset',()=>{closeSecureAdmin();approvalAccounts=[];$('sheSecureUsers')?.replaceChildren();$('sheSettingsPending')?.replaceChildren();$('sheSettingsApprovalEditor')?.replaceChildren();document.querySelector('.she-settings-dialog')?.dispatchEvent(new Event('cancel',{cancelable:true}));});
 document.addEventListener('she:permission-hint',()=>{if(state.authorized)void checkAccess(true);});
 window.addEventListener('focus',()=>{if(state.authorized)checkAccess(true);});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.authorized)checkAccess(true);});
}
async function init(){
 document.body.classList.add('she-locked');
 initLoginForm();bindLegacy();attachEvents();reconcileHeader();
 await checkAccess(true);
}
window.SHEIndex=Object.freeze({hasAccess,canControlUsers,checkAccess,logout,isRiskView:()=>state.authorized&&state.view==='search',
 openModule,showPortal:()=>applyPortalView('portal'),refreshUsers,recordView:recordIndexView,
 canWrite:module=>state.authorized&&window.SHESEC.canWrite(state.current,module),
 closeDetailFromUI});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();




'use strict';

/*
 * HANYANG SHE - ROSTER 통합 운영 코드
 * 저장 규격: hanyang_safety_store.id = main_v1_roster_master
 *            items = [{ workerNo, name, ..., eduCommon, ... }]
 *            documents = [{ __schema: 'hanyang_roster_v1', ... }]
 * 브라우저 세션은 UI 이동용이며 인증 토큰이 아니다.
 * 운영 보안은 반드시 Supabase Auth 및 사용자별 RLS/서버 검증으로 강제해야 한다.
 */
const ROSTER_CONFIG = Object.freeze({
  url: 'https://ahmqthuympannqsrszvv.supabase.co',
  key: 'sb_publishable_K7UKB4Kn2wiijlqPBXZL0Q_NOt3frvV',
  table: 'hanyang_safety_store',
  usersRow: 'main_v12_users_master',
  rosterRow: 'main_v1_roster_master',
  sessionUser: 'hy_logged_user_session_v15',
  sessionAdmin: 'hy_admin_verified_session_v15',
  sessionSuper: 'hy_super_admin_verified_v15'
});

const FIELD_DEFS = [
  {key:"workerNo",label:"근로번호",width:110,placeholder:"근로번호"},
  {key:"name",label:"이름",width:72,placeholder:"이름"},
  {key:"birth",label:"생년월일",width:82,placeholder:"생년월일"},
  {key:"gender",label:"성별",width:48,placeholder:"성별"},
  {key:"blood",label:"혈액형",width:98,placeholder:"혈액형"},
  {key:"educationType",label:"교육구분",width:110,placeholder:"교육구분"},
  {key:"process",label:"공종",width:86,placeholder:"공종"},
  {key:"company",label:"업체명",width:100,placeholder:"업체명"},
  {key:"job",label:"직종",width:140,placeholder:"직종"},
  {key:"educationBatch",label:"차수",width:90,placeholder:"예: 8차"},
  {key:"educationStartDate",label:"교육시작일",width:140,placeholder:"YYYY-MM-DD"},
  {key:"samsungStartDate",label:"홍채등록일",width:140,placeholder:"YYYY-MM-DD"},
  {key:"phone",label:"연락처",width:140,placeholder:"연락처"},
  {key:"phoneModel",label:"기종",width:72,placeholder:"기종"},
  {key:"eduCommonSupervisor",label:"관리감독자 공통",width:150,placeholder:"YYYY-MM-DD 8h",css:"col-common-super edu-input"},
  {key:"eduCommonOther",label:"기타부서 공통",width:150,placeholder:"YYYY-MM-DD 8h",css:"col-common-other edu-input"},
  {key:"edu13ho",label:"운반",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-13ho edu-input"},
  {key:"edu38ho",label:"화재",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-38ho edu-input"},
  {key:"eduMsds",label:"MSDS",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-msds edu-input"},
  {key:"edu4ho",label:"인화성",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-4ho edu-input"},
  {key:"edu35ho",label:"허가",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-35ho edu-input"},
  {key:"edu2ho",label:"용접",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-2ho edu-input"},
  {key:"eduCrane",label:"크레인",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-crane edu-input"},
  {key:"eduClosed",label:"밀폐",width:125,placeholder:"YYYY-MM-DD 8h",css:"col-closed edu-input"},
  {key:"eduRegular",label:"정기안전교육",width:140,placeholder:"YYYY-MM-DD"},
  {key:"rehireDate",label:"재입사일자",width:140,placeholder:"YYYY-MM-DD"},
  {key:"resignDate",label:"퇴사일자",width:140,placeholder:"YYYY-MM-DD"},
  {key:"experienceUnder1",label:"건설업경력 1년미만 여부",width:205,placeholder:"건설업경력 1년미만 여부"},
  {key:"qualificationStatus",label:"자격현황(교육예정포함)",width:220,placeholder:"자격현황(교육예정포함)"},
  {key:"notes",label:"비고",width:116,placeholder:"비고"},
  {key:"employeeId",label:"직변",width:120,placeholder:"직변"}
];
const ROSTER_DISPLAY_EDU_KEYS = ["eduCommonSupervisor","eduCommonOther","edu13ho","edu38ho","eduMsds","edu4ho","edu35ho","edu2ho","eduCrane","eduClosed"];
const CORE_EDU_KEYS = ["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho","eduClosed","edu2ho","eduCrane"];
const EDU_KEYS = [...new Set([...CORE_EDU_KEYS,...ROSTER_DISPLAY_EDU_KEYS])];
const CLASS_TO_EDU = Object.freeze({
  'col-common':'eduCommon', 'col-13ho':'edu13ho', 'col-38ho':'edu38ho',
  'col-4ho':'edu4ho', 'col-35ho':'edu35ho', 'col-closed':'eduClosed',
  'col-crane':'eduCrane', 'col-2ho':'edu2ho','col-msds':'eduMsds','col-common-super':'eduCommonSupervisor','col-common-other':'eduCommonOther'
});

const rosterState = {
  client: null,
  authorized: false,
  isSuper: false,
  user: null,
  verifyPromise: null,
  lastVerifiedAt: 0,
  ready: false,
  hasServerRow: false,
  serverTimestamp: null,
  originalDocuments: [],
  dirty: false,
  revision: 0,
  saving: false,
  saveQueued: false,
  autosavePaused: false,
  mergeResync: false,
  debounceTimer: null,
  serverDataLoaded: false,
  readSerial:0, reloadInProgress:false, exportInProgress:false,
  serverEducationOver8: new Map()
};
const $ = (id) => document.getElementById(id);
// Split reading (roster-paged.js): when active the browser holds only the rows it shows.
function pagedRoster(){return window.EHSRosterPaged?.active?window.EHSRosterPaged:null;}
let rosterHealthFlags=new Map(),rosterHealthReady=false,rosterHealthOwner=null,rosterHealthPending=null,rosterHealthLast=0,rosterHealthSeq=0,rosterHealthFailed=false;
function rosterHealthAllowed(){
  return Boolean(rosterState.authorized&&rosterState.user&&window.SHESEC?.canWrite(rosterState.user,"roster")&&
    window.SHESEC?.profile?.id===rosterState.user.id&&window.SHESEC.canWrite(window.SHESEC.profile,"roster"));
}
function rosterHealthAvailable(){return rosterHealthAllowed()&&rosterHealthReady;}
function rosterHealthFlag(record){
  return rosterHealthAvailable()?rosterHealthFlags.get(record.uid)||'':'';
}
function rosterHealthLabel(record){
  const flag=rosterHealthFlag(record);
  return flag==='cleared'?'입사 가능 확인':flag?'보건관리 대상':'';
}
function patchRosterHealthCell(row,record){
  const cell=row._healthCell;if(!cell)return;
  const allowed=rosterHealthAllowed(),flag=rosterHealthFlag(record);
  cell.hidden=!allowed;cell.dataset.state=flag;
  cell.textContent=!allowed?'':rosterHealthAvailable()?(rosterHealthLabel(record)||'—'):rosterHealthFailed?'조회 실패':'확인 중';
}
function renderRosterHealthControls(){
  const allowed=rosterHealthAllowed(),ready=rosterHealthAvailable();
  $('rosterHealthHeader').hidden=!allowed;
  $('sheSmartHealthQuick').hidden=!ready;
  if(!allowed||!ready)document.querySelectorAll('.roster-health-badge,[data-roster-health-only]').forEach(n=>n.remove());
  if(rosterState.ready&&rosterState.authorized){
    rosterView.filterEpoch++;filterTable(false);
  }else document.querySelectorAll('#dataTable .roster-health-cell').forEach(n=>{n.hidden=true;n.textContent='';n.dataset.state='';});
}
function clearRosterHealth(){
  const changed=rosterHealthOwner!==null||rosterHealthReady||rosterHealthFlags.size>0;
  rosterHealthSeq++;rosterHealthOwner=null;rosterHealthReady=false;rosterHealthFailed=false;rosterHealthLast=0;rosterHealthFlags.clear();rosterHealthPending=null;
  if(changed||!$('rosterHealthHeader').hidden)renderRosterHealthControls();
}
async function refreshRosterHealth(force=false){
  if(!rosterHealthAllowed()||!window.SHESEC?.healthFollowup){clearRosterHealth();return;}
  const owner=rosterState.user.id;
  if(rosterHealthOwner!==owner){clearRosterHealth();rosterHealthOwner=owner;renderRosterHealthControls();}
  if(rosterHealthPending||(!force&&Date.now()-rosterHealthLast<30000))return;
  const seq=++rosterHealthSeq;
  const promise=(async()=>{
    try{
      const res=await window.SHESEC.healthFollowup.flags();
      if(seq!==rosterHealthSeq||!rosterHealthAllowed()||rosterState.user.id!==owner)return;
      const next=new Map((res.flags||[]).filter(x=>typeof x.worker_uid==='string'&&['hold','retest','results','cleared'].includes(x.status)).map(x=>[x.worker_uid,x.status==='cleared'?'cleared':'hold']));
      const changed=!rosterHealthReady||next.size!==rosterHealthFlags.size||[...next].some(([k,v])=>rosterHealthFlags.get(k)!==v);
      rosterHealthFlags=next;rosterHealthReady=true;rosterHealthFailed=false;rosterHealthLast=Date.now();
      if(changed)renderRosterHealthControls();
    }catch(error){
      if(seq!==rosterHealthSeq)return;
      if(!rosterHealthAllowed()||error.status===401||error.status===403){clearRosterHealth();return;}
      rosterHealthFlags.clear();rosterHealthReady=false;rosterHealthFailed=true;rosterHealthLast=Date.now();renderRosterHealthControls();
    }
  })();
  rosterHealthPending=promise;
  try{await promise;}finally{if(rosterHealthPending===promise)rosterHealthPending=null;}
}
document.addEventListener('she:session-reset',()=>{clearRosterHealth();rosterState.readSerial++;rosterView.selected.clear();rosterView.selectedFilteredCount=0;});

function displayAccess(title, detail, isMaintenance = false) {
  window.SHEWorkspace?.clear();
  rosterState.authorized = false;
  rosterState.readSerial++;
  window.closeRosterPersonPopup?.();
  rosterState.isSuper = false;
  clearRosterHealth();
  document.documentElement.classList.add('roster-locked');
  $('rosterAccessOverlay').removeAttribute('data-ehs-entry-pending');
  $('rosterAccessTitle').textContent = title;
  $('rosterAccessText').textContent = detail;
  $('rosterAccessOverlay').hidden = false;
  $('rosterAccessOverlay').dataset.maintenance = String(isMaintenance);
}

function unlockAccess() {
  $('rosterAccessOverlay').hidden = true;
  document.documentElement.classList.remove('roster-locked');
}

function normalizeBirth6(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 8 && /^(19|20)/.test(digits) ? digits.slice(2,8) : digits.slice(0,6);
}

function sessionUser() {
  try { return JSON.parse(sessionStorage.getItem(ROSTER_CONFIG.sessionUser) || 'null'); }
  catch (_) { return null; }
}

function serverUserMatches(users, candidate) {
  if (!candidate || !candidate.name) return null;
  const clean = text => String(text || '').replace(/\s/g, '').trim();
  const sessionId = String(candidate.id ?? '').trim();
  const birth = normalizeBirth6(candidate.birth || candidate.dob || candidate.birthDate);
  return users.find(u => {
    if (!u || clean(u.name) !== clean(candidate.name)) return false;
    const id = String(u.id ?? '').trim();
    const serverBirth = normalizeBirth6(u.birth || u.dob || u.birthDate);
    if (sessionId && id && sessionId !== id) return false;
    if (birth && serverBirth && birth !== serverBirth) return false;
    return Boolean((sessionId && id && sessionId === id) || (birth && serverBirth && birth === serverBirth));
  }) || null;
}

function isApproved(user) {
  return Boolean(user && user.status === 'approved' &&
    user.allowed !== false && user.blocked !== true && user.isBlocked !== true);
}

async function verifyRosterAccess(force = false) {
  if (rosterState.verifyPromise) return rosterState.verifyPromise;
  if (!force && rosterState.authorized && Date.now()-rosterState.lastVerifiedAt < 10000) return true;
  rosterState.verifyPromise = (async () => {
    try {
      const result = await window.SHESEC.guard('roster', true);
      if (!result.ok) {
        rosterState.authorized = false;
        displayAccess(result.reason === 'maintenance' ? '서버 점검 중' : 'ROSTER 접근 제한',
          '승인된 ROSTER 권한 관리자만 접속할 수 있습니다. EHS 플랫폼에서 로그인하세요.',
          result.reason === 'maintenance');
        return false;
      }
      if(rosterState.user?.id&&rosterState.user.id!==result.profile.id)window.closeRosterPersonPopup?.();
      rosterState.user = result.profile;
      window.SHEWorkspace?.apply(result.profile);
      rosterState.authorized = true;
      rosterState.isSuper = result.profile.role === 'super_admin';
      applyRosterWritePermissions();
      rosterState.lastVerifiedAt = Date.now();
      $('rosterAuthBadge').textContent = rosterState.isSuper ? '최고관리자' :
        `ROSTER 관리자 · ${result.profile.name}`;
      unlockAccess(); void refreshRosterHealth(); return true;
    } catch (error) {
      rosterState.authorized = false;
      console.error('ROSTER 권한 확인 오류',error);
      displayAccess('서버 인증 실패','Supabase 인증 또는 RLS 설정을 확인하세요.');
      return false;
    }
  })();
  try { return await rosterState.verifyPromise; }
  finally { rosterState.verifyPromise = null; }
}

function canEditRoster() {
  return rosterState.authorized && window.SHESEC.canWrite(rosterState.user,"roster");
}
function applyRosterWritePermissions() {
  const allowed=canEditRoster();
  $('rosterNewcomer').hidden=!allowed;
  document.querySelectorAll('#tableBody input[data-field],#tableBody input[data-edu-part]').forEach(input=>{input.readOnly=!allowed;});
  document.querySelectorAll('[data-on-click="addNewRow"],[data-on-click="deleteSelectedRows"],[data-on-click="saveRoster"],[data-click-opens="excelUpload"],[data-click-opens="overwriteExcelUpload"]').forEach(button=>{
    button.disabled=!allowed;
    button.title=allowed?'':'ROSTER 열람 전용: 수정 권한 없음';
  });
}
function requireRosterEdit() {
  if(!requireAccess())return false;
  if(!canEditRoster()){setSaveStatus('열람 전용: ROSTER 수정 권한이 없습니다.','error');return false;}
  return true;
}

function requireAccess() {
  if (!rosterState.authorized || !rosterState.ready) {
    alert('연명부 접근 권한이 없거나 데이터 로딩 중입니다.');
    return false;
  }
  return true;
}

function setSaveStatus(text, kind = 'neutral') {
  const node = $('rosterSaveStatus');
  node.textContent = text;
  node.dataset.kind = kind;
}

function getTodayDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}

function strictDate(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
  const dt = new Date(y, mo - 1, day);
  return dt.getFullYear() === y && dt.getMonth() === mo-1 && dt.getDate() === day ? dt : null;
}

function addCalendarMonths(date, monthCount) {
  const start = new Date(date.getFullYear(), date.getMonth() + monthCount, 1);
  const maxDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  start.setDate(Math.min(date.getDate(), maxDay));
  return start;
}

// V17: 동일한 날짜·교육시간을 1,000명 이상에게 반복 파싱하지 않도록 공통 결과 캐싱.
// 날짜 변경 시 캐시가 무효화되며, 원본 교육 문자열은 변경하지 않습니다.
const rosterEducationCache = new Map();
// Keep the existing 4096-entry ceiling; evict oldest entries in small batches instead of flushing every hit.
function trimRosterDerivedCache(cache) {
  if(cache.size<4096)return;
  const keys=cache.keys();
  for(let i=0;i<256;i++){const next=keys.next();if(next.done)break;cache.delete(next.value);}
}
function parseEducation(raw,key) {
  const value = String(raw || '').trim(),noExpiry=key==='eduMsds',cacheKey=noExpiry?'MSDS\u0000'+value:value;
  const hit = rosterEducationCache.get(cacheKey);
  if(hit)return hit;
  const dateMatch = value.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const hourMatch = value.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*h\b/i);
  const date = dateMatch ? strictDate(dateMatch[1]) : null;
  const hours = hourMatch ? Number(hourMatch[1]) : 0;
  const completed = hours >= 8;
  const dueDate = date && !noExpiry ? addCalendarMonths(date, 2) : null;
  const today = rosterView.todayDate || strictDate(getTodayDate());
  const expired = !completed && Boolean(dueDate && today && dueDate <= today);
  const soon = !completed && Boolean(dueDate && today && dueDate > today && (dueDate.getTime() - today.getTime()) <= 7*86400000);
  const parsed={ date, hours, completed, dueDate, expired, soon };
  trimRosterDerivedCache(rosterEducationCache);
  rosterEducationCache.set(cacheKey,parsed);
  return parsed;
}

function rosterEducationParts(value){
  const m=String(value??'').trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
  return m?{date:m[1],hours:m[2]}:{date:'',hours:''};
}
function paintRosterEducationParts(input,reset=false){
  const p=input?._rosterParts;if(!p)return;
  if(reset){const v=rosterEducationParts(input.value);p.date.value=v.date;p.hours.value=v.hours;for(const el of [p.date,p.hours])el.classList.remove('roster-invalid');}
  for(const el of [p.date,p.hours]){
    for(const cls of ['status-completed','status-under','status-expired'])el.classList.toggle(cls,input.classList.contains(cls));
  }
}
function restoreRosterEducationDraft(input,uid,key){
  const p=input?._rosterParts,d=rosterView.pendingEducationParts.get(uid+'::'+key);if(!p||!d)return;
  p.date.value=d.date;p.hours.value=d.hours;
  for(const el of [p.date,p.hours])el.classList.add('roster-invalid');
}
function appendRosterEducationParts(row,td,input,field){
  const date=document.createElement('input'),hours=document.createElement('input');
  for(const [el,part,placeholder] of [[date,'date','YYYY-MM-DD'],[hours,'hours','h']]){
    el.type='text';el.className='edu-input roster-edu-part';el.dataset.eduKey=field.key;el.dataset.eduPart=part;el.placeholder=placeholder;
    el.readOnly=!canEditRoster();el.autocomplete='off';el.setAttribute('aria-label',field.label+' '+(part==='date'?'교육일자':'교육시간'));
  }
  hours.inputMode='decimal';date.maxLength=10;hours.maxLength=6;
  input.type='hidden';input.hidden=true;input.style.display='none';td.append(date);
  td.classList.add('roster-date-column');
  const hc=row.insertCell();hc.classList.add('roster-hours-column');hc.append(hours);
  input._rosterParts={date,hours,hc};paintRosterEducationParts(input,true);restoreRosterEducationDraft(input,row.dataset.uid,field.key);
}
function commitRosterEducationPart(target){
  const row=target.closest('tr'),key=target.dataset.eduKey,rec=rosterView.byId.get(row?.dataset.uid),input=row?._rosterInputs?.[key],p=input?._rosterParts;
  if(!rec||!p||!canEditRoster()||(key==='eduCrane'&&isWelderJob(rec.job)))return;
  const draftKey=rec.uid+'::'+key;
  const date=p.date.value.trim(),h=p.hours.value.trim().replace(/\s*h$/i,''),hours=Number(h);
  if(h&&hours===0){rosterView.pendingEducationParts.delete(draftKey);paintRosterEducationParts(input,true);if(rosterState.dirty)markDirty();return;}
  if((date||h)&&(!strictDate(date)||!/^\d+(?:\.\d+)?$/.test(h)||!Number.isFinite(hours)||hours<=0||hours>8)){
    rosterView.pendingEducationParts.set(draftKey,{date:p.date.value,hours:p.hours.value});
    for(const el of [p.date,p.hours])el.classList.add('roster-invalid');
    setSaveStatus('교육일자와 0 초과 8 이하 시간을 모두 입력해야 반영됩니다.','error');return;
  }
  const hadDraft=rosterView.pendingEducationParts.delete(draftKey);
  const value=date?date+' '+hours+'h':'';
  if(rec[key]!==value){rec[key]=value;syncRosterCommon(rec);input.value=value;invalidateRecordCache(rec.uid);markDirty();}
  else if(hadDraft&&rosterState.dirty)markDirty();
  updateInputColor(input);paintRosterEducationParts(input,true);applyOccupationRulesToRow(row);
  clearTimeout(rosterView.editFilterTimer);rosterView.editFilterTimer=setTimeout(()=>filterTable(false),140);
}
function updateInputColor(input) {
  if (!input || input.dataset.eduPart || !input.classList.contains('edu-input')) return;
  const parsed = parseEducation(input.value,input.dataset.field);
  input.classList.remove('status-completed','status-under','status-expired');
  if (input.value.trim()) input.classList.add(parsed.completed ? 'status-completed' : parsed.expired ? 'status-expired' : 'status-under');
  paintRosterEducationParts(input);
}

function validateEduInput(input) {
  if (!input) return;
  const before = input.value;
  let value = String(before).trim();
  // 0시간은 유효한 교육 이수 내역이 아니므로, 이미 존재하던 값을 보존한다.
  if (/^(?:(?:\d{4}-\d{2}-\d{2})\s+)?0+(?:\.0+)?\s*h?$/i.test(value)) {
    input.value = input.dataset.beforeFocus || '';
    updateInputColor(input);
    input.classList.remove('roster-invalid');
    applyOccupationRulesToRow(input.closest('tr'));
    if (input.value !== before) markDirty();
    return true;
  }
  if (value) {
    if (/^\d{1,2}\s*h?$/i.test(value)) {
      value = getTodayDate() + ' ' + value.replace(/h/i,'').trim() + 'h';
    } else if (/^\d{4}-\d{2}-\d{2}\s+\d{1,2}\s*h?$/i.test(value)) {
      const parts = value.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2})\s*h?$/i);
      value = `${parts[1]} ${parts[2]}h`;
    }
    const exact = value.match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
    if (!exact || !strictDate(exact[1]) || (Number(exact[2]) > 8 && input.dataset.beforeFocus!==before) || Number(exact[2]) < 0) {
      alert('교육 입력값을 확인해 주세요. 예: 2026-11-18 8h (시간 0~8h)');
      input.value = before;
      input.classList.add('roster-invalid');
      updateInputColor(input);
      applyOccupationRulesToRow(input.closest('tr'));
      return false;
    }
  }
  input.value = value;
  input.classList.remove('roster-invalid');
  updateInputColor(input);
  applyOccupationRulesToRow(input.closest('tr'));
  if (before !== value) markDirty();
  return true;
}

/* 직종별 교육 규칙: 표시용 경고/해당 없음 문구는 절대 DB 필드값으로 저장하지 않는다.
 * V14에서는 재사용 중인 화면 행의 상태 변화가 있을 때만 DOM을 수정한다. */
function isWelderJob(job) {
  return normalizeRosterJob(job) === '용접공';
}
function isConfinedWatcherJob(job) {
  return normalizeRosterJob(job) === '밀폐작업감시자';
}
function hasValidEducationEntry(value) {
  const match = String(value ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
  if (!match || !strictDate(match[1])) return false;
  const hours = Number(match[2]);
  return Number.isFinite(hours) && hours > 0;
}
function applyOccupationRulesToRow(row) {
  if (!row) return;
  const inputs = row._rosterInputs;
  const job = inputs?.job?.value ?? row.querySelector('[data-field="job"]')?.value ?? '';
  const crane = inputs?.eduCrane ?? row.querySelector('[data-field="eduCrane"]');
  const closed = inputs?.eduClosed ?? row.querySelector('[data-field="eduClosed"]');
  const welding = isWelderJob(job);
  const required = isConfinedWatcherJob(job) && !hasValidEducationEntry(closed?.value);
  if (crane && row._rosterCraneRestricted !== welding) {
    const cell = crane.parentElement;
    if (welding) {
      let label = row._rosterCraneLabel;
      if (!label) {
        label = document.createElement('span');
        label.className = 'roster-crane-na';
        label.textContent = '해당사항 없음';
        row._rosterCraneLabel = label;
        cell.appendChild(label);
      } else {
        label.hidden = false;
      }
      crane.disabled = true;
      crane.hidden = true;
      crane.style.display = 'none';
      cell.classList.add('roster-na-cell');
    } else {
      if (row._rosterCraneLabel) row._rosterCraneLabel.hidden = true;
      crane.disabled = false;
      crane.hidden = Boolean(crane._rosterParts);
      crane.style.display = crane._rosterParts?'none':'';
      cell.classList.remove('roster-na-cell');
    }
    if(crane._rosterParts){for(const part of [crane._rosterParts.date,crane._rosterParts.hours]){part.disabled=welding;part.hidden=welding;part.style.display=welding?'none':'';}}
    row._rosterCraneRestricted = welding;
  }
  if (closed && row._rosterEducationRequired !== required) {
    const cell = closed.parentElement;
    if (required) {
      let marker = row._rosterWarningMarker;
      if (!marker) {
        marker = document.createElement('span');
        marker.textContent = '필수교육 미이수';
        marker.setAttribute('role','status');
        row._rosterWarningMarker = marker;
        cell.appendChild(marker);
      }
      marker.classList.add('roster-required-warning');
      marker.hidden = false;
      closed.placeholder = '필수교육 미이수';
      closed.classList.add('roster-required-input');
      cell.classList.add('roster-required-edu');
      closed.title = '밀폐작업감시자 필수교육 미이수 — 유효한 날짜와 교육시간을 입력하세요.';
    } else {
      if (row._rosterWarningMarker) {
        row._rosterWarningMarker.hidden = true;
        row._rosterWarningMarker.classList.remove('roster-required-warning');
      }
      closed.placeholder = 'YYYY-MM-DD 8h';
      closed.classList.remove('roster-required-input');
      cell.classList.remove('roster-required-edu');
      closed.title = '';
    }
    row._rosterEducationRequired = required;
  }
}


function rosterCommonKey(job){
  return ['관리감독자(협력사)','공사관리자(협력사)'].includes(String(job??'').normalize('NFKC').replace(/[\s\u200B-\u200D\uFEFF]/g,''))?'eduCommonSupervisor':'eduCommonOther';
}
function syncRosterCommon(record){
  record.eduCommon=String(record[rosterCommonKey(record.job)]??'').trim();
  return record;
}
function normalizeRecord(record) {
  const source = record && typeof record === 'object' ? record : {};
  const output = {};
  for (const field of FIELD_DEFS) {
    const val = source[field.key];
    output[field.key] = typeof val === 'string' ? val : (val == null ? '' : String(val));
  }
  // The canonical eduCommon is the existing education/iris/health integration field.
  // Server education completion writes that value; mirror it into the current role only.
  const roleKey=rosterCommonKey(output.job);
  const canonical=String(source.eduCommon??'').trim();
  // Legacy construction-manager imports routed the canonical common course to Other.
  // Transfer only an exact duplicate with an empty target; never erase a distinct historical value.
  if(roleKey==='eduCommonSupervisor'&&String(output.job??'').normalize('NFKC').replace(/[\s\u200B-\u200D\uFEFF]/g,'')==='공사관리자(협력사)'&&canonical&&!output.eduCommonSupervisor.trim()&&output.eduCommonOther.trim()===canonical){
    output.eduCommonSupervisor=canonical;output.eduCommonOther='';
  }
  if(Object.hasOwn(source,'eduCommon'))output[roleKey]=canonical;
  syncRosterCommon(output);
  if(Array.isArray(source.employmentHistory))output.employmentHistory=source.employmentHistory.map(entry=>({...entry}));
  const id = source.uid || source._uid || source.id;
  output.uid = typeof id === 'string' && id.length < 100 ? id : makeUid();
  return output;
}

function makeUid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`;
}

function readServerRecords(row) {
  const candidates = [row && row.items, row && row.documents && row.documents[0] && row.documents[0].roster,
    row && row.documents && row.documents[0] && row.documents[0].workers];
  const records = candidates.find(v => Array.isArray(v) && v.length) ||
    candidates.find(v => Array.isArray(v));
  if (!records) return [];
  // renderRows()에서 정규화하므로 서버 수신 단계의 2중 전체 레코드 복제를 생략한다.
  return records.filter(r => r && typeof r === 'object');
}

/* V14: 메모리 데이터 + 인덱스 캐시 + 조건증분검색 + 고정 크기 DOM 행 풀 */
const rosterView = {
  records: [], byId: new Map(), byIndex: new Map(), cache: new Map(), searchIndex: new Map(),
  filtered: [], selected: new Set(), pendingEducationParts:new Map(), selectedFilteredCount:0, page: 0, pageSize: 25, virtualStart:0,virtualHeights:new Map(),virtualOffsets:[0],virtualSource:null,virtualMobile:null,virtualRaf:0,virtualObserver:null,virtualOpen:new Set(),virtualMeasureRaf:0,
  searchTimer: null, editFilterTimer:null, lastDay: '', todayDate:null, lastFilterMs: 0, lastRenderMs: 0,
  filterEpoch: 0, lastFilterEpoch: -1, lastFilterSignature: '', lastSearchQuery: '',
  lastPageSignature: '', dateSortKey:'', dateSortDirection:1,
};
function invalidateRecordCache(uid) {
  rosterView.cache.delete(uid);
  rosterView.searchIndex.delete(uid);
  rosterView.filterEpoch++;
  pagedRoster()?.touch(uid);
}
function recordSearchText(rec) {
  const cached = rosterView.searchIndex.get(rec.uid);
  if (cached !== undefined) return cached;
  const phoneDisplay=formatRosterPhone(rec.phone);
  const text = [...FIELD_DEFS.map(field => rec[field.key] || ''),phoneDisplay,phoneDisplay.replace(/-/g,'')].join('\u0001').normalize('NFKC').toLowerCase();
  rosterView.searchIndex.set(rec.uid, text);
  return text;
}
function normalizeRosterJob(value) {
  return String(value ?? '').normalize('NFKC').replace(/[\s\u00a0\u200b-\u200d\u2060\ufeff]/g, '').trim();
}
// Display-only mapping; never changes the stored educationType value.
function applyRosterEducationTypeColor(element, value) {
  if (!element) return;
  const type = String(value ?? '').normalize('NFKC').trim();
  if (['입문','수료','보수'].includes(type)) element.dataset.educationType = type;
  else delete element.dataset.educationType;
}
function createRow(record) {
  const data = record;
  const row = document.createElement('tr');
  row.dataset.uid = data.uid;
  // De-emphasize the entire row whenever a resignation date is entered.
  // The row remains fully editable; visual state never changes server data.
  row.classList.toggle('she-roster-resigned',rosterCurrentlyResigned(data));
  const checkCell = row.insertCell();
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'row-checkbox';
  checkbox.checked = rosterView.selected.has(data.uid);
  checkbox.setAttribute('aria-label', `선택: ${data.name || data.workerNo || '신규 인원'}`);
  row._rosterCheckbox = checkbox;
  row._rosterInputs = Object.create(null);
  const checkHit = document.createElement("label");
  checkHit.className = "roster-check-hit";
  checkHit.appendChild(checkbox);
  checkCell.appendChild(checkHit);
  const numberCell=row.insertCell(),numberButton=document.createElement('button');
  numberButton.type='button';numberButton.className='roster-person-number';numberButton.title='근로자 상세정보 보기';
  numberButton.textContent=String((rosterView.byIndex.get(data.uid)??0)+1);numberButton.setAttribute('aria-label',numberButton.textContent+' '+(data.name||'근로자')+' 상세정보 보기');
  numberCell.append(numberButton);row._rosterNumberButton=numberButton;
  for (const f of FIELD_DEFS) {
    const td = row.insertCell();td.dataset.rosterField=f.key;
    if(['educationStartDate','samsungStartDate','eduRegular','rehireDate','resignDate'].includes(f.key))td.classList.add('roster-date-column');
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.field = f.key;
    input.className = f.css || '';
    input.placeholder = f.placeholder || '';
    input.value = f.key==='phone'?formatRosterPhone(data.phone):(data[f.key] || '');
    if(f.key==='phone')input.inputMode='tel';
    input.readOnly = !canEditRoster();
    input.autocomplete = 'off';
    if (f.key === 'workerNo') input.maxLength = 32;
    if(f.key==='educationBatch'){input.maxLength=5;input.title='차수 직접 지정 (예: 8 또는 8차)';input.setAttribute('aria-label','차수');td.classList.add('roster-batch-cell');}
    if (f.key === 'notes') input.title = '특이사항 기록';
    if (f.key === 'notes') input.setAttribute('aria-label', '비고');
    td.appendChild(input);
    row._rosterInputs[f.key] = input;
    if (ROSTER_DISPLAY_EDU_KEYS.includes(f.key)) appendRosterEducationParts(row,td,input,f);
    if (EDU_KEYS.includes(f.key)) updateInputColor(input);
    if (f.key === 'educationType') applyRosterEducationTypeColor(input, input.value);
    if(f.key==='samsungStartDate'){
      const healthCell=row.insertCell();healthCell.className='roster-health-cell';row._healthCell=healthCell;
      patchRosterHealthCell(row,data);
    }
  }
  // 기존 입력 필드를 그대로 사용하면서 모바일에서만 상세 항목을 펼칩니다.
  const headers = Array.from(document.querySelectorAll('#dataTable thead th'));
  Array.from(row.cells).forEach((td,i) => { td.dataset.mobileLabel = headers[i]?.textContent.trim() || '선택'; });
  row._rosterInputs.educationBatch.closest('td').dataset.mobileLabel='차수';
  for(const key of ROSTER_DISPLAY_EDU_KEYS){const input=row._rosterInputs[key],p=input?._rosterParts;if(p)p.hc.dataset.mobileLabel=FIELD_DEFS.find(f=>f.key===key).label+' (h)';}
  row.dataset.mobileOpen = 'false';
  const mobileToggle = document.createElement('button');
  mobileToggle.type = 'button';
  mobileToggle.className = 'roster-mobile-toggle';
  mobileToggle.textContent = '상세 보기';
  mobileToggle.setAttribute('aria-expanded','false');
  mobileToggle.setAttribute('aria-label', (data.name || data.workerNo || '근로자') + ' 상세 보기');
  mobileToggle.addEventListener('click', () => {
    const expanded = row.dataset.mobileOpen !== 'true';
    row.dataset.mobileOpen = String(expanded);
    if(expanded)rosterView.virtualOpen.add(row.dataset.uid);else rosterView.virtualOpen.delete(row.dataset.uid);
    mobileToggle.textContent = expanded ? '접기' : '상세 보기';
    mobileToggle.setAttribute('aria-expanded', String(expanded));
  });
  row._rosterInputs.name.closest('td').appendChild(mobileToggle);
  applyOccupationRulesToRow(row);
  return row;
}
function collectRows() {
  // 모든 페이지의 수정사항을 포함한다. DOM에 나타난 행만 추출하지 않는다.
  return rosterView.records.map(normalizeRecord);
}
function rebuildRosterIndex() {
  rosterView.byId.clear();
  rosterView.byIndex.clear();
  rosterView.cache.clear();
  rosterView.searchIndex.clear();
  rosterView.filterEpoch++;
  rosterView.lastFilterEpoch = -1;
  rosterView.records.forEach((rec, i) => {
    if (!rec.uid || rosterView.byId.has(rec.uid)) rec.uid = makeUid();
    rosterView.byId.set(rec.uid, rec);
    rosterView.byIndex.set(rec.uid, i);
  });
}
function renderRows(records) {
  rosterView.records = records.map(normalizeRecord);
  rosterView.selected.clear();rosterView.pendingEducationParts.clear();
  rosterView.page = 0;
  rosterView.virtualHeights.clear();rosterView.virtualOpen.clear();resetRosterVirtualScroll();
  rebuildRosterIndex();
  updateFilterDropdowns();
  filterTable();
}
function todayCacheInvalidation() {
  const day = getTodayDate();
  if (rosterView.lastDay !== day) {
    rosterView.lastDay = day;
    rosterView.todayDate = strictDate(day);
    rosterView.cache.clear();
    rosterEducationCache.clear();
    rosterView.filterEpoch++;
    // 날짜가 바뀌면 기존 화면의 만료 교육 색상도 최신 기준으로 즉시 갱신.
    document.querySelectorAll('#tableBody .edu-input').forEach(updateInputColor);
  }
}
// Month bounds are identical for every worker on a given calendar day.
// Keep only one small cache entry; recalculate on date change.
let rosterEducationWindow=null;
function rosterEducationBounds(today){
  const stamp=today?.getTime()??null;
  if(!rosterEducationWindow||rosterEducationWindow.stamp!==stamp){
    rosterEducationWindow={stamp,oneMonthEnd:today?addCalendarMonths(today,1).getTime():null,twoMonthsEnd:today?addCalendarMonths(today,2).getTime():null};
  }
  return rosterEducationWindow;
}
function recordState(record) {
  if (!rosterView.todayDate) todayCacheInvalidation();
  const existing = rosterView.cache.get(record.uid);
  if (existing) return existing;
  const welding = isWelderJob(record.job);
  let expired = false, soon = false, earliestDue = Number.MAX_SAFE_INTEGER;
  let month1 = false, month2 = false, earliestUpcomingDue = Number.MAX_SAFE_INTEGER;
  const today = rosterView.todayDate || strictDate(getTodayDate());
  const {oneMonthEnd,twoMonthsEnd}=rosterEducationBounds(today);
  for (const key of CORE_EDU_KEYS) {
    if (welding && key === 'eduCrane') continue;
    const edu = parseEducation(record[key]);
    if (edu.expired || edu.soon) {
      if (edu.expired) expired = true;
      if (edu.soon) soon = true;
      if (edu.dueDate) earliestDue = Math.min(earliestDue, edu.dueDate.getTime());
    }
    // Upcoming-only windows: overdue or 8h-completed courses are excluded.
    // Calendar months are clamped (e.g. Jan 31 + 1 month -> Feb 28/29).
    if (!edu.completed && edu.dueDate && today && edu.dueDate > today) {
      const due = edu.dueDate.getTime();
      if (due <= oneMonthEnd) month1 = true;
      if (due <= twoMonthsEnd) {
        month2 = true;
        earliestUpcomingDue = Math.min(earliestUpcomingDue,due);
      }
    }
  }
  const resigned = rosterCurrentlyResigned(record);
  const cached = {
    get search(){return recordSearchText(record);},
    resigned, expired, soon, month1, month2, earliestDue, earliestUpcomingDue, welding
  };
  rosterView.cache.set(record.uid, cached);
  return cached;
}
/* V13: 행 재사용(리사이클링). 검색마다 25×25개의 입력 노드를 재생성하지 않는다. */
function patchRosterRow(row, record) {
  // Rows are recycled during pagination/search, so reset the resignation style
  // for each current worker, not only when constructing a fresh table row.
  row.classList.toggle('she-roster-resigned',rosterCurrentlyResigned(record));
  const readOnly=!canEditRoster();
  if(row._rosterInputs)Object.values(row._rosterInputs).forEach(input=>{if(input.readOnly!==readOnly)input.readOnly=readOnly;if(input._rosterParts)for(const p of [input._rosterParts.date,input._rosterParts.hours])p.readOnly=readOnly;});
  const changedWorker = row.dataset.uid !== record.uid;
  if (changedWorker) {
    row.dataset.uid = record.uid;
    row.dataset.mobileOpen = String(rosterView.virtualOpen.has(record.uid));
    const toggle = row.querySelector('.roster-mobile-toggle');
    if (toggle) {
      toggle.textContent = row.dataset.mobileOpen==='true'?'접기':'상세 보기';
      toggle.setAttribute('aria-expanded',row.dataset.mobileOpen);
      toggle.setAttribute('aria-label',(record.name || record.workerNo || '근로자') + ' 상세 보기');
    }
  }
  const check = row._rosterCheckbox;
  if (check) {
    const shouldCheck = rosterView.selected.has(record.uid);
    if (check.checked !== shouldCheck) check.checked = shouldCheck;
    if (changedWorker) check.setAttribute('aria-label', `선택: ${record.name || record.workerNo || '신규 인원'}`);
  }
  const number = String((rosterView.byIndex.get(record.uid) ?? 0) + 1);
  if(row._rosterNumberButton){row._rosterNumberButton.textContent=number;row._rosterNumberButton.setAttribute('aria-label',number+' '+(record.name||'근로자')+' 상세정보 보기');}
  let rulesChanged = changedWorker;
  for (const field of FIELD_DEFS) {
    const input = row._rosterInputs[field.key];
    if (!input) continue;
    const nextValue = field.key==='phone'?formatRosterPhone(record.phone):(record[field.key] || '');
    if(['phone','resignDate','rehireDate'].includes(field.key)&&!changedWorker&&document.activeElement===input&&canEditRoster())continue;
    if (changedWorker) {
      input.classList.remove('roster-invalid');
      delete input.dataset.beforeFocus;
    }
    if (input.value !== nextValue) {
      input.value = nextValue;
      if (field.key === 'job' || field.key === 'eduClosed') rulesChanged = true;
      if (EDU_KEYS.includes(field.key)){updateInputColor(input);paintRosterEducationParts(input,true);}
    } else if (changedWorker && EDU_KEYS.includes(field.key)) {
      // 이전 레코드가 남긴 교육시간 색상을 다른 근로자에게 누출하지 않는다.
      updateInputColor(input);paintRosterEducationParts(input,true);
    }
    if(input._rosterParts)restoreRosterEducationDraft(input,record.uid,field.key);
    // Reused rows must never retain the previous worker's education type color.
    if (field.key === 'educationType') applyRosterEducationTypeColor(input, nextValue);
  }
  patchRosterHealthCell(row,record);
  if (rulesChanged) applyOccupationRulesToRow(row);
}
function rosterVirtualScroller(){return document.querySelector('.table-container');}
function resetRosterVirtualScroll(){rosterView.virtualStart=0;rosterView.virtualSource=null;const el=rosterVirtualScroller();if(el)el.scrollTop=0;}
function rosterVirtualOffsets(){
  const mobile=matchMedia('(max-width:767px)').matches;
  if(rosterView.virtualMobile!==mobile){rosterView.virtualMobile=mobile;rosterView.virtualHeights.clear();}
  const guess=mobile?132:62,rows=rosterView.filtered,a=new Array(rows.length+1);
  a[0]=0;let total=0;
  const paged=pagedRoster();
  for(let i=0;i<rows.length;i++){total+=rosterView.virtualHeights.get(paged?rows.uidAt(i):rows[i].uid)||guess;a[i+1]=total;}
  rosterView.virtualOffsets=a;rosterView.virtualSource=rosterView.filtered;
}
function rosterVirtualIndex(y){
  const a=rosterView.virtualOffsets;let lo=0,hi=a.length-1;
  while(lo<hi){const mid=Math.floor((lo+hi+1)/2);if(a[mid]<=y)lo=mid;else hi=mid-1;}
  return Math.min(Math.max(0,a.length-2),lo);
}
function rosterVirtualSpacer(id,height){
  const el=$(id);height=Math.max(0,height);el.hidden=height===0;
  el.firstElementChild.firstElementChild.colSpan=$('dataTable').tHead.rows[0].cells.length;
  el.style.setProperty('--roster-spacer',height+'px');
}
function rosterVirtualSpacers(){
  const a=rosterView.virtualOffsets,start=rosterView.virtualStart,end=start+$('tableBody').rows.length;
  rosterVirtualSpacer('rosterVirtualTop',a[start]||0);
  rosterVirtualSpacer('rosterVirtualBottom',(a.at(-1)||0)-(a[end]||0));
}
function rosterVirtualMeasure(){
  const scroller=rosterVirtualScroller(),tbody=$('tableBody');
  if(!scroller?.clientHeight||!tbody.rows.length)return;
  if(rosterView.virtualSource!==rosterView.filtered)rosterVirtualOffsets();
  const anchor=rosterVirtualIndex(scroller.scrollTop),old=rosterView.virtualOffsets[anchor]||0;
  let changed=false;
  const gap=rosterView.virtualMobile?parseFloat(getComputedStyle(tbody).rowGap)||0:0;
  for(const row of tbody.rows){const h=row.getBoundingClientRect().height;if(h>0&&Math.abs((rosterView.virtualHeights.get(row.dataset.uid)||0)-(h+gap))>.5){rosterView.virtualHeights.set(row.dataset.uid,h+gap);changed=true;}}
  if(!changed)return;rosterVirtualOffsets();rosterVirtualSpacers();
  if(anchor>0)scroller.scrollTop+=rosterView.virtualOffsets[anchor]-old;
}
function scheduleRosterVirtualMeasure(){
  if(rosterView.virtualMeasureRaf)return;
  rosterView.virtualMeasureRaf=requestAnimationFrame(()=>{rosterView.virtualMeasureRaf=0;rosterVirtualMeasure();});
}
function scheduleRosterVirtualScroll(){
  if(rosterView.virtualRaf)return;
  rosterView.virtualRaf=requestAnimationFrame(()=>{rosterView.virtualRaf=0;const el=rosterVirtualScroller();if(!el?.clientHeight)return;
    if(rosterView.virtualSource!==rosterView.filtered)rosterVirtualOffsets();
    const index=rosterVirtualIndex(el.scrollTop),start=rosterView.virtualStart,last=rosterVirtualIndex(el.scrollTop+el.clientHeight);
    if((index<start+3&&start>0)||last>=start+rosterView.pageSize-3){
      const next=Math.max(0,Math.min(Math.max(0,rosterView.filtered.length-rosterView.pageSize),index-4));
      if(next!==start){rosterView.virtualStart=next;showRosterPage();}
    }
  });
}
function showRosterPage(){
  const began=performance.now(),count=rosterView.filtered.length,tbody=$('tableBody');
  if(rosterView.virtualSource!==rosterView.filtered||rosterView.virtualMobile!==matchMedia('(max-width:767px)').matches)rosterVirtualOffsets();
  const start=rosterView.virtualStart=Math.max(0,Math.min(Math.max(0,count-rosterView.pageSize),rosterView.virtualStart));
  const paged=pagedRoster();
  if(paged&&!paged.ensure(start,start+rosterView.pageSize))return;
  const slice=rosterView.filtered.slice(start,start+rosterView.pageSize),wanted=new Set(slice.map(r=>r.uid)),current=new Map([...tbody.rows].map(row=>[row.dataset.uid,row]));
  const active=document.activeElement,focused=active?.closest?.('#tableBody tr');
  if(focused&&!wanted.has(focused.dataset.uid))active.blur();
  const spare=[];
  for(const row of [...tbody.rows])if(!wanted.has(row.dataset.uid)){rosterView.virtualObserver?.unobserve(row);row.remove();spare.push(row);}
  for(let i=0;i<slice.length;i++){
    const rec=slice[i];let row=current.get(rec.uid);
    if(!row){row=spare.pop()||createRow(rec);patchRosterRow(row,rec);rosterView.virtualObserver?.observe(row);}
    else if(row!==focused||document.activeElement!==active)patchRosterRow(row,rec);
    if(tbody.rows[i]!==row){if(row===focused&&document.activeElement===active)active.blur();tbody.insertBefore(row,tbody.rows[i]||null);}
  }
  rosterVirtualSpacers();
  $('rowCount').textContent=String(count);$('rosterTotalCount').textContent=String(paged?paged.total:rosterView.records.length);
  $('rosterPageInfo').textContent=count?`${start+1}~${start+slice.length}명 표시 / 총 ${count.toLocaleString('ko-KR')}명`:'검색 결과 없음';
  $('rosterSelectedCount').textContent=`선택 ${rosterView.selected.size}명`;
  updateSelectAllCheck();rosterView.lastRenderMs=performance.now()-began;
  if(!rosterView.virtualObserver&&typeof ResizeObserver==='function'){
    rosterView.virtualObserver=new ResizeObserver(scheduleRosterVirtualMeasure);
    for(const row of tbody.rows)rosterView.virtualObserver.observe(row);
    rosterView.virtualObserver.observe(rosterVirtualScroller());
  }
  scheduleRosterVirtualMeasure();
}
function rosterScrollToIndex(index){
  if(index<0)return;if(rosterView.virtualSource!==rosterView.filtered)rosterVirtualOffsets();
  rosterView.virtualStart=Math.max(0,Math.min(index,rosterView.filtered.length-rosterView.pageSize));
  showRosterPage();const el=rosterVirtualScroller();if(el)el.scrollTop=rosterView.virtualOffsets[index]||0;
}
function updateSelectAllCheck() {
  const checkbox = $('selectAll');
  const total = rosterView.filtered.length;
  const selected = rosterView.selectedFilteredCount;
  checkbox.checked = total > 0 && selected === total;
  checkbox.indeterminate = selected > 0 && selected < total;
  checkbox.title = '현재 검색 결과 전체 선택 (화면 밖 포함)';
}

function markDirty() {
  if (!rosterState.ready || !canEditRoster()) return;
  rosterState.dirty = true;
  rosterState.revision++;
  // 타이핑 중에는 동일한 저장 상태 텍스트를 수백 번 재렌더링하지 않는다.
  if ($('rosterSaveStatus').dataset.kind !== 'pending')
    setSaveStatus('● 변경사항 저장 대기', 'pending');
  if (rosterState.autosavePaused) return;
  clearTimeout(rosterState.debounceTimer);
  rosterState.debounceTimer = setTimeout(() => saveRoster(false), 1700);
}

function validateRecordsForSave(items,rowNumber=index=>index+1) {
  // 동일한 교육 이수값/날짜는 파일 전체에서 한 번만 검증하되, 오류 행 번호는 그대로 보고합니다.
  const eduValid=new Map(),dateValid=new Map();
  for (let index=0; index<items.length; index++) {
    const row = items[index];
    if(rosterBatchValue(row.educationBatch)===null)throw new Error(rowNumber(index)+'번째 행의 차수 형식 오류');
    for (const key of EDU_KEYS) {
      const val = String(row[key] || '').trim();
      if (!val) continue;
      let valid=eduValid.get(val);
      if(valid===undefined){
        const match=val.match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
        valid=Boolean(match&&strictDate(match[1])&&Number.isFinite(Number(match[2]))&&Number(match[2])>0);
        eduValid.set(val,valid);
      }
      if(!valid || (parseEducation(val).hours>8 && rosterState.serverEducationOver8.get(row.uid+'::'+key)!==val))throw new Error(`${rowNumber(index)}번째 행의 교육 입력 형식이 올바르지 않습니다: ${val}`);
    }
    for (const key of ['resignDate', 'rehireDate', 'samsungStartDate','educationStartDate','eduRegular']) {
      const val = String(row[key] || '').trim();
      if(val){
        if(!dateValid.has(val))dateValid.set(val,Boolean(strictDate(val)));
        if(!dateValid.get(val))throw new Error(`${rowNumber(index)}번째 행의 날짜를 확인해 주세요: ${val}`);
      }
    }
  }
}

function showSaveError(error) {
  console.error('ROSTER 저장 실패:', error);
  setSaveStatus('저장 실패 · 변경사항 미저장', 'error');
}

// Mere focus is not a write. Deferred date/batch inputs must still be protected
// before their change/focusout event commits them to the canonical record.
function rosterFocusedInput(){
  const input=document.activeElement;
  return input?.matches?.('#tableBody input[data-field],#tableBody input[data-edu-part],#tableBody select,#tableBody textarea')?input:null;
}
function rosterFocusedDraft(){
  const input=rosterFocusedInput();
  if(!input||input.readOnly||input.disabled)return false;
  const key=input.dataset.field,rec=rosterView.byId.get(input.closest('tr')?.dataset.uid);
  if(!rec||!key)return false;
  const stored=key==='phone'?formatRosterPhone(rec[key]):String(rec[key]??'');
  return String(input.value??'')!==stored;
}
function rosterAutoSyncSafe(){
  return rosterState.authorized&&rosterState.ready&&!rosterState.reloadInProgress&&!rosterView.pendingEducationParts.size&&!rosterState.dirty&&!rosterState.saving&&!rosterState.importing&&!rosterState.autosavePaused&&
    !document.querySelector('dialog[open]:not(#rosterPersonPopup)')&&!rosterFocusedDraft();
}
function rosterReadStillCurrent(serial,revision,base,owner,drafts){
  return rosterState.authorized&&rosterState.readSerial===serial&&rosterState.revision===revision&&
    rosterState.serverTimestamp===base&&rosterState.user?.id===owner&&!rosterState.saving&&!rosterState.importing&&
    !rosterFocusedDraft()&&JSON.stringify([...rosterView.pendingEducationParts])===drafts;
}
async function loadRoster(accessAlreadyVerified = false,automatic=false) {
  if (automatic&&!rosterAutoSyncSafe()) return false;
  if(rosterState.saving||rosterState.importing)return false;
  const serial=++rosterState.readSerial,revision=rosterState.revision,base=rosterState.serverTimestamp;
  // After a merged save the screen lacks the other administrator's changes even
  // though its timestamp is current: always read and apply the full server copy.
  const forced=rosterState.mergeResync;
  const drafts=JSON.stringify([...rosterView.pendingEducationParts]);
  if (!accessAlreadyVerified && !(await verifyRosterAccess(true))) return false;
  const owner=rosterState.user?.id;
  if(!rosterReadStillCurrent(serial,revision,base,owner,drafts))return false;
  if (!automatic) setSaveStatus('서버 연명부 불러오는 중…');
  if(globalThis.EHSRosterPaged){
    const handled=await globalThis.EHSRosterPaged.load({automatic,serial,revision,base,owner,drafts});
    if(handled!==null)return handled;
    if(!rosterReadStillCurrent(serial,revision,base,owner,drafts))return false;
  }
  const query=rosterState.client.from(ROSTER_CONFIG.table)
    .select('id,items,documents,updated_at').eq('id', ROSTER_CONFIG.rosterRow);
  // Compatibility: old bridge versions still perform the original full copy.
  if(automatic&&!forced&&typeof base==='string'&&typeof query.ifUnchanged==='function')query.ifUnchanged(base);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  // A local edit can start while a server read is in flight. Never apply it then.
  if(!rosterReadStillCurrent(serial,revision,base,owner,drafts))return false;
  if (automatic&&(!rosterAutoSyncSafe()||rosterState.revision!==revision||rosterState.serverTimestamp!==base)) return false;
  if (automatic&&!forced&&data?.updated_at===base) {rosterLastCatchup=Date.now();return true;}
  if ((automatic||rosterState.hasServerRow)&&!data) throw Error('서버 연명부를 확인할 수 없어 화면 자료를 유지합니다.');
  // A changed result may recycle the focused row to a different worker. Release
  // focus first, then recheck in case a blur handler committed a local edit.
  const focused=automatic?rosterFocusedInput():null;
  const focusUid=focused?.closest('tr')?.dataset.uid,focusField=focused?.dataset.field,focusPart=focused?.dataset.eduPart,focusEduKey=focused?.dataset.eduKey;
  if(focused){
    focused.blur();
    if(!rosterAutoSyncSafe()||rosterState.revision!==revision||rosterState.serverTimestamp!==base)return false;
  }
  rosterState.hasServerRow = Boolean(data);
  rosterState.serverTimestamp = data?.updated_at ?? null;
  rosterState.originalDocuments = Array.isArray(data?.documents) ? data.documents : [];
  rosterState.ready = true;
  rosterState.serverDataLoaded = true;
  rosterState.dirty = false;
  rosterState.autosavePaused = false;
  rosterState.mergeResync = false;
  const loaded=data?readServerRecords(data):[];
  rosterState.serverEducationOver8.clear();
  for(const row of loaded){
    const uid=row.uid||row._uid||row.id;
    if(uid)for(const key of EDU_KEYS){const val=String(key===rosterCommonKey(row.job)&&Object.hasOwn(row,'eduCommon')?row.eduCommon:row[key]||'').trim();if(parseEducation(val).hours>8)rosterState.serverEducationOver8.set(uid+'::'+key,val);}
  }
  if(automatic){
    const previousSelected=new Set(rosterView.selected),page=rosterView.page;
    const scrollers=[...document.querySelectorAll('.table-container,.table-scroll,.table-wrap')].map(el=>[el,el.scrollTop,el.scrollLeft]);
    const scrollX=window.scrollX,scrollY=window.scrollY;
    rosterView.records=loaded.map(normalizeRecord);rebuildRosterIndex();
    rosterView.selected=new Set([...previousSelected].filter(uid=>rosterView.byId.has(uid)));
    rosterView.page=page;updateFilterDropdowns();filterTable(false);
    for(const [el,top,left] of scrollers){el.scrollTop=top;el.scrollLeft=left;}
    window.scrollTo(scrollX,scrollY);
    if(focusUid&&rosterView.byId.has(focusUid)&&!document.querySelector('dialog[open]')){
      const sameRow=[...$('tableBody').rows].find(row=>row.dataset.uid===focusUid);
      const sameInput=focusPart?sameRow?._rosterInputs?.[focusEduKey]?._rosterParts?.[focusPart]:sameRow?._rosterInputs?.[focusField];
      sameInput?.focus({preventScroll:true});
    }
  }else renderRows(loaded);
  rosterLastCatchup=Date.now();
  setSaveStatus(data ? `✓ 서버 동기화 완료 · ${new Date().toLocaleTimeString('ko-KR')}` : '서버에 저장된 연명부 없음 · 새로 등록 가능', 'success');
  return true;
}

async function saveRoster(manual = true) {
  if (!requireAccess()) return false;
  if(rosterView.pendingEducationParts.size){setSaveStatus('교육일자·시간 미완성 입력을 먼저 확인하세요.','error');if(manual)alert('교육일자와 시간 입력을 완료하거나 이전 값을 복원해 주세요.');return false;}
  if (!window.SHESEC.canWrite(rosterState.user,"roster")) {
    setSaveStatus('조회 전용 계정은 연명부를 수정할 수 없습니다.', 'error');
    return false;
  }
  clearTimeout(rosterState.debounceTimer);
  if (rosterState.saving) { rosterState.saveQueued = true; return false; }
  if (!rosterState.dirty) {
    if (manual) setSaveStatus('✓ 저장할 변경사항이 없습니다.', 'success');
    return true;
  }
  if (rosterState.mergeResync) {
    // The last save was merged with another administrator's changes. Saving this
    // screen now could undo them, so keep the input on screen and require a reload.
    rosterState.autosavePaused = true;
    setSaveStatus('다른 관리자의 변경과 병합 저장됨 · 현재 입력은 화면에 유지 · 엑셀 백업 후 새로고침하세요.', 'error');
    if (manual) alert('직전 저장이 다른 관리자의 변경과 병합되었습니다.\n현재 화면에는 그 변경이 반영되지 않아 저장을 멈췄습니다.\n현재 입력을 엑셀로 백업한 뒤 새로고침하세요.');
    return false;
  }
  rosterState.saving = true;
  const revision = rosterState.revision;
  try {
    if (!(await verifyRosterAccess(true))) throw new Error('서버 권한 재검증에 실패했습니다.');
    const paged = pagedRoster();
    if (paged) {
      let result;
      try { result = await paged.save(); }
      catch (error) {
        if (error?.status !== 409) throw error;
        rosterState.autosavePaused = true;
        throw new Error('다른 사용자가 연명부를 먼저 변경했거나 서버 쓰기 권한이 없습니다. 새로고침 전 현재 작업내용을 엑셀로 백업하세요.');
      }
      rosterState.serverTimestamp = result.updated_at;
      if (result.merged) rosterSyncPending.add('roster');
      if (rosterState.revision === revision || !paged.pending()) {
        rosterState.dirty = false;
        setSaveStatus(result.merged ? '✓ 서버 저장 완료 · 다른 관리자 변경과 병합 · 최신 자료 불러오는 중' : `✓ 서버 저장 완료 · ${new Date().toLocaleTimeString('ko-KR')}`, 'success');
      } else rosterState.saveQueued = true;
      return true;
    }
    const items = collectRows();
    validateRecordsForSave(items);
    const nowIso = new Date().toISOString();
    const meta = {
      ...(rosterState.originalDocuments[0] || {}),
      __schema: 'hanyang_roster_v1',
      updatedBy: rosterState.user?.name || '',
      updatedAt: nowIso,
      itemCount: items.length,
      educationKeys: EDU_KEYS.slice(),
      expiryRule: 'incomplete_and_education_date_plus_2_calendar_months',
      completeRule: 'at_least_8h'
    };
    const documents = [meta, ...rosterState.originalDocuments.slice(1)];
    const payload = {items, documents, updated_at:nowIso};
    setSaveStatus('서버에 저장 중…');
    let saved;
    if (rosterState.hasServerRow) {
      let query = rosterState.client.from(ROSTER_CONFIG.table)
        .update(payload).eq('id',ROSTER_CONFIG.rosterRow);
      query = rosterState.serverTimestamp === null
        ? query.is('updated_at',null)
        : query.eq('updated_at',rosterState.serverTimestamp);
      // "merged" opts in to the server's item-level merge (bridge sends merge:true).
      const response = await query.select('updated_at,documents,merged');
      if (response.error) throw response.error;
      if (!Array.isArray(response.data) || response.data.length !== 1) {
        rosterState.autosavePaused = true;
        throw new Error('다른 사용자가 연명부를 먼저 변경했거나 서버 쓰기 권한이 없습니다. 새로고침 전 현재 작업내용을 엑셀로 백업하세요.');
      }
      saved = response.data[0];
    } else {
      const response = await rosterState.client.from(ROSTER_CONFIG.table).insert({
        id:ROSTER_CONFIG.rosterRow, documents, items, users:[], updated_at:nowIso
      }).select('updated_at,documents').single();
      if (response.error) {
        rosterState.autosavePaused = true;
        throw response.error;
      }
      saved = response.data;
      rosterState.hasServerRow = true;
    }
    rosterState.serverTimestamp = saved.updated_at;
    rosterState.originalDocuments = Array.isArray(saved.documents) ? saved.documents : documents;
    if (saved.merged === true) rosterState.mergeResync = true;
    if (rosterState.revision === revision) {
      rosterState.dirty = false;
      setSaveStatus(saved.merged === true ? '✓ 서버 저장 완료 · 다른 관리자 변경과 병합 · 최신 자료 불러오는 중' : `✓ 서버 저장 완료 · ${new Date().toLocaleTimeString('ko-KR')}`, 'success');
    } else {
      rosterState.saveQueued = true;
    }
    return true;
  } catch (error) {
    showSaveError(error);
    if (error?.partial) setSaveStatus(`${error.partial.total.toLocaleString('ko-KR')}건 중 ${error.partial.saved.toLocaleString('ko-KR')}건 저장 · 나머지는 화면에 남아 있음 · 다시 저장하세요`, 'error');
    if (manual) alert(`연명부 저장에 실패했습니다.\n${error.message || String(error)}\n저장되지 않은 데이터는 화면에 남아 있습니다.`);
    return false;
  } finally {
    rosterState.saving = false;
    if ((rosterState.mergeResync || pagedRoster() && rosterSyncPending.has('roster')) && !rosterState.dirty) scheduleRosterSync(['roster']);
    if (rosterState.saveQueued && !rosterState.autosavePaused && rosterState.authorized) {
      rosterState.saveQueued = false;
      if (rosterState.dirty) {
        clearTimeout(rosterState.debounceTimer);
        rosterState.debounceTimer = setTimeout(() => saveRoster(false), 400);
      }
    }
  }
}

async function reloadRoster() {
  if(rosterState.reloadInProgress||rosterState.saving||rosterState.importing)return;
  if ((rosterState.dirty||rosterView.pendingEducationParts.size||rosterFocusedDraft()) && !confirm('저장되지 않은 변경사항이 있습니다. 서버 데이터를 다시 불러오면 해당 변경사항이 사라집니다. 계속할까요?')) return;
  rosterState.reloadInProgress=true;
  try {
    if(await loadRoster())void refreshRosterHealth(true);
    else if(rosterState.authorized)setSaveStatus('새로고침 미반영 · 현재 입력 및 화면 유지','pending');
  } catch (error) { showSaveError(error); alert('서버 새로고침 실패: ' + (error.message || String(error))); }
  finally{rosterState.reloadInProgress=false;}
}
function rosterSelectionNotice(total,visible){
  const outside=Math.max(0,total-visible);
  return outside?'현재 조회 범위 밖 선택 '+outside+'명 포함 (조회 내 '+visible+'명 / 전체 '+total+'명)\n':'';
}

function applyDateToSelected(className,loaded=false) {
  if (!requireRosterEdit()) return;
  const paged=pagedRoster();
  if(paged&&!loaded&&rosterView.selected.size){
    // The chosen workers may never have been on screen: read exactly those first.
    paged.rowsOf([...rosterView.selected]).then(()=>applyDateToSelected(className,true),error=>alert('선택한 인원을 불러오지 못했습니다. '+(error.message||String(error))));
    return;
  }
  if(rosterView.pendingEducationParts.size)return alert('교육일자·시간 미완성 입력을 먼저 확인하세요.');
  const key = CLASS_TO_EDU[className];
  if (!key) return;
  const targets = [...rosterView.selected].map(uid => rosterView.byId.get(uid)).filter(Boolean);
  if (!targets.length) return alert('교육을 일괄 입력할 작업자를 먼저 선택해 주세요.');
  const notice=rosterSelectionNotice(targets.length,rosterView.selectedFilteredCount);
  if(notice&&!confirm(notice+'선택된 전체 인원에게 교육값을 입력하시겠습니까?'))return;
  const hour = $('quickHourSelect').value || '8h';
  const value = `${getTodayDate()} ${hour}`;
  let applied = 0, excluded = 0;
  for (const record of targets) {
    if (key === 'eduCrane' && isWelderJob(record.job)) { excluded++; continue; }
    const actualKey=key==='eduCommon'?rosterCommonKey(record.job):key;
    if (record[actualKey] !== value) {
      record[actualKey] = value;syncRosterCommon(record);
      invalidateRecordCache(record.uid);
      applied++;
    }
  }
  if (applied) { markDirty(); filterTable(false); }
  alert(`${applied}명에게 [${value}] 값을 입력했습니다.${excluded ? ` 용접공 등 제한 대상 ${excluded}명은 제외했습니다.` : ''} 저장 상태를 확인해 주세요.`);
}
function toggleSelectAll(source) {
  const paged=pagedRoster();if(paged)return void paged.selectAll(source.checked);
  for (const rec of rosterView.filtered) {
    if (source.checked) rosterView.selected.add(rec.uid);
    else rosterView.selected.delete(rec.uid);
  }
  rosterView.selectedFilteredCount = source.checked ? rosterView.filtered.length : 0;
  // 화면 내 체크박스만 동기화. 화면 밖 선택도 유지됨.
  document.querySelectorAll('#tableBody .row-checkbox').forEach(cb => { cb.checked = source.checked; });
  updateSelectAllCheck();
  $('rosterSelectedCount').textContent = `선택 ${rosterView.selected.size}명`;
}
function deleteSelectedRows() {
  if (!requireRosterEdit()) return;
  const count = rosterView.selected.size;
  if (!count) return alert('삭제할 인원을 선택해 주세요.');
  if (!confirm(rosterSelectionNotice(count,rosterView.selectedFilteredCount)+`선택한 ${count}명의 근로자 정보를 삭제하시겠습니까?`)) return;
  for(const k of rosterView.pendingEducationParts.keys())if(rosterView.selected.has(k.split('::')[0]))rosterView.pendingEducationParts.delete(k);
  const paged=pagedRoster();
  if(paged)paged.removeSelected();
  else{
    rosterView.records = rosterView.records.filter(rec => !rosterView.selected.has(rec.uid));
    rosterView.selected.clear();
    rebuildRosterIndex();
  }
  updateFilterDropdowns();
  filterTable(false);
  markDirty();
  // A confirmed deletion is a discrete action, not a typing burst.
  if(!rosterState.autosavePaused)void saveRoster(false);
}
function populateSelect(selectId, values) {
  const select = $(selectId);
  const nextItems = [...values].sort((a,b) => a.localeCompare(b, 'ko'));
  const signature = JSON.stringify(nextItems);
  if (select._lastSignature === signature) return;
  const previous = select.value;
  const title = select.options[0]?.textContent || '전체';
  const options = [new Option(title, ''), ...nextItems.map(item => new Option(item,item))];
  select.replaceChildren(...options);
  if (nextItems.includes(previous)) select.value = previous;
  select._lastSignature = signature;
}
function updateFilterDropdowns() {
  const paged=pagedRoster();if(paged)return paged.paintFacets();
  const company = new Set(), job = new Set(), process = new Set(), batches = new Set();
  // One pass; do not allocate a second roster-sized array for batch options.
  for (const rec of rosterView.records) {
    if (rec.company) company.add(rec.company.trim());
    if (rec.job) job.add(rec.job.trim());
    if (rec.process) process.add(rec.process.trim());
    const batch=rosterBatchValue(rec.educationBatch);if(batch)batches.add(batch);
  }
  populateSelect('filterCompany', company);
  populateSelect('filterJob', job);
  populateSelect('filterProcess', process);
  populateRosterBatchFilter(batches);
}
function populateRosterBatchFilter(batches){
  const select=$('filterBatch'),previous=select.value;
  if(!batches){batches=new Set();for(const rec of rosterView.records){const v=rosterBatchValue(rec.educationBatch);if(v)batches.add(v);}}
  const values=[...batches].sort((a,b)=>parseInt(a)-parseInt(b));
  const signature=JSON.stringify(values);if(select._lastSignature===signature)return;
  select.replaceChildren(new Option('전체 차수',''),...values.map(v=>new Option(v,v)),new Option('미등록','__empty'));
  if(previous==='__empty'||values.includes(previous))select.value=previous;
  select._lastSignature=signature;
}
/* 교육시간은 교육별 원본 기록의 정확한 시수로 판단합니다(합산·이상/이하 기준 아님).
 * 예: 2026-11-18 4h는 4h 선택에만 일치하며 날짜가 없는 기록은 제외합니다. */
const exactEducationHourCache=new Map();
function matchesEducationHours(value, hours) {
  const raw=String(value ?? '').trim();
  if(!exactEducationHourCache.has(raw)){
    const match=raw.match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
    const parsed=match&&strictDate(match[1])?Number(match[2]):null;
    trimRosterDerivedCache(exactEducationHourCache);
    exactEducationHourCache.set(raw,parsed);
  }
  const parsed=exactEducationHourCache.get(raw);
  return parsed!==null&&parsed===hours;
}
/* V14: 먼저 빠른 텍스트 비교를 하고, 필요한 경우에만 교육 상태/날짜를 계산한다.
 * 검색어를 연속으로 입력할 때는 직전 결과만 대상으로 좁혀 검사한다.
 * 필터 변경 또는 데이터 변경 시에는 자동으로 전체 데이터를 다시 검사한다. */
function rosterDateSort(records,key,direction,byIndex){
 if(key==='__no'){
  return records.map(record=>({record,index:byIndex.get(record.uid)??0}))
  .sort((a,b)=>(a.index-b.index)*direction).map(x=>x.record);
 }
 const dateKey=record=>{
  const raw=String(record[key]??"").trim();
  if(key==="educationBatch"){
    const match=raw.normalize("NFKC").match(/^([1-9]\d{0,3})\s*차?$/);
    return match?Number(match[1]):null;
  }
  const date=['eduCommon','eduCommonSupervisor','eduCommonOther'].includes(key)?raw.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1]:raw;
  return strictDate(date)?.getTime()??null;
 };
 return records.map(record=>({record,date:dateKey(record),index:byIndex.get(record.uid)??0}))
 .sort((a,b)=>a.date===null?(b.date===null?a.index-b.index:1):b.date===null?-1:((a.date-b.date)*direction||a.index-b.index))
 .map(x=>x.record);
}
function toggleRosterDateSort(key){
  if(rosterView.dateSortKey!==key){rosterView.dateSortKey=key;rosterView.dateSortDirection=1;}
  else if(rosterView.dateSortDirection===1)rosterView.dateSortDirection=-1;
  else {rosterView.dateSortKey='';rosterView.dateSortDirection=1;}
  for(const [field,id,label] of [['__no','sortRosterNo','NO'],['educationBatch','sortEducationBatch','차수'],['eduCommonSupervisor','sortEduCommonSupervisor','관리감독자 공통'],['eduCommonOther','sortEduCommon','기타부서 공통'],['samsungStartDate','sortSamsungStart','홍채등록일']]){
    const button=$(id),on=rosterView.dateSortKey===field,asc=rosterView.dateSortDirection===1;
    button.querySelector('span').textContent=on?(asc?'▲':'▼'):'↕';
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',label+(on?(asc?' 내림차순 정렬':' 기본 정렬 복원'):' 오름차순 정렬'));
    button.closest('th').setAttribute('aria-sort',on?(asc?'ascending':'descending'):'none');
  }
  filterTable();
}
function filterTable(resetPage = true) {
  const began = performance.now();
  todayCacheInvalidation();
  const paged=pagedRoster();if(paged)return paged.filter(resetPage);
  const query = $('searchInput').value.normalize('NFKC').toLowerCase().trim();
  const company = $('filterCompany').value;
  const batch = $('filterBatch').value;
  const job = $('filterJob').value;
  const process = $('filterProcess').value;
  const resign = $('filterResign').value;
  const due = $('filterDueDate').value;
  const filterHourValue = $('filterEducationHours').value;
  const selectedHour = Number(filterHourValue) || 0;
  const eduFilters = Array.from(document.querySelectorAll('.edu-filter:checked'))
    .map(el => CLASS_TO_EDU[el.value]).filter(Boolean);
  const signature = [company, batch, job, process, resign, due, selectedHour, rosterView.dateSortKey, rosterView.dateSortDirection, ...eduFilters].join('\u0002');
  const progressive = Boolean(query && rosterView.lastSearchQuery &&
    query.startsWith(rosterView.lastSearchQuery) &&
    signature === rosterView.lastFilterSignature &&
    rosterView.lastFilterEpoch === rosterView.filterEpoch);
  const source = progressive ? rosterView.filtered : rosterView.records;
  const checkEducation = eduFilters.length > 0;
  const checkState = Boolean(due);
  const matches = [];
  let selectedCount=0;
  for (const rec of source) {
    if (company && rec.company !== company) continue;
    if(batch && (batch==='__empty'?Boolean(rosterBatchValue(rec.educationBatch)):rosterBatchValue(rec.educationBatch)!==batch))continue;
    if (job && rec.job !== job) continue;
    if (process && rec.process !== process) continue;
    if (query && !recordSearchText(rec).includes(query)) continue;
    if (checkEducation) {
      // Multiple selected education types keep their existing AND semantics.
      // With a time filter, every selected education type must have that exact hour.
      let educationMatch = true;
      for (const key of eduFilters) {
        if ((key === 'eduCrane' && isWelderJob(rec.job)) ||
            !hasValidEducationEntry(rec[key]) ||
            (selectedHour && !matchesEducationHours(rec[key],selectedHour))) {
          educationMatch = false;
          break;
        }
      }
      if (!educationMatch) continue;
    } else if (selectedHour) {
      // No education type selected: any eligible education column may match.
      const welding = isWelderJob(rec.job);
      if (!EDU_KEYS.some(key =>
          !(welding && key === 'eduCrane') && matchesEducationHours(rec[key],selectedHour))) continue;
    }
    // Resignation-only filtering must not populate the per-worker education cache.
    if(resign==='active'||resign==='resigned'){
      const resigned=rosterView.cache.get(rec.uid)?.resigned??rosterCurrentlyResigned(rec);
      if(resign==='active'?resigned:!resigned)continue;
    }
    if (checkState) {
      const state = recordState(rec);
      if (due === 'expired' && !state.expired) continue;
      if (due === 'soon' && !state.soon) continue;
      if (due === 'month1' && !state.month1) continue;
      if (due === 'month2' && !state.month2) continue;
      if (due === 'active' && state.expired) continue;
    }
    matches.push(rec);
    if(rosterView.selected.has(rec.uid))selectedCount++;
  }
  if (['expired','soon','month1','month2'].includes(due)) {
    const dateField = due === 'month1' || due === 'month2' ? 'earliestUpcomingDue' : 'earliestDue';
    matches.sort((a,b) => recordState(a)[dateField] - recordState(b)[dateField]);
  }
  rosterView.filtered = rosterView.dateSortKey ? rosterDateSort(matches,rosterView.dateSortKey,rosterView.dateSortDirection,rosterView.byIndex) : matches;
  rosterView.selectedFilteredCount = selectedCount;
  rosterView.lastSearchQuery = query;
  rosterView.lastFilterSignature = signature;
  rosterView.lastFilterEpoch = rosterView.filterEpoch;
  if (resetPage) {rosterView.page=0;resetRosterVirtualScroll();}
  rosterView.lastFilterMs = performance.now() - began;
  showRosterPage();
  document.dispatchEvent(new Event("she:roster-view-updated"));
}

function bindRosterSearchInput(input,run,cancel=()=>{}){
  let composing=false;
  input.addEventListener('compositionstart',()=>{composing=true;cancel();});
  input.addEventListener('compositionend',()=>{composing=false;run();});
  input.addEventListener('input',event=>{if(!composing&&!event.isComposing)run();});
}
function debounceRosterSearch() {
  clearTimeout(rosterView.searchTimer);
  rosterView.searchTimer = setTimeout(() => {rosterView.searchTimer=null;filterTable();}, 180);
}
function addNewRow() {
  if (!requireRosterEdit()) return;
  const rec = normalizeRecord({uid:makeUid()}),paged=pagedRoster();
  if(!paged){
    rosterView.records.push(rec);
    rosterView.byId.set(rec.uid, rec);
    rosterView.byIndex.set(rec.uid, rosterView.records.length-1);
  }
  rosterView.filterEpoch++;
  // 신규자 정보 입력을 위해 기존 필터는 해제한다.
  $('searchInput').value='';
  for (const id of ['filterCompany','filterBatch','filterJob','filterProcess','filterResign','filterDueDate','filterEducationHours']) $(id).value='';
  document.querySelectorAll('.edu-filter:checked').forEach(el => el.checked=false);
  const focusNew=()=>$('tableBody').querySelector(`tr[data-uid="${rec.uid}"] [data-field="workerNo"]`)?.focus();
  if(paged){void paged.addRow(rec).then(()=>{markDirty();focusNew();});return;}
  updateFilterDropdowns();
  filterTable();
  rosterScrollToIndex(rosterView.filtered.findIndex(r=>r.uid===rec.uid));
  markDirty();
  focusNew();
}

function buildExcelFilename() { return `한양이엔지_연명부_${getTodayDate()}.xlsx`; }

const ROSTER_EXPORT_COLUMNS = [["__no","NO",6],["workerNo","근로번호",18],["name","이름",14],["birth","생년월일",14],["gender","성별",10],["blood","혈액형",10],["educationType","교육구분",12],["process","공종",20],["company","업체명",20],["job","직종",17],["educationBatch","차수",10],["educationStartDate","교육시작일",16],["samsungStartDate","홍채등록일",16],["phone","연락처",18],["phoneModel","기종",17],["eduCommonSupervisor:date","관리감독자 공통",16],["eduCommonSupervisor:hours","(h)",7],["eduCommonOther:date","기타부서 공통",16],["eduCommonOther:hours","(h)",7],["edu13ho:date","운반",16],["edu13ho:hours","(h)",7],["edu38ho:date","화재",16],["edu38ho:hours","(h)",7],["eduMsds:date","MSDS",16],["eduMsds:hours","(h)",7],["edu4ho:date","인화성",16],["edu4ho:hours","(h)",7],["edu35ho:date","허가",16],["edu35ho:hours","(h)",7],["edu2ho:date","용접",16],["edu2ho:hours","(h)",7],["eduCrane:date","크레인",16],["eduCrane:hours","(h)",7],["eduClosed:date","밀폐",16],["eduClosed:hours","(h)",7],["eduRegular","정기안전교육",16],["rehireDate","재입사일자",16],["resignDate","퇴사일자",16],["experienceUnder1","건설업경력 1년미만 여부",23],["qualificationStatus","자격현황(교육예정포함)",24],["notes","비고",22],["employeeId","직변",13]];
const ROSTER_EXPORT_HEADERS=ROSTER_EXPORT_COLUMNS.map(c=>c[1]);
const ROSTER_EXPORT_KEYS=ROSTER_EXPORT_COLUMNS.map(c=>c[0]);
const ROSTER_EXCEL_WIDTHS=ROSTER_EXPORT_COLUMNS.map(c=>c[2]);
function rosterExportRecords(records,selected){return selected.size?records.filter(r=>selected.has(r.uid)):records;}
function makeRosterExportMatrix(records){
  return [ROSTER_EXPORT_HEADERS.slice(),...records.map((record,index)=>ROSTER_EXPORT_KEYS.map(key=>{
    if(key==='__no')return index+1;
    if(key.includes(':')){
      const [field,part]=key.split(':');
      if(field==='eduCrane'&&isWelderJob(record.job))return part==='date'?'해당사항 없음':'';
      const v=rosterEducationParts(record[field]);return part==='date'?v.date:(v.hours?Number(v.hours):0);
    }
    return String(record[key]??'').trim();
  }))];
}
// Roster workbook formatting is in roster-excel-renderer.js.
// Excel workbook styling is loaded only for an explicit export.
let rosterExcelRendererPending=null;
function ensureRosterExcelRenderer(){
  const ready=()=>window.EHSRosterExcelRenderer?.version==='20261210-roster-split4'&&typeof window.EHSRosterExcelRenderer.write==='function';
  if(ready())return Promise.resolve(window.EHSRosterExcelRenderer);
  if(rosterExcelRendererPending)return rosterExcelRendererPending;
  rosterExcelRendererPending=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='./roster-excel-renderer.js?v=20261210-roster-split4';script.async=true;
    let done=false,timer=null;
    const finish=error=>{
      if(done)return;done=true;clearTimeout(timer);script.onload=script.onerror=null;
      if(error){script.remove();reject(error);}else resolve(window.EHSRosterExcelRenderer);
    };
    script.onload=()=>finish(ready()?null:new Error('엑셀 양식 모듈 초기화 실패'));
    script.onerror=()=>finish(new Error('엑셀 양식 모듈 로딩 실패'));
    timer=setTimeout(()=>finish(new Error('엑셀 양식 모듈 로딩 시간 초과')),20000);
    try{document.head.appendChild(script);}catch(error){finish(error);}
  }).finally(()=>{rosterExcelRendererPending=null;});
  return rosterExcelRendererPending;
}
async function exportRosterExcel() { if (window.SHEMobileExportGuard?.block("roster_excel")) return;
  if(!requireAccess()) return;
  if(rosterView.pendingEducationParts.size)return alert('교육일자·시간 미완성 입력을 먼저 확인하세요.');
  if(rosterState.exportInProgress)return;
  const notice=rosterSelectionNotice(rosterView.selected.size,rosterView.selectedFilteredCount);
  if(notice&&!confirm(notice+'선택된 전체 인원을 다운로드하시겠습니까?'))return;
  const button=$('excelDownloadButton');
  rosterState.exportInProgress=true;
  button.disabled=true;
  button.textContent='엑셀 도구 불러오는 중…';
  const exportAccount=rosterState.user?.id;
  try {
    const exportToken=sessionStorage.getItem('she_v24_opaque_session_test');
    const sameExportSession=()=>!!exportToken&&exportToken===sessionStorage.getItem('she_v24_opaque_session_test')&&rosterState.user?.id===exportAccount;
    const paged=pagedRoster();
    const exportRows=(paged?await paged.exportRows(rosterView.selected,count=>{button.textContent='명단 '+count+'명 읽는 중…';}):rosterExportRecords(rosterView.records,rosterView.selected)).map(normalizeRecord);
    const [,renderer]=await Promise.all([window.EHSLibs.ensure('exceljs'),ensureRosterExcelRenderer()]);
    if(!requireAccess()||!sameExportSession()||window.SHEMobileExportGuard?.block("roster_excel"))return;
    button.textContent='엑셀 양식 작성 중…';
    const workbook=new ExcelJS.Workbook();
    await renderer.write(workbook,exportRows,(done,total)=>{button.textContent='엑셀 '+done+'/'+total+'명 작성 중…';});
    const buffer=await workbook.xlsx.writeBuffer();
    if(!requireAccess()||!sameExportSession()||window.SHEMobileExportGuard?.block("roster_excel"))return;
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=buildExcelFilename();
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    $('rosterImportStatus').textContent=`✓ ${exportRows.length}명 다운로드`;
  } catch(error) {
    console.error('ROSTER 엑셀 다운로드 오류:',error);
    alert('엑셀 다운로드에 실패했습니다. '+(error.message||String(error)));
  } finally {
    rosterState.exportInProgress=false;
    button.disabled=false;
    button.textContent='엑셀 다운로드';
  }
}

/* 업로드: 가변 양식/다중 헤더/병합셀/교육 DATE+시간을 텍스트 기반으로 인식 */
const ROSTER_IMPORT_ALIASES = Object.freeze({
  educationBatch:['차수','교육차수','신규차수'],
  workerNo:['근로번호','근로자번호','근로자id','근로id','근로번호8자리','사원번호'],
  educationStartDate:['교육시작일','최초교육일','교육시작일자'],experienceUnder1:['건설업경력1년미만여부','건설업경력1년미만'],qualificationStatus:['자격현황교육예정포함','자격인증교육예정포함','자격인증','자격현황','자격사항'],
  samsungStartDate:['홍채등록일','물산입사일','삼성물산입사일','물산입사날짜','물산입사'],
  name:['성명','이름','근로자명','작업자성명','작업자명'],
  gender:['성별'],birth:['생년월일','생년','생일'],blood:['혈액형','혈액'],
  job:['직종','직무','직종명'],process:['공종','공종명'],company:['업체','업체명','소속업체','소속회사','회사명'],
  phoneModel:['핸드폰기종','휴대폰기종','휴대전화기종','스마트폰기종','핸드폰모델','휴대폰모델','휴대전화모델','스마트폰모델','폰기종','기종','단말기기종','단말기모델','phonemodel'],
  phone:['연락처','휴대전화','휴대폰','전화번호','핸드폰번호'],
  educationType:['교육구분','교육유형','교육종류'],
  resignDate:['퇴사일자','퇴사일','퇴직일자'],rehireDate:['재입사','재입사일','재입사일자'],
  employeeId:['직변','직번','직변사항','직변여부'],notes:['비고','특이사항','참고사항'],
  eduCommonSupervisor:['관리감독자공통','관리감독자공통교육'],eduCommonOther:['기타부서공통','기타부서공통교육'],
  eduCommon:['공통교육','공통'],edu13ho:['13호운반','운반교육','운반','13호'],
  edu38ho:['38호화재','화재교육','화재','38호'],
  edu4ho:['4호인화','인화성','인화교육','인화','4호'],
  edu35ho:['35호허가','허가교육','허가','35호'],
  eduClosed:['34호(밀폐)','34호밀폐','34호','밀폐공간교육','밀폐공간','밀폐교육','밀폐'],
  eduMsds:['msds','물질안전보건자료'],
  edu2ho:['2호용접','용접교육','용접','2호'],
  eduCrane:['크레인교육','크레인'],
  eduRegular:['정기안전교육','정기교육','정기안전보건교육'],
  newcomerEduDate:['신규자교육일자한양교육일자','신규자교육일자','한양교육일자','신규교육일자','신규자교육일','신규채용자교육일자']
});
const ROSTER_IMPORT_EDU = Object.freeze(['eduCommon',...ROSTER_DISPLAY_EDU_KEYS]);
const ROSTER_IMPORT_DATE_KEYS = Object.freeze([
  'resignDate','rehireDate','samsungStartDate','newcomerEduDate','educationStartDate','eduRegular'
]);
function cleanedHeader(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\s\u00a0\(\)\[\]{}【】<>·.\-_/,:：]/g,'');
}
function getHeaderMatch(value) {
  const header = cleanedHeader(value);
  if (!header || /^(date|날짜|일자|시간|시수|hour|hours|hr|h)$/.test(header)) return null;
  // Supplier equipment and yes/no rehire flags must never become roster fields (especially rehireDate).
  if(/^(?:재입사여부|안전모|조끼|안전화)/.test(header))return null;
  let best=null;
  for (const [key, aliases] of Object.entries(ROSTER_IMPORT_ALIASES)) {
    for (const aliasRaw of aliases) {
      const alias=cleanedHeader(aliasRaw);
      const exact=header===alias;
      // 일반 명칭은 '소속 업체명', '공통교육(시간)' 등 다양한 머리글 표현을 수용
      const extended=alias.length>=2 && (header.startsWith(alias) ||
        (alias.length>=3 && header.endsWith(alias)));
      if (!exact && !extended) continue;
      const score=(exact?120:70)+alias.length;
      if (!best || score>best.score) best={key,score};
    }
  }
  return best;
}
function isDateSubheading(value) {
  const t=cleanedHeader(value);
  return /^(date|날짜|일자|교육date|교육일자|교육날짜|이수일자|이수date|수강일자|교육일|date교육)$/.test(t);
}
function isHourSubheading(value) {
  const t=cleanedHeader(value);
  return /^(시간|시수|교육시간|이수시간|hour|hours|hr|h|이수h|교육h)$/.test(t);
}
function excelColLabel(c) {
  let n=c+1, s='';
  while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}
  return s;
}
function getExcelCell(sheet,r,c) {
  return sheet?.[`${excelColLabel(c)}${r+1}`] || null;
}
function getRawCell(matrix,r,c) {
  return c===undefined || c<0 ? '' : (matrix[r]?.[c] ?? '');
}
function cellTextPreservingZeros(value,cell) {
  if (value===undefined || value===null) return '';
  if (value instanceof Date) return dateToIso(value) || '';
  const text=String(value).trim();
  const formatted=String(cell?.w ?? '').trim();
  if (typeof value==='number' && /^0\d+$/.test(formatted)) return formatted;
  return text;
}
function dateToIso(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return '';
  const y=date.getFullYear(),m=date.getMonth()+1,d=date.getDate();
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
function excelInputDate(value,cell=null) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return dateToIso(value);
  if (typeof value==='number') {
    if (value>20000 && value<80000) {
      const pd=window.XLSX?.SSF?.parse_date_code?.(value);
      if (pd?.y && pd?.m && pd?.d) {
        const iso=`${pd.y}-${String(pd.m).padStart(2,'0')}-${String(pd.d).padStart(2,'0')}`;
        return strictDate(iso) ? iso : '';
      }
      return dateToIso(new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000));
    }
  }
  const t=String(value).trim();
  const normalized=t.replace(/년|월/g,'-').replace(/일/g,'').replace(/[./]/g,'-').replace(/\s+/g,'');
  const m=normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})-?$/) ||
    normalized.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const iso=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
    if(strictDate(iso)) return iso;
  }
  if (typeof cell?.w==='string' && cell.w!==t) return excelInputDate(cell.w);
  return '';
}
function expandedHeaderRows(matrix,sheet,start,count=3) {
  const width=Math.max(...matrix.slice(start,start+count).map(r=>r?.length||0),0);
  const rows=Array.from({length:count},(_,i)=>Array.from({length:width},(_,c)=>getRawCell(matrix,start+i,c)));
  for (const merge of (sheet?.['!merges'] || [])) {
    if(merge.s.r<start || merge.s.r>=start+count) continue;
    const origin=getRawCell(matrix,merge.s.r,merge.s.c);
    if(origin==='' || origin===null) continue;
    for(let r=Math.max(merge.s.r,start);r<=Math.min(merge.e.r,start+count-1);r++) {
      for(let c=merge.s.c;c<=merge.e.c;c++) {
        if(c<width && (rows[r-start][c]===''||rows[r-start][c]===null)) rows[r-start][c]=origin;
      }
    }
  }
  return rows;
}
function candidateHeaderMap(matrix,sheet,start) {
  const rows=expandedHeaderRows(matrix,sheet,start,3);
  const width=Math.max(...rows.map(r=>r.length),0);
  const mapped={}, dates={}, hourCandidates={}, identified=new Set();
  const secondSubCount=rows[1].filter(t=>isDateSubheading(t)||isHourSubheading(t)).length;
  const thirdSubCount=rows[2].filter(t=>isDateSubheading(t)||isHourSubheading(t)).length;
  const subRows=secondSubCount>=2?1:thirdSubCount>=2?2:0;
  for(let c=0;c<width;c++) {
    const labels=rows.map(row=>row[c]);
    const parts=labels.slice(0,subRows+1);
    // 2차 헤더가 아닌 데이터까지 라벨로 오인하지 않는다.
    let main=null;
    for(let r=0;r<parts.length;r++) {
      const m=getHeaderMatch(parts[r]);
      if(m && (!main || m.score>main.score)) main=m;
    }
    if(!main) continue;
    const key=main.key;
    identified.add(key);
    const sub=parts.some((v,i)=>i>0 && isDateSubheading(v)) ||
      (subRows===0 && /(?:date|일자|날짜)$/.test(cleanedHeader(parts[0])) && ROSTER_IMPORT_EDU.includes(key))
      ? 'date' : parts.some((v,i)=>i>0&&isHourSubheading(v)) ? 'hour' : 'plain';
    if(ROSTER_IMPORT_EDU.includes(key)) {
      if(sub==='date') dates[key] ??= c;
      else (hourCandidates[key] ??= []).push({c,priority:sub==='hour'?5:1});
    } else {
      if(mapped[key]===undefined || main.score>mapped[key].score) mapped[key]={c,score:main.score};
    }
  }
  // '공통 | DATE | 운반 | DATE'처럼 병합이 없는 단층 머리글도 인접 열 관계를 추적한다.
  for(let c=0;c<width;c++) {
    const direct=rows[0][c];
    if(!isDateSubheading(direct) || getHeaderMatch(direct)) continue;
    for(let left=c-1;left>=Math.max(0,c-2);left--) {
      const match=getHeaderMatch(rows[0][left]);
      if(match && ROSTER_IMPORT_EDU.includes(match.key)) {
        dates[match.key] ??= c;
        break;
      }
      if(match) break;
    }
  }
  // Single-row format: course date column followed by '(h)'.
  for(let c=1;c<width;c++){
    if(!isHourSubheading(rows[0][c]))continue;
    const m=getHeaderMatch(rows[0][c-1]);
    if(m&&ROSTER_IMPORT_EDU.includes(m.key)){
      dates[m.key]=c-1;(hourCandidates[m.key]??=[]).push({c,priority:10});
    }
  }
  for(const key of ROSTER_IMPORT_EDU) {
    const candidates=hourCandidates[key];
    if(candidates?.length) mapped[key]={c:candidates.sort((a,b)=>b.priority-a.priority||a.c-b.c)[0].c,score:1};
  }
  const fieldCount=identified.size;
  const identityKeys=['name','workerNo'];
  const anchored=identityKeys.some(k=>mapped[k]!==undefined);
  const score=fieldCount*5 + (mapped.name!==undefined?14:0)+(mapped.workerNo!==undefined?14:0)+
    Object.keys(dates).length*2 + (subRows?3:0);
  return {start,dataStart:start+1+subRows,fieldCount,anchored,score,
    mapping:Object.fromEntries(Object.entries(mapped).map(([k,v])=>[k,v.c])), eduDateCols:dates,subRows};
}
function findSheetHeader(matrix,sheet) {
  let best=null;
  for(let row=0;row<Math.min(60,matrix.length);row++) {
    const item=candidateHeaderMap(matrix,sheet,row);
    if(!item.anchored || item.fieldCount<3) continue;
    if(!best || item.score>best.score) best=item;
  }
  return best;
}
function normalizeExcelImportedValue(key,value,cell) {
  if(ROSTER_IMPORT_DATE_KEYS.includes(key)) {
    const date=excelInputDate(value,cell);
    return date || (value===null || value===undefined?'':String(value).trim());
  }
  const text=cellTextPreservingZeros(value,cell);
  if(key==='birth' && /^\d{5}$/.test(text)) return text.padStart(6,'0');
  return text;
}
function readEducationImport(value,cell,specificDate,baseDate,issues,origin,zeroStats=null) {
  const text=cellTextPreservingZeros(value,cell);
  if(!text || cleanedHeader(text) === cleanedHeader('해당사항 없음')) return '';
  const complete=text.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*h?$/i);
  if(complete) {
    const hours=Number(complete[2]);
    if(hours===0 && Number.isFinite(hours)) {
      if(zeroStats) zeroStats.ignored++;
      return '';
    }
    const date=excelInputDate(complete[1]);
    if(date && Number.isFinite(hours) && hours>0 && hours<=8) return `${date} ${hours}h`;
  }
  const hoursOnly=text.match(/^(\d+(?:\.\d+)?)\s*h?$/i);
  if(hoursOnly) {
    const hours=Number(hoursOnly[1]);
    if(hours===0 && Number.isFinite(hours)) {
      if(zeroStats) zeroStats.ignored++;
      return '';
    }
    if(hours>0 && hours<=8) {
      const date=specificDate||baseDate;
      if(date) return `${date} ${hours}h`;
      issues.push(`${origin}: 교육시간 ${text}에 대응하는 DATE/신규자 교육일자가 없음`);
      return '';
    }
  }
  issues.push(`${origin}: 교육값 '${text}'의 날짜·시간 형식을 확인해야 함`);
  return '';
}
function parseExcelWorkbook(book) {
  if(!window.XLSX || !book?.SheetNames?.length) throw new Error('읽을 수 있는 엑셀 시트가 없습니다.');
  const matches=[];
  for(const sheetName of book.SheetNames) {
    const sheet=book.Sheets[sheetName];
    if(!sheet) continue;
    const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true,blankrows:true});
    const found=findSheetHeader(matrix,sheet);
    if(found) matches.push({sheetName,sheet,matrix,...found});
  }
  if(!matches.length) throw new Error('엑셀 제목행에서 성명/근로번호와 다른 필드를 식별하지 못했습니다. 양식에 열 제목이 있는지 확인하세요.');
  // 서로 다른 시트에 근로자 목록이 있으면 모두 읽되 안내에 포함한다.
  const records=[],details=[],zeroStats={ignored:0};
  for(const cfg of matches) {
    const {sheet,matrix,mapping,eduDateCols,sheetName,dataStart}=cfg;
    let sheetCount=0;
    for(let r=dataStart;r<matrix.length;r++) {
      const row=matrix[r];
      if(!row || !row.some(v=>v!=='' && v!==null && v!==undefined)) continue;
      if(!String(row[0]??'').trim()&&['입문','보수','수료'].every((v,i)=>String(row[i+1]??'').trim()===v))break;
      const get=(col)=>getRawCell(matrix,r,col);
      const getCell=(col)=>col===undefined?null:getExcelCell(sheet,r,col);
      const name=normalizeExcelImportedValue('name',get(mapping.name),getCell(mapping.name));
      const workerNo=normalizeExcelImportedValue('workerNo',get(mapping.workerNo),getCell(mapping.workerNo));
      const firstNameHead=getHeaderMatch(name), firstNoHead=getHeaderMatch(workerNo);
      if((firstNameHead?.key==='name')||(firstNoHead?.key==='workerNo')) continue;
      if(!name && !workerNo) continue;
      if(/^(합계|총계|total|소계)$/i.test(cleanedHeader(name))) continue;
      const obj={uid:makeUid()};
      const issues=[];
      for(const def of FIELD_DEFS) {
        const c=mapping[def.key];
        if(c===undefined || ROSTER_IMPORT_EDU.includes(def.key)) continue;
        obj[def.key]=normalizeExcelImportedValue(def.key,get(c),getCell(c));
      }
      if(obj.experienceUnder1){
        const flag=String(obj.experienceUnder1).normalize('NFKC').trim().toUpperCase();
        if(flag==='O'||flag==='X')obj.experienceUnder1=flag;
        else{issues.push(sheetName+' '+(r+1)+'행 건설업경력 1년미만 여부: O 또는 X 확인 필요 ('+obj.experienceUnder1+') · 해당 값 미반영');obj.experienceUnder1='';}
      }
      const batch=resolveRosterImportBatch(obj.educationBatch,sheetName);
      obj.educationBatch=batch.value;
      if(batch.issue){issues.push(sheetName+' '+(r+1)+'행 '+batch.issue+' · 차수 미반영');obj.__batchConflict=true;}
      const baseDate=excelInputDate(get(mapping.educationStartDate),getCell(mapping.educationStartDate))||excelInputDate(get(mapping.newcomerEduDate),getCell(mapping.newcomerEduDate));
      if(!obj.educationStartDate&&baseDate)obj.educationStartDate=baseDate;
      for(const key of ROSTER_IMPORT_EDU) {
        if (key === 'eduCrane' && isWelderJob(obj.job)) continue;
        const col=mapping[key];
        if(col===undefined) continue;
        const rawDate=get(eduDateCols[key]),rawHours=get(col);
        const specific=excelInputDate(rawDate,getCell(eduDateCols[key]));
        if(String(rawDate??'').trim()&&!specific&&String(rawHours??'').trim()&&!/^0+(?:\.0+)?\s*h?$/i.test(String(rawHours).trim())){
          issues.push(sheetName+' '+(r+1)+'행 '+ROSTER_IMPORT_ALIASES[key][0]+': 교육일자 형식 확인 필요');continue;
        }
        obj[key]=readEducationImport(get(col),getCell(col),specific,baseDate,issues,
          `${sheetName} ${r+1}행 ${ROSTER_IMPORT_ALIASES[key][0]}`,zeroStats);
      }
      // 교육일자를 문자열 그대로 인식해 신뢰할 수 없는 날짜가 들어가지 않도록 검증한다.
      for(const key of ['samsungStartDate','resignDate','rehireDate','eduRegular','educationStartDate']) {
        if(obj[key] && !strictDate(obj[key])) {
          const label=FIELD_DEFS.find(f=>f.key===key)?.label || key;
          issues.push(`${sheetName} ${r+1}행 ${label}: 날짜 형식 확인 필요 (${obj[key]})`);
          obj[key]='';
        }
      }
      const activeCommon=rosterCommonKey(obj.job),generic=String(obj.eduCommon||'');
      const hasExplicit=Boolean(obj.eduCommonSupervisor||obj.eduCommonOther);
      if(generic&&obj[activeCommon]&&obj[activeCommon]!==generic){
        issues.push('공통교육과 직종별 공통교육 값 충돌 · 공통교육값 제외');obj[activeCommon]='';
      }else if(generic&&!obj[activeCommon])obj[activeCommon]=generic;
      obj.eduCommon=obj[activeCommon]||'';
      const parsed=normalizeRecord(obj);
      parsed.__genericCommon=!hasExplicit?generic:'';
      parsed.__genericCommonRole=activeCommon;
      parsed.__sourceLocation=`${sheetName} ${r+1}행`;
      parsed.__importIssues=issues;parsed.__batchConflict=Boolean(obj.__batchConflict);
      records.push(parsed);
      sheetCount++;
    }
    details.push(`${sheetName}: ${sheetCount}명 / ${cfg.fieldCount}개 제목 인식`);
  }
  // Use both identity keys for conflict exclusion. This does not merge or update identities.
  const byKey=new Map(),keysFor=r=>{const id=rosterIdentity(r);return [id.numberKey,id.personKey].filter(Boolean);};
  for(const r of records)for(const key of keysFor(r)){if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(r);}
  const blocked=new Set(records.filter(r=>r.__batchConflict));
  for(const group of byKey.values())if(new Set(group.map(r=>r.educationBatch).filter(Boolean)).size>1)for(const r of group)blocked.add(r);
  const pending=[...blocked],visitedKeys=new Set();
  for(let i=0;i<pending.length;i++)for(const key of keysFor(pending[i])){
    if(visitedKeys.has(key))continue;visitedKeys.add(key);
    for(const r of byKey.get(key)||[])if(!blocked.has(r)){blocked.add(r);pending.push(r);}
  }
  for(const r of blocked){r.educationBatch='';if(!r.__batchConflict)r.__importIssues.push('동일 인원의 차수 충돌 · 차수 미반영');r.__batchConflict=true;}
  if(!records.length) throw new Error('제목행은 확인했지만 근로자 데이터가 없습니다.');
  return {records,details,zeroIgnored:zeroStats.ignored};
}
/* 중복 방지: 고유 근로번호 우선, 없으면 성명+생년월일로만 비교.
 * 기존 필드가 비어 있을 때만 보완하고, 서로 다른 유효값은 충돌 보고서에 기록한다.
 * 서버의 실제 저장은 기존 saveRoster()가 담당하여 낙관적 동시 수정 검사를 유지한다. */
let lastRosterImportReport = null;
function normalizedRosterNumber(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/[\s\-]/g,'').toUpperCase();
}
function normalizedRosterName(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g,'').trim().toLowerCase();
}
function normalizedRosterBirth(value) {
  const digits=String(value ?? '').replace(/\D/g,'');
  if(digits.length===8) return digits.slice(2);
  return digits.length===6 ? digits : '';
}
function rosterIdentity(record) {
  const no=normalizedRosterNumber(record.workerNo);
  const name=normalizedRosterName(record.name);
  const birth=normalizedRosterBirth(record.birth);
  return {numberKey:no?`N:${no}`:'',personKey:name&&birth?`P:${name}|${birth}`:''};
}
function rosterLabel(record) {
  return `${String(record.name||'성명 미기재').trim()} / ${String(record.workerNo||'근로번호 없음').trim()}`;
}
// Format domestic 11-digit mobile numbers only; preserve other phone values.
function formatRosterPhone(value){
  const raw=String(value??'');
  const m=raw.trim().match(/^(01[016789])-?(\d{4})-?(\d{4})$/);
  return m?m[1]+'-'+m[2]+'-'+m[3]:raw;
}
function rosterPhoneEditValue(value,previous){
  const raw=String(value??''),formatted=formatRosterPhone(raw);
  if(formatted===formatRosterPhone(previous))return String(previous??'');
  return /^01[016789]-\d{4}-\d{4}$/.test(formatted)?formatted.replace(/-/g,''):raw;
}
function isSameRosterField(key,one,two) {
  if(key==='phone')return formatRosterPhone(one).trim()===formatRosterPhone(two).trim();
  if(key==='workerNo') return normalizedRosterNumber(one)===normalizedRosterNumber(two);
  if(key==='name') return normalizedRosterName(one)===normalizedRosterName(two);
  if(key==='birth') {
    const a=normalizedRosterBirth(one),b=normalizedRosterBirth(two);
    return a&&b ? a===b : String(one).trim()===String(two).trim();
  }
  return String(one).trim()===String(two).trim();
}
// Imported education values are cumulative snapshots, never increments.
function latestRosterEducation(key,present,incoming) {
  if(key==='eduRegular') return Boolean(strictDate(present)&&strictDate(incoming)&&incoming>present);
  if(!EDU_KEYS.includes(key))return false;
  const parse=v=>{const m=String(v).match(/^(\d{4}-\d{2}-\d{2})\s+(\d+(?:\.\d+)?)h$/i);
    return m&&strictDate(m[1])&&Number(m[2])>0&&Number.isFinite(Number(m[2]))?{date:m[1],hours:Number(m[2])}:null;};
  const a=parse(present),b=parse(incoming);
  return Boolean(a&&b&&b.hours<=8&&((b.date===a.date&&b.hours>a.hours)||(b.date>a.date&&b.hours>=a.hours)));
}
function rosterCurrentlyResigned(record) {
  const resign=String(record.resignDate||'').trim(),rehire=String(record.rehireDate||'').trim();
  return Boolean(resign&&(!strictDate(resign)||!strictDate(rehire)||rehire<=resign||rehire>getTodayDate()));
}
// A confirmed manual employment change is appended, never inferred from an incomplete input.
function rosterEmploymentSnapshot(r){
  return {company:String(r.company||''),process:String(r.process||''),job:String(r.job||''),resignDate:String(r.resignDate||'').trim(),rehireDate:String(r.rehireDate||'').trim()};
}
function rosterManualEmploymentPlan(record,key,value,today=getTodayDate()){
  if(!['resignDate','rehireDate'].includes(key))return {reason:'지원하지 않는 이력 항목'};
  const previous=rosterEmploymentSnapshot(record),date=String(value??'').trim(),old=previous[key];
  if(old===date)return null;
  if(date&&(!strictDate(date)||date>today))return {reason:'유효한 현재 날짜 이하의 일자를 입력하세요.'};
  const next={...previous,[key]:date};
  let type='correction';
  if(key==='rehireDate'&&date){
    if(!strictDate(previous.resignDate)||date<=previous.resignDate)return {reason:'재입사일은 기존 퇴사일 이후여야 합니다.'};
    if(!previous.rehireDate||previous.rehireDate<=previous.resignDate){
      const plan=rosterRehirePlan(record,{...record,rehireDate:date},false,today);
      if(!plan||plan.reason)return {reason:plan?.reason||'재입사 조건을 확인하세요.'};
      type='rehire';
    }
  }
  if(key==='resignDate'&&date){
    if(previous.rehireDate&&strictDate(previous.rehireDate)&&date===previous.rehireDate)return {reason:'퇴사일과 재입사일은 같은 날로 등록할 수 없습니다.'};
    if(!previous.resignDate||(strictDate(previous.rehireDate)&&previous.rehireDate>previous.resignDate&&date>previous.rehireDate))type='resign';
  }
  if(type==='correction'&&key==='resignDate'&&date&&previous.rehireDate&&previous.rehireDate>previous.resignDate&&date>previous.rehireDate)type='resign';
  return {type,source:'manual',field:key,recordedOn:today,previous,next};
}
function rosterEmploymentTimeline(record){
  const rows=[],seen=new Map();
  function add(kind,date,snapshot,detail=''){
    if(!date||!strictDate(date))return;
    const key=[kind,date,detail].join('|');if(seen.has(key))return seen.get(key);
    const row={kind,date,company:String(snapshot?.company||''),process:String(snapshot?.process||''),job:String(snapshot?.job||''),detail};rows.push(row);seen.set(key,row);return row;
  }
  for(const entry of record.employmentHistory||[]){
    const a=entry?.previous||{},b=entry?.next||{};
    if(entry?.type==='rehire'){
      add('퇴사',a.resignDate,a);add('재입사',a.rehireDate,a);add('재입사',b.rehireDate,b);
    }else if(entry?.type==='resign'){
      add('퇴사',a.resignDate,a);add('재입사',a.rehireDate,a);add('퇴사',b.resignDate,b);
    }else if(entry?.type==='correction'){
      const kind=entry.field==='resignDate'?'퇴사':'재입사';
      const old=add(kind,a[entry.field],a);if(old)old.kind=kind+' (정정 전)';
      if(b[entry.field]){const corrected=add(kind,b[entry.field],b);if(corrected)corrected.kind=kind;}
      add(kind+' 정정',entry.recordedOn,b,(a[entry.field]||'공란')+' → '+(b[entry.field]||'공란'));
    }
  }
  add('퇴사',record.resignDate,record);add('재입사',record.rehireDate,record);
  return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.kind.localeCompare(b.kind,'ko'));
}
function refreshRosterAfterEdit(target){
  // 검색/조건 필터가 켜져 있거나 판정 필드가 바뀐 경우만 결과를 갱신.
  const hasActiveFilter = Boolean($('searchInput').value.trim() ||
    ['filterCompany','filterBatch','filterJob','filterProcess','filterResign','filterDueDate','filterEducationHours'].some(id => $(id).value) ||
    document.querySelector('.edu-filter:checked'));
  if (hasActiveFilter || target.dataset.field===rosterView.dateSortKey || ['company','job','process'].includes(target.dataset.field)) {
    clearTimeout(rosterView.editFilterTimer);
    rosterView.editFilterTimer = setTimeout(() => filterTable(false), 140);
  }
}
function commitRosterEmploymentInput(input,rec){
  if(!rec||!canEditRoster())return;
  const key=input.dataset.field,plan=rosterManualEmploymentPlan(rec,key,input.value);
  if(!plan){input.value=rec[key]||'';return;}
  if(plan.reason){alert(plan.reason);input.value=rec[key]||'';return;}
  const paged=pagedRoster();
  if(plan.type==='rehire'&&paged&&input._rehireChecked!==rec.uid+'|'+input.value){
    // Duplicates are looked up in the whole roster on the server; then this runs again.
    if(input._rehirePending)return;
    const typed=input.value,uid=rec.uid,row=input.closest('tr');
    // The table may be redrawn while the server answers: continue with this worker, not with this cell.
    const finish=run=>{
      input._rehirePending=false;
      const record=rosterView.byId.get(uid),shown=row?.dataset.uid===uid;
      if(!record)return;
      const cell=shown?input:{dataset:{field:key},value:typed,closest:()=>null};
      cell.value=typed;run(cell,record);refreshRosterAfterEdit(cell);
    };
    input._rehirePending=true;
    paged.sameIdentity(rec).then(duplicate=>finish((cell,record)=>{
      if(duplicate){alert('동일 근로자 식별정보가 중복되어 재입사를 보류합니다.');cell.value=record[key]||'';return;}
      cell._rehireChecked=uid+'|'+typed;commitRosterEmploymentInput(cell,record);
    }),error=>finish((cell,record)=>{alert('중복 인원을 확인하지 못해 재입사를 보류합니다. '+(error.message||String(error)));cell.value=record[key]||'';}));
    return;
  }
  input._rehireChecked='';
  if(plan.type==='rehire'&&!paged){
    const id=rosterIdentity(rec);
    if(rosterView.records.some(other=>other.uid!==rec.uid&&((id.numberKey&&rosterIdentity(other).numberKey===id.numberKey)||(id.personKey&&rosterIdentity(other).personKey===id.personKey)))){
      alert('동일 근로자 식별정보가 중복되어 재입사를 보류합니다.');input.value=rec[key]||'';return;
    }
  }
  const label=key==='resignDate'?'퇴사':'재입사';
  if(!confirm((rec.name||'근로자')+' '+label+' '+(plan.type==='correction'?'일자 정정':'이력 등록')+'\n'+(plan.previous[key]||'공란')+' → '+(plan.next[key]||'공란')+'\n기존 이력을 보존하고 변경하시겠습니까?')){input.value=rec[key]||'';return;}
  rec.employmentHistory=[...(rec.employmentHistory||[]),plan];
  rec[key]=plan.next[key];input.value=rec[key];
  invalidateRecordCache(rec.uid);markDirty();
  input.closest('tr')?.classList.toggle('she-roster-resigned',rosterCurrentlyResigned(rec));
}
function rosterRehirePlan(existing,incoming,duplicate,today) {
  const next=String(incoming.rehireDate||'').trim(),prior=String(existing.rehireDate||'').trim(),resign=String(existing.resignDate||'').trim();
  if(!next||next===prior)return null;
  const reject=reason=>({reason});
  if(duplicate)return reject('동일 인원의 업로드 행이 여러 개 있어 재입사 보류');
  const a=rosterIdentity(existing),b=rosterIdentity(incoming);
  if(!a.numberKey||!a.personKey||a.numberKey!==b.numberKey||a.personKey!==b.personKey||!rosterBatchBirth(existing.birth)||!rosterBatchBirth(incoming.birth))
    return reject('근로번호·성명·생년월일 모두 일치해야 합니다.');
  if(!strictDate(resign)||(prior&&(!strictDate(prior)||prior>=resign)))return reject('현재 퇴사 상태 또는 기존 날짜 확인 필요');
  if(!strictDate(next)||next<=resign||next>today||(prior&&next<=prior))return reject('재입사일은 퇴사일 이후, 현재 날짜 이하여야 합니다.');
  if(incoming.resignDate&&String(incoming.resignDate).trim()!==resign)return reject('기존 퇴사일과 엑셀 퇴사일이 다릅니다.');
  const company=String(incoming.company||'').trim(),process=String(incoming.process||'').trim(),job=String(incoming.job||'').trim();
  if(!company)return reject('재입사 업체명 필수');
  const moved=rosterBatchCompany(company)!==rosterBatchCompany(existing.company);
  return {previous:{company:existing.company||'',process:existing.process||'',job:existing.job||'',resignDate:resign,rehireDate:prior},next:{company:moved?company:existing.company,process:process||(moved?'':existing.process),job:job||(moved?'':existing.job),rehireDate:next}};
}
function mergeRosterImport(currentRecords,uploadedRecords,options={}) {
  const combined=currentRecords.map(normalizeRecord);
  const stats={sourceRows:uploadedRecords.length,added:0,matched:0,inFileDuplicates:0,
    completedRows:0,unchangedRows:0,filledCells:0,updatedEducation:0,updatedRehire:0,excludedRehire:0,unchangedCells:0,conflicts:0,
    ambiguous:0,skipped:0,zeroExcluded:Number(options.zeroIgnored)||0,existingDuplicates:0};
  const entries=[],rehireChanges=[];
  const indexNo=new Map(),indexPerson=new Map(),seenUpload=new Set(),uploadCounts=new Map();
  for(const row of uploadedRecords){const id=rosterIdentity(row);for(const key of [id.numberKey,id.personKey])if(key)uploadCounts.set(key,(uploadCounts.get(key)||0)+1);}
  const today=options.today||getTodayDate();
  const addIndex=(map,key,index)=>{
    if(!key) return;
    if(!map.has(key)) map.set(key,new Set());
    map.get(key).add(index);
  };
  const indexRecord=(rec,index)=>{
    const identity=rosterIdentity(rec);
    addIndex(indexNo,identity.numberKey,index);
    addIndex(indexPerson,identity.personKey,index);
  };
  combined.forEach(indexRecord);
  // 기존 DB 자체에 중복이 있는 경우에도 임의 합치거나 삭제하지 않는다.
  for(const [key,size] of options.existingDuplicates?options.existingDuplicates.map(d=>[d.key,d.count]):[...indexNo].map(([key,indices])=>[key,indices.size])) {
    if(size>1) {
      stats.existingDuplicates++;
      entries.push({kind:'기존 중복',where:'서버 명부',worker:key.slice(2),note:`근로번호가 기존 ${size}행에 존재하여 자동 병합하지 않음`});
    }
  }
  for(let order=0;order<uploadedRecords.length;order++) {
    const upload=uploadedRecords[order];
    const record=normalizeRecord(upload);
    if (isWelderJob(record.job) && record.eduCrane) {
      record.eduCrane = ''; // 수신 파일에 값이 있더라도 용접공 크레인은 신규 반영하지 않는다.
    }
    const identity=rosterIdentity(record);
    const source=String(upload.__sourceLocation || `업로드 ${order+1}행`);
    const label=rosterLabel(record);
    const seenKey=identity.numberKey || identity.personKey;
    if(seenKey && seenUpload.has(seenKey)) {
      stats.inFileDuplicates++;
      entries.push({kind:'파일 중복',where:source,worker:label,note:'같은 파일에서 동일 근로자가 다시 발견됨 · 신규 행 추가하지 않음'});
    }
    if(seenKey) seenUpload.add(seenKey);
    if(!identity.numberKey&&!identity.personKey) {
      stats.skipped++;
      entries.push({kind:'식별 불가',where:source,worker:label,note:'근로번호 또는 성명+생년월일이 없어 중복 확인이 불가능함 · 등록 보류'});
      continue;
    }
    const numberMatches=identity.numberKey ? [...(indexNo.get(identity.numberKey)||[])] : [];
    const personMatches=identity.personKey ? [...(indexPerson.get(identity.personKey)||[])] : [];
    let matchIndex=-1;
    let identityConflict='';
    if(numberMatches.length>1) identityConflict='기존 명부에 동일 근로번호가 여러 행 있음';
    else if(numberMatches.length===1) {
      matchIndex=numberMatches[0];
      const old=combined[matchIndex];
      if(old.name && record.name && !isSameRosterField('name',old.name,record.name))
        identityConflict=`근로번호 일치하지만 성명이 다름 (기존: ${old.name} / 업로드: ${record.name})`;
      else if(old.birth && record.birth && !isSameRosterField('birth',old.birth,record.birth))
        identityConflict='근로번호 일치하지만 생년월일이 다름';
      else if(personMatches.some(i=>i!==matchIndex)) identityConflict='성명+생년월일이 다른 기존 근로번호에도 연결됨';
    } else if(personMatches.length>1) identityConflict='성명+생년월일로 조회되는 기존 인원이 여러 명 있음';
    else if(personMatches.length===1) {
      const old=combined[personMatches[0]];
      if(identity.numberKey && old.workerNo && normalizedRosterNumber(old.workerNo)!==normalizedRosterNumber(record.workerNo))
        identityConflict='성명+생년월일은 같지만 근로번호가 다름';
      else matchIndex=personMatches[0];
    }
    if(identityConflict) {
      stats.ambiguous++; stats.skipped++; stats.conflicts++;
      entries.push({kind:'식별 충돌',where:source,worker:label,note:`${identityConflict} · 해당 행은 반영하지 않음`});
      continue;
    }
    if(matchIndex<0) {
      if(record.rehireDate){stats.skipped++;stats.conflicts++;entries.push({kind:'재입사 보류',where:source,worker:label,note:'기존 동일 인원 확인 불가 · 신규 행 생성하지 않음'});continue;}
      const newIndex=combined.length;
      combined.push(record);
      indexRecord(record,newIndex);
      stats.added++;
      continue;
    }
    stats.matched++;
    const existing=combined[matchIndex];
    if(upload.__genericCommon&&upload.__genericCommonRole){
      record[upload.__genericCommonRole]='';
      record[rosterCommonKey(existing.job||record.job)]=upload.__genericCommon;
      syncRosterCommon(record);
    }
    const rehire=rosterRehirePlan(existing,record,(uploadCounts.get(identity.numberKey)||0)>1||(uploadCounts.get(identity.personKey)||0)>1,today);
    if(rehire){
      if(rehire.reason){stats.conflicts++;stats.skipped++;entries.push({kind:'재입사 보류',where:source,worker:label,note:rehire.reason});continue;}
      rehireChanges.push({order,worker:label,where:source,...rehire});
      if(options.approvedRehireOrders && !options.approvedRehireOrders.has(order)){
        stats.excludedRehire++;stats.skipped++;entries.push({kind:'재입사 미승인',where:source,worker:label,note:'관리자 선택 제외 · 기존 인원 정보 및 이력 전체 유지'});continue;
      }
      existing.employmentHistory=[...(existing.employmentHistory||[]),{type:'rehire',previous:rehire.previous,next:rehire.next}];
      Object.assign(existing,rehire.next);syncRosterCommon(existing);
      stats.updatedRehire++;stats.completedRows++;
      entries.push({kind:'재입사 반영',where:source,worker:label,note:`업체 ${rehire.previous.company||'공란'} → ${existing.company}, 공종 ${rehire.previous.process||'공란'} → ${existing.process||'공란'}, 직종 ${rehire.previous.job||'공란'} → ${existing.job||'공란'}, 재입사 ${existing.rehireDate} · 기존 교육 및 차수 유지`});
      continue;
    }
    let filled=0,changed=0;
    for(const field of FIELD_DEFS) {
      const key=field.key;
      if (key === 'eduCrane' && isWelderJob(existing.job)) continue;
      const incoming=String(record[key] ?? '').trim();
      if(!incoming) continue;  // 빈 값과 교육 0시간(파서에서 빈값 처리)은 기존 값을 지우지 않음
      const present=String(existing[key] ?? '').trim();
      if(!present) {
        existing[key]=incoming;
        stats.filledCells++; filled++; changed++;
      } else if(isSameRosterField(key,present,incoming)) stats.unchangedCells++;
      else if(options.mode==='latest'&&latestRosterEducation(key,present,incoming)){
        existing[key]=incoming;stats.updatedEducation++;changed++;
        entries.push({kind:'교육 갱신',where:source,worker:label,note:`${field.label}: 기존 [${present}] → 최신 [${incoming}] (누적값 교체, 합산 없음)`});
      }
      else {
        stats.conflicts++;
        entries.push({kind:'필드 충돌',where:source,worker:label,
          note:`${field.label}: 기존값 [${present}] 유지 / 업로드값 [${incoming}] 미적용`});
      }
    }
    syncRosterCommon(existing);
    if(changed) stats.completedRows++;
    else stats.unchangedRows++;
    // 빈 근로번호/생년월일을 보완한 경우 뒤의 업로드 행도 동일인을 찾아야 한다.
    if(changed) indexRecord(existing,matchIndex);
  }
  return {records:combined,stats,entries,rehireChanges,changed:stats.added>0 || stats.filledCells>0 || stats.updatedEducation>0 || stats.updatedRehire>0};
}
function rosterAuditSummary(report,applied) {
  const s=report.stats;
  return `${applied?'적용':'미적용'} · 인식 ${s.sourceRows}행 · 신규 ${s.added}명 · 기존 일치 ${s.matched}행 · 빈칸 보완 ${s.filledCells}개 · 교육 갱신 ${s.updatedEducation}건 · 재입사 승인 ${s.updatedRehire||0}명 · 재입사 제외 ${s.excludedRehire||0}명 · 파일 내 중복 ${s.inFileDuplicates}행 · 충돌 ${s.conflicts}건 · 확인 필요 ${s.skipped}행 · 교육 0시간 제외 ${s.zeroExcluded}건${s.reviewRows!==undefined?` · 원본 ${s.originalRows}행 · 오류값 제외 검토 ${s.partialRows}행 · 사용자 제외 ${s.excludedRows}행`:''}`;
}
function showRosterImportReport(report,applied) {
  lastRosterImportReport={...report,applied,at:new Date().toISOString()};
  const panel=$('rosterImportAudit');
  panel.hidden=false;
  panel.open=Boolean(report.entries.length);
  $('rosterImportAuditSummary').textContent=''+rosterAuditSummary(report,applied);
  $('rosterImportAuditDetails').textContent=report.entries.length
    ? report.entries.slice(0,80).map(x=>`[${x.kind}] ${x.where} / ${x.worker} — ${x.note}`).join('\n')+
       (report.entries.length>80?`\n…나머지 ${report.entries.length-80}건은 CSV 보고서를 다운로드하여 확인하세요.`:'')
    : '동일 근로자 자동 중복 등록 방지 및 기존 데이터 보존 규칙을 적용했습니다. 확인이 필요한 충돌은 없습니다.';
}
function downloadRosterImportReport() { if (window.SHEMobileExportGuard?.block("roster_audit_csv")) return;
  if(!lastRosterImportReport) return alert('현재 다운로드할 업로드 보고서가 없습니다.');
  const escapeCsv=value=>{
    let v=String(value??'');
    // 스프레드시트 프로그램의 수식 실행을 막는다.
    if(/^[\s]*[=+@\-]/.test(v)) v="'"+v;
    return `"${v.replace(/"/g,'""')}"`;
  };
  const rows=[['종류','위치','근로자','검토/보존 내용'],
    ...lastRosterImportReport.entries.map(e=>[e.kind,e.where,e.worker,e.note])];
  if(rows.length===1) rows.push(['정상','업로드 전체','',rosterAuditSummary(lastRosterImportReport,lastRosterImportReport.applied)]);
  const csv='\uFEFF'+rows.map(r=>r.map(escapeCsv).join(',')).join('\r\n');
  const href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=href;link.download=`한양이엔지_연명부_업로드검토_${getTodayDate()}.csv`;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),60000);
}
/* V14: 용량이 큰 엑셀의 압축 해제/파싱은 가능하면 웹 워커에서 수행한다.
 * 브라우저 정책·CDN 환경으로 워커 사용이 불가능하면 기존 본문 스레드 파싱으로 복구한다. */
async function readRosterWorkbook(buffer) {
 const fallback=()=>XLSX.read(buffer,{type:'array',cellDates:true,cellText:true});
 return window.EHSAdaptiveWorker?window.EHSAdaptiveWorker.parse("roster",buffer,fallback):fallback();
}

/* Partial import review: only incoming invalid fields are omitted. Never synthesize dates from stored history. */
function rosterImportGroupKey(record,index) {
  const id=rosterIdentity(record);
  return id.numberKey || id.personKey || ('ROW:'+index);
}
function buildRosterImportGroups(records) {
  const groups=new Map();
  records.forEach((record,index)=>{
    const key=rosterImportGroupKey(record,index);
    if(!groups.has(key)) groups.set(key,{key,record,rows:[],issues:[],choice:'exclude'});
    const g=groups.get(key);
    g.rows.push(record);
    for(const issue of record.__importIssues||[]) g.issues.push(issue);
  });
  return [...groups.values()].filter(g=>g.issues.length).map(g=>{if(g.rows.every(r=>(r.__importIssues||[]).every(i=>i.includes('차수 미반영'))))g.choice='apply';return g;});
}
function rosterImportDialog(title) {
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-label',title);
  dialog.style.cssText='width:min(760px,calc(100% - 24px));max-height:85vh;box-sizing:border-box;padding:20px;border:1px solid #cbd5e1;border-radius:14px;background:#fff;color:#17233b;overflow:auto;font:inherit;z-index:10000';
  const heading=document.createElement('h2'); heading.textContent=title;
  heading.style.cssText='margin:0 0 12px;font-size:20px';
  dialog.append(heading);
  document.body.append(dialog);
  return dialog;
}
function rosterImportText(parent,tag,value,style='') {
  const el=document.createElement(tag);el.textContent=value;
  if(style)el.style.cssText=style;
  parent.append(el);return el;
}
function rosterImportButton(parent,label,primary,action) {
  const btn=document.createElement('button');
  btn.type='button';btn.className='btn '+(primary?'btn-primary':'btn-outline');
  btn.textContent=label;btn.addEventListener('click',action);parent.append(btn);return btn;
}
function rosterImportReview(records,groups) {
  return new Promise((resolve,reject)=>{
    const dialog=rosterImportDialog('엑셀 업로드 오류 검토');
    const normal=records.length-groups.reduce((n,g)=>n+g.rows.length,0);
    rosterImportText(dialog,'p','오류 인원 '+groups.length+'명 · 정상 대상 '+normal+'행. 날짜를 확인할 수 없는 교육값은 제외되며 기존 이력은 유지됩니다. 인원 전체 제외를 선택하면 해당 식별번호의 모든 업로드 행을 제외합니다.');
    const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin:12px 0';dialog.append(controls);
    const summary=rosterImportText(dialog,'p','','font-weight:700;position:sticky;top:0;background:#fff;padding:8px 0;z-index:1');
    const fields=[];
    const refresh=()=>{
      const excluded=groups.filter(g=>g.choice==='exclude').reduce((n,g)=>n+g.rows.length,0);
      summary.textContent='전체 '+records.length+'행 · 반영 검토 대상 '+(records.length-excluded)+'행 · 제외 '+excluded+'행';
    };
    const chooseAll=choice=>{groups.forEach((g,i)=>{g.choice=choice;fields[i].value=choice});refresh();};
    rosterImportButton(controls,'전체 오류값 제외 후 반영',false,()=>chooseAll('apply'));
    rosterImportButton(controls,'오류 인원 전체 제외',false,()=>chooseAll('exclude'));
    for(const g of groups) {
      const box=document.createElement('section');box.style.cssText='border:1px solid #d6dce7;border-radius:9px;padding:12px;margin:8px 0';dialog.append(box);
      rosterImportText(box,'strong',rosterLabel(g.record)+' / '+(g.record.company||'업체 미기재'));
      rosterImportText(box,'p',g.issues.join('\n'),'white-space:pre-wrap;overflow-wrap:anywhere;color:#9a3412;font-size:14px;margin:8px 0');
      if(g.rows.length>1)rosterImportText(box,'p','동일 식별정보 '+g.rows.length+'행');
      const select=document.createElement('select');select.setAttribute('aria-label',rosterLabel(g.record)+' 처리 방법');
      select.style.cssText='max-width:100%;padding:8px';
      for(const [value,label] of [['exclude','인원 전체 제외'],['apply','오류값 무시하고 정상정보 반영']]){
        const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);
      }
      select.value=g.choice;select.addEventListener('change',()=>{g.choice=select.value;refresh()});box.append(select);fields.push(select);
    }
    const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:16px';dialog.append(actions);
    let result=false;
    rosterImportButton(actions,'전체 업로드 취소',false,()=>dialog.close());
    rosterImportButton(actions,'선택 확정',true,()=>{result=true;dialog.close()});
    dialog.addEventListener('close',()=>{dialog.remove();resolve(result)},{once:true});
    refresh();
    try{dialog.showModal()}catch(e){dialog.remove();reject(e)}
  });
}
function rosterImportResultDialog(report,headline) {
  const dialog=rosterImportDialog('근로자연명부 업로드 반영 결과');
  const stats=report.stats;
  rosterImportText(dialog,'strong',headline,'display:block;font-size:17px;margin-bottom:10px');
  rosterImportText(dialog,'p',rosterAuditSummary(report,report.applied));
  if(stats.reviewRows!==undefined)rosterImportText(dialog,'p','원본 '+stats.originalRows+'행 · 정상 대상 '+(stats.originalRows-stats.reviewRows)+'행 · 오류값 제외 후 검토 '+stats.partialRows+'행 · 사용자 제외 '+stats.excludedRows+'행. 실제 신규·갱신·충돌은 위 결과 기준입니다.');
  const details=document.createElement('pre');
  details.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:42vh;overflow:auto;background:#f1f5f9;padding:12px;border-radius:8px;font:inherit;font-size:13px';
  details.textContent=report.entries.length?report.entries.map(e=>'['+e.kind+'] '+e.where+' / '+e.worker+' — '+e.note).join('\n'):'별도 검토 사항 없음';
  dialog.append(details);
  rosterImportButton(dialog,'닫기',true,()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  try{dialog.showModal()}catch(e){dialog.remove();alert(headline+'\n'+rosterAuditSummary(report,report.applied))}
}

function rosterRehireSelection(changes) {
  return new Promise((resolve,reject)=>{
    const dialog=rosterImportDialog('재입사 및 소속 변경 확인');
    rosterImportText(dialog,'p','승인할 인원만 선택하세요. 미선택 인원은 기존 데이터를 모두 유지하며, 나머지 정상 업로드는 계속 진행합니다.');
    rosterImportText(dialog,'p','기존 퇴사일·교육·차수 유지. 타 업체 공종/직종 미기재 시 공란으로 처리합니다.');
    const selected=new Set(),checks=[];
    const toolbar=document.createElement('div');toolbar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin:12px 0';dialog.append(toolbar);
    const summary=rosterImportText(dialog,'p','','font-weight:700');
    const list=document.createElement('div');list.style.cssText='max-height:48vh;overflow:auto;display:grid;gap:8px';dialog.append(list);
    let result=null,apply;
    const refresh=()=>{summary.textContent='전체 '+changes.length+'명 · 승인 '+selected.size+'명 · 제외 '+(changes.length-selected.size)+'명';if(apply)apply.textContent='선택 '+selected.size+'명 승인 및 계속';};
    const chooseAll=on=>{selected.clear();for(const {check,order} of checks){check.checked=on;if(on)selected.add(order);}refresh();};
    rosterImportButton(toolbar,'전체 선택',false,()=>chooseAll(true));
    rosterImportButton(toolbar,'전체 해제',false,()=>chooseAll(false));
    for(const c of changes){
      const box=document.createElement('label');box.style.cssText='display:flex;align-items:flex-start;gap:10px;border:1px solid #d6dce7;border-radius:9px;padding:12px;cursor:pointer';
      const check=document.createElement('input');check.type='checkbox';check.checked=false;check.style.cssText='width:20px;height:20px;flex:none;margin-top:3px';check.setAttribute('aria-label',c.worker+' 재입사 승인');
      const text=document.createElement('div');text.style.cssText='flex:1;min-width:0';
      rosterImportText(text,'strong',c.worker+' · '+c.where);
      rosterImportText(text,'p','업체: '+(c.previous.company||'공란')+' → '+c.next.company+'\n공종: '+(c.previous.process||'공란')+' → '+(c.next.process||'공란')+'\n직종: '+(c.previous.job||'공란')+' → '+(c.next.job||'공란')+'\n퇴사: '+c.previous.resignDate+' / 재입사: '+c.next.rehireDate,'white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 0;font-size:14px');
      check.addEventListener('change',()=>{if(check.checked)selected.add(c.order);else selected.delete(c.order);refresh();});
      checks.push({check,order:c.order});box.append(check,text);list.append(box);
    }
    const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:16px';dialog.append(actions);
    rosterImportButton(actions,'전체 업로드 취소',false,()=>dialog.close());
    apply=rosterImportButton(actions,'',true,()=>{result=new Set(selected);dialog.close();});
    dialog.addEventListener('close',()=>{dialog.remove();resolve(result)},{once:true});refresh();
    try{dialog.showModal()}catch(e){dialog.remove();reject(e);}
  });
}

async function importRosterExcel(file, mode='protect') {
  if(!file||!requireRosterEdit()) return;
  if(rosterView.pendingEducationParts.size)return alert('교육일자·시간 미완성 입력을 먼저 확인하세요.');
  if(rosterState.importing) return alert('이미 다른 엑셀 파일을 분석 중입니다.');
  rosterState.importing=true;
  mode=mode==='latest'?'latest':'protect';
  const status=$('rosterImportStatus');
  try {
    status.textContent='엑셀 도구 불러오는 중…';
    await window.EHSLibs.ensure('xlsx');
    status.textContent=`${file.name} 분석 중…`;
    const buffer=await file.arrayBuffer();
    if(!requireRosterEdit())return;
    const book=await readRosterWorkbook(buffer);
    if(!requireRosterEdit())return;
    const result=parseExcelWorkbook(book);
    const groups=buildRosterImportGroups(result.records);
    if(groups.length && !(await rosterImportReview(result.records,groups))){
      status.textContent='↩ 오류 검토 취소 · 기존 명부 유지';return;
    }
    if(!requireRosterEdit())return;
    if(rosterView.pendingEducationParts.size || rosterState.saving || rosterState.autosavePaused){
      status.textContent='기존 저장 처리 또는 충돌 해결 후 다시 업로드해 주세요.';
      alert(status.textContent);return;
    }
    const excluded=new Set(groups.filter(g=>g.choice==='exclude').map(g=>g.key));
    const selected=result.records.filter((record,index)=>!excluded.has(rosterImportGroupKey(record,index)));
    const paged=pagedRoster();
    if(paged)status.textContent='서버 명단과 비교 중…';
    const importBase=paged?await paged.importBase(selected):null;
    if(!requireRosterEdit())return;
    const importRevision=rosterState.revision,importStamp=rosterState.serverTimestamp;
    const current=importBase?importBase.records:collectRows();
    const options={zeroIgnored:result.zeroIgnored,mode,today:getTodayDate(),...(importBase?{existingDuplicates:importBase.existingDuplicates}:{})};
    let merged=mergeRosterImport(current,selected,options);
    let applied=true;
    if(merged.rehireChanges.length){
      const approval=await rosterRehireSelection(merged.rehireChanges);
      if(approval===null){status.textContent='↩ 재입사 검토 취소 · 기존 명부 유지';return;}
      if(!requireRosterEdit()||rosterState.saving||rosterState.autosavePaused||rosterState.revision!==importRevision||rosterState.serverTimestamp!==importStamp)throw Error('연명부 상태가 변경되었습니다. 다시 업로드하세요.');
      merged=mergeRosterImport(current,selected,{...options,approvedRehireOrders:approval});
    }
    Object.assign(merged.stats,{originalRows:result.records.length,
      reviewRows:groups.reduce((n,g)=>n+g.rows.length,0),
      partialRows:groups.filter(g=>g.choice==='apply').reduce((n,g)=>n+g.rows.length,0),
      excludedRows:result.records.length-selected.length});
    merged.entries.unshift(...groups.map(g=>({kind:g.choice==='apply'?'오류값 제외':'인원 제외',
      where:g.rows.map(r=>r.__sourceLocation).join(', '),worker:rosterLabel(g.record),
      note:g.issues.join(' / ')+' · '+(g.choice==='apply'?'오류값 미반영, 기존 병합 보호 규칙 적용':'해당 인원 업로드 제외')})));
    const s=merged.stats;
    const needsReview=s.conflicts+s.ambiguous+s.skipped+s.existingDuplicates>0;
    if(applied && (needsReview || mode==='latest') && merged.changed) {
      applied=confirm(`${rosterAuditSummary(merged,true)}\n\n${mode==='latest'?'최신 교육일자이며 누적시간이 감소하지 않는 교육값만 교체합니다. 시간은 합산하지 않습니다. 기본정보 충돌 및 과거·시간감소 기록은 보류합니다.':'기존 값이 다른 항목은 덮어쓰지 않고 보고서에 남깁니다.'}\n신규 인원·빈칸 보완 및 허용된 교육 갱신을 적용할까요?\n\n[취소] 원본 명부 변경 없이 보고서만 표시`);
    }
    let headline='업로드 반영 취소 · 기존 명부 유지';
    let saved=false;
    if(applied && merged.changed) {
      if(!requireRosterEdit()||rosterState.saving||rosterState.autosavePaused||rosterState.revision!==importRevision||rosterState.serverTimestamp!==importStamp)throw Error('연명부 상태가 변경되었습니다. 다시 업로드하세요.');
      const importChanges=importBase?paged.importChanges(importBase,merged.records):null;
      validateRecordsForSave(importChanges||merged.records);
      if(importBase)paged.applyImport(importBase,importChanges);
      else renderRows(merged.records);
      markDirty();
      status.textContent='업로드 데이터 서버 저장 중…';
      saved=await saveRoster(false);
      if(importBase)await filterTable();
      headline=saved?'서버 저장 완료':'서버 저장 미확인 · 화면 변경사항은 남아 있습니다. 저장 상태를 확인하세요.';
      status.textContent=saved?`✓ ${s.added}명 추가 · 교육 ${s.updatedEducation}건 갱신 · 서버 저장 완료`:'업로드 변경사항 서버 저장 미확인';
    } else if(applied) {
      headline='변경할 데이터 없음 · 기존 명부 유지';
      status.textContent='✓ '+headline;
      saved=true;
    } else status.textContent='↩ '+headline;
    showRosterImportReport(merged,applied&&saved);
    rosterImportResultDialog({...merged,applied:applied&&saved},headline);
  } catch(error) {
    console.error('ROSTER 엑셀 분석 오류:',error);
    status.textContent='엑셀 업로드 오류 · 기존 명부 유지';
    alert('엑셀 업로드가 중단됐습니다.\n'+(error.message||String(error)));
  } finally { rosterState.importing=false; $('excelUpload').value=''; $('overwriteExcelUpload').value=''; }
}


function rosterBatchText(value) {
  return String(value??'').normalize('NFKC').trim();
}
function rosterBatchValue(value) {
  const raw=rosterBatchText(value);
  if(!raw)return '';
  const m=raw.match(/^([1-9]\d{0,3})(?:\s*차(?:\s*수)?)?$/);
  return m?m[1]+'차':null;
}
function resolveRosterImportBatch(value,sheetName){
  const column=rosterBatchValue(value), matches=[...rosterBatchText(sheetName).matchAll(/(?<!\d)(\d{1,4})\s*차/g)];
  const sheet=matches.length===1?rosterBatchValue(matches[0][1]):'';
  if(column===null)return {value:'',issue:'차수 열 형식 오류'};
  if(matches.length>1 || (matches.length===1&&!sheet))return {value:'',issue:'시트명 차수 확인 필요'};
  if(column&&sheet&&column!==sheet)return {value:'',issue:'차수 열 '+column+' / 시트명 '+sheet+' 불일치'};
  return {value:column||sheet||'',issue:''};
}
function rosterBatchName(value) {
  return rosterBatchText(value).replace(/[\s\u200B-\u200D\uFEFF]/g,'').toLowerCase();
}
function rosterBatchCompany(value) {
  return rosterBatchName(value).replace(/(?:\(주\)|㈜|주식회사|\(유\)|유한회사)/g,'');
}
function rosterBatchBirth(value) {
  let d;
  if(value instanceof Date&&!Number.isNaN(value.getTime())) d=String(value.getFullYear())+String(value.getMonth()+1).padStart(2,'0')+String(value.getDate()).padStart(2,'0');
  else {
    const raw=rosterBatchText(value);
    if(!/^[\d.\s/-]+$/.test(raw))return '';
    d=raw.replace(/\D/g,'');
    if(typeof value==='number'&&d.length===5)d=d.padStart(6,'0');
  }
  if(d.length===8&&/^(19|20)/.test(d))d=d.slice(2);
  if(!/^\d{6}$/.test(d))return '';
  const y=2000+Number(d.slice(0,2)),m=Number(d.slice(2,4)),day=Number(d.slice(4)),dt=new Date(Date.UTC(y,m-1,day));
  return dt.getUTCMonth()===m-1&&dt.getUTCDate()===day?d:'';
}
function bindTableEvents() {
  const tbody = $('tableBody');
  tbody.addEventListener('click',event=>{
    const btn=event.target.closest?.('.roster-person-number');
    if(btn&&requireAccess())window.openRosterPersonPopup?.(btn.closest('tr')?.dataset.uid);
  });
  tbody.addEventListener('input', event => {
    const target = event.target;
    if(target.matches('input[data-edu-part]')&&canEditRoster()){
      const row=target.closest('tr'),key=target.dataset.eduKey,p=row?._rosterInputs?.[key]?._rosterParts;
      if(p)rosterView.pendingEducationParts.set(row.dataset.uid+'::'+key,{date:p.date.value,hours:p.hours.value});return;
    }
    if (!target.matches('input[data-field]') || !canEditRoster()) return;
    const rec = rosterView.byId.get(target.closest('tr')?.dataset.uid);
    if (!rec) return;
    const key = target.dataset.field;
    if(['educationBatch','resignDate','rehireDate'].includes(key))return; // commit only validated completed input
    const value = key==='phone'?rosterPhoneEditValue(target.value,rec.phone):target.value;
    if (rec[key] !== value) {
      rec[key] = value;
      invalidateRecordCache(rec.uid);
      markDirty();
    }
    if (target.classList.contains('edu-input')) updateInputColor(target);
    if (key === 'educationType') applyRosterEducationTypeColor(target, value);
    if (key === 'resignDate' || key === 'rehireDate') {
      const row = target.closest('tr');
      if (row) row.classList.toggle('she-roster-resigned',rosterCurrentlyResigned(rec));
    }
    if (key === 'job' || key === 'eduClosed'){syncRosterCommon(rec);applyOccupationRulesToRow(target.closest('tr'));}
  });
  tbody.addEventListener('change', event => {
    const target = event.target;
    if(target.matches('input[data-edu-part]')){commitRosterEducationPart(target);return;}
    const row = target.closest('tr');
    if (target.classList.contains('row-checkbox')) {
      if (target.checked) {
        if (!rosterView.selected.has(row.dataset.uid)) rosterView.selectedFilteredCount++;
        rosterView.selected.add(row.dataset.uid);
      } else {
        if (rosterView.selected.has(row.dataset.uid)) rosterView.selectedFilteredCount--;
        rosterView.selected.delete(row.dataset.uid);
      }
      $('rosterSelectedCount').textContent = `선택 ${rosterView.selected.size}명`;
      updateSelectAllCheck();
      return;
    }
    if (!target.matches('input[data-field]') || !canEditRoster()) return;
    const rec = rosterView.byId.get(row?.dataset.uid);
    if(['resignDate','rehireDate'].includes(target.dataset.field)){commitRosterEmploymentInput(target,rec);if(target._rehirePending)return;}
    if(target.dataset.field==='educationBatch'){
      const batch=rosterBatchValue(target.value);
      if(batch===null){alert('차수는 1~9999 또는 1차 형식으로 입력하세요.');target.value=rec?.educationBatch||'';return;}
      target.value=batch;
    }
    const storedValue=target.dataset.field==='phone'?rosterPhoneEditValue(target.value,rec?.phone):target.value;
    if(target.dataset.field==='phone')target.value=formatRosterPhone(storedValue);
    if (rec && rec[target.dataset.field] !== storedValue) {
      rec[target.dataset.field] = storedValue;
      invalidateRecordCache(rec.uid);
      markDirty();
    }
    if (target.dataset.field === 'job')syncRosterCommon(rec);
    if (target.dataset.field === 'educationType') applyRosterEducationTypeColor(target, target.value);
    if (['company','process','job','educationBatch'].includes(target.dataset.field)) updateFilterDropdowns();
    if (['resignDate','rehireDate'].includes(target.dataset.field) && row && rec) {
      row.classList.toggle('she-roster-resigned',rosterCurrentlyResigned(rec));
    }
    refreshRosterAfterEdit(target);
  });
  tbody.addEventListener('focusin', event => {
    const input = event.target;
    if (input.matches('input.edu-input[data-field]')) input.dataset.beforeFocus = input.value;
  });
  tbody.addEventListener('focusout', event => {
    const input = event.target;
    if (!input.matches('input[data-field]')) return;
    const rec = rosterView.byId.get(input.closest('tr')?.dataset.uid);
    if(input.dataset.field==='educationBatch')return;
    if(['resignDate','rehireDate'].includes(input.dataset.field)){commitRosterEmploymentInput(input,rec);return;}
    if(input.dataset.field==='phone'){
      if(rec&&canEditRoster()){
        const value=rosterPhoneEditValue(input.value,rec.phone);
        if(rec.phone!==value){rec.phone=value;invalidateRecordCache(rec.uid);markDirty();}
        input.value=formatRosterPhone(rec.phone);
      }
      return;
    }
    if (input.classList.contains('edu-input')) validateEduInput(input);
    if (['resignDate','rehireDate','samsungStartDate','educationStartDate','eduRegular'].includes(input.dataset.field)) {
      const value = input.value.trim();
      input.classList.toggle('roster-invalid', Boolean(value && !strictDate(value)));
    }
    // 0시간 복구·교육 형식 정규화 등 blur 후 값이 수정되면 기록에도 즉시 반영.
    if (rec && rec[input.dataset.field] !== input.value) {
      rec[input.dataset.field] = input.value;
      syncRosterCommon(rec);invalidateRecordCache(rec.uid);
      markDirty();
    }
  });
  $('excelUpload').addEventListener('change',event => importRosterExcel(event.target.files?.[0]));
  $('overwriteExcelUpload').addEventListener('change',event=>importRosterExcel(event.target.files?.[0],'latest'));
  bindRosterSearchInput($('searchInput'),debounceRosterSearch,()=>{clearTimeout(rosterView.searchTimer);rosterView.searchTimer=null;});
  $('sortRosterNo').addEventListener('click',()=>toggleRosterDateSort('__no'));
  $('sortEducationBatch').addEventListener('click',()=>toggleRosterDateSort('educationBatch'));
  $('sortEduCommon').addEventListener('click',()=>toggleRosterDateSort('eduCommonOther'));
  $('sortEduCommonSupervisor').addEventListener('click',()=>toggleRosterDateSort('eduCommonSupervisor'));
  $('sortSamsungStart').addEventListener('click',()=>toggleRosterDateSort('samsungStartDate'));
  rosterVirtualScroller().addEventListener('scroll',scheduleRosterVirtualScroll,{passive:true});
  window.addEventListener('resize',()=>{rosterView.virtualSource=null;showRosterPage();scheduleRosterVirtualScroll();},{passive:true});
  const params = new URLSearchParams(window.location.search);
  const filter = params.get('filter');
  if (filter === 'expired' || filter === 'active' || filter === 'soon') $('filterDueDate').value = filter;
  if (params.get('resign') === 'resigned') $('filterResign').value = 'resigned';
}

async function initializeRoster() {
  try {
    if (!window.SHESEC?.client) throw new Error('EHS 서버 연결 모듈을 읽지 못했습니다.');
    rosterState.client = window.SHESEC.client;
    bindTableEvents();
    const accepted = await verifyRosterAccess(true);
    if (!accepted) return;
    await loadRoster(true);
  } catch (error) {
    console.error('ROSTER 초기화 실패:',error);
    displayAccess('연명부 불러오기 실패', `데이터를 불러오지 못했습니다. ${error.message || String(error)}`);
    setSaveStatus('서버 조회 실패', 'error');
  }
}

let rosterSyncPending=new Set(),rosterSyncTimer=null,rosterSyncRunning=false,rosterLastCatchup=0,rosterSyncErrors=0;
const ROSTER_SYNC_DELAY=200,ROSTER_SYNC_BUSY_DELAY=1000,ROSTER_SYNC_ERROR_DELAY=2000;
function rosterCatchupInterval(){return window.SHESEC?.syncReady?60000:15000;}
function scheduleRosterSync(keys=['roster'],delay=ROSTER_SYNC_DELAY){
  for(const key of keys)if(['roster','roster_flags'].includes(key))rosterSyncPending.add(key);
  if(rosterSyncTimer||rosterSyncRunning||!rosterSyncPending.size||document.hidden)return;
  rosterSyncTimer=setTimeout(async()=>{
    rosterSyncTimer=null;
    if(document.hidden||!rosterState.ready||!rosterState.authorized)return;
    if(rosterSyncRunning||!rosterAutoSyncSafe()){
      if(!rosterState.autosavePaused&&$('rosterSaveStatus').dataset.kind!=='error'&&(rosterState.dirty||rosterState.saving||rosterState.importing||rosterFocusedDraft()||rosterView.pendingEducationParts.size))setSaveStatus('● 서버 변경 감지 · 현재 작업 보호 중','pending');
      scheduleRosterSync([],ROSTER_SYNC_BUSY_DELAY);return;
    }
    rosterSyncRunning=true;const keys=[...rosterSyncPending];rosterSyncPending.clear();
    let nextDelay=ROSTER_SYNC_DELAY;
    try{
      if(keys.includes('roster')&&!(await loadRoster(true,true))){rosterSyncPending.add('roster');nextDelay=ROSTER_SYNC_BUSY_DELAY;}
      if(keys.includes('roster_flags'))await refreshRosterHealth(true);
      rosterSyncErrors=0;
    }catch(error){
      console.warn('연명부 자동 동기화 실패',error);
      for(const key of keys)rosterSyncPending.add(key);
      if(!rosterState.autosavePaused&&$('rosterSaveStatus').dataset.kind!=='error')setSaveStatus('서버 변경 확인 필요 · 기존 화면 유지','pending');
      // Retry quickly once; back off on sustained network/server errors.
      rosterSyncErrors=Math.min(rosterSyncErrors+1,5);
      nextDelay=Math.min(30000,ROSTER_SYNC_ERROR_DELAY*2**(rosterSyncErrors-1));
    }finally{rosterSyncRunning=false;if(rosterSyncPending.size)scheduleRosterSync([],nextDelay);}
  },delay);
}
document.addEventListener('she:sync-change',e=>scheduleRosterSync(e.detail?.keys||[]));
document.addEventListener('she:permission-hint',async()=>{
  const was=rosterState.authorized;
  if(await verifyRosterAccess(true)){
    if(!was&&!rosterState.ready)await loadRoster(true);
    else scheduleRosterSync(['roster_flags']);
  }
});
window.addEventListener('DOMContentLoaded',initializeRoster);
document.addEventListener('visibilitychange',() => {
  if (!document.hidden && rosterState.ready) {verifyRosterAccess(true);scheduleRosterSync(['roster']);}
});
window.addEventListener('pageshow', e => {
  if (e.persisted && rosterState.ready) {verifyRosterAccess(true);scheduleRosterSync(['roster']);}
});
// Spread permission heartbeat across shift-start users without changing the
// existing server-side authorization or Excel import/export behavior.
setTimeout(() => setInterval(() => {
  if (!document.hidden && rosterState.ready) {
    if (window.SHESEC?.routineCheckDue?.() !== false) verifyRosterAccess(true);
    if (getTodayDate() !== rosterView.lastDay) filterTable(false);
  }
}, 45000), Math.floor(Math.random() * 12000));
// Check only the local deadline every 5 seconds; a network request is made
// only when the version-check deadline expires. The existing bridge uses
// conditional version reads/deltas, not a full roster download on every poll.
setTimeout(()=>setInterval(()=>{
  if(!document.hidden&&rosterState.ready&&rosterState.authorized&&!rosterSyncRunning&&!rosterSyncTimer&&Date.now()-rosterLastCatchup>=rosterCatchupInterval())scheduleRosterSync(['roster']);
},5000),Math.floor(Math.random()*5000));
window.addEventListener('focus',()=>{
  if(!document.hidden&&rosterState.ready&&rosterState.authorized&&Date.now()-rosterLastCatchup>=5000)scheduleRosterSync(['roster']);
});
window.addEventListener('beforeunload',event => {
  if (rosterState.dirty||rosterView.pendingEducationParts.size) { event.preventDefault(); event.returnValue = ''; }
});


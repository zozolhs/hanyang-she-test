
    'use strict';

    /*
     * 한양이엔지 SHE EDUCATION 통합 관리
     * hanyang_safety_store / main_v1_edu_schedule.items: 교육 일정 객체 배열
     * hanyang_safety_store / main_v1_roster_master.items: 근로자 연명부 배열
     * hanyang_safety_store / main_v12_users_master.users: 서버 권한 마스터
     *
     * 공개 클라이언트 키 및 sessionStorage 검증은 보안 경계가 아닙니다.
     * 운영 환경에서는 Supabase Auth + RLS 또는 서버 Edge Function으로
     * 권한별 읽기/쓰기 및 개인정보 접근을 반드시 강제해야 합니다.
     */
    const CONFIG = Object.freeze({
      url: 'https://ahmqthuympannqsrszvv.supabase.co',
      key: 'sb_publishable_K7UKB4Kn2wiijlqPBXZL0Q_NOt3frvV',
      table: 'hanyang_safety_store',
      usersRow: 'main_v12_users_master',
      rosterRow: 'main_v1_roster_master',
      scheduleRow: 'main_v1_edu_schedule',
      userSession: 'hy_logged_user_session_v15',
      adminSession: 'hy_admin_verified_session_v15',
      superSession: 'hy_super_admin_verified_v15'
    });
    const EDU_FIELDS = Object.freeze([
      'eduCommon','edu13ho','edu38ho','edu4ho','edu35ho',
      'eduClosed','edu2ho','eduCrane'
    ]);
    const REQUIRED_FIVE = Object.freeze(['eduCommon','edu13ho','edu38ho','edu4ho','edu35ho']);
    const COURSE_LABELS = Object.freeze({
      eduCommon:'공통교육',edu13ho:'13호(운반)',edu38ho:'38호(화재)',
      edu4ho:'4호(인화)',edu35ho:'35호(허가)',eduClosed:'34호(밀폐)',eduMsds:'MSDS (연명부 미연동)',
      eduCrane:'크레인',edu2ho:'2호(용접)',eduRegular:'정기교육'
    });
    const EDU_SCOPES=Object.freeze({education_schedule:'교육일정',education_iris:'홍채등록',education_history:'교육이력',education_regular:'정기안전교육',education_reports:'교육 보고서'});
    const requestedScope=new URLSearchParams(location.search).get('scope');
    const scoped=Object.hasOwn(EDU_SCOPES,requestedScope)?requestedScope:null;
    const CATEGORIES = Object.freeze({
      new:'특별교육',regular:'정기교육',
      special:'특별교육',health:'기타교육',other:'기타교육'
    });
    // UI categories are consolidated; legacy stored values remain intact until an explicit category change.
    function educationCategoryChoice(value) {
      return value==='new'||value==='special'?'special':value==='regular'?'regular':'other';
    }
    function educationCategoryForSave(value,current) {
      const choice=educationCategoryChoice(value);
      return current&&Object.hasOwn(CATEGORIES,current.category)&&educationCategoryChoice(current.category)===choice
        ? current.category : choice;
    }
    const STATUSES = Object.freeze({scheduled:'예정',completed:'교육 완료',cancelled:'취소'});
    const state = {
      client: null, authorized: false, isSuper: false, rosterAllowed: false,
      user: null, authInProgress: null, lastAuthAt: 0, ready: false,
      scheduleExists: false, scheduleTimestamp: null, scheduleDocuments: [],
      events: [], roster: null, rosterReady: false,
      rosterSnapshotAt: null, rosterSnapshotKey:null, dirty: false, saving: false, revision: 0,
      queuedSave: false, savePaused: false, calendarMonth: new Date(new Date().getFullYear(),new Date().getMonth(),1),
      showAllEvents: false, editingId: null, draftAttendees: new Set(),
      remoteChanged: false, channel: null, reloadInProgress: false,
      lastRosterFetch: 0, lastScheduleFetch: 0, toastTimer: null,
      rosterReadSerial:0, scheduleReadSerial:0, confirmRefreshRequired:false
    };
    const $ = id => document.getElementById(id);
    const sameId = (a,b) => String(a || '').trim() === String(b || '').trim();

    function notify(message) {
      const node = $('eduToast');
      node.textContent = message;
      node.hidden = false;
      clearTimeout(state.toastTimer);
      state.toastTimer = setTimeout(() => node.hidden = true, 4200);
    }
    function updateStatus(id, text, kind) {
      $(id).textContent = text;
      $(id).dataset.kind = kind || '';
    }
    function showAccess(title, message, maintenance = false) {
      window.SHEWorkspace?.clear();
      state.authorized = false;
      state.rosterReadSerial++;state.scheduleReadSerial++;
      document.documentElement.classList.add('edu-locked');
      $('eduAccessOverlay').removeAttribute('data-ehs-entry-pending');
      $('accessTitle').textContent = title;
      $('accessMessage').textContent = message;
      $('eduAccessOverlay').hidden = false;
      $('eduAccessOverlay').dataset.maintenance = String(maintenance);
      $('eventModal').hidden = true;
      $('reportModal').hidden = true;
      $('irisModal').hidden = true;
      $('confirmModal').hidden = true;
      $('batchModal').hidden = true;
      if(scoped){state.statMemo=null;state.importIndexRef=null;state.importIndexes=null;state.regularMonthlyCache=null;state.batchBaseCache=null;$('eduHistoryScopedRows')?.replaceChildren();state.roster=null;state.rosterReady=false;state.events=[];state.reports=[];state.scheduleDocuments=[];state.ready=false;state.lastScheduleFetch=state.lastRosterFetch=0;state.workerIndex=new Map();state.workerSearch=[];for(const id of ['scheduleList','calendarGrid','batchReportList'])$(id).replaceChildren();}
    }
    function clearAccess() {
      $('eduAccessOverlay').hidden = true;
      document.documentElement.classList.remove('edu-locked');
    }
    function sessionUser() {
      try { return JSON.parse(sessionStorage.getItem(CONFIG.userSession) || 'null'); }
      catch (_) { return null; }
    }
    function normalizeBirth6(raw) {
      const digits = String(raw || '').replace(/\D/g,'');
      return digits.length >= 8 && /^(19|20)/.test(digits)
        ? digits.slice(2,8) : digits.slice(0,6);
    }
    function matchServerUser(users, candidate) {
      if (!candidate || !candidate.name) return null;
      const clean = text => String(text || '').replace(/\s/g,'');
      const sessionId = String(candidate.id ?? '').trim();
      const birth = normalizeBirth6(candidate.birth || candidate.dob || candidate.birthDate);
      return users.find(user => {
        if (!user || clean(user.name) !== clean(candidate.name)) return false;
        const userId = String(user.id ?? '').trim();
        const userBirth = normalizeBirth6(user.birth || user.dob || user.birthDate);
        if (sessionId && userId && sessionId !== userId) return false;
        if (birth && userBirth && birth !== userBirth) return false;
        return Boolean((sessionId && userId && sessionId === userId) || (birth && userBirth && birth === userBirth));
      }) || null;
    }
    function approved(user) {
      return Boolean(user && user.status === 'approved' && user.allowed !== false &&
        user.blocked !== true && user.isBlocked !== true);
    }
    async function verifyAccess(force = false) {
      if (state.authInProgress) return state.authInProgress;
      if (!force && state.authorized && Date.now()-state.lastAuthAt < 10000) return true;
      state.authInProgress = (async () => {
        try {
          const result = await window.SHESEC.guard(scoped||'education_menu',true);
          if(result.ok&&!scoped&&!window.SHESEC.permit(result.profile,'education')){
            const first=Object.keys(EDU_SCOPES).find(k=>window.SHESEC.permit(result.profile,k));
            if(first){const u=new URL(location.href);u.searchParams.set('scope',first);location.replace(u.href);return false;}
          }
          if(result.ok&&requestedScope&&!scoped){showAccess('접근 제한','존재하지 않는 교육 메뉴입니다.');return false;}
          if (!result.ok) {
            state.authorized = false;
            showAccess(result.reason==='maintenance' ? '서버 점검 중' : 'EDUCATION 접근 제한',
              '승인된 EDUCATION 관리자로 로그인한 뒤 이용할 수 있습니다.',
              result.reason==='maintenance');
            return false;
          }
          state.user = result.profile;
          window.SHEWorkspace?.apply(result.profile);
          state.isSuper = result.profile.role==='super_admin';
          const hadFullRoster=state.rosterAllowed;
          state.rosterAllowed = state.isSuper ||
            (['admin','viewer_admin'].includes(result.profile.role)&&result.profile.permissions?.roster===true);
          state.authorized = true;
          if(hadFullRoster&&!state.rosterAllowed){
            // Remove the extra birth field and derived caches without discarding selected attendees or form drafts.
            if(Array.isArray(state.roster))state.roster=state.roster.map(({birth,...worker})=>worker);
            state.rosterSnapshotKey=null;state.batchBaseCache=null;rebuildWorkerIndex();renderStatistics();
            if(!$('eventModal').hidden)renderAttendeeOptions();
            if(!$('irisModal').hidden)renderIrisAttendees();
            if(!$('batchModal').hidden)renderBatchMatrix();
            if(!$('reportModal').hidden)renderCompanyReport();
            scheduleEducationSync(['education_roster']);
          }
          state.lastAuthAt = Date.now();
          applyEducationWritePermissions();applyScopedLayout(result.profile);
          $('eduUserBadge').textContent = state.isSuper ? '최고관리자' : `EDUCATION 관리자 · ${result.profile.name}`;
          for (const id of ['rosterLink','expiredLink']) {
            $(id).setAttribute('aria-disabled',String(!state.rosterAllowed));
          }
          clearAccess(); return true;
        } catch (error) {
          console.error('EDUCATION 인증 실패',error);
          state.authorized = false;
          showAccess('인증 오류','Supabase Auth 및 RLS 설정을 확인해 주세요.');
          return false;
        }
      })();
      try { return await state.authInProgress; }
      finally { state.authInProgress = null; }
    }

    function canEditEducation() {
      return state.authorized && (!scoped||!['education_history','education_regular'].includes(scoped)) && window.SHESEC.canWrite(state.user,scoped||'education');
    }
    function canDeleteCompletedEducation(e) {
      return !!(state.authorized && state.user?.role==='super_admin' && ['education','iris'].includes(e?.kind) && e?.status==='completed');
    }
    function requireEditEducation() {
      if(!requireAccess())return false;
      if(!canEditEducation()){notify('EDUCATION 열람 전용입니다. 수정 권한이 없습니다.');return false;}
      return true;
    }
    function applyEducationWritePermissions() {
      const allowed=canEditEducation();
      for(const id of ['saveScheduleBtn','addScheduleBtn','addFromCalendarBtn',
        'addIrisBtn','addIrisCalendarBtn','newBatchReportBtn']){
        const button=$(id);
        if(!button)continue;
        button.hidden=!allowed||(scoped&&(
          (['addIrisBtn','addIrisCalendarBtn'].includes(id)&&scoped!=='education_iris')||
          (['addScheduleBtn','addFromCalendarBtn'].includes(id)&&scoped!=='education_schedule')||
          (id==='newBatchReportBtn'&&scoped!=='education_reports')));
        if(scoped)button.disabled=!state.ready||!state.rosterReady;
      }
    }
    function applyScopedLayout(p){
      const nav=document.getElementById('eduScopeNav');
      const items=[...(window.SHESEC.permit(p,'education')?[['','통합 교육관리']]:[]),...([['education_schedule','교육일정'],['education_iris','홍채일정']].filter(([k])=>window.SHESEC.permit(p,k)))];
      const signature=JSON.stringify(items);if(nav.dataset.signature!==signature){nav.replaceChildren();nav.dataset.signature=signature;
      for(const [k,label] of items){const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent=label;b.setAttribute('aria-pressed',String((scoped||'')===k));b.onclick=()=>{if(state.dirty||state.saving){notify('저장되지 않은 변경사항을 먼저 저장하세요.');return;}const u=new URL(location.href);if(k)u.searchParams.set('scope',k);else u.searchParams.delete('scope');location.href=u.href;};nav.append(b);}}
      if(!scoped)return;
      $('eduHistoryScoped').hidden=scoped!=='education_history';
      $('dayAgendaAddBtn').hidden=scoped!=='education_schedule'||!canEditEducation();
      const set=(selector,hide)=>{const e=document.querySelector(selector);if(e)e.style.display=hide?'none':'';};
      set('#sheEduWorkQueue',scoped!=='education_schedule');
      set('[aria-labelledby="calendarTitle"]',!['education_schedule','education_iris'].includes(scoped));
      set('[aria-labelledby="statsTitle"]',!['education_history','education_regular'].includes(scoped));
      set('[aria-labelledby="scheduleTitle"]',scoped==='education_reports');
      set('[aria-labelledby="reportsHeading"]',scoped!=='education_reports');
      set('.period-panel',scoped!=='education_regular');set('.regular-card',scoped!=='education_regular');
      set('.stat-summary-row',scoped!=='education_history');set('.quick-link-list',scoped!=='education_history');
      set('#expiredLink',true);set('#openCompanyReport',scoped!=='education_history');set('#rosterLink',true);
      $('scheduleTitle').textContent=EDU_SCOPES[scoped]+' · 상세 목록';
      $('eduScopeHeading').textContent=EDU_SCOPES[scoped]+' 관리';
    }

    function requireAccess() {
      if (!state.authorized || !state.ready) {
        notify('교육관리 권한이 없거나 아직 서버 데이터가 준비되지 않았습니다.');
        return false;
      }
      return true;
    }
    function todayString() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
    function strictDate(raw) {
      const match = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return null;
      const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
      const value = new Date(year,month-1,day);
      if (value.getFullYear() !== year || value.getMonth() !== month-1 || value.getDate() !== day)
        return null;
      return value;
    }
    function formatDate(d) {
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
    function addCalendarMonths(date, count) {
      const result = new Date(date.getFullYear(),date.getMonth()+count,1);
      const maxDay = new Date(result.getFullYear(),result.getMonth()+1,0).getDate();
      result.setDate(Math.min(date.getDate(),maxDay));
      return result;
    }
    function educationState(raw, referenceDay = strictDate(todayString())) {
      // roster.html의 parseEducation 판정 규칙과 동일.
      const value = String(raw || '').trim();
      const dateMatch = value.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      const hourMatch = value.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*h\b/i);
      const date = dateMatch ? strictDate(dateMatch[1]) : null;
      const hours = hourMatch ? Number(hourMatch[1]) : 0;
      const completed = hours >= 8;
      const dueDate = date ? addCalendarMonths(date,2) : null;
      const expired = !completed && Boolean(dueDate && referenceDay && dueDate <= referenceDay);
      return { completed, expired, dueDate, hours };
    }
    function workerEducation(worker) {
      const statuses = EDU_FIELDS.map(key => educationState(worker[key]));
      return {
        completed: REQUIRED_FIVE.every(key => educationState(worker[key]).completed),
        expired: statuses.some(s => s.expired)
      };
    }
    function safeNumber(value) {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }
    function attendeeKey(worker, index = -1) {
      const number = String(worker.workerNo || '').trim();
      const uid = String(worker.uid || worker._uid || worker.id || '').trim();
      if (number) return `worker:${number}`;
      if (uid) return `uid:${uid}`;
      // 레거시 데이터는 연명부에서 근로번호 또는 UID를 부여·저장해야 안정적으로 연결됩니다.
      return `legacy:${index}`;
    }
    function normalizeWorker(worker) {
      return worker && typeof worker === 'object' ? worker : {};
    }
    function calculateStats(workers) {
      const result = {total:0,active:0,completed:0,expired:0,companies:[]};
      const companies = new Map();
      for (const worker of workers) {
        if (!worker || typeof worker !== 'object') continue;
        result.total++;
        const resigned = Boolean(String(worker.resignDate || '').trim());
        if (!resigned) result.active++;
        const status = workerEducation(worker);
        if (status.completed) result.completed++;
        if (status.expired) result.expired++;
        const companyName = String(worker.company || '').trim() || '업체 미입력';
        if (!companies.has(companyName)) companies.set(companyName,{company:companyName,total:0,completed:0,expired:0});
        const row = companies.get(companyName);
        row.total++;
        if (status.completed) row.completed++;
        if (status.expired) row.expired++;
      }
      result.companies = [...companies.values()]
        .sort((a,b) => b.total - a.total || a.company.localeCompare(b.company,'ko'));
      return result;
    }
    function renderStatistics() {
      if(scoped==='education_regular'){renderRegularStats();return;}
      if(scoped&&scoped!=='education_history')return;
      if (!state.rosterReady || !state.roster) {
        for (const id of ['statTotal','statActive','statCompleted','statExpired']) $(id).textContent = '-';
        return;
      }
      const summary = calculateStats(state.roster);
      $('statTotal').textContent = summary.total.toLocaleString('ko-KR') + '명';
      $('statActive').textContent = summary.active.toLocaleString('ko-KR') + '명';
      $('statCompleted').textContent = summary.completed.toLocaleString('ko-KR') + '명';
      $('statExpired').textContent = summary.expired.toLocaleString('ko-KR') + '명';
      renderRegularStats();
      if(scoped==='education_history')renderScopedHistory();
    }
    let historyPage=0;
    function renderScopedHistory(){
      if(scoped!=='education_history'||!state.authorized)return;
      const q=$('eduHistoryScopedSearch').value.trim().toLowerCase(),rows=(state.roster||[]).filter(w=>!q||[w.name,w.company,w.job,w.workerNo].some(v=>String(v||'').toLowerCase().includes(q)));
      const pages=Math.max(1,Math.ceil(rows.length/25));historyPage=Math.max(0,Math.min(historyPage,pages-1));
      const root=$('eduHistoryScopedRows');root.replaceChildren();const table=el('table','report-table'),head=el('thead'),tr=el('tr');
      const cols=[['workerNo','근로번호'],['name','성명'],['company','업체'],['job','공종'],['eduCommon','공통'],['edu13ho','13호'],['edu38ho','38호'],['edu4ho','4호'],['edu35ho','35호'],['eduClosed','밀폐'],['edu2ho','2호'],['eduCrane','크레인']];
      for(const [,v] of cols)tr.append(el('th','',v));head.append(tr);table.append(head);const body=el('tbody');
      for(const w of rows.slice(historyPage*25,historyPage*25+25)){const row=el('tr');for(const [k] of cols)row.append(el('td','',String(w[k]||'—')));body.append(row);}table.append(body);root.append(table);
      $('eduHistoryPage').textContent=(historyPage+1)+' / '+pages+' · '+rows.length+'명';$('eduHistoryPrev').disabled=historyPage===0;$('eduHistoryNext').disabled=historyPage>=pages-1;
    }
    function makeId() {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
      return `edu-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,11)}`;
    }
    function asString(value) { return value == null ? '' : String(value); }
    function normalizeEducationBatch(value) {
      const text=String(value??'').normalize('NFKC').trim();
      if(!text)return '';
      const match=text.match(/^([1-9]\d{0,3})\s*차?$/);
      return match?match[1]+'차':'';
    }
    // Presentation only: numbered education batches first, then start time.
    // Keep the persisted event order and the existing category sections unchanged.
    function calendarBatchOrder(e){
      const batch=e.kind==='iris'||e.category==='regular'?'':normalizeEducationBatch(e.educationBatch);
      return batch?Number.parseInt(batch,10):Infinity;
    }
    function compareCalendarEvents(a,b){
      const x=calendarBatchOrder(a),y=calendarBatchOrder(b);
      if(x!==y)return x<y?-1:1;
      return String(a.startTime||'').localeCompare(String(b.startTime||''))||
        String(a.title||'').localeCompare(String(b.title||''),'ko')||
        String(a.id||'').localeCompare(String(b.id||''));
    }
    function normalizeRegularDetail(value){return value==='supervisor'||value==='worker'?value:'';}
    function normalizeCalendarGroupKey(value){
      return value==='regular:supervisor'||value==='regular:worker'?value:normalizeEducationBatch(value);
    }
    function calendarGroupLabel(key){
      return key==='regular:supervisor'?'정기교육 · 관리감독자':key==='regular:worker'?'정기교육 · 근로자':key+' 교육';
    }
    function calendarGroupShortLabel(key){
      return key==='regular:supervisor'?'관리감독자':key==='regular:worker'?'근로자':key;
    }
    function calendarEventGroupKey(e){
      if(e.kind==='iris')return '';
      if(e.category==='regular'){const detail=normalizeRegularDetail(e.regularDetail);return detail?'regular:'+detail:'';}
      return normalizeEducationBatch(e.educationBatch);
    }
    function normalizeEvent(source) {
      const event = source && typeof source === 'object' ? source : {};
      const status = asString(event.status || 'scheduled');
      const category = asString(event.category || 'other');
      const rawAttendees = event.attendeeKeys ?? event.participantKeys ?? event.attendees ?? [];
      const keys = Array.isArray(rawAttendees)
        ? rawAttendees.map(x => typeof x === 'string' ? x : x?.key || x?.uid || '').filter(Boolean)
        : [];
      const guests = Array.isArray(event.guests) ? event.guests.map(asString).filter(Boolean) : [];
      return {
        id: asString(event.id || event.uid || makeId()),
        title: asString(event.title || event.name || '').trim(),
        educationBatch:normalizeEducationBatch(event.educationBatch),
        ...calendarEventColorField(event),
        ...(category==='regular'&&normalizeRegularDetail(event.regularDetail)?{regularDetail:normalizeRegularDetail(event.regularDetail)}:{}),
        category: CATEGORIES[category] ? category : 'other',
        status: STATUSES[status] ? status : 'scheduled',
        date: asString(event.date || event.educationDate || ''),
        startTime: asString(event.startTime || event.start || '09:00'),
        endTime: asString(event.endTime || event.end || '13:00'),
        hours: event.hours == null || event.hours === '' ? 4 : Number(event.hours),
        location: asString(event.location || ''),
        instructor: asString(event.instructor || ''),
        courseKey: COURSE_LABELS[event.courseKey] ? event.courseKey : '',
        attendeeKeys: [...new Set(keys)],
        guests: [...new Set(guests)],
        notes: asString(event.notes || ''),
        createdAt: asString(event.createdAt || new Date().toISOString())
      };
    }
    function extractEvents(data) {
      const candidates = [data?.items,data?.documents?.[0]?.events,data?.documents?.[0]?.schedules];
      const valid = candidates.find(value => Array.isArray(value) && value.length > 0) ||
        candidates.find(Array.isArray) || [];
      return valid.map(normalizeEvent).filter(event => event.title && strictDate(event.date));
    }
    function compareEvents(a,b) {
      return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title,'ko');
    }
    function el(tag,className,textValue) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (textValue != null) node.textContent = textValue;
      return node;
    }
    function eventBadge(event) {
      return event.status === 'completed' ? 'badge-green' :
        event.status === 'cancelled' ? 'badge-grey' : 'badge-blue';
    }
    // Verified Korean public holidays, including additional 2025 temporary holidays and 2026 legal changes.
    // Source: KASI calendar data, KASA 2027 calendar standards (2026-06-29), MPM notices and amended holiday regulations.
    // Extend the table when a new official annual calendar or temporary holiday is announced.
    const KR_EDU_HOLIDAYS = Object.freeze({"2025":{"01-01":"신정","01-27":"임시공휴일","01-28":"설 연휴","01-29":"설날","01-30":"설 연휴","03-01":"삼일절","03-03":"대체공휴일(삼일절)","05-05":"어린이날·부처님오신날","05-06":"대체공휴일","06-03":"대통령선거일","06-06":"현충일","08-15":"광복절","10-03":"개천절","10-05":"추석 연휴","10-06":"추석","10-07":"추석 연휴","10-08":"대체공휴일(추석)","10-09":"한글날","12-25":"성탄절"},"2026":{"01-01":"신정","02-16":"설 연휴","02-17":"설날","02-18":"설 연휴","03-01":"삼일절","03-02":"대체공휴일(삼일절)","05-01":"노동절","05-05":"어린이날","05-24":"부처님오신날","05-25":"대체공휴일(부처님오신날)","06-03":"전국동시지방선거","06-06":"현충일","07-17":"제헌절","08-15":"광복절","08-17":"대체공휴일(광복절)","09-24":"추석 연휴","09-25":"추석","09-26":"추석 연휴","10-03":"개천절","10-05":"대체공휴일(개천절)","10-09":"한글날","12-25":"성탄절"},"2027":{"01-01":"신정","02-06":"설 연휴","02-07":"설날","02-08":"설 연휴","02-09":"대체공휴일(설날)","03-01":"삼일절","05-01":"노동절","05-03":"대체공휴일(노동절)","05-05":"어린이날","05-13":"부처님오신날","06-06":"현충일","07-17":"제헌절","07-19":"대체공휴일(제헌절)","08-15":"광복절","08-16":"대체공휴일(광복절)","09-14":"추석 연휴","09-15":"추석","09-16":"추석 연휴","10-03":"개천절","10-04":"대체공휴일(개천절)","10-09":"한글날","10-11":"대체공휴일(한글날)","12-25":"성탄절","12-27":"대체공휴일(성탄절)"}});
    function applyCalendarHoliday(cell,number,day,key){
      const holiday=KR_EDU_HOLIDAYS[day.getFullYear()]?.[key.slice(5)]||'';
      if(day.getDay()===0)cell.classList.add('is-sunday');
      if(!holiday)return;
      cell.classList.add('is-holiday');
      number.title+=(number.title?' · ':'')+holiday;
      const aria=number.getAttribute('aria-label');
      if(aria)number.setAttribute('aria-label',aria+' · '+holiday);
      const cellAria=cell.getAttribute('aria-label');
      if(cellAria)cell.setAttribute('aria-label',cellAria+' · '+holiday);
      const label=el('span','cal-holiday-label',holiday);
      label.title=holiday;
      cell.appendChild(label);
    }
    function updateCalendarHolidayNote(year){
      const note=$('calendarHolidayNote');
      if(!note)return;
      const covered=Object.prototype.hasOwnProperty.call(KR_EDU_HOLIDAYS,year);
      note.classList.toggle('is-unverified',!covered);
      note.textContent=covered?'빨간색: 일요일·공휴일 (2025~2027년 확인 자료)':'공휴일 자료 미등록 연도입니다. 일요일만 빨간색으로 표시되며 공휴일은 별도 확인이 필요합니다.';
    }
    function renderCalendar() {
      const grid = $('calendarGrid');
      const first = new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth(),1);
      const year = first.getFullYear(), month = first.getMonth();
      $('monthLabel').textContent = `${year}년 ${month+1}월`;
      updateCalendarHolidayNote(year);
      const frag = document.createDocumentFragment();
      for (const weekday of ['일','월','화','수','목','금','토']) {
        frag.appendChild(el('div','cal-day-header',weekday));
      }
      const start = new Date(year,month,1 - first.getDay());
      const cells = Math.ceil((first.getDay() + new Date(year,month+1,0).getDate())/7)*7;
      const calendarToday=todayString();
      const eventsByDay = new Map();
      for (const event of state.events) {
        if (!eventsByDay.has(event.date)) eventsByDay.set(event.date,[]);
        eventsByDay.get(event.date).push(event);
      }
      for (let i = 0; i < cells; i++) {
        const day = new Date(start.getFullYear(),start.getMonth(),start.getDate()+i);
        const key = formatDate(day);
        const dayEvents = (eventsByDay.get(key) || []).sort(compareCalendarEvents);
        const cell = el('div','cal-cell');
        if (day.getMonth() !== month) cell.classList.add('is-other-month');
        if (dayEvents.length) cell.classList.add('has-event');
        if (key === calendarToday) cell.classList.add('is-today');
        const number = el('button','cal-date',String(day.getDate()));
        number.type = 'button';
        number.title = `${key} 교육 등록`;
        number.addEventListener('click',() => openEventModal(null,key));
        cell.appendChild(number);
        applyCalendarHoliday(cell,number,day,key);
        dayEvents.slice(0,3).forEach(event => {
          const btn = el('button','cal-event',`${event.startTime} ${event.title}`);
          btn.type = 'button';
          if (event.status !== 'scheduled') btn.classList.add(event.status);
          btn.title = `${event.title} · ${STATUSES[event.status]}`;
          btn.addEventListener('click',() => openEventModal(event.id));
          cell.appendChild(btn);
        });
        if (dayEvents.length > 3) cell.appendChild(el('span','cal-more',`+ ${dayEvents.length - 3}건 더 있음`));
        frag.appendChild(cell);
      }
      grid.replaceChildren(frag);
    }
    function statusAtTime(event) {
      if (event.status !== 'scheduled') return STATUSES[event.status];
      const now = new Date();
      if (event.date < todayString()) return '지난 일정';
      if (event.date > todayString()) return '예정';
      const minutes = now.getHours()*60 + now.getMinutes();
      const start = event.startTime.split(':').map(Number);
      const end = event.endTime.split(':').map(Number);
      return minutes >= start[0]*60+start[1] && minutes < end[0]*60+end[1]
        ? '진행중' : minutes >= end[0]*60+end[1] ? '오늘 종료' : '오늘 예정';
    }
    function renderScheduleList() {
      const root = $('scheduleList');
      const sorted = [...state.events].sort(compareEvents);
      const list = state.showAllEvents
        ? sorted
        : sorted.filter(event => event.date >= todayString() && event.status !== 'cancelled').slice(0,12);
      $('toggleAllEventsBtn').textContent = state.showAllEvents ? '다가오는 일정' : '전체 일정';
      if (!list.length) {
        root.replaceChildren(el('div','empty-state',state.showAllEvents
          ? '등록된 교육 일정이 없습니다. + 교육 등록 버튼으로 일정을 작성하세요.'
          : '다가오는 교육 일정이 없습니다. 전체 일정 또는 교육 등록을 이용해 주세요.'));
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const event of list) {
        const card = el('article','schedule-item');
        const info = el('div','schedule-info');
        info.appendChild(el('h4','',`${CATEGORIES[event.category]} | ${event.title}`));
        const count = (event.attendeeKeys?.length || 0) + (event.guests?.length || 0);
        info.appendChild(el('p','',`${event.date} ${event.startTime}~${event.endTime} (${event.hours}h) | ${event.location || '장소 미정'}`));
        info.appendChild(el('p','',`강사: ${event.instructor || '미입력'} | 수강 등록: ${count}명${event.courseKey ? ` | ${COURSE_LABELS[event.courseKey]}` : ''}`));
        const actions = el('div','schedule-item-actions');
        actions.appendChild(el('span',`cal-badge ${eventBadge(event)}`,statusAtTime(event)));
        const edit = el('button','btn btn-outline btn-sm','수정');
        edit.type = 'button';
        edit.addEventListener('click',() => openEventModal(event.id));
        actions.appendChild(edit);
        if(event.kind==='education'){
          const view=el('button','btn btn-outline btn-sm','수강자 전체 보기');
          view.type='button';view.addEventListener('click',()=>window.SHEEducationAttendees?.open(event.id));
          actions.appendChild(view);
        }
        card.append(info,actions);
        fragment.appendChild(card);
      }
      root.replaceChildren(fragment);
    }
    function renderEverything() {
      renderCalendar();
      renderScheduleList();
      renderStatistics();
      renderBatchList();
    }
    function buildRosterAttendees() {
      if (!Array.isArray(state.roster)) return [];
      return state.roster.map((r,i) => ({...normalizeWorker(r),__key:attendeeKey(r,i)}))
        .filter(worker => !String(worker.resignDate || '').trim() && Boolean(String(worker.name || '').trim()));
    }
    function renderAttendeeOptions() {
      const root = $('attendeeList');
      root.replaceChildren();
      const filter = $('attendeeSearch').value.trim().toLowerCase();
      const workers = buildRosterAttendees();
      const filtered = workers.filter(worker => !filter ||
        [worker.name,worker.workerNo,worker.company,worker.job].some(value =>
          String(value || '').toLowerCase().includes(filter)));
      const display = filtered.slice(0,80);
      const frag = document.createDocumentFragment();
      for (const worker of display) {
        const label = el('label','participant-row');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = state.draftAttendees.has(worker.__key);
        box.addEventListener('change',() => {
          if (box.checked) state.draftAttendees.add(worker.__key);
          else state.draftAttendees.delete(worker.__key);
          $('attendeeCount').textContent = `선택 ${state.draftAttendees.size}명`;
        });
        label.appendChild(box);
        label.appendChild(el('span','',`${worker.name} | ${worker.company || '업체 미입력'} | ${worker.workerNo || '근로번호 없음'}`));
        frag.appendChild(label);
      }
      if (!display.length) {
        frag.appendChild(el('div','participant-list-hint',
          state.rosterReady ? '일치하는 재직 근로자가 없습니다.' : '서버 연명부를 읽지 못해 근로자 목록을 표시할 수 없습니다.'));
      }
      root.appendChild(frag);
      $('attendeeCount').textContent = `선택 ${state.draftAttendees.size}명`;
      $('attendeeHint').textContent = filtered.length > 80
        ? `검색 조건에 ${filtered.length}명이 해당합니다. 첫 80명만 표시되며 추가 인원은 검색해서 선택할 수 있습니다.`
        : '퇴사자는 수강자 선택 목록에서 제외됩니다. 기존 선택 내역은 검색을 바꿔도 유지됩니다.';
    }
    function openEventModal(id = null, initialDate = todayString()) {
      if (!requireAccess()) return;
      const original = id ? state.events.find(event => sameId(event.id,id)) : null;
      if (id && !original) return notify('해당 교육 일정이 존재하지 않습니다.');
      state.editingId = original ? original.id : null;
      state.draftAttendees = new Set(original?.attendeeKeys || []);
      const data = original || normalizeEvent({ date:initialDate, title:'', hours:4, category:'regular' });
      $('eventModalTitle').textContent = original ? '교육 일정 및 수강자 수정' : '교육 일정 등록';
      const autoSelectHint=document.getElementById("sheEduPresetInfo");
      if(autoSelectHint)autoSelectHint.textContent="";
      const handoffHint=document.getElementById("sheRosterHandoffHint");
      if(handoffHint)handoffHint.hidden=true;
      $('eventTitle').value = data.title;
      $('eventEducationBatch').value = data.educationBatch || '';
      $('eventCategory').value = educationCategoryChoice(data.category);
      $('eventStatus').value = data.status;
      $('eventDate').value = data.date || todayString();
      $('eventStart').value = data.startTime;
      $('eventEnd').value = data.endTime;
      $('eventHours').value = String(data.hours || 4);
      $('eventLocation').value = data.location;
      $('eventInstructor').value = data.instructor;
      $('eventCourse').value = data.courseKey;
      $('eventNotes').value = data.notes;
      $('guestAttendees').value = (data.guests || []).join('\n');
      $('attendeeSearch').value = '';
      $('deleteEventBtn').hidden = !original;
      renderAttendeeOptions();
      $('eventModal').hidden = false;
      $('eventTitle').focus();
    }
    function closeEventModal() { $('eventModal').hidden = true; state.editingId = null; }
    function timeMinutes(time) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
      const values = time.split(':').map(Number);
      return values[0]*60 + values[1];
    }
    function validateEvent(data) {
      if (!data.title || data.title.length > 150) throw new Error('교육명을 1~150자로 입력하세요.');
      if (!strictDate(data.date)) throw new Error('교육 날짜가 올바르지 않습니다.');
      const start = timeMinutes(data.startTime), end = timeMinutes(data.endTime);
      if (start === null || end === null || end <= start) throw new Error('종료 시각은 시작 시각보다 늦어야 합니다.');
      if (!(data.hours >= .5 && data.hours <= 24)) throw new Error('교육 시간은 0.5~24시간 범위로 입력해 주세요.');
      if (data.guests.length > 100) throw new Error('연명부 미등록 수강자는 100명 이하로 입력해 주세요.');
      if (data.guests.some(name => name.length > 80)) throw new Error('미등록 수강자 이름이 80자를 초과했습니다.');
      return true;
    }
    function markDirty() {
      if(!canEditEducation())return;
      state.dirty = true;
      state.revision++;
      updateStatus('saveStatus','● 교육 일정 변경사항 저장 대기','pending');
    }
    async function submitEventForm(event) {
      event.preventDefault();
      if (!requireAccess()) return;
      const guests = $('guestAttendees').value.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
      const current = state.events.find(e => sameId(e.id,state.editingId));
      const item = normalizeEvent({
        id: current?.id || makeId(),
        title: $('eventTitle').value.trim(),
        educationBatch:normalizeEducationBatch($('eventEducationBatch').value),
        category: educationCategoryForSave($('eventCategory').value,current),
        status: $('eventStatus').value,
        date: $('eventDate').value,
        startTime: $('eventStart').value,
        endTime: $('eventEnd').value,
        hours: Number($('eventHours').value),
        location: $('eventLocation').value.trim(),
        instructor: $('eventInstructor').value.trim(),
        courseKey: $('eventCourse').value,
        notes: $('eventNotes').value.trim(),
        attendeeKeys: [...state.draftAttendees],
        guests: [...new Set(guests)],
        createdAt: current?.createdAt || new Date().toISOString()
      });
      try { validateEvent(item); }
      catch (error) { alert(error.message); return; }
      if (current) state.events = state.events.map(e => e.id === current.id ? item : e);
      else state.events.push(item);
      state.events.sort(compareEvents);
      markDirty();
      closeEventModal();
      renderEverything();
      await saveSchedule(true);
    }
    async function deleteEvent() {
      if (!requireAccess() || !state.editingId) return;
      const target = state.events.find(e => sameId(e.id,state.editingId));
      if (!target || !confirm(`'${target.title}' 교육을 삭제하시겠습니까?`)) return;
      state.events = state.events.filter(e => !sameId(e.id,state.editingId));
      markDirty();
      closeEventModal();
      renderEverything();
      await saveSchedule(true);
    }
    function educationAutoSyncSafe(){
      return state.authorized&&state.ready&&!state.dirty&&!state.saving&&!state.savePaused&&!state.pendingConfirm&&!state.reloadInProgress&&
        ['eventModal','irisModal','confirmModal','batchModal'].every(id=>$(id).hidden);
    }
    async function fetchRoster(force = false, automatic=false) {
      if(automatic&&!educationAutoSyncSafe())return false;
      const revision=state.revision;
      if (!state.authorized) return false;
      if (!force && Date.now() - state.lastRosterFetch < 6000) return true;
      const serial=++state.rosterReadSerial,owner=state.user?.id;
      const current=()=>state.authorized&&serial===state.rosterReadSerial&&state.user?.id===owner;
      try {
        // 서버 함수에서 교육 최소 정보만 조회. 연명부 원본 접근 불필요.
        const cached=state.rosterReady&&state.rosterVersion&&state.rosterView;
        const {data,error,not_modified,updated_at,view} = scoped?await window.SHESEC.educationScoped.roster(scoped,cached?state.rosterVersion:null,cached?state.rosterView:null,cached?state.roster:null).then(r=>({data:r.workers,not_modified:r.not_modified,updated_at:r.updated_at,view:r.view,error:null})):await state.client.rpc('she_education_roster_v2');
        if(!current())return false;
        if (error) throw error;
        if(automatic&&(!educationAutoSyncSafe()||state.revision!==revision))return false;
        // Server validated this user's access and confirmed that the worker
        // roster has not changed: skip costly index rebuild/render work.
        const snapshotKey=typeof updated_at==="string"&&typeof view==="string"?updated_at+"|"+view:null;
        if (not_modified) {
          if(!state.authorized||!state.rosterReady||!snapshotKey||state.rosterSnapshotKey!==snapshotKey)return false;
          state.lastRosterFetch = Date.now();
          return true;
        }
        if(!state.authorized)return false;
        state.roster = Array.isArray(data) ? data.filter(w=>w&&typeof w==='object') : [];
        rebuildWorkerIndex();
        state.rosterReady = true;state.rosterSnapshotKey=snapshotKey;state.rosterVersion=updated_at;state.rosterView=view;if(scoped)applyEducationWritePermissions();
        document.dispatchEvent(new Event("she:edu-roster-ready"));
        state.rosterSnapshotAt = new Date().toISOString();
        state.lastRosterFetch = Date.now();
        renderStatistics();
        updateStatus('rosterStatus',`✓ 연명부 교육 통계 (${state.roster.length.toLocaleString('ko-KR')}명)`,'success');
        if (!$('eventModal').hidden) renderAttendeeOptions();
        if (!$('irisModal').hidden) renderIrisAttendees();
        if (!$('batchModal').hidden) renderBatchMatrix();
        if (!$('reportModal').hidden) renderCompanyReport();
        return true;
      } catch (error) {
        if(!current())return false;
        console.error('교육용 명단 조회 오류',error);
        if(!automatic){state.rosterReady=false;state.roster=null;state.statMemo=null;renderStatistics();}
        updateStatus('rosterStatus','교육 통계 조회 실패 · RPC 정책 확인','error');
        return false;
      }
    }
    async function fetchSchedule(force = false, automatic=false, discardDirty=false) {
      if (!state.authorized) return false;
      if(automatic&&!educationAutoSyncSafe())return false;
      const revision=state.revision,base=state.scheduleTimestamp;
      if (state.dirty&&!discardDirty) {
        state.remoteChanged = true;
        updateStatus('saveStatus','미저장 변경사항이 있어 서버 자료로 덮어쓰지 않았습니다.','pending');
        return false;
      }
      if (!force && !discardDirty && Date.now() - state.lastScheduleFetch < 6000) return true;
      const serial=++state.scheduleReadSerial,owner=state.user?.id;
      const current=()=>state.authorized&&serial===state.scheduleReadSerial&&state.user?.id===owner;
      try {
        const response = scoped?await window.SHESEC.educationScoped.read(scoped,state.ready&&!discardDirty?state.scheduleTimestamp:null).then(r=>r.not_modified?{not_modified:true,updated_at:r.updated_at,error:null}:{data:{id:CONFIG.scheduleRow,items:r.data.events,documents:[{__schema:'hanyang_edu_schedule_v2',reports:r.data.reports}],updated_at:r.updated_at},error:null}):await state.client.from(CONFIG.table)
          .select('id,items,documents,updated_at').eq('id',CONFIG.scheduleRow).maybeSingle();
        if(!current())return false;
        if (response.error) throw response.error;
        if(automatic&&(!educationAutoSyncSafe()||state.revision!==revision||state.scheduleTimestamp!==base))return false;
        if(!current()||state.dirty&&!discardDirty||state.revision!==revision||state.scheduleTimestamp!==base||discardDirty&&state.saving)return false;
        if(response.not_modified){if(discardDirty||!state.ready||response.updated_at!==state.scheduleTimestamp)return false;state.lastScheduleFetch=Date.now();return true;}
        if((automatic||state.scheduleExists)&&!response.data){updateStatus('saveStatus','서버 일정 확인 필요 · 기존 화면 유지','pending');return false;}
        // Keep edits, calendar and form state untouched when nothing changed.
        if (!discardDirty && state.ready && state.lastScheduleFetch > 0 &&
            response.data?.updated_at && response.data.updated_at === state.scheduleTimestamp) {
          state.lastScheduleFetch = Date.now();
          return true;
        }
        state.scheduleExists = Boolean(response.data);
        state.scheduleTimestamp = response.data?.updated_at ?? null;
        state.scheduleDocuments = Array.isArray(response.data?.documents) ? response.data.documents : [];
        state.reports = normalizeReports(state.scheduleDocuments[0]?.reports);
        state.events = response.data ? extractEvents(response.data) : [];
        state.events.sort(compareEvents);
        state.ready = true;
        if(discardDirty){state.dirty=false;state.savePaused=false;}
        if(state.confirmRefreshRequired&&!state.events.some(e=>e.id===state.confirmRefreshRequired&&e.status!=='completed'))state.confirmRefreshRequired=false;
        if(scoped)applyEducationWritePermissions();
        state.lastScheduleFetch = Date.now();
        state.remoteChanged = false;
        renderCalendar();
        renderScheduleList();
        renderBatchList();
        renderRegularStats();
        updateStatus('saveStatus',response.data
          ? `✓ 교육 일정 동기화 완료 (${state.events.length}건)`
          : '✓ 서버에 저장된 교육 일정 없음 · 신규 등록 가능','success');
        return true;
      } catch (error) {
        if(!current())return false;
        console.error('교육 일정 조회 오류:',error);
        updateStatus('saveStatus','교육 일정 조회 실패 · RLS/네트워크 확인','error');
        return false;
      }
    }
    async function saveSchedule(manual = true) {
      if (!requireAccess()) return false;
      if (!canEditEducation()) {
        notify('조회 관리자에게는 교육 일정 수정 권한이 없습니다.');
        return false;
      }
      if (state.saving) { state.queuedSave = true; return false; }
      if (state.savePaused) {
        notify('다른 사용자의 저장과 충돌했습니다. 현재 일정은 브라우저에 남아 있습니다. 담당자와 내용을 비교해 주세요.');
        return false;
      }
      if (!state.dirty) {
        if (manual) notify('저장할 변경사항이 없습니다.');
        return true;
      }
      state.saving = true;
      const revision = state.revision;
      try {
        if (!(await verifyAccess(true))) throw new Error('교육관리 권한 재검증 실패');
        state.events.forEach(validateEvent);
        const nowIso = new Date().toISOString();
        const header = {
          ...(state.scheduleDocuments[0] || {}),
          __schema:'hanyang_edu_schedule_v2',
          reports: state.reports,
          updatedBy: state.user?.name || '', updatedAt:nowIso,
          itemCount:state.events.length,
          attendeeFormat:'attendeeKeys:[worker:workerNo|uid:uid],guests:[name]'
        };
        const documents = [header,...state.scheduleDocuments.slice(1)];
        const payload = { items:state.events, documents, updated_at:nowIso };
        updateStatus('saveStatus','↻ 서버에 일정 저장 중…','pending');
        let saved;
        if(scoped){
          const values=scoped==='education_reports'?state.reports:state.events.filter(e=>e.status!=='completed'&&(scoped==='education_iris'?e.kind==='iris':e.kind==='education'));
          const r=await window.SHESEC.educationScoped.save(scoped,state.scheduleTimestamp,values);
          saved={updated_at:r.updated_at,documents};
        } else if (state.scheduleExists) {
          let q = state.client.from(CONFIG.table).update(payload).eq('id',CONFIG.scheduleRow);
          q = state.scheduleTimestamp === null
            ? q.is('updated_at',null) : q.eq('updated_at',state.scheduleTimestamp);
          const response = await q.select('updated_at,documents');
          if (response.error) throw response.error;
          if (!Array.isArray(response.data) || response.data.length !== 1) {
            state.savePaused = true;
            throw new Error('다른 관리자가 일정을 먼저 저장했거나 저장 권한이 없습니다. 새로고침 전 현재 작성한 내용을 별도로 백업해 주세요.');
          }
          saved = response.data[0];
        } else {
          const response = await state.client.from(CONFIG.table).insert({
            id:CONFIG.scheduleRow,documents,items:state.events,users:[],updated_at:nowIso
          }).select('updated_at,documents').single();
          if (response.error) {
            state.savePaused = true;
            throw response.error;
          }
          state.scheduleExists = true;
          saved = response.data;
        }
        state.scheduleTimestamp = saved.updated_at;
        state.scheduleDocuments = Array.isArray(saved.documents) ? saved.documents : documents;
        state.remoteChanged = false;
        if (state.revision === revision) {
          state.dirty = false;
          updateStatus('saveStatus',`✓ 일정 저장 완료 · ${new Date().toLocaleTimeString('ko-KR')}`,'success');
          if (manual) notify('교육 일정 및 수강자 저장 완료');
        } else state.queuedSave = true;
        return true;
      } catch (error) {
        console.error('교육 일정 저장 실패:',error);
        updateStatus('saveStatus','일정 저장 실패 · 브라우저 변경사항 미저장','error');
        if (manual) alert(`교육 일정 저장에 실패했습니다.\n${error.message || String(error)}\n현재 작성한 내용은 화면에 남아 있습니다.`);
        return false;
      } finally {
        state.saving = false;
        if (state.queuedSave && !state.savePaused && state.authorized) {
          state.queuedSave = false;
          if (state.dirty) void saveSchedule(false);
        }
      }
    }
    async function refreshAll({force = false,confirmDirty = true} = {}) {
      if (state.reloadInProgress||state.saving||state.pendingConfirm) return;
      const discard=state.dirty,revision=state.revision;
      if (discard && (!confirmDirty || !confirm('저장되지 않은 교육 일정 변경사항이 있습니다. 변경사항을 버리고 서버 데이터를 다시 읽으시겠습니까?')))return;
      state.reloadInProgress = true;
      try {
        if (!(await verifyAccess(true))||state.revision!==revision||state.saving)return;
        const [scheduleOk,rosterOk]=await Promise.all([fetchSchedule(force||discard,false,discard),fetchRoster(force)]);
        if(!state.authorized)return;
        if(scheduleOk&&rosterOk)$('lastSyncLabel').textContent = `최종 동기화: ${new Date().toLocaleTimeString('ko-KR')}`;
        else notify('일부 새로고침 실패 · 미반영 자료와 미저장 상태를 확인하세요.');
      } finally { state.reloadInProgress = false; }
    }
    function showReport() {
      if (!requireAccess()) return;
      if (!state.rosterReady) return notify('연명부 서버 조회에 실패하여 협력사 통계를 볼 수 없습니다.');
      renderCompanyReport();
      $('reportModal').hidden = false;
    }
    function renderCompanyReport() {
      const root = $('reportContent');
      root.replaceChildren();
      if (!state.rosterReady || !state.roster) {
        root.appendChild(el('div','empty-state','연명부 서버 데이터가 없습니다.'));
        return;
      }
      const rows = calculateStats(state.roster).companies;
      if (!rows.length) {
        root.appendChild(el('div','empty-state','등록된 근로자 또는 협력사 데이터가 없습니다.'));
        return;
      }
      const table = el('table','report-table');
      const head = document.createElement('thead');
      const headerRow = document.createElement('tr');
      for (const title of ['업체명','전체 인원','8h 이수','2개월 만료','이수율']) {
        headerRow.appendChild(el('th','',title));
      }
      head.appendChild(headerRow);
      table.appendChild(head);
      const body = document.createElement('tbody');
      for (const row of rows) {
        const tr = document.createElement('tr');
        for (const value of [row.company,`${row.total}명`,`${row.completed}명`,`${row.expired}명`,
          `${row.total ? (100*row.completed/row.total).toFixed(1) : '0.0'}%`])
          tr.appendChild(el('td','',value));
        body.appendChild(tr);
      }
      table.appendChild(body);
      root.appendChild(table);
    }
    function csvSafe(value) {
      let text = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // CSV 수식 실행 방지
      return `"${text.replace(/"/g,'""')}"`;
    }
    function exportReport() { if (window.SHEMobileExportGuard?.block("education_report_csv")) return;
      if (!requireAccess() || !state.rosterReady) return;
      const rows = calculateStats(state.roster).companies;
      const csv = [
        ['업체명','전체 인원','8h 이수','2개월 만료','이수율'],
        ...rows.map(r => [r.company,r.total,r.completed,r.expired,r.total ?
          (100*r.completed/r.total).toFixed(1)+'%' : '0.0%'])
      ].map(row => row.map(csvSafe).join(',')).join('\r\n');
      const blob = new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `한양이엔지_협력사별_교육이수율_${todayString()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url),2000);
    }
    function bindNavigation(id) {
      $(id).addEventListener('click',event => {
        if (!state.authorized || !state.rosterAllowed) {
          event.preventDefault();
          notify('ROSTER 모듈을 열려면 별도의 roster 권한이 필요합니다.');
        }
      });
    }
    let educationSyncPending=new Set(),educationSyncTimer=null,educationSyncRunning=false,educationLastCatchup=0;
    function scheduleEducationSync(keys=['education_schedule','education_roster'],delay=850){
      for(const key of keys)if(['education_schedule','education_roster'].includes(key))educationSyncPending.add(key);
      if(educationSyncTimer||!educationSyncPending.size||document.hidden)return;
      educationSyncTimer=setTimeout(async()=>{
        educationSyncTimer=null;
        if(document.hidden||!state.ready||!state.authorized)return;
        if(educationSyncRunning||!educationAutoSyncSafe()){
          state.remoteChanged=true;
          if(state.dirty||state.saving)updateStatus('saveStatus','서버 변경 감지 · 현재 작성 내용 보호 중','pending');
          scheduleEducationSync([],2000);return;
        }
        educationSyncRunning=true;const keys=[...educationSyncPending];educationSyncPending.clear();
        try{
          if(keys.includes('education_roster')&&!(await fetchRoster(true,true)))educationSyncPending.add('education_roster');
          if(keys.includes('education_schedule')&&!(await fetchSchedule(true,true)))educationSyncPending.add('education_schedule');
          educationLastCatchup=Date.now();
        }finally{
          educationSyncRunning=false;
          if(educationSyncPending.size)scheduleEducationSync([],5000);
          else if(educationAutoSyncSafe())$('lastSyncLabel').textContent='최종 동기화: '+new Date().toLocaleTimeString('ko-KR');
        }
      },delay);
    }
    function subscribeUpdates(){scheduleEducationSync([]);}
    document.addEventListener('she:sync-change',e=>scheduleEducationSync(e.detail?.keys||[]));
    document.addEventListener('she:permission-hint',async()=>{
      const hadRoster=state.rosterAllowed,was=state.authorized;
      if(await verifyAccess(true)){
        if(!was&&!state.ready){await Promise.all([fetchRoster(true),fetchSchedule(true)]);return;}
        if(hadRoster!==state.rosterAllowed)scheduleEducationSync(['education_roster']);
      }
    });
    // UI only: keep existing HH:MM values, validation, and independent credited training hours.
    function normalizeEducationTimeInput(value) {
      const raw=String(value).trim();
      if(/^\d{4}$/.test(raw))return raw.slice(0,2)+':'+raw.slice(2);
      if(/^\d:\d{2}$/.test(raw))return '0'+raw;
      return raw;
    }
    function educationLunchEndpointAllowed(value,kind) {
      const n=timeMinutes(value);
      return n!==null&&(kind==='start'?n<660||n>=780:n<=660||n>780);
    }
    function educationEndFromDuration(start,hours) {
      const minutes=timeMinutes(start),duration=Number(hours);
      if(minutes===null||!educationLunchEndpointAllowed(start,'start')||!Number.isFinite(duration)||duration<.5||duration>24)return null;
      let total=minutes+Math.round(duration*60);
      if(minutes<660&&total>660)total+=120;
      if(total>=1440||total<=minutes)return null;
      return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
    }
    function validateEducationLunch(item,previous) {
      if(item.kind==='iris')return;
      if(previous&&['date','startTime','endTime','hours'].every(k=>item[k]===previous[k]))return;
      if(!educationLunchEndpointAllowed(item.startTime,'start')||!educationLunchEndpointAllowed(item.endTime,'end'))
        throw Error('점심시간(11:00~13:00)에는 교육 시작·종료를 지정할 수 없습니다. 오전 종료 11:00, 오후 시작 13:00은 가능합니다.');
      const a=timeMinutes(item.startTime),b=timeMinutes(item.endTime);
      const lunch=Math.max(0,Math.min(b,780)-Math.max(a,660));
      if(item.hours*60>b-a-lunch+1e-7)throw Error('교육시간은 점심시간을 제외한 실제 시간 이내여야 합니다. 종료 시각 자동 계산을 이용해 주세요.');
    }
    function bindEducationTimeInputs() {
      for(const id of ['eventStart','eventEnd']){
        const input=$(id),picker=document.querySelector('[data-edu-time-for="'+id+'"]');
        input.addEventListener('input',()=>{
          if(/^\d{4}$/.test(input.value))input.value=normalizeEducationTimeInput(input.value);
        });
        input.addEventListener('blur',()=>{input.value=normalizeEducationTimeInput(input.value);});
        picker.addEventListener('change',()=>{
          if(!input.disabled&&picker.value&&educationLunchEndpointAllowed(picker.value,id==='eventStart'?'start':'end'))input.value=picker.value;
          picker.value='';
          input.dispatchEvent(new Event('change',{bubbles:true}));
        });
      }
      $('eduCalculateEnd').addEventListener('click',()=>{
        const start=$('eventStart'),end=$('eventEnd'),hours=$('eventHours');
        if(start.disabled||end.disabled||hours.disabled)return;
        start.value=normalizeEducationTimeInput(start.value);
        const result=educationEndFromDuration(start.value,hours.value);
        if(result===null)return alert('점심시간(11:00~13:00)을 제외한 시작 시각과 교육시간을 확인해 주세요. 종료는 같은 날 23:59 이내여야 합니다.');
        end.value=result;
        end.dispatchEvent(new Event('change',{bubbles:true}));
      });
    }
    function bindEvents() {
      bindEducationTimeInputs();$('eduHistoryScopedSearch').addEventListener('input',()=>{historyPage=0;renderScopedHistory();});$('eduHistoryPrev').onclick=()=>{historyPage--;renderScopedHistory();};$('eduHistoryNext').onclick=()=>{historyPage++;renderScopedHistory();};
      $('portalBtn').addEventListener('click',() => location.href='index.html');
      $('refreshAllBtn').addEventListener('click',() => refreshAll({force:true}));
      $('refreshRosterBtn').addEventListener('click',async () => {
        if (await verifyAccess(true)) await fetchRoster(true);
      });
      $('saveScheduleBtn').addEventListener('click',() => saveSchedule(true));
      $('prevMonthBtn').addEventListener('click',() => {
        state.calendarMonth = new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()-1,1);
        renderCalendar();
      });
      $('nextMonthBtn').addEventListener('click',() => {
        state.calendarMonth = new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()+1,1);
        renderCalendar();
      });
      $('todayMonthBtn').addEventListener('click',() => {
        state.calendarMonth = new Date(new Date().getFullYear(),new Date().getMonth(),1);
        renderCalendar();
      });
      bindCalendarBatchSettings();bindCalendarGroupSettings();bindCalendarTextSettings();
      $('addFromCalendarBtn').addEventListener('click',() => openEventModal());
      $('addScheduleBtn').addEventListener('click',() => openEventModal());
      bindV15Events();
      $('toggleAllEventsBtn').addEventListener('click',() => {
        state.showAllEvents = !state.showAllEvents;
        renderScheduleList();
      });
      window.addEventListener('popstate',() => {
        if(!$('dayAgendaModal').hidden){
          dayAgendaPopClosing=true;
          try{closeDayAgenda();}finally{dayAgendaPopClosing=false;}
        }
      });
      $('dayAgendaCloseBtn').addEventListener('click',closeDayAgenda);
      $('dayAgendaDoneBtn').addEventListener('click',closeDayAgenda);
      $('dayAgendaAddBtn').addEventListener('click',() => {
        const date = dayAgendaSelectedDate;
        closeDayAgenda();
        if(date) openEventModal(null,date);
      });
      $('dayAgendaModal').addEventListener('click',ev=>{if(ev.target===$('dayAgendaModal'))closeDayAgenda();});
      $('closeEventBtn').addEventListener('click',closeEventModal);
      $('cancelEventBtn').addEventListener('click',closeEventModal);
      // Registration forms are closed explicitly, not by accidental backdrop clicks.
      $('eventForm').addEventListener('submit',submitEventForm);
      $('deleteEventBtn').addEventListener('click',deleteEvent);
      bindEducationSearchInput($('attendeeSearch'),()=>debounceParticipant('education'),()=>{clearTimeout(state.participantTimer);state.participantTimer=null;});
      $('eventCategory').addEventListener('change',()=>{syncRegularCourse('category');syncCalendarBatchSettings(true);applyCourseEligibility();renderAttendeeOptions();});
      $('eventCourse').addEventListener('change',()=>{syncRegularCourse('course');syncCalendarBatchSettings(true);applyCourseEligibility();renderAttendeeOptions();});
      $('openCompanyReport').addEventListener('click',showReport);
      $('closeReportBtn').addEventListener('click',() => $('reportModal').hidden = true);
      $('reportDoneBtn').addEventListener('click',() => $('reportModal').hidden = true);
      $('reportModal').addEventListener('click',event => {
        if (event.target === $('reportModal')) $('reportModal').hidden = true;
      });
      $('exportReportBtn').addEventListener('click',exportReport);
      // Detailed education/expiry lists open in this module instead of navigating to ROSTER.
      $('rosterLink').addEventListener('click',() => window.SHEEducationLookup?.open('history'));
      $('expiredLink').addEventListener('click',() => window.SHEEducationLookup?.open('iris'));
      document.addEventListener('keydown',event => {
        if (event.key !== 'Escape') return;
        if (!$('dayAgendaModal').hidden) return closeDayAgenda();
        if (!$('batchModal').hidden) return closeBatch();
        if (!$('irisModal').hidden) { event.preventDefault(); return; }
        if (!$('confirmModal').hidden) return closeConfirm();
        if (!$('reportModal').hidden) $('reportModal').hidden = true;
        else if (!$('eventModal').hidden) event.preventDefault();
      });
    }
    async function initialize() {
      bindEvents();
      renderCalendar();
      renderScheduleList();
      try {
        if (!window.SHESEC?.client) throw new Error('EHS 서버 연결 모듈을 읽지 못했습니다.');
        state.client = window.SHESEC.client;
        if (!(await verifyAccess(true))) return;
        await Promise.all([fetchSchedule(true),fetchRoster(true)]);
        // fetchRoster already emits she:edu-roster-ready when data changes.
        if (!state.ready) {
          showAccess('교육 일정 로딩 실패',
            '서버 교육 일정 정보를 조회하지 못했습니다. 연결 상태 및 Supabase 정책을 확인해 주세요.');
          return;
        }
        $('lastSyncLabel').textContent = `최종 동기화: ${new Date().toLocaleTimeString('ko-KR')}`;
        subscribeUpdates();
        let renderedClockMinute=Math.floor(Date.now()/60000);
        setInterval(()=>{
          if(document.hidden || !state.ready)return;
          const minute=Math.floor(Date.now()/60000);
          if(minute===renderedClockMinute)return;
          renderedClockMinute=minute;
          renderScheduleList();
        },30000);
      } catch (error) {
        console.error('교육관리 초기화 실패:',error);
        showAccess('EDUCATION 초기화 실패',
          `교육관리 화면을 시작할 수 없습니다. ${error.message || String(error)}`);
      }
    }
    window.addEventListener('DOMContentLoaded',initialize);
    document.addEventListener('visibilitychange',() => {
      if (document.hidden || !state.ready) return;
      void (async () => {
        if (!(await verifyAccess(true))) return;
        scheduleEducationSync();
      })();
    });
    window.addEventListener('pageshow',event => {
      if (event.persisted && state.ready) {
        void (async () => {
          if (await verifyAccess(true)) {
            subscribeUpdates();
            scheduleEducationSync();
          }
        })();
      }
    });
    // Realtime 미지원 환경에서도 화면이 열려 있을 때만 서버 변경을 확인합니다.
    // Spread scheduled polls across users who arrive at the same shift time.
    // Retain the original 60-second cadence and all permission checks.
    let pollEducationRunning=false;
    const pollEducation = async () => {
      if (document.hidden || !state.ready || state.saving || pollEducationRunning) return;
      pollEducationRunning=true;
      try{
        if (!(await verifyAccess(true))) return;
        if(Date.now()-educationLastCatchup>=(window.SHESEC?.syncReady?180000:60000))scheduleEducationSync();
      }finally{pollEducationRunning=false;}
    };
    setTimeout(() => setInterval(pollEducation, 60000), Math.floor(Math.random() * 15000));
    window.addEventListener('beforeunload',event => {
      if (!state.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });
    window.addEventListener('pagehide',() => {clearTimeout(educationSyncTimer);educationSyncTimer=null;});

    /* EDUCATION V17: 1,000명 성능 최적화; 기존 DB row/items 포맷과 호환; 연명부 반영은 SQL RPC 트랜잭션만 수행. */
    state.reports = [];
    state.regularMonthStart = new Date(new Date().getFullYear(),new Date().getMonth(),1);
    state.regularSelectedMonth = `${state.regularMonthStart.getFullYear()}-${String(state.regularMonthStart.getMonth()+1).padStart(2,'0')}`;
    state.importResults = {education:[],iris:[]};
    state.importRunning = false;
    state.importIndexRef = null;
    state.workerIndex = new Map();
    state.workerSearch = [];
    state.schedPage = 0;
    state.irisId = null;
    state.irisDraft = new Set();
    state.reportEditingId = null;
    state.reportDraftIds = new Set();
    state.reportDraftNotes = {};
    state.confirmId = null;
    state.confirmDraft = new Map();
    state.confirmDetails = new Map();
    state.pendingConfirm = false;
    state.participantTimer = null;
    state.batchPage = 0;
    state.batchColumnPage = 0; // V18: 교육 항목도 구간별 표시하여 수천 명·다수 교육 처리
    state.batchBaseCache = null;
    state.batchTimer = null;
    const STATUS_IRIS = Object.freeze({scheduled:'예정',ongoing:'진행 중',completed:'완료',postponed:'연기',cancelled:'취소'});
    const ATTENDANCE = Object.freeze({attended:'참석',partial:'부분 이수(조퇴)',postponed:'연기',cancelled:'취소',absent:'미참석'});
    const ATTENDANCE_REASONS=Object.freeze({personal:'개인사정',company:'업체 요청',work:'현장 업무 복귀',health:'건강상 사유',no_notice:'사전 연락 없음',other:'기타'});
    function partialHours(e,key){
      const h=Number(e.attendeeActualHours?.[key]??e.attendeeDetails?.[key]?.hours);
      return e.attendeeOutcomes?.[key]==='partial'&&Number.isFinite(h)&&h>0&&h<Number(e.hours)?h:0;
    }
    function attendanceReason(e,key){
      const d=e.attendeeDetails?.[key];if(!d)return '';
      return [ATTENDANCE_REASONS[d.reason]||'',String(d.note||'')].filter(Boolean).join(' · ');
    }
    function actualAttendanceKeys(e){
      const normal=reportEventAttendees(e);
      return [...new Set([...normal,...(e.attendeeKeys||[]).filter(k=>partialHours(e,k)>0)])];
    }
    const REPORT_NOT_JOINED = Object.freeze({none:'미등록',postponed:'연기',cancelled:'취소',absent:'미수강'});

    function kstClock() {
      const formatter=kstClock.formatter||(kstClock.formatter=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
      const parts=Object.fromEntries(formatter.formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
      return {date:`${parts.year}-${parts.month}-${parts.day}`,minutes:Number(parts.hour)*60+Number(parts.minute)};
    }
    function todayString() { return kstClock().date; }
    function cleanJob(job) { return String(job || '').replace(/[\s\u200B-\u200D\uFEFF]/g,''); }
    function isWelder(worker) { return cleanJob(worker?.job) === '용접공'; }
    function workerEligible(worker,courseKey,kind='education') {
      if (!worker || String(worker.resignDate || '').trim()) return false;
      if (kind==='iris') return worker.irisEligible===true && !String(worker.samsungStartDate || '').trim() && rosterComplete(worker);
      return !(courseKey==='eduCrane' && isWelder(worker));
    }
    function calculateStats(workers) {
      const statDate=todayString();if(state.statMemo?.source===workers&&state.statMemo.date===statDate)return state.statMemo.value;
      const result={total:0,active:0,completed:0,expired:0,companies:[]};
      const companies=new Map(),referenceDate=strictDate(todayString());
      // 동일한 교육 날짜·시간은 직원마다 반복됩니다. 이번 통계 계산 내에서만 결과를 재사용합니다.
      const parsedEducation=new Map();
      const getEducationStatus=value=>{
        const key=String(value??'');
        if(!parsedEducation.has(key))parsedEducation.set(key,educationState(key,referenceDate));
        return parsedEducation.get(key);
      };
      for(const w of workers||[]) {
        if(!w||typeof w!=='object')continue;
        result.total++;
        if(!String(w.resignDate||'').trim())result.active++;
        // All REQUIRED_FIVE are included in EDU_FIELDS. Avoid a per-worker object and entry arrays.
        let complete=true,expired=false;
        for(const key of EDU_FIELDS){const s=getEducationStatus(w[key]);if(!s.completed&&REQUIRED_FIVE.includes(key))complete=false;if(s.expired)expired=true;}
        if(complete)result.completed++;
        if(expired)result.expired++;
        const company=String(w.company||'').trim()||'업체 미입력';
        if(!companies.has(company))companies.set(company,{company,total:0,completed:0,expired:0});
        const row=companies.get(company);row.total++;
        if(complete)row.completed++;if(expired)row.expired++;
      }
      result.companies=[...companies.values()].sort((a,b)=>b.total-a.total||a.company.localeCompare(b.company,'ko'));
      state.statMemo={source:workers,date:statDate,value:result};return result;
    }
    // 월별 정기안전교육: 확인 완료된 일정의 참석 근로자만 집계하고 미확정/취소/연기는 제외.
    function monthKey(date) {return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;}
    function regularMonthlyData(month) {
      // V18: 동일 일정/연명부로 월 탭을 넘길 때 수만 건 수강자 명단을 다시 순회하지 않습니다.
      // 일정이 등록·변경·삭제되거나 서버 명단이 재조회되면 참조/길이 변경으로 캐시를 새로 구성합니다.
      const prev=state.regularMonthlyCache;
      if(!prev || prev.events!==state.events || prev.workers!==state.workerIndex || prev.eventCount!==state.events.length){
        state.regularMonthlyCache={events:state.events,workers:state.workerIndex,eventCount:state.events.length,values:new Map()};
      }
      const memo=state.regularMonthlyCache.values;
      if(memo.has(month))return memo.get(month);
      const active = state.workerIndex || new Map();
      const completed = new Set();
      for (const e of state.events || []) {
        if (e.kind !== 'education' || e.category !== 'regular' || e.status !== 'completed'
            || !e.confirmedAt || !Array.isArray(e.confirmedKeys)) continue;
        if (month !== 'all' && !String(e.date||'').startsWith(month+'-')) continue;
        for (const key of e.confirmedKeys) if (active.has(key)) completed.add(key);
      }
      const total = (state.roster||[]).filter(w=>w&&typeof w==='object'&&!String(w.resignDate||'').trim()).length;
      const result={total,complete:completed.size,pending:Math.max(0,total-completed.size),rate:total?completed.size/total*100:0};
      memo.set(month,result);
      return result;
    }
    function renderRegularStats() {
      if(scoped&&scoped!=='education_regular')return;
      if (!$('regularMonthTabs')) return;
      const root=$('regularMonthTabs'); root.replaceChildren();
      const makeTab=(label,value)=>{
        const b=el('button','btn btn-outline btn-sm period-tab',label);
        b.type='button';b.setAttribute('aria-pressed',String(state.regularSelectedMonth===value));
        b.addEventListener('click',()=>{state.regularSelectedMonth=value;renderRegularStats();});root.append(b);
      };
      makeTab('전체 기간','all');
      const start=state.regularMonthStart;
      for(let i=0;i<5;i++) {
        const m=new Date(start.getFullYear(),start.getMonth()+i,1);
        makeTab(`${m.getMonth()+1}월`,monthKey(m));
      }
      const month=state.regularSelectedMonth;
      const parts=month!=='all'?month.split('-'):[];
      $('regularPeriodTitle').textContent=month==='all'?'전체 기간 · 정기안전교육 완료 현황':`${parts[0]}년 ${Number(parts[1])}월 · 정기안전교육 완료 현황`;
      if (!state.rosterReady || !state.roster) {
        $('regularCompleted').textContent='—명';$('regularPending').textContent='미완료 —명';$('regularRate').textContent='이수율 —%';return;
      }
      const v=regularMonthlyData(month);
      $('regularCompleted').textContent=`${v.complete.toLocaleString('ko-KR')}명`;
      $('regularPending').textContent=`미완료 ${v.pending.toLocaleString('ko-KR')}명 / 재직 ${v.total.toLocaleString('ko-KR')}명`;
      $('regularRate').textContent=`이수율 ${v.rate.toFixed(1)}%`;
      $('regularStatsNote').textContent='현재 연명부 재직자 중 선택 기간의 정기 안전보건교육에서 실제 참석·완료 확정된 근로자만 집계합니다. 교육차수별 시간 충족 여부를 판정하는 법정 이수시간 보고서는 아닙니다. 기존 5종 8h 통계와 별도입니다.';
    }
    function rosterComplete(worker) {
      if(worker && typeof worker.__fiveComplete==='boolean')return worker.__fiveComplete;
      return REQUIRED_FIVE.every(k=>{
        const match=/\b(\d+(?:\.\d+)?)\s*h\b/i.exec(String(worker?.[k]||''));
        return match && Number(match[1])>=8;
      });
    }
    function rebuildWorkerIndex() {
      // An import lookup may retain an entire obsolete roster snapshot; preserve only the current one.
      if(state.importIndexRef!==state.roster){state.importIndexRef=null;state.importIndexes=null;}
      if(state.statMemo?.source!==state.roster)state.statMemo=null;
      state.workerIndex = new Map(); state.workerSearch = [];
      (state.roster || []).forEach((raw,i) => {
        const w = {...normalizeWorker(raw),__key:attendeeKey(raw,i)};
        if(!w.name || String(w.resignDate||'').trim()) return;
        if (state.workerIndex.has(w.__key)) return; // 중복 고유키는 서버 확정 함수에서 차단
        w.__fiveComplete=rosterComplete(w); // 서버 저장값에는 포함되지 않는 화면 인덱스 속성
        state.workerIndex.set(w.__key,w);
        state.workerSearch.push({worker:w,search:[w.name,w.company,w.workerNo,w.job].join(' ').toLocaleLowerCase('ko')});
      });
    }
    function normalizeEvent(source) {
      const e = source && typeof source==='object' ? source : {};
      const keys = e.attendeeKeys ?? e.participantKeys ?? e.attendees ?? [];
      const attendees = Array.isArray(keys) ? keys.map(x => typeof x==='string'?x:(x?.key||x?.uid||'')).filter(Boolean) : [];
      const kind = e.kind==='iris' ? 'iris' : 'education';
      const status = String(e.status||'scheduled');
      // V18: 수천 명 출석상태를 O(n²) includes() 대신 O(n) Set 조회로 정규화.
      const attendeeLookup = new Set(attendees);
      const outcomes = e.attendeeOutcomes && typeof e.attendeeOutcomes==='object' && !Array.isArray(e.attendeeOutcomes)
        ? Object.fromEntries(Object.entries(e.attendeeOutcomes).filter(([k,v])=>attendeeLookup.has(k)&&ATTENDANCE[v])) : {};
      const confirmedKeys = Array.isArray(e.confirmedKeys) ? e.confirmedKeys.filter(k=>typeof k==='string') : null;
      const validKeys=attendeeLookup;
      const actualHours=e.attendeeActualHours&&typeof e.attendeeActualHours==='object'&&!Array.isArray(e.attendeeActualHours)
        ? Object.fromEntries(Object.entries(e.attendeeActualHours).filter(([k,v])=>validKeys.has(k)&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=24)):{};
      const details=e.attendeeDetails&&typeof e.attendeeDetails==='object'&&!Array.isArray(e.attendeeDetails)
        ? Object.fromEntries(Object.entries(e.attendeeDetails).filter(([k,v])=>validKeys.has(k)&&v&&typeof v==='object'&&ATTENDANCE_REASONS[v.reason]).map(([k,v])=>[k,{reason:v.reason,note:String(v.note||'').slice(0,250),hours:Number(v.hours)||0}])):{};

      return {
        id:String(e.id||e.uid||makeId()),kind,title:String(e.title||e.name||(kind==='iris'?'홍채등록':'')).trim(),
        educationBatch:kind==='education'?normalizeEducationBatch(e.educationBatch):'',
        ...(kind==='education'?calendarEventColorField(e):{}),
        ...(kind==='education'&&e.category==='regular'&&normalizeRegularDetail(e.regularDetail)?{regularDetail:normalizeRegularDetail(e.regularDetail)}:{}),
        category:CATEGORIES[e.category] ? e.category : 'other',
        status: kind==='iris' ? (e.irisProgress==='completed'?'completed': e.irisProgress==='cancelled'?'cancelled':'scheduled')
          : (STATUSES[status] ? status : 'scheduled'),
        irisProgress:STATUS_IRIS[e.irisProgress] ? e.irisProgress : (kind==='iris' && STATUS_IRIS[status]?status:'scheduled'),
        date:String(e.date||e.educationDate||''),startTime:String(e.startTime||e.start||'09:00'),
        endTime:String(e.endTime||e.end||'13:00'),hours:e.hours===null||e.hours===undefined||e.hours===''?4:Number(e.hours),
        location:String(e.location||''),instructor:String(e.instructor||''),irisGuide:String(e.irisGuide||''),
        courseKey:COURSE_LABELS[e.courseKey]?e.courseKey:'',
        attendeeKeys:[...attendeeLookup],attendeeOutcomes:outcomes,attendeeActualHours:actualHours,attendeeDetails:details,
        confirmedKeys,confirmedAt:String(e.confirmedAt||''),confirmedBy:String(e.confirmedBy||''),
        guests:[...new Set(Array.isArray(e.guests)?e.guests.map(String).filter(Boolean):[])],
        notes:String(e.notes||''),createdAt:String(e.createdAt||new Date().toISOString())
      };
    }
    function normalizeReports(value) {
      if (!Array.isArray(value)) return [];
      return value.filter(r=>r&&typeof r==='object').map(r=>({
        id:String(r.id||makeId()),title:String(r.title||'').slice(0,150),
        eventIds:[...new Set(Array.isArray(r.eventIds)?r.eventIds.map(String):[])],
        memo:String(r.memo||'').slice(0,2500),
        notes:r.notes&&typeof r.notes==='object'&&!Array.isArray(r.notes)?r.notes:{},
        updatedBy:String(r.updatedBy||''),updatedAt:String(r.updatedAt||''),createdAt:String(r.createdAt||'')
      }));
    }
    function irisScheduleLabel(e){
      return '홍채일정 ('+new Set(Array.isArray(e.attendeeKeys)?e.attendeeKeys:[]).size.toLocaleString('ko-KR')+'명)';
    }
    function irisScheduleProgress(original){
      // Preserve legacy cancellation and ongoing state on edits; new rows are always scheduled.
      return ['scheduled','ongoing','cancelled'].includes(original?.irisProgress)?original.irisProgress:'scheduled';
    }
    function irisScheduleProgressLabel(e){
      return e?.irisProgress==='ongoing'?'예정':STATUS_IRIS[e?.irisProgress]||'예정';
    }
    function statusAtTime(e,snapshot=null) {
      if (e.kind==='iris') return irisScheduleProgressLabel(e);
      if (e.status==='completed') return e.confirmedAt?'교육완료 확정':'기존 완료 이력';
      if (e.status==='cancelled') return '취소';
      const now = snapshot||kstClock();
      const day = now.date, clock = now.minutes;
      if (e.date<day || e.date===day && clock >= (timeMinutes(e.endTime)??1440)) return '교육완료 확정 대기';
      if (e.date>day || clock < (timeMinutes(e.startTime)??0)) return '예정';
      return '교육 진행 중';
    }
    function pastEducationEnd(e,snapshot=null) {
      if (e.kind!=='education' || e.status!=='scheduled') return false;
      const now=snapshot||kstClock();
      return e.date<now.date || (e.date===now.date && now.minutes >= (timeMinutes(e.endTime)??1440));
    }
    function eventBadge(e) {
      if(e.kind==='iris') return e.irisProgress==='completed'?'badge-green':e.irisProgress==='cancelled'?'badge-grey':'badge-blue';
      return e.status==='completed'?'badge-green':e.status==='cancelled'?'badge-grey':'badge-blue';
    }
    function renderScheduleList() {
      if(scoped==='education_reports')return;
      const root = $('scheduleList');
      const sorted = [...state.events].sort((a,b)=>-compareEvents(a,b));
      const now=kstClock();
      const all = state.showAllEvents ? sorted : sorted.filter(e=>e.status==='completed' || (e.date>=now.date&&e.status!=='cancelled') || (e.kind==='education'&&pastEducationEnd(e,now)) || irisCanConfirm(e,now.date));
      $('toggleAllEventsBtn').textContent = state.showAllEvents?'다가오는 일정':'전체 일정';
      const pageSize=25, maxPage=Math.max(0,Math.ceil(all.length/pageSize)-1);
      state.schedPage=Math.min(maxPage,Math.max(0,state.schedPage));
      const view=all.slice(state.schedPage*pageSize,(state.schedPage+1)*pageSize),frag=document.createDocumentFragment();
      if(!view.length) frag.appendChild(el('div','empty-state','표시할 일정이 없습니다. 교육 등록 또는 전체 일정을 이용하세요.'));
      for(const e of view) {
        const card=el('article','schedule-item'),info=el('div','schedule-info'),actions=el('div','schedule-item-actions');
        info.appendChild(el('h4','',e.kind==='iris'?irisScheduleLabel(e):`${CATEGORIES[e.category]} | ${e.title}`));
        info.appendChild(el('p','',e.kind==='iris'
          ? `${e.date} (${['일','월','화','수','목','금','토'][strictDate(e.date)?.getDay()??0]})${e.location?' | '+e.location:''} | 인솔자: ${e.irisGuide||'미입력'}`
          : `${e.date} ${e.startTime}~${e.endTime} (${e.hours}h) | ${e.location||'장소 미정'}`));
        const active = e.status==='completed'&&e.kind==='education'?actualAttendanceKeys(e):(e.confirmedKeys || e.attendeeKeys);
        const count=e.kind==='iris'? e.attendeeKeys.length : active.length + e.guests.length;
        const ready=e.kind==='iris'? e.attendeeKeys.filter(key=>rosterComplete(state.workerIndex.get(key)||{})).length : 0;
        info.appendChild(el('p','',e.kind==='iris'
          ? `홍채 대상 ${count}명 / 필수교육 5종 8h 완료 ${ready}명`
          : `수강자 ${count}명${e.courseKey?' | '+COURSE_LABELS[e.courseKey]:''}${e.confirmedAt?' | 확정: '+e.confirmedAt.slice(0,10):''}`));
        actions.appendChild(el('span',`cal-badge ${eventBadge(e)}`,statusAtTime(e,now)));
        const button=(label,action,cls='btn btn-outline btn-sm')=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',action);actions.appendChild(b);};
        button(!canEditEducation()||e.status==='completed'?'조회':'수정',()=>e.kind==='iris'?openIris(e.id):openEventModal(e.id));
        if(canEditEducation()&&irisCanConfirm(e,now.date)) button('홍채등록 완료 확정',()=>openIrisConfirm(e.id),'btn btn-green btn-sm');
        if(e.kind==='education') button('수강자 전체 보기',()=>window.SHEEducationAttendees?.open(e.id));
        if(canEditEducation()&&pastEducationEnd(e,now)) button('교육완료 확정',()=>openConfirm(e.id),'btn btn-green btn-sm');
        if(canEditEducation()&&e.kind==='education'&&e.status==='completed') button('복제',()=>cloneEvent(e.id));
        if(canDeleteCompletedEducation(e)) button('삭제',()=>deleteCompletedEvent(e.id),'btn btn-danger btn-sm');
        card.append(info,actions);frag.appendChild(card);
      }
      root.replaceChildren(frag);
      const pager=$('schedulePager'); pager.replaceChildren();
      const info=el('span','',`전체 ${all.length}건 · ${state.schedPage+1}/${maxPage+1} 페이지`);
      const prev=el('button','btn btn-outline btn-sm','← 이전'),next=el('button','btn btn-outline btn-sm','다음 →');
      prev.disabled=state.schedPage<=0;next.disabled=state.schedPage>=maxPage;
      prev.addEventListener('click',()=>{state.schedPage--;renderScheduleList();});
      next.addEventListener('click',()=>{state.schedPage++;renderScheduleList();});
      pager.append(info,prev,next);
      document.dispatchEvent(new Event("she:edu-schedule-updated"));
    }
    let dayAgendaSelectedDate = null;
    let dayAgendaReturnFocus = null;
    let dayAgendaPopClosing = false;
    function closeDayAgenda() {
      const dialog = $('dayAgendaModal');
      if (dialog.hidden) return;
      dialog.hidden = true;
      dayAgendaSelectedDate = null;
      if (dayAgendaReturnFocus && document.contains(dayAgendaReturnFocus)) dayAgendaReturnFocus.focus();
      dayAgendaReturnFocus = null;
      // Close the modal's browser-history entry without reloading the dashboard.
      if (!dayAgendaPopClosing && history.state?.hySheEduModal==='day-agenda')history.back();
    }
    function openDayAgenda(dateKey) {
      if (!requireAccess()) return;
      dayAgendaReturnFocus = document.activeElement;
      dayAgendaSelectedDate = dateKey;
      const date = new Date(dateKey + 'T00:00:00');
      const weekdays = ['일','월','화','수','목','금','토'];
      $('dayAgendaTitle').textContent = '' + date.getFullYear() + '년 ' + (date.getMonth()+1) + '월 ' +
        date.getDate() + '일 (' + weekdays[date.getDay()] + ')';
      const events = state.events.filter(e => e.date === dateKey).sort(compareCalendarEvents);
      $('dayAgendaCount').textContent = '등록된 일정 ' + events.length + '건 (교육·홍채등록 포함)';
      const frag = document.createDocumentFragment();
      if (!events.length) {
        frag.appendChild(el('div','day-agenda-empty','등록된 일정이 없습니다. 아래 버튼으로 이 날짜에 교육을 등록할 수 있습니다.'));
      }
      for (const e of events) {
        const card = el('article','day-agenda-event');
        const top = el('div','day-agenda-event-header');
        top.appendChild(el('strong','day-agenda-meta',e.startTime + ' ~ ' + e.endTime + (e.kind==='iris'?'':' · '+e.hours+'시간')));
        top.appendChild(el('span','cal-badge ' + eventBadge(e),statusAtTime(e)));
        card.appendChild(top);
        card.appendChild(el('h3','',e.kind==='iris'?irisScheduleLabel(e):(CATEGORIES[e.category]||'교육')+' | '+e.title));
        const active = e.status==='completed'&&e.kind==='education'?actualAttendanceKeys(e):(e.confirmedKeys || e.attendeeKeys || []);
        const count = e.kind==='iris' ? (e.attendeeKeys||[]).length : active.length + (e.guests||[]).length;
        const addDetail = (label,value) => {
          const p = el('p','day-agenda-meta');
          p.appendChild(el('strong','',label + ': '));
          p.appendChild(document.createTextNode(String(value)));
          card.appendChild(p);
        };
        if(e.kind!=='iris'||e.location)addDetail('장소',e.location || '장소 미정');
        addDetail(e.kind==='iris'?'인솔자':'강사',e.kind==='iris'?(e.irisGuide||'미입력'):(e.instructor||'미입력'));
        addDetail(e.kind==='iris'?'홍채등록 대상':'수강 등록',count+'명');
        if (e.courseKey && e.kind!=='iris') addDetail('교육 항목',COURSE_LABELS[e.courseKey] || e.courseKey);
        if (e.notes) addDetail('비고',e.notes);
        const edit = el('button','btn btn-outline btn-sm',e.kind==='iris'?'홍채등록 상세·수정':e.status==='completed'?'교육완료 이력 조회':'일정 상세·수정');
        edit.type = 'button';
        edit.addEventListener('click',() => {
          closeDayAgenda();
          if (e.kind==='iris') openIris(e.id);
          else openEventModal(e.id);
        });
        card.appendChild(edit);
        if(canEditEducation()&&irisCanConfirm(e,todayString())){
          const complete=el('button','btn btn-green btn-sm','홍채등록 완료 확정');complete.type='button';
          complete.addEventListener('click',()=>{closeDayAgenda();openIrisConfirm(e.id);});card.appendChild(complete);
        }
        if(e.kind==='education'){
          const view=el('button','btn btn-outline btn-sm','수강자 전체 보기');
          view.type='button';view.addEventListener('click',()=>{
            closeDayAgenda();window.SHEEducationAttendees?.open(e.id);
          });card.appendChild(view);
        }
        frag.appendChild(card);
      }
      $('dayAgendaList').replaceChildren(frag);
      $('dayAgendaModal').hidden = false;
      if(window.matchMedia('(max-width:767px)').matches){
        history.pushState({hySheEduModal:'day-agenda'},'',location.href);
      }
      $('dayAgendaCloseBtn').focus();
    }
    const CALENDAR_BATCH_PALETTE=['#2563eb','#7c3aed','#047857','#b45309','#be185d','#0e7490','#4d7c0f','#9f1239'];
    function calendarBatchStorageKey(){return 'ehs_calendar_batch_colors_v1:'+String(state.user?.id||'anonymous');}
    function readCalendarBatchColors(){
      try {const raw=JSON.parse(localStorage.getItem(calendarBatchStorageKey())||'{}');
        return Object.fromEntries(Object.entries(raw||{}).filter(([k,v])=>normalizeCalendarGroupKey(k)===k&&!!k&&typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)));
      }catch{return {};}
    }
    function calendarBatchColor(batch,colors){
      const key=normalizeCalendarGroupKey(batch);if(!key)return '';
      if(key==='regular:supervisor')return colors[key]||'#7c3aed';
      if(key==='regular:worker')return colors[key]||'#0d9488';
      return colors[key]||CALENDAR_BATCH_PALETTE[(Number.parseInt(key,10)-1)%CALENDAR_BATCH_PALETTE.length];
    }
    function calendarEventGroups(events){
      const groups=new Map();
      for(const e of events.slice(0,7)){
        const key=e.kind==='iris'?'iris':educationCategoryChoice(e.category);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(e);
      }
      return [...groups.entries()];
    }
    const CALENDAR_BATCH_PRESETS=[
      ['빨강','#dc2626'],['주황','#ea580c'],['노랑','#eab308'],['연두','#84cc16'],
      ['초록','#16a34a'],['청록','#0d9488'],['하늘','#0ea5e9'],['파랑','#2563eb'],
      ['남색','#4338ca'],['보라','#7c3aed'],['분홍','#db2777'],['회색','#64748b']
    ];
    function updateBatchPresetSelection(){
      const picker=$('eventBatchColor');
      const select=$('eventBatchPalette'),color=picker.value.toLowerCase();
      select.disabled=picker.disabled;
      select.value=CALENDAR_BATCH_PRESETS.some(([,v])=>v===color)?color:'custom';
      $('eventBatchColorPreview').style.backgroundColor=color;
    }
    function selectedCalendarGroupKey(){
      const detail=normalizeRegularDetail($('eventRegularDetail').value);
      return $('eventCategory').value==='regular'?(detail?'regular:'+detail:''):normalizeEducationBatch($('eventEducationBatch').value);
    }
    function syncCalendarBatchSettings(preserveDraft=false){
      const input=$('eventEducationBatch'),detail=$('eventRegularDetail'),picker=$('eventBatchColor'),reset=$('eventBatchColorReset');
      const regular=$('eventCategory').value==='regular',locked=$('eventCategory').disabled||!canEditEducation();
      input.hidden=regular;input.disabled=locked||regular;
      detail.hidden=!regular;detail.disabled=locked||!regular;detail.required=regular&&!locked;
      $('eventBatchFieldLabel').textContent=regular?'상세구분':'차수 (선택)';
      $('eventBatchFieldLabel').htmlFor=regular?'eventRegularDetail':'eventEducationBatch';
      $('eventBatchColorLabel').textContent=regular?'상세구분 색상':'차수 색상';
      $('eventBatchFieldHint').textContent=regular?'정기교육 대상 구분 · 연명부 교육일자 반영 기준 유지':'수동 지정 · 연명부 자동 연동 없음';
      const batch=selectedCalendarGroupKey();
      if(!preserveDraft||picker.dataset.batch!==batch){
        picker.dataset.batch=batch;picker.dataset.changed='';picker.dataset.reset='';
        picker.value=calendarBatchColor(batch,readCalendarBatchColors())||'#2563eb';
      }
      picker.disabled=locked||!batch;reset.disabled=picker.disabled;$('eventBatchRgb').disabled=picker.disabled;updateBatchPresetSelection();
      $('eventBatchColorHint').textContent=batch?calendarGroupLabel(batch)+' 전체 일정에 적용 · 등록/수정 저장 시 이 브라우저에 저장':(regular?'상세구분 선택':'차수 입력')+' 후 색상 선택 · 이 브라우저에 저장';
    }
    function bindCalendarBatchSettings(){
      const input=$('eventEducationBatch'),picker=$('eventBatchColor'),reset=$('eventBatchColorReset');
      const palette=$('eventBatchPalette');
      palette.replaceChildren(...CALENDAR_BATCH_PRESETS.map(([label,color])=>new Option(label+' · '+color.toUpperCase(),color)));
      const custom=new Option('사용자 지정 색상','custom');custom.disabled=true;palette.add(custom);
      palette.addEventListener('change',()=>{
        if(palette.disabled||picker.disabled||!canEditEducation()||!CALENDAR_BATCH_PRESETS.some(([,v])=>v===palette.value))return;
        picker.value=palette.value;picker.dispatchEvent(new Event('change',{bubbles:true}));
      });
      const syncGroup=()=>{if(selectedCalendarGroupKey()!==picker.dataset.batch)syncCalendarBatchSettings();};
      input.addEventListener('input',syncGroup);$('eventRegularDetail').addEventListener('change',syncGroup);
      $('eventBatchRgb').addEventListener('click',()=>{if(!picker.disabled&&canEditEducation())openCalendarRgb('batch',picker.value);});
      const markColor=()=>{if(!picker.disabled){picker.dataset.changed='1';picker.dataset.reset='';updateBatchPresetSelection();}};
      picker.addEventListener('input',markColor);picker.addEventListener('change',markColor);
      reset.addEventListener('click',()=>{if(reset.disabled)return;picker.value=calendarBatchColor(picker.dataset.batch,{})||'#2563eb';picker.dataset.changed='1';picker.dataset.reset='1';updateBatchPresetSelection();});
    }
    function saveCalendarBatchPreference(batch){
      const picker=$('eventBatchColor'),key=normalizeCalendarGroupKey(batch);
      if(!key||picker.disabled||picker.dataset.batch!==key||picker.dataset.changed!=='1'||!canEditEducation())return;
      const colors=readCalendarBatchColors();
      if(picker.dataset.reset==='1')delete colors[key];
      else if(/^#[0-9a-f]{6}$/i.test(picker.value))colors[key]=picker.value;
      else return;
      try{localStorage.setItem(calendarBatchStorageKey(),JSON.stringify(colors));}
      catch{notify('차수 색상을 이 브라우저에 저장할 수 없습니다. 교육 일정 저장은 계속 진행합니다.');}
    }
    function calendarColorInk(hex){
      const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?'#000000':'#ffffff';
    }
    const CALENDAR_TEXT_PRESETS=['#000000','#ffffff','#17233b','#1e40af','#b91c1c'];
    function normalizeCalendarTextColor(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():'auto';}
    function calendarEventColorField(e){
      const value=normalizeCalendarTextColor(e?.eventTextColor);
      return value!=='auto'||e?.eventTextColor==='auto'?{eventTextColor:value}:{};
    }
    function normalizeGroupTextColor(value){return value==='#000000'?'#000000':'#ffffff';}
    function calendarTextStorageKey(){return 'ehs_calendar_text_colors_v1:'+String(state.user?.id||'anonymous');}
    function readCalendarTextColors(){try{const p=JSON.parse(localStorage.getItem(calendarTextStorageKey())||'{}');return {group:normalizeCalendarTextColor(p?.group),event:normalizeCalendarTextColor(p?.event)};}catch{return {group:'auto',event:'auto'};}}
    function rgbChannelsToHex(r,g,b){return '#'+[r,g,b].map(v=>Math.max(0,Math.min(255,Math.round(Number(v)||0))).toString(16).padStart(2,'0')).join('');}
    function syncCalendarTextColors(){
      const p=readCalendarTextColors(),grid=$('calendarGrid'),select=$('calendarGroupTextColor');
      const value=normalizeGroupTextColor(p.group);
      select.value=value;select.disabled=!state.authorized;
      grid.style.setProperty('--calendar-group-ink',value);
      // Retain the old browser setting as a fallback for existing unconfigured events only.
      if(p.event==='auto')grid.style.removeProperty('--calendar-event-ink');else grid.style.setProperty('--calendar-event-ink',p.event);
    }
    function saveCalendarGroupTextColor(value){
      if(!state.authorized)return;
      const p=readCalendarTextColors();p.group=normalizeGroupTextColor(value);
      try{localStorage.setItem(calendarTextStorageKey(),JSON.stringify(p));}catch{notify('글자색 설정을 저장하지 못했습니다.');}
      syncCalendarTextColors();
    }
    function setEventTextDraft(value,changed=false){
      const select=$('eventTextColor'),color=normalizeCalendarTextColor(value);
      select.dataset.color=color;
      if(changed)select.dataset.changed='1';
      select.value=color==='auto'||CALENDAR_TEXT_PRESETS.includes(color)?color:'custom';
      $('eventTextPreview').style.color=color==='auto'?'#17233b':color;
      $('eventTextPreview').style.background='#e2e8f0';
      $('eventTextPreview').textContent='미리보기 · '+(color==='auto'?'기본':color.toUpperCase());
    }
    function loadEventTextDraft(data,locked){
      const select=$('eventTextColor');
      select.dataset.changed='';select.disabled=locked;$('eventTextRgb').disabled=locked;
      setEventTextDraft(data?.eventTextColor??readCalendarTextColors().event);
    }
    function eventTextForSave(current){
      const select=$('eventTextColor');
      if(current&&select.dataset.changed!=='1')return current.eventTextColor;
      return normalizeCalendarTextColor(select.dataset.color);
    }
    let calendarRgbTarget='',calendarRgbBatch='';
    function updateCalendarRgb(hex){
      const value=normalizeCalendarTextColor(hex);if(value==='auto')return false;
      for(const [i,ch] of ['R','G','B'].entries()){
        const n=parseInt(value.slice(1+2*i,3+2*i),16);$('calendarRgb'+ch).value=String(n);$('calendarRgb'+ch+'Value').textContent=String(n);
      }
      $('calendarRgbHex').value=value.toUpperCase();
      const preview=$('calendarRgbPreview');
      preview.style.background=calendarRgbTarget==='batch'?value:'#e2e8f0';
      preview.style.color=calendarRgbTarget==='batch'?calendarColorInk(value):value;
      preview.textContent='색상 미리보기 · '+value.toUpperCase();
      $('calendarRgbHint').textContent=calendarRgbTarget==='batch'?'일정 배경색으로 적용됩니다.':'글자색으로 적용됩니다. 실제 배경과의 대비를 확인하세요.';
      $('calendarRgbApply').disabled=false;return true;
    }
    function openCalendarRgb(kind,value){
      if(!state.authorized||!['batch','event'].includes(kind))return;
      if(kind==='event'&&($('eventTextColor').disabled||!canEditEducation()||$('eventModal').hidden))return;
      if(kind==='batch'&&($('eventBatchColor').disabled||!canEditEducation()))return;
      const dialog=$('calendarRgbDialog');if(dialog.open)return;
      calendarRgbTarget=kind;calendarRgbBatch=$('eventBatchColor').dataset.batch||'';
      $('calendarRgbTitle').textContent=({batch:'차수 / 상세구분 배경색',event:'일정 글자색'})[kind]+' · RGB 설정';
      updateCalendarRgb(normalizeCalendarTextColor(value)==='auto'?'#17233b':value);
      dialog.showModal();
    }
    function bindCalendarTextSettings(){
      $('calendarGroupTextColor').addEventListener('change',()=>saveCalendarGroupTextColor($('calendarGroupTextColor').value));
      const select=$('eventTextColor');
      select.addEventListener('change',()=>{
        if(select.disabled||!canEditEducation())return;
        if(select.value==='custom'){openCalendarRgb('event',select.dataset.color);setEventTextDraft(select.dataset.color);}
        else setEventTextDraft(select.value,true);
      });
      $('eventTextRgb').addEventListener('click',()=>openCalendarRgb('event',select.dataset.color));
      for(const ch of ['R','G','B'])$('calendarRgb'+ch).addEventListener('input',()=>updateCalendarRgb(rgbChannelsToHex(...['R','G','B'].map(k=>$('calendarRgb'+k).value))));
      $('calendarRgbHex').addEventListener('input',()=>{if(!updateCalendarRgb($('calendarRgbHex').value)){$('calendarRgbApply').disabled=true;$('calendarRgbHint').textContent='HEX 색상은 #123456 형식으로 입력하세요.';}});
      const dialog=$('calendarRgbDialog');
      $('calendarRgbCancel').addEventListener('click',()=>dialog.close());
      $('calendarRgbApply').addEventListener('click',()=>{
        const value=normalizeCalendarTextColor($('calendarRgbHex').value);if(value==='auto')return;
        if(calendarRgbTarget==='batch'){
          const picker=$('eventBatchColor');if(!picker.disabled&&canEditEducation()&&picker.dataset.batch===calendarRgbBatch){picker.value=value;picker.dispatchEvent(new Event('change',{bubbles:true}));}
        }else if(calendarRgbTarget==='event'&&!$('eventTextColor').disabled&&canEditEducation()&&!$('eventModal').hidden)setEventTextDraft(value,true);
        dialog.close();
      });
      dialog.addEventListener('close',()=>{calendarRgbTarget='';calendarRgbBatch='';syncCalendarTextColors();});
    }
    function calendarGroupStorageKey(){return 'ehs_calendar_group_v1:'+String(state.user?.id||'anonymous');}
    function normalizeCalendarGroupPreference(value){
      return {mode:['off','all','selected'].includes(value?.mode)?value.mode:'off',batches:[...new Set(Array.isArray(value?.batches)?value.batches.map(normalizeCalendarGroupKey).filter(Boolean):[])]};
    }
    function readCalendarGroupPreference(){try{return normalizeCalendarGroupPreference(JSON.parse(localStorage.getItem(calendarGroupStorageKey())||'{}'));}catch{return {mode:'off',batches:[]};}}
    function syncCalendarGroupSettings(pref){
      const mode=$('calendarGroupMode'),root=$('calendarGroupChoices');
      mode.value=pref.mode;mode.disabled=!state.authorized;
      root.hidden=pref.mode!=='selected';
      if(root.hidden)return;
      const batches=[...new Set(state.events.map(calendarEventGroupKey).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
      const signature=JSON.stringify([batches,pref.batches,state.authorized]);
      if(root.dataset.signature===signature)return;
      root.dataset.signature=signature;root.replaceChildren();
      for(const batch of batches){const label=el('label',''),box=document.createElement('input');box.type='checkbox';box.value=batch;box.checked=pref.batches.includes(batch);box.disabled=!state.authorized;label.append(box,document.createTextNode(batch.startsWith('regular:')?calendarGroupLabel(batch):batch));root.appendChild(label);}
      if(!batches.length)root.textContent='등록된 교육 그룹 없음';
    }
    function bindCalendarGroupSettings(){
      const mode=$('calendarGroupMode'),root=$('calendarGroupChoices');
      const save=pref=>{if(!state.authorized)return;try{localStorage.setItem(calendarGroupStorageKey(),JSON.stringify(normalizeCalendarGroupPreference(pref)));renderCalendar();}catch{notify('캘린더 표시 설정을 저장하지 못했습니다.');}};
      mode.addEventListener('change',()=>save({...readCalendarGroupPreference(),mode:mode.value}));
      root.addEventListener('change',e=>{if(e.target.type!=='checkbox')return;const pref=readCalendarGroupPreference(),set=new Set(pref.batches);e.target.checked?set.add(e.target.value):set.delete(e.target.value);save({...pref,batches:[...set]});});
    }
    // Compute consecutive runs, then assign stable non-overlapping lanes per week.
    // A cancelled-only date or a missing date breaks a run; week boundaries never bridge.
    function calendarGroupTracks(dateKeys,byDate,pref){
      const result=dateKeys.map(()=>[]);if(pref.mode==='off')return result;
      const selected=new Set(pref.batches),byBatch=new Map();
      for(let i=0;i<dateKeys.length;i++){
        const set=new Set();
        for(const e of byDate.get(dateKeys[i])||[]){
          const b=calendarEventGroupKey(e);
          if(e.kind==='iris'||e.status==='cancelled'||!b||(pref.mode==='selected'&&!selected.has(b)))continue;
          set.add(b);
        }
        for(const b of set){if(!byBatch.has(b))byBatch.set(b,[]);byBatch.get(b).push(i);}
      }
      const weeks=new Map();
      for(const [batch,indices] of byBatch){
        for(let i=0;i<indices.length;){let j=i+1;while(j<indices.length&&indices[j]===indices[j-1]+1)j++;
          if(j-i>=2){let start=indices[i],end=indices[j-1];
            while(start<=end){const w=Math.floor(start/7),last=Math.min(end,w*7+6);if(!weeks.has(w))weeks.set(w,[]);weeks.get(w).push({batch,start,end:last});start=last+1;}
          }i=j;
        }
      }
      for(const [w,segments] of weeks){
        const ends=[];
        segments.sort((a,b)=>a.start-b.start||a.batch.localeCompare(b.batch,'ko',{numeric:true}));
        for(const seg of segments){
          let lane=ends.findIndex(end=>end<seg.start);if(lane<0)lane=ends.length;ends[lane]=seg.end;
          for(let i=seg.start;i<=seg.end;i++)result[i][lane]={batch:seg.batch,left:i>seg.start,right:i<seg.end};
        }
        for(let i=w*7;i<Math.min(w*7+7,result.length);i++)result[i].length=ends.length;
      }
      return result;
    }
    function renderCalendar() {
      if(scoped&&!['education_schedule','education_iris'].includes(scoped))return;
      const grid=$('calendarGrid'),first=state.calendarMonth,year=first.getFullYear(),month=first.getMonth();
      const batchColors=readCalendarBatchColors(),groupPref=readCalendarGroupPreference();syncCalendarGroupSettings(groupPref);syncCalendarTextColors();
      $('monthLabel').textContent=year+'년 '+(month+1)+'월';
      updateCalendarHolidayNote(year);
      const frag=document.createDocumentFragment();
      ['일','월','화','수','목','금','토'].forEach(w=>frag.appendChild(el('div','cal-day-header',w)));
      const from=new Date(year,month,1-first.getDay()),days=Math.ceil((first.getDay()+new Date(year,month+1,0).getDate())/7)*7;
      const firstKey=formatDate(from),lastKey=formatDate(new Date(year,month,days-first.getDay()));
      const currentTime=kstClock(),byDate=new Map();
      for(const e of state.events) {
        if(e.date<firstKey || e.date>lastKey)continue;
        if(!byDate.has(e.date))byDate.set(e.date,[]);
        byDate.get(e.date).push(e);
      }
      const dateKeys=Array.from({length:days},(_,i)=>formatDate(new Date(from.getFullYear(),from.getMonth(),from.getDate()+i)));
      const tracks=calendarGroupTracks(dateKeys,byDate,groupPref);
      for(let i=0;i<days;i++) {
        const day=new Date(from.getFullYear(),from.getMonth(),from.getDate()+i),key=dateKeys[i];
        const events=(byDate.get(key)||[]).sort(compareCalendarEvents),cell=el('div','cal-cell');
        if(day.getMonth()!==month)cell.classList.add('is-other-month');
        if(events.length)cell.classList.add('has-event');
        if(key===currentTime.date)cell.classList.add('is-today');
        cell.tabIndex=0;cell.setAttribute('role','group');
        cell.setAttribute('aria-label',key+' 일정 '+events.length+'건');
        cell.addEventListener('click',ev=>{if(!ev.target.closest('button'))openDayAgenda(key);});
        cell.addEventListener('keydown',ev=>{
          if(ev.target===cell&&(ev.key==='Enter'||ev.key===' ')){ev.preventDefault();openDayAgenda(key);}
        });
        const dateButton=el('button','cal-date',String(day.getDate()));dateButton.type='button';
        dateButton.title=key+' 등록 일정 보기';
        dateButton.setAttribute('aria-label',key+' 일정 '+events.length+'건 보기');
        dateButton.addEventListener('click',()=>openDayAgenda(key));cell.appendChild(dateButton);
        if(tracks[i].length){
          const trackRoot=el('div','cal-batch-tracks');
          for(let lane=0;lane<tracks[i].length;lane++){
            const segment=tracks[i][lane];if(!segment){trackRoot.appendChild(el('span','cal-batch-empty'));continue;}
            const b=el('button','cal-batch-track');b.type='button';b.appendChild(el('span','cal-batch-track-text',calendarGroupLabel(segment.batch)));
            b.dataset.batch=segment.batch;
            if(segment.left)b.classList.add('join-left');if(segment.right)b.classList.add('join-right');
            const color=calendarBatchColor(segment.batch,batchColors);b.style.setProperty('--batch-color',color);b.style.setProperty('--batch-ink',calendarColorInk(color));
            b.title=key+' · '+calendarGroupLabel(segment.batch)+' 일정 보기';b.setAttribute('aria-label',b.title);
            b.addEventListener('click',()=>openDayAgenda(key));trackRoot.appendChild(b);
          }cell.appendChild(trackRoot);
        }
        applyCalendarHoliday(cell,dateButton,day,key);
        for(const [groupKey,groupEvents] of calendarEventGroups(events)){
          const group=el('div','cal-group'),label=groupKey==='iris'?'홍채일정':CATEGORIES[groupKey];
          group.appendChild(el('div','cal-group-label',label));
          for(const e of groupEvents){
            const batch=calendarEventGroupKey(e),detailLabel=batch?calendarGroupShortLabel(batch):'';
            const b=el('button','cal-event',e.kind==='iris'?irisScheduleLabel(e):e.startTime+(detailLabel?' · '+detailLabel:'')+' '+e.title);
            b.type='button';
            if(e.kind==='iris')b.classList.add('iris-event');
            if(e.kind==='education'&&e.eventTextColor){const color=normalizeCalendarTextColor(e.eventTextColor);b.style.setProperty('--calendar-event-ink',color==='auto'?(e.status==='completed'?'#166534':e.status==='cancelled'?'#64748b':'#17233b'):color);}
            if(e.kind==='iris'&&e.irisProgress==='completed'||e.status==='completed')b.classList.add('completed');
            if(e.status==='cancelled')b.classList.add('cancelled');
            if(batch){b.classList.add('has-batch');b.style.setProperty('--batch-color',calendarBatchColor(batch,batchColors));}
            b.title=[detailLabel,e.kind==='iris'?irisScheduleLabel(e):e.title,statusAtTime(e)].filter(Boolean).join(' · ');
            b.setAttribute('aria-label',b.title);
            b.addEventListener('click',()=>openDayAgenda(key));group.appendChild(b);
          }
          cell.appendChild(group);
        }
        if(events.length>7){const more=el('button','cal-more','+ '+(events.length-7)+'건 더 보기');more.type='button';more.addEventListener('click',()=>openDayAgenda(key));cell.appendChild(more);}
        frag.appendChild(cell);
      }
      grid.replaceChildren(frag);
    }
    function renderEverything() {renderCalendar();renderScheduleList();renderStatistics();renderBatchList();}
function bindEducationSearchInput(input,run,cancel=()=>{}){
  let composing=false;
  input.addEventListener('compositionstart',()=>{composing=true;cancel();});
  input.addEventListener('compositionend',()=>{composing=false;run();});
  input.addEventListener('input',event=>{if(!composing&&!event.isComposing)run();});
}
    function debounceParticipant(kind) {
      clearTimeout(state.participantTimer);
      state.participantTimer=setTimeout(()=>{
        state.participantTimer=null;
        if(kind==='iris'){if(!$('irisModal').hidden)renderIrisAttendees();}
        else if(!$('eventModal').hidden)renderAttendeeOptions();
      },140);
    }
    // Keep existing search order; otherwise show every selected participant before other candidates.
    function selectedFirstParticipants(results,draft,search,limit=55){
      if(search)return results.slice(0,limit);
      const selected=[],others=[];
      for(const entry of results){
        if(draft.has(entry.worker.__key))selected.push(entry);
        else if(others.length<limit)others.push(entry);
      }
      return selected.concat(others.slice(0,Math.max(0,limit-selected.length)));
    }
    // A single pass retains only the visible candidates and selected rows.
    // Search still counts every matching worker; eligibility and order stay unchanged.
    function participantWindow(results,draft,search,eligible=null,limit=55){
      let count=0;const selected=[],others=[];
      for(const entry of results){
        if(eligible&&!eligible(entry.worker))continue;
        if(search&&!entry.search.includes(search))continue;
        count++;
        if(!search&&draft.has(entry.worker.__key))selected.push(entry);
        else if(others.length<limit)others.push(entry);
      }
      return {count,visible:search?others:selected.concat(others.slice(0,Math.max(0,limit-selected.length)))};
    }
    function eligibleWorkers(kind='education',course='') {
      return state.workerSearch.filter(x=>workerEligible(x.worker,course,kind));
    }
    function isRegularDateLinked(e) {return e.category==='regular'&&e.courseKey!=='eduMsds';}
    function syncRegularCourse(source) {
      const category=$('eventCategory'),course=$('eventCourse');
      if(source==='course'){
        if(course.value==='eduRegular')category.value='regular';
      }else if(source==='category'){
        if(category.value==='regular')course.value='eduRegular';
        else if(course.value==='eduRegular')course.value='';
      }else if(category.value==='regular'&&!course.value)course.value='eduRegular';
    }
    function applyCourseEligibility() {
      if($('eventCourse').value!=='eduCrane')return;
      for(const key of [...state.draftAttendees])if(!workerEligible(state.workerIndex.get(key),'eduCrane'))state.draftAttendees.delete(key);
    }
    function renderAttendeeOptions() {
      const root=$('attendeeList'),search=$('attendeeSearch').value.trim().toLocaleLowerCase('ko'),course=$('eventCourse').value;
      const {count,visible}=participantWindow(state.workerSearch,state.draftAttendees,search);
      root.replaceChildren();const frag=document.createDocumentFragment();
      for(const {worker:w} of visible) {
        const blocked=!workerEligible(w,course),label=el('div',`participant-row${blocked?' blocked':''}`);
        const box=document.createElement('input');box.type='checkbox';box.disabled=blocked||!canEditEducation();box.dataset.key=w.__key;
        box.checked=state.draftAttendees.has(w.__key);
        label.append(box,el('span','meta',`${w.name} | ${w.company||'업체 미입력'} | ${w.workerNo||'근로번호 없음'}${blocked?' · 크레인 제외 대상':''}`));
        if(blocked){const warn=el('button','btn btn-outline btn-sm','선택 불가');warn.type='button';warn.addEventListener('click',()=>alert('교육대상자가 아닙니다.'));label.appendChild(warn);}
        frag.appendChild(label);
      }
      if(!count)frag.appendChild(el('div','participant-list-hint',state.rosterReady?'조회 결과가 없습니다.':'연명부를 불러오지 못했습니다.'));
      root.appendChild(frag);
      $('attendeeCount').textContent=`선택 ${state.draftAttendees.size}명`;
      $('attendeeHint').textContent=`검색 결과 ${count}명 · ${visible.length}명 표시. 검색어가 없으면 선택 인원을 최상단에 표시합니다. 크레인 교육의 용접공은 제외됩니다.`;
    }
    function openEventModal(id=null,initialDate=todayString()) {
      if(scoped&&scoped!=='education_schedule'&&!id)return;if(scoped==='education_iris'||scoped==='education_reports')return;
      if(!requireAccess())return;
      const original=id?state.events.find(e=>e.id===id):null;
      if(!canEditEducation()&&!original)return notify('교육 등록은 수정 권한이 필요합니다.');
      if(id&&!original)return notify('교육 일정을 찾을 수 없습니다.');
      if(original?.kind==='iris')return openIris(id);
      state.editingId=original?.id||null;
      const data=original||normalizeEvent({date:initialDate,title:'',hours:4,category:'regular',startTime:'09:00',endTime:'15:00'});
      const locked=data.status==='completed'||!canEditEducation();
      state.draftAttendees=new Set(data.attendeeKeys);
      const existing=$('sheAttendeeOverview');
      existing.hidden=!original;
      $('sheAttendeeEditor').hidden=locked;
      if(original){
        const total=(original.attendeeKeys?.length||0)+(original.guests?.length||0);
        const attended=original.status==='completed'
          ? (Array.isArray(original.confirmedKeys)?original.confirmedKeys.length:original.attendeeKeys.filter(key=>!original.attendeeOutcomes?.[key]||original.attendeeOutcomes[key]==='attended').length)
          : null;
        $('sheAttendeeOverviewCount').textContent=original.status==='completed'
          ? '등록 '+total+'명 · 완료 확정 '+attended+'명 (외부 참석자 별도)'
          : '현재 등록 '+total+'명 (외부 참석자 포함)';
      }
      $('eventModalTitle').textContent=locked?data.status==='completed'?'교육완료 확정 이력 조회':'교육 일정 조회 (열람 전용)':original?'교육 일정 및 수강자 수정':'교육 일정 등록';
      for(const [id,key] of Object.entries({eventTitle:'title',eventEducationBatch:'educationBatch',eventCategory:'category',eventStatus:'status',eventDate:'date',eventStart:'startTime',eventEnd:'endTime',eventHours:'hours',eventLocation:'location',eventInstructor:'instructor',eventCourse:'courseKey',eventNotes:'notes'}))$(id).value=String(key==='category'?educationCategoryChoice(data[key]):data[key]??'');
      $('eventRegularDetail').value=normalizeRegularDetail(data.regularDetail);
      if(![...$('eventStatus').options].some(option=>option.value==='completed'))$('eventStatus').add(new Option('교육완료 확정','completed')); // 중복 옵션 생성 방지
      for(const option of [...$('eventStatus').options])if(option.value==='completed'&&!locked)option.remove();
      $('guestAttendees').value=data.guests.join('\n');$('attendeeSearch').value='';
      $('deleteEventBtn').hidden=!original||(locked&&!canDeleteCompletedEducation(original));
      $('submitEventBtn').hidden=locked;
      [...$('eventForm').querySelectorAll('input,select,textarea')].forEach(field=>field.disabled=locked);
      syncCalendarBatchSettings();loadEventTextDraft(data,locked);
      if(!locked)syncRegularCourse('open');
      $('eventModal').hidden=false;renderAttendeeOptions();
      if(!locked)$('eventTitle').focus();
    }
    function closeEventModal() {
      $('eventModal').hidden=true;state.editingId=null;
      $('sheAttendeeOverview').hidden=true;
      $('sheAttendeeEditor').hidden=false;
      [...$('eventForm').querySelectorAll('input,select,textarea')].forEach(field=>field.disabled=false);
    }
    function newTrainingWarnings(item) {
      if(!EDU_FIELDS.includes(item.courseKey))return [];
      const problems=[];
      for(const key of item.attendeeKeys) {
        if(item.attendeeOutcomes?.[key]&&!['attended','partial'].includes(item.attendeeOutcomes[key]))continue;
        const w=state.workerIndex.get(key);if(!w)continue;
        const old=educationState(w[item.courseKey]).hours;
        const h=item.attendeeOutcomes?.[key]==='partial'?partialHours(item,key):item.hours;
        if(old+h>8+1e-7)problems.push(`${w.name} (${w.workerNo||key}) · ${COURSE_LABELS[item.courseKey]}: 기존 ${old}h + 신규 ${h}h = ${Number((old+h).toFixed(3))}h (8h 초과)`);
      }
      return problems;
    }
    function showHourWarnings(item,needApproval=false) {
      const problems=newTrainingWarnings(item);if(!problems.length)return true;
      const detail=`누적 교육시간 8h 초과 예상 ${problems.length}명\n\n${problems.slice(0,18).join('\n')}${problems.length>18?'\n…외 '+(problems.length-18)+'명':''}\n\n초과시간은 임의로 삭제하거나 8h로 자르지 않습니다.`;
      if(needApproval)return confirm(detail+'\n\n경고를 확인하고 실제 이수시간 그대로 교육 확정을 진행하시겠습니까?');
      alert(detail);return true;
    }
    async function submitEventForm(e) {
      e.preventDefault();if($('eventModal').hidden||!requireEditEducation())return;
      const current=state.events.find(x=>x.id===state.editingId);
      if(current?.status==='completed')return alert('완료 확정된 교육은 변경할 수 없습니다. [복제]로 새 일정을 만드세요.');
      syncRegularCourse('open');applyCourseEligibility();
      const isRegular=$('eventCategory').value==='regular',regularDetail=normalizeRegularDetail($('eventRegularDetail').value);
      if(isRegular&&!regularDetail)return alert('정기교육 상세구분을 선택하세요.');
      const guest=$('guestAttendees').value.split(/[\r\n,]+/).map(x=>x.trim()).filter(Boolean);
      const item=normalizeEvent({
        ...(current||{}),id:current?.id||makeId(),kind:'education',title:$('eventTitle').value.trim(),
        educationBatch:isRegular?(current?.category==='regular'?current.educationBatch:''):normalizeEducationBatch($('eventEducationBatch').value),
        regularDetail:isRegular?regularDetail:'',
        eventTextColor:eventTextForSave(current),
        category:educationCategoryForSave($('eventCategory').value,current),status:$('eventStatus').value,date:$('eventDate').value,
        startTime:$('eventStart').value,endTime:$('eventEnd').value,hours:Number($('eventHours').value),
        location:$('eventLocation').value.trim(),instructor:$('eventInstructor').value.trim(),
        courseKey:$('eventCourse').value,attendeeKeys:[...state.draftAttendees],
        guests:[...new Set(guest)],notes:$('eventNotes').value.trim()
      });
      try{validateEvent(item);validateEducationLunch(item,current);}catch(error){return alert(error.message);}
      // 신규 일정 등록은 정상 수강자 목록만 저장; 미이수 경고는 실제 완료 시점에도 재검증.
      showHourWarnings(item);
      saveCalendarBatchPreference(calendarEventGroupKey(item));
      if(current)state.events=state.events.map(x=>x.id===current.id?item:x);else state.events.push(item);
      state.events.sort(compareEvents);markDirty();closeEventModal();renderEverything();await saveSchedule(true);
    }
    function cloneEvent(id) {
      if(!requireEditEducation())return;
      const old=state.events.find(e=>e.id===id);
      if(!old||old.kind!=='education'||old.status!=='completed')return;
      openEventModal();state.draftAttendees=new Set(old.attendeeKeys);
      $('eventTitle').value=old.title;$('eventCategory').value=educationCategoryChoice(old.category);
      $('eventEducationBatch').value=''; // 새 일정의 차수는 직접 지정
      $('eventRegularDetail').value=normalizeRegularDetail(old.regularDetail);
      loadEventTextDraft(old,false);syncCalendarBatchSettings();
      $('eventHours').value=String(old.hours);$('eventEnd').value=educationEndFromDuration($('eventStart').value,old.hours)||$('eventEnd').value;$('eventCourse').value=old.courseKey;syncRegularCourse('open');
      $('eventLocation').value=old.location;$('eventInstructor').value=old.instructor;
      $('eventNotes').value=old.notes;$('guestAttendees').value=old.guests.join('\n');
      $('eventDate').value=todayString();$('eventStatus').value='scheduled';
      applyCourseEligibility();renderAttendeeOptions();
      notify('기존 교육을 복제했습니다. 새 교육일자·수강자를 확인하고 저장하세요.');
    }
    async function deleteCompletedEvent(id) {
      if(!requireAccess())return;
      const e=state.events.find(x=>x.id===id);
      if(!canDeleteCompletedEducation(e))return alert('최고관리자만 완료 확정된 교육을 삭제할 수 있습니다.');
      if(state.pendingCompletedDelete||state.saving||state.pendingConfirm)return;
      if(state.dirty||state.savePaused||!state.scheduleTimestamp)return alert('미저장 변경사항 또는 저장 충돌이 있습니다. 저장 상태를 확인한 뒤 다시 시도하세요.');
      if(state.reports.some(r=>r.eventIds.includes(id)))return alert('결과 보고서에 연결된 일정은 삭제할 수 없습니다.');
      const iris=e.kind==='iris';
      const notice=iris?"홍채등록 일정 및 해당 일정 이력만 삭제됩니다. 이미 연명부에 반영된 물산입사일 및 보건 사후관리 건은 유지됩니다.":"교육 일정 및 수강자 이력에서만 삭제됩니다. 이미 연명부에 반영된 교육시간·교육일자는 취소되지 않습니다. 해당 교육을 사용하는 월별 통계에서는 제외됩니다.";
      if(!confirm("'"+e.title+"' ("+e.date+") 완료 일정을 삭제하시겠습니까?\n\n"+notice+"\n삭제 전 일정 원본은 서버에 백업됩니다."))return;
      const expected=state.scheduleTimestamp,revision=state.revision,actor=state.user.id;
      state.pendingCompletedDelete=true;state.saving=true;
      try {
        if(!(await verifyAccess(true))||!canDeleteCompletedEducation(e)||state.user.id!==actor)
          throw new Error('최고관리자 권한을 다시 확인해 주세요.');
        if(state.dirty||state.revision!==revision||state.scheduleTimestamp!==expected)
          throw new Error('일정이 변경되었습니다. 다시 조회하세요.');
        const response=await state.client.rpc('she_delete_completed_education',{
          p_event_id:id,p_expected_updated_at:expected,p_confirm_delete:true
        });
        if(response.error)throw response.error;
        if(response.data?.status!=='ok'||response.data.event_id!==id)
          throw new Error('삭제 결과를 확인할 수 없습니다. 새로고침 후 확인하세요.');
        if(!state.authorized||state.user?.id!==actor)return;
        if(state.dirty||state.revision!==revision){
          state.savePaused=true;state.remoteChanged=true;
          updateStatus('saveStatus','교육 삭제 완료 · 미저장 변경사항 별도 확인 필요','error');
          return alert('완료 교육은 삭제됐지만 다른 미저장 변경사항이 있습니다. 현재 작성 내용을 보존한 뒤 새로고침하세요.');
        }
        if(state.editingId===id)closeEventModal();
        // The server is authoritative; never update the local version speculatively.
        const refreshed=await fetchSchedule(true);
        if(!refreshed||state.events.some(x=>x.id===id)){
          state.savePaused=true;
          updateStatus('saveStatus','교육 삭제 완료 · 최신 일정 재조회 필요','error');
          return alert('삭제는 완료됐습니다. 최신 일정을 다시 확인하기 위해 페이지를 새로고침하세요.');
        }
        notify(iris?'홍채등록 일정 삭제 완료 · 물산입사일 및 보건 이력 유지':'완료 교육 삭제 완료 · 연명부 교육 이수시간 유지');
      } catch(error){
        alert('완료 교육 삭제 실패 또는 결과 미확인: '+(error.message||String(error)));
      } finally {state.pendingCompletedDelete=false;state.saving=false;}
    }
    async function deleteEvent() {
      if(!requireEditEducation()||!state.editingId)return;
      const e=state.events.find(x=>x.id===state.editingId);
      if(!e)return;
      if(e.status==='completed')return deleteCompletedEvent(e.id);
      if(state.reports.some(r=>r.eventIds.includes(e.id)))return alert('결과 보고서에 연결된 일정은 삭제할 수 없습니다.');
      if(!confirm(`'${e.title}' 교육을 삭제하시겠습니까?`))return;
      state.events=state.events.filter(x=>x.id!==e.id);markDirty();closeEventModal();renderEverything();await saveSchedule(true);
    }
    function openConfirm(id) {
      if(!requireEditEducation())return;
      const e=state.events.find(x=>x.id===id);
      if(!e||!pastEducationEnd(e))return alert('종료시각이 지난 미확정 교육만 완료 확정할 수 있습니다.');
      if(state.dirty||state.savePaused)return alert('미저장 일정이 있습니다. 서버 저장 상태를 확인한 후 확정하세요.');
      if(!state.rosterReady)return alert('연명부 조회에 실패했습니다. 연명부를 새로고침하세요.');
      if(!e.courseKey && !isRegularDateLinked(e) && !confirm('연명부 연계 항목이 없습니다. 완료 확정해도 연명부 교육시간은 반영되지 않습니다. 계속하시겠습니까?'))return;
      $('commitConfirmBtn').textContent=e.courseKey==='eduMsds'?'✓ 교육완료 확정 (연명부 미연동)':'✓ 교육완료 확정 및 연명부 반영';
      state.confirmId=id;state.confirmDraft=new Map();state.confirmDetails=new Map();state.confirmPage=0;
      $('confirmTitle').textContent=`교육완료 확정 · ${e.title}`;
      $('confirmSummary').textContent=`${e.date} · ${e.hours}h · ${COURSE_LABELS[e.courseKey]||(isRegularDateLinked(e)?'정기교육':'연명부 연계 없음')}`;
      for(const key of e.attendeeKeys) {
        const w=state.workerIndex.get(key);
        state.confirmDraft.set(key,!w||!workerEligible(w,e.courseKey)?'absent':e.attendeeOutcomes?.[key]||'attended');
      }
      renderConfirmAttendees();
      $('confirmModal').hidden=false;
    }
    function renderConfirmAttendees() {
      const e=state.events.find(x=>x.id===state.confirmId);
      if(!e)return;
      const keys=e.attendeeKeys, perPage=80;
      const pages=Math.max(1,Math.ceil(keys.length/perPage));
      state.confirmPage=Math.max(0,Math.min(pages-1,state.confirmPage||0));
      const start=state.confirmPage*perPage;
      const root=$('confirmAttendees'),table=el('table','batch-report-table');
      const head=el('thead'),tr=el('tr');
      ['근로자','현재 교육값','참석 상태','실제 시간(h)','사유','비고(선택)'].forEach(x=>tr.append(el('th','',x)));
      head.append(tr);table.append(head);
      const body=el('tbody');
      for(const key of keys.slice(start,start+perPage)) {
        const w=state.workerIndex.get(key),r=el('tr');
        r.append(el('td','',w?`${w.name} (${w.workerNo||key})`:key));
        r.append(el('td','',w?(e.courseKey==='eduMsds'?'연명부 미연동':(w[e.courseKey||(isRegularDateLinked(e)?'eduRegular':'')]||'미이수')):'연명부 일치 없음'));
        const td=el('td'),select=el('select');select.dataset.key=key;select.dataset.confirmField='status';
        for(const [v,label] of Object.entries(ATTENDANCE)){const opt=new Option(label,v);if(v==='partial'&&e.hours<=.5)opt.disabled=true;select.add(opt);}
        select.value=state.confirmDraft.get(key)||'absent';
        td.append(select);r.append(td);
        const hour=el('input');hour.type='number';hour.min='.5';hour.step='.5';hour.max=String(Math.max(.5,Math.ceil(e.hours*2-1)/2));hour.style.width='75px';hour.dataset.key=key;hour.dataset.confirmField='hours';hour.setAttribute('aria-label','실제 참석시간');
        const reason=el('select');reason.dataset.key=key;reason.dataset.confirmField='reason';reason.setAttribute('aria-label','참석 예외 사유');
        reason.add(new Option('사유 선택',''));for(const [v,t] of Object.entries(ATTENDANCE_REASONS))reason.add(new Option(t,v));
        const memo=el('input');memo.type='text';memo.maxLength=250;memo.placeholder='진단명 등 상세 건강정보 제외';memo.dataset.key=key;memo.dataset.confirmField='note';memo.setAttribute('aria-label','추가 비고');
        for(const control of [hour,reason,memo]){const c=el('td');c.append(control);r.append(c);}
        updateConfirmRow(r,e,key);body.append(r);
      }
      table.append(body);
      const pager=el('div','page-toolbar'),count=el('span','',`전체 ${keys.length}명 · ${state.confirmPage+1}/${pages} 페이지 · ${start+1}~${Math.min(keys.length,start+perPage)}명 표시`);
      const prev=el('button','btn btn-outline btn-sm','← 이전'),next=el('button','btn btn-outline btn-sm','다음 →');
      prev.type=next.type='button';prev.disabled=state.confirmPage<=0;next.disabled=state.confirmPage>=pages-1;
      prev.addEventListener('click',()=>{state.confirmPage--;renderConfirmAttendees();});
      next.addEventListener('click',()=>{state.confirmPage++;renderConfirmAttendees();});
      pager.append(count,prev,next);
      root.replaceChildren(table,pager);updateConfirmSummary(e);
    }
    function confirmDetail(key,e){
      if(!state.confirmDetails.has(key))state.confirmDetails.set(key,{hours:Math.max(.5,Math.min(1,Math.ceil(e.hours*2-1)/2)),reason:'',note:''});
      return state.confirmDetails.get(key);
    }
    function updateConfirmRow(row,e,key){
      const status=state.confirmDraft.get(key),d=confirmDetail(key,e);
      const h=row.querySelector('[data-confirm-field="hours"]'),reason=row.querySelector('[data-confirm-field="reason"]'),memo=row.querySelector('[data-confirm-field="note"]');
      if(!h||!reason||!memo)return;
      h.disabled=status!=='partial';h.value=status==='partial'?String(d.hours):status==='attended'?String(e.hours):'0';
      reason.disabled=memo.disabled=status==='attended';reason.value=status==='attended'?'':d.reason;memo.value=status==='attended'?'':d.note;
    }
    function updateConfirmSummary(e){
      let full=0,partial=0,excluded=0,actual=0;
      for(const [key,st] of state.confirmDraft){
        if(st==='attended'){full++;actual+=e.hours;}
        else if(st==='partial'){partial++;const h=Number(state.confirmDetails.get(key)?.hours);if(Number.isFinite(h)&&h>0&&h<e.hours)actual+=h;}
        else excluded++;
      }
      $('confirmSummary').textContent=`${e.date} · 예정 ${e.hours}h | 정상 ${full}명 · 부분 ${partial}명 · 미참석 등 ${excluded}명 · 실제 반영 ${Number(actual.toFixed(3))}인시`;
    }
    function closeConfirm() {
      if(state.pendingConfirm)return;
      $('confirmModal').hidden=true;state.confirmId=null;
      // The existing open path always initializes fresh drafts. Release only after explicit close or success.
      state.confirmDraft.clear();state.confirmDetails.clear();$('confirmAttendees').replaceChildren();
    }
    async function commitConfirm() {
      if(state.pendingConfirm || !requireEditEducation())return;
      if(state.confirmRefreshRequired)return alert('이전 확정 결과의 최신 일정 조회가 필요합니다. 새로고침 후 진행하세요.');
      const e=state.events.find(x=>x.id===state.confirmId);
      if(!e||!pastEducationEnd(e))return alert('교육 상태가 변경됐습니다. 다시 조회하세요.');
      if(state.dirty)return alert('저장되지 않은 변경사항이 있습니다. 먼저 저장하세요.');
      const outcomes=Object.fromEntries(state.confirmDraft);
      const validation=[],details={},actualHours={};
      for(const [key,status] of Object.entries(outcomes)){
        const person=state.workerIndex.get(key),label=person?.name||key;
        if(status!=='attended'){
          const d=confirmDetail(key,e),h=status==='partial'?Number(d.hours):0;
          if(!ATTENDANCE_REASONS[d.reason])validation.push(`${label}: 참석 예외 사유 선택 필요`);
          if(status==='partial'&&(!Number.isFinite(h)||h<=0||h>=e.hours||h*2%1!==0))validation.push(`${label}: 예정시간 미만의 실제 시간을 0.5h 단위로 입력`);
          details[key]={reason:d.reason,note:String(d.note||'').trim(),hours:h};actualHours[key]=h;
        }else actualHours[key]=e.hours;
        if(!['attended','partial'].includes(status))continue;
        const w=state.workerIndex.get(key);
        if(!w)validation.push(`${key}: 연명부에서 확인 불가`);
        else if(!workerEligible(w,e.courseKey))validation.push(`${w.name}: 교육대상자가 아닙니다.`);
        else if(!/^(worker:|uid:)/.test(key))validation.push(`${w.name}: 안정적인 고유번호 없음`);
      }
      if(validation.length)return alert(`교육완료 확정 불가 (${validation.length}명)\n${validation.slice(0,12).join('\n')}\n근로번호/대상자 구분을 확인하세요.`);
      if(!showHourWarnings({...e,attendeeOutcomes:outcomes,attendeeActualHours:actualHours},true))return;
      if(!confirm(`${e.title}\n정상 참석 ${Object.values(outcomes).filter(v=>v==='attended').length}명 / 부분 이수 ${Object.values(outcomes).filter(v=>v==='partial').length}명\n${e.courseKey==='eduMsds'?'연명부 반영 없이 교육완료를 확정하겠습니까?':isRegularDateLinked(e)?(e.courseKey&&e.courseKey!=='eduRegular'?'정상 참석자의 정기교육 날짜 및 기존 연계 교육시간을 반영하겠습니까?':'정상 참석자의 최신 정기교육 날짜를 반영하겠습니까?'):'개인별 실제 교육시간을 누적하겠습니까?'}\n확정 후에는 직접 수정·삭제할 수 없습니다.`))return;
      state.pendingConfirm=true;$('commitConfirmBtn').disabled=true;
      try{
        if(!(await verifyAccess(true)))throw Error('권한 확인 실패');
        // 교육일정 + 연명부 저장을 PostgreSQL 트랜잭션 1회로 처리. 동일 일정 중복 확정 방지.
        const hasExceptions=Object.keys(details).length>0;
        const args={p_event_id:e.id,p_expected_updated_at:state.scheduleTimestamp,p_attendance:outcomes};
        if(hasExceptions)args.p_details=details;
        const response=await state.client.rpc(scoped||hasExceptions?'she_confirm_education_details':'she_confirm_education_v2',scoped?{...args,p_details:details}:args);
        if(response.error)throw response.error;
        state.confirmRefreshRequired=e.id;
        state.lastScheduleFetch=0;state.lastRosterFetch=0;
        const [scheduleOk,rosterOk]=await Promise.all([fetchSchedule(true),fetchRoster(true)]);
        state.pendingConfirm=false;$('commitConfirmBtn').disabled=false;closeConfirm();
        if(!state.authorized)return;
        if(!scheduleOk||!rosterOk||state.confirmRefreshRequired)return alert('서버 교육완료 확정은 성공했습니다. 일부 화면 갱신에 실패했습니다. 최신 자료를 새로고침하세요. 다시 확정하지 마세요.');
        notify(e.courseKey==='eduMsds'?'✓ MSDS 교육완료 확정 · 연명부 미연동':isRegularDateLinked(e)?'✓ 교육완료 확정 및 최신 정기교육 날짜 반영 완료':'✓ 교육완료 확정 및 연명부 누적 반영 완료');
      }catch(error){
        console.error('교육완료 확정 실패',error);
        alert(`교육완료 확정 실패: ${error.message||String(error)}\n서버의 SQL 기능 및 저장 권한을 확인하세요. 서버 반영 여부를 새로고침하여 확인해 주세요.`);
        state.pendingConfirm=false;$('commitConfirmBtn').disabled=false;
        await fetchSchedule(true); // 서버가 실제 완료됐는지 최종 확인
      }
    }
    function irisCanConfirm(e,day=todayString()) {
      return Boolean(e&&e.kind==='iris'&&e.status==='scheduled'&&['scheduled','ongoing'].includes(e.irisProgress)&&!e.confirmedAt&&strictDate(e.date)&&e.date<=day);
    }
    let irisConfirmDialog=null;
    function openIrisConfirm(id,readonly=false){
      if(!requireAccess())return;
      const event=state.events.find(e=>e.id===id&&e.kind==='iris');
      if(!event)return alert('홍채등록 일정이 없습니다.');
      const viewOnly=readonly||event.status==='completed';
      if(!viewOnly&&(!requireEditEducation()||!irisCanConfirm(event)))return;
      if(!viewOnly&&(state.dirty||state.saving||state.savePaused||state.pendingConfirm))return alert('일정 저장 상태를 확인한 후 완료 확정하세요.');
      if(!state.rosterReady)return alert('연명부를 먼저 불러와 주세요.');
      if(irisConfirmDialog?.open)return;
      const dialog=document.createElement('dialog');
      dialog.style.cssText='width:min(860px,calc(100% - 24px));max-height:85vh;box-sizing:border-box;overflow:auto;border:1px solid #cbd5e1;border-radius:14px;background:#fff;color:#17233b;padding:20px;font:inherit;z-index:10000';
      dialog.setAttribute('aria-label',viewOnly?'홍채등록 완료 이력':'홍채등록 완료 확정');
      irisConfirmDialog=dialog;
      const add=(parent,tag,text,cls='')=>{const n=el(tag,cls,text);parent.append(n);return n;};
      const btn=(parent,text,action,cls='btn btn-outline btn-sm')=>{const b=add(parent,'button',text,cls);b.type='button';b.addEventListener('click',action);return b;};
      add(dialog,'h2',viewOnly?'홍채등록 완료 이력':'홍채등록 완료 확정');
      add(dialog,'p',event.date+' · 대상 '+event.attendeeKeys.length+'명');
      if(viewOnly&&!event.confirmedAt)add(dialog,'p','이전 방식으로 완료 처리된 일정입니다. 연명부 자동 반영 이력은 없습니다.');
      if(!viewOnly)add(dialog,'p','등록 완료는 일정 날짜를 물산입사일에 입력합니다. 취소를 선택하면 미참석 또는 혈압취소를 선택해야 합니다. 기존 입사일은 덮어쓰지 않습니다.');
      const values=new Map(),controls=new Map();
      const summary=add(dialog,'p','','field-hint');
      const toolbar=add(dialog,'div','');
      toolbar.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:8px 0';
      const list=add(dialog,'div','');
      list.style.cssText='max-height:52vh;overflow:auto';
      let busy=false;
      const refresh=()=>{
        const counts={done:0,absent:0,bp:0,unset:0};
        for(const v of values.values())counts[v]===undefined?counts.unset++:counts[v]++;
        summary.textContent='등록 완료 '+counts.done+'명 · 미참석 '+counts.absent+'명 · 혈압취소 '+counts.bp+'명 · 미선택 '+counts.unset+'명';
        if(commit)commit.disabled=busy||counts.unset>0||!values.size;
      };
      let commit=null;
      if(!viewOnly)btn(toolbar,'전체 등록 완료로 선택',()=>{
        for(const [key,c] of controls){if(c.doneAllowed){c.status.value='done';c.reason.value='';c.reason.hidden=true;values.set(key,'done');}}
        refresh();
      });
      for(const key of event.attendeeKeys){
        const worker=state.workerIndex.get(key);
        const row=add(list,'div','');row.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:8px;border-bottom:1px solid #dbe3ee;padding:10px 0';
        const name=add(row,'strong',worker?worker.name+' / '+(worker.workerNo||'번호 없음')+' / '+(worker.company||''):'연명부 미일치 대상');
        name.style.flex='1 1 200px';
        if(viewOnly){
          const value=event.attendeeOutcomes?.[key];
          add(row,'span',value==='attended'?'등록 완료':value==='absent'?'미참석':value==='cancelled'?'취소':'확정 이력 없음');continue;
        }
        const doneAllowed=Boolean(worker&&(worker.irisEligible===true||String(worker.samsungStartDate||'').trim())&&!String(worker.resignDate||'').trim()&&rosterComplete(worker));
        const bpAllowed=Boolean(worker&&!String(worker.resignDate||'').trim()&&!String(worker.samsungStartDate||'').trim()&&rosterComplete(worker));
        const status=add(row,'select','');status.setAttribute('aria-label','등록 결과');
        status.add(new Option('결과 선택',''));status.add(new Option('등록 완료','done'));status.add(new Option('취소','cancel'));status.options[1].disabled=!doneAllowed;
        const reason=add(row,'select','');reason.setAttribute('aria-label','취소 사유');reason.add(new Option('취소 사유 선택',''));reason.add(new Option('미참석','absent'));reason.add(new Option('혈압취소','bp'));reason.options[2].disabled=!bpAllowed;reason.hidden=true;
        values.set(key,'');controls.set(key,{status,reason,doneAllowed});
        status.addEventListener('change',()=>{reason.value='';reason.hidden=status.value!=='cancel';values.set(key,status.value==='done'?'done':'');refresh();});
        reason.addEventListener('change',()=>{values.set(key,status.value==='cancel'?reason.value:'');refresh();});
      }
      const actions=add(dialog,'div','');actions.style.cssText='display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px';
      btn(actions,'닫기',()=>{if(!busy)dialog.close();});
      if(viewOnly&&canDeleteCompletedEducation(event))btn(actions,'일정 삭제',async()=>{if(busy)return;await deleteCompletedEvent(event.id);if(!state.events.some(e=>e.id===event.id)&&dialog.open)dialog.close();},'btn btn-danger');
      if(!viewOnly){
        commit=btn(actions,'홍채등록 완료 확정',async()=>{
          if(busy||!requireEditEducation()||state.dirty||state.saving||state.savePaused||state.pendingConfirm)return;
          if(state.confirmRefreshRequired)return alert('이전 확정 결과의 최신 일정 조회가 필요합니다. 새로고침 후 진행하세요.');
          const outcomes=Object.fromEntries(values);
          if(!values.size||[...values.values()].some(v=>!['done','absent','bp'].includes(v)))return alert('모든 인원의 결과와 취소 사유를 선택하세요.');
          if(!confirm('홍채등록 결과를 확정하고 연명부 및 보건관리 대상에 반영하시겠습니까?'))return;
          busy=true;state.pendingConfirm=true;refresh();
          try{
            if(!(await verifyAccess(true)))throw Error('권한 확인 실패');
            const result=await state.client.rpc('she_confirm_iris',{p_event_id:event.id,p_expected_updated_at:state.scheduleTimestamp,p_outcomes:outcomes});
            if(result.error||result.data?.status!=='completed')throw result.error||Error('확정 결과 미확인');
            const d=result.data;
            state.confirmRefreshRequired=event.id;
            state.lastScheduleFetch=0;state.lastRosterFetch=0;
            const [scheduleOk,rosterOk]=await Promise.all([fetchSchedule(true),fetchRoster(true)]);
            busy=false;state.pendingConfirm=false;dialog.close();
            if(!state.authorized)return;
            if(!scheduleOk||!rosterOk||state.confirmRefreshRequired)return alert('서버 홍채등록 확정은 성공했습니다. 일부 화면 갱신에 실패했습니다. 최신 자료를 새로고침하세요. 다시 확정하지 마세요.');
            alert('홍채등록 완료 확정\\n물산입사일 입력 '+d.added+'명 · 기존 입사일 유지 '+d.preserved+'명\\n미참석 '+d.absent+'명 · 보건관리 반영 '+d.bp+'명');
          }catch(error){alert('홍채등록 확정 실패: '+(error.message||String(error)));busy=false;state.pendingConfirm=false;refresh();await fetchSchedule(true);}
        },'btn btn-green');
        refresh();
      }
      dialog.addEventListener('cancel',ev=>{if(busy)ev.preventDefault();});
      dialog.addEventListener('close',()=>{dialog.remove();irisConfirmDialog=null;},{once:true});
      document.body.append(dialog);dialog.showModal();
    }
    function irisWeekdayUpdate() { const date=strictDate($('irisDate').value);$('irisWeekday').value=date?['일요일','월요일','화요일','수요일','목요일','금요일','토요일'][date.getDay()]:''; }
    function openIris(id=null,initialDate=todayString()) {
      if(scoped&&scoped!=='education_iris')return;
      if(!requireAccess())return;
      const original=id?state.events.find(e=>e.id===id&&e.kind==='iris'):null;
      if(!canEditEducation()&&!original)return notify('홍채 일정 등록은 수정 권한이 필요합니다.');
      if(id&&!original)return notify('홍채등록 일정을 찾을 수 없습니다.');
      if(original?.status==='completed'){openIrisConfirm(original.id,true);return;}
      state.irisId=original?.id||null;
      state.irisDraft=new Set(original?.attendeeKeys||[]);
      $('irisModalTitle').textContent=original?'홍채등록 일정 수정':'홍채등록 일정 등록';
      $('irisDate').value=original?.date||initialDate;
      $('irisProgress').value=irisScheduleProgressLabel(original);
      $('irisGuide').value=original?.irisGuide||'';
      $('irisNotes').value=original?.notes||'';
      $('irisSearch').value='';$('deleteIrisBtn').hidden=!original||!canEditEducation();
      const readonly=!canEditEducation();
      [...$('irisForm').querySelectorAll('input,select,textarea')].forEach(field=>{field.disabled=readonly;});
      $('irisForm').querySelector('[type="submit"]').hidden=readonly;
      irisWeekdayUpdate();renderIrisAttendees();$('irisModal').hidden=false;
    }
    function closeIris() {
      $('irisModal').hidden=true;state.irisId=null;
      [...$('irisForm').querySelectorAll('input,select,textarea')].forEach(field=>{field.disabled=false;});
    }
    function renderIrisAttendees() {
      const root=$('irisAttendees'),search=$('irisSearch').value.trim().toLocaleLowerCase('ko');
      const {count,visible}=participantWindow(state.workerSearch,state.irisDraft,search,w=>workerEligible(w,'','iris'));
      const frag=document.createDocumentFragment();
      for(const {worker:w} of visible) {
        const label=el('label','participant-row'),cb=document.createElement('input');
        cb.type='checkbox';cb.disabled=!canEditEducation();cb.dataset.key=w.__key;cb.checked=state.irisDraft.has(w.__key);
        label.append(cb,el('span','meta',`${w.name} | ${w.company||'업체 미입력'} | ${w.workerNo||'번호 없음'} | 필수 5종 ${rosterComplete(w)?'완료':'미완료'}`));
        frag.append(label);
      }
      if(!count)frag.append(el('div','participant-list-hint','홍채등록 가능 대상자가 없습니다.'));
      root.replaceChildren(frag);
      updateIrisSelectionSummary();
      $('irisHint').textContent=`홍채등록 가능 ${count}명 · ${visible.length}명 표시 · 검색어가 없으면 선택 인원 최상단 표시`;
    }
    function updateIrisSelectionSummary() {
      let valid=0,completed=0;
      for(const key of state.irisDraft){
        const worker=state.workerIndex.get(key);
        if(!workerEligible(worker,'','iris'))continue;
        valid++;
        if(rosterComplete(worker))completed++;
      }
      $('irisSelectedCount').textContent=`대상 ${valid}명 · 5종 완료 ${completed}명`;
    }
    async function submitIris(e) {
      e.preventDefault();if($('irisModal').hidden||!requireEditEducation())return;
      const date=$('irisDate').value;
      if(!strictDate(date))return alert('홍채등록 날짜를 입력하세요.');
      const original=state.events.find(x=>x.id===state.irisId);
      const attendees=[...state.irisDraft].filter(key=>state.workerIndex.has(key)&&workerEligible(state.workerIndex.get(key),'','iris'));
      const progress=irisScheduleProgress(original);
      if(original?.status==='completed'||!['scheduled','ongoing','cancelled'].includes(progress))return alert('완료 확정은 전용 버튼에서 진행하세요.');
      const item=normalizeEvent({
        ...(original||{}),id:original?.id||makeId(),kind:'iris',title:'홍채등록',date,
        irisProgress:progress,status:progress==='completed'?'completed':progress==='cancelled'?'cancelled':'scheduled',
        location:original?.location||'',irisGuide:$('irisGuide').value.trim(),
        attendeeKeys:attendees,notes:$('irisNotes').value.trim(),courseKey:'',guests:[],startTime:'09:00',endTime:'13:00',hours:0
      });
      if(original)state.events=state.events.map(x=>x.id===original.id?item:x);else state.events.push(item);
      state.events.sort(compareEvents);markDirty();closeIris();renderEverything();await saveSchedule(true);
    }
    async function deleteIris() {
      if(!requireEditEducation()||!state.irisId)return;
      const item=state.events.find(x=>x.id===state.irisId);
      if(!item||item.status==='completed'||!confirm(`'${item.title}' 홍채등록 일정을 삭제하시겠습니까?`))return;
      state.events=state.events.filter(x=>x.id!==item.id);markDirty();closeIris();renderEverything();await saveSchedule(true);
    }
    function validateEvent(e) {
      if(e.kind==='iris') {
        if(!strictDate(e.date))throw Error('홍채등록 날짜를 입력하세요.');
        if(!STATUS_IRIS[e.irisProgress])throw Error('홍채등록 진행상태가 올바르지 않습니다.');
        return true;
      }
      if(!e.title||e.title.length>150)throw Error('교육명을 1~150자로 입력하세요.');
      if(!strictDate(e.date))throw Error('교육 날짜가 올바르지 않습니다.');
      const a=timeMinutes(e.startTime),b=timeMinutes(e.endTime);
      if(a===null||b===null||b<=a)throw Error('종료 시각은 시작 시각보다 늦어야 합니다.');
      if(!(e.hours>=0.5&&e.hours<=24&&Number.isFinite(e.hours)))throw Error('교육시간은 0.5~24시간으로 입력하세요.');
      if(e.guests.length>100)throw Error('외부 수강자는 100명 이하로 입력하세요.');
      if(e.guests.some(n=>n.length>80))throw Error('외부 수강자 이름은 최대 80자입니다.');
      if(e.status==='completed'&&!e.confirmedAt)return true; // 기존 완료 레거시 데이터 보존
      if(e.status==='completed'&&!e.confirmedKeys)return true; // 서버 저장된 과거 이력 보존
      if(!['scheduled','cancelled','completed'].includes(e.status))throw Error('교육 진행상태가 올바르지 않습니다.');
      return true;
    }
    function renderBatchList() {
      if(scoped&&scoped!=='education_reports')return;
      const root=$('batchReportList');if(!root)return;
      const frag=document.createDocumentFragment();
      for(const report of state.reports) {
        const btn=el('button','batch-card');btn.type='button';
        btn.append(el('strong','',report.title),el('span','',`완료 교육 ${report.eventIds.length}건 · 최근 수정: ${report.updatedAt?report.updatedAt.slice(0,10):'없음'}`));
        btn.addEventListener('click',()=>openBatch(report.id));frag.append(btn);
      }
      if(!state.reports.length)frag.append(el('div','empty-state','등록된 교육 결과 보고서가 없습니다. [+ 보고서 작성]을 이용하세요.'));
      root.replaceChildren(frag);
    }
    function openBatch(id=null) {
      if(scoped&&scoped!=='education_reports')return;
      if(!requireAccess())return;
      if(!canEditEducation()&&!id)return notify('보고서 작성은 수정 권한이 필요합니다.');
      const report=id?state.reports.find(r=>r.id===id):null;
      if(id&&!report)return notify('교육 보고서를 찾을 수 없습니다.');
      state.reportEditingId=report?.id||null;state.reportDraftIds=new Set(report?.eventIds||[]);
      state.reportDraftNotes=JSON.parse(JSON.stringify(report?.notes||{}));state.batchPage=0;
      state.batchColumnPage=0;state.batchBaseCache=null;
      $('batchModalTitle').textContent=report?'교육 결과 보고서 조회·수정':'교육 결과 보고서 작성';
      $('batchTitle').value=report?.title||'';$('batchMemo').value=report?.memo||'';
      $('batchWorkerSearch').value='';$('deleteBatchBtn').hidden=!report||!canEditEducation();
      $('saveBatchBtn').hidden=!canEditEducation();
      $('batchTitle').readOnly=!canEditEducation();
      $('batchMemo').readOnly=!canEditEducation();
      $('batchModal').hidden=false;renderBatchOptions();renderBatchMatrix();
    }
    function closeBatch() {
      $('batchModal').hidden=true;state.reportEditingId=null;state.batchBaseCache=null;
      clearTimeout(state.batchTimer);state.batchTimer=null;
      $('batchMatrix').replaceChildren();
    }
    function renderBatchOptions() {
      const root=$('batchEventOptions'),frag=document.createDocumentFragment();
      const completed=state.events.filter(e=>e.kind==='education'&&e.status==='completed').sort((a,b)=>-compareEvents(a,b));
      for(const e of completed.slice(0,160)) {
        const row=el('label','participant-row'),cb=document.createElement('input');cb.type='checkbox';cb.disabled=!canEditEducation();cb.value=e.id;cb.checked=state.reportDraftIds.has(e.id);
        row.append(cb,el('span','meta',`${e.date} · ${e.title} · ${COURSE_LABELS[e.courseKey]||'교육항목 미지정'} ${e.hours}h · ${e.attendeeKeys.length}명`));frag.append(row);
      }
      if(!completed.length)frag.append(el('div','participant-list-hint','완료 확정된 교육 일정이 없습니다.'));
      root.replaceChildren(frag);
    }
    function reportEventAttendees(e) {
      if(e.confirmedKeys)return e.confirmedKeys;
      return e.attendeeKeys.filter(key=>e.attendeeOutcomes?.[key]===undefined||e.attendeeOutcomes?.[key]==='attended');
    }
    // V18: 차수별 교육 보고서의 변하지 않는 수강자·이수 집계를 한 번만 생성합니다.
    // 표시되는 근로자는 40명, 교육 열은 6개씩만 DOM에 출력하며 전체 통계·CSV는 모두 유지합니다.
    function reportMatrixBase() {
      const ids=[...state.reportDraftIds];
      const selected=ids.join('\u001f');
      let cache=state.batchBaseCache;
      if(cache && cache.selected===selected && cache.events===state.events
        && cache.workers===state.workerIndex && cache.notes===state.reportDraftNotes) return cache;
      const completed=new Map(state.events.filter(e=>e.kind==='education'&&e.status==='completed').map(e=>[e.id,e]));
      const events=ids.map(id=>completed.get(id)).filter(Boolean);
      const indexedEvents=events.map(e=>({e,attended:new Set(reportEventAttendees(e)),partial:new Set(e.attendeeKeys.filter(k=>partialHours(e,k)>0)),registered:new Set(e.attendeeKeys)}));
      const keys=new Set();
      for(const {e} of indexedEvents)for(const key of e.attendeeKeys)keys.add(key);
      for(const noteId of Object.keys(state.reportDraftNotes)) {
        const at=noteId.indexOf('::');if(at<0)continue;
        if(completed.has(noteId.slice(0,at))&&state.reportDraftIds.has(noteId.slice(0,at))){
          const key=noteId.slice(at+2);if(state.workerIndex.has(key))keys.add(key);
        }
      }
      const people=[...keys].map(key=>({key,worker:state.workerIndex.get(key)}))
        .sort((a,b)=>(a.worker?.name||a.key).localeCompare(b.worker?.name||b.key,'ko'));
      for(const p of people) p.searchText=[p.worker?.name,p.worker?.company,p.worker?.workerNo,p.key]
        .join(' ').toLocaleLowerCase('ko');
      let allDone=0;
      for(const p of people)if(indexedEvents.length && indexedEvents.every(({attended})=>attended.has(p.key)))allDone++;
      const partialCount=indexedEvents.reduce((sum,x)=>sum+x.partial.size,0);
      const attendedCount=indexedEvents.reduce((sum,x)=>sum+x.attended.size,0)+partialCount;
      cache={selected,events:state.events,workers:state.workerIndex,notes:state.reportDraftNotes,
        items:indexedEvents,people,allDone,attendedCount,partialCount};
      state.batchBaseCache=cache;
      return cache;
    }
    function renderBatchMatrix() {
      if($('batchModal').hidden)return;
      const base=reportMatrixBase(), indexedEvents=base.items;
      const search=$('batchWorkerSearch').value.trim().toLocaleLowerCase('ko');
      const matched=search?base.people.filter(x=>x.searchText.includes(search)):base.people;
      const maxPage=Math.max(0,Math.ceil(matched.length/40)-1);
      state.batchPage=Math.max(0,Math.min(state.batchPage,maxPage));
      const columnSize=6,maxColumnPage=Math.max(0,Math.ceil(indexedEvents.length/columnSize)-1);
      state.batchColumnPage=Math.max(0,Math.min(state.batchColumnPage,maxColumnPage));
      const colStart=state.batchColumnPage*columnSize;
      const visibleEvents=indexedEvents.slice(colStart,colStart+columnSize);
      $('batchSummary').textContent=`선택 교육 ${indexedEvents.length}건 · 중복 제외 수강인원 ${base.people.length}명 · 전체 교육 이수 ${base.allDone}명 · 개별 참석 ${base.attendedCount}건 (부분 ${base.partialCount}건). ※ 특이사항 상태는 연명부의 확정 이력을 임의로 수정하지 않습니다.`;
      const root=$('batchMatrix');root.replaceChildren();
      if(!indexedEvents.length){root.append(el('div','empty-state','완료된 교육 일정을 하나 이상 선택하세요.'));return;}
      if(indexedEvents.length>columnSize){
        const coursePager=el('div','page-toolbar');
        const info=el('span','',`교육 항목 ${colStart+1}~${Math.min(colStart+columnSize,indexedEvents.length)} / ${indexedEvents.length}건 표시 (전체 통계·다운로드에는 모두 포함)`);
        const back=el('button','btn btn-outline btn-sm','← 이전 교육'),next=el('button','btn btn-outline btn-sm','다음 교육 →');
        back.type=next.type='button';back.disabled=state.batchColumnPage===0;next.disabled=state.batchColumnPage>=maxColumnPage;
        back.addEventListener('click',()=>{state.batchColumnPage--;renderBatchMatrix();});
        next.addEventListener('click',()=>{state.batchColumnPage++;renderBatchMatrix();});
        coursePager.append(info,back,next);root.append(coursePager);
      }
      const table=el('table','batch-report-table');const head=el('thead'),h=el('tr');
      h.append(el('th','','근로자 / 업체'));
      for(const {e} of visibleEvents)h.append(el('th','',`${e.title} (${e.hours}h)\n${e.date}`));
      head.append(h);table.append(head);const body=el('tbody');
      for(const {key,worker:w} of matched.slice(state.batchPage*40,(state.batchPage+1)*40)) {
        const tr=el('tr');tr.append(el('td','',`${w?.name||key} / ${w?.company||'-'} / ${w?.workerNo||''}`));
        for(const {e,attended:attendedSet,registered:registeredSet} of visibleEvents) {
          const td=el('td'),attended=attendedSet.has(key),registered=registeredSet.has(key),noteId=`${e.id}::${key}`;
          const note=state.reportDraftNotes[noteId]||{},part=partialHours(e,key),label=el('div','',attended?`✓ 이수 확정 (${e.hours}h)`:part?`부분 이수 ${part}h`:registered?`· ${ATTENDANCE[e.attendeeOutcomes?.[key]]||'미참석'} (확정 제외)`:'— 해당 교육 미등록');
          label.style.color=attended?'#15803d':part?'#b45309':'#475569';td.append(label);
          const reason=attendanceReason(e,key);if(reason)td.append(el('small','field-hint',reason));
          if(!registered){
            const select=el('select');select.dataset.noteId=noteId;select.dataset.kind='status';
            for(const [v,t] of Object.entries(REPORT_NOT_JOINED))select.add(new Option(t,v));
            select.value=REPORT_NOT_JOINED[note.status]?note.status:'none';td.append(select);
          }
          const memo=el('input');memo.type='text';memo.maxLength=250;memo.placeholder='특이사항 / 업체 사유';memo.value=String(note.memo||'');memo.dataset.noteId=noteId;memo.dataset.kind='memo';td.append(memo);
          tr.append(td);
        }
        body.append(tr);
      }
      table.append(body);root.append(table);
      if(!canEditEducation())table.querySelectorAll('input,select,textarea').forEach(field=>{field.disabled=true;});
      const pager=el('div','page-toolbar');pager.append(el('span','',`${matched.length}명 · ${state.batchPage+1}/${maxPage+1} 페이지`));
      const prev=el('button','btn btn-outline btn-sm','← 이전'),next=el('button','btn btn-outline btn-sm','다음 →');
      prev.type=next.type='button';prev.disabled=state.batchPage===0;next.disabled=state.batchPage===maxPage;
      prev.addEventListener('click',()=>{state.batchPage--;renderBatchMatrix();});
      next.addEventListener('click',()=>{state.batchPage++;renderBatchMatrix();});pager.append(prev,next);root.append(pager);
    }
    function updateReportNote(element) {
      if(!canEditEducation())return;
      const id=element.dataset.noteId,kind=element.dataset.kind;
      if(!id || !kind)return;
      const current=state.reportDraftNotes[id]||{};
      const note={...current,[kind==='status'?'status':'memo']:element.value,
        updatedBy:state.user?.name||'',updatedAt:new Date().toISOString()};
      if(!note.memo && (!note.status||note.status==='none'))delete state.reportDraftNotes[id];
      else state.reportDraftNotes[id]=note;
    }
    async function saveBatch() {
      if(scoped&&scoped!=='education_reports')return;
      if(!requireEditEducation())return;
      const title=$('batchTitle').value.trim();if(!title)return alert('보고서명을 입력하세요.');
      const ids=[...state.reportDraftIds].filter(id=>state.events.some(e=>e.id===id&&e.kind==='education'&&e.status==='completed'));
      if(!ids.length)return alert('확정된 교육 일정을 하나 이상 선택하세요.');
      const original=state.reports.find(r=>r.id===state.reportEditingId);
      const now=new Date().toISOString();
      const entry={id:original?.id||makeId(),title,eventIds:ids,memo:$('batchMemo').value.trim(),
        notes:state.reportDraftNotes,updatedBy:state.user?.name||'',updatedAt:now,createdAt:original?.createdAt||now};
      if(original)state.reports=state.reports.map(r=>r.id===entry.id?entry:r);
      else state.reports.push(entry);
      markDirty();closeBatch();renderBatchList();await saveSchedule(true);
    }
    async function deleteBatch() {
      if(scoped&&scoped!=='education_reports')return;
      if(!requireEditEducation()||!state.reportEditingId)return;
      if(!confirm('교육 결과 보고서만 삭제합니다. 기존 교육·연명부 이수 기록은 보존됩니다. 계속하시겠습니까?'))return;
      state.reports=state.reports.filter(r=>r.id!==state.reportEditingId);markDirty();closeBatch();renderBatchList();await saveSchedule(true);
    }
    function csvDownload(name,rows) { if (window.SHEMobileExportGuard?.block("education_generic_csv")) return;
      const txt=rows.map(row=>row.map(csvSafe).join(',')).join('\r\n');
      const blob=new Blob(['\uFEFF'+txt],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2500);
    }
    // Editable PPTX report; browser-local export; existing mobile key retained.
    let batchPptxLibrary;
    function loadBatchPptx(){
      if(batchPptxLibrary)return batchPptxLibrary;
      batchPptxLibrary=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        const timeout=setTimeout(fail,20000);
        function fail(){clearTimeout(timeout);script.remove();reject(Error('PPTX 라이브러리 로딩 실패'));}
        script.src='https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.0/dist/pptxgen.bundle.js';
        script.integrity='sha384-aezAi+IwfTi7SxSZMDVM9nsNSAQHpFLeX0S6V7gMkhftjywM1QIGB02mS0zCOaul';
        script.crossOrigin='anonymous';script.async=true;
        script.onload=()=>{clearTimeout(timeout);const P=window.PptxGenJS||window.pptxgen;if(typeof P==='function')resolve(P);else fail();};
        script.onerror=fail;document.head.appendChild(script);
      }).catch(error=>{batchPptxLibrary=null;throw error;});
      return batchPptxLibrary;
    }
    function batchPptxModel(base,title,memo,notes){
      const clean=v=>String(v??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').trim();
      const cmp=new Intl.Collator('ko',{numeric:true}).compare;
      const people=new Map(base.people.map(p=>[p.key,p.worker]));
      const byEvent=new Map(base.items.map(x=>[x.e.id,new Set()]));
      for(const [id,n] of Object.entries(notes)){
        const at=id.indexOf('::');if(at<0)continue;
        const key=id.slice(at+2),set=byEvent.get(id.slice(0,at));
        if(set&&people.has(key)&&(clean(n?.memo)||(n?.status&&n.status!=='none')))set.add(key);
      }
      const targetKeys=new Set(),attendedKeys=new Set();
      const events=base.items.slice().sort((a,b)=>cmp(clean(a.e.date),clean(b.e.date))||cmp(clean(a.e.title),clean(b.e.title))).map(({e,attended,registered})=>{
        const targets=new Set([...registered,...attended]),keys=new Set([...targets,...byEvent.get(e.id)]),groups=new Map();
        for(const key of keys){
          const w=people.get(key),n=notes[e.id+'::'+key]||{};
          const company=clean(w?.company)||'업체 미확인',part=partialHours(e,key),normal=attended.has(key),actual=normal||part>0,isTarget=targets.has(key),outcome=e.attendeeOutcomes?.[key];
          const label=part?'부분 이수':normal?'참석':!isTarget?({postponed:'연기',cancelled:'취소',absent:'미수강'}[n.status]||'미등록'):outcome==='postponed'?'연기':outcome==='cancelled'?'취소':outcome==='attended'?'미확정':'미참석';
          const row={key,no:clean(w?.workerNo)||clean(key).replace(/^worker:/,'')||'미확인',company,name:clean(w?.name)||'미확인',label,actual,isTarget,partial:part>0,hours:part|| (normal?Number(e.hours):0),memo:[clean(attendanceReason(e,key)),clean(n.memo)].filter(Boolean).join(' / ')};
          if(isTarget)targetKeys.add(key);if(actual)attendedKeys.add(key);
          if(!groups.has(company))groups.set(company,[]);
          groups.get(company).push(row);
        }
        const companies=[...groups].sort((a,b)=>cmp(a[0],b[0])).map(([company,rows])=>{
          rows.sort((a,b)=>cmp(a.no,b.no)||cmp(a.name,b.name)||cmp(a.key,b.key));
          const target=rows.filter(x=>x.isTarget).length,actual=rows.filter(x=>x.actual).length;
          return {company,rows,target,actual,partial:rows.filter(x=>x.partial).length,other:target-actual,unregistered:rows.length-target};
        });
        const actual=companies.reduce((n,g)=>n+g.actual,0),partial=companies.reduce((n,g)=>n+g.partial,0);
        return {title:clean(e.title)||'교육명 미기재',date:clean(e.date),hours:Number(e.hours)||0,target:targets.size,actual,partial,other:targets.size-actual,companies,legacy:!Array.isArray(e.confirmedKeys)};
      });
      return {title:clean(title)||'교육 결과 보고서',memo:clean(memo),events,unique:targetKeys.size,uniqueAttended:attendedKeys.size,allDone:[...targetKeys].filter(key=>base.items.every(x=>x.attended.has(key))).length,attendedCount:events.reduce((n,e)=>n+e.actual,0),partialCount:events.reduce((n,e)=>n+e.partial,0),legacy:events.some(e=>e.legacy)};
    }
    function batchPptxBuild(Pptx,model){
      const pptx=new Pptx();pptx.layout='LAYOUT_WIDE';pptx.author='HANYANG ENG';pptx.subject='교육 결과 보고서';pptx.title=model.title;
      const X=.60,TW=12.13,navy='202960',ink='222222',gray='64748B',rule='CAD2E0',red='B42318',font='맑은 고딕';
      pptx.theme={headFontFace:font,bodyFontFace:font,lang:'ko-KR'};
      const logo='image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHQAAABAAQMAAADxv8HfAAAABlBMVEX///8gKWBke2stAAABS0lEQVR42q3SMW7bQBCF4Y8jQVIRwC6TSjqCjsCj+CbmUXwUlil9hARIkZLpaIPmpNglRSGpggxAcH8MOfNm9vEv0WROW87MHG/4kJmZ3crHzMwEARNs+APeb6zDuOEew4a/1WfhoX6zbajmd6Vh4kDY98zM+EI4Xcmi6anDecJzDjTZC5fdUvXgIrR6egOfPSJz4Jw9zzkuqzlnX04R7Bj0pbtdZvaOyTlzFntcwRNNkT7azWWpZb4DFBlxQtPhE3Rl/naePW72cS3lVj7VnS68p7HhWA711bDf8i0qd06Vx7t01aOtcv78/943Yv5r/RqzKPdY7TaJOkdpP4q7ex9E9YXqk6i+sfromJnZOxdLhmkrRxQzlngnlsWVdoIXNBO8Evxc8y2xGLnaOsi28o8632vlS+VfBd/W+S/g68rf4a3d3Ff6OPkf8RuEdoZI7S84qgAAAABJRU5ErkJggg==';
      const txt=(s,t,x,y,w,h,o={})=>s.addText(String(t??''),{x,y,w,h,fontFace:font,fontSize:13,color:ink,margin:0,fit:'shrink',valign:'middle',...o});
      const line=(s,y)=>s.addShape(pptx.ShapeType.line,{x:X,y,w:TW,h:0,line:{color:navy,width:.65}});
      const date=d=>String(d||'').replace(/-/g,'.');
      const dates=model.events.map(e=>e.date).filter(Boolean).sort();
      const period=dates.length?(date(dates[0])+(dates[0]!==dates[dates.length-1]?' — '+date(dates[dates.length-1]):'')):'일자 미기재';
      let page=0;
      function frame(title,when=period,sub=''){
        const s=pptx.addSlide();s.background={color:'FFFFFF'};page++;
        txt(s,when,X,.23,TW,.28,{align:'right',fontSize:13,bold:true,color:navy});
        line(s,.62);txt(s,title,X,.76,TW,.57,{align:'center',fontSize:26,bold:true,color:navy});
        if(sub)txt(s,sub,X,1.34,TW,.27,{align:'center',fontSize:13,color:gray});
        line(s,1.70);line(s,6.98);
        s.addImage({data:logo,x:X,y:7.06,w:.48,h:.265});
        txt(s,'HANYANG ENG',X+.54,7.06,3,.26,{fontFace:'Arial',fontSize:12,bold:true,color:navy});
        txt(s,String(page).padStart(2,'0'),12.23,7.06,.5,.25,{fontSize:11,color:gray,align:'right'});
        return s;
      }
      const section=(s,t,y)=>txt(s,t,X,y,TW,.27,{fontSize:15,bold:true,color:navy});
      const cell=(t,o={})=>({text:String(t??''),options:o});
      function table(s,heads,rows,y,widths,heights,fs=12){
        const header=heads.map(t=>cell(t,{fill:{color:'E9EDF5'},color:navy,bold:true,align:'center'}));
        s.addTable([header,...rows],{x:X,y,w:TW,colW:widths,rowH:[.30,...heights],fontFace:font,fontSize:fs,color:ink,margin:[1,3,1,3],valign:'middle',align:'center',border:{type:'solid',pt:.5,color:rule},fill:{color:'FFFFFF'},autoPage:false});
      }
      const number=n=>n.toLocaleString('ko-KR'),rate=(a,t)=>t?((a/t)*100).toFixed(1).replace(/\.0$/,'')+'%':'—';
      function lines(t,w,fs){
        const limit=Math.max(1,Math.floor((w*72-12)/fs));let count=0;
        for(const part of String(t??'').split(/\r?\n/)){
          let units=0;for(const ch of part)units+=(/[\u0000-\u00FF]/.test(ch)?0.58:1);
          count+=Math.max(1,Math.ceil(units/limit));
        }
        return count;
      }
      const hFor=(values,widths,fs=12,min=.245)=>Math.max(min,...values.map((v,i)=>lines(v,widths[i],fs)*(fs/72)*1.32+.07));
      function take(rows,heights,start,cap,max=20){
        let end=start,used=0;
        while(end<rows.length&&end-start<max&&(used+heights[end]<=cap||end===start)){used+=heights[end];end++;}
        return {end,rows:rows.slice(start,end),heights:heights.slice(start,end),used};
      }
      const ew=[3.30,1.60,.80,1.12,1.12,1.0,1.55,1.64],eh=['교육명','교육일자','시간','대상(명)','참석(명)','부분(명)','미참석 등(명)','참석률'];
      const evRows=model.events.map(e=>[cell(e.title,{align:'left'}),cell(date(e.date)),cell(e.hours+'h'),cell(number(e.target)),cell(number(e.actual)),cell(number(e.partial)),cell(number(e.other),{color:e.other?red:ink}),cell(rate(e.actual,e.target))]);
      const evH=evRows.map(r=>hFor(r.map(c=>c.text),ew,12,.29));
      const cw=[2.35,3.60,1.15,1.15,1.10,1.50,1.28],ch=['업체','교육명','대상(명)','참석(명)','부분(명)','미참석 등(명)','참석률'];
      const coRows=model.events.flatMap(e=>e.companies.map(g=>[cell(g.company,{align:'left'}),cell(e.title+' / '+date(e.date),{align:'left'}),cell(number(g.target)),cell(number(g.actual)),cell(number(g.partial)),cell(number(g.other),{color:g.other?red:ink}),cell(rate(g.actual,g.target))]));
      const coH=coRows.map(r=>hFor(r.map(c=>c.text),cw,11,.27));
      const first=frame('교육 결과 보고서',period,model.title);
      txt(first,'중복 제외 대상 '+number(model.unique)+'명  |  참석 실인원 '+number(model.uniqueAttended)+'명  |  전체 교육 이수 '+number(model.allDone)+'명  |  개별 참석 '+number(model.attendedCount)+'건 (부분 '+number(model.partialCount)+'건)',X,1.83,TW,.31,{fontSize:13,bold:true,color:navy});
      section(first,'1. 교육별 실시 결과',2.27);
      let ep=take(evRows,evH,0,1.30,4);
      if(ep.used>1.30)ep={end:0,rows:[],heights:[],used:0};
      table(first,eh,ep.rows,2.60,ew,ep.heights);
      const cy=2.60+.30+ep.used+.16;
      section(first,'2. 업체별 참석 현황',cy);
      let cp=take(coRows,coH,0,Math.max(0,5.84-(cy+.33+.30)),4);
      if(cp.rows.length&&cy+.33+.30+cp.used<=5.90)table(first,ch,cp.rows,cy+.33,cw,cp.heights,11);
      else{cp={end:0,rows:[],heights:[],used:0};txt(first,coRows.length?'업체별 현황은 다음 페이지에서 계속됩니다.':'등록된 업체 없음',X,cy+.32,TW,.25,{fontSize:11,color:gray});}
      txt(first,'3. 차수 메모 / 특이사항',X,6.00,TW,.24,{fontSize:13,bold:true,color:navy});
      const memo=model.memo||'미기재',memoFits=lines(memo,TW,12)<=2;
      txt(first,memoFits?memo:'차수 메모 전문은 별도 페이지에 표시됩니다.',X,6.28,TW,.37,{fontSize:12});
      txt(first,'※ 참석에는 부분 이수 포함. 미등록 주석 대상은 분모 제외.'+(model.legacy?' 일부 기존 완료 기록은 기존 보고서 기준 적용.':''),X,6.72,TW,.18,{fontSize:9,color:gray});
      for(let p=ep.end;p<evRows.length;){
        const s=frame('교육별 실시 결과 (계속)',period,model.title),part=take(evRows,evH,p,4.55,20);
        table(s,eh,part.rows,1.95,ew,part.heights);p=part.end;
      }
      for(let p=cp.end;p<coRows.length;){
        const s=frame('업체별 참석 현황 (계속)',period,model.title),part=take(coRows,coH,p,4.55,20);
        table(s,ch,part.rows,1.95,cw,part.heights,11);p=part.end;
      }
      if(!memoFits){
        const chars=Array.from(memo);
        for(let i=0;i<chars.length;i+=450){
          const s=frame('차수 메모 / 특이사항',period,model.title);
          txt(s,chars.slice(i,i+450).join(''),X,2.03,TW,4.62,{fontSize:15,valign:'top'});
        }
      }
      const dw=[.55,1.55,2.05,1.55,1.55,1.0,3.88],dh=['NO','근로번호','업체','이름','참석 여부','이수시간','비고'];
      for(const e of model.events){
        if(!e.companies.length){const s=frame('교육 참석자 명단',date(e.date)+' / '+e.hours+'h',e.title);txt(s,'등록된 근로자 없음',X,2.03,TW,.55,{color:gray});continue;}
        for(const g of e.companies){
          const rows=g.rows.map((r,i)=>[cell(i+1),cell(r.no),cell(r.company,{align:'left'}),cell(r.name),cell(r.label,{color:r.partial?'B45309':r.actual?ink:r.isTarget?red:gray,bold:r.partial||(!r.actual&&r.isTarget)}),cell(r.isTarget?r.hours+'h':'—'),cell(r.memo||'—',{align:'left'})]);
          const hs=rows.map(r=>hFor(r.map(c=>c.text),dw,12,.245));
          for(let p=0;p<rows.length;){
            const part=take(rows,hs,p,4.35,20);
            const s=frame('교육 참석자 명단',date(e.date)+' / '+e.hours+'h',e.title);
            txt(s,g.company,X,1.83,6.1,.38,{fontSize:18,bold:true,color:navy});
            txt(s,'대상 '+number(g.target)+'명 / 참석 '+number(g.actual)+'명 (부분 '+number(g.partial)+'명) / 미참석 등 '+number(g.other)+'명'+(g.unregistered?' / 미등록 주석 '+number(g.unregistered)+'명':''),X+6.12,1.87,TW-6.12,.29,{fontSize:12,align:'right'});
            table(s,dh,part.rows,2.25,dw,part.heights);p=part.end;
          }
        }
      }
      return pptx;
    }
    async function exportBatch(){
      if(window.SHEMobileExportGuard?.block("education_batch_csv")||!requireAccess())return;
      if(state.batchExportRunning)return;
      const button=$('exportBatchBtn');state.batchExportRunning=true;
      button.disabled=true;const before=button.textContent;button.textContent='PPTX 생성 중…';
      try{
        const base=reportMatrixBase();
        if(!base.items.length){notify('다운로드할 완료 교육을 선택하세요.');return;}
        const model=batchPptxModel(base,$('batchTitle').value,$('batchMemo').value,state.reportDraftNotes);
        const Pptx=await loadBatchPptx();
        if(!requireAccess()||window.SHEMobileExportGuard?.block("education_batch_csv"))return;
        const pptx=batchPptxBuild(Pptx,model);
        const fileName='교육결과_'+model.title.replace(/[\/:*?"<>|]/g,'_').slice(0,100)+'_'+todayString()+'.pptx';
        const blob=await pptx.write({outputType:'blob',compression:true});
        if(!requireAccess()||window.SHEMobileExportGuard?.block("education_batch_csv"))return;
        const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName;
        a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
      }catch(error){console.error('교육 PPTX 다운로드 실패:',error);notify('PPTX 생성에 실패했습니다. 네트워크 연결을 확인한 뒤 다시 시도하세요.');}
      finally{state.batchExportRunning=false;button.disabled=false;button.textContent=before;}
    }
    /* V16: 업로드 명단은 브라우저에서만 읽음. 신원 확인 후 선택 키만 반영. */
    function importClean(value) { return String(value??'').normalize('NFKC').replace(/[\s\u200B-\u200D\uFEFF]/g,'').toLowerCase(); }
    function importWorkerNumber(value) {
      const digits=String(value??'').trim().replace(/[^0-9]/g,'');
      return digits.length>=1&&digits.length<=8?digits.padStart(8,'0'):'';
    }
    function importBirth(value) {
      const raw=String(value??'').trim();
      const d=raw.replace(/[^0-9]/g,'');
      if(d.length===8&&(d.startsWith('19')||d.startsWith('20')))return d.slice(2);
      if(d.length===6)return d;
      return '';
    }
    function importCompany(value) {
      return importClean(value).replace(/(?:\(주\)|㈜|주식회사|\(유\)|유한회사)/g,'');
    }
    // V20: compare the 8 digits after 010, accepting OCR's common dropped-zero 10-digit form.
    function importPhone8(value) {
      const d=String(value??'').normalize('NFKC').replace(/\D/g,'');
      if(d.length===11&&d.startsWith('010'))return d.slice(3);
      if(d.length===10&&d.startsWith('10'))return d.slice(2);
      return d.length===8?d:'';
    }
    const IMPORT_COLUMNS=Object.freeze({
      workerNo:['근로번호','근로자번호','근로자id','사원번호','직원번호','근로id','workerid'],
      name:['성명','이름','근로자명','근로자성명','수강자명','대상자명','name'],
      birth:['생년월일','생일','출생일','생년월일6자리','birth','birthday','dob'],
      company:['업체명','업체','소속업체','협력업체','회사명','소속','company'],
      phone:['핸드폰번호','휴대폰번호','연락처','전화번호','휴대전화','모바일','mobile','phone']
    });
    function readImportHeaders(matrix) {
      const all=Object.fromEntries(Object.entries(IMPORT_COLUMNS).map(([k,a])=>[k,new Set(a.map(importClean))]));
      let best=null;
      for(let i=0;i<Math.min(matrix.length,20);i++) {
        const cells=matrix[i]||[],cols={};
        cells.forEach((cell,j)=>{
          const clean=importClean(cell);
          for(const [key,aliases] of Object.entries(all))if(cols[key]===undefined&&aliases.has(clean))cols[key]=j;
        });
        const score=Object.keys(cols).length;
        if((cols.workerNo!==undefined||cols.name!==undefined)&&(!best||score>best.score))best={index:i,cols,score};
      }
      if(!best)throw Error('성명 또는 근로번호 열 제목을 찾지 못했습니다. 첫 20행 안에 머리글이 있어야 합니다.');
      return best;
    }
    function importWorkerIndex() {
      if(state.importIndexRef===state.roster&&state.importIndexes)return state.importIndexes;
      const workers=(state.roster||[]).filter(w=>w&&typeof w==='object');
      const byNo=new Map(), byName=new Map(), byBirth=new Map(),byPhone=new Map(),byCompany=new Map();
      const add=(map,k,value)=>{if(!k)return;let list=map.get(k);if(!list){list=[];map.set(k,list);}list.push(value);};
      workers.forEach((w,i)=>{
        const entry={...w,__key:attendeeKey(w,i)};
        add(byNo,importWorkerNumber(w.workerNo),entry);
        add(byName,importClean(w.name),entry);
        add(byBirth,importBirth(w.birth),entry);
        add(byPhone,importPhone8(w.phone),entry);
        add(byCompany,importCompany(w.company),entry);
      });
      state.importIndexRef=state.roster;state.importIndexes={byNo,byName,byBirth,byPhone,byCompany};
      return state.importIndexes;
    }
    function matchImportRow(source,index) {
      const number=importWorkerNumber(source.workerNo),name=importClean(source.name);
      const birth=importBirth(source.birth),company=importCompany(source.company),phone=importPhone8(source.phone);
      if(source.phone&&!phone)return {reason:'휴대폰번호에서 010을 제외한 8자리 확인 불가'};
      if(!number&&!name&&!(birth&&phone))return {reason:'근로번호 또는 두 가지 이상의 신원정보가 필요'};
      const lookup=importWorkerIndex();
      let found=number?(lookup.byNo.get(number)||[]):[];
      if(number&&found.length>1)return {reason:'근로번호 중복: 연명부 확인 필요'};
      if(!found.length){
        // Worker number absent/not in roster: require >=2 independent matches.
        const matches=new Map();
        const vote=(indexMap,k)=>{if(!k)return;for(const w of indexMap.get(k)||[])matches.set(w.__key,{worker:w,count:(matches.get(w.__key)?.count||0)+1});};
        vote(lookup.byName,name);vote(lookup.byBirth,birth);vote(lookup.byPhone,phone);vote(lookup.byCompany,company);
        found=[...matches.values()].filter(x=>x.count>=2).map(x=>x.worker);
      }
      if(!found.length)return {reason:'연명부 일치 인원 없음'};
      if(found.length>1)return {reason:'동일 신원정보로 여러 근로자가 조회됨'};
      const w=found[0];
      if(number&&w.workerNo&&importWorkerNumber(w.workerNo)!==number)return {reason:'근로번호 불일치'};
      if(name&&w.name&&importClean(w.name)!==name)return {reason:'성명이 다름'};
      if(birth&&w.birth&&importBirth(w.birth)!==birth)return {reason:'생년월일 불일치'};
      if(phone&&w.phone&&importPhone8(w.phone)!==phone)return {reason:'휴대폰 뒷 8자리 불일치'};
      if(company&&w.company&&importCompany(w.company)!==company)return {reason:'업체명 불일치'};
      return {worker:w};
    }
    function resultContainer(kind) {return $(kind==='iris'?'irisExcelImportResult':'eduExcelImportResult');}
    function updateImportResult(kind,summary,issues=[]) {
      const result=resultContainer(kind);result.textContent=summary;result.classList.toggle('has-errors',issues.length>0);
      state.importResults[kind]=issues;
      $(kind==='iris'?'irisExcelErrorBtn':'eduExcelErrorBtn').hidden=!issues.length;
    }
    function importReportCsv(kind) { if (window.SHEMobileExportGuard?.block(kind==="iris"?"iris_match_csv":"education_match_csv")) return;
      const issues=state.importResults[kind]||[];
      if(!issues.length)return;
      csvDownload(`${kind==='iris'?'홍채':'교육'}_명단_매칭확인_${todayString()}.csv`,[
        ['엑셀 행','근로번호','성명','생년월일','업체명','휴대폰번호','확인 사유'],
        ...issues.map(x=>[x.row,x.workerNo,x.name,x.birth,x.company,x.phone,x.reason])
      ]);
    }
    async function applyAttendeeMatrix(matrix,kind) {
      if(!requireAccess())throw Error('명단을 수정할 권한이 없습니다.');
      if(!state.rosterReady)throw Error('연명부가 준비되지 않았습니다.');
        const {index,cols}=readImportHeaders(matrix);
        const draft=kind==='iris'?state.irisDraft:state.draftAttendees;
        const selected=new Set(),issues=[];let empty=0,duplicate=0,matched=0,excluded=0;
        for(let i=index+1;i<matrix.length;i++) {
          const arr=matrix[i];
          const source=Object.fromEntries(Object.entries(cols).map(([k,j])=>[k,String(arr?.[j]??'').trim()]));
          if(!Object.values(source).some(Boolean)){empty++;continue;}
          const result=matchImportRow(source,i+1);
          if(!result.worker)issues.push({row:i+1,...source,reason:result.reason});
          else {
            const w=result.worker;
            if(!workerEligible(w,kind==='iris'?'':$('eventCourse').value,kind)) {
              excluded++;issues.push({row:i+1,...source,reason:kind==='iris'?'물산입사일 기입 또는 퇴사 인원: 홍채 대상 제외':'퇴사 인원 또는 용접공: 해당 교육 대상 제외'});
            }else if(selected.has(w.__key)){
              duplicate++;issues.push({row:i+1,...source,reason:'엑셀 명단 내 동일 근로자 중복'});
            }else{
              selected.add(w.__key);matched++;
            }
          }
          if(i%300===0)await new Promise(resolve=>setTimeout(resolve,0));
        }
        for(const key of selected)draft.add(key);
        if(kind==='iris')renderIrisAttendees();else renderAttendeeOptions();
        const detail=issues.slice(0,12).map(x=>`${x.row}행 ${x.name||x.workerNo||'성명 미입력'}: ${x.reason}`).join('\n');
        updateImportResult(kind,`일치 ${matched}명 자동선택 · 확인필요 ${issues.length}건 (중복 ${duplicate}, 대상 제외 ${excluded}) · 현재 선택 총 ${draft.size}명${detail?'\n'+detail:''}${issues.length>12?'\n외 '+(issues.length-12)+'건은 CSV 다운로드에서 확인':''}`,issues);
      return resultContainer(kind).textContent;
    }
    // Parse large attendance files off the UI thread; preserve the exact SheetJS options.
    async function readAttendeeMatrix(buffer) {
      const fallback=()=>{
        const workbook=XLSX.read(buffer,{type:'array'});
        const sheet=workbook.Sheets?.[workbook.SheetNames?.[0]];
        if(!sheet)throw Error('첫 번째 시트를 읽을 수 없습니다.');
        return XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:false});
      };
      return window.EHSAdaptiveWorker?window.EHSAdaptiveWorker.parse("attendee",buffer,fallback):fallback();
    }
    async function runAttendeeImport(file,kind) {
      if(!file||!requireAccess())return;
      if(!state.rosterReady) return alert('연명부 조회가 완료된 후 업로드하세요.');
      if(state.importRunning)return alert('이전 명단 처리가 완료되지 않았습니다.');
      if(!/\.(xlsx|xls|csv)$/i.test(file.name))return alert('엑셀(.xlsx/.xls) 또는 CSV 파일만 업로드할 수 있습니다.');
      if(file.size>15*1024*1024)return alert('15MB 이하 명단 파일을 업로드해 주세요.');
      state.importRunning=true;
      const container=resultContainer(kind);container.classList.remove('has-errors');container.textContent='엑셀 명단 확인 중…';
      try{
        container.textContent='엑셀 도구 불러오는 중…';
        await window.EHSLibs.ensure('xlsx');
        container.textContent='엑셀 명단 확인 중…';
        const buffer=await file.arrayBuffer();
        if(!requireAccess())return;
        const matrix=await readAttendeeMatrix(buffer);
        await applyAttendeeMatrix(matrix,kind);
      }catch(error){
        console.error('엑셀 대상자 자동선택 오류:',error);
        updateImportResult(kind,`엑셀 명단 업로드 실패: ${error.message||String(error)}`);
        alert('명단 업로드 실패: '+(error.message||String(error)));
      }finally{state.importRunning=false;}
    }
    function initAttendeeImport(kind) {
      const prefix=kind==='iris'?'iris':'edu';
      const file=$(prefix+'ExcelImportFile');
      $(prefix+'ExcelImportBtn').addEventListener('click',()=>file.click());
      file.addEventListener('change',async()=>{
        const picked=file.files?.[0];file.value='';
        if(picked)await runAttendeeImport(picked,kind);
      });
      $(prefix+'ExcelErrorBtn').addEventListener('click',()=>importReportCsv(kind));
    }
    function bindV15Events() {
      initAttendeeImport('education');initAttendeeImport('iris');
      $('regularPrevMonths').addEventListener('click',()=>{
        const d=state.regularMonthStart;
        state.regularMonthStart=new Date(d.getFullYear(),d.getMonth()-5,1);
        state.regularSelectedMonth=monthKey(state.regularMonthStart);renderRegularStats();
      });
      $('regularNextMonths').addEventListener('click',()=>{
        const d=state.regularMonthStart;
        state.regularMonthStart=new Date(d.getFullYear(),d.getMonth()+5,1);
        state.regularSelectedMonth=monthKey(state.regularMonthStart);renderRegularStats();
      });
      $('addIrisCalendarBtn').addEventListener('click',()=>openIris());
      $('addIrisBtn').addEventListener('click',()=>openIris());
      $('closeIrisBtn').addEventListener('click',closeIris);$('cancelIrisBtn').addEventListener('click',closeIris);
      $('irisDate').addEventListener('input',irisWeekdayUpdate);bindEducationSearchInput($('irisSearch'),()=>debounceParticipant('iris'),()=>{clearTimeout(state.participantTimer);state.participantTimer=null;});
      $('irisAttendees').addEventListener('change',e=>{
        if(e.target.type!=='checkbox')return;
        const key=e.target.dataset.key,w=state.workerIndex.get(key);if(!workerEligible(w,'','iris'))return;
        if(e.target.checked)state.irisDraft.add(key);else state.irisDraft.delete(key);
        if(!$('irisSearch').value.trim())renderIrisAttendees();else updateIrisSelectionSummary();
      });
      $('irisForm').addEventListener('submit',submitIris);$('deleteIrisBtn').addEventListener('click',deleteIris);
      $('attendeeList').addEventListener('change',e=>{
        if(e.target.type!=='checkbox')return;
        const key=e.target.dataset.key,w=state.workerIndex.get(key);
        if(!workerEligible(w,$('eventCourse').value)){
          e.target.checked=false;alert('교육대상자가 아닙니다.');return;
        }
        if(e.target.checked)state.draftAttendees.add(key);else state.draftAttendees.delete(key);
        if(!$('attendeeSearch').value.trim())renderAttendeeOptions();else $('attendeeCount').textContent=`선택 ${state.draftAttendees.size}명`;
      });
      $('selectAllAttendeesBtn').addEventListener('click',()=>{
        const search=$('attendeeSearch').value.trim().toLocaleLowerCase('ko');
        for(const x of state.workerSearch){if((!search||x.search.includes(search))&&workerEligible(x.worker,$('eventCourse').value))state.draftAttendees.add(x.worker.__key);}
        renderAttendeeOptions();
      });
      $('clearAttendeesBtn').addEventListener('click',()=>{state.draftAttendees.clear();renderAttendeeOptions();});
      // Keep attendance exceptions in the draft on accidental backdrop clicks.
      $('closeConfirmBtn').addEventListener('click',closeConfirm);$('cancelConfirmBtn').addEventListener('click',closeConfirm);
      $('commitConfirmBtn').addEventListener('click',commitConfirm);
      $('confirmAttendees').addEventListener('change',e=>{
        const t=e.target,key=t.dataset.key,field=t.dataset.confirmField;
        if(!key||!state.confirmDraft.has(key))return;
        const event=state.events.find(x=>x.id===state.confirmId);if(!event)return;
        const d=confirmDetail(key,event);
        if(field==='status'){state.confirmDraft.set(key,t.value);updateConfirmRow(t.closest('tr'),event,key);}
        else if(field==='reason')d.reason=t.value;
        else if(field==='hours')d.hours=t.value;
        else if(field==='note')d.note=t.value;
        updateConfirmSummary(event);
      });
      $('confirmAttendees').addEventListener('input',e=>{
        const t=e.target,key=t.dataset.key,field=t.dataset.confirmField;
        if(!key||!state.confirmDraft.has(key)||!['hours','note'].includes(field))return;
        const event=state.events.find(x=>x.id===state.confirmId);if(!event)return;
        confirmDetail(key,event)[field]=t.value;
        if(field==='hours')updateConfirmSummary(event);
      });
      $('newBatchReportBtn').addEventListener('click',()=>openBatch());
      $('closeBatchBtn').addEventListener('click',closeBatch);$('cancelBatchBtn').addEventListener('click',closeBatch);
      // Keep the education report draft open on backdrop clicks; close explicitly via the dialog controls.
      $('batchEventOptions').addEventListener('change',e=>{
        if(e.target.type!=='checkbox')return;
        if(e.target.checked)state.reportDraftIds.add(e.target.value);else state.reportDraftIds.delete(e.target.value);
        state.batchPage=0;state.batchColumnPage=0;state.batchBaseCache=null;renderBatchMatrix();
      });
      $('batchMatrix').addEventListener('change',e=>updateReportNote(e.target));
      $('batchMatrix').addEventListener('input',e=>{if(e.target.dataset.kind==='memo')updateReportNote(e.target);});
      bindEducationSearchInput($('batchWorkerSearch'),()=>{clearTimeout(state.batchTimer);state.batchTimer=setTimeout(()=>{state.batchTimer=null;if($('batchModal').hidden)return;state.batchPage=0;renderBatchMatrix();},130);},()=>{clearTimeout(state.batchTimer);state.batchTimer=null;});
      $('saveBatchBtn').addEventListener('click',saveBatch);$('deleteBatchBtn').addEventListener('click',deleteBatch);
      $('exportBatchBtn').addEventListener('click',exportBatch);
    }

  
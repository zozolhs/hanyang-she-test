
    // Output-only XSS protection. Keep original imported/stored strings untouched.
    function sheDisplayText(value) {
      return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    function sheInlineId(value) {
      // Existing inline handlers use single-quoted JS string arguments inside HTML attributes.
      // Encode each unsafe UTF-16 code unit, not the actual record ID.
      return String(value).replace(/[^A-Za-z0-9_.:-]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
    }
    function sheSafeImageUrl(value) {
      const raw = String(value || '');
      if (!raw) return '';
      try {
        const parsed = new URL(raw, document.baseURI);
        if (['https:','http:','blob:'].includes(parsed.protocol)) return raw;
        if (parsed.protocol === 'data:' && /^data:image\/[a-z0-9.+-]+(?:;|,)/i.test(raw)) return raw;
      } catch (_) {}
      return '';
    }
    // 1. 초기 문서 목록 데이터
    // Live risk documents are loaded exclusively from the authorized server.
    let documentsData = [];
    // 2. 초기 상세 위험성평가 항목 데이터
    // Never preload sample assessment rows into an operational search.
    let riskItemsData = [];
    // 3. 접속 권한 관리용 인원 데이터
    // V24 accounts and permissions are loaded from the authorized server.
    let authorizedUsers = [];

    function normalizeBirthDate(raw) {
      const digits = String(raw || '').replace(/[^0-9]/g, '');
      if (digits.length === 8) {
        return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
      }
      if (digits.length === 6) {
        const yy = parseInt(digits.slice(0, 2), 10);
        const prefix = yy >= 30 ? '19' : '20';
        return `${prefix}${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
      }
      return String(raw || '').trim();
    }

    function openWorkerGateModal() {
      document.getElementById('workerGateModal').classList.remove('hidden');
    }

    function closeWorkerGateModal() {
      document.getElementById('workerGateModal').classList.add('hidden');
    }

    function fillWorkerGateSample(name, birth, dept) {
      document.getElementById('gateInputName').value = name;
      document.getElementById('gateInputBirth').value = birth;
      document.getElementById('gateInputDept').value = dept;
    }

    function handleWorkerGateSubmit(e) {
      e.preventDefault();
      const name = document.getElementById('gateInputName').value.trim();
      const birth = normalizeBirthDate(document.getElementById('gateInputBirth').value);
      const dept = document.getElementById('gateInputDept').value.trim() || '현장 작업자';

      let existingUser = authorizedUsers.find(u => u.name === name && normalizeBirthDate(u.birth) === birth);

      if (existingUser) {
        currentLoggedInUser = existingUser;
        closeWorkerGateModal();
        updateCurrentUserHeader();
        renderAll();
        renderUserList();

        if (existingUser.allowed && existingUser.status === 'approved') {
          showToast(`✅ 본인 확인 완료! [${existingUser.name}] 님 환영합니다.`);
        } else if (existingUser.status === 'pending') {
          showToast(`⏳ [${existingUser.name}] 님은 현재 서버관리자 승인 대기 상태입니다.`);
        } else {
          showToast(`⛔ [${existingUser.name}] 님은 접속 권한이 제한된 계정입니다.`);
        }
      } else {
        const newPendingUser = {
          id: 'u-' + Date.now(),
          name: name,
          birth: birth,
          dept: dept,
          role: '신규 가입 신청자 (승인 대기)',
          allowed: false,
          status: 'pending',
          isAdmin: false
        };
        authorizedUsers.unshift(newPendingUser);
        saveUsersToStorage();
        currentLoggedInUser = newPendingUser;
        closeWorkerGateModal();
        renderUserList();
        updateCurrentUserHeader();
        renderAll();
        showToast(`🔔 [${name}(${birth})] 열람 권한 신청이 접수되었습니다. 서버관리자 승인 후 열람 가능합니다.`);
      }
    }

    let currentCategory = '전체';
    let workplaceSubtab = 'onepage';
    let currentSearchQuery = '';
    let selectedDocumentId = null;
    let currentEditingItemId = null;
    let currentEditingDocId = null;
    let currentLoggedInUser = authorizedUsers[0];
    let pendingEditImageDataUrl = null;
    let pendingEditImageName = null;
    let pendingManualImageDataUrl = null;
    let pendingManualImageName = null;
    let currentViewerZoom = 1;
    let currentViewerImageUrl = '';
    let currentViewerImageName = '';

    // 상세 항목 보기 정렬 기준 및 오름차순/내림차순 상태
    let currentItemSortField = 'itemNo'; // 'itemNo' | 'rowNo' | 'taskTitle'
    let currentItemSortOrder = 'asc';    // 'asc' | 'desc'

    // Excel mapper state: risk-import.js
    let currentEditingUserId = null;

    // 브라우저 로컬 스토리지 자동 저장 및 불러오기 (새로고침 시에도 수정한 관리자명/인원/문서 유지)
    const STORAGE_KEY_USERS = 'HANYANG_SAFETY_USERS_V1';

    function loadUsersFromStorage() {
      // SECURITY: 승인명단/인증정보를 localStorage에서 복원하지 않습니다.
      localStorage.removeItem('HANYANG_SAFETY_USERS_V1');
      return;
      try {
        const raw = localStorage.getItem(STORAGE_KEY_USERS);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            authorizedUsers = parsed;
            currentLoggedInUser = authorizedUsers.find(u => u.isAdmin && u.allowed) || authorizedUsers[0];
          }
        }
      } catch (e) {
        // 스토리지 접근 불가 환경 무시
      }
    }

    function saveUsersToStorage() {
      // SECURITY: 회원 및 자격 증명을 localStorage에 기록하지 않습니다.
      return;
      try {
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(authorizedUsers));
      } catch (e) {
        // 스토리지 접근 불가 환경 무시
      }
    }

    loadUsersFromStorage();

    function handleItemSortFieldChange(field) {
      currentItemSortField = field || 'itemNo';
      renderItemCards();
    }

    function setItemSortOrder(order) {
      currentItemSortOrder = order || 'asc';
      renderItemCards();
      updateSortButtonsUI();
    }

    function updateSortButtonsUI() {
      const ascBtn = document.getElementById('sortAscBtn');
      const descBtn = document.getElementById('sortDescBtn');
      if (ascBtn && descBtn) {
        if (currentItemSortOrder === 'asc') {
          ascBtn.className = 'px-2.5 py-1.5 rounded-md text-xs font-extrabold transition bg-[#1d6ce0] text-white shadow-2xs';
          descBtn.className = 'px-2.5 py-1.5 rounded-md text-xs font-bold transition bg-white text-slate-600 hover:bg-slate-100';
        } else {
          ascBtn.className = 'px-2.5 py-1.5 rounded-md text-xs font-bold transition bg-white text-slate-600 hover:bg-slate-100';
          descBtn.className = 'px-2.5 py-1.5 rounded-md text-xs font-extrabold transition bg-[#1d6ce0] text-white shadow-2xs';
        }
      }
    }

    function extractNumericValue(str) {
      const match = String(str || '').match(/(\d+)/);
      return match ? parseInt(match[1], 10) : 999999;
    }

    function isServerAdmin() {
      return Boolean(currentLoggedInUser && currentLoggedInUser.allowed && currentLoggedInUser.isAdmin);
    }

    function requireServerAdmin() {
      if (!isServerAdmin()) {
        showToast('⛔ 데이터 수정 및 파일 업로드는 [서버관리자]만 가능합니다.');
        openServerAdminAuthModal();
        return false;
      }
      return true;
    }

    function handleHeaderAdminClick() {
      if (isServerAdmin()) {
        openAdminModal('excel');
      } else {
        openServerAdminAuthModal();
      }
    }

    function openServerAdminAuthModal() {
      const nameEl = document.getElementById('authModalCurrentUserName');
      if (nameEl && currentLoggedInUser) {
        nameEl.textContent = `${currentLoggedInUser.name} (${currentLoggedInUser.role})`;
      }
      document.getElementById('serverAdminPasswordInput').value = '';
      document.getElementById('adminAuthErrorMsg').classList.add('hidden');
      document.getElementById('serverAdminAuthModal').classList.remove('hidden');
    }

    function closeServerAdminAuthModal() {
      document.getElementById('serverAdminAuthModal').classList.add('hidden');
    }

    function handleServerAdminPasswordSubmit(e) {
      e.preventDefault();
      const pw = document.getElementById('serverAdminPasswordInput').value.trim();
      if (pw === 'admin1234' || pw === '1234') {
        const adminAccount = authorizedUsers.find(u => u.isAdmin && u.allowed) || authorizedUsers[0];
        adminAccount.isAdmin = true;
        adminAccount.allowed = true;
        currentLoggedInUser = adminAccount;
        closeServerAdminAuthModal();
        updateCurrentUserHeader();
        renderAll();
        openAdminModal('excel');
        showToast('🛡️ 서버관리자 인증이 완료되어 수정 및 관리 모드가 활성화되었습니다.');
      } else {
        document.getElementById('adminAuthErrorMsg').classList.remove('hidden');
      }
    }

    function quickSwitchToServerAdmin() {
      const adminAccount = authorizedUsers.find(u => u.isAdmin && u.allowed) || authorizedUsers[0];
      adminAccount.isAdmin = true;
      adminAccount.allowed = true;
      currentLoggedInUser = adminAccount;
      closeServerAdminAuthModal();
      updateCurrentUserHeader();
      renderAll();
      showToast('🛡️ 서버관리자(김안전) 계정으로 전환되었습니다.');
    }

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    window.onload = function () {
      if(window.SHEIndex?.isRiskView())renderAll();
      renderUserList();
      updateCurrentUserHeader();
    };

    function resetToHome() {
      currentCategory = '전체';
      currentSearchQuery = '';
      selectedDocumentId = null;
      document.getElementById('searchInput').value = '';
      document.getElementById('clearSearchBtn').classList.add('hidden');
      updateCategoryTabStyles();
      renderAll();
    }

    // The retired workplace document pane is no longer selectable.
    function syncWorkplaceSubtab() {
      const selected = currentCategory === "작업장 평가";
      const panel = document.getElementById("workplaceOnepagePanel");
      const grid = document.getElementById("documentGridView");
      const list = document.getElementById("itemListView");
      if (!panel) return;
      const show = selected && window.SHEIndex?.hasAccess?.("safety_view") === true;
      panel.classList.toggle("hidden", !show);
      if (!selected) return;
      grid?.classList.add("hidden");
      list?.classList.add("hidden");
      if (!show) return;
      const frame = document.getElementById("workplaceOnepageFrame");
      // Load ONE-PAGE only after a user opens this category.
      if (frame && frame.dataset.onepageLoaded !== "true") {
        frame.dataset.onepageLoaded = "true";
        const target = new URL("./onepage-integrated.html?v=20261121-mobileheight", location.href).href;
        try { frame.contentWindow.location.replace(target); }
        catch (_) { frame.setAttribute("src", target); }
      }
    }
    function selectCategory(cat) {
      if (cat === "작업장 평가" && window.SHEIndex?.hasAccess?.("safety_view") !== true) {
        alert("로그인 후 안전 자료 조회 권한을 확인하세요.");
        return;
      }
      workplaceSubtab = "onepage";
      selectedDocumentId = null;
      currentCategory = cat;
      updateCategoryTabStyles();
      renderAll();
      window.SHEIndex?.recordView?.();
    }

    function updateCategoryTabStyles() {
      const buttons = document.querySelectorAll('.cat-tab');
      buttons.forEach(btn => {
        if (btn.getAttribute('data-cat') === currentCategory) {
          btn.className = 'cat-tab px-4 py-2 rounded-lg text-xs sm:text-sm font-bold border transition bg-blue-50 text-[#1d6ce0] border-blue-300';
        } else {
          btn.className = 'cat-tab px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition bg-white text-slate-600 border-slate-200 hover:bg-slate-50';
        }
      });
    }

    function handleSearchSubmit(e) {
      e.preventDefault();
      const val = document.getElementById('searchInput').value.trim();
      currentSearchQuery = val;
      if (val) {
        document.getElementById('clearSearchBtn').classList.remove('hidden');
        selectedDocumentId = 'ALL_SEARCH';
      } else {
        document.getElementById('clearSearchBtn').classList.add('hidden');
        selectedDocumentId = null;
      }
      renderAll();
    }

    function quickSearch(keyword) {
      document.getElementById('searchInput').value = keyword;
      document.getElementById('clearSearchBtn').classList.remove('hidden');
      currentSearchQuery = keyword;
      selectedDocumentId = 'ALL_SEARCH';
      renderAll();
    }

    function clearSearchInput(e) {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('searchInput').value = '';
      document.getElementById('clearSearchBtn').classList.add('hidden');
      currentSearchQuery = '';
      selectedDocumentId = null;
      renderAll();
    }

    function openDocumentItems(docId) {
      selectedDocumentId = docId;
      renderAll();
      window.SHEIndex?.recordView?.();
      window.scrollTo({ top: 240, behavior: 'smooth' });
    }

    function showAllItemsView() {
      selectedDocumentId = 'ALL_SEARCH';
      renderAll();
      window.SHEIndex?.recordView?.();
    }

    function switchToDocumentGrid() {
      selectedDocumentId = null;
      currentSearchQuery = '';
      document.getElementById('searchInput').value = '';
      document.getElementById('clearSearchBtn').classList.add('hidden');
      renderAll();
      window.SHEIndex?.recordView?.();
    }

    function renderAll() {
      const docGridView = document.getElementById('documentGridView');
      const itemListView = document.getElementById('itemListView');
      const adminMode = isServerAdmin();

      const adminGuide = document.getElementById('adminEditGuideBadge');
      const readOnlyGuide = document.getElementById('readOnlyGuideBadge');
      const newDocBtn = document.getElementById('adminNewDocBtn');
      const uploadDocBtn = document.getElementById('adminUploadDocBtn');
      const manualAddBtn = document.getElementById('adminManualAddItemBtn');

      if (adminGuide) adminGuide.classList.toggle('hidden', !adminMode);
      if (readOnlyGuide) readOnlyGuide.classList.toggle('hidden', adminMode);
      if (newDocBtn) newDocBtn.classList.toggle('hidden', !adminMode);
      if (uploadDocBtn) uploadDocBtn.classList.toggle('hidden', !adminMode);
      if (manualAddBtn) manualAddBtn.classList.toggle('hidden', !adminMode);

      const totalSum = documentsData.filter(d => d.evalType !== '작업장 평가').reduce((acc, d) => acc + (Number(d.displayCount) || 0), 0);
      const totalCountEl = document.getElementById('totalItemCountText');
      if (totalCountEl) {
        totalCountEl.textContent = totalSum.toLocaleString();
      }

      if (!selectedDocumentId) {
        docGridView.classList.remove('hidden');
        itemListView.classList.add('hidden');
        renderDocumentCards();
      } else {
        docGridView.classList.add('hidden');
        itemListView.classList.remove('hidden');
        renderItemCards();
      }
      syncWorkplaceSubtab();
    }

    function renderDocumentCards() {
      const container = document.getElementById('documentCardsContainer');
      const adminMode = isServerAdmin();
      const filteredDocs = documentsData.filter(doc => {
        if (doc.evalType === '작업장 평가') return false;
        if (currentCategory !== '전체' && doc.evalType !== currentCategory) return false;
        return true;
      });

      document.getElementById('docCountText').textContent = filteredDocs.length;

      if (filteredDocs.length === 0) {
        const phase = window.sheV32?.getRiskLoadPhase?.() || 'metadata';
        const message = phase === 'error'
          ? '서버 문서 확인에 실패했습니다. 등록된 자료는 삭제되지 않았습니다. 자료 새로고침을 이용해 재시도하세요.'
          : phase !== 'ready'
          ? '서버에서 위험성평가 문서 목록을 확인하고 있습니다. 등록 자료는 보존되어 있습니다.'
          : '해당 평가 분류에 등록된 위험성평가 문서가 없습니다.';
        container.innerHTML = `
          <div class="col-span-2 bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
            ${message}
          </div>
        `;
        return;
      }

      container.innerHTML = filteredDocs.map(doc => {
        const isPdf = (doc.fileName || '').toLowerCase().endsWith('.pdf');
        const hasImages = riskItemsData.some(i => i.docId === doc.id && i.imageUrl);
        const revNoText = doc.revNo || 'Rev.0';
        const revDateText = doc.revDate || '미기재';
        return `
        <div onclick="openDocumentItems('${sheInlineId(doc.id)}')" class="bg-white rounded-xl border border-slate-200/90 p-6 hover:border-blue-400 hover:shadow-md transition cursor-pointer flex flex-col justify-between group">
          <div>
            <div class="flex items-center justify-between gap-2 mb-3">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2.5 py-1 rounded-md bg-blue-50 text-[#1d6ce0] font-bold text-xs">
                  ${sheDisplayText(doc.evalType)}
                </span>
                <span class="text-xs font-semibold text-slate-400">
                  ${sheDisplayText(doc.areaTag)}
                </span>
                <span class="px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1">
                  <span>🔄 ${sheDisplayText(revNoText)}</span>
                  <span class="text-emerald-400">|</span>
                  <span>개정일 ${sheDisplayText(revDateText)}</span>
                </span>
                ${isPdf ? `<span class="px-2 py-0.5 rounded bg-red-50 text-red-600 border border-red-200 text-[11px] font-bold">PDF 원본</span>` : ''}
                ${(hasImages || doc.evalType === '작업장 평가') ? `<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-extrabold">🖼️ 원본 이미지 포함</span>` : ''}
              </div>
              ${adminMode ? `
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  onclick="openDirectReplaceModal('${sheInlineId(doc.id)}', event)"
                  class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition"
                >
                  🔄 개정파일 덮어쓰기
                </button>
                <button
                  data-she-doc-id="${sheDisplayText(doc.id)}" onclick="openDocumentEditModal('${sheInlineId(doc.id)}', event)"
                  class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-[#1d6ce0] border border-slate-200 text-xs font-bold transition"
                >
                  ✎ 제목·개정 수정
                </button>
              </div>
              ` : ''}
            </div>
            <h4 class="text-base sm:text-[17px] font-extrabold text-slate-900 group-hover:text-[#1d6ce0] transition mb-4">
              ${sheDisplayText(doc.title)}
            </h4>
          </div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-100">
            <span class="text-xs sm:text-sm text-slate-400 font-medium">
              ${sheDisplayText(doc.displayCount.toLocaleString())}개 항목 · <span class="text-[11px] text-slate-400">${sheDisplayText(doc.fileName || '원본파일')}</span>
            </span>
            <span class="text-xs sm:text-sm font-bold text-[#1d6ce0] group-hover:translate-x-0.5 transition inline-flex items-center shrink-0">
              항목 보기 &gt;
            </span>
          </div>
        </div>
      `;
      }).join('');
    }

    function renderItemCards() {
      const container = document.getElementById('itemCardsContainer');
      const titleEl = document.getElementById('selectedDocTitle');
      const subtitleEl = document.getElementById('selectedDocSubtitle');
      const editDocBtn = document.getElementById('editSelectedDocBtn');
      const adminMode = isServerAdmin();

      updateSortButtonsUI();

      let filteredItems = riskItemsData.filter(item => {
        if (item.evalType === '작업장 평가') return false;
        if (currentCategory !== '전체' && item.evalType !== currentCategory) return false;
        if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH') {
          if (item.docId !== selectedDocumentId) return false;
        }
        if (currentSearchQuery) {
          const q = currentSearchQuery.toLowerCase();
          const matchTask = item.taskTitle.toLowerCase().includes(q);
          const matchHazard = item.hazardText.toLowerCase().includes(q);
          const matchMeasure = item.measureText.toLowerCase().includes(q);
          const matchCause = item.causeObj.toLowerCase().includes(q);
          const matchDoc = item.docName.toLowerCase().includes(q);
          return matchTask || matchHazard || matchMeasure || matchCause || matchDoc;
        }
        return true;
      });

      // 오름차순 / 내림차순 정렬 수행
      filteredItems.sort((a, b) => {
        let cmp = 0;
        if (currentItemSortField === 'taskTitle') {
          cmp = String(a.taskTitle || '').localeCompare(String(b.taskTitle || ''), 'ko');
          if (cmp === 0) {
            cmp = extractNumericValue(a.itemNo) - extractNumericValue(b.itemNo);
          }
        } else if (currentItemSortField === 'rowNo') {
          cmp = extractNumericValue(a.rowNo) - extractNumericValue(b.rowNo);
          if (cmp === 0) {
            cmp = extractNumericValue(a.itemNo) - extractNumericValue(b.itemNo);
          }
        } else {
          cmp = extractNumericValue(a.itemNo) - extractNumericValue(b.itemNo);
          if (cmp === 0) {
            cmp = extractNumericValue(a.rowNo) - extractNumericValue(b.rowNo);
          }
        }
        return currentItemSortOrder === 'desc' ? -cmp : cmp;
      });

      if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH') {
        const docObj = documentsData.find(d => d.id === selectedDocumentId);
        if (docObj) {
          titleEl.textContent = docObj.title;
          subtitleEl.innerHTML = `${sheDisplayText(docObj.areaTag)} · ${sheDisplayText(docObj.evalType)} · ${sheDisplayText(docObj.displayCount.toLocaleString())}개 항목 · <strong class="text-emerald-700 font-bold">최신개정 ${sheDisplayText(docObj.revNo || 'Rev.0')} (${sheDisplayText(docObj.revDate || '미기재')})</strong>`;
          if (editDocBtn) editDocBtn.classList.toggle('hidden', !adminMode);
        }
      } else if (currentSearchQuery) {
        titleEl.textContent = `'${currentSearchQuery}' 검색 결과`;
        subtitleEl.textContent = `관련 위험성평가 항목 ${filteredItems.length}건이 검색되었습니다.`;
        if (editDocBtn) editDocBtn.classList.add('hidden');
      } else {
        titleEl.textContent = '전체 위험성평가 등록 항목';
        subtitleEl.textContent = `전체 문서 통합 조회 · ${filteredItems.length}개 항목`;
        if (editDocBtn) editDocBtn.classList.add('hidden');
      }

      if (filteredItems.length === 0) {
        container.innerHTML = `
          <div class="bg-white rounded-xl border border-slate-200 p-12 text-center">
            <p class="text-slate-700 font-bold text-base mb-1">검색 조건에 일치하는 위험성평가 항목이 없습니다.</p>
            <p class="text-slate-400 text-xs mb-4">다른 작업명 키워드로 검색하거나 전체 문서 목록의 [엑셀·PDF 자동 반영]에서 데이터를 추가해 보세요.</p>
            <button onclick="switchToDocumentGrid()" class="px-4 py-2 rounded-lg bg-[#1d6ce0] text-white text-xs font-bold">
              전체 문서 목록으로 돌아가기
            </button>
          </div>
        `;
        return;
      }

      container.innerHTML = filteredItems.map((item, idx) => `
        <div data-item-id="${sheDisplayText(item.id)}" onclick="openItemDetailModal('${sheInlineId(item.id)}')" class="bg-white rounded-xl border border-slate-200/90 item-card-accent p-5 sm:p-6 shadow-2xs hover:shadow-md hover:border-blue-300 transition cursor-pointer">
          <div class="flex items-start justify-between gap-2 mb-3">
            <h4 class="text-base sm:text-lg font-extrabold text-slate-900">
              ${sheDisplayText(item.taskTitle)}
            </h4>
            <span class="text-xs font-medium text-slate-400 shrink-0">
              ${idx + 1}번째 결과 (${sheDisplayText(item.itemNo)})
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 mb-4">
            <span class="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
              관련 내용 확인
            </span>
            <span class="px-2.5 py-1 rounded-md bg-blue-50 text-[#1d6ce0] border border-blue-200 text-xs font-bold">
              ${sheDisplayText(item.evalType)}
            </span>
            <span class="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">
              기인물 · ${sheDisplayText(item.causeObj)}
            </span>
            <span class="px-2.5 py-1 rounded-md bg-red-50 text-red-600 border border-red-200 text-xs font-bold">
              위험요인 · ${sheDisplayText(item.hazardText)}
            </span>
            ${riskSourceParts(item) ? `<span class="she-badge she-badge-slate">조치자 · ${sheDisplayText(riskSourceParts(item).actionBy || '미기재')}</span><span class="she-badge she-badge-slate">확인자 · ${sheDisplayText(riskSourceParts(item).checkedBy || '미기재')}</span>` : ''}
          </div>

          <div class="bg-[#f8fafd] border border-slate-200/80 rounded-lg p-4 mb-4">
            <div class="text-xs font-bold text-[#1d6ce0] mb-1">원본 안전대책</div>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">
              ${sheDisplayText(riskDisplayedMeasure(item))}
            </p>
          </div>

          ${item.imageUrl ? `
          <div class="bg-blue-50/50 border border-blue-200/80 rounded-xl p-3.5 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <img
                src="${sheDisplayText(sheSafeImageUrl(item.imageUrl))}"
                loading="lazy" decoding="async" width="96" height="64"
                alt="${sheDisplayText(item.taskTitle)}"
                onclick="openOriginalImageViewer('${sheInlineId(item.id)}', event)"
                class="w-24 h-16 object-cover rounded-lg border border-blue-300 bg-white shadow-2xs shrink-0 hover:opacity-90 transition"
              />
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-extrabold">원본 이미지 첨부됨</span>
                  <span class="text-xs font-bold text-slate-800 truncate">${sheDisplayText(item.imageFileName || item.fileName)}</span>
                </div>
                <p class="text-[11px] text-slate-500 mt-1">
                  우측 버튼을 클릭하면 고화질 원본 이미지 파일을 전체화면으로 확대해 볼 수 있습니다.
                </p>
              </div>
            </div>
            <button
              type="button"
              onclick="openOriginalImageViewer('${sheInlineId(item.id)}', event)"
              class="px-3.5 py-2 rounded-lg bg-[#1d6ce0] hover:bg-blue-700 text-white text-xs font-bold shrink-0 shadow-2xs transition flex items-center gap-1.5 self-end sm:self-center"
            >
              <span>🖼️ 원본 이미지 크게 보기</span>
            </button>
          </div>
          ` : ''}

          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span><strong class="text-[#1d6ce0] font-bold">원본</strong> ${sheDisplayText(item.docName)}</span>
              <span><strong class="text-[#1d6ce0] font-bold">항목</strong> ${sheDisplayText(item.itemNo)}</span>
              <span><strong class="text-[#1d6ce0] font-bold">페이지</strong> ${sheDisplayText(item.pageNo)}</span>
              <span><strong class="text-[#1d6ce0] font-bold">원본행</strong> ${sheDisplayText(item.rowNo)}</span>
              ${item.duplicateInfo ? `<span class="text-slate-400">${sheDisplayText(item.duplicateInfo)}</span>` : ''}
            </div>
            <span class="text-xs font-bold text-[#1d6ce0] shrink-0 self-end sm:self-center">
              원본 위치 및 상세보기 &gt;
            </span>
          </div>
        </div>
      `).join('');
    }

    function openItemDetailModal(itemId) {
      const item = riskItemsData.find(i => i.id === itemId);
      if (!item) return;

      currentEditingItemId = itemId;

      document.getElementById('modalEvalTypeBadge').textContent = item.evalType;
      document.getElementById('modalTaskTitle').textContent = item.taskTitle;
      document.getElementById('modalHazardText').textContent = item.hazardText;
      const sourceParts = riskSourceParts(item);
      document.getElementById('modalMeasureText').textContent = riskDisplayedMeasure(item);
      document.getElementById('modalSourceRoles').classList.toggle('hidden', !sourceParts);
      document.getElementById('modalActionBy').textContent = sourceParts?.actionBy || '미기재';
      document.getElementById('modalCheckedBy').textContent = sourceParts?.checkedBy || '미기재';

      const imgSection = document.getElementById('modalImageSection');
      const imgPreview = document.getElementById('modalOriginalImagePreview');
      const imgNameEl = document.getElementById('modalImageFileName');
      if (item.imageUrl) {
        imgSection.classList.remove('hidden');
        imgPreview.src = sheSafeImageUrl(item.imageUrl);
        imgNameEl.textContent = item.imageFileName || item.fileName || '작업장평가_원본이미지.png';
      } else {
        imgSection.classList.add('hidden');
        imgPreview.src = '';
      }

      document.getElementById('metaEvalType').textContent = item.evalType;
      document.getElementById('metaDocName').textContent = item.docName;
      document.getElementById('itemDetailModal').dataset.sourceSerialVerified = riskHasSourceSerial(item) ? '1' : '0';
      document.getElementById('metaItemNo').textContent = item.itemNo;
      document.getElementById('metaPageNo').textContent = item.pageNo;
      document.getElementById('metaFileName').textContent = item.fileName;
      document.getElementById('metaSheetName').textContent = item.sheetName;
      document.getElementById('metaRowNo').textContent = item.rowNo;
      document.getElementById('metaRevInfo').textContent = item.revInfo;
      document.getElementById('metaApprovalDate').textContent = item.approvalDate;

      document.getElementById('editTaskTitle').value = item.taskTitle;
      document.getElementById('editEvalType').value = item.evalType;
      document.getElementById('editCauseObj').value = item.causeObj;
      document.getElementById('editHazardText').value = item.hazardText;
      document.getElementById('editMeasureText').value = riskDisplayedMeasure(item);
      document.getElementById('editPageNo').value = item.pageNo;
      document.getElementById('editRowNo').value = item.rowNo;
      document.getElementById('editRevInfo').value = item.revInfo;
      document.getElementById('editApprovalDate').value = item.approvalDate;

      pendingEditImageDataUrl = item.imageUrl || null;
      pendingEditImageName = item.imageFileName || null;
      updateEditModalImagePreviewUI();

      document.getElementById('modalReadView').classList.remove('hidden');
      document.getElementById('modalEditForm').classList.add('hidden');
      const editBtn = document.getElementById('toggleEditModeBtn');
      if (editBtn) {
        editBtn.textContent = '✎ 웹에서 내용 수정';
        editBtn.classList.toggle('hidden', !isServerAdmin());
      }

      document.getElementById('itemDetailModal').classList.remove('hidden');
      window.SHEIndex?.recordView?.();
    }

    function updateEditModalImagePreviewUI() {
      const box = document.getElementById('editImagePreviewBox');
      const thumb = document.getElementById('editImagePreviewThumb');
      const nameEl = document.getElementById('editImagePreviewName');
      const removeBtn = document.getElementById('removeEditImageBtn');
      if (pendingEditImageDataUrl) {
        box.classList.remove('hidden');
        thumb.src = pendingEditImageDataUrl;
        nameEl.textContent = pendingEditImageName || '첨부된 원본 이미지';
        removeBtn.classList.remove('hidden');
      } else {
        box.classList.add('hidden');
        thumb.src = '';
        removeBtn.classList.add('hidden');
      }
    }

    function handleEditModalImageChange(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (evt) {
        pendingEditImageDataUrl = evt.target.result;
        pendingEditImageName = file.name;
        updateEditModalImagePreviewUI();
        showToast(`원본 이미지 파일(${file.name})이 선택되었습니다. [수정 내용 저장]을 누르면 반영됩니다.`);
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    }

    function clearEditModalImage() {
      pendingEditImageDataUrl = null;
      pendingEditImageName = null;
      updateEditModalImagePreviewUI();
    }

    function closeItemDetailModal() {
      if(window.SHEIndex?.closeDetailFromUI?.()) return;
      document.getElementById('itemDetailModal').classList.add('hidden');
      currentEditingItemId = null;
    }

    function toggleModalEditMode() {
      if (!requireServerAdmin()) return;
      const readView = document.getElementById('modalReadView');
      const editForm = document.getElementById('modalEditForm');
      const btn = document.getElementById('toggleEditModeBtn');

      if (editForm.classList.contains('hidden')) {
        readView.classList.add('hidden');
        editForm.classList.remove('hidden');
        btn.textContent = '읽기 화면으로 보기';
      } else {
        readView.classList.remove('hidden');
        editForm.classList.add('hidden');
        btn.textContent = '✎ 웹에서 내용 수정';
      }
    }

    function saveItemEdit(e) {
      e.preventDefault();
      if (!requireServerAdmin()) return;
      const item = riskItemsData.find(i => i.id === currentEditingItemId);
      if (!item) return;

      item.taskTitle = document.getElementById('editTaskTitle').value.trim();
      item.evalType = document.getElementById('editEvalType').value;
      item.causeObj = document.getElementById('editCauseObj').value.trim();
      item.hazardText = document.getElementById('editHazardText').value.trim();
      riskSaveDisplayedMeasure(item, document.getElementById('editMeasureText').value.trim());
      item.pageNo = document.getElementById('editPageNo').value.trim() || '1페이지';
      item.rowNo = document.getElementById('editRowNo').value.trim() || '1행';
      item.revInfo = document.getElementById('editRevInfo').value.trim() || '미기재';
      item.approvalDate = document.getElementById('editApprovalDate').value.trim() || '미기재';

      item.imageUrl = pendingEditImageDataUrl || '';
      item.imageFileName = pendingEditImageName || '';

      openItemDetailModal(item.id);
      renderAll();
      showToast('웹에서 수정한 내용 및 원본 이미지가 즉시 반영되었습니다.');
    }

    function openOriginalImageViewer(itemId, e) {
      if (e) e.stopPropagation();
      const item = riskItemsData.find(i => i.id === itemId);
      if (!item || !item.imageUrl) return;

      currentViewerImageUrl = item.imageUrl;
      currentViewerImageName = item.imageFileName || item.fileName || '작업장평가_원본이미지.png';
      currentViewerZoom = 1;

      document.getElementById('viewerImageTitle').textContent = item.taskTitle;
      document.getElementById('viewerImageFileName').textContent = `(${currentViewerImageName})`;
      const imgEl = document.getElementById('viewerFullImageEl');
      imgEl.src = sheSafeImageUrl(currentViewerImageUrl);
      imgEl.style.transform = `scale(${currentViewerZoom})`;
      document.getElementById('viewerZoomLevelText').textContent = '100% (원본크기)';

      document.getElementById('originalImageViewerModal').classList.remove('hidden');
    }

    function openOriginalImageViewerByCurrentModal() {
      if (!currentEditingItemId) return;
      openOriginalImageViewer(currentEditingItemId);
    }

    function closeOriginalImageViewer() {
      document.getElementById('originalImageViewerModal').classList.add('hidden');
    }

    function adjustViewerZoom(delta) {
      currentViewerZoom = Math.min(3, Math.max(0.5, Number((currentViewerZoom + delta).toFixed(2))));
      const imgEl = document.getElementById('viewerFullImageEl');
      imgEl.style.transform = `scale(${currentViewerZoom})`;
      document.getElementById('viewerZoomLevelText').textContent = `${Math.round(currentViewerZoom * 100)}%`;
    }

    function resetViewerZoom() {
      currentViewerZoom = 1;
      const imgEl = document.getElementById('viewerFullImageEl');
      imgEl.style.transform = 'scale(1)';
      document.getElementById('viewerZoomLevelText').textContent = '100% (원본크기)';
    }

    function downloadViewerOriginalImage() {
      if (!currentViewerImageUrl) return;
      const a = document.createElement('a');
      const safeUrl = sheSafeImageUrl(currentViewerImageUrl); if (!safeUrl) return; a.href = safeUrl;
      a.download = currentViewerImageName || '작업장평가_원본이미지.svg';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(`원본 이미지 파일(${currentViewerImageName}) 다운로드가 시작되었습니다.`);
    }

    function downloadCurrentModalImage() {
      const item = riskItemsData.find(i => i.id === currentEditingItemId);
      if (!item || !item.imageUrl) return;
      currentViewerImageUrl = item.imageUrl;
      currentViewerImageName = item.imageFileName || item.fileName || '작업장평가_원본이미지.png';
      downloadViewerOriginalImage();
    }

    function deleteCurrentItem() {
      if (!requireServerAdmin()) return;
      if (!currentEditingItemId) return;
      riskItemsData = riskItemsData.filter(i => i.id !== currentEditingItemId);
      closeItemDetailModal();
      renderAll();
      showToast('선택한 위험성평가 항목이 삭제되었습니다.');
    }

    function openDocumentEditModal(docId, e) {
      if (e) e.stopPropagation();
      if (!requireServerAdmin()) return;
      currentEditingDocId = docId;

      const headerTitle = document.getElementById('docModalHeaderTitle');
      const titleInput = document.getElementById('docFormTitle');
      const evalSelect = document.getElementById('docFormEvalType');
      const areaInput = document.getElementById('docFormAreaTag');
      const fileInput = document.getElementById('docFormFileName');
      const countInput = document.getElementById('docFormDisplayCount');
      const revNoInput = document.getElementById('docFormRevNo');
      const revDateInput = document.getElementById('docFormRevDate');
      const deleteBtn = document.getElementById('deleteDocBtnInModal');
      const replaceBox = document.getElementById('docDirectReplaceBox');
      const historyBox = document.getElementById('docRevHistoryBox');
      const historyList = document.getElementById('docRevHistoryList');

      if (docId) {
        const doc = documentsData.find(d => d.id === docId);
        if (!doc) return;
        headerTitle.textContent = '위험성평가 문서 제목 · 개정정보 수정';
        titleInput.value = doc.title;
        evalSelect.value = doc.evalType;
        areaInput.value = doc.areaTag;
        fileInput.value = doc.fileName || '';
        countInput.value = doc.displayCount || 0;
        revNoInput.value = doc.revNo || 'Rev.1';
        revDateInput.value = doc.revDate || '2026-11-11';
        deleteBtn.classList.remove('hidden');
        if (replaceBox) replaceBox.classList.remove('hidden');
        if (historyBox && historyList) {
          historyBox.classList.remove('hidden');
          const hist = doc.revHistory || [{ revNo: doc.revNo || 'Rev.1', revDate: doc.revDate || '2026-11-11', fileName: doc.fileName || '', note: '등록' }];
          historyList.innerHTML = hist.map((h, i) => `
            <div class="flex items-center justify-between py-1 ${i === 0 ? 'font-bold text-emerald-700' : 'text-slate-500'}">
              <span>${i === 0 ? '🟢 [현재 최신본] ' : '• '}${sheDisplayText(h.revNo)} (${sheDisplayText(h.revDate)}) - ${sheDisplayText(h.note || '')}</span>
              <span class="truncate max-w-[180px] text-[10px] text-slate-400">${sheDisplayText(h.fileName || '')}</span>
            </div>
          `).join('');
        }
      } else {
        headerTitle.textContent = '새 위험성평가 문서 등록';
        titleInput.value = '';
        evalSelect.value = '정기 평가';
        areaInput.value = 'HANYANG';
        fileInput.value = '';
        countInput.value = 0;
        revNoInput.value = 'Rev.0 (최초)';
        revDateInput.value = new Date().toISOString().slice(0, 10);
        deleteBtn.classList.add('hidden');
        if (replaceBox) replaceBox.classList.add('hidden');
        if (historyBox) historyBox.classList.add('hidden');
      }

      document.getElementById('docEditModal').classList.remove('hidden');
    }

    function editCurrentlySelectedDocument() {
      if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH') {
        openDocumentEditModal(selectedDocumentId);
      }
    }

    function closeDocumentEditModal() {
      document.getElementById('docEditModal').classList.add('hidden');
      currentEditingDocId = null;
    }

    function saveDocumentModalForm(e) {
      e.preventDefault();
      if (!requireServerAdmin()) return;
      const newTitle = document.getElementById('docFormTitle').value.trim();
      const newEvalType = document.getElementById('docFormEvalType').value;
      const newAreaTag = document.getElementById('docFormAreaTag').value.trim();
      const newFileName = document.getElementById('docFormFileName').value.trim() || `${newTitle}.xlsx`;
      const newCount = Number(document.getElementById('docFormDisplayCount').value) || 0;
      const newRevNo = document.getElementById('docFormRevNo').value.trim() || 'Rev.1';
      const newRevDate = document.getElementById('docFormRevDate').value || '2026-11-11';

      if (currentEditingDocId) {
        const doc = documentsData.find(d => d.id === currentEditingDocId);
        if (doc) {
          const prevRevNo = doc.revNo;
          const prevRevDate = doc.revDate;
          doc.title = newTitle;
          doc.evalType = newEvalType;
          doc.areaTag = newAreaTag;
          doc.fileName = newFileName;
          doc.displayCount = newCount;
          doc.revNo = newRevNo;
          doc.revDate = newRevDate;

          if (!doc.revHistory) doc.revHistory = [];
          if (prevRevNo !== newRevNo || prevRevDate !== newRevDate) {
            doc.revHistory.unshift({
              revNo: newRevNo,
              revDate: newRevDate,
              fileName: newFileName,
              note: '개정 정보 업데이트'
            });
          }

          riskItemsData.forEach(item => {
            if (item.docId === doc.id) {
              item.docName = newTitle;
              item.evalType = newEvalType;
              item.areaTag = newAreaTag;
              item.fileName = newFileName;
              item.revInfo = newRevNo;
              item.approvalDate = newRevDate;
            }
          });
        }
        showToast(`문서 제목 및 최신 개정정보(${newRevNo} · ${newRevDate})가 반영되었습니다!`);
      } else {
        const newDocId = 'doc-' + Date.now();
        documentsData.unshift({
          id: newDocId,
          title: newTitle,
          evalType: newEvalType,
          areaTag: newAreaTag,
          displayCount: newCount,
          fileName: newFileName,
          revNo: newRevNo,
          revDate: newRevDate,
          revHistory: [
            { revNo: newRevNo, revDate: newRevDate, fileName: newFileName, note: '신규 문서 등록' }
          ]
        });
        showToast(`새 위험성평가 문서 '${newTitle}' (${newRevNo})가 등록되었습니다.`);
      }

      closeDocumentEditModal();
      renderAll();
    }

    function openDirectReplaceModal(docId, e) {
      if (e) e.stopPropagation();
      if (!requireServerAdmin()) return;
      openAdminModal('excel');
      const replaceRadio = document.querySelector('input[name="uploadModeRadio"][value="replace"]');
      if (replaceRadio) replaceRadio.checked = true;
      populateExistingDocSelect(docId);
      handleUploadModeChange();
      showToast('교체할 최신 개정 파일(엑셀 또는 PDF)을 선택하면 기존 데이터가 새 파일로 덮어쓰기됩니다.');
    }

    function openReplaceUploadForCurrentDoc() {
      const targetDocId = currentEditingDocId;
      closeDocumentEditModal();
      if (targetDocId) {
        openDirectReplaceModal(targetDocId);
      }
    }

    function deleteDocumentFromModal() {
      if (!requireServerAdmin() || !currentEditingDocId) return;
      const doc = documentsData.find(d => d.id === currentEditingDocId);
      if (!doc) return;
      // Do not change UI data until the authenticated server deletion succeeds.
      if (typeof window.EHSDeleteRiskDoc !== 'function')
        return alert('문서 삭제 기능이 준비되지 않았습니다. Ctrl+Shift+R로 새로고침하세요.');
      void window.EHSDeleteRiskDoc(doc.id, doc.title);
    }

    function openAdminModal(defaultTab) {
      if (!requireServerAdmin()) return;
      populateExistingDocSelect();
      // A new upload starts as a new document. Explicit replace buttons
      // override this selection after opening the upload window.
      const newRadio = document.querySelector('input[name="uploadModeRadio"][value="new"]');
      if (newRadio) newRadio.checked = true;
      handleUploadModeChange();
      document.getElementById('adminModal').classList.remove('hidden');
      if (defaultTab) {
        switchAdminTab(defaultTab);
      }
    }

    function populateExistingDocSelect(preselectDocId) {
      const selectEl = document.getElementById('uploadExistingDocSelect');
      if (!selectEl) return;

      selectEl.innerHTML = documentsData.map(doc => `
        <option value="${sheDisplayText(doc.id)}">[${sheDisplayText(doc.revNo || 'Rev.0')}] ${sheDisplayText(doc.title)} (${sheDisplayText(doc.displayCount)}건)</option>
      `).join('');

      if (preselectDocId && documentsData.some(d => d.id === preselectDocId)) {
        selectEl.value = preselectDocId;
      } else if (selectedDocumentId && selectedDocumentId !== 'ALL_SEARCH' && documentsData.some(d => d.id === selectedDocumentId)) {
        selectEl.value = selectedDocumentId;
      }
      handleExistingDocSelectChange();
    }

    function getNextRevNoString(currentRev) {
      if (!currentRev) return 'Rev.1';
      const match = String(currentRev).match(/(\d+)/);
      if (match) {
        const nextNum = parseInt(match[1], 10) + 1;
        return `Rev.${nextNum}`;
      }
      return 'Rev.2';
    }

    function handleExistingDocSelectChange() {
      const selectEl = document.getElementById('uploadExistingDocSelect');
      if (!selectEl) return;
      const doc = documentsData.find(d => d.id === selectEl.value);
      if (!doc) return;

      document.getElementById('uploadTargetEvalType').value = doc.evalType;
      document.getElementById('uploadTargetAreaTag').value = doc.areaTag;
      document.getElementById('uploadTargetRevNo').value = getNextRevNoString(doc.revNo);
      document.getElementById('uploadTargetRevDate').value = new Date().toISOString().slice(0, 10);
    }

    function handleUploadModeChange() {
      let checkedRadio = document.querySelector('input[name="uploadModeRadio"]:checked');
      // A completely empty risk library has no document to replace or append to.
      // Start the first real workbook as a new document instead of allowing an
      // invalid replacement attempt against a demo/empty selection.
      if (documentsData.length === 0 && checkedRadio?.value !== 'new') {
        checkedRadio = document.querySelector('input[name="uploadModeRadio"][value="new"]');
        if (checkedRadio) checkedRadio.checked = true;
      }
      const mode = checkedRadio ? checkedRadio.value : 'new';

      ['replace', 'append', 'new'].forEach(m => {
        const lbl = document.getElementById('modeLabel_' + m);
        if (lbl) {
          lbl.className = (m === mode)
            ? 'flex items-start gap-2.5 p-3 rounded-xl border-2 border-[#1d6ce0] bg-white cursor-pointer transition shadow-2xs'
            : 'flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer transition opacity-80 hover:opacity-100';
        }
      });

      const existingCol = document.getElementById('existingDocSelectCol');
      const titleInput = document.getElementById('uploadTargetDocTitle');

      if (mode === 'new') {
        if (existingCol) existingCol.classList.add('hidden');
        if (titleInput) {
          titleInput.placeholder = '신규 문서 제목 입력 (비워두면 파일명 사용)';
        }
        document.getElementById('uploadTargetRevNo').value = 'Rev.0 (최초)';
      } else {
        if (existingCol) existingCol.classList.remove('hidden');
        if (titleInput) {
          titleInput.placeholder = '기존 제목 유지 (변경 시에만 입력)';
        }
        handleExistingDocSelectChange();
      }
    }

    function closeAdminModal() {
      document.getElementById('adminModal').classList.add('hidden');
    }

    function switchAdminTab(tabName) {
      ['excel', 'manual', 'users'].forEach(t => {
        const tabEl = document.getElementById('adminTab_' + t);
        const btnEl = document.getElementById('adminTabBtn_' + t);
        if (t === tabName) {
          tabEl.classList.remove('hidden');
          btnEl.className = 'px-4 py-2 rounded-lg text-xs sm:text-sm font-bold bg-[#1d6ce0] text-white transition';
        } else {
          tabEl.classList.add('hidden');
          btnEl.className = 'px-4 py-2 rounded-lg text-xs sm:text-sm font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 transition';
        }
      });
    }

    function handleCustomLogoUpload(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (evt) {
        const customImg = document.getElementById('customHeaderLogoImg');
        const defaultSvg = document.getElementById('defaultHeaderLogoSvg');
        customImg.src = evt.target.result;
        customImg.classList.remove('hidden');
        defaultSvg.classList.add('hidden');
        showToast('상단 로고가 업로드하신 이미지 파일로 변경되었습니다!');
      };
      reader.readAsDataURL(file);
    }

    // File import and export: risk-import.js / risk-excel.js

    function handleManualItemImageChange(e) {
      const file = e.target.files[0];
      const label = document.getElementById('manualImageFileNameLabel');
      if (!file) {
        pendingManualImageDataUrl = null;
        pendingManualImageName = null;
        if (label) label.textContent = '선택된 파일 없음';
        return;
      }
      const reader = new FileReader();
      reader.onload = function (evt) {
        pendingManualImageDataUrl = evt.target.result;
        pendingManualImageName = file.name;
        if (label) label.textContent = `첨부됨: ${file.name}`;
      };
      reader.readAsDataURL(file);
    }

    function handleManualAddItem(e) {
      e.preventDefault();
      if (!requireServerAdmin()) return;
      const docName = document.getElementById('newDocName').value.trim();
      const areaTag = document.getElementById('newAreaTag').value.trim();
      const evalType = document.getElementById('newEvalType').value;
      const taskTitle = document.getElementById('newTaskTitle').value.trim();
      const causeObj = document.getElementById('newCauseObj').value.trim();
      const hazardText = document.getElementById('newHazardText').value.trim();
      const measureText = document.getElementById('newMeasureText').value.trim();
      const itemNo = document.getElementById('newItemNo').value.trim();
      const pageNo = document.getElementById('newPageNo').value.trim();
      const rowNo = document.getElementById('newRowNo').value.trim();

      let docObj = documentsData.find(d => d.title === docName);
      if (!docObj) {
        docObj = {
          id: 'doc-' + Date.now(),
          title: docName,
          evalType,
          areaTag,
          displayCount: 1,
          fileName: pendingManualImageName || `${docName}.xlsx`,
          revNo: 'Rev.1',
          revDate: new Date().toISOString().slice(0, 10)
        };
        documentsData.unshift(docObj);
      } else {
        docObj.displayCount += 1;
      }

      riskItemsData.unshift({
        id: 'item-' + Date.now(),
        docId: docObj.id,
        docName: docObj.title,
        evalType,
        areaTag,
        taskTitle,
        causeObj,
        hazardText,
        measureText,
        itemNo,
        pageNo,
        duplicateInfo: '',
        fileName: pendingManualImageName || docObj.fileName,
        sheetName: pendingManualImageDataUrl ? '작업장평가_원본이미지' : '웹 직접입력',
        rowNo,
        revInfo: '웹 등록',
        approvalDate: new Date().toISOString().slice(0, 10),
        imageFileName: pendingManualImageName || '',
        imageUrl: pendingManualImageDataUrl || ''
      });

      document.getElementById('newTaskTitle').value = '';
      document.getElementById('newCauseObj').value = '';
      document.getElementById('newHazardText').value = '';
      document.getElementById('newMeasureText').value = '';
      pendingManualImageDataUrl = null;
      pendingManualImageName = null;
      const label = document.getElementById('manualImageFileNameLabel');
      if (label) label.textContent = '선택된 파일 없음';

      selectedDocumentId = docObj.id;
      closeAdminModal();
      renderAll();
      showToast(`'${taskTitle}' 항목이 성공적으로 등록되었습니다.`);
    }

    function renderUserList() {
      const q = (document.getElementById('userSearchInput')?.value || '').trim().toLowerCase();
      const tbody = document.getElementById('userTableBody');
      const pendingCount = authorizedUsers.filter(u => u.status === 'pending').length;

      const adminPendingSummary = document.getElementById('adminPendingSummaryBadge');
      if (adminPendingSummary) {
        adminPendingSummary.textContent = `🔔 승인 대기 ${pendingCount}명`;
        adminPendingSummary.className = pendingCount > 0
          ? 'px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold'
          : 'px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-xs font-semibold';
      }

      if (!tbody) return;

      const filtered = authorizedUsers.filter(u =>
        u.name.toLowerCase().includes(q) ||
        u.birth.includes(q) ||
        u.dept.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );

      tbody.innerHTML = filtered.map(u => {
        let statusBadge = '';
        if (u.status === 'pending') {
          statusBadge = `<span class="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-300 text-xs font-extrabold animate-pulse">⏳ 승인 대기중 (열람불가)</span>`;
        } else if (u.allowed) {
          statusBadge = `<span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">✅ 승인됨 (열람허용)</span>`;
        } else {
          statusBadge = `<span class="px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200 text-xs font-bold">⛔ 접속 차단됨</span>`;
        }

        return `
        <tr class="${u.status === 'pending' ? 'bg-amber-50/40' : 'hover:bg-slate-50'}">
          <td class="py-3 px-4 font-bold text-slate-800">${sheDisplayText(u.name)}</td>
          <td class="py-3 px-4 text-slate-600 font-mono text-xs">${sheDisplayText(u.birth)}</td>
          <td class="py-3 px-4 text-slate-600">${sheDisplayText(u.dept)} · <span class="text-slate-400">${sheDisplayText(u.role)}</span></td>
          <td class="py-3 px-4">
            ${u.isAdmin
              ? `<span class="px-2.5 py-1 rounded-md bg-blue-50 text-[#1d6ce0] border border-blue-200 text-xs font-extrabold">🛡️ 서버관리자 (수정 가능)</span>`
              : `<span class="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">🔒 일반 열람 전용 (수정 불가)</span>`
            }
          </td>
          <td class="py-3 px-4">
            ${statusBadge}
          </td>
          <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
            ${u.status === 'pending' ? `
              <button onclick="approvePendingUser('${sheInlineId(u.id)}')" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-2xs transition">
                ✓ 가입 승인
              </button>
            ` : `
              <button onclick="toggleUserAccess('${sheInlineId(u.id)}')" class="px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${u.allowed ? 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'}">
                ${u.allowed ? '권한차단' : '승인허용'}
              </button>
            `}
            <button onclick="openUserEditModal('${sheInlineId(u.id)}')" class="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#1d6ce0] border border-blue-200 text-xs font-bold transition">
              ✎ 정보수정
            </button>
            <button onclick="deleteUserById('${sheInlineId(u.id)}')" class="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold transition">
              🗑️ 삭제
            </button>
            <button onclick="switchActiveUser('${sheInlineId(u.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition">
              전환
            </button>
          </td>
        </tr>
      `;
      }).join('');
    }

    function openUserEditModal(userId) {
      if (!requireServerAdmin()) return;
      const user = authorizedUsers.find(u => u.id === userId);
      if (!user) return;
      currentEditingUserId = userId;

      document.getElementById('editUserNameInput').value = user.name;
      document.getElementById('editUserBirthInput').value = user.birth;
      document.getElementById('editUserDeptInput').value = user.dept;
      document.getElementById('editUserRoleInput').value = user.role;
      document.getElementById('editUserAdminSelect').value = user.isAdmin ? 'admin' : 'viewer';
      document.getElementById('editUserStatusSelect').value = user.status || (user.allowed ? 'approved' : 'blocked');

      document.getElementById('userEditModal').classList.remove('hidden');
    }

    function closeUserEditModal() {
      document.getElementById('userEditModal').classList.add('hidden');
      currentEditingUserId = null;
    }

    function saveUserEditForm(e) {
      e.preventDefault();
      if (!requireServerAdmin()) return;
      const user = authorizedUsers.find(u => u.id === currentEditingUserId);
      if (!user) return;

      const newName = document.getElementById('editUserNameInput').value.trim();
      const newBirth = normalizeBirthDate(document.getElementById('editUserBirthInput').value.trim());
      const newDept = document.getElementById('editUserDeptInput').value.trim();
      const newRole = document.getElementById('editUserRoleInput').value.trim();
      const adminVal = document.getElementById('editUserAdminSelect').value;
      const statusVal = document.getElementById('editUserStatusSelect').value;

      // 최소 1명의 서버관리자는 유지하도록 보호
      const otherAdmins = authorizedUsers.filter(u => u.id !== user.id && u.isAdmin && u.allowed);
      if (otherAdmins.length === 0 && (adminVal !== 'admin' || statusVal !== 'approved')) {
        showToast('⚠️ 최소 1명의 활성 서버관리자 계정은 반드시 유지되어야 합니다.');
        return;
      }

      user.name = newName;
      user.birth = newBirth;
      user.dept = newDept;
      user.role = newRole;
      user.isAdmin = (adminVal === 'admin');
      user.status = statusVal;
      user.allowed = (statusVal === 'approved');

      saveUsersToStorage();
      closeUserEditModal();
      renderUserList();
      updateCurrentUserHeader();
      renderAll();
      showToast(`✅ [${user.name} (${user.birth})] 님의 인원 정보가 수정되었습니다.`);
    }

    function deleteUserById(userId) {
      if (!requireServerAdmin()) return;
      const target = authorizedUsers.find(u => u.id === userId);
      if (!target) return;

      // 유일한 서버관리자 삭제 방지
      const remainingAdmins = authorizedUsers.filter(u => u.id !== userId && u.isAdmin && u.allowed);
      if (target.isAdmin && remainingAdmins.length === 0) {
        showToast('⚠️ 유일한 서버관리자 계정은 삭제할 수 없습니다. [✎ 정보수정]으로 이름을 변경해 주세요!');
        return;
      }

      authorizedUsers = authorizedUsers.filter(u => u.id !== userId);
      if (currentLoggedInUser && currentLoggedInUser.id === userId) {
        currentLoggedInUser = remainingAdmins[0] || authorizedUsers[0];
      }

      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      renderAll();
      showToast(`🗑️ [${target.name} (${target.birth})] 인원이 명단에서 삭제되었습니다.`);
    }

    function clearSampleTestUsers() {
      if (!requireServerAdmin()) return;
      const primaryAdmin = authorizedUsers.find(u => u.isAdmin && u.allowed) || authorizedUsers[0];
      const beforeCount = authorizedUsers.length;
      authorizedUsers = [primaryAdmin];
      currentLoggedInUser = primaryAdmin;

      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      renderAll();
      showToast(`🧹 테스트 인원 ${beforeCount - 1}명이 일괄 삭제되었습니다. 서버관리자(${primaryAdmin.name})의 [✎ 정보수정]을 눌러 본인 이름으로 변경하세요!`);
    }

    function approvePendingUser(userId) {
      if (!requireServerAdmin()) return;
      const user = authorizedUsers.find(u => u.id === userId);
      if (!user) return;
      user.allowed = true;
      user.status = 'approved';
      user.role = '일반 기술인 (승인완료)';
      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      showToast(`✅ ${user.name}(${user.birth}) 님의 가입이 승인되어 이제 위험성평가 열람이 가능합니다!`);
    }

    function approveAllPendingUsers() {
      if (!requireServerAdmin()) return;
      let count = 0;
      authorizedUsers.forEach(u => {
        if (u.status === 'pending') {
          u.allowed = true;
          u.status = 'approved';
          u.role = '일반 기술인 (승인완료)';
          count++;
        }
      });
      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      if (count > 0) {
        showToast(`✅ 승인 대기 중이던 ${count}명의 열람 권한이 일괄 승인되었습니다!`);
      } else {
        showToast(`현재 승인 대기 중인 인원이 없습니다.`);
      }
    }

    function toggleUserAdminRole(userId) {
      if (!requireServerAdmin()) return;
      const user = authorizedUsers.find(u => u.id === userId);
      if (!user) return;
      user.isAdmin = !user.isAdmin;
      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      renderAll();
      showToast(`${user.name} 님의 권한 등급이 [${user.isAdmin ? '서버관리자 (수정 가능)' : '일반 열람 전용 (수정 불가)'}]로 변경되었습니다.`);
    }

    function toggleUserAccess(userId) {
      if (!requireServerAdmin()) return;
      const user = authorizedUsers.find(u => u.id === userId);
      if (!user) return;
      user.allowed = !user.allowed;
      user.status = user.allowed ? 'approved' : 'blocked';
      saveUsersToStorage();
      renderUserList();
      updateCurrentUserHeader();
      showToast(`${user.name}(${user.birth}) 님의 접속 권한이 [${user.allowed ? '승인(허용)' : '회수(차단)'}] 상태로 변경되었습니다.`);
    }

    function handleAddUser(e) {
      e.preventDefault();
      if (!requireServerAdmin()) return;
      const name = document.getElementById('addUserName').value.trim();
      const birth = normalizeBirthDate(document.getElementById('addUserBirth').value.trim());
      const dept = document.getElementById('addUserDept').value.trim();
      const role = document.getElementById('addUserRole').value.trim();
      const adminType = document.getElementById('addUserAdminType').value;

      authorizedUsers.unshift({
        id: 'u-' + Date.now(),
        name,
        birth,
        dept,
        role,
        allowed: true,
        status: 'approved',
        isAdmin: adminType === 'admin'
      });

      document.getElementById('addUserName').value = '';
      document.getElementById('addUserBirth').value = '';
      document.getElementById('addUserDept').value = '';
      document.getElementById('addUserRole').value = '';

      saveUsersToStorage();
      renderUserList();
      showToast(`${name}(${birth}) 님이 사전 승인되어 즉시 열람 가능하도록 등록되었습니다.`);
    }

    function openLoginSwitchModal() {
      const container = document.getElementById('switchUserListContainer');
      container.innerHTML = authorizedUsers.map(u => {
        let badgeHtml = '';
        if (u.status === 'pending') {
          badgeHtml = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-300">⏳ 승인 대기중</span>`;
        } else if (!u.allowed) {
          badgeHtml = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-600 border border-red-200">⛔ 접속 차단됨</span>`;
        } else if (u.isAdmin) {
          badgeHtml = `<span class="px-2.5 py-1 rounded-full text-xs font-extrabold bg-blue-50 text-[#1d6ce0] border border-blue-200">🛡️ 서버관리자 (수정 가능)</span>`;
        } else {
          badgeHtml = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">🔒 열람 전용 (승인됨)</span>`;
        }

        return `
        <div onclick="switchActiveUser('${sheInlineId(u.id)}')" class="p-3.5 rounded-xl border ${currentLoggedInUser.id === u.id ? 'border-[#1d6ce0] bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50'} flex items-center justify-between cursor-pointer transition">
          <div>
            <div class="text-sm font-bold text-slate-800">${sheDisplayText(u.name)} <span class="text-xs font-mono text-slate-400 font-normal">(${sheDisplayText(u.birth)})</span></div>
            <div class="text-xs text-slate-500 mt-0.5">${sheDisplayText(u.dept)} · <strong>${sheDisplayText(u.role)}</strong></div>
          </div>
          ${badgeHtml}
        </div>
      `;
      }).join('');
      document.getElementById('loginSwitchModal').classList.remove('hidden');
    }

    function closeLoginSwitchModal() {
      document.getElementById('loginSwitchModal').classList.add('hidden');
    }

    function switchActiveUser(userId) {
      const user = authorizedUsers.find(u => u.id === userId);
      if (!user) return;
      currentLoggedInUser = user;
      closeLoginSwitchModal();
      closeAdminModal();
      updateCurrentUserHeader();
      renderAll();
      if (user.allowed) {
        showToast(user.isAdmin
          ? `🛡️ [${user.name} - 서버관리자]로 전환되었습니다. 모든 데이터 수정이 가능합니다.`
          : `🔒 [${user.name} - ${user.role}]로 전환되었습니다. 열람 전용 모드로 모든 수정 버튼이 숨겨집니다.`
        );
      }
    }

    function updateCurrentUserHeader() {
      // V24 server identity is authoritative, even after legacy redraws.
      if (window.SHESEC) {
        const v = window.SHESEC.profile;
        const active = v?.status === 'approved' &&
          (!v.maintenance || v.role === 'super_admin');
        const badge = document.getElementById('currentUserBadge');
        const roleBadge = document.getElementById('currentUserRoleBadge');
        const dot = document.getElementById('currentUserDot');
        if (badge) badge.textContent = active
          ? '접속중: ' + (v.name || v.login_id) : '로그인 필요';
        if (roleBadge) {
          roleBadge.textContent = !active ? '미로그인'
            : v.role === 'super_admin' ? '최고관리자'
            : v.role === 'admin' ? '관리자'
            : v.role === 'viewer_admin' ? '조회관리자'
            : '일반 사용자';
          roleBadge.className = active && v.role === 'super_admin'
            ? 'px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-blue-600 text-white'
            : 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700';
        }
        if (dot) dot.className = 'w-2 h-2 rounded-full ' +
          (active ? 'bg-emerald-500' : 'bg-slate-400');
        document.getElementById('accessDeniedOverlay')?.classList.add('hidden');
        return;
      }
      const badge = document.getElementById('currentUserBadge');
      const roleBadge = document.getElementById('currentUserRoleBadge');
      const dot = document.getElementById('currentUserDot');
      const overlay = document.getElementById('accessDeniedOverlay');
      const overlayTitle = document.getElementById('deniedOverlayTitle');
      const overlayIconBox = document.getElementById('deniedOverlayIconBox');
      const deniedInfo = document.getElementById('deniedUserInfo');

      badge.textContent = `접속중: ${currentLoggedInUser.name}`;

      if (currentLoggedInUser.isAdmin && currentLoggedInUser.allowed) {
        roleBadge.textContent = '서버관리자';
        roleBadge.className = 'px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#1d6ce0] text-white';
      } else if (currentLoggedInUser.allowed) {
        roleBadge.textContent = '열람전용 (수정불가)';
        roleBadge.className = 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700';
      } else if (currentLoggedInUser.status === 'pending') {
        roleBadge.textContent = '승인대기';
        roleBadge.className = 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800';
      } else {
        roleBadge.textContent = '접속차단';
        roleBadge.className = 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-600';
      }

      if (currentLoggedInUser.allowed) {
        dot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        overlay.classList.add('hidden');
      } else if (currentLoggedInUser.status === 'pending') {
        dot.className = 'w-2 h-2 rounded-full bg-amber-500';
        if (overlayTitle) overlayTitle.textContent = '서버관리자 가입 승인 대기 중입니다';
        if (overlayIconBox) overlayIconBox.className = 'w-16 h-16 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-5';
        deniedInfo.innerHTML = `<strong>${sheDisplayText(currentLoggedInUser.name)} (${sheDisplayText(currentLoggedInUser.birth)} / ${sheDisplayText(currentLoggedInUser.dept)})</strong> 님의 열람 신청이 정상 접수되었습니다.<br/>서버관리자가 권한 페이지에서 <strong>[가입 승인]</strong>을 완료한 후 열람하실 수 있습니다.`;
        overlay.classList.remove('hidden');
      } else {
        dot.className = 'w-2 h-2 rounded-full bg-red-500';
        if (overlayTitle) overlayTitle.textContent = '접속 권한이 제한되었습니다';
        if (overlayIconBox) overlayIconBox.className = 'w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-5';
        deniedInfo.innerHTML = `<strong>${sheDisplayText(currentLoggedInUser.name)} (${sheDisplayText(currentLoggedInUser.birth)} / ${sheDisplayText(currentLoggedInUser.dept)})</strong> 님은 관리자에 의해 접속 권한이 제한(차단)된 상태입니다.<br/>안전관리 시스템 열람이 불가능합니다.`;
        overlay.classList.remove('hidden');
      }
    }

    let toastTimer = null;
    function showToast(msg) {
      const toast = document.getElementById('toastMessage');
      const text = document.getElementById('toastText');
      if (!toast || !text) return;
      text.textContent = msg;
      toast.classList.remove('hidden');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.classList.add('hidden');
      }, 3500);
    }

// [v25 최적화] 초기 7,686건 옛 샘플 파일 렌더링을 원천 차단하고 DB 로드 후 즉시 본 데이터만 렌더링합니다.
  document.addEventListener('DOMContentLoaded', () => {
    try { if (typeof renderUserList === "function") renderUserList(); } catch (e) {}
    try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}
  });

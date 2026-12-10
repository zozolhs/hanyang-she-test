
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

    let activeExcelWorkbook = null;
    let activeExcelFileName = '';
    let activeExcelSheetRowsMap = {};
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

    function handleUnifiedFileUpload(event) {
      if (!requireServerAdmin()) return;
      const files = Array.from(event.target.files || []);
      if (files.length === 0) return;

      const firstFile = files[0];
      const ext = firstFile.name.split('.').pop().toLowerCase();

      if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) {
        handleImageFilesUpload(files);
      } else if (ext === 'pdf') {
        handlePdfFileUpload(firstFile);
      } else {
        handleExcelFileUpload(firstFile);
      }
      event.target.value = '';
    }

    // The legacy standalone workplace-image upload route is retired.
    // Keep an explicit safe fallback for stale browser actions.
    function handleImageFilesUpload() {
      alert('기존 작업장 평가서 업로드 기능은 종료됐습니다. ONE-PAGE 수시 위험성평가에서 등록해 주세요.');
      return false;
    }

    function applyUploadedItemsByMode({ fileName, defaultDocTitle, evalType, areaTag, revNo, revDate, newItems }) {
      const checkedRadio = document.querySelector('input[name="uploadModeRadio"]:checked');
      const mode = checkedRadio ? checkedRadio.value : 'replace';
      const selectEl = document.getElementById('uploadExistingDocSelect');
      const selectedExistingId = selectEl ? selectEl.value : null;
      const customTitle = document.getElementById('uploadTargetDocTitle').value.trim();

      let targetDoc = null;

      if ((mode === 'replace' || mode === 'append') && selectedExistingId) {
        targetDoc = documentsData.find(d => d.id === selectedExistingId);
      }

      if (targetDoc && mode === 'replace') {
        riskItemsData = riskItemsData.filter(item => item.docId !== targetDoc.id);
        if (customTitle) targetDoc.title = customTitle;
        targetDoc.evalType = evalType;
        targetDoc.areaTag = areaTag;
        targetDoc.fileName = fileName;
        targetDoc.revNo = revNo;
        targetDoc.revDate = revDate;
        targetDoc.displayCount = newItems.length;

        if (!targetDoc.revHistory) targetDoc.revHistory = [];
        targetDoc.revHistory.unshift({
          revNo: revNo,
          revDate: revDate,
          fileName: fileName,
          note: `기존 데이터 삭제 후 개정 파일(${newItems.length}건)로 덮어쓰기 교체`
        });

        const prepared = newItems.map((item, idx) => ({
          ...item,
          id: 'item-rep-' + Date.now() + '-' + idx,
          docId: targetDoc.id,
          docName: targetDoc.title
        }));
        riskItemsData = prepared.concat(riskItemsData);

        selectedDocumentId = targetDoc.id;
        document.getElementById('uploadTargetDocTitle').value = '';
        cancelExcelMapper();
        closeAdminModal();
        renderAll();
        showToast(`🔄 [${targetDoc.title}]의 기존 구버전 데이터를 삭제하고 새 개정본(${revNo} · ${newItems.length}건)으로 교체했습니다!`);
      } else if (targetDoc && mode === 'append') {
        if (customTitle) targetDoc.title = customTitle;
        targetDoc.evalType = evalType;
        targetDoc.areaTag = areaTag;
        targetDoc.fileName = fileName;
        targetDoc.revNo = revNo;
        targetDoc.revDate = revDate;
        targetDoc.displayCount = (Number(targetDoc.displayCount) || 0) + newItems.length;

        if (!targetDoc.revHistory) targetDoc.revHistory = [];
        targetDoc.revHistory.unshift({
          revNo: revNo,
          revDate: revDate,
          fileName: fileName,
          note: `기존 항목 유지 + 신규 ${newItems.length}건 누적 추가`
        });

        const prepared = newItems.map((item, idx) => ({
          ...item,
          id: 'item-app-' + Date.now() + '-' + idx,
          docId: targetDoc.id,
          docName: targetDoc.title
        }));
        riskItemsData = prepared.concat(riskItemsData);

        selectedDocumentId = targetDoc.id;
        document.getElementById('uploadTargetDocTitle').value = '';
        cancelExcelMapper();
        closeAdminModal();
        renderAll();
        showToast(`➕ [${targetDoc.title}]에 새 항목 ${newItems.length}건이 누적 추가되었습니다! (${revNo})`);
      } else {
        const finalTitle = customTitle || defaultDocTitle;
        const newDocId = 'doc-' + Date.now();
        targetDoc = {
          id: newDocId,
          title: finalTitle,
          evalType: evalType,
          areaTag: areaTag,
          displayCount: newItems.length,
          fileName: fileName,
          revNo: revNo,
          revDate: revDate,
          revHistory: [
            { revNo: revNo, revDate: revDate, fileName: fileName, note: '신규 문서 파일 업로드 등록' }
          ]
        };
        documentsData.unshift(targetDoc);

        const prepared = newItems.map((item, idx) => ({
          ...item,
          id: 'item-new-' + Date.now() + '-' + idx,
          docId: targetDoc.id,
          docName: targetDoc.title
        }));
        riskItemsData = prepared.concat(riskItemsData);

        selectedDocumentId = targetDoc.id;
        document.getElementById('uploadTargetDocTitle').value = '';
        cancelExcelMapper();
        closeAdminModal();
        renderAll();
        showToast(`🆕 신규 문서 [${targetDoc.title}] (${revNo} · ${newItems.length}건)가 등록되었습니다!`);
      }
    }

    let pdfCloudImportBusy = false;
    async function commitPdfRiskImport(items, file, title, evalType, areaTag, revNo, revDate) {
      if (!requireServerAdmin() || pdfCloudImportBusy) return;
      if(!window.SHESEC?.importSafetyDocument)
        throw new Error('최신 서버 저장 모듈이 없습니다. Ctrl+Shift+R로 새로고침하세요.');
      let mode = document.querySelector('input[name="uploadModeRadio"]:checked')?.value || 'new';
      const selectedId = document.getElementById('uploadExistingDocSelect')?.value || '';
      const selected = documentsData.find(d => d.id === selectedId);
      if(mode!=='new' && !selected) {
        if(documentsData.length===0) mode='new';
        else throw new Error('기존 문서 선택이 오래되었습니다. 새로고침한 후 다시 선택하세요.');
      }
      const norm=v=>String(v||'').trim().toLocaleLowerCase('ko');
      const match=documentsData.find(d=>
        norm(d.evalType)===norm(evalType) && norm(d.areaTag)===norm(areaTag) &&
        (norm(d.title)===norm(title) || norm(d.fileName)===norm(file.name))
      );
      const earlier=mode==='replace'?selected:mode==='new'?match:null;
      const oldCount=Number(earlier?.displayCount||0);
      let confirmLargeReplacement=false;
      if(earlier && oldCount>=100 && items.length<oldCount*0.8) {
        if(!window.confirm(
          '⚠️ PDF 최신본 교체로 위험성평가 항목이 감소합니다.\n' +
          '기존 '+oldCount+'건 → PDF 추출 '+items.length+'건\n' +
          '작업명과 안전대책이 원본에 맞는지 검토한 후 확인을 누르세요.'
        )) return;
        confirmLargeReplacement=true;
      }
      if(!window.confirm('PDF에서 '+items.length.toLocaleString()+'건을 추출했습니다.\n'+
        '원본 대조를 마쳤을 때만 서버 저장을 진행하세요.\n'+
        '미리보기: '+items.slice(0,2).map(x=>x.taskTitle).join(' / ')))return;
      pdfCloudImportBusy=true;
      const status=document.getElementById('sheSafetySyncStatus');
      try{
        const saved=await window.SHESEC.importSafetyDocument({
          items,mode,targetDocId:selectedId,
          document:{
            title:mode==='new'&&match?match.title:title,
            evalType,areaTag,revNo,revDate,
            fileName:file.name,confirmLargeReplacement
          }
        },(part,total)=>{
          if(status)status.textContent='PDF 자료 서버 전송 '+part+'/'+total;
        });
        if(status)status.textContent='✅ PDF 서버 저장 '+saved.imported_items+'건';
        closeAdminModal();
        try {
          await window.sheV32.reloadSafetyDataReadOnly();
          selectedDocumentId=saved.doc_id;
          renderAll();
          showToast('✅ PDF 위험성평가 최신본 서버 반영: '+saved.imported_items+'건');
        }catch(err){
          alert('PDF '+saved.imported_items+'건은 서버에 저장됐습니다. 화면을 새로고침하여 확인하세요.');
        }
      }finally{pdfCloudImportBusy=false;}
    }

    async function handlePdfFileUpload(file) {
      const progressBox = document.getElementById('uploadProgressBox');
      const progressText = document.getElementById('uploadProgressText');
      const progressPercent = document.getElementById('uploadProgressPercent');
      const progressBar = document.getElementById('uploadProgressBar');

      progressBox.classList.remove('hidden');
      progressText.textContent = `PDF 파일(${file.name}) 텍스트 추출 중...`;
      progressPercent.textContent = '10%';
      progressBar.style.width = '10%';

      let pdf=null,loadingTask=null;
      try {
        const pdfLib=await window.EHSLibs.ensure("pdfjs");
        pdfLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        if(!requireServerAdmin()){progressBox.classList.add("hidden");return;}
        const arrayBuffer = await file.arrayBuffer();
        loadingTask=window.pdfjsLib.getDocument({ data: arrayBuffer });
        pdf=await loadingTask.promise;
        const totalPages = pdf.numPages;

        const customTitle = document.getElementById('uploadTargetDocTitle').value.trim();
        const targetEvalType = document.getElementById('uploadTargetEvalType').value;
        const targetArea = document.getElementById('uploadTargetAreaTag').value.trim() || 'HANYANG';
        const targetRevNo = document.getElementById('uploadTargetRevNo').value.trim() || 'Rev.1';
        const targetRevDate = document.getElementById('uploadTargetRevDate').value || '2026-11-11';
        const docTitle = customTitle || file.name.replace(/\.[^/.]+$/, '');

        const extractedItems = [];

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          const pct = Math.round((pageNum / totalPages) * 100);
          progressPercent.textContent = `${pct}%`;
          progressBar.style.width = `${pct}%`;
          progressText.textContent = `PDF ${pageNum} / ${totalPages} 페이지 분석 중...`;

          const page = await pdf.getPage(pageNum);
          let textContent;
          try {textContent=await page.getTextContent();}
          finally {try{page.cleanup();}catch(cleanupError){console.warn('PDF page cleanup:',cleanupError?.message);}}
          const rawStrings = textContent.items.map(i => i.str.trim()).filter(Boolean);
          const fullPageText = rawStrings.join(' ');

          if (!fullPageText) continue;

          const chunks = fullPageText
            .split(/(?:■|●|▶|•|\d+\)|\b\d+\.\s)/)
            .map(s => s.trim())
            .filter(s => s.length >= 10);

          const segments = chunks.length > 0 ? chunks.slice(0, 6) : [fullPageText];

          segments.forEach((seg, sIdx) => {
            const shortTitle = seg.slice(0, 28).replace(/\s+/g, ' ').trim() || `${docTitle} (${pageNum}P 작업항목)`;
            extractedItems.push({
              evalType: targetEvalType,
              areaTag: targetArea,
              taskTitle: shortTitle,
              causeObj: 'PDF 문서 추출',
              hazardText: '작업 중 위험요인 (PDF 원문 참조)',
              measureText: seg.slice(0, 320),
              itemNo: `${extractedItems.length + 1}번 항목`,
              pageNo: `${pageNum}페이지`,
              duplicateInfo: '',
              fileName: file.name,
              sheetName: 'PDF 본문',
              rowNo: `${sIdx + 1}절`,
              revInfo: targetRevNo,
              approvalDate: targetRevDate
            });
          });
        }

        if (extractedItems.length === 0) {
          throw new Error('PDF에서 추출 가능한 평가 항목이 없습니다. 스캔 PDF를 임의의 안전대책으로 변환하지 않습니다.');
        }
        progressBox.classList.add('hidden');
        await commitPdfRiskImport(extractedItems,file,docTitle,targetEvalType,
          targetArea,targetRevNo,targetRevDate);
      } catch (err) {
        progressBox.classList.add('hidden');
        alert('PDF 분석 또는 저장 실패: '+(err?.message || '파일을 확인하세요.')+'\n서버의 기존 자료는 임의로 변경하지 않았습니다.');
      } finally {
        try {if(pdf)await pdf.destroy();else if(loadingTask)await loadingTask.destroy();}
        catch(cleanupError){console.warn('PDF document cleanup:',cleanupError?.message);}
      }
    }

    function simulateSamplePdfUpload() {
      alert('시연용 위험성평가 데이터 생성 기능은 비활성화되었습니다. 실제 승인 파일을 업로드하세요.');
      return;
      if (!requireServerAdmin()) return;
      const customTitle = document.getElementById('uploadTargetDocTitle').value.trim();
      const targetEvalType = document.getElementById('uploadTargetEvalType').value;
      const targetArea = document.getElementById('uploadTargetAreaTag').value.trim() || 'HANYANG';
      const targetRevNo = document.getElementById('uploadTargetRevNo').value.trim() || 'Rev.4';
      const targetRevDate = document.getElementById('uploadTargetRevDate').value || '2026-11-11';
      const pdfDocTitle = customTitle || 'HANYANG P4 클린룸 배관 및 덕트 설치 위험성평가';
      const pdfFileName = `${pdfDocTitle}_${targetRevNo}.pdf`;

      const samplePdfItems = [
        {
          evalType: targetEvalType,
          areaTag: targetArea,
          taskTitle: '클린룸 상부 천장 덕트 개구부 작업 (개정 반영)',
          causeObj: '천장 개구부 / 고소작업',
          hazardText: '추락 / 개구부 발빠짐',
          measureText: '천장 그레이팅 및 블라인드 패널 개방 작업 시 2인 1조 작업 원칙 준수, 개구부 주변 안전난간대 설치 및 안전대 고리 상부 생명줄 체결 철저',
          itemNo: '1번 항목',
          pageNo: '1페이지',
          duplicateInfo: '',
          fileName: pdfFileName,
          sheetName: 'PDF 본문 1P',
          rowNo: '3행',
          revInfo: targetRevNo,
          approvalDate: targetRevDate
        },
        {
          evalType: targetEvalType,
          areaTag: targetArea,
          taskTitle: '중량 배관 스풀(Spool) 체인블록 인양 (개정 반영)',
          causeObj: '체인블록 / 슬링벨트',
          hazardText: '중량물 낙하 / 협착',
          measureText: '체인블록 정격하중 초과 인양 절대 금지, 작업 전 슬링벨트 마모·손상 상태 점검 및 인양 반경 하부 근로자 출입 통제',
          itemNo: '2번 항목',
          pageNo: '2페이지',
          duplicateInfo: '',
          fileName: pdfFileName,
          sheetName: 'PDF 본문 2P',
          rowNo: '7행',
          revInfo: targetRevNo,
          approvalDate: targetRevDate
        }
      ];

      applyUploadedItemsByMode({
        fileName: pdfFileName,
        defaultDocTitle: pdfDocTitle,
        evalType: targetEvalType,
        areaTag: targetArea,
        revNo: targetRevNo,
        revDate: targetRevDate,
        newItems: samplePdfItems
      });
    }

    // [개선 1] A1(0,0)부터 전체 시트 좌표를 고정하여 추출하고, 세로 병합된 모든 셀에 시작 값을 정확히 채워 넣는 2D 추출기
    function extract2DRowsWithUnmergedCells(worksheet) {
      if (!worksheet || !worksheet['!ref']) return [];
      const refRange = XLSX.utils.decode_range(worksheet['!ref']);
      const fullRange = { s: { r: 0, c: 0 }, e: refRange.e };
      const rawRows = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        defval: '',
        blankrows: true,
        range: fullRange
      });

      const merges = worksheet['!merges'] || [];
      merges.forEach(m => {
        // 병합 영역 내에서 실제 텍스트가 들어있는 시작 값을 탐색
        let startVal = '';
        for (let r = m.s.r; r <= m.e.r; r++) {
          for (let c = m.s.c; c <= m.e.c; c++) {
            const v = (rawRows[r] && rawRows[r][c] !== undefined && rawRows[r][c] !== '') ? String(rawRows[r][c]).trim() : '';
            if (v !== '') {
              startVal = rawRows[r][c];
              break;
            }
          }
          if (startVal !== '') break;
        }

        if (startVal !== '') {
          // 세로 방향(m.s.r ~ m.e.r)으로 병합된 모든 행의 시작 열(m.s.c)에 값을 채워 넣어 단계별 작업명/기인물/위험요인 누락을 방지합니다.
          for (let r = m.s.r; r <= m.e.r; r++) {
            if (!rawRows[r]) rawRows[r] = [];
            if (rawRows[r][m.s.c] === '' || rawRows[r][m.s.c] === undefined) {
              rawRows[r][m.s.c] = startVal;
            }
          }
        }
      });
      return rawRows;
    }

    function cleanHeaderToken(str) {
      return String(str || '').replace(/[\s\r\n\t·ㆍ()\[\]\-_\/:,.\d]/g, '').toLowerCase();
    }

    // 반복 등장하는 페이지 표 제목(헤더) 행이나 결재란/표지 행인지 판별하는 함수
    function isRepeatingHeaderOrMetaRow(row, taskText, causeText, hazardText, measureText) {
      const col0 = cleanHeaderToken(row[0] || '');
      const tClean = cleanHeaderToken(taskText);
      const cClean = cleanHeaderToken(causeText);
      const hClean = cleanHeaderToken(hazardText);
      const mClean = cleanHeaderToken(measureText);

      // 1) A열(순서 열)에 '순서', '번호', 'no' 등이 적힌 반복 헤더 행
      if (['순서', '번호', 'no', '일련번호', '구분'].includes(col0)) {
        return true;
      }

      // 2) 작업명 열에 '작업단계및내용', '작업단계', '단위작업' 등 표 제목이 적힌 반복 헤더 행
      const headerTaskTokens = ['작업단계및내용', '작업단계', '작업명', '단위작업', '세부작업', '세부작업내용', '작업내용'];
      const headerHazardTokens = ['유해위험요인', '위험요인', '유해요인', '위험발생상황및결과', '재해형태'];
      const headerMeasureTokens = ['위험성감소대책', '감소대책', '안전대책', '개선대책', '안전보건조치', '위험성결정위험성감소대책'];

      if (headerTaskTokens.includes(tClean) || headerTaskTokens.includes(cClean)) {
        return true;
      }
      if (headerHazardTokens.includes(hClean) && (headerMeasureTokens.some(k => mClean.includes(k)) || !mClean)) {
        return true;
      }
      if (headerMeasureTokens.includes(mClean)) {
        return true;
      }

      // 3) 페이지 상단 문서 제목이나 결재란 행인 경우 제외
      const joinedClean = (col0 + tClean + hClean + mClean);
      if (
        joinedClean.includes('위험성평가표') ||
        joinedClean.includes('최초위험성평가승인') ||
        (tClean.includes('결재') && hClean.includes('검토'))
      ) {
        return true;
      }

      return false;
    }

    // 표 제목(헤더) 행 자동 탐색
    function detectBestHeaderRowIndex(rows2D) {
      const limit = Math.min(rows2D.length, 35);
      let bestRowIdx = -1;
      let bestScore = 0;

      const headerKeywords = [
        '순서', '작업명', '단위작업', '세부작업', '작업단계', '작업내용', '공종', '공정',
        '기인물', '위험원', '유해위험요인', '위험요인', '재해형태', '위험발생',
        '안전대책', '감소대책', '개선대책', '안전조치', '예방대책', '관리대책'
      ];

      for (let r = 0; r < limit; r++) {
        const row = rows2D[r] || [];
        const joinedRowStr = row.join(' ');
        if (joinedRowStr.includes('★') || joinedRowStr.includes('☆')) continue;

        let score = 0;
        let nonEmptyCells = 0;

        row.forEach(cell => {
          const cleaned = cleanHeaderToken(cell);
          if (!cleaned) return;
          nonEmptyCells++;
          headerKeywords.forEach(kw => {
            if (cleaned.includes(kw) && cleaned.length <= 20) {
              score += 3;
            }
          });
        });

        if (nonEmptyCells >= 3 && score > bestScore) {
          bestScore = score;
          bestRowIdx = r;
        }
      }
      return bestScore >= 3 ? bestRowIdx : -1;
    }

    // [개선 2] 가로로 병합된 헤더(예: B7:G7 '작업단계 및 내용', R7:AD7 '위험성 감소대책') 아래의 세부 데이터 샘플을 열 이름에 함께 표시
    function buildCombinedColumnHeaders(rows2D, headerRowIdx) {
      const refRow = headerRowIdx >= 0 ? (rows2D[headerRowIdx] || []) : (rows2D[0] || []);
      const upperRow = headerRowIdx > 0 ? (rows2D[headerRowIdx - 1] || []) : [];

      let maxCols = Math.max(refRow.length, upperRow.length);
      for (let r = 0; r < Math.min(rows2D.length, 40); r++) {
        if (rows2D[r] && rows2D[r].length > maxCols) {
          maxCols = rows2D[r].length;
        }
      }

      const startDataRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
      const headers = [];
      let lastParentHeader = '';

      for (let c = 0; c < maxCols; c++) {
        const colLetter = XLSX.utils.encode_col(c);
        const mainText = headerRowIdx >= 0 ? String(refRow[c] || '').replace(/[\r\n]+/g, ' ').trim() : '';
        const upperText = headerRowIdx > 0 ? String(upperRow[c] || '').replace(/[\r\n]+/g, ' ').trim() : '';

        if (mainText) {
          lastParentHeader = mainText;
        }

        // 해당 열(c)의 실제 데이터 샘플 1~2개를 추출해 드롭다운에서 바로 알아볼 수 있게 표시
        const samples = [];
        for (let r = startDataRow; r < Math.min(rows2D.length, startDataRow + 35); r++) {
          const val = String((rows2D[r] && rows2D[r][c]) || '').replace(/[\r\n]+/g, ' ').trim();
          if (val && !val.includes('작업단계') && !val.includes('유해위험요인') && !val.includes('위험성 감소대책')) {
            const shortVal = val.length > 14 ? val.slice(0, 14) + '…' : val;
            if (!samples.includes(shortVal)) {
              samples.push(shortVal);
            }
            if (samples.length >= 2) break;
          }
        }
        const sampleSuffix = samples.length > 0 ? ` (예: ${samples.join(', ')})` : '';

        let label = mainText;
        if (!label && upperText && upperText.length < 20) {
          label = upperText;
        } else if (!label && lastParentHeader && samples.length > 0) {
          label = `${lastParentHeader} [세부열]`;
        }

        headers.push({
          colIdx: c,
          colLetter: colLetter,
          rawLabel: mainText || label || '',
          hasSamples: samples.length > 0,
          displayLabel: `[${colLetter}열] ${label || '(빈 열)'}${sampleSuffix}`
        });
      }
      return headers;
    }

    // [개선 3] P5 폐수배관 양식처럼 '작업단계 및 내용(B~G열)' 안에 작업명(B열)과 기인물(E열)이 나란히 있을 때 기인물 열을 정확히 자동 감지
    function autoGuessColumns(headers, rows2D, headerRowIdx) {
      let taskCol = -1;
      let causeCol = -1;
      let hazardCol = -1;
      let measureCol = -1;

      if (headerRowIdx >= 0) {
        const taskPatterns = ['작업단계및내용', '세부작업', '단위작업', '작업명', '작업단계', '작업내용', '세부공종', '작업절차', '공정명', '공종'];
        const causePatterns = ['기인물', '유해위험기계', '원인물질', '위험원', '기계기구', '설비명', '장비명'];
        const hazardPatterns = ['유해위험요인', '위험요인', '위험발생상황', '잠재위험', '유해요인', '재해형태', '사고유형'];
        const measurePatterns = ['위험성감소대책', '감소대책', '안전대책', '개선대책', '안전보건조치', '안전조치', '예방대책', '관리대책'];

        headers.forEach(h => {
          const token = cleanHeaderToken(h.rawLabel);
          if (!token) return;

          if (measureCol === -1 && measurePatterns.some(p => token.includes(p))) {
            measureCol = h.colIdx;
            return;
          }
          if (causeCol === -1 && causePatterns.some(p => token.includes(p))) {
            causeCol = h.colIdx;
            return;
          }
          if (hazardCol === -1 && hazardPatterns.some(p => token.includes(p)) && !token.includes('대책') && !token.includes('조치') && !token.includes('결정')) {
            hazardCol = h.colIdx;
            return;
          }
          if (taskCol === -1 && taskPatterns.some(p => token.includes(p))) {
            taskCol = h.colIdx;
          }
        });
      }

      const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
      const sampleEnd = Math.min(rows2D.length, startRow + 40);

      // '작업단계 및 내용'(B열)과 '유해위험요인'(H열) 사이에 기인물 열(예: E열)이 별도 제목 없이 들어있는 경우,
      // taskCol + 1 부터 hazardCol - 1 사이에서 실제 데이터(조도, 릴선/리드선 등)가 가장 많이 들어있는 열을 기인물 열로 자동 선택!
      if (causeCol === -1 && taskCol >= 0 && hazardCol > taskCol + 1) {
        let bestSubCol = -1;
        let maxNonEmpty = 0;
        for (let c = taskCol + 1; c < hazardCol; c++) {
          let count = 0;
          for (let r = startRow; r < sampleEnd; r++) {
            const val = String((rows2D[r] && rows2D[r][c]) || '').trim();
            if (val && !val.includes('★')) count++;
          }
          if (count > maxNonEmpty) {
            maxNonEmpty = count;
            bestSubCol = c;
          }
        }
        if (bestSubCol !== -1) {
          causeCol = bestSubCol;
        }
      }

      if (measureCol === -1 && headers.length >= 4) {
        let maxAvgLen = -1;
        let bestCol = headers.length - 1;
        for (let c = 0; c < headers.length; c++) {
          let sumLen = 0;
          let cnt = 0;
          for (let r = startRow; r < sampleEnd; r++) {
            const v = String((rows2D[r] && rows2D[r][c]) || '').trim();
            if (v && !v.includes('★')) {
              sumLen += v.length;
              cnt++;
            }
          }
          const avg = cnt > 0 ? (sumLen / cnt) : 0;
          if (avg > maxAvgLen) {
            maxAvgLen = avg;
            bestCol = c;
          }
        }
        measureCol = bestCol;
      }

      if (taskCol === -1 && headers.length > 1) taskCol = 1;
      if (causeCol === -1 && headers.length > 2) causeCol = (hazardCol > 2 ? hazardCol - 1 : 2);
      if (hazardCol === -1 && headers.length > 3) hazardCol = 3;

      return { taskCol, causeCol, hazardCol, measureCol };
    }

    // [개선 4] 각 항목 열의 가로 병합 범위(Span)를 계산하여, R열(위험성 감소대책)을 선택해도 R~AD열 내의 [사고] 배지와 T열 본문을 모두 읽어오도록 구성
    function computeColumnSpans(rows2D, headerRowIdx, colMap) {
      const refRow = headerRowIdx >= 0 ? (rows2D[headerRowIdx] || []) : [];
      let maxCols = refRow.length;
      for (let r = 0; r < Math.min(rows2D.length, 30); r++) {
        if (rows2D[r] && rows2D[r].length > maxCols) maxCols = rows2D[r].length;
      }

      // 위험성 결정(★) 열 및 개선후 위험성/담당자 열 위치 탐색
      let ratingColBeforeMeasure = -1;
      let nextHeaderAfterMeasure = maxCols;

      if (headerRowIdx >= 0) {
        for (let c = 0; c < maxCols; c++) {
          const tok = cleanHeaderToken(refRow[c]);
          if (!tok) continue;
          if (c > colMap.hazardCol && c < colMap.measureCol && (tok.includes('결정') || tok.includes('위험성') || tok.includes('빈도') || tok.includes('강도'))) {
            if (ratingColBeforeMeasure === -1) ratingColBeforeMeasure = c;
          }
          if (c > colMap.measureCol && (tok.includes('개선후') || tok.includes('담당자') || tok.includes('작성자') || tok.includes('비고') || tok.includes('확인'))) {
            nextHeaderAfterMeasure = c;
            break;
          }
        }
      }

      const taskStart = colMap.taskCol;
      const taskEnd = (colMap.causeCol > colMap.taskCol)
        ? colMap.causeCol - 1
        : (colMap.hazardCol > colMap.taskCol ? colMap.hazardCol - 1 : colMap.taskCol);

      const causeStart = colMap.causeCol;
      const causeEnd = (colMap.causeCol >= 0 && colMap.hazardCol > colMap.causeCol)
        ? colMap.hazardCol - 1
        : colMap.causeCol;

      const hazardStart = colMap.hazardCol;
      const hazardEnd = (ratingColBeforeMeasure > colMap.hazardCol)
        ? ratingColBeforeMeasure - 1
        : (colMap.measureCol > colMap.hazardCol ? colMap.measureCol - 1 : colMap.hazardCol);

      const measureStart = colMap.measureCol;
      const measureEnd = Math.max(colMap.measureCol, nextHeaderAfterMeasure - 1);

      return {
        taskSpan: [taskStart, taskEnd],
        causeSpan: [causeStart, causeEnd],
        hazardSpan: [hazardStart, hazardEnd],
        measureSpan: [measureStart, measureEnd]
      };
    }

    // 지정된 가로 열 범위 [startCol, endCol] 안에서 셀 텍스트를 추출 (안전대책의 경우 [사고] 배지와 본문을 자동 결합)
    // Optional Excel-source fields: keep the legacy measureText unchanged for
    // existing duplicate keys, server validation, search and row linking.
    // Excel identity is a source position, not a repeated mitigation sentence.
    function riskExcelRowIdentity(item, docOverride) {
      const doc = String(docOverride ?? item?.docId ?? '').trim();
      const sheet = String(item?.sheetName ?? '').trim();
      const row = String(item?.rowNo ?? '').trim();
      if (!doc || !sheet || !/^[1-9][0-9]*행$/.test(row) ||
          !/\.(xlsx?|xlsm|csv)$/i.test(String(item?.fileName ?? '').trim())) return null;
      return JSON.stringify(['source', doc, sheet, row]);
    }
    function riskSourceSerialColumn(rows2D, headerRowIdx) {
      if (headerRowIdx < 0) return -1;
      const cols = [];
      (rows2D[headerRowIdx] || []).forEach((v,c)=>{
        if (['순서','번호','순번','no','일련번호','항목번호'].includes(cleanHeaderToken(v))) cols.push(c);
      });
      return cols.length === 1 ? cols[0] : -1;
    }
    function riskReadSourceSerial(row, column) {
      if (column < 0) return null;
      const v = String(row[column] ?? '').normalize('NFKC').trim();
      if (!/^[0-9]+$/.test(v)) return null;
      const n = Number(v);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    function riskHasSourceSerial(item) {
      return item != null && Object.prototype.hasOwnProperty.call(item,'sourceSerialNo');
    }
    function riskOriginalNumberLabel(item, fallback) {
      if (riskHasSourceSerial(item)) return Number.isSafeInteger(item.sourceSerialNo) && item.sourceSerialNo > 0
        ? String(item.sourceSerialNo) + '번' : '번호 미기재';
      const v = String(fallback ?? item?.itemNo ?? '').trim();
      return /^\d+$/.test(v) ? v+'번' : v.replace(/\s*항목$/,'') || '번호 미기재';
    }

    function riskSourceParts(item) {
      const parts = item?.excelSourceParts;
      if (!parts || typeof parts.body !== 'string' || !parts.body ||
          typeof parts.actionBy !== 'string' || typeof parts.checkedBy !== 'string') return null;
      const raw = String(item.measureText ?? '');
      return raw === parts.body || raw.startsWith(parts.body + ' ') ? parts : null;
    }

    function riskDisplayedMeasure(item) {
      return riskSourceParts(item)?.body ?? item.measureText;
    }

    function riskSourceColumns(rows2D, headerRowIdx, colMap, spans) {
      if (headerRowIdx < 0 || colMap.measureCol < 0) return null;
      const tokens = (rows2D[headerRowIdx] || []).map(cleanHeaderToken);
      const unique = label => {
        const matches = [];
        tokens.forEach((token, i) => { if (token === label) matches.push(i); });
        return matches.length === 1 ? matches[0] : -1;
      };
      const action = unique('조치자'), check = unique('확인자');
      const m = colMap.measureCol;
      if (!['위험성감소대책','감소대책','안전대책','개선대책','안전보건조치','안전조치','예방대책','관리대책'].includes(tokens[m]) ||
          action <= m || check <= m || action === check) return null;
      // Only explicit source headers may terminate the body. Do not infer
      // names from commas, name length, or text in the mitigation itself.
      const boundary = tokens.findIndex((t, c) => c > m &&
        ['잔여위험성','개선후위험성','개선후','조치자','확인자'].includes(t));
      if (boundary <= m) return null;
      return { action, check, bodySpan: [m, Math.min(spans.measureSpan[1], boundary - 1)] };
    }

    function riskExtractSourceParts(row, columns, rawMeasure) {
      if (!columns) return null;
      const body = readSpanText(row, columns.bodySpan, true);
      if (!body || !(rawMeasure === body || rawMeasure.startsWith(body + ' '))) return null;
      const read = col => String(row[col] ?? '').trim();
      return { body, actionBy: read(columns.action), checkedBy: read(columns.check) };
    }

    function riskSaveDisplayedMeasure(item, value) {
      const parts = riskSourceParts(item);
      if (!parts || !value) {
        item.measureText = value;
        if (item.excelSourceParts) delete item.excelSourceParts;
        return;
      }
      // A no-op edit is byte-identical; an intentional body edit retains
      // the original suffix so existing dedup/storage semantics stay intact.
      if (value !== parts.body) {
        item.measureText = value + item.measureText.slice(parts.body.length);
        item.excelSourceParts = { ...parts, body: value };
      }
    }

    function readSpanText(row, span, isMeasureSpan) {
      const [sCol, eCol] = span;
      if (sCol < 0) return '';

      const parts = [];
      for (let c = sCol; c <= eCol; c++) {
        const val = String((row && row[c]) !== undefined ? row[c] : '').replace(/[\r\n]+/g, ' ').trim();
        if (!val) continue;
        // 별표(★★) 등급 칸은 제외
        if (/^[★☆\s]+$/.test(val)) continue;
        if (!parts.includes(val)) {
          parts.push(val);
        }
      }

      if (parts.length === 0) return '';
      if (!isMeasureSpan) {
        return parts[0];
      }

      // 안전대책 구간(예: R열~AD열)에 ['사고', '어두운 작업장소...']처럼 배지와 본문이 함께 있으면 '[사고] 어두운 작업장소...'로 결합
      if (parts.length >= 2 && parts[0].length <= 6 && parts[1].length > 6) {
        return `[${parts[0]}] ${parts.slice(1).join(' ')}`;
      }
      return parts.join(' ');
    }

    async function handleExcelFileUpload(file) {
      try {await window.EHSLibs.ensure("xlsx");} catch(err){showToast(err.message);return;}
      if(!requireServerAdmin())return;
      const reader = new FileReader();
      reader.onload = function (e) {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          openSmartExcelMapperWithWorkbook(workbook, file.name);
        } catch (err) {
          showToast('엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.');
        }
      };
      reader.readAsArrayBuffer(file);
    }

    function openSmartExcelMapperWithWorkbook(workbook, fileName) {
      activeExcelWorkbook = workbook;
      activeExcelFileName = fileName;
      activeExcelSheetRowsMap = {};

      workbook.SheetNames.forEach(sName => {
        const ws = workbook.Sheets[sName];
        activeExcelSheetRowsMap[sName] = extract2DRowsWithUnmergedCells(ws);
      });

      document.getElementById('mapperFileNameTitle').textContent = `엑셀 열(Column) 매칭 확인 — ${fileName}`;

      const sheetSelect = document.getElementById('mapperSheetSelect');
      let bestSheetName = workbook.SheetNames[0];
      let maxRows = -1;

      sheetSelect.innerHTML = workbook.SheetNames.map(sName => {
        const rowCnt = (activeExcelSheetRowsMap[sName] || []).length;
        if (rowCnt > maxRows) {
          maxRows = rowCnt;
          bestSheetName = sName;
        }
        return `<option value="${sheDisplayText(sName)}">${sheDisplayText(sName)} (총 ${rowCnt}행)</option>`;
      }).join('');

      sheetSelect.value = bestSheetName;
      document.getElementById('excelColumnMapperBox').classList.remove('hidden');

      onMapperSheetOrHeaderRowChange('sheet');
      showToast(`📊 [${fileName}]의 가로·세로 병합 구조 및 단계별 작업명을 자동 분석했습니다!`);
    }

    function cancelExcelMapper() {
      document.getElementById('excelColumnMapperBox').classList.add('hidden');
      activeExcelWorkbook = null;
      activeExcelFileName = '';
      activeExcelSheetRowsMap = {};
    }

    function onMapperSheetOrHeaderRowChange(triggerType) {
      if (!activeExcelWorkbook) return;
      const sheetName = document.getElementById('mapperSheetSelect').value;
      const rows2D = activeExcelSheetRowsMap[sheetName] || [];
      const headerRowSelect = document.getElementById('mapperHeaderRowSelect');

      let headerRowIdx = -1;
      if (triggerType === 'sheet') {
        headerRowIdx = detectBestHeaderRowIndex(rows2D);
        const maxScan = Math.min(rows2D.length, 25);
        const optionsHtml = [
          `<option value="-1">⚡ 표 제목 없음 (1행부터 바로 데이터 시작)</option>`
        ];
        for (let r = 0; r < maxScan; r++) {
          const rowPreview = (rows2D[r] || [])
            .map(c => String(c || '').replace(/[\r\n]+/g, ' ').trim())
            .filter(Boolean)
            .slice(0, 5)
            .join(' | ');
          optionsHtml.push(`<option value="${r}">엑셀 ${r + 1}행이 표 제목 : ${sheDisplayText(rowPreview ? rowPreview.slice(0, 44) : '(빈 행)')}</option>`);
        }
        headerRowSelect.innerHTML = optionsHtml.join('');
        headerRowSelect.value = String(headerRowIdx);
      } else {
        headerRowIdx = parseInt(headerRowSelect.value, 10);
      }

      const headers = buildCombinedColumnHeaders(rows2D, headerRowIdx);
      const guessed = autoGuessColumns(headers, rows2D, headerRowIdx);

      const populateColSelect = (selectId, selectedColIdx, allowNone) => {
        const el = document.getElementById(selectId);
        let html = allowNone ? `<option value="-1">(선택 안 함 / 기본값 '기타' 사용)</option>` : '';
        html += headers.map(h => `<option value="${sheDisplayText(h.colIdx)}">${sheDisplayText(h.displayLabel)}</option>`).join('');
        el.innerHTML = html;
        if (selectedColIdx >= 0 && selectedColIdx < headers.length) {
          el.value = String(selectedColIdx);
        } else if (allowNone) {
          el.value = '-1';
        } else if (headers.length > 0) {
          el.value = '0';
        }
      };

      populateColSelect('mapCol_task', guessed.taskCol, false);
      populateColSelect('mapCol_cause', guessed.causeCol, true);
      populateColSelect('mapCol_hazard', guessed.hazardCol, false);
      populateColSelect('mapCol_measure', guessed.measureCol, false);

      updateMapperPreview();
    }

    // [핵심 해결 로직]
    // 1. 모눈종이 병합 양식(B~D 작업명, E~G 기인물, H~O 위험요인, R~AD 안전대책) 가로 범위 통합 스캔
    // 2. 87페이지마다 반복되는 헤더 행(작업단계 및 내용 | 유해위험요인 | 위험성 감소대책)을 완벽히 차단하여 작업명 오염 방지
    // 3. 작업명이 단계별(준비 작업 -> 자재 반입 및 운반 -> 배관 설치 등)로 바뀔 때마다 즉시 반영 및 3단 세로 병합 자동 유지
    function extractItemsFromSheet2D(rows2D, sheetName, headerRowIdx, colMap, metaInfo) {
      const extracted = [];
      let lastValidTaskTitle = '';
      let lastValidCauseObj = '';
      let lastValidHazardText = '';

      const useForwardFill = document.getElementById('mapperForwardFillCheckbox')
        ? document.getElementById('mapperForwardFillCheckbox').checked
        : true;

      const spans = computeColumnSpans(rows2D, headerRowIdx, colMap);
      const sourceColumns = riskSourceColumns(rows2D, headerRowIdx, colMap, spans);
      const serialColumn = riskSourceSerialColumn(rows2D, headerRowIdx);
      const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

      for (let r = startRow; r < rows2D.length; r++) {
        const row = rows2D[r] || [];

        const rawTask = readSpanText(row, spans.taskSpan, false);
        const rawCause = readSpanText(row, spans.causeSpan, false);
        const rawHazard = readSpanText(row, spans.hazardSpan, false);
        const rawMeasure = readSpanText(row, spans.measureSpan, true);

        if (!rawTask && !rawCause && !rawHazard && !rawMeasure) continue;

        // 페이지마다 반복되는 표 제목(헤더) 행이나 결재란 행은 lastValidTaskTitle을 덮어쓰지 않도록 즉시 건너뜁니다!
        if (isRepeatingHeaderOrMetaRow(row, rawTask, rawCause, rawHazard, rawMeasure)) {
          continue;
        }

        // A new work step starts a new category. Never inherit the cause
        // or hazard from a previous task just because Excel cells are merged.
        const normTask = v => String(v || '').normalize('NFKC').replace(/\s+/g,' ').trim();
        if (rawTask && normTask(rawTask) !== normTask(lastValidTaskTitle)) {
          lastValidCauseObj = '';
          lastValidHazardText = '';
        } else if (rawCause && normTask(rawCause) !== normTask(lastValidCauseObj)) {
          lastValidHazardText = '';
        }
        if (rawTask) lastValidTaskTitle = rawTask;
        if (rawCause) lastValidCauseObj = rawCause;
        if (rawHazard) lastValidHazardText = rawHazard;

        // 안전대책 본문이 없는 빈 줄은 건너뛰되, 윗줄에서 갱신된 작업명/기인물/위험요인 상태는 그대로 보존합니다.
        if (!rawMeasure) continue;

        const finalTask = (rawTask ? rawTask : (useForwardFill ? lastValidTaskTitle : '')) || '미분류 작업';
        const finalCause = (rawCause ? rawCause : (useForwardFill ? lastValidCauseObj : '')) || '기타';
        const finalHazard = (rawHazard ? rawHazard : (useForwardFill ? lastValidHazardText : '')) || '위험요인 미기재';
        const finalMeasure = rawMeasure;
        const excelSourceParts = riskExtractSourceParts(row, sourceColumns, rawMeasure);

        // A열(순서 열)에 적힌 원래 항목 번호가 있으면 참고하여 페이지 계산
        const sourceSerialNo = riskReadSourceSerial(row, serialColumn);
        const approxPage = Math.max(1, Math.ceil((r + 1) / 18));

        extracted.push({
          evalType: metaInfo.evalType,
          areaTag: metaInfo.areaTag,
          taskTitle: finalTask,
          causeObj: finalCause,
          hazardText: finalHazard,
          measureText: finalMeasure,
          ...(excelSourceParts ? { excelSourceParts } : {}),
          sourceSerialNo,
          itemNo: sourceSerialNo === null ? '번호 미기재' : `${sourceSerialNo}번 항목`,
          pageNo: `${approxPage}페이지`,
          duplicateInfo: '',
          fileName: metaInfo.fileName,
          sheetName: sheetName,
          rowNo: `${r + 1}행`,
          revInfo: metaInfo.revNo,
          approvalDate: metaInfo.revDate
        });
      }

      return extracted;
    }

    function getCurrentMapperExtractedItems() {
      if (!activeExcelWorkbook) return [];
      const selectedSheet = document.getElementById('mapperSheetSelect').value;
      const baseHeaderRowIdx = parseInt(document.getElementById('mapperHeaderRowSelect').value, 10);
      const importAllSheets = document.getElementById('mapperAllSheetsCheckbox').checked;

      const colMap = {
        taskCol: parseInt(document.getElementById('mapCol_task').value, 10),
        causeCol: parseInt(document.getElementById('mapCol_cause').value, 10),
        hazardCol: parseInt(document.getElementById('mapCol_hazard').value, 10),
        measureCol: parseInt(document.getElementById('mapCol_measure').value, 10)
      };

      const metaInfo = {
        evalType: document.getElementById('uploadTargetEvalType').value || '정기 평가',
        areaTag: document.getElementById('uploadTargetAreaTag').value.trim() || 'HANYANG',
        revNo: document.getElementById('uploadTargetRevNo').value.trim() || 'Rev.1',
        revDate: document.getElementById('uploadTargetRevDate').value || '2026-11-11',
        fileName: activeExcelFileName
      };

      let totalItems = [];
      // Default: selected data sheet only. When all-sheets is explicitly
      // enabled, omit cover/approval/index sheets from risk-item extraction.
      const targetSheets = (importAllSheets ? activeExcelWorkbook.SheetNames : [selectedSheet])
        .filter(name => name === selectedSheet ||
          !/^(?:갑지|표지|목차|결재|승인|cover|index)$/i.test(String(name).trim()));

      targetSheets.forEach(sName => {
        const rows2D = activeExcelSheetRowsMap[sName] || [];
        if (rows2D.length === 0) return;
        const hIdx = (sName === selectedSheet) ? baseHeaderRowIdx : detectBestHeaderRowIndex(rows2D);
        const sheetItems = extractItemsFromSheet2D(rows2D, sName, hIdx, colMap, metaInfo);
        totalItems = totalItems.concat(sheetItems);
      });

      // Keep equal content on distinct source rows. Only repeated extraction
      // of the same source row is redundant; never renumber Excel items.
      const seenSourceRows = new Set();
      totalItems = totalItems.filter(it => {
        const key = riskExcelRowIdentity(it, '__IMPORT__');
        if (!key) return true;
        if (seenSourceRows.has(key)) return false;
        seenSourceRows.add(key);
        return true;
      });

      return totalItems;
    }

    function updateMapperPreview() {
      const items = getCurrentMapperExtractedItems();
      const countBadge = document.getElementById('mapperTotalExtractCountBadge');
      const tbody = document.getElementById('mapperPreviewTableBody');

      if (countBadge) {
        countBadge.textContent = `총 ${items.length.toLocaleString()}건 추출 예정`;
      }

      if (!tbody) return;

      if (items.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" class="py-6 text-center text-red-600 font-bold">
              ⚠️ 현재 선택한 열(Column)에서 추출된 데이터가 없습니다. 위 드롭다운에서 [데이터 시작 방식]이나 [안전대책 열]을 변경해 보세요!
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = items.slice(0, 15).map((it, idx) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-3 font-mono text-slate-500">${idx + 1}번 (${sheDisplayText(it.rowNo)})</td>
          <td class="py-2 px-3 font-bold text-slate-900">${sheDisplayText(it.taskTitle)}</td>
          <td class="py-2 px-3 text-slate-600 font-semibold">${sheDisplayText(it.causeObj)}</td>
          <td class="py-2 px-3 font-extrabold text-red-600">${sheDisplayText(it.hazardText)}</td>
          <td class="py-2 px-3 text-slate-700">${sheDisplayText(riskSourceParts(it)?.actionBy || '—')}</td>
          <td class="py-2 px-3 text-slate-700">${sheDisplayText(riskSourceParts(it)?.checkedBy || '—')}</td>
          <td class="py-2 px-3 text-slate-700">${sheDisplayText(riskDisplayedMeasure(it))}</td>
        </tr>
      `).join('');
    }

    let excelCloudImportBusy = false;
    async function confirmExcelMappedImport() {
      if (!requireServerAdmin() || excelCloudImportBusy) return;
      const items = getCurrentMapperExtractedItems();
      if (items.length === 0) {
        showToast('⚠️ 추출된 위험성평가 항목이 0건입니다. Excel 열 매칭을 확인하세요.');
        return;
      }
      const unclassified = items.filter(it => !String(it.taskTitle || '').trim() || it.taskTitle === '미분류 작업');
      if (unclassified.length) {
        alert('작업명 분류가 누락된 항목이 '+unclassified.length+'건 있습니다.\n다른 작업명의 안전대책이 섞이지 않도록 Excel 작업명 열을 다시 확인하세요. 저장은 진행하지 않습니다.');
        return;
      }
      let selectedMode = document.querySelector('input[name="uploadModeRadio"]:checked')?.value || 'new';
      let selectedId = document.getElementById('uploadExistingDocSelect')?.value || '';
      const existing = documentsData.find(d => d.id === selectedId);
      // Local document IDs can become stale after a successful remote import.
      // We resolve the latest authoritative server ID immediately before upload.
      const customTitle = document.getElementById('uploadTargetDocTitle').value.trim();
      const fileTitle = activeExcelFileName.replace(/\.[^/.]+$/, '');
      const evalType = document.getElementById('uploadTargetEvalType').value || '최초 평가';
      const areaTag = document.getElementById('uploadTargetAreaTag').value.trim() || 'HANYANG';
      const scopeNorm = v => String(v || '').trim().toLocaleLowerCase('ko');
      const matchedExisting = documentsData.find(d =>
        scopeNorm(d.evalType) === scopeNorm(evalType) &&
        scopeNorm(d.areaTag) === scopeNorm(areaTag) &&
        ((customTitle && scopeNorm(d.title) === scopeNorm(customTitle)) ||
         scopeNorm(d.fileName) === scopeNorm(activeExcelFileName))
      );
      const replacementDoc = selectedMode === 'replace' ? existing
        : selectedMode === 'new' ? matchedExisting : null;
      const finalTitle = customTitle ||
        (selectedMode !== 'new' ? (existing?.title || fileTitle) : matchedExisting?.title || fileTitle);
      // A browser preview may be stale. Large-replacement safeguards use
      // live server document counts, not the old UI snapshot.
      let confirmLargeReplacement = false;
      const documentMeta = {
        title:finalTitle,evalType,areaTag,
        revNo:document.getElementById('uploadTargetRevNo').value.trim() || 'Rev.1',
        revDate:document.getElementById('uploadTargetRevDate').value,
        fileName:activeExcelFileName,
        confirmLargeReplacement
      };
      if (!window.SHESEC?.importSafetyDocument) {
        alert('최신 Excel 분할 저장 기능을 불러오지 못했습니다. Ctrl+Shift+R로 새로고침 후 다시 시도하세요.');
        return;
      }
      const button = document.querySelector('button[onclick="confirmExcelMappedImport()"]');
      excelCloudImportBusy = true;
      if(button){button.disabled=true;button.style.opacity='.55';}
      const status = document.getElementById('sheSafetySyncStatus');
      try {
        if(status)status.textContent='최신 서버 문서 및 저장 버전 확인 중...';
        const { data:latestMeta, error:latestMetaError } = await window.SHESEC.client
          .from('hanyang_safety_store')
          .select('id,documents,items,updated_at')
          .eq('id','main_v10_meta').maybeSingle();
        if(latestMetaError || !latestMeta || !Array.isArray(latestMeta.documents)){
          throw new Error('서버의 최신 문서 목록을 확인하지 못했습니다. 이전 문서 ID로 저장하지 않습니다.');
        }
        const serverDocs=latestMeta.documents;
        const norm=v=>String(v||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('ko');
        const sameCategory=serverDocs.find(d=>
          norm(d.evalType)===norm(documentMeta.evalType) &&
          norm(d.areaTag)===norm(documentMeta.areaTag) &&
          (norm(d.title)===norm(documentMeta.title) ||
           (documentMeta.fileName && norm(d.fileName)===norm(documentMeta.fileName)))
        );
        const sameFile=serverDocs.filter(d=>
          documentMeta.fileName && norm(d.fileName)===norm(documentMeta.fileName)
        );
        if(selectedMode!=='new'){
          let currentTarget=serverDocs.find(d=>d.id===selectedId);
          if(!currentTarget) currentTarget=sameCategory;
          // The same uniquely named original workbook is authoritative even
          // if an obsolete local document displayed the wrong category/site.
          if(!currentTarget && sameFile.length===1) {
            currentTarget=sameFile[0];
            documentMeta.evalType=currentTarget.evalType || documentMeta.evalType;
            documentMeta.areaTag=currentTarget.areaTag || documentMeta.areaTag;
            items.forEach(it=>{
              it.evalType=documentMeta.evalType;
              it.areaTag=documentMeta.areaTag;
            });
          }
          if(currentTarget){
            selectedId=currentTarget.id;
            if(status)status.textContent='서버의 최신 문서 ID 확인 완료 · 자료 전송 중...';
          }else{
            // Never silently convert a requested revision replacement into a
            // new document: that creates duplicate categories and stray docs.
            throw new Error('개정 덮어쓰기 대상 문서를 서버에서 찾지 못했습니다. 새로고침 후 정확한 문서를 다시 선택하세요.');
          }
        }else{
          selectedId='';
        }
        const replacementDoc = selectedMode==='replace'
          ? serverDocs.find(d=>d.id===selectedId)
          : selectedMode==='new' ? sameCategory : null;
        const oldCount=Number(replacementDoc?.displayCount ?? 0);
        if(replacementDoc && oldCount>=100 && items.length<oldCount*0.8){
          if(!window.confirm(
            '⚠️ 서버 기준 최신 평가항목 수가 크게 줄어듭니다.\n' +
            '문서: ' + replacementDoc.title + '\n' +
            '기존: ' + oldCount.toLocaleString() + '건 → 신규: ' + items.length.toLocaleString() + '건\n' +
            '원본 시트 및 열 매칭이 올바른지 확인하고 교체하시겠습니까?'
          ))return;
          confirmLargeReplacement=true;
        }
        documentMeta.confirmLargeReplacement=confirmLargeReplacement;
        if(status)status.textContent='Excel 분할 업로드 시작 · 서버 확정까지 기존 자료 유지';
        const saved = await window.SHESEC.importSafetyDocument({
          items, mode:selectedMode,targetDocId:selectedId,document:documentMeta
        },(part,total)=>{
          if(status)status.textContent='Excel 자료 전송 중 '+part+'/'+total+' · 서버 확정 대기';
        });
        if(status)status.textContent='✅ 최신 위험성평가 저장 완료 · '+saved.imported_items+'건 / 중복 '+(saved.duplicates_removed || 0)+'건 정리';
        cancelExcelMapper();
        closeAdminModal();
        // The server is authoritative. Only after its atomic commit succeeds
        // do we discard the old UI snapshot and pull the new item collection.
        try {
          await window.sheV32.reloadSafetyDataReadOnly();
          selectedDocumentId = saved.doc_id;
          renderAll();
          showToast('✅ 최신본 반영: '+saved.document_title+' · '+saved.imported_items+'건 / 중복 '+(saved.duplicates_removed || 0)+'건 제외');
        } catch(refreshError) {
          alert('서버에 '+saved.imported_items+'건 저장됐습니다. 화면 갱신은 실패했으니 새로고침 후 다시 확인하세요. ('+refreshError.message+')');
        }
      } catch(err) {
        if(status)status.textContent='❌ 업로드 저장 실패 · 기존 서버 데이터 보존';
        alert('Excel 저장 실패: '+(err?.message||'알 수 없는 오류')+'\n기존 평가 자료는 변경되지 않았습니다. 파일을 다시 선택하기 전에 원인을 확인하세요.');
      } finally {
        excelCloudImportBusy=false;
        if(button){button.disabled=false;button.style.opacity='';}
      }
    }

    // 보내주신 'P5 FAB1-Ph1(FAB) 폐수배관 설치 최초위험성평가 승인본.xls'와 동일한 34열(A~AH) 모눈종이 병합 구조 + 페이지별 반복 헤더 + 단계별 작업명 변경 시뮬레이션
    function simulateUserPhotoExcelUpload() {
      alert('시연용 위험성평가 데이터 생성 기능은 비활성화되었습니다. 실제 승인 파일을 업로드하세요.');
      return;
      if (!requireServerAdmin()) return;

      const makeRow34 = (cellsObj) => {
        const arr = new Array(34).fill('');
        Object.keys(cellsObj).forEach(k => {
          arr[Number(k)] = cellsObj[k];
        });
        return arr;
      };

      // A(0):순서, B~D(1~3):작업명, E~G(4~6):기인물, H~O(7~14):유해위험요인, P~Q(15~16):위험성결정, R~S(17~18):사고배지, T~AD(19~29):감소대책본문, AE(30):개선후, AF~AG(31~32):담당자, AH(33):작성자
      const headerRow34 = makeRow34({
        0: '순서',
        1: '작업단계 및 내용',
        7: '유해위험요인',
        15: '위험성 결정',
        17: '위험성 감소대책',
        30: '개선후 위험성',
        31: '담당자(관리감독자)',
        33: '작성자'
      });

      const sheetAoA = [
        makeRow34({ 1: 'P5 FAB1-Ph1(FAB) 폐수배관 설치 최초위험성평가 승인본' }),
        makeRow34({}),
        makeRow34({}),
        makeRow34({}),
        makeRow34({}),
        makeRow34({}),
        headerRow34, // 7행 (index 6): 표 제목 행
        // 1단계: 준비 작업
        makeRow34({ 0: '1', 1: '준비 작업', 4: '조도', 7: '넘어짐(전도:사람)', 15: '★★', 17: '사고', 19: '어두운 작업장소 및 이동동선 내 조명을 설치하여 조도 확보(시인성 확보)', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        makeRow34({ 0: '2', 7: '부딪힘(충돌)', 15: '★★', 19: '조도 확보가 미흡한 구간은 헤드랜턴 착용 또는 투광등 설치하여 조도 확보 후 작업진행(작업구간 150 LUX 이상 확보)', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        makeRow34({ 0: '3', 4: '릴선/리드선', 7: '감전', 15: '★★', 19: '전기 릴선 등 임시 배선 사용 시 바닥면으로부터 2m 이상 설치', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        makeRow34({ 0: '4', 15: '★★', 19: '전기 작업선은 20A 누전차단기가 부착되고 접지선이 내장된 3선 제품 사용', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        // 페이지 바뀜 시 반복되는 표 제목 행 (자동 건너뛰기 테스트)
        headerRow34,
        // 2단계: 자재 반입 및 운반
        makeRow34({ 0: '5', 1: '자재 반입 및 운반', 4: '지게차/운반구', 7: '부딪힘(충돌)', 15: '★★★', 17: '사고', 19: '자재 반입 시 전담 신호수 및 유도자 배치, 작업 반경 내 근로자 출입통제 실시', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        makeRow34({ 0: '6', 7: '빠짐/전도', 15: '★★', 19: '대차(구르마) 이동 동선 내 단차 및 개구부 덮개 상태 사전 확인, 과적 금지', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        // 3단계: 고소작업대(렌탈) 작업
        makeRow34({ 0: '7', 1: '고소작업대(렌탈) 작업', 4: '고소작업대', 7: '추락/협착', 15: '★★★', 19: '고소작업대 탑승 시 안전모 및 안전대 2점식 체결 철저, 상부 과상승방지봉 임의 해체 금지', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        // 4단계: 폐수배관 양중 및 설치 작업
        makeRow34({ 0: '8', 1: '폐수배관 양중 및 설치', 4: '체인블록/슬링벨트', 7: '낙하/맞음', 15: '★★★', 17: '사고', 19: '배관 양중 전 슬링벨트 샤클 체결 상태 점검 및 인양 하부 출입통제선(라바콘) 설치', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        makeRow34({ 0: '9', 4: '배관/행거', 7: '끼임(협착)', 15: '★★', 19: '배관 정렬 및 볼트 체결 시 손협착 주의, 가죽장갑 착용 및 2인 1조 호흡 맞춰 작업 진행', 30: '★', 31: '이광희, 임병용', 33: '정재기' }),
        // 5단계: 배관 접합(용접/융착) 및 수압시험
        makeRow34({ 0: '10', 1: '배관 접합 및 수압시험', 4: '용접기/융착기', 7: '화재/화상', 15: '★★★', 19: '용접·융착 작업 반경 내 불티비산방지포 설치, 소화기 비치 및 화재감시자 전담 배치', 30: '★', 31: '이광희, 임병용', 33: '정재기' })
      ];

      const ws = XLSX.utils.aoa_to_sheet(sheetAoA);
      ws['!merges'] = [
        { s: { r: 6, c: 1 }, e: { r: 6, c: 6 } },   // B7:G7 '작업단계 및 내용' 헤더 가로 병합
        { s: { r: 6, c: 7 }, e: { r: 6, c: 14 } },  // H7:O7 '유해위험요인' 헤더 가로 병합
        { s: { r: 6, c: 17 }, e: { r: 6, c: 29 } }, // R7:AD7 '위험성 감소대책' 헤더 가로 병합
        { s: { r: 7, c: 1 }, e: { r: 10, c: 3 } },  // '준비 작업' 세로+가로 병합
        { s: { r: 7, c: 4 }, e: { r: 8, c: 6 } },   // '조도' 병합
        { s: { r: 9, c: 4 }, e: { r: 10, c: 6 } },  // '릴선/리드선' 병합
        { s: { r: 9, c: 7 }, e: { r: 10, c: 14 } }, // '감전' 병합
        { s: { r: 12, c: 1 }, e: { r: 13, c: 3 } }, // '자재 반입 및 운반' 병합
        { s: { r: 12, c: 4 }, e: { r: 13, c: 6 } }, // '지게차/운반구' 병합
        { s: { r: 15, c: 1 }, e: { r: 16, c: 3 } }  // '폐수배관 양중 및 설치' 병합
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'sheet1');

      openSmartExcelMapperWithWorkbook(wb, 'P5 FAB1-Ph1(FAB) 폐수배관 설치 최초위험성평가 승인본.xls');
    }

    async function downloadTemplateExcel() { if (window.SHEMobileExportGuard?.block("risk_template_excel")) return;
      try{await window.EHSLibs.ensure("xlsx");}catch(err){showToast(err.message);return;}
      if(window.SHEMobileExportGuard?.block("risk_template_excel"))return;
      const sampleSheetData = [
        {
          '문서명': 'SUP 덕트 설치 작업 정기 위험성평가',
          '평가종류': '정기 평가',
          '공정': 'SUP',
          '작업명': '자재 반입 및 운반',
          '기인물': '조도',
          '위험요인': '조도 / 넘어짐 (전도:사람)',
          '안전대책': '어두운 작업장소 및 이동동선 내 조명을 설치하여 조도 150Lux 이상 확보',
          '페이지': '1페이지',
          '원본행': '12행',
          '개정정보': 'Rev.2',
          '승인일': '2026-11-11'
        }
      ];
      const ws = XLSX.utils.json_to_sheet(sampleSheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'sheet1');
      XLSX.writeFile(wb, 'HANYANG_ENG_위험성평가_업로드양식.xlsx');
      showToast('표준 엑셀 양식(HANYANG_ENG_위험성평가_업로드양식.xlsx)이 다운로드되었습니다.');
    }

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


    function sheKstToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
    // Output-only XSS protection. Keep original imported/stored strings untouched.
    function sheDisplayText(value) {
      return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    // Click/change handlers are declared as data attributes and dispatched by ehs-actions.js
    // (the page CSP forbids inline handlers). Arguments are JSON, HTML-escaped.
    function sheAction(fn, args, pass) {
      let out = `data-on-click="${fn}"`;
      if (args && args.length) out += ` data-args="${sheDisplayText(JSON.stringify(args))}"`;
      if (pass) out += ` data-pass="${pass}"`;
      return out;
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

    // SECURITY: the retired local member list must not stay on shared devices.
    localStorage.removeItem('HANYANG_SAFETY_USERS_V1');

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

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker-3.11.174.min.js';
    }

    window.onload = function () {
      if(window.SHEIndex?.isRiskView())renderAll();
      updateCurrentUserHeader();
    };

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
        const target = new URL("./onepage-integrated.html?v=20261227-shell1", location.href).href;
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

    // renderItemCards, isServerAdmin and requireServerAdmin are provided by risk-v24-ui.js (server roles).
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
        <div ${sheAction('openDocumentItems', [doc.id])} class="bg-white rounded-xl border border-slate-200/90 p-6 hover:border-blue-400 hover:shadow-md transition cursor-pointer flex flex-col justify-between group">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2.5 py-1 rounded-md bg-blue-50 text-[#1d6ce0] font-bold text-xs">
                  ${sheDisplayText(doc.evalType)}
                </span>
                <span class="text-xs font-semibold text-slate-500">
                  ${sheDisplayText(doc.areaTag)}
                </span>
                <span class="px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap">
                  <span class="text-emerald-700">${sheDisplayText(revNoText)}</span>
                  <span class="text-emerald-400">|</span>
                  <span>개정일 ${sheDisplayText(revDateText)}</span>
                </span>
                ${isPdf ? `<span class="px-2 py-0.5 rounded bg-red-50 text-red-600 border border-red-200 text-[11px] font-bold">PDF 원본</span>` : ''}
                ${(hasImages || doc.evalType === '작업장 평가') ? `<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-extrabold">원본 이미지 포함</span>` : ''}
              </div>
              ${adminMode ? `
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  ${sheAction('openDirectReplaceModal', [doc.id], 'event')}
                  class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition"
                >
                  개정파일 덮어쓰기
                </button>
                <button
                  data-she-doc-id="${sheDisplayText(doc.id)}" ${sheAction('openDocumentEditModal', [doc.id], 'event')}
                  class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-[#1d6ce0] border border-slate-200 text-xs font-bold transition"
                >
                  제목·개정 수정
                </button>
              </div>
              ` : ''}
            </div>
            <h4 class="text-base sm:text-[17px] font-extrabold text-slate-900 group-hover:text-[#1d6ce0] transition mb-4">
              ${sheDisplayText(doc.title)}
            </h4>
          </div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-100">
            <span class="text-xs sm:text-sm text-slate-500 font-medium">
              ${adminMode ? `${sheDisplayText(doc.displayCount.toLocaleString())}개 항목 · ` : ''}<span class="text-[11px] text-slate-500">${sheDisplayText(doc.fileName || '원본파일')}</span>
            </span>
            <span class="text-xs sm:text-sm font-bold text-[#1d6ce0] group-hover:translate-x-0.5 transition inline-flex items-center shrink-0">
              항목 보기 &gt;
            </span>
          </div>
        </div>
      `;
      }).join('');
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
        editBtn.textContent = '웹에서 내용 수정';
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
        btn.textContent = '웹에서 내용 수정';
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
              <span>${i === 0 ? '[현재 최신본] ' : '• '}${sheDisplayText(h.revNo)} (${sheDisplayText(h.revDate)}) - ${sheDisplayText(h.note || '')}</span>
              <span class="truncate max-w-[180px] text-[11px] text-slate-500">${sheDisplayText(h.fileName || '')}</span>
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
        revDateInput.value = sheKstToday();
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
      document.getElementById('uploadTargetRevDate').value = sheKstToday();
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
      invalidateRiskExcelRead();
      document.getElementById('adminModal').classList.add('hidden');
    }

    function switchAdminTab(tabName) {
      if(tabName!=='excel')invalidateRiskExcelRead();
      ['excel', 'manual'].forEach(t => {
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
          revDate: sheKstToday()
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
        approvalDate: sheKstToday(),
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

    function updateCurrentUserHeader() {
      // V24 server identity is the only source of the header badge.
      const v = window.SHESEC?.profile;
      if (!window.SHESEC) return;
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
          ? 'px-1.5 py-0.5 rounded text-[11px] font-extrabold bg-blue-600 text-white'
          : 'px-1.5 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700';
      }
      if (dot) dot.className = 'w-2 h-2 rounded-full ' +
        (active ? 'bg-emerald-500' : 'bg-slate-400');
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
    try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}
  });

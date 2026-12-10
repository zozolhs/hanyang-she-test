    let activeExcelWorkbook = null;
    let activeExcelFileName = '';
    let activeExcelSheetRowsMap = {};
// EHS import workflow boundary
    function handleUnifiedFileUpload(event) {
      if (!requireServerAdmin()) return;
      const files = Array.from(event.target.files || []);
      if (files.length === 0) return;
      invalidateRiskExcelRead(); // Any new file selection supersedes pending Excel analysis.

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
    }

    // Excel parsing helpers: risk-excel.js

    // Only the worksheet parser is deferred; source identity helpers stay eager.
    let riskExcelParserPending=null;
    let riskExcelReadSerial=0;
    function invalidateRiskExcelRead(){riskExcelReadSerial++;}
    document.addEventListener('she:session-reset',invalidateRiskExcelRead);
    document.addEventListener('she:permission-hint',invalidateRiskExcelRead);
    window.addEventListener('pagehide',invalidateRiskExcelRead);
    function ensureRiskExcelParser(){
      if(window.EHSRiskExcelParserReady==='20261210-risk-split4')return Promise.resolve();
      if(riskExcelParserPending)return riskExcelParserPending;
      riskExcelParserPending=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='./risk-excel-parser.js?v=20261210-risk-split4';
        script.async=true;
        let done=false,timer=null;
        const finish=error=>{
          if(done)return;done=true;clearTimeout(timer);
          script.onload=script.onerror=null;
          if(error){script.remove();reject(error);}else resolve();
        };
        script.onload=()=>finish(window.EHSRiskExcelParserReady==='20261210-risk-split4'?null:new Error('엑셀 분석 모듈을 초기화하지 못했습니다.'));
        script.onerror=()=>finish(new Error('엑셀 분석 모듈을 불러오지 못했습니다. 파일을 다시 선택하세요.'));
        timer=setTimeout(()=>finish(new Error('엑셀 분석 모듈 로딩 시간이 초과되었습니다. 파일을 다시 선택하세요.')),25000);
        try{document.head.appendChild(script);}catch(error){finish(error);}
      }).finally(()=>{riskExcelParserPending=null;});
      return riskExcelParserPending;
    }
    async function handleExcelFileUpload(file) {
      if(!requireServerAdmin())return;
      const serial=++riskExcelReadSerial;
      const token=sessionStorage.getItem('she_v24_opaque_session_test');
      const current=()=>serial===riskExcelReadSerial&&!!token&&token===sessionStorage.getItem('she_v24_opaque_session_test')&&
        window.SHEIndex?.canWrite('safety')&&!document.getElementById('adminModal').classList.contains('hidden')&&
        !document.getElementById('adminTab_excel').classList.contains('hidden');
      try {
        await Promise.all([window.EHSLibs.ensure("xlsx"),ensureRiskExcelParser()]);
        if(!current())return;
        const reader = new FileReader();
        reader.onload = function (e) {
          if(!current())return;
          try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            openSmartExcelMapperWithWorkbook(workbook, file.name);
          } catch (err) {
            showToast('엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.');
          }
        };
        reader.onerror=()=>{if(current())showToast('엑셀 파일을 읽지 못했습니다. 다시 선택하세요.');};
        reader.readAsArrayBuffer(file);
      }catch(err){if(current())showToast(err.message);}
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
      invalidateRiskExcelRead();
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

    // Sheet extraction: risk-excel.js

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


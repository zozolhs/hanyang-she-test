(function() {
  const META_ROW_ID = "main_v10_meta";
  const CHUNK_PREFIX = "main_v10_chunk_";

  // Retired local login/member keys. Cleared on load so they cannot linger on shared devices.
  ["hy_super_admin_verified_v15","hy_admin_verified_session_v15","hy_logged_user_session_v15"].forEach((k) => {
    try { sessionStorage.removeItem(k); } catch (e) {}
  });
  ["hy_admin_custom_pw_v4","hy_deleted_user_keys_v18"].forEach((k) => {
    try { localStorage.removeItem(k); } catch (e) {}
  });
  const DOC_TABLE_MAPS_KEY = "hy_doc_table_maps_v24";

  // The editor arrays (documentsData, riskItemsData) belong to risk-core.js. Their contents are
  // replaced in place so that every script keeps looking at the same array.
  function replaceRows(target, next) {
    const rows = Array.isArray(next) ? next.slice() : [];
    target.length = 0;
    for (let i = 0; i < rows.length; i++) target.push(rows[i]);
  }

  let isSyncingFromServer = false;
  let isSavingNow = false;
  let pendingRiskSaveAfterFlight = false;
  let isRefreshingUI = false;
  let hasCompletedInitialLoad = false;
  let isPartialRecoveryState = false;
  // Metadata is shown as soon as the authorized server responds; full
  // assessments remain unavailable until every chunk and revision is verified.
  let riskLoadPhase = "metadata"; // metadata | details | ready | error
  let riskLoadRun = 0;
  // The latest revision actually loaded into the editor, NOT merely fetched
  // before a write. Prevent an old tab from restoring pre-revision content.
  let lastVerifiedRiskUpdatedAt = null;
  let syncTimer = null;
  let unconfirmedRiskChanges = false;

  let cachedDocTableMaps = null;
  const fastItemRowSerialMap = new Map();
  let lastProcessedItemsCount = -1;
  let hasPurgedLegacyLocalStorage = false;

  // =========================================================================
  // 옛 테스트용 6개 샘플 문서(7,686건) 즉시 소거 엔진
  // =========================================================================
  function isLegacySampleDoc(docOrItem) {
    // Uploaded documents must never be discarded simply because their titles
    // or filenames match an old bundled demonstration document.
    if (!docOrItem || typeof docOrItem !== "object") return false;
    const id = String(docOrItem.docId ?? docOrItem.id ?? "");
    return /^doc-[1-6]$/.test(id);
  }

  function purgeLegacySampleSixDocsImmediate() {
    const docs = documentsData;
    const items = riskItemsData;

    const removedDocIds = new Set();
    let docsFiltered = false;

    if (Array.isArray(docs) && docs.length > 0) {
      const cleanDocs = docs.filter((d) => {
        if (isLegacySampleDoc(d)) {
          if (d && d.id !== undefined) removedDocIds.add(String(d.id));
          docsFiltered = true;
          return false;
        }
        return true;
      });
      if (docsFiltered) {
        replaceRows(documentsData, cleanDocs);
      }
    }

    if (Array.isArray(items) && items.length > 0 && (docsFiltered || isLegacySampleDoc(items[0]))) {
      const cleanItems = items.filter((it) => {
        if (!it) return false;
        if (it.docId !== undefined && removedDocIds.has(String(it.docId))) return false;
        if (isLegacySampleDoc(it)) return false;
        return true;
      });
      if (cleanItems.length !== items.length) {
        replaceRows(riskItemsData, cleanItems);
      }
    }

    if (!hasPurgedLegacyLocalStorage) {
      hasPurgedLegacyLocalStorage = true;
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (!k || k.startsWith("hy_")) continue;
          const val = localStorage.getItem(k) || "";
          if (val.includes("SUP 덕트 설치 작업") || val.includes("공조기(AHU) 케이싱")) {
            localStorage.removeItem(k);
          }
        }
      } catch (e) {}
    }
  }

  // =========================================================================
  // [핵심 해결] 엑셀 행 번호(rowToSerial) 1순위 매칭 & 중복 문구(1472번) 오염 방지 엔진
  // =========================================================================
  function normalizeCompareText(str) {
    if (!str) return "";
    return String(str)
      .replace(/\s+/g, "")
      .replace(/[^\w가-힣★]/g, "")
      .toLowerCase();
  }

  function getItemRowNumber(it) {
    if (!it || typeof it !== "object") return null;
    const directKeys = ["row", "rowNum", "excelRow", "sourceRow", "origRow", "originalRow", "rowIndex", "line", "r"];
    for (let i = 0; i < directKeys.length; i++) {
      const v = it[directKeys[i]];
      if (v !== undefined && v !== null && v !== "") {
        if (typeof v === "number") return v > 0 ? v : null;
        const n = parseInt(String(v).replace(/\D/g, ""), 10);
        if (!isNaN(n) && n > 0) return n;
      }
    }
    const keys = Object.keys(it);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (/row|line|행/i.test(k)) {
        const n = parseInt(String(it[k] || "").replace(/\D/g, ""), 10);
        if (!isNaN(n) && n > 0) return n;
      }
    }
    return null;
  }

  function getItemDocTitle(it) {
    if (!it || typeof it !== "object") return "";
    return String(it.docTitle || it.docName || it.source || it.documentTitle || it.title || "").trim();
  }

  function getItemDocKey(it) {
    if (!it || typeof it !== "object") return "";
    const dTitle = getItemDocTitle(it);
    if (dTitle) return "TITLE:" + normalizeCompareText(dTitle);
    if (it.docId !== undefined && it.docId !== null && it.docId !== "") return "ID:" + String(it.docId);
    return "DOC_DEFAULT";
  }

  function getItemWorkText(it) {
    if (!it || typeof it !== "object") return "";
    return String(it.taskTitle || it.work || it.step || it.task || it.process || it.category || it.workName || "").trim();
  }

  function getItemMeasureText(it) {
    if (!it || typeof it !== "object") return "";
    return String(it.measureText || it.measure || it.countermeasure || it.action || it.plan || it.solution || it.reductionMeasure || "").trim();
  }

  function getSafeDuplicateKey(it) {
    if (!it || typeof it !== "object") return null;
    const sourceKey = riskExcelRowIdentity(it);
    if (sourceKey) return sourceKey;
    // Preserve existing content-based protection for manually entered/non-Excel items.
    const doc = String(it.docId || "").trim();
    const norm = v => String(v ?? "").normalize("NFKC").replace(/\s+/g," ").trim().toLocaleLowerCase("ko");
    const scope = [
      doc, norm(it.evalType), norm(it.taskTitle || getItemWorkText(it)),
      norm(it.causeObj), norm(it.hazardText),
      norm(it.measureText || getItemMeasureText(it))
    ];
    if (!doc || !scope[2] || !scope[5]) return null;
    return JSON.stringify(scope);
  }

  function applyTrueSerialToItemObject(it, serialNo) {
    if (!it || typeof it !== "object" || !serialNo || isNaN(serialNo)) return false;
    const num = Number(serialNo);
    if (num <= 0) return false;

    let changed = false;
    if (it.excelSerialNo !== num) {
      it.excelSerialNo = num;
      changed = true;
    }
    const keys = ["no", "num", "number", "itemNo", "itemNumber", "seq", "index", "idx", "order"];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (it[k] !== undefined && typeof it[k] !== "object" && it[k] !== num) {
        it[k] = num;
        changed = true;
      }
    }
    return changed;
  }

  function getStoredDocTableMaps() {
    if (cachedDocTableMaps !== null) return cachedDocTableMaps;
    try {
      cachedDocTableMaps = JSON.parse(localStorage.getItem(DOC_TABLE_MAPS_KEY) || "{}");
    } catch (e) {
      cachedDocTableMaps = {};
    }
    return cachedDocTableMaps;
  }

  function saveStoredDocTableMaps(mapsObj) {
    cachedDocTableMaps = mapsObj || {};
    try {
      localStorage.setItem(DOC_TABLE_MAPS_KEY, JSON.stringify(cachedDocTableMaps));
    } catch (e) {}
  }

  function rebuildFastItemRowLookupMap(itemsArr) {
    fastItemRowSerialMap.clear();
    if (!Array.isArray(itemsArr)) return;
    for (let i = 0; i < itemsArr.length; i++) {
      const it = itemsArr[i];
      if (!it) continue;
      const serial = it.excelSerialNo || it.no || it.itemNo || it.num;
      if (!serial) continue;
      const rNum = getItemRowNumber(it);
      const dTitle = getItemDocTitle(it);
      if (dTitle && rNum) {
        fastItemRowSerialMap.set(`${dTitle}__${rNum}`, Number(serial));
      }
    }
  }

  function colLettersToIndex(letters) {
    let col = 0;
    for (let i = 0; i < letters.length; i++) {
      col = col * 26 + (letters.charCodeAt(i) - 64);
    }
    return col - 1;
  }

  function getCellString(cellObj) {
    if (cellObj === undefined || cellObj === null) return "";
    if (typeof cellObj === "object") {
      if (cellObj.w !== undefined && String(cellObj.w).trim() !== "") return String(cellObj.w).trim();
      if (cellObj.v !== undefined && cellObj.v !== null) return String(cellObj.v).trim();
      return "";
    }
    return String(cellObj).trim();
  }

  function parseSerialFromText(txt) {
    if (!txt) return null;
    const clean = String(txt).replace(/\.$/, "").trim();
    if (/^\d{1,4}$/.test(clean)) {
      const n = parseInt(clean, 10);
      if (n >= 1 && n <= 9999 && !(n >= 2020 && n <= 2035)) {
        return n;
      }
    }
    return null;
  }

  // 엑셀 추출 시 여러 공정에 중복 등장하는 안전대책 문구('어두운 작업장소...' 등)는 -1(중복 문구)로 표시해 텍스트 오매칭을 원천 차단!
  function registerUniqueMapping(mapObj, key, serialNo) {
    if (!key) return;
    if (mapObj[key] === undefined) {
      mapObj[key] = serialNo;
    } else if (mapObj[key] !== serialNo) {
      mapObj[key] = -1; // 2곳 이상의 다른 번호에 중복 등장한 문구는 번호 고정에서 제외
    }
  }

  function extractStructuredTableFromWorkbook(wb, sourceFileName) {
    if (!wb || !Array.isArray(wb.SheetNames) || !wb.Sheets) return null;

    const rowToSerial = {};
    const textToSerial = {};
    const workMeasureToSerial = {};
    let totalExtracted = 0;

    wb.SheetNames.forEach((sName) => {
      const sheet = wb.Sheets[sName];
      if (!sheet || typeof sheet !== "object") return;

      const grid = {};
      let maxCol0 = 0;

      if (Array.isArray(sheet["!data"])) {
        sheet["!data"].forEach((rowArr, r0) => {
          if (!Array.isArray(rowArr)) return;
          rowArr.forEach((cellObj, c0) => {
            const val = getCellString(cellObj);
            if (val) {
              if (!grid[r0]) grid[r0] = {};
              grid[r0][c0] = val;
              if (c0 > maxCol0) maxCol0 = c0;
            }
          });
        });
      }

      Object.keys(sheet).forEach((cellKey) => {
        if (cellKey.startsWith("!")) return;
        const m = cellKey.match(/^\$?([A-Z]+)\$?(\d+)$/i);
        if (!m) return;
        const c0 = colLettersToIndex(m[1].toUpperCase());
        const r0 = parseInt(m[2], 10) - 1;
        if (r0 < 0 || c0 < 0 || c0 > 40) return;

        const val = getCellString(sheet[cellKey]);
        if (val) {
          if (!grid[r0]) grid[r0] = {};
          grid[r0][c0] = val;
          if (c0 > maxCol0) maxCol0 = c0;
        }
      });

      if (Array.isArray(sheet["!merges"])) {
        sheet["!merges"].forEach((mg) => {
          if (!mg || !mg.s || !mg.e) return;
          const topVal = grid[mg.s.r] && grid[mg.s.r][mg.s.c] ? grid[mg.s.r][mg.s.c] : "";
          if (!topVal) return;
          for (let r = mg.s.r; r <= mg.e.r; r++) {
            if (!grid[r]) grid[r] = {};
            for (let c = mg.s.c; c <= mg.e.c; c++) {
              if (!grid[r][c]) grid[r][c] = topVal;
            }
          }
        });
      }

      const colSerialCounts = [0, 0, 0, 0, 0, 0];
      Object.keys(grid).forEach((rKey) => {
        const rowObj = grid[rKey];
        for (let c = 0; c <= 5; c++) {
          if (parseSerialFromText(rowObj[c]) !== null) {
            colSerialCounts[c]++;
          }
        }
      });

      let primarySerialCol = 1;
      let maxCnt = -1;
      for (let c = 0; c <= 5; c++) {
        if (colSerialCounts[c] > maxCnt) {
          maxCnt = colSerialCounts[c];
          primarySerialCol = c;
        }
      }

      Object.keys(grid).forEach((rKey) => {
        const r0 = parseInt(rKey, 10);
        const excelRow1 = r0 + 1;
        const rowObj = grid[r0];

        let serialNo = parseSerialFromText(rowObj[primarySerialCol]);
        if (serialNo === null) {
          for (let c = 0; c <= 4; c++) {
            const cand = parseSerialFromText(rowObj[c]);
            if (cand !== null) {
              serialNo = cand;
              break;
            }
          }
        }
        if (serialNo === null) return;

        const textCells = [];
        const seenInRow = new Set();
        for (let c = 0; c <= maxCol0; c++) {
          if (c === primarySerialCol) continue;
          const t = (rowObj[c] || "").trim();
          if (t.length >= 2 && parseSerialFromText(t) === null && !seenInRow.has(t)) {
            seenInRow.add(t);
            textCells.push(t);
          }
        }

        if (textCells.length === 0) return;

        rowToSerial[excelRow1] = serialNo;
        totalExtracted++;

        const normWork = normalizeCompareText(textCells[0]);

        textCells.forEach((cellTxt) => {
          const normCell = normalizeCompareText(cellTxt);
          if (normCell.length >= 6) {
            const prefix18 = normCell.slice(0, 18);
            const prefix28 = normCell.slice(0, 28);
            registerUniqueMapping(textToSerial, prefix18, serialNo);
            registerUniqueMapping(textToSerial, prefix28, serialNo);
            registerUniqueMapping(textToSerial, normCell, serialNo);

            if (normWork) {
              registerUniqueMapping(workMeasureToSerial, `${normWork}__${prefix18}`, serialNo);
              registerUniqueMapping(workMeasureToSerial, `${normWork}__${normCell}`, serialNo);
            }
          }
        });
      });
    });

    if (totalExtracted === 0) return null;

    return {
      fileName: sourceFileName || "",
      rowToSerial: rowToSerial,
      textToSerial: textToSerial,
      workMeasureToSerial: workMeasureToSerial
    };
  }

  // [결정적 해결] 번호 조회 시 무조건 1순위로 해당 문서의 '엑셀 행 번호(rowToSerial[rNum])'를 조회!
  // -> '어두운 작업장소...'처럼 여러 페이지(8행, 307행, 515행, 696행)에 같은 문구가 나와도 각자의 행 번호에 맞는 정확한 순번이 매칭됨!
  function findExactSerialForItemFromMap(it, docMap) {
    if (!it || !docMap) return null;

    const rNum = getItemRowNumber(it);

    // 1순위: 엑셀 원본 행 번호(8행 -> 1번, 307행 -> 해당번호, 515행 -> 해당번호...)
    if (rNum && docMap.rowToSerial && docMap.rowToSerial[rNum] !== undefined) {
      return docMap.rowToSerial[rNum];
    }

    // 2순위: 행 번호가 없을 때만 [작업명 + 안전대책] 조합 확인 (단, -1 중복 문구가 아닐 때만)
    const normWork = normalizeCompareText(getItemWorkText(it));
    const normMeasure = normalizeCompareText(getItemMeasureText(it));

    if (normWork && normMeasure.length >= 6 && docMap.workMeasureToSerial) {
      const k1 = `${normWork}__${normMeasure.slice(0, 18)}`;
      const v1 = docMap.workMeasureToSerial[k1];
      if (v1 !== undefined && v1 > 0) return v1;
    }

    // No mitigation-only fallback: a countermeasure is reusable across
    // different work categories and must not identify a serial number.

    return null;
  }

  function deduplicateSingleArrayFast(arr, docItemCounters) {
    if (!Array.isArray(arr) || arr.length === 0) return { list: arr, removed: 0, serialFixed: 0 };
    const seenKeys = new Set();
    const deduped = [];
    let removed = 0;
    let serialFixed = 0;

    const allDocMaps = getStoredDocTableMaps();
    const seqTracker = new Map();

    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      if (!it || typeof it !== "object") continue;

      if (isLegacySampleDoc(it)) {
        removed++;
        continue;
      }

      const safeDupKey = getSafeDuplicateKey(it);
      if (safeDupKey !== null) {
        if (seenKeys.has(safeDupKey)) {
          removed++;
          continue;
        }
        seenKeys.add(safeDupKey);
      }

      const docKey = getItemDocKey(it);
      const dTitle = getItemDocTitle(it);
      const seqNo = (seqTracker.get(docKey) || 0) + 1;
      seqTracker.set(docKey, seqNo);
      docItemCounters.set(docKey, seqNo);

      const docMap = dTitle ? allDocMaps[dTitle] : null;
      const mappedSerial = docMap ? findExactSerialForItemFromMap(it, docMap) : null;

      if (riskExcelRowIdentity(it)) {
        // The imported number is authoritative; never renumber stored Excel rows.
      } else if (mappedSerial !== null) {
        if (applyTrueSerialToItemObject(it, mappedSerial)) {
          serialFixed++;
        }
      } else if (!it.excelSerialNo) {
        if (applyTrueSerialToItemObject(it, seqNo)) {
          serialFixed++;
        }
      }

      deduped.push(it);
    }

    if (removed > 0) {
      const recount = new Map();
      for (let i = 0; i < deduped.length; i++) {
        const it = deduped[i];
        const dKey = getItemDocKey(it);
        const dTitle = getItemDocTitle(it);
        const sNo = (recount.get(dKey) || 0) + 1;
        recount.set(dKey, sNo);
        if (!riskExcelRowIdentity(it) && !allDocMaps[dTitle]) {
          applyTrueSerialToItemObject(it, sNo);
        }
      }
    }

    return { list: deduped, removed: removed, serialFixed: serialFixed };
  }

  function processAndDeduplicateAllItemsOnce(forceRun) {
    purgeLegacySampleSixDocsImmediate();

    const items = riskItemsData;
    const docs = documentsData;
    if (!Array.isArray(items) || items.length === 0) return false;

    if (!forceRun && items.length === lastProcessedItemsCount) {
      return false;
    }

    const docItemCounters = new Map();
    const mainRes = deduplicateSingleArrayFast(items, docItemCounters);
    let anyChanged = mainRes.removed > 0 || mainRes.serialFixed > 0;

    if (anyChanged) {
      replaceRows(riskItemsData, mainRes.list);
    }

    const currentItems = riskItemsData;
    lastProcessedItemsCount = currentItems.length;
    rebuildFastItemRowLookupMap(currentItems);

    let docUpdated = false;
    if (Array.isArray(docs) && docs.length > 0) {
      const cleanDocs = docs.filter((d) => !isLegacySampleDoc(d));
      if (cleanDocs.length !== docs.length) {
        docUpdated = true;
        anyChanged = true;
      }

      for (let i = 0; i < cleanDocs.length; i++) {
        const d = cleanDocs[i];
        if (!d || typeof d !== "object") continue;
        const dKeyByTitle = "TITLE:" + normalizeCompareText(d.title || d.name || "");
        const dKeyById = d.id !== undefined ? "ID:" + String(d.id) : "";
        const actualCnt = docItemCounters.get(dKeyByTitle) || docItemCounters.get(dKeyById);
        const origExpected = Number(d.count || d.itemCount || 0);
        if (actualCnt !== undefined && actualCnt >= Math.max(10, origExpected * 0.8)) {
          if (d.count !== undefined && d.count !== actualCnt) {
            d.count = actualCnt;
            docUpdated = true;
          }
          if (d.itemCount !== undefined && d.itemCount !== actualCnt) {
            d.itemCount = actualCnt;
            docUpdated = true;
          }
        }
      }

      if (docUpdated) {
        replaceRows(documentsData, cleanDocs);
      }
    }

    return anyChanged || docUpdated;
  }

  function matchAndBindExtractedTableToItems(extractedTable, triggerSave) {
    // A spreadsheet being opened is not an approved import. Never infer
    // ownership by matching mitigation text, or save a stale browser snapshot.
    if (!extractedTable?.fileName || !extractedTable?.textToSerial) return;
    const docs = documentsData;
    const norm = v => String(v || "").normalize("NFKC").trim().toLocaleLowerCase("ko");
    const matches = docs.filter(d =>
      norm(d?.fileName || d?.file) === norm(extractedTable.fileName)
    );
    if (matches.length !== 1) return;
    const doc = matches[0];
    // A title-keyed legacy map is unsafe if multiple documents share a title.
    if (docs.filter(d => norm(d?.title || d?.name) === norm(doc.title || doc.name)).length !== 1)
      return;
    const maps = getStoredDocTableMaps();
    maps[String(doc.title || doc.name).trim()] = extractedTable;
    saveStoredDocTableMaps(maps);
    // No processAndDeduplicateAllItemsOnce, refreshUI or database save here.
    // The current approved file can only be persisted by its atomic import.
  }

  // [핵심 수정] 카드 및 모달창에서 번호를 찾을 때도 무조건 1순위는 '엑셀 행 번호(rowToSerial[excelRowNum])'!
  function lookupSerialForCardOrModalFast(docName, excelRowNum, workText, measureText, fallbackItemNo) {
    const allDocMaps = getStoredDocTableMaps();
    const docMap = docName ? allDocMaps[docName] : null;

    // 1순위: 해당 문서의 엑셀 행 번호 매핑 (8행, 307행, 515행, 696행 각각 100% 고유 번호 반환!)
    if (docMap && excelRowNum && docMap.rowToSerial && docMap.rowToSerial[excelRowNum] !== undefined) {
      return docMap.rowToSerial[excelRowNum];
    }

    // 2순위: 인메모리 [문서명__행번호] 고속 해시맵 조회
    if (docName && excelRowNum) {
      const fastVal = fastItemRowSerialMap.get(`${docName}__${excelRowNum}`);
      if (fastVal !== undefined) return fastVal;
    }

    // 3순위: 행 번호가 없는 항목에 한해서만 [작업명+안전대책] 고유 문구 매핑 확인
    if (docMap && measureText && measureText.length >= 6) {
      const normM = normalizeCompareText(measureText);
      if (normM.length >= 6) {
        if (workText && docMap.workMeasureToSerial) {
          const normW = normalizeCompareText(workText);
          const k = `${normW}__${normM.slice(0, 18)}`;
          const v = docMap.workMeasureToSerial[k];
          if (v !== undefined && v > 0) return v;
        }
        // A shared mitigation sentence alone cannot identify a task row.
      }
    }

    return fallbackItemNo || null;
  }

  function handleExcelFileInputChange(input) {
    if (!input || !input.files || input.files.length === 0) return;
    Array.from(input.files).forEach((file) => {
      if (!file || !/\.(xlsx|xls|csv)$/i.test(file.name)) return;

      // The upload window reads the same file: both use one parsed workbook (risk-import.js).
      void (async () => {
        try {
          await window.EHSLibs.ensure("xlsx");
          if (!window.SHEIndex?.canWrite("safety")) return;
          const extracted = extractStructuredTableFromWorkbook(await readRiskWorkbook(file), file.name);
          if (extracted) {
            setTimeout(() => matchAndBindExtractedTableToItems(extracted, false), 250);
          }
        } catch (err) {}
      })();
    });
  }

  function setupExcelSerialNumberExtractor() {
    // Preserve workbook parsing without overriding XLSX.read or intercepting
    // every browser file-input click. A targeted input listener is sufficient.
    document.addEventListener("change", e => {
      if (e.target?.id === "excelFileInput")
        handleExcelFileInputChange(e.target);
    }, true);
  }

  // [핵심 해결 2] 상세보기 모달창이 열릴 때마다 이전 항목의 행 번호(8행) 캐시를 버리고 현재 항목의 실제 행 번호(307행 등)를 실시간으로 읽음!
  function enhanceDetailModalWithSerialAndCalibration() {
    const modalRoot=document.getElementById("itemDetailModal");
    if (!modalRoot || modalRoot.classList.contains("hidden")) return;
    if (modalRoot.dataset.sourceSerialVerified === "1") return;
    // Avoid rescanning the entire page on every DOM observer event.
    const allEls = Array.from(modalRoot.querySelectorAll("div, span, p"));
    const rowLabelEl = allEls.find((el) => {
      if (el.children.length > 0) return false;
      const t = (el.textContent || "").trim();
      return t === "원본 행" || t === "원본 엑셀 번호 (행 위치)" || t === "원본 표 순번";
    });
    if (!rowLabelEl) return;

    const rowBox = rowLabelEl.parentElement;
    const modalBox = rowLabelEl.closest("div.bg-white, div.rounded-2xl, div.rounded-3xl, div.p-6, div.p-8");
    if (!rowBox || !modalBox) return;

    const docLabelEl = allEls.find((el) => (el.textContent || "").trim() === "문서명" && el.children.length === 0 && modalBox.contains(el));
    const itemNoLabelEl = allEls.find((el) => (el.textContent || "").trim() === "항목 번호" && el.children.length === 0 && modalBox.contains(el));
    const measureLabelEl = allEls.find((el) => (el.textContent || "").includes("안전대책") && el.children.length === 0 && modalBox.contains(el));

    const docNameVal = docLabelEl && docLabelEl.nextElementSibling ? (docLabelEl.nextElementSibling.textContent || "").trim() : "";
    const measureVal = measureLabelEl && measureLabelEl.nextElementSibling ? (measureLabelEl.nextElementSibling.textContent || "").trim() : "";
    const rowValueEl = rowLabelEl.nextElementSibling;
    if (!rowValueEl) return;

    // 현재 rowValueEl에 적힌 텍스트('307행' 또는 '원본 260번 (엑셀 307행)')에서 항상 최신 행 번호를 직접 추출!
    const currentRowTxt = (rowValueEl.textContent || "").trim();
    const mRow = currentRowTxt.match(/(?:엑셀\s*)?(\d+)\s*행/);
    const excelRowNum = mRow ? parseInt(mRow[1], 10) : parseInt(currentRowTxt.replace(/\D/g, ""), 10);
    if (!excelRowNum || isNaN(excelRowNum)) return;

    let itemNoFromModal = null;
    if (itemNoLabelEl && itemNoLabelEl.nextElementSibling) {
      const curItemTxt = (itemNoLabelEl.nextElementSibling.textContent || "").trim();
      const mNo = curItemTxt.match(/(\d+)/);
      if (mNo) itemNoFromModal = parseInt(mNo[1], 10);
    }

    const serialNo = lookupSerialForCardOrModalFast(docNameVal, excelRowNum, "", measureVal, itemNoFromModal);

    rowLabelEl.textContent = "원본 표 순번";
    if (serialNo !== null && serialNo !== undefined) {
      const desiredRowHtml = `<span class="hy-orig-serial-highlight">원본 ${sheDisplayText(serialNo)}번</span> <span style="font-size:12px;color:#64748b;font-weight:600;margin-left:4px;">(엑셀 ${sheDisplayText(excelRowNum)}행)</span>`;
      if (rowValueEl.innerHTML !== desiredRowHtml) {
        rowValueEl.innerHTML = desiredRowHtml;
      }
      if (itemNoLabelEl && itemNoLabelEl.nextElementSibling) {
        const desiredItemHtml = `<span style="color:#1d4ed8;font-weight:800;">원본 ${sheDisplayText(serialNo)}번 항목</span>`;
        if (itemNoLabelEl.nextElementSibling.innerHTML !== desiredItemHtml) {
          itemNoLabelEl.nextElementSibling.innerHTML = desiredItemHtml;
        }
      }
    }
  }

  // =========================================================================
  // 상세보기 클릭 시 원본 위치·일련번호 보강
  // =========================================================================
  function setupDetailModalClickHook() {
    document.addEventListener("click", (e) => {
      const target = e.target.closest("button, a, div, span");
      if (!target || target.closest("#sheAuthOverlay, #sheSecureAdmin")) return;
      const text = (target.textContent || "").replace(/\s+/g, " ").trim();
      if (text.includes("원본 위치 및 상세보기") || text.includes("읽기 화면으로 보기")) {
        setTimeout(() => enhanceDetailModalWithSerialAndCalibration(), 40);
      }
    }, true);
  }

  function setStatus(state, text) {
    const label=document.getElementById("sheSafetySyncStatus");
    if (!label) return;
    label.textContent=text;
    label.title=text;
    label.style.color=state==="ok"?"#15803d":state==="work"?"#92400e":"#b91c1c";
  }

  // =========================================================================
  // 무손실 클라우드 DB 동기화 & 부분 유실 보호 브레이크
  // =========================================================================
  if (!window.SHESEC?.client) return;
  const sb = window.SHESEC.client;

  function getExpectedTotalItemsFromDocs(docsArr) {
    if (!Array.isArray(docsArr)) return 0;
    let sum = 0;
    docsArr.forEach((d) => {
      if (!d || isLegacySampleDoc(d)) return;
      // The atomic Excel import writes displayCount. Legacy documents may
      // instead provide count or itemCount; keep those as fallbacks.
      const reported = [d.displayCount, d.count, d.itemCount].find((value) =>
        value !== null && value !== undefined && value !== '' &&
        Number.isSafeInteger(Number(value)) && Number(value) >= 0
      );
      if (reported !== undefined) sum += Number(reported);
    });
    return sum;
  }

  async function saveAllDataToSupabase(showNotification) {
    if (window.SHEIndex && !window.SHEIndex.canWrite('safety')) return;
    if (!hasCompletedInitialLoad || isSyncingFromServer) return;
    if (isSavingNow) {
      pendingRiskSaveAfterFlight = true;
      unconfirmedRiskChanges = true;
      return;
    }

    const docsCheck = documentsData;
    const itemsCheck = riskItemsData;
    const expectedTotal = getExpectedTotalItemsFromDocs(docsCheck);

    if (!showNotification && (isPartialRecoveryState || (expectedTotal >= 500 && itemsCheck.length < expectedTotal * 0.7))) {
      return;
    }

    isSavingNow = true;
    let savedSuccessfully = false;

    try {
      processAndDeduplicateAllItemsOnce(false);

      const docs = documentsData.slice();
      const items = riskItemsData.slice();

      // Read the server metadata before every write, including manual saves.
      // If client state unexpectedly loses all documents or a large fraction
      // of records, do not overwrite an intact server snapshot.
      const {data: serverMeta, error: serverCheckError} = await sb
        .from("hanyang_safety_store")
        .select("id,documents,items,updated_at").eq("id",META_ROW_ID).maybeSingle();
      if (serverCheckError || !serverMeta) {
        setStatus("err","최신 서버 자료 확인 실패 · 저장 차단");
        if (showNotification) alert("서버 확인에 실패하여 저장이 차단됐습니다. 새로고침 후 다시 확인하세요.");
        return;
      }
      if (!lastVerifiedRiskUpdatedAt ||
          serverMeta.updated_at !== lastVerifiedRiskUpdatedAt) {
        isPartialRecoveryState = true;
        setStatus("err","다른 업로드 또는 개정으로 서버 버전이 변경됐습니다. 기존 화면의 자동저장을 차단했습니다. 서버 자료를 새로고침하세요.");
        if (showNotification) alert("서버에 더 최신 위험성평가가 있습니다. 오래된 화면의 자료로 덮어쓸 수 없습니다. 새로고침하세요.");
        return;
      }
      const serverDocs = Array.isArray(serverMeta.documents) ? serverMeta.documents : [];
      const serverTotal = Number(serverMeta.items?.[0]?.totalItems || 0);
      const unsafeEmpty = serverDocs.length > 0 && docs.length === 0;
      const unsafeDrop = serverTotal >= 100 && items.length < serverTotal * 0.8;
      if (unsafeEmpty || unsafeDrop) {
        setStatus("err",`⚠️ 자료 대량 감소 감지 · 저장 차단 (서버 ${serverTotal}건 / 현재 ${items.length}건)`);
        if (showNotification) alert("평가 자료가 대량 감소하는 변경이 감지돼 저장을 차단했습니다. 기존 서버 자료를 확인하세요.");
        return;
      }

      if(!window.SHESEC?.saveSafetySnapshot)
        throw new Error("위험성평가 저장 모듈이 최신 상태가 아닙니다. Ctrl+Shift+R로 새로고침하세요.");
      setStatus("work", `서버 안전 저장 중... (${items.length.toLocaleString()}건)`);
      // Save every chunk in staging, then activate as one atomic transaction.
      const confirmed = await window.SHESEC.saveSafetySnapshot({
        documents:docs,items,expectedVersion:lastVerifiedRiskUpdatedAt
      },(part,total)=>{
        setStatus("work",`위험성평가 저장 ${part}/${total} · 서버 확정 대기`);
      });
      if(Number(confirmed.total_items)!==items.length)
        throw new Error("서버 확정 항목 수 검증 실패. 관리자 확인이 필요합니다.");
      // Record the version generated by our own completed commit. If this
      // cannot be verified, block subsequent auto-saves until a fresh read.
      lastVerifiedRiskUpdatedAt = null;
      const versionCheck = await sb.from("hanyang_safety_store")
        .select("id,items,documents,updated_at").eq("id",META_ROW_ID).maybeSingle();
      if (!versionCheck.error && versionCheck.data &&
          Number(versionCheck.data.items?.[0]?.totalItems) === items.length &&
          Array.isArray(versionCheck.data.documents) &&
          versionCheck.data.documents.length === docs.length &&
          docs.every(d=>versionCheck.data.documents.some(sd =>
            sd.id===d.id && sd.revNo===d.revNo && sd.fileName===d.fileName))) {
        lastVerifiedRiskUpdatedAt = versionCheck.data.updated_at;
      }
      savedSuccessfully = true;
      unconfirmedRiskChanges = false;
      if (!lastVerifiedRiskUpdatedAt) {
        isPartialRecoveryState = true;
        setStatus("err","서버 저장은 완료됐으나 최신 버전 확인이 필요합니다. 추가 자동저장은 차단됐습니다.");
      }
      const nowStr = new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      if (lastVerifiedRiskUpdatedAt)
        setStatus("ok", `DB 저장됨 (${items.length.toLocaleString()}건 · ${nowStr})`);
      if (showNotification && typeof showToast === "function") {
        showToast(`☁️ 문서 ${docs.length}개 · 세부항목 ${items.length.toLocaleString()}건이 저장되었습니다.`);
      }
    } catch(saveError) {
      unconfirmedRiskChanges = true;
      const reason = saveError?.message || "알 수 없는 저장 오류";
      setStatus("err","❌ 위험성평가 저장 실패 · 기존 DB 상태 보존: "+reason);
      console.error("[EHS SAFETY] atomic save rejected:",reason);
      if(showNotification)alert("위험성평가 저장 실패: "+reason);
    } finally {
      isSavingNow = false;
      if (pendingRiskSaveAfterFlight) {
        pendingRiskSaveAfterFlight = false;
        if (savedSuccessfully && hasCompletedInitialLoad && !isPartialRecoveryState) {
          // Edits made while a previous save was in-flight must be persisted.
          // Without this retry, successive uploads could appear successful
          // but disappear after refreshing the page.
          unconfirmedRiskChanges = true;
          clearTimeout(syncTimer);
          syncTimer = setTimeout(() => {
            syncTimer = null;
            if (!window.SHEIndex || window.SHEIndex.canWrite('safety'))
              void saveAllDataToSupabase(false);
          }, 450);
          setStatus("work","추가 변경사항 자동 저장 대기 중...");
        } else {
          unconfirmedRiskChanges = true;
          setStatus("err","이전 저장 실패 · 추가 변경사항 저장 보류. 서버 상태 확인 필요");
        }
      }
    }
  }

  function applyFullStateToPage(docs, items) {
    isSyncingFromServer = true;
    try {
      if (Array.isArray(docs)) replaceRows(documentsData, docs);
      if (Array.isArray(items)) replaceRows(riskItemsData, items);
      const hadDupOrFixed = processAndDeduplicateAllItemsOnce(true);
      refreshUI();
      return hadDupOrFixed;
    } finally {
      isSyncingFromServer = false;
    }
  }

  // Bound simultaneous large reads; preserve ordering and complete-snapshot validation.
  async function mapRiskBatches(groups,limit,read){
    const result=new Array(groups.length);let next=0;
    await Promise.all(Array.from({length:Math.min(limit,groups.length)},async()=>{
      while(next<groups.length){const index=next++;result[index]=await read(groups[index]);}
    }));
    return result;
  }

  async function loadAllDataFromSupabase() {
    const thisRun = ++riskLoadRun;
    riskLoadPhase = "metadata";
    isPartialRecoveryState = true;
    lastVerifiedRiskUpdatedAt = null;
    setStatus("work", "위험성평가 문서 목록 확인 중 · 기존 서버 자료 보존");

    // V24 accounts live on the server; the retired member master row is not read.
    const metaRes = await sb.from("hanyang_safety_store").select("*").eq("id", META_ROW_ID).maybeSingle();
    if (thisRun !== riskLoadRun) return;

    if (metaRes.error || !metaRes.data) {
      riskLoadPhase = "error";
      isPartialRecoveryState = true;
      lastVerifiedRiskUpdatedAt = null;
      setStatus("err","서버 문서 정보 조회 실패 · 현재 화면 유지 · 자동저장 차단");
      if (typeof renderAll==="function") renderAll();
      return;
    }
    const metaRow = metaRes.data;

    const metaInfo = (Array.isArray(metaRow.items) && metaRow.items[0] && (metaRow.items[0].__v10Meta || metaRow.items[0].__v9Meta))
      ? metaRow.items[0]
      : { chunkCount: 0, totalItems: 0 };

    if (metaInfo.docTableMapsV24 && typeof metaInfo.docTableMapsV24 === "object") {
      const localMaps = getStoredDocTableMaps();
      Object.keys(metaInfo.docTableMapsV24).forEach((k) => {
        localMaps[k] = metaInfo.docTableMapsV24[k];
      });
      saveStoredDocTableMaps(localMaps);
    }

    // Fail closed if server chunks are missing, even when document metadata
    // lacks legacy count fields. totalItems is the authoritative item count.
    const serverExpected = Math.max(
      Number(metaInfo.totalItems || 0),
      getExpectedTotalItemsFromDocs(metaRow.documents || [])
    );

    // Show only document metadata from the authenticated server immediately.
    // Never present stale detail rows as a current revision or permit edits
    // before verifying the complete, version-matched item snapshot.
    riskLoadPhase = "details";
    replaceRows(documentsData, metaRow.documents || []);
    replaceRows(riskItemsData, []);
    if (selectedDocumentId && selectedDocumentId !== "ALL_SEARCH" &&
        !(metaRow.documents || []).some(d=>d?.id===selectedDocumentId)) {
      selectedDocumentId = null;
    }
    setStatus("work","서버 문서 " + (metaRow.documents||[]).length +
      "개 확인 · 세부항목 " + Number(metaInfo.totalItems||0).toLocaleString() +
      "건 검증하여 불러오는 중");
    if (typeof renderAll === "function") renderAll();

    const isServerMetaTruncated = serverExpected >= 500 && Number(metaInfo.totalItems || 0) < serverExpected * 0.7;
    const scanChunkCount = isServerMetaTruncated ? 15 : Math.max(Number(metaInfo.chunkCount || 0), 0);

    let allLoadedItems = [];
    if (scanChunkCount > 0) {
      const chunkIds = Array.from({ length: scanChunkCount }, (_, i) => `${CHUNK_PREFIX}${i}`);
      // Fetch two-chunk (~1 MB) batches concurrently instead of chaining
      // five serial requests. Do not load untrusted or incomplete snapshots.
      // A snapshot already verified on this device is only revalidated: one conditional request per 30 chunks (server limit).
      const groups=[],groupSize=await window.SHESEC?.riskSnapshotCached?.(chunkIds,metaRow.updated_at)?30:2;
      if (thisRun !== riskLoadRun) return;
      for(let start=0;start<chunkIds.length;start+=groupSize)
        groups.push(chunkIds.slice(start,start+groupSize));
      let completed=0;
      const batches=await mapRiskBatches(groups,window.matchMedia('(max-width:900px), (pointer:coarse)').matches?2:3,async group=>{
        for(let attemptNo=0;attemptNo<2;attemptNo++){
          if(thisRun!==riskLoadRun)return null;
          try{
            const result=await sb.from("hanyang_safety_store")
              .select("id,items").in("id",group);
            if (!result.error && Array.isArray(result.data)){
              completed+=group.length;
              if (thisRun===riskLoadRun)
                setStatus("work","서버 문서 " + (metaRow.documents||[]).length +
                  "개 확인 · 세부항목 수신 " + completed + "/" + chunkIds.length + "구간");
              return result.data;
            }
          }catch(fetchErr){
            if(attemptNo===1) console.warn("[EHS SAFETY] chunk fetch failed",fetchErr);
          }
        }
        return null;
      });
      if (thisRun !== riskLoadRun) return;
      if (batches.some(batch=>!Array.isArray(batch))){
        riskLoadPhase="error";
        isPartialRecoveryState=true;
        lastVerifiedRiskUpdatedAt=null;
        setStatus("err","문서 목록은 확인됐으나 세부항목 조회에 실패했습니다. 서버 자료는 보존되며 자동저장이 차단됩니다. 새로고침하세요.");
        if (typeof renderAll==="function") renderAll();
        return;
      }
      const chunkRows=batches.flat();
      chunkRows.sort((a,b)=>
        Number(a.id.replace(CHUNK_PREFIX,""))-Number(b.id.replace(CHUNK_PREFIX,"")));
      chunkRows.forEach(cr=>{
        if (Array.isArray(cr.items)) {
          for(const it of cr.items) if(it && !isLegacySampleDoc(it))allLoadedItems.push(it);
        }
      });
    }

    const serverTotal=Number(metaInfo.totalItems || 0);
    // For complete server snapshots, never trust a partially received chunk
    // collection or silently display zero when the server holds 1,234 rows.
    if (!Number.isSafeInteger(serverTotal) || serverTotal < 0 ||
        allLoadedItems.length !== serverTotal) {
      riskLoadPhase = "error";
      lastVerifiedRiskUpdatedAt = null;
      isPartialRecoveryState = true;
      setStatus("err", "위험성평가 수신 건수 불일치 · 서버 " +
        serverTotal.toLocaleString() + "건 / 수신 " +
        allLoadedItems.length.toLocaleString() + "건 · 서버 저장 차단");
      if (typeof renderAll==="function") renderAll();
      return;
    }

    const checkVersion = await sb.from("hanyang_safety_store")
      .select("id,updated_at").eq("id",META_ROW_ID).maybeSingle();
    if (thisRun !== riskLoadRun) return;
    if (checkVersion.error || !checkVersion.data ||
        checkVersion.data.updated_at !== metaRow.updated_at) {
      riskLoadPhase = "error";
      isPartialRecoveryState=true;
      lastVerifiedRiskUpdatedAt=null;
      setStatus("err","서버 자료를 읽는 동안 새 개정이 등록됐습니다. 이전 버전 화면 반영을 차단했습니다. 새로고침하세요.");
      if (typeof renderAll==="function") renderAll();
      return;
    }

    hasCompletedInitialLoad = true;
    const cleanedOrFixed = applyFullStateToPage(metaRow.documents || [], allLoadedItems);
    const finalDocs = documentsData;
    const finalItems = riskItemsData;
    // A failed, unsaved local document may still be selected in the UI.
    // After a verified server refresh, return to the real document list.
    if (selectedDocumentId && selectedDocumentId !== "ALL_SEARCH" &&
        !finalDocs.some(d => d?.id === selectedDocumentId)) {
      selectedDocumentId = null;
      if (typeof renderAll === "function") renderAll();
    }

    if (finalItems.length !== serverTotal || serverExpected !== serverTotal) {
      riskLoadPhase = "error";
      lastVerifiedRiskUpdatedAt = null;
      isPartialRecoveryState = true;
      setStatus("err", `자료 건수 검증 실패 (${finalItems.length.toLocaleString()}건 · 서버 원본 보존 · 자동저장 차단)`);
      if (typeof renderAll==="function") renderAll();
    } else {
      isPartialRecoveryState = false;
      lastVerifiedRiskUpdatedAt = metaRow.updated_at;
      window.SHESEC?.riskSnapshotVerified?.(metaRow.updated_at);
      riskLoadPhase = "ready";
      if (typeof renderAll === "function") renderAll();
      // V24: never overwrite server data automatically after reading it.
      if (cleanedOrFixed) setStatus("work","자료 정리 결과를 확인해 주세요.");
      setStatus("ok", `실시간 DB 연동 완료 (${finalItems.length.toLocaleString()}건)`);
    }
  }

  // =========================================================================
  // 화면 전환 즉시 감지 + 전 구간 3ms 중복 제거 + 35건 무한 스크롤
  // =========================================================================
  function setupSearchInputOptimization() {
    let isComposing = false;
    let searchDebounceTimer = null;

    document.addEventListener("compositionstart", (e) => {
      if (e.target && e.target.tagName === "INPUT") isComposing = true;
    }, true);

    document.addEventListener("compositionend", (e) => {
      if (e.target && e.target.tagName === "INPUT") {
        isComposing = false;
        triggerDebouncedInput(e.target, 160);
      }
    }, true);

    function triggerDebouncedInput(inputEl, delay) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        const ev = new Event("input", { bubbles: true });
        ev._hyBypassDebounce = true;
        inputEl.dispatchEvent(ev);
      }, delay);
    }

    document.addEventListener("input", (e) => {
      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      if (e._hyBypassDebounce) return;
      if (target.type === "password" || target.type === "file") return;

      const ph = target.getAttribute("placeholder") || "";
      if (ph.includes("작업명") || ph.includes("검색") || target.type === "search") {
        e.stopImmediatePropagation();
        if (!isComposing) triggerDebouncedInput(target, 200);
      }
    }, true);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") {
        const ph = e.target.getAttribute("placeholder") || "";
        if (ph.includes("작업명") || ph.includes("검색") || e.target.type === "search") {
          clearTimeout(searchDebounceTimer);
          const ev = new Event("input", { bubbles: true });
          ev._hyBypassDebounce = true;
          e.target.dispatchEvent(ev);
        }
      }
    }, true);
  }

  function setupScrollAndInfiniteLoader() {
    if (!document.body || document.getElementById("hyScrollTopBtn")) return;
    const btn = document.createElement("button");
    btn.id = "hyScrollTopBtn";
    btn.type = "button";
    btn.title = "맨 위로 이동";
    btn.textContent = "⬆️";
    btn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    document.body.appendChild(btn);

    let scrollTicking = false;
    window.addEventListener("scroll", () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        btn.style.display = window.scrollY > 380 ? "flex" : "none";
        scrollTicking = false;
      });
    }, { passive: true });
  }

  function setupMobileWebAppMeta() {
    let vp = document.querySelector("meta[name='viewport']");
    if (!vp) {
      vp = document.createElement("meta");
      vp.name = "viewport";
      document.head.appendChild(vp);
    }
    vp.content = "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no";
  }

  function fixMobileHeaderLayout() {
    const isMobile = window.innerWidth <= 768;
    const headerEl = document.querySelector("header, nav");
    if (!headerEl) return;
    headerEl.querySelectorAll("*").forEach((el) => { el.style.whiteSpace = "nowrap"; });
    const innerWrap = headerEl.firstElementChild;
    if (innerWrap) {
      if (isMobile) {
        innerWrap.style.display = "flex";
        innerWrap.style.flexWrap = "wrap";
        innerWrap.style.height = "auto";
        innerWrap.style.gap = "8px";
        innerWrap.style.padding = "8px 10px";
      } else {
        innerWrap.style.flexWrap = "";
        innerWrap.style.height = "";
        innerWrap.style.padding = "";
      }
    }
  }

  function refreshUI() {
    if (isRefreshingUI) return;
    isRefreshingUI = true;
    try {
      purgeLegacySampleSixDocsImmediate();

      try { renderAll(); } catch (e) {}
      try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}

      fixMobileHeaderLayout();
      enhanceDetailModalWithSerialAndCalibration();
    } finally {
      isRefreshingUI = false;
    }
  }

  function setupSmartDomObserver() {
    // DOM mutations may arrive in many frames while 35-card pages are appended.
    // Throttle legacy enhancement scans rather than rescanning the whole screen
    // every animation frame. Existing enhancement logic is unchanged.
    let scheduled = false;
    let lastRun = 0;
    const observer = new MutationObserver(records => {
      if (isRefreshingUI || scheduled) return;
      // The new portal/settings trees have independent event handlers. Do not run the legacy risk enhancement scan for their internal updates.
      if(records.length&&records.every(r=>r.target instanceof Element&&r.target.closest("#shePortal,#sheSecureAdmin")))return;
      scheduled = true;
      const delay = Math.max(0, 120 - (performance.now() - lastRun));
      setTimeout(() => requestAnimationFrame(() => {
        scheduled = false;
        if (isRefreshingUI) return;
        lastRun = performance.now();
        fixMobileHeaderLayout();
        enhanceDetailModalWithSerialAndCalibration();
      }), delay);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  let riskInitialLoadStarted=false;
  function ensureRiskLoaded(){
    if(riskInitialLoadStarted||!window.SHEIndex?.hasAccess("safety"))return;
    riskInitialLoadStarted=true;
    const pendingRun=riskLoadRun+1;
    void loadAllDataFromSupabase().catch(err=>{
      if(pendingRun!==riskLoadRun)return;
      riskLoadPhase="error";isPartialRecoveryState=true;lastVerifiedRiskUpdatedAt=null;
      console.error("[EHS SAFETY] server data load failed:",err);
      setStatus("err","위험성평가 서버 로딩 오류 · 자료는 보존됨 · 새로고침으로 재시도하세요.");
      if(typeof renderAll==="function")renderAll();
    });
  }
  function initModule() {
    purgeLegacySampleSixDocsImmediate();

    setupMobileWebAppMeta();
    setupExcelSerialNumberExtractor();
    setupScrollAndInfiniteLoader();
    setupSearchInputOptimization();
    setupDetailModalClickHook();
    fixMobileHeaderLayout();
    setupSmartDomObserver();
    // Business data is fetched only when the verified risk view is actually opened.
    // Permission refresh on the portal no longer starts a hidden full risk load.
    document.addEventListener("she:session-reset",()=>{
      riskInitialLoadStarted=false;riskLoadRun++;hasCompletedInitialLoad=false;
      riskLoadPhase="metadata";isPartialRecoveryState=true;lastVerifiedRiskUpdatedAt=null;
    });

    window.addEventListener("resize", fixMobileHeaderLayout, { passive: true });

    // SHE 통합: 전역 폴링 제거. 데이터 변경 시 저장, 회원 조회는 관리자 인원 탭에서만 12초 간격.
    const scheduleRiskSave = () => {
      if (!hasCompletedInitialLoad || isSyncingFromServer) return;
      unconfirmedRiskChanges = true;
      if (isSavingNow) {
        pendingRiskSaveAfterFlight = true;
        return;
      }
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (window.SHEIndex && !window.SHEIndex.canWrite('safety')) return;
        if (!isPartialRecoveryState) saveAllDataToSupabase(false);
      }, 650);
    };
    document.addEventListener('she:risk-data-changed', scheduleRiskSave);
    // Do not auto-save on field changes inside edit dialogs: those changes
    // are not committed until a save action. The approved editor save handlers
    // dispatch she:risk-data-changed only after applying a change.
  }

  // On-demand refresh is READ ONLY. No direct store_put, no manual save, and
  // no server-side recovery/write request can be triggered from this button.
  async function reloadSafetyDataReadOnly() {
    if (!window.SHEIndex?.hasAccess("safety_view"))
      throw new Error("안전 자료 조회 권한이 없습니다.");
    if (!hasCompletedInitialLoad || isSavingNow || isSyncingFromServer || syncTimer!==null)
      throw new Error("초기 자료 로딩 또는 자동 저장이 진행 중입니다.");
    if (unconfirmedRiskChanges)
      throw new Error("아직 서버에 저장되지 않은 변경사항이 있습니다. 자동 저장 완료 후 새로고침하세요.");
    const check=await sb.from("hanyang_safety_store")
      .select("id,updated_at").eq("id",META_ROW_ID).maybeSingle();
    if (check.error || !check.data)
      throw new Error("서버에서 안전 자료를 확인할 수 없습니다.");
    await loadAllDataFromSupabase();
    if (isPartialRecoveryState)
      throw new Error("일부 자료를 불러오지 못했습니다. 기존 데이터를 수정하지 마세요.");
    return riskItemsData.length;
  }
  async function checkSafetyRemoteVersion(){
    if(!hasCompletedInitialLoad||isSavingNow||isSyncingFromServer||syncTimer!==null||riskLoadPhase!=="ready"||!lastVerifiedRiskUpdatedAt)return null;
    const version=lastVerifiedRiskUpdatedAt;
    const {data,error}=await sb.from("hanyang_safety_store").select("id,updated_at").eq("id",META_ROW_ID).maybeSingle();
    if(error||!data)throw Error("서버 자료 버전 확인 실패");
    if(isSavingNow||isSyncingFromServer||version!==lastVerifiedRiskUpdatedAt)return null;
    return data.updated_at!==version;
  }
  window.sheV32 = Object.freeze({
    checkSafetyRemoteVersion,ensureRiskLoaded,
    getRiskLoadPhase:()=>riskLoadPhase,
    isRiskDataReady:()=>riskLoadPhase==="ready" && !isPartialRecoveryState && !!lastVerifiedRiskUpdatedAt,
    reloadSafetyDataReadOnly,
    lookupSerial: lookupSerialForCardOrModalFast,
    enhanceDetailModal: enhanceDetailModalWithSerialAndCalibration,
    saveRiskData: saveAllDataToSupabase
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initModule);
  } else {
    initModule();
  }
})();

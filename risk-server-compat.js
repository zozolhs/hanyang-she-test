
(function() {
  const SUPABASE_URL = "https://ahmqthuympannqsrszvv.supabase.co";
  const SUPABASE_KEY = "sb_publishable_K7UKB4Kn2wiijlqPBXZL0Q_NOt3frvV";

  const META_ROW_ID = "main_v10_meta";
  const CHUNK_PREFIX = "main_v10_chunk_";
  const USERS_MASTER_ROW_ID = "main_v12_users_master";
  const CHUNK_SIZE = 800;
  // V24: retain previously allocated chunks even after records are removed.
  let knownServerChunkCount = 2;

  const SUPER_ADMIN_SESSION_KEY = "hy_super_admin_verified_v15";
  const ADMIN_SESSION_KEY = "hy_admin_verified_session_v15";
  const USER_SESSION_KEY = "hy_logged_user_session_v15";
  const PW_STORAGE_KEY = "hy_admin_custom_pw_v4";
  const DELETED_USERS_KEY = "hy_deleted_user_keys_v18";
  const DOC_TABLE_MAPS_KEY = "hy_doc_table_maps_v24";
  const IDB_NAME = "HanyangSafetyDB_v24_ISOLATED";
  const IDB_STORE = "stateStore";
  const RENDER_BATCH_SIZE = 35;

  const BUILTIN_TEST_USER_NAMES = new Set(["김안전", "박범수", "박설비", "최현장", "강신규", "홍길동", "이동호"]);
  const PRIMARY_ADMIN_NAME = "임종민";

  const LEGACY_SAMPLE_DOC_KEYWORDS = [
    "SUP 덕트 설치 작업 정기 위험성평가",
    "SUP PVC 덕트 설치 작업 수시 위험성평가",
    "SUP 덕트 드레인 설치 작업 수시 위험성평가",
    "복합동 PVC 덕트 설치 작업 수시 위험성평가",
    "클린룸 천장 배관 및 행거 설치 최초 위험성평가",
    "공조기(AHU) 케이싱 반입 및 조립 작업장 위험성평가",
    "(SUP) 덕트 설치 작업_정기 위험성 평가",
    "(SUP) PVC 덕트 설치 작업_수시 위험성 평가",
    "(SUP) 덕트 드레인 설치 작업_수시 위험성 평가",
    "(복합동) PVC 덕트 설치 작업_수시 위험성 평가",
    "(P4) 클린룸 천장 배관 및 행거 설치_최초 위험성 평가",
    "(FAB) 공조기 케이싱 반입 및 조립_작업장평가"
  ];

  const detectedVars = { docs: [], items: [], users: [], currentUser: [], itemMaps: [] };
  const sessionUnmarkedKeys = new Set();
  let variablesDetected = false;
  let lastKnownUsersSnapshot = [];
  let isSyncingFromServer = false;
  let isSavingNow = false;
  let pendingRiskSaveAfterFlight = false;
  let isRefreshingUI = false;
  let isInternalDomMutating = false;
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
  let lastDataSig = "";
  let lastUsersSig = "";
  let authModalMode = "login";

  let activeVirtualizedContainer = null;
  let currentSubFilterDocName = "ALL";
  let currentSubFilterKeyword = "";

  let cachedDocTableMaps = null;
  const fastItemRowSerialMap = new Map();
  let lastProcessedItemsCount = -1;
  let hasPurgedLegacyLocalStorage = false;

  // =========================================================================
  // 1. IndexedDB 로컬 대용량 스토리지 단일화 엔진
  // =========================================================================
  let cachedIDBPromise = null;

  function openLocalIDB() {
    if (cachedIDBPromise) return cachedIDBPromise;
    cachedIDBPromise = new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => {
        cachedIDBPromise = null;
        resolve(null);
      };
    });
    return cachedIDBPromise;
  }

  async function saveToLocalIDB(dataObj) {
    // V24: browser-wide caches are disabled to prevent cross-account data leakage.
    return false;
    try {
      const db = await openLocalIDB();
      if (!db) return;
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(Object.assign({ id: "latest" }, dataObj, {users: []}));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {}
  }

  async function loadFromLocalIDB() {
    // V24: browser-wide caches are disabled to prevent cross-account data leakage.
    return null;
    try {
      const db = await openLocalIDB();
      if (!db) return null;
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get("latest");
        req.onsuccess = () => { const d = req.result || null; if(d) d.users=[]; resolve(d); };
        req.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  }

  async function clearLocalIDB() {
    try {
      const db = await openLocalIDB();
      if (!db) return;
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {}
  }

  async function updateUsersOnlyInLocalIDB(mergedUsers) {
    // 개인정보 및 PIN 저장 방지.
    return;
    try {
      const existing = await loadFromLocalIDB();
      const docs = existing && Array.isArray(existing.documents) ? existing.documents : getPrimaryArray("docs");
      const items = existing && Array.isArray(existing.items) ? existing.items : getPrimaryArray("items");
      const itemMaps = existing ? existing.itemMaps : null;
      const updatedAt = existing && existing.updated_at ? existing.updated_at : new Date().toISOString();
      await saveToLocalIDB({
        documents: docs,
        items: items,
        users: mergedUsers,
        itemMaps: itemMaps,
        updated_at: updatedAt
      });
    } catch (e) {}
  }

  // =========================================================================
  // 2. 옛 테스트용 6개 샘플 문서(7,686건) 즉시 소거 엔진
  // =========================================================================
  function isLegacySampleDoc(docOrItem) {
    // Uploaded documents must never be discarded simply because their titles
    // or filenames match an old bundled demonstration document.
    if (!docOrItem || typeof docOrItem !== "object") return false;
    const id = String(docOrItem.docId ?? docOrItem.id ?? "");
    return /^doc-[1-6]$/.test(id);
  }

  function purgeLegacySampleSixDocsImmediate() {
    detectDataVariables(false);
    const docs = getPrimaryArray("docs");
    const items = getPrimaryArray("items");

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
        setAllArraysOfType("docs", cleanDocs);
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
        setAllArraysOfType("items", cleanItems);
      }
    }

    if (!hasPurgedLegacyLocalStorage) {
      hasPurgedLegacyLocalStorage = true;
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (!k || k.startsWith("hy_") || k === PW_STORAGE_KEY) continue;
          const val = localStorage.getItem(k) || "";
          if (val.includes("SUP 덕트 설치 작업") || val.includes("공조기(AHU) 케이싱")) {
            localStorage.removeItem(k);
          }
        }
      } catch (e) {}
    }
  }

  // =========================================================================
  // 3. [핵심 해결] 엑셀 행 번호(rowToSerial) 1순위 매칭 & 중복 문구(1472번) 오염 방지 엔진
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
    detectDataVariables(false);
    purgeLegacySampleSixDocsImmediate();

    const items = getPrimaryArray("items");
    const docs = getPrimaryArray("docs");
    if (!Array.isArray(items) || items.length === 0) return false;

    if (!forceRun && items.length === lastProcessedItemsCount) {
      return false;
    }

    const docItemCounters = new Map();
    const mainRes = deduplicateSingleArrayFast(items, docItemCounters);
    let anyChanged = mainRes.removed > 0 || mainRes.serialFixed > 0;

    if (anyChanged) {
      setAllArraysOfType("items", mainRes.list);
    }

    const currentItems = getPrimaryArray("items");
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
        setAllArraysOfType("docs", cleanDocs);
      }
    }

    if (anyChanged && activeVirtualizedContainer) {
      activeVirtualizedContainer._hyMasterCards = null;
      activeVirtualizedContainer = null;
    }

    return anyChanged || docUpdated;
  }

  function matchAndBindExtractedTableToItems(extractedTable, triggerSave) {
    // A spreadsheet being opened is not an approved import. Never infer
    // ownership by matching mitigation text, or save a stale browser snapshot.
    if (!extractedTable?.fileName || !extractedTable?.textToSerial) return;
    const docs = getPrimaryArray("docs");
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
      window.__hyLastUploadedExcelName = file.name;

      const reader = new FileReader();
      reader.onload = async function(ev) {
        try {
          await window.EHSLibs.ensure("xlsx");
          if (!window.SHEIndex?.canWrite("safety")) return;
          const data = new Uint8Array(ev.target.result);
          const wb = window.XLSX.read(data, { type: "array" });
          const extracted = extractStructuredTableFromWorkbook(wb, file.name);
          if (extracted) {
            setTimeout(() => matchAndBindExtractedTableToItems(extracted, false), 250);
          }
        } catch (err) {}
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function setupExcelSerialNumberExtractor() {
    // Preserve workbook parsing without overriding XLSX.read or intercepting
    // every browser file-input click. A targeted input listener is sufficient.
    if (window._hyFileInputHookedV32) return;
    window._hyFileInputHookedV32 = true;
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

  function getFastCardDupKey(cardEl) {
    if (!cardEl) return null;
    if (cardEl.dataset?.itemId) return "id:" + cardEl.dataset.itemId;
    if (cardEl._hyDomDupKey !== undefined) return cardEl._hyDomDupKey;
    const text = cardEl.textContent || "";
    const normalized = text
      .replace(/\d+번째\s*결과\s*\([^)]*\)/g, "")
      .replace(/항목\s*\d+(?:번\s*항목|번)?/g, "")
      .replace(/\s+/g, "")
      .trim();
    cardEl._hyDomDupKey = normalized.length >= 20 ? normalized : null;
    return cardEl._hyDomDupKey;
  }

  function enrichSingleCardElement(cardEl, displayOrderIdx) {
    if (!cardEl) return;
    const text = cardEl.textContent || "";
    if (!text.includes("원본 안전대책") && !text.includes("원본 위치 및 상세보기")) return;

    let docName = cardEl._hyDocName || "기타 문서";
    if (!cardEl._hyDocName) {
      const docMatch = text.match(/원본\s+(.+?)\s+항목\s+\d+/);
      if (docMatch && docMatch[1]) {
        docName = docMatch[1].trim();
      }
      cardEl._hyDocName = docName;
    }

    if (cardEl._hyCardEnriched) {
      if (displayOrderIdx && cardEl._hyOrderSpan) {
        cardEl._hyOrderSpan.textContent = `${displayOrderIdx}번째 결과 (원본 ${cardEl._hyResolvedSerial || displayOrderIdx}번)`;
      }
      return;
    }

    const allDivs = Array.from(cardEl.querySelectorAll("div, p, span"));
    const itemMatch = text.match(/항목\s*(\d+)/);
    const cardItemNo = itemMatch ? parseInt(itemMatch[1], 10) : null;

    const rowMatch = text.match(/(?:원본행|원본\s*\d+번\s*\(?엑셀\s*|원본\s*\d+번\s*\()\s*(\d+)행/);
    const excelRowNum = rowMatch ? parseInt(rowMatch[1], 10) : null;

    // 카드 상단의 작업명(예: '준비 작업', '모듈반입 및 하역') 추출
    let workText = "";
    const firstHeading = cardEl.querySelector("h1, h2, h3, h4, strong, b");
    if (firstHeading) {
      workText = (firstHeading.textContent || "").trim();
    }

    let measureText = "";
    const measureIdx = text.indexOf("원본 안전대책");
    if (measureIdx !== -1) {
      const afterMeasure = text.slice(measureIdx + 7);
      const footerIdx = afterMeasure.indexOf("원본 ");
      measureText = (footerIdx !== -1 ? afterMeasure.slice(0, footerIdx) : afterMeasure.slice(0, 120)).trim();
    }

    const serialNo = lookupSerialForCardOrModalFast(docName, excelRowNum, workText, measureText, cardItemNo || displayOrderIdx);
    cardEl._hyResolvedSerial = serialNo;

    if (serialNo !== null && serialNo !== undefined) {
      for (let i = 0; i < allDivs.length; i++) {
        const sp = allDivs[i];
        if (sp.children.length <= 2) {
          const spTxt = (sp.textContent || "").trim();
          if (excelRowNum && (spTxt === `원본행 ${excelRowNum}행` || spTxt === `원본행${excelRowNum}행` || spTxt.includes(`(엑셀 ${excelRowNum}행)`))) {
            sp.innerHTML = `<strong style="color:#047857;background:#ecfdf5;border:1px solid #6ee7b7;padding:1px 6px;border-radius:5px;">원본 ${sheDisplayText(serialNo)}번</strong> <span style="color:#64748b;font-size:11.5px;">(엑셀 ${sheDisplayText(excelRowNum)}행)</span>`;
          } else if (cardItemNo && (spTxt === `항목 ${cardItemNo}번 항목` || spTxt === `항목 ${cardItemNo}` || spTxt === `항목 ${cardItemNo}번`)) {
            sp.innerHTML = `항목 <strong style="color:#1d4ed8;">${sheDisplayText(serialNo)}번</strong>`;
          } else if (sp.children.length === 0 && /^\d+번째\s*결과/.test(spTxt)) {
            cardEl._hyOrderSpan = sp;
            const ord = displayOrderIdx || serialNo;
            sp.textContent = `${ord}번째 결과 (원본 ${serialNo}번)`;
          }
        }
      }
    }

    cardEl._hyCardEnriched = true;
  }

  // =========================================================================
  // 4. 최고관리자(임종민) 판별 및 세션·삭제명부 관리
  // =========================================================================
  function isPrimaryAdminUser(u) {
    if (!u || typeof u !== "object") return false;
    return String(u.name || "").replace(/\s+/g, "").trim() === PRIMARY_ADMIN_NAME;
  }

  function isSuperAdminLoggedIn() {
    return sessionStorage.getItem(SUPER_ADMIN_SESSION_KEY) === "true";
  }

  function isAnyAdminLoggedIn() {
    return isSuperAdminLoggedIn() || sessionStorage.getItem(ADMIN_SESSION_KEY) === "true";
  }

  function setSuperAdminSession(flag) {
    if (flag) {
      sessionStorage.setItem(SUPER_ADMIN_SESSION_KEY, "true");
      sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    } else {
      sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
    }
    updateHeaderAuthControls();
  }

  function setSubAdminSession(flag) {
    sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
    if (flag) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    } else {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
    updateHeaderAuthControls();
  }

  function clearAllAdminSessions() {
    sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    updateHeaderAuthControls();
  }

  function normalizeBirth6(val) {
    const digits = String(val || "").replace(/\D/g, "");
    if (digits.length === 8) return digits.slice(2);
    return digits;
  }

  function formatBirthHyphen(val) {
    const digits = String(val || "").replace(/\D/g, "");
    if (digits.length === 8) {
      return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
    }
    if (digits.length === 6) {
      const yy = parseInt(digits.slice(0, 2), 10);
      const prefix = yy >= 30 ? "19" : "20";
      return `${prefix}${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
    }
    return String(val || "").trim();
  }

  function getUserUniqueKey(u) {
    if (!u) return "";
    const name = String(u.name || "").trim();
    const b6 = normalizeBirth6(u.birth || u.dob || "");
    return `${name}__${b6}`;
  }

  function getDeletedUserKeys() {
    try {
      const arr = JSON.parse(localStorage.getItem(DELETED_USERS_KEY) || "[]");
      const merged = new Set(arr);
      sessionUnmarkedKeys.forEach((k) => merged.delete(k));
      return merged;
    } catch (e) {
      return new Set();
    }
  }

  function saveDeletedUserKeysLocal(keySet) {
    try {
      localStorage.setItem(DELETED_USERS_KEY, JSON.stringify(Array.from(keySet)));
      localStorage.removeItem("hy_deleted_user_keys_v12");
      localStorage.removeItem("hy_deleted_user_keys_v13");
      localStorage.removeItem("hy_deleted_user_keys_v14");
    } catch (e) {}
  }

  function mergeDeletedUserKeys(serverDeletedArr) {
    const merged = getDeletedUserKeys();
    if (Array.isArray(serverDeletedArr)) {
      serverDeletedArr.forEach((k) => {
        if (k && !sessionUnmarkedKeys.has(k)) merged.add(String(k));
      });
    }
    saveDeletedUserKeysLocal(merged);
    return merged;
  }

  function markUserAsDeletedExplicitly(u) {
    if (!u || isPrimaryAdminUser(u)) return;
    const key = getUserUniqueKey(u);
    if (!key) return;
    sessionUnmarkedKeys.delete(key);
    const set = getDeletedUserKeys();
    set.add(key);
    saveDeletedUserKeysLocal(set);
  }

  function unmarkUserAsDeleted(u) {
    const key = getUserUniqueKey(u);
    if (!key) return;
    sessionUnmarkedKeys.add(key);
    const set = getDeletedUserKeys();
    set.delete(key);
    saveDeletedUserKeysLocal(set);
  }

  // =========================================================================
  // 5. 글로벌 변수 1회 탐색 캐싱 & 동일 참조 배열 증발 방지(Safe Copy)
  // =========================================================================
  function evalGlobal(expr) {
    try { return (0, eval)(expr); } catch (e) { return undefined; }
  }

  function setGlobalValue(varName, newVal) {
    try {
      const cur = evalGlobal(varName);
      if (Array.isArray(cur) && Array.isArray(newVal)) {
        if (cur !== newVal) {
          const safeCopy = newVal.slice();
          cur.length = 0;
          for (let i = 0; i < safeCopy.length; i++) {
            cur.push(safeCopy[i]);
          }
        }
        return;
      }
      if (cur && typeof cur === "object" && !Array.isArray(cur) && newVal && typeof newVal === "object" && !Array.isArray(newVal)) {
        if (cur !== newVal) {
          Object.keys(cur).forEach((k) => {
            if (!(k in newVal)) delete cur[k];
          });
          Object.assign(cur, newVal);
        }
      }
      try {
        window.__hyTmpVal = newVal;
        (0, eval)(varName + " = window.__hyTmpVal");
        delete window.__hyTmpVal;
      } catch (e2) {}
    } catch (e) {}
  }

  function setCurrentUserGlobal(userObj) {
    // Old browser PIN/guest values never override a verified V24 user.
    if (window.SHESEC) {
      const v = window.SHESEC.profile;
      if (!v || v.status !== 'approved') return;
      userObj = {
        id:v.id,name:v.name||v.login_id,birth:'',dept:v.department||'',
        role:v.role,status:v.status,approved:true,blocked:false,allowed:true,
        isAdmin:window.SHESEC.canWrite(v,'safety'),permissions:v.permissions||{}
      };
    }
    detectDataVariables(false);
    const copyObj = Object.assign({}, userObj);
    detectedVars.currentUser.forEach((v) => setGlobalValue(v, copyObj));
  }

  function classifyObjectSample(sample) {
    if (!sample || typeof sample !== "object" || Array.isArray(sample) || sample instanceof Element) return "unknown";
    if (sample.role !== undefined && (sample.birth !== undefined || sample.dob !== undefined || sample.dept !== undefined || sample.status !== undefined)) {
      return "user";
    }
    if (
      sample.docId === undefined &&
      (sample.rev !== undefined ||
       sample.fileName !== undefined ||
       sample.file !== undefined ||
       (sample.title !== undefined && (sample.count !== undefined || sample.itemCount !== undefined || sample.category !== undefined || sample.type !== undefined)))
    ) {
      return "doc";
    }
    const keys = Object.keys(sample);
    if (
      keys.length >= 2 &&
      (sample.docId !== undefined ||
       sample.docTitle !== undefined ||
       sample.measure !== undefined ||
       sample.countermeasure !== undefined ||
       sample.hazard !== undefined ||
       sample.riskFactor !== undefined ||
       sample.factor !== undefined ||
       sample.work !== undefined ||
       sample.step !== undefined ||
       sample.task !== undefined ||
       sample.risk !== undefined ||
       sample.danger !== undefined ||
       sample.action !== undefined ||
       sample.plan !== undefined ||
       sample.solution !== undefined ||
       sample.process !== undefined ||
       sample.location !== undefined)
    ) {
      return "item";
    }
    return "unknown";
  }

  function detectDataVariables(forceRescan) {
    if (variablesDetected && !forceRescan && detectedVars.users.length > 0 && detectedVars.items.length > 0) {
      return;
    }

    const candidates = new Set([
      "docs", "documents", "docList", "riskDocs", "riskDocsData", "documentsData", "docData", "evalDocs",
      "items", "allItems", "riskItems", "riskItemsData", "itemsData", "itemList", "rawItems", "evalItems",
      "safetyItems", "dbItems", "searchItems", "masterItems", "totalItems", "dataItems",
      "users", "userList", "authorizedUsers", "usersData", "memberList",
      "currentUser", "activeUser", "loggedInUser"
    ]);

    const reserved = new Set([
      "window", "document", "localStorage", "sessionStorage", "console", "Math", "JSON", "Array", "Object",
      "String", "Number", "Boolean", "Date", "RegExp", "Set", "Map", "Promise", "Error", "sb", "detectedVars"
    ]);

    document.querySelectorAll("script").forEach((s) => {
      const code = s.textContent || "";
      const patterns = [
        /\b(?:let|const|var)\s+([a-zA-Z_$][0-9a-zA-Z_$]*)/g,
        /([a-zA-Z_$][0-9a-zA-Z_$]*)\s*=\s*\[/g
      ];
      patterns.forEach((regex) => {
        let m;
        while ((m = regex.exec(code)) !== null) {
          const id = m[1];
          if (id && id.length > 1 && !reserved.has(id)) {
            candidates.add(id);
          }
        }
      });
    });

    candidates.forEach((name) => {
      const val = evalGlobal(name);
      if (!val) return;
      if (!Array.isArray(val) && typeof val === "object" && val.role !== undefined && val.name !== undefined && val.birth !== undefined) {
        if (!detectedVars.currentUser.includes(name)) detectedVars.currentUser.push(name);
        return;
      }
      if (!Array.isArray(val) && typeof val === "object" && val.constructor === Object) {
        const vals = Object.values(val);
        if (vals.length > 0 && vals.some((v) => Array.isArray(v) && v.length > 0 && classifyObjectSample(v[0]) === "item")) {
          if (!detectedVars.itemMaps.includes(name)) detectedVars.itemMaps.push(name);
        }
        return;
      }
      if (!Array.isArray(val) || val.length === 0) return;
      const sample = val.find((x) => x && typeof x === "object" && !Array.isArray(x));
      if (!sample) return;
      const kind = classifyObjectSample(sample);
      if (kind === "user" && !detectedVars.users.includes(name)) {
        detectedVars.users.push(name);
      } else if (kind === "doc" && !detectedVars.docs.includes(name)) {
        detectedVars.docs.push(name);
      } else if (kind === "item" && !detectedVars.items.includes(name)) {
        detectedVars.items.push(name);
      }
    });

    // Empty arrays are valid startup state. Content-based discovery cannot
    // detect them, so always register the three canonical editor arrays.
    for (const [kind, name] of [
      ["docs", "documentsData"],
      ["items", "riskItemsData"],
      ["users", "authorizedUsers"]
    ]) {
      if (Array.isArray(evalGlobal(name)) && !detectedVars[kind].includes(name)) {
        detectedVars[kind].unshift(name);
      }
    }
    variablesDetected = true;
  }

  function getPrimaryArray(type) {
    detectDataVariables(false);
    // Treat the active legacy editor arrays as canonical even when empty;
    // picking whichever candidate is longest can restore stale sample data.
    const canonicalName = type === "docs" ? "documentsData"
      : type === "items" ? "riskItemsData" : null;
    if (canonicalName) {
      const canonical = evalGlobal(canonicalName);
      if (Array.isArray(canonical)) return canonical;
    }
    const list = detectedVars[type] || [];
    let bestArr = null;
    let maxLen = -1;
    for (let i = 0; i < list.length; i++) {
      const arr = evalGlobal(list[i]);
      if (Array.isArray(arr) && arr.length > maxLen) {
        maxLen = arr.length;
        bestArr = arr;
      }
    }
    return bestArr || [];
  }

  function setAllArraysOfType(type, newArr) {
    detectDataVariables(false);
    const safeArr = Array.isArray(newArr) ? newArr.slice() : [];
    const list = detectedVars[type] || [];
    // The server's authoritative snapshot must reach the visible search arrays
    // even when the page booted with zero documents and zero items.
    const canonicalName = type === "docs" ? "documentsData"
      : type === "items" ? "riskItemsData"
      : type === "users" ? "authorizedUsers" : null;
    if (canonicalName) setGlobalValue(canonicalName, safeArr);
    list.forEach((varName) => {
      if (varName !== canonicalName) setGlobalValue(varName, safeArr);
    });

    if (type === "users") {
      syncUsersToLegacyLocalStorage(safeArr);
    }
  }

  function syncUsersToLegacyLocalStorage(usersArr) {
    try {
      /* 구형 승인명단 로컬 저장 금지 */
    } catch (e) {}
  }

  function getCurrentUserObj() {
    detectDataVariables(false);
    for (let i = 0; i < detectedVars.currentUser.length; i++) {
      const u = evalGlobal(detectedVars.currentUser[i]);
      if (u && typeof u === "object") return u;
    }
    return null;
  }

  // =========================================================================
  // 6. 임종민 최고 서버관리자 영구 고정 & 회원 명단 무손실 병합
  // =========================================================================
  function normalizeSingleUserObject(u, forcePrimaryAdmin) {
    if (!u || typeof u !== "object") return u;
    if (forcePrimaryAdmin || isPrimaryAdminUser(u)) {
      u.name = PRIMARY_ADMIN_NAME;
      u.role = "admin";
      u.status = "approved";
      if (u.state !== undefined) u.state = "approved";
      if (u.authStatus !== undefined) u.authStatus = "approved";
      u.approved = true;
      u.blocked = false;
      u.isBlocked = false;
      if (u.grade !== undefined) u.grade = "admin";
      if (u.level !== undefined) u.level = "admin";
      if (u.permission !== undefined) u.permission = "admin";
      Object.keys(u).forEach((k) => {
        if (typeof u[k] === "string" && (u[k].includes("신규 가입") || u[k].includes("차단") || u[k].includes("제한") || u[k].includes("열람 전용"))) {
          u[k] = "최고 서버관리자 (고정)";
        }
      });
    } else if (u.status === "approved") {
      u.approved = true;
      u.blocked = false;
      u.isBlocked = false;
    }
    return u;
  }

  function sanitizeAdminUsersList() {
    const users = getPrimaryArray("users");
    if (!Array.isArray(users)) return;

    const deletedSet = getDeletedUserKeys();
    let primaryAdmin = users.find((u) => isPrimaryAdminUser(u));

    if (!primaryAdmin && users.length > 0) {
      const snapAdmin = lastKnownUsersSnapshot.find((u) => isPrimaryAdminUser(u));
      primaryAdmin = snapAdmin ? Object.assign({}, snapAdmin) : {
        id: "admin_main",
        name: PRIMARY_ADMIN_NAME,
        birth: "1995-12-26",
        dept: "한양 안전팀",
        role: "admin",
        status: "approved",
        approved: true,
        blocked: false
      };
      users.unshift(primaryAdmin);
    }

    if (primaryAdmin) {
      normalizeSingleUserObject(primaryAdmin, true);
    }

    if (hasCompletedInitialLoad && !isSuperAdminLoggedIn() && lastKnownUsersSnapshot.length > 0) {
      const prevAdminKeys = new Set(
        lastKnownUsersSnapshot.filter((u) => u && u.role === "admin").map(getUserUniqueKey)
      );
      const prevMap = new Map(lastKnownUsersSnapshot.map((u) => [getUserUniqueKey(u), u]));

      users.forEach((u) => {
        if (!u || isPrimaryAdminUser(u)) return;
        const k = getUserUniqueKey(u);
        if (u.role === "admin" && !prevAdminKeys.has(k)) {
          u.role = "user";
        } else if (prevAdminKeys.has(k) && u.role !== "admin") {
          u.role = "admin";
          const prevObj = prevMap.get(k);
          if (prevObj) {
            u.status = prevObj.status;
            u.blocked = prevObj.blocked;
            u.isBlocked = prevObj.isBlocked;
          }
        }
      });
    }

    const dedupMap = new Map();
    users.forEach((u) => {
      if (!u || !u.name) return;
      const isMainAdmin = isPrimaryAdminUser(u);
      const key = isMainAdmin ? "__ADMIN_PRIMARY__" : getUserUniqueKey(u);

      if (!isMainAdmin && deletedSet.has(key)) return;

      normalizeSingleUserObject(u, isMainAdmin);
      if (!dedupMap.has(key)) {
        dedupMap.set(key, Object.assign({}, u));
      } else {
        const prev = dedupMap.get(key);
        if (u.userPin && !prev.userPin) prev.userPin = u.userPin;
        if (u.adminCustomPw && !prev.adminCustomPw) prev.adminCustomPw = u.adminCustomPw;
        if (u.status === "approved") {
          prev.status = "approved";
          prev.approved = true;
          prev.blocked = false;
          prev.isBlocked = false;
        }
      }
    });

    const cleaned = Array.from(dedupMap.values());
    const adminIdx = cleaned.findIndex((u) => isPrimaryAdminUser(u));
    if (adminIdx > 0) {
      const [adm] = cleaned.splice(adminIdx, 1);
      cleaned.unshift(adm);
    }

    setAllArraysOfType("users", cleaned);
  }

  function mergeUserListsSafely(baseList, incomingList, externalDeletedSet) {
    const deletedSet = externalDeletedSet || getDeletedUserKeys();
    const map = new Map();

    const addOrMerge = (u) => {
      if (!u || !u.name) return;
      const isMainAdmin = isPrimaryAdminUser(u);
      const key = isMainAdmin ? "__ADMIN_PRIMARY__" : getUserUniqueKey(u);
      if (!isMainAdmin && deletedSet.has(key)) {
        return;
      }
      normalizeSingleUserObject(u, isMainAdmin);

      if (!map.has(key)) {
        map.set(key, Object.assign({}, u));
      } else {
        const existing = map.get(key);
        const merged = Object.assign({}, existing, u);
        if ((existing.status === "approved" || u.status === "approved") && u.status !== "blocked") {
          merged.status = "approved";
          merged.approved = true;
          merged.blocked = false;
          merged.isBlocked = false;
        }
        if (u.userPin) merged.userPin = u.userPin;
        else if (existing.userPin) merged.userPin = existing.userPin;

        if (u.adminCustomPw) merged.adminCustomPw = u.adminCustomPw;
        else if (existing.adminCustomPw) merged.adminCustomPw = existing.adminCustomPw;

        normalizeSingleUserObject(merged, isMainAdmin);
        map.set(key, merged);
      }
    };

    (Array.isArray(baseList) ? baseList : []).forEach(addOrMerge);
    (Array.isArray(incomingList) ? incomingList : []).forEach(addOrMerge);

    const result = Array.from(map.values());
    const adminIdx = result.findIndex((u) => isPrimaryAdminUser(u));
    if (adminIdx > 0) {
      const [adm] = result.splice(adminIdx, 1);
      result.unshift(adm);
    }
    return result;
  }

  function getAdminPassword() {
    // 레거시 마스터 암호 사용 중단. Supabase Auth만 사용합니다.
    return '';
    const users = getPrimaryArray("users");
    const adminWithPw = users.find((u) => u && u.adminCustomPw);
    if (adminWithPw && adminWithPw.adminCustomPw) return String(adminWithPw.adminCustomPw);
    const localPw = localStorage.getItem(PW_STORAGE_KEY);
    return localPw ? String(localPw) : "admin1234";
  }

  function setAdminPassword(newPw) {
    throw new Error('구형 관리자 암호 기능은 비활성화됐습니다. Supabase Auth 계정으로 관리하세요.');
    if (!isSuperAdminLoggedIn()) {
      alert("🔒 마스터 비밀번호 변경은 최고 서버관리자(임종민)만 가능합니다.");
      return;
    }
    const cleanPw = String(newPw).trim();
    localStorage.setItem(PW_STORAGE_KEY, cleanPw);
    const users = getPrimaryArray("users");
    users.forEach((u) => {
      if (u && isPrimaryAdminUser(u)) u.adminCustomPw = cleanPw;
    });
    setAllArraysOfType("users", users);
    saveUsersMasterToSupabase(true);
  }

  function getLoggedInNormalUser() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(USER_SESSION_KEY) || "null");
      if (saved && saved.name && saved.id !== "guest_viewer" && !isPrimaryAdminUser(saved)) {
        return saved;
      }
    } catch (e) {}
    return null;
  }

  // =========================================================================
  // 7. UI 잠금 & [🔄 신청목록 새로고침] / [🧹 테스트 인원 일괄 삭제] 버튼
  // =========================================================================
  function injectRefreshUsersButton() {
    if (!isAnyAdminLoggedIn()) return;
    const regBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent || "").includes("사전 승인으로 등록")
    );
    if (!regBtn || !regBtn.parentElement) return;
    if (regBtn.parentElement.querySelector("#hyRefreshUsersBtn")) return;

    const btn = document.createElement("button");
    btn.id = "hyRefreshUsersBtn";
    btn.type = "button";
    btn.title = "클라우드 서버에서 최신 가입 신청 목록을 즉시 불러옵니다";
    btn.innerHTML = "🔄 신청목록 새로고침";
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.innerHTML = "⏳ 조회 중...";
      await refreshUsersFromServerNow(true);
      btn.disabled = false;
      btn.innerHTML = "🔄 신청목록 새로고침";
    });
    regBtn.parentElement.appendChild(btn);
  }

  function lockUserManagementRowsAndDropdowns() {
    const superAdmin = isSuperAdminLoggedIn();
    const anyAdmin = isAnyAdminLoggedIn();

    document.querySelectorAll("table tr").forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll("td"));
      if (cells.length < 3) return;

      const firstCellText = (cells[0].textContent || "").replace(/\s+/g, "").trim();
      const rowFullText = (tr.textContent || "").replace(/\s+/g, " ");
      const actionCell = cells[cells.length - 1];

      if (firstCellText === PRIMARY_ADMIN_NAME) {
        Array.from(actionCell.querySelectorAll("button")).forEach((btn) => {
          const bTxt = (btn.textContent || "").trim();
          if (
            bTxt.includes("차단") ||
            bTxt.includes("삭제") ||
            bTxt.includes("승인") ||
            bTxt.includes("회수")
          ) {
            btn.style.display = "none";
            btn.disabled = true;
          }
          if (!superAdmin && (bTxt.includes("정보수정") || bTxt.includes("전환"))) {
            btn.style.display = "none";
            btn.disabled = true;
          }
        });

        if (!actionCell.querySelector(".hy-fixed-admin-badge")) {
          const badge = document.createElement("span");
          badge.className = "hy-fixed-admin-badge";
          badge.textContent = "🔒 최고관리자 고정";
          actionCell.insertBefore(badge, actionCell.firstChild);
        }
        return;
      }

      const isDesignatedSubAdminRow = rowFullText.includes("서버관리자") && !rowFullText.includes("일반 열람");
      if (isDesignatedSubAdminRow && !superAdmin) {
        Array.from(actionCell.querySelectorAll("button")).forEach((btn) => {
          const bTxt = (btn.textContent || "").trim();
          if (
            bTxt.includes("차단") ||
            bTxt.includes("정보수정") ||
            bTxt.includes("삭제") ||
            bTxt.includes("승인")
          ) {
            btn.style.display = "none";
            btn.disabled = true;
          }
        });
        if (!actionCell.querySelector(".hy-fixed-admin-badge")) {
          const badge = document.createElement("span");
          badge.className = "hy-fixed-admin-badge";
          badge.textContent = "🛡️ 임종민 전용 관리";
          actionCell.insertBefore(badge, actionCell.firstChild);
        }
      }
    });

    document.querySelectorAll("select").forEach((sel) => {
      const optTexts = Array.from(sel.options).map((o) => o.textContent || "").join(" ");
      if (!optTexts.includes("서버관리자") && !optTexts.includes("일반 열람")) return;

      const modalContainer = sel.closest("div.fixed, div.inset-0, div.bg-white, form");
      const modalText = modalContainer ? (modalContainer.textContent || "") : "";
      const isEditingPrimaryAdmin = modalText.includes(PRIMARY_ADMIN_NAME) && modalText.includes("수정");

      Array.from(sel.options).forEach((opt) => {
        const oTxt = (opt.textContent || "").trim();
        const oVal = (opt.value || "").trim();

        if (isEditingPrimaryAdmin) {
          if (!oTxt.includes("서버관리자") && oVal !== "admin") {
            opt.disabled = true;
            opt.style.display = "none";
          } else {
            opt.disabled = false;
            opt.style.display = "";
            sel.value = opt.value;
          }
        } else if (anyAdmin && !superAdmin) {
          if (oTxt.includes("서버관리자") || oVal === "admin") {
            opt.disabled = true;
            opt.style.display = "none";
          }
        } else {
          opt.disabled = false;
          opt.style.display = "";
        }
      });
    });
  }

  function performUniversalLogout(silent) {
    clearAllAdminSessions();
    sessionStorage.removeItem(USER_SESSION_KEY);
    forceGuestViewerMode(false);
    if (!silent) {
      if (typeof showToast === "function") {
        showToast("🔒 로그아웃되어 일반 열람(미로그인) 모드로 전환되었습니다.");
      } else {
        alert("🔒 로그아웃되었습니다.");
      }
    }
  }

  function bulkDeleteAllTestUsers() {
    if (!isAnyAdminLoggedIn()) {
      alert("서버관리자만 인원을 삭제할 수 있습니다.");
      return;
    }
    const users = getPrimaryArray("users");
    const targets = users.filter((u) => {
      if (!u || isPrimaryAdminUser(u)) return false;
      if (!isSuperAdminLoggedIn() && u.role === "admin") return false;
      return BUILTIN_TEST_USER_NAMES.has(String(u.name || "").trim());
    });

    if (targets.length === 0) {
      alert("삭제할 기본 테스트 인원이 없습니다.");
      return;
    }
    if (!confirm(`기본 테스트 인원 ${targets.length}명(${targets.map((t) => t.name).join(", ")})을 영구 삭제하시겠습니까?`)) {
      return;
    }

    const targetKeys = new Set(targets.map(getUserUniqueKey));
    targets.forEach((u) => markUserAsDeletedExplicitly(u));
    const remaining = users.filter((u) => u && (isPrimaryAdminUser(u) || !targetKeys.has(getUserUniqueKey(u))));
    setAllArraysOfType("users", remaining);
    lastKnownUsersSnapshot = remaining.map((u) => Object.assign({}, u));
    refreshUI();
    saveUsersMasterToSupabase(true);
  }

  function injectBulkDeleteTestUsersButton() {
    if (!isAnyAdminLoggedIn()) return;
    const regBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent || "").includes("사전 승인으로 등록")
    );
    if (!regBtn || !regBtn.parentElement) return;
    if (regBtn.parentElement.querySelector("#hyBulkDelTestUsersBtn")) return;

    const users = getPrimaryArray("users");
    const hasTestUsers = users.some((u) => {
      if (!u || isPrimaryAdminUser(u)) return false;
      if (!isSuperAdminLoggedIn() && u.role === "admin") return false;
      return BUILTIN_TEST_USER_NAMES.has(String(u.name || "").trim());
    });
    if (!hasTestUsers) return;

    const btn = document.createElement("button");
    btn.id = "hyBulkDelTestUsersBtn";
    btn.type = "button";
    btn.textContent = "🧹 테스트 인원 일괄 삭제";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      bulkDeleteAllTestUsers();
    });
    regBtn.parentElement.appendChild(btn);
  }

  function updateHeaderAuthControls() {
    const superAdmin = isSuperAdminLoggedIn();
    const anyAdmin = isAnyAdminLoggedIn();
    const normalUser = getLoggedInNormalUser();
    const isAnyUserLoggedIn = anyAdmin || Boolean(normalUser);

    const headerButtons = Array.from(document.querySelectorAll("header button, nav button"));
    const statusBadgeBtn = headerButtons.find((b) => (b.textContent || "").includes("접속중:"));

    if (statusBadgeBtn) {
      Array.from(statusBadgeBtn.querySelectorAll("span, div")).forEach((child) => {
        const t = (child.textContent || "").trim();
        if (t === "접속차단" || t.includes("차단")) {
          child.style.display = "none";
        }
        if (child.style.backgroundColor && child.style.backgroundColor.includes("239, 68, 68")) {
          child.style.backgroundColor = "#22c55e";
        }
        if (t === "전환" || t === "계정 전환") {
          child.style.display = superAdmin ? "" : "none";
        }
      });

      let logoutBtn = document.getElementById("hyHeaderLogoutBtn");
      if (isAnyUserLoggedIn) {
        if (!logoutBtn) {
          logoutBtn = document.createElement("button");
          logoutBtn.id = "hyHeaderLogoutBtn";
          logoutBtn.type = "button";
          logoutBtn.innerHTML = "🚪 로그아웃";
          logoutBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            performUniversalLogout(false);
          });
        }
        if (statusBadgeBtn.parentElement && logoutBtn.parentElement !== statusBadgeBtn.parentElement) {
          statusBadgeBtn.parentElement.insertBefore(logoutBtn, statusBadgeBtn.nextSibling);
        }
        logoutBtn.style.display = "inline-flex";
      } else if (logoutBtn) {
        logoutBtn.style.display = "none";
      }
    }

    const pwBtn = document.getElementById("sbChangePwBtn");
    if (pwBtn) {
      pwBtn.style.display = superAdmin ? "inline-block" : "none";
    }
  }

  function closeModalByHeadingText(headingText) {
    const els = Array.from(document.querySelectorAll("h1, h2, h3, h4, div"));
    const targetHeading = els.find((el) => (el.textContent || "").trim() === headingText);
    if (!targetHeading) return;
    const modalOverlay = targetHeading.closest("div.fixed, div.inset-0");
    if (modalOverlay) {
      modalOverlay.classList.add("hidden");
      modalOverlay.style.display = "none";
    }
  }

  function dismissBlockedModalForValidUsers() {
    const curU = getCurrentUserObj();
    const isAdminUser = isAnyAdminLoggedIn() || (curU && (curU.role === "admin" || isPrimaryAdminUser(curU)));
    const isApprovedUser = curU && (curU.status === "approved" || curU.approved === true);

    if (isAdminUser || isApprovedUser) {
      const allHeadings = Array.from(document.querySelectorAll("h1, h2, h3, h4, div"));
      const blockedHeading = allHeadings.find((el) => {
        const t = (el.textContent || "").trim();
        return t === "접속 권한이 제한되었습니다" || t.includes("접속 권한이 제한");
      });
      if (blockedHeading) {
        const blockedOverlay = blockedHeading.closest("div.fixed, div.inset-0");
        if (blockedOverlay) {
          blockedOverlay.classList.add("hidden");
          blockedOverlay.style.display = "none";
        }
      }
    }
  }

  // =========================================================================
  // 8. [기존회원 간편 로그인(이름+비번4자리)] / [신규 회원가입] 2단 탭 UI
  // =========================================================================
  function applyAuthModalTabMode(modalBox, mode) {
    authModalMode = mode;
    const allInputs = Array.from(modalBox.querySelectorAll("input")).filter((i) => i.id !== "hyUserPinInput" && i.type !== "hidden");
    const birthInput = allInputs[1];
    const deptInput = allInputs[2];
    const submitBtn = Array.from(modalBox.querySelectorAll("button")).find((b) =>
      (b.textContent || "").includes("본인 확인") ||
      (b.textContent || "").includes("간편 로그인") ||
      (b.textContent || "").includes("신규 가입")
    );
    const pinLabel = modalBox.querySelector("#hyUserPinLabel");
    const pinHelp = modalBox.querySelector("#hyUserPinHelp");

    const loginTab = modalBox.querySelector("#hyTabQuickLogin");
    const regTab = modalBox.querySelector("#hyTabNewRegister");
    if (loginTab) loginTab.classList.toggle("active", mode === "login");
    if (regTab) regTab.classList.toggle("active", mode === "register");

    if (mode === "login") {
      if (birthInput && birthInput.parentElement) birthInput.parentElement.style.display = "none";
      if (deptInput && deptInput.parentElement) deptInput.parentElement.style.display = "none";
      if (pinLabel) pinLabel.textContent = "🔒 개인 비밀번호 (숫자 4자리)";
      if (pinHelp) pinHelp.textContent = "* 가입 시 등록한 숫자 4자리만 입력하면 바로 로그인됩니다.";
      if (submitBtn) submitBtn.textContent = "🔑 간편 로그인";
    } else {
      if (birthInput && birthInput.parentElement) birthInput.parentElement.style.display = "";
      if (deptInput && deptInput.parentElement) deptInput.parentElement.style.display = "";
      if (pinLabel) pinLabel.textContent = "🔒 사용할 개인 비밀번호 설정 (숫자 4자리)";
      if (pinHelp) pinHelp.textContent = "* 설정한 4자리 숫자로 이후 이름과 비밀번호만으로 간편 로그인할 수 있습니다.";
      if (submitBtn) submitBtn.textContent = "📝 신규 회원가입 신청";
    }
  }

  function enhanceGateModalWithTabsAndPin() {
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, div"));
    const titleEl = headings.find((el) => {
      const t = (el.textContent || "").trim();
      return t === "이름 · 생년월일 접속 및 가입 신청" || t === "회원 로그인 및 신규 가입 신청";
    });
    if (!titleEl) return;

    const modalBox = titleEl.closest("div.bg-white, div.rounded-2xl, div.rounded-3xl, div.p-6, div.p-8") || titleEl.parentElement;
    if (!modalBox) return;

    if (titleEl.textContent.trim() === "이름 · 생년월일 접속 및 가입 신청") {
      titleEl.textContent = "회원 로그인 및 신규 가입 신청";
    }

    if (!modalBox.querySelector("#hyAuthModeTabs")) {
      const tabsDiv = document.createElement("div");
      tabsDiv.id = "hyAuthModeTabs";
      tabsDiv.innerHTML = `
        <button id="hyTabQuickLogin" type="button" class="hy-auth-tab-btn active">🔑 기존회원 간편 로그인</button>
        <button id="hyTabNewRegister" type="button" class="hy-auth-tab-btn">📝 신규 회원가입 신청</button>
      `;
      titleEl.parentElement.insertBefore(tabsDiv, titleEl.nextSibling);

      tabsDiv.querySelector("#hyTabQuickLogin").addEventListener("click", () => applyAuthModalTabMode(modalBox, "login"));
      tabsDiv.querySelector("#hyTabNewRegister").addEventListener("click", () => applyAuthModalTabMode(modalBox, "register"));
    }

    if (!modalBox.querySelector("#hyUserPinInput")) {
      const submitBtn = Array.from(modalBox.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("본인 확인") ||
        (b.textContent || "").includes("간편 로그인") ||
        (b.textContent || "").includes("신규 가입")
      );
      if (submitBtn) {
        const pinWrapper = document.createElement("div");
        pinWrapper.style.cssText = "margin-top:12px;margin-bottom:16px;text-align:left;";
        pinWrapper.innerHTML = `
          <label id="hyUserPinLabel" style="display:block;font-size:13px;font-weight:700;color:#1e293b;margin-bottom:6px;">
            🔒 개인 비밀번호 (숫자 4자리)
          </label>
          <input
            id="hyUserPinInput"
            type="password"
            inputmode="numeric"
            maxlength="4"
            placeholder="숫자 4자리 입력"
            style="width:100%;padding:12px 14px;border:1px solid #cbd5e1;border-radius:12px;font-size:15px;outline:none;box-sizing:border-box;background:#f8fafc;color:#0f172a;"
          />
          <p id="hyUserPinHelp" style="font-size:11px;color:#64748b;margin-top:4px;">
            * 가입 시 등록한 숫자 4자리만 입력하면 바로 로그인됩니다.
          </p>
        `;
        submitBtn.parentElement.insertBefore(pinWrapper, submitBtn);
        applyAuthModalTabMode(modalBox, authModalMode);
      }
    }
  }

  // =========================================================================
  // 9. 세션 상태 동기화 및 로그인 헬퍼
  // =========================================================================
  function applySessionUserState(forceRender) {
    // V24 sessions are resolved by SHESEC; do not restore a fake guest
    // when safety data finishes loading asynchronously.
    if (window.SHESEC) {
      if (window.SHESEC.profile?.status === 'approved')
        setCurrentUserGlobal(window.SHESEC.profile);
      if (forceRender) refreshUI();
      return;
    }
    sanitizeAdminUsersList();

    if (isSuperAdminLoggedIn()) {
      loginAsSuperAdminUser(!forceRender);
      return;
    }

    const savedUser = getLoggedInNormalUser();
    if (savedUser) {
      const users = getPrimaryArray("users");
      const matched = users.find(
        (u) => u && u.name === savedUser.name && normalizeBirth6(u.birth || u.dob) === normalizeBirth6(savedUser.birth || savedUser.dob)
      );
      if (matched) {
        const activeUser = normalizeSingleUserObject(matched, false);
        if (activeUser.role === "admin" && activeUser.status === "approved") {
          setSubAdminSession(true);
        } else {
          setSubAdminSession(false);
        }
        setCurrentUserGlobal(activeUser);
        if (forceRender) refreshUI();
        return;
      } else if (hasCompletedInitialLoad) {
        if (window.SHEIndex) {
          setCurrentUserGlobal(savedUser);
          if (forceRender) refreshUI();
          return;
        }
        sessionStorage.removeItem(USER_SESSION_KEY);
        clearAllAdminSessions();
      } else {
        setCurrentUserGlobal(savedUser);
        if (forceRender) refreshUI();
        return;
      }
    }

    clearAllAdminSessions();
    forceGuestViewerMode(!forceRender);
  }

  function forceGuestViewerMode(skipRender) {
    const guestUser = {
      id: "guest_viewer",
      name: "현장열람자(미로그인)",
      birth: "",
      dept: "일반열람",
      role: "user",
      status: "approved",
      approved: true,
      blocked: false
    };
    setCurrentUserGlobal(guestUser);
    if (!skipRender) refreshUI();
  }

  function loginAsSuperAdminUser(skipRenderLoop) {
    sanitizeAdminUsersList();
    const users = getPrimaryArray("users");
    const adminUser = users.find((u) => isPrimaryAdminUser(u)) || {
      id: "admin_main",
      name: PRIMARY_ADMIN_NAME,
      birth: "1995-12-26",
      dept: "한양 안전팀",
      role: "admin",
      status: "approved",
      approved: true,
      blocked: false
    };
    normalizeSingleUserObject(adminUser, true);

    sessionStorage.setItem(USER_SESSION_KEY, JSON.stringify(adminUser));
    setSuperAdminSession(true);
    setCurrentUserGlobal(adminUser);
    dismissBlockedModalForValidUsers();
    if (!skipRenderLoop) refreshUI();
  }

  function loginAsDesignatedSubAdmin(subAdminUser) {
    normalizeSingleUserObject(subAdminUser, false);
    setSubAdminSession(true);
    try { sessionStorage.setItem(USER_SESSION_KEY, JSON.stringify(subAdminUser)); } catch (e) {}
    setCurrentUserGlobal(subAdminUser);
    dismissBlockedModalForValidUsers();
    refreshUI();
  }

  // =========================================================================
  // 10. 실시간 클라우드 회원 명단 동기화 및 보안 인터셉터
  // =========================================================================
  async function refreshUsersFromServerNow(showFeedbackToast) {
    if (isSyncingFromServer || isSavingNow) return getPrimaryArray("users");
    try {
      const { data: usersMasterRow, error } = await sb
        .from("hanyang_safety_store")
        .select("*")
        .eq("id", USERS_MASTER_ROW_ID)
        .maybeSingle();

      if (error || !usersMasterRow || !Array.isArray(usersMasterRow.users)) {
        if (showFeedbackToast && typeof showToast === "function") {
          showToast("⚠️ 서버와 통신 중입니다. 잠시 후 다시 눌러주세요.");
        }
        return getPrimaryArray("users");
      }

      const serverDeletedArr = (Array.isArray(usersMasterRow.documents) && usersMasterRow.documents[0]?.__deletedUserKeys)
        ? usersMasterRow.documents[0].__deletedUserKeys
        : [];
      const unifiedDeletedSet = mergeDeletedUserKeys(serverDeletedArr);
      const localUsers = getPrimaryArray("users");
      const merged = mergeUserListsSafely(usersMasterRow.users, localUsers, unifiedDeletedSet);

      const prevSig = lastUsersSig;
      isSyncingFromServer = true;
      try {
        setAllArraysOfType("users", merged);
        lastKnownUsersSnapshot = merged.map((u) => Object.assign({}, u));
        lastUsersSig = computeUsersSig();
      } finally {
        isSyncingFromServer = false;
      }

      if (showFeedbackToast || lastUsersSig !== prevSig) {
        await updateUsersOnlyInLocalIDB(merged);
        try { if (typeof renderUserList === "function") renderUserList(); } catch (e) {}
        try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}
        lockUserManagementRowsAndDropdowns();
        injectRefreshUsersButton();
        injectBulkDeleteTestUsersButton();
      }

      if (showFeedbackToast) {
        const pendingCnt = merged.filter((u) => u && u.status === "pending").length;
        const msg = pendingCnt > 0
          ? `🔄 최신 명단 반영 완료 (전체 ${merged.length}명 · 승인대기 ${pendingCnt}명)`
          : `🔄 최신 명단 반영 완료 (전체 ${merged.length}명)`;
        if (typeof showToast === "function") {
          showToast(msg);
        } else {
          alert(msg);
        }
      }
      return merged;
    } catch (e) {
      return getPrimaryArray("users");
    }
  }

  function purgeAllTestBypassButtons() {
    dismissBlockedModalForValidUsers();
    fixMobileHeaderLayout();

    const bannedPhrases = [
      "즉시 전환 테스트",
      "서버관리자(김안전)",
      "즉시 전환",
      "전환 테스트",
      "승인된 인원 입력",
      "신규 미승인자 가입체험"
    ];

    document.querySelectorAll("button, a, span").forEach((el) => {
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (bannedPhrases.some((phrase) => txt.includes(phrase))) {
        el.removeAttribute("onclick");
        el.style.display = "none";
        el.remove();
      }
    });

    document.querySelectorAll("div, p, span").forEach((el) => {
      const txt = (el.textContent || "").trim();
      if (txt.startsWith("빠른 테스트") && el.children.length <= 4) {
        el.style.display = "none";
      }
    });

    document.querySelectorAll("input").forEach((inp) => {
      const ph = inp.getAttribute("placeholder") || "";
      if (/admin1234|테스트용/i.test(ph)) inp.setAttribute("placeholder", "관리자 비밀번호 입력");
    });

    const superAdmin = isSuperAdminLoggedIn();
    const anyAdmin = isAnyAdminLoggedIn();

    if (!superAdmin) {
      closeModalByHeadingText("접속자 권한 등급별 시뮬레이션 전환");
    }
    if (!anyAdmin) {
      const curU = getCurrentUserObj();
      if (curU && (curU.role === "admin" || isPrimaryAdminUser(curU))) {
        forceGuestViewerMode(true);
        try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}
      }
    }

    updateHeaderAuthControls();
    injectRefreshUsersButton();
    injectBulkDeleteTestUsersButton();
    lockUserManagementRowsAndDropdowns();
  }

  function setupSecurityInterceptors() {
    document.addEventListener("click", async (e) => {
      const target = e.target.closest("button, a, div, span");
      if (!target) return;
      // The modern account UI must never be handled by retired authentication code.
      if (target.closest("#sheAuthOverlay, #sheSecureAdmin")) return;
      const text = (target.textContent || "").replace(/\s+/g, " ").trim();

      if (text.includes("즉시 전환") || text.includes("전환 테스트") || text.includes("서버관리자(김안전)")) {
        e.stopImmediatePropagation();
        e.preventDefault();
        target.remove();
        return;
      }

      if (text.includes("접속·가입신청 화면")) {
        setTimeout(() => refreshUsersFromServerNow(false), 60);
      }

      if (text.includes("원본 위치 및 상세보기") || text.includes("읽기 화면으로 보기")) {
        setTimeout(() => enhanceDetailModalWithSerialAndCalibration(), 40);
      }

      if (
        text.includes("엑셀·PDF 업로드") ||
        text.includes("인원 접속 권한 관리") ||
        text.includes("가입 신청")
      ) {
        if (isAnyAdminLoggedIn()) {
          setTimeout(() => refreshUsersFromServerNow(false), 100);
        }
      }

      const clickedHeaderSwitchBadge = target.closest("button") &&
        target.id !== "hyHeaderLogoutBtn" &&
        ((target.closest("button").textContent || "").includes("접속중:") || text === "전환" || text === "계정 전환");

      if (clickedHeaderSwitchBadge && !window.SHESEC && !isSuperAdminLoggedIn()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        alert("🔒 타인 계정으로 임의 전환할 수 없습니다.\n다른 계정으로 접속하려면 [로그아웃] 후 [접속·가입신청 화면]에서 본인 이름과 비밀번호(4자리)로 로그인해 주세요.");
        return;
      }

      const parentRow = target.closest("tr");
      if (parentRow && target.tagName === "BUTTON") {
        const cells = Array.from(parentRow.querySelectorAll("td"));
        if (cells.length >= 3) {
          const rowName = (cells[0].textContent || "").replace(/\s+/g, "").trim();
          const rowBirth = (cells[1].textContent || "").replace(/\s+/g, "").trim();
          const rowText = (parentRow.textContent || "").replace(/\s+/g, " ");

          if (rowName === PRIMARY_ADMIN_NAME) {
            if (text.includes("차단") || text.includes("삭제") || (!isSuperAdminLoggedIn() && (text.includes("정보수정") || text.includes("전환")))) {
              e.stopImmediatePropagation();
              e.preventDefault();
              alert("🔒 최고 서버관리자(임종민) 계정은 권한 변경·차단·삭제가 불가능하도록 영구 고정되어 있습니다.");
              return;
            }
          } else if (rowText.includes("서버관리자") && !rowText.includes("일반 열람") && !isSuperAdminLoggedIn()) {
            if (text.includes("차단") || text.includes("정보수정") || text.includes("삭제") || text.includes("승인")) {
              e.stopImmediatePropagation();
              e.preventDefault();
              alert("🔒 지정된 서버관리자의 권한 변경 및 차단은 최고 서버관리자(임종민)만 가능합니다.");
              return;
            }
          }

          if (text.includes("삭제") && isAnyAdminLoggedIn() && rowName !== PRIMARY_ADMIN_NAME) {
            const currentUsers = getPrimaryArray("users");
            const b6 = normalizeBirth6(rowBirth);
            const targetToDelete = currentUsers.find(
              (u) => u && String(u.name || "").replace(/\s+/g, "").trim() === rowName && (!b6 || normalizeBirth6(u.birth || u.dob) === b6)
            );
            setTimeout(() => {
              const afterUsers = getPrimaryArray("users");
              const stillExists = targetToDelete && afterUsers.some((u) => getUserUniqueKey(u) === getUserUniqueKey(targetToDelete));
              if (targetToDelete && !stillExists) {
                markUserAsDeletedExplicitly(targetToDelete);
                lastKnownUsersSnapshot = afterUsers.map((u) => Object.assign({}, u));
                saveUsersMasterToSupabase(true);
              }
            }, 140);
          }
        }
      }

      // Deprecated master-password interception removed; V24 authenticates on the server.

      if (
        text.includes("간편 로그인") ||
        text.includes("신규 회원가입 신청") ||
        text.includes("본인 확인 및 접속")
      ) {
        if (target.classList.contains("hy-auth-tab-btn")) return;

        enhanceGateModalWithTabsAndPin();
        const pinInput = document.getElementById("hyUserPinInput");
        const modalBox = (pinInput && pinInput.closest("div.bg-white, div.rounded-2xl, div.rounded-3xl, div.p-6, div.p-8")) || document;
        const allInputs = Array.from(modalBox.querySelectorAll("input")).filter((i) => i.id !== "hyUserPinInput" && i.type !== "hidden");

        const nameInput = allInputs[0];
        const birthInput = allInputs[1];
        const deptInput = allInputs[2];

        const nameVal = (nameInput?.value || "").trim();
        const birthVal = (birthInput?.value || "").trim();
        const deptVal = (deptInput?.value || "").trim();
        const pinVal = (pinInput?.value || "").trim();

        if (!nameVal) {
          e.stopImmediatePropagation();
          e.preventDefault();
          alert("⚠️ 이름(성명)을 입력해 주세요.");
          if (nameInput) nameInput.focus();
          return;
        }

        if (!/^\d{4}$/.test(pinVal)) {
          e.stopImmediatePropagation();
          e.preventDefault();
          alert("⚠️ 개인 비밀번호(숫자 4자리)를 정확히 입력해 주세요.");
          if (pinInput) pinInput.focus();
          return;
        }

        if (authModalMode === "login") {
          e.stopImmediatePropagation();
          e.preventDefault();

          sanitizeAdminUsersList();
          let users = getPrimaryArray("users");
          let nameMatches = users.filter((u) => u && String(u.name || "").trim() === nameVal);

          if (nameMatches.length === 0) {
            const origBtnText = target.textContent;
            target.textContent = "⏳ 회원 조회 중...";
            users = await refreshUsersFromServerNow(false);
            target.textContent = origBtnText;
            nameMatches = users.filter((u) => u && String(u.name || "").trim() === nameVal);
          }

          if (nameMatches.length === 0) {
            alert(`❌ [${nameVal}] 님은 등록된 회원이 아닙니다.\n상단 [📝 신규 회원가입 신청] 탭에서 먼저 가입을 신청해 주세요.`);
            return;
          }

          let candidateUsers = nameMatches;
          if (nameMatches.length > 1) {
            if (!birthVal) {
              if (birthInput && birthInput.parentElement) birthInput.parentElement.style.display = "";
              alert(`ℹ️ 동명이인이 ${nameMatches.length}명 있습니다.\n구분을 위해 생년월일을 추가로 입력해 주세요.`);
              if (birthInput) birthInput.focus();
              return;
            }
            const b6 = normalizeBirth6(birthVal);
            candidateUsers = nameMatches.filter((u) => normalizeBirth6(u.birth || u.dob) === b6);
            if (candidateUsers.length === 0) {
              alert("❌ 입력하신 이름과 생년월일이 일치하는 회원이 없습니다.");
              return;
            }
          }

          const targetUser = candidateUsers[0];

          if (isPrimaryAdminUser(targetUser)) {
            const savedPin = targetUser.userPin ? String(targetUser.userPin) : "";
            const adminPw = getAdminPassword();
            if (savedPin && pinVal !== savedPin && pinVal !== adminPw) {
              alert("❌ 최고 서버관리자 개인 비밀번호(4자리)가 일치하지 않습니다.");
              if (pinInput) pinInput.value = "";
              return;
            }
            if (!savedPin) {
              targetUser.userPin = pinVal;
              saveUsersMasterToSupabase(false);
            }
            if (pinInput) pinInput.value = "";
            loginAsSuperAdminUser(false);
            closeModalByHeadingText("회원 로그인 및 신규 가입 신청");
            dismissBlockedModalForValidUsers();
            if (typeof showToast === "function") showToast("✅ 최고 서버관리자(임종민) 모드로 로그인되었습니다.");
            return;
          }

          if (targetUser.userPin) {
            if (String(targetUser.userPin) !== pinVal) {
              alert(`❌ [${nameVal}] 님의 개인 비밀번호(4자리)가 일치하지 않습니다.`);
              if (pinInput) pinInput.value = "";
              return;
            }
          } else {
            targetUser.userPin = pinVal;
            saveUsersMasterToSupabase(false);
            alert(`✅ [${nameVal}] 님의 개인 비밀번호(4자리)가 등록되었습니다.`);
          }

          if (pinInput) pinInput.value = "";
          setAllArraysOfType("users", users.map((u) => Object.assign({}, u)));

          if (targetUser.role === "admin" && targetUser.status === "approved") {
            loginAsDesignatedSubAdmin(targetUser);
            closeModalByHeadingText("회원 로그인 및 신규 가입 신청");
            if (typeof showToast === "function") {
              showToast(`🛡️ [${targetUser.name}] 지정 서버관리자 권한으로 로그인되었습니다.`);
            }
          } else {
            clearAllAdminSessions();
            try { sessionStorage.setItem(USER_SESSION_KEY, JSON.stringify(targetUser)); } catch (err) {}
            setCurrentUserGlobal(targetUser);
            closeModalByHeadingText("회원 로그인 및 신규 가입 신청");
            refreshUI();
            if (typeof showToast === "function") {
              showToast(`✅ [${targetUser.name}] 님 환영합니다! 간편 로그인되었습니다.`);
            }
          }
          return;
        }

        e.stopImmediatePropagation();
        e.preventDefault();

        if (!birthVal) {
          alert("⚠️ 신규 가입 시 생년월일을 입력해 주세요.");
          if (birthInput) birthInput.focus();
          return;
        }

        const targetBirth6 = normalizeBirth6(birthVal);
        if (targetBirth6.length !== 6) {
          alert("⚠️ 생년월일을 정확히 6자리(예: 951226) 또는 8자리(예: 19951226)로 입력해 주세요.");
          if (birthInput) birthInput.focus();
          return;
        }

        sanitizeAdminUsersList();
        const users = getPrimaryArray("users").map((u) => Object.assign({}, u));
        const alreadyExists = users.find(
          (u) => u && String(u.name || "").trim() === nameVal && normalizeBirth6(u.birth || u.dob) === targetBirth6
        );

        if (alreadyExists) {
          alert(`ℹ️ [${nameVal}] 님은 이미 등록된 회원입니다.\n상단 [🔑 기존회원 간편 로그인] 탭에서 이름과 비밀번호 4자리로 바로 로그인해 주세요.`);
          applyAuthModalTabMode(modalBox, "login");
          return;
        }

        const newMemberObj = {
          id: "user_" + Date.now(),
          name: nameVal,
          birth: formatBirthHyphen(birthVal),
          dept: deptVal || "협력사",
          position: "일반 기술인",
          role: "user",
          status: "pending",
          approved: false,
          blocked: false,
          isBlocked: false,
          userPin: pinVal,
          createdAt: new Date().toISOString()
        };

        unmarkUserAsDeleted(newMemberObj);
        users.push(newMemberObj);
        setAllArraysOfType("users", users);
        lastKnownUsersSnapshot = users.map((u) => Object.assign({}, u));

        clearAllAdminSessions();
        try { sessionStorage.setItem(USER_SESSION_KEY, JSON.stringify(newMemberObj)); } catch (err) {}
        setCurrentUserGlobal(newMemberObj);

        if (pinInput) pinInput.value = "";
        closeModalByHeadingText("회원 로그인 및 신규 가입 신청");
        refreshUI();

        saveUsersMasterToSupabase(false, newMemberObj).then(() => {
          const msg = `✅ [${nameVal}] 님의 가입 신청이 서버에 정상 접수되었습니다.\n최고 서버관리자(임종민) 승인 후 열람이 가능합니다.`;
          if (typeof showToast === "function") {
            showToast(msg);
          } else {
            alert(msg);
          }
        });
        return;
      }

      if (
        !target.classList.contains("hy-doc-del-btn") &&
        !target.classList.contains("hy-doc-clear-all-btn") &&
        !target.classList.contains("hy-doc-filter-chip") &&
        target.id !== "hyBulkDelTestUsersBtn" &&
        target.id !== "hyRefreshUsersBtn" &&
        target.id !== "hySmartLoadMoreBtn" &&
        target.id !== "hySmartShowAllBtn" &&
        !target.closest("tr") &&
        (text.includes("승인") ||
         text.includes("권한") ||
         text.includes("차단") ||
         text.includes("저장") ||
         text.includes("등록"))
      ) {
        if (isAnyAdminLoggedIn()) {
          const beforeUsers = lastKnownUsersSnapshot.map((u) => Object.assign({}, u));
          setTimeout(() => {
            sanitizeAdminUsersList();
            const afterUsers = getPrimaryArray("users");

            if (!isSuperAdminLoggedIn() && beforeUsers.length > 0) {
              const beforeAdminSet = new Set(beforeUsers.filter((u) => u.role === "admin").map(getUserUniqueKey));
              let unauthorizedRoleEdit = false;

              afterUsers.forEach((u) => {
                if (!u || isPrimaryAdminUser(u)) return;
                const k = getUserUniqueKey(u);
                if (u.role === "admin" && !beforeAdminSet.has(k)) {
                  u.role = "user";
                  unauthorizedRoleEdit = true;
                }
              });

              if (unauthorizedRoleEdit) {
                setAllArraysOfType("users", afterUsers.map((u) => Object.assign({}, u)));
                refreshUI();
                alert("🔒 서버관리자 권한 지정 및 변경은 최고 서버관리자(임종민)만 가능합니다.");
                return;
              }
            }

            afterUsers.forEach(unmarkUserAsDeleted);
            if (computeUsersSig() !== lastUsersSig) {
              saveUsersMasterToSupabase(true);
            }
          }, 120);
        }
      } else if (
        parentRow &&
        target.tagName === "BUTTON" &&
        !text.includes("삭제") &&
        (text.includes("승인") || text.includes("차단") || text.includes("허용"))
      ) {
        if (isAnyAdminLoggedIn()) {
          setTimeout(() => {
            sanitizeAdminUsersList();
            const afterUsers = getPrimaryArray("users");
            afterUsers.forEach(unmarkUserAsDeleted);
            saveUsersMasterToSupabase(true);
          }, 120);
        }
      }
    }, true);

    // No global password key interception: login/register use the V24 form submit.

  }

  function openChangePasswordPrompt() {
    if (!isSuperAdminLoggedIn()) {
      alert("🔒 마스터 비밀번호 변경은 최고 서버관리자(임종민)만 가능합니다.");
      return;
    }
    const newPw = prompt("새로 사용할 서버관리자 마스터 비밀번호를 입력해 주세요 (4자리 이상):");
    if (newPw === null) return;
    if (newPw.trim().length < 4) {
      alert("⚠️ 비밀번호는 최소 4자리 이상으로 설정해 주세요.");
      return;
    }
    const confirmPw = prompt("새 비밀번호를 한 번 더 입력해 주세요:");
    if (confirmPw === null) return;
    if (newPw.trim() !== confirmPw.trim()) {
      alert("❌ 두 비밀번호가 일치하지 않습니다.");
      return;
    }

    setAdminPassword(newPw.trim());
    alert("✅ 서버관리자 마스터 비밀번호가 변경되어 클라우드 DB에 영구 저장되었습니다.");
  }

  // =========================================================================
  // 11. 우측 하단 DB 상태 배지 및 문서 삭제 기능
  // =========================================================================
  // V24: no floating manual save or emergency-recovery controls. Automatic
  // saves remain permission-checked; refresh is an explicit read-only action.
  function createStatusBadge() {
    document.getElementById("sbStatusBadge")?.remove();
  }
  function setStatus(state, text) {
    const label=document.getElementById("sheSafetySyncStatus");
    if (!label) return;
    label.textContent=text;
    label.title=text;
    label.style.color=state==="ok"?"#15803d":state==="work"?"#92400e":"#b91c1c";
  }

  function deleteSingleDocument(docId) {
    if (!isAnyAdminLoggedIn()) return alert("위험성평가 삭제 권한이 없습니다.");
    const target = getPrimaryArray("docs").find(d => String(d?.id) === String(docId));
    if (!target?.id) return alert("삭제할 문서의 고유 ID를 확인하지 못했습니다.");
    if (typeof window.EHSDeleteRiskDoc !== "function")
      return alert("서버 삭제 기능을 불러오지 못했습니다. 새로고침해 주세요.");
    void window.EHSDeleteRiskDoc(String(target.id),String(target.title || target.name));
  }

  function deleteAllDocuments() {
    alert("안전 보호 조치: 위험성평가 문서 전체 삭제 기능은 비활성화되었습니다.");
    return false;
  }

  function injectDocDeleteButtons() {
    if (!isAnyAdminLoggedIn()) {
      document.querySelectorAll(".hy-doc-del-btn, .hy-doc-clear-all-btn").forEach((el) => el.remove());
      return;
    }
    const allButtons = Array.from(document.querySelectorAll("button, a, span"));
    const editButtons = allButtons.filter((b) => (b.textContent || "").trim().includes("제목·개정 수정"));

    editButtons.forEach(editBtn => {
      const parent = editBtn.parentElement;
      if (!parent || parent.querySelector(".hy-doc-del-btn")) return;
      // Read the unique document ID from the button already bound to this
      // card. Title matching is unsafe when two imported documents share a name.
      const editAction = editBtn.getAttribute("onclick") || "";
      const match = editAction.match(/openDocumentEditModal\(['"]([^'"]+)['"]/);
      const docId = editBtn.dataset.sheDocId ?? match?.[1];
      if (!docId || !getPrimaryArray("docs").some(d => String(d.id) === docId))
        return;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "hy-doc-del-btn";
      delBtn.style.cssText = "background:#fef2f2;color:#dc2626;border:1px solid #fecaca;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;cursor:pointer;margin-left:4px;";
      delBtn.textContent = "🗑️ 삭제";
      delBtn.addEventListener("click", e => {
        e.stopPropagation();
        deleteSingleDocument(docId);
      });
      parent.appendChild(delBtn);
    });

    // Never create or retain a bulk-delete action in the UI.
    document.querySelectorAll(".hy-doc-clear-all-btn").forEach(b => b.remove());
  }

  // =========================================================================
  // 12. 무손실 클라우드 DB 동기화 & 부분 유실 보호 브레이크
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

  function computeDataSig() {
    const docs = getPrimaryArray("docs");
    const items = getPrimaryArray("items");
    const firstItem = items[0] ? (items[0].id || items[0].work || items[0].hazard || "") + ":" + (items[0].excelSerialNo || "") : "";
    const lastItem = items.length > 0 ? (items[items.length - 1].id || items[items.length - 1].work || "") + ":" + (items[items.length - 1].excelSerialNo || "") : "";
    return `${docs.length}|${docs.map((x) => (x.title || x.name) + ":" + (x.rev || "")).join(",")}|${items.length}|${firstItem}|${lastItem}`;
  }

  function computeUsersSig() {
    const users = getPrimaryArray("users");
    const delKeys = Array.from(getDeletedUserKeys()).sort().join(";");
    return users
      .map((u) => `${u.name}:${normalizeBirth6(u.birth || u.dob)}:${u.role}:${u.status}:${u.userPin || ""}:${u.adminCustomPw || ""}`)
      .sort()
      .join("|") + "::DEL=" + delKeys;
  }

  async function saveUsersMasterToSupabase(showNotification, extraDirectUser) {
    // 기존 PIN·비밀번호·회원 JSON 마스터 저장을 폐기. 신규 서버 RPC만 허용.
    return;
    if (window.SHEIndex && !window.SHEIndex.canControlUsers()) return;
    if ((!hasCompletedInitialLoad && !extraDirectUser) || isSyncingFromServer) return;

    sanitizeAdminUsersList();

    const localUsers = getPrimaryArray("users").map((u) => Object.assign({}, u));
    if (extraDirectUser) {
      unmarkUserAsDeleted(extraDirectUser);
      const exists = localUsers.some((u) => getUserUniqueKey(u) === getUserUniqueKey(extraDirectUser));
      if (!exists) localUsers.push(Object.assign({}, extraDirectUser));
    }

    const currentPw = getAdminPassword();
    localUsers.forEach((u) => {
      if (u && isPrimaryAdminUser(u)) u.adminCustomPw = currentPw;
    });

    const { data: serverMaster } = await sb
      .from("hanyang_safety_store")
      .select("users, documents")
      .eq("id", USERS_MASTER_ROW_ID)
      .maybeSingle();

    const serverDeletedArr = (Array.isArray(serverMaster?.documents) && serverMaster.documents[0]?.__deletedUserKeys)
      ? serverMaster.documents[0].__deletedUserKeys
      : [];
    const unifiedDeletedSet = mergeDeletedUserKeys(serverDeletedArr);

    const incomingList = extraDirectUser ? [...localUsers, extraDirectUser] : localUsers;
    const mergedUsers = mergeUserListsSafely(serverMaster?.users || [], incomingList, unifiedDeletedSet);

    if (mergedUsers.length === 0) return;

    setAllArraysOfType("users", mergedUsers);
    lastKnownUsersSnapshot = mergedUsers.map((u) => Object.assign({}, u));
    await updateUsersOnlyInLocalIDB(mergedUsers);

    const { error } = await sb.from("hanyang_safety_store").upsert({
      id: USERS_MASTER_ROW_ID,
      documents: [{ ...(Array.isArray(serverMaster?.documents) && serverMaster.documents[0] ? serverMaster.documents[0] : {}), __deletedUserKeys: Array.from(unifiedDeletedSet) }],
      items: [],
      users: mergedUsers,
      updated_at: new Date().toISOString()
    }, { onConflict: "id" });

    if (!error) {
      lastUsersSig = computeUsersSig();
      try { if (typeof renderUserList === "function") renderUserList(); } catch (e) {}
      lockUserManagementRowsAndDropdowns();
      injectRefreshUsersButton();
      injectBulkDeleteTestUsersButton();
      if (showNotification && typeof showToast === "function") {
        showToast(`👥 회원 명단(${mergedUsers.length}명) 및 권한 설정이 클라우드에 저장되었습니다.`);
      }
    }
  }

  async function saveAllDataToSupabase(showNotification) {
    if (window.SHEIndex && !window.SHEIndex.canWrite('safety')) return;
    if (!hasCompletedInitialLoad || isSyncingFromServer) return;
    if (isSavingNow) {
      pendingRiskSaveAfterFlight = true;
      unconfirmedRiskChanges = true;
      return;
    }

    const docsCheck = getPrimaryArray("docs");
    const itemsCheck = getPrimaryArray("items");
    const expectedTotal = getExpectedTotalItemsFromDocs(docsCheck);

    if (!showNotification && (isPartialRecoveryState || (expectedTotal >= 500 && itemsCheck.length < expectedTotal * 0.7))) {
      return;
    }

    isSavingNow = true;
    let savedSuccessfully = false;

    try {
      detectDataVariables(false);
      processAndDeduplicateAllItemsOnce(false);
      await saveUsersMasterToSupabase(false);

      const docs = getPrimaryArray("docs").slice();
      const items = getPrimaryArray("items").slice();
      const finalUsers = getPrimaryArray("users").map((u) => Object.assign({}, u));

      const itemMapsSnapshot = {};
      detectedVars.itemMaps.forEach((mapVar) => {
        const m = evalGlobal(mapVar);
        if (m && typeof m === "object") itemMapsSnapshot[mapVar] = m;
      });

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

      const updatedAt = new Date().toISOString();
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
      try {
        await saveToLocalIDB({
          documents:docs,items,users:finalUsers,
          itemMaps:itemMapsSnapshot,updated_at:updatedAt
        });
      } catch(localErr) {
        console.warn("[EHS SAFETY] Server saved; local cache update failed.");
      }
      lastDataSig = computeDataSig();
      lastUsersSig = computeUsersSig();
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
        showToast(`☁️ 문서 ${docs.length}개 · 세부항목 ${items.length.toLocaleString()}건 · 회원 ${finalUsers.length}명이 저장되었습니다.`);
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

  function applyFullStateToPage(docs, items, users, itemMapsData) {
    isSyncingFromServer = true;
    try {
      if (Array.isArray(docs)) setAllArraysOfType("docs", docs);
      if (Array.isArray(items)) setAllArraysOfType("items", items);
      if (itemMapsData && typeof itemMapsData === "object") {
        detectedVars.itemMaps.forEach((mapVar) => {
          const mapObj = evalGlobal(mapVar);
          if (mapObj && typeof mapObj === "object" && itemMapsData[mapVar]) {
            Object.keys(mapObj).forEach((k) => delete mapObj[k]);
            Object.assign(mapObj, itemMapsData[mapVar]);
          }
        });
      }
      if (Array.isArray(users) && users.length > 0) {
        setAllArraysOfType("users", users);
        sanitizeAdminUsersList();
        const sanitized = getPrimaryArray("users");
        lastKnownUsersSnapshot = sanitized.map((u) => Object.assign({}, u));
        const adminWithPw = sanitized.find((u) => u && u.adminCustomPw);
        if (adminWithPw && adminWithPw.adminCustomPw) {
          /* 관리자 비밀번호 localStorage 저장 폐기 */
        }
      }

      const hadDupOrFixed = processAndDeduplicateAllItemsOnce(true);
      applySessionUserState(false);
      refreshUI();
      lastDataSig = computeDataSig();
      lastUsersSig = computeUsersSig();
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
  async function forceRecoverAllChunksFromServer(showAlert) {
    setStatus("work", "서버 백업 청크 전수 스캔 및 복구 중...");
    await clearLocalIDB();

    const allChunkIds = Array.from({ length: 16 }, (_, i) => `${CHUNK_PREFIX}${i}`);
    const [metaRes, chunkRes] = await Promise.all([
      sb.from("hanyang_safety_store").select("*").eq("id", META_ROW_ID).maybeSingle(),
      sb.from("hanyang_safety_store").select("id, items").in("id", allChunkIds)
    ]);

    const metaRow = metaRes.data;
    const chunkRows = chunkRes.data || [];

    chunkRows.sort((a, b) => {
      const ai = parseInt(String(a.id).replace(CHUNK_PREFIX, ""), 10);
      const bi = parseInt(String(b.id).replace(CHUNK_PREFIX, ""), 10);
      return ai - bi;
    });

    const recoveredItems = [];
    chunkRows.forEach((cr) => {
      if (Array.isArray(cr.items)) {
        for (let i = 0; i < cr.items.length; i++) {
          const it = cr.items[i];
          if (it && !isLegacySampleDoc(it)) {
            recoveredItems.push(it);
          }
        }
      }
    });

    const docs = (metaRow && Array.isArray(metaRow.documents))
      ? metaRow.documents.filter((d) => !isLegacySampleDoc(d))
      : getPrimaryArray("docs");
    const users = getPrimaryArray("users");

    hasCompletedInitialLoad = true;
    applyFullStateToPage(docs, recoveredItems, users, null);

    const finalDocs = getPrimaryArray("docs");
    const finalItems = getPrimaryArray("items");
    const expectedTotal = getExpectedTotalItemsFromDocs(finalDocs);

    if (expectedTotal > 0 && finalItems.length < expectedTotal * 0.85) {
      isPartialRecoveryState = true;
      setStatus("work", `부분 복구됨 (${finalItems.length.toLocaleString()}건 / 자동덮어쓰기 차단중)`);
    } else if (finalItems.length >= 100) {
      isPartialRecoveryState = false;
      // Read-only recovery: never auto-save a reconstructed browser state.
      setStatus("ok", `청크 복구 완료 (${finalItems.length.toLocaleString()}건)`);
    }

    if (showAlert) {
      alert(`🚑 서버 청크 전수 스캔 완료!\n총 ${finalItems.length.toLocaleString()}건의 살아있는 항목을 불러왔습니다.\n(만약 특정 문서의 앞부분 항목이 일부 비어 있다면 해당 문서 카드의 [🔄 개정파일 덮어쓰기]로 엑셀 원본을 1회 다시 올려주시면 100% 완전 복구됩니다.)`);
    }
    return finalItems;
  }

  async function loadAllDataFromSupabase() {
    const thisRun = ++riskLoadRun;
    riskLoadPhase = "metadata";
    isPartialRecoveryState = true;
    lastVerifiedRiskUpdatedAt = null;
    createStatusBadge();
    setStatus("work", "위험성평가 문서 목록 확인 중 · 기존 서버 자료 보존");

    // V24 uses server-authoritative identities, never previous users' browser cache.
    const initialBuiltInUsers = [];
    setAllArraysOfType("users", []);
    const localBackup = null;
    let renderedFromLocalBackup = false;

    const localExpected = localBackup && Array.isArray(localBackup.documents)
      ? getExpectedTotalItemsFromDocs(localBackup.documents)
      : 0;

    if (
      localBackup &&
      Array.isArray(localBackup.items) &&
      localBackup.items.length >= Math.max(100, localExpected * 0.7)
    ) {
      const preMergedUsers = mergeUserListsSafely(initialBuiltInUsers, localBackup.users || []);
      applyFullStateToPage(localBackup.documents || [], localBackup.items, preMergedUsers, localBackup.itemMaps || null);
      renderedFromLocalBackup = true;
      setStatus("ok", `실시간 DB 연동 (${getPrimaryArray("items").length.toLocaleString()}건)`);
    } else if (localBackup && Array.isArray(localBackup.items) && localBackup.items.length < 100) {
      await clearLocalIDB();
    }

    const [usersRes, metaRes] = await Promise.all([
      sb.from("hanyang_safety_store").select("*").eq("id", USERS_MASTER_ROW_ID).maybeSingle(),
      sb.from("hanyang_safety_store").select("*").eq("id", META_ROW_ID).maybeSingle()
    ]);
    if (thisRun !== riskLoadRun) return;

    if (metaRes.error || !metaRes.data) {
      riskLoadPhase = "error";
      isPartialRecoveryState = true;
      lastVerifiedRiskUpdatedAt = null;
      setStatus("err","서버 문서 정보 조회 실패 · 현재 화면 유지 · 자동저장 차단");
      if (typeof renderAll==="function") renderAll();
      return;
    }
    const usersMasterRow = usersRes.data;
    const metaRow = metaRes.data;

    const serverDeletedArr = (Array.isArray(usersMasterRow?.documents) && usersMasterRow.documents[0]?.__deletedUserKeys)
      ? usersMasterRow.documents[0].__deletedUserKeys
      : [];
    const unifiedDeletedSet = mergeDeletedUserKeys(serverDeletedArr);

    const hasServerUsersMaster = Boolean(usersMasterRow && Array.isArray(usersMasterRow.users) && usersMasterRow.users.length > 0);
    const baseUsersSource = hasServerUsersMaster ? usersMasterRow.users : initialBuiltInUsers;

    const cleanLocalBackupUsers = (localBackup?.users || []).filter((u) => {
      if (!u) return false;
      return isPrimaryAdminUser(u) || !unifiedDeletedSet.has(getUserUniqueKey(u));
    });

    const authoritativeUsers = mergeUserListsSafely(
      baseUsersSource,
      mergeUserListsSafely(
        cleanLocalBackupUsers,
        hasServerUsersMaster ? usersMasterRow.users : (metaRow?.users || []),
        unifiedDeletedSet
      ),
      unifiedDeletedSet
    );

    if (metaRow) {
      const metaInfo = (Array.isArray(metaRow.items) && metaRow.items[0] && (metaRow.items[0].__v10Meta || metaRow.items[0].__v9Meta))
        ? metaRow.items[0]
        : { chunkCount: 0, totalItems: 0 };

      knownServerChunkCount = Math.max(knownServerChunkCount,Number(metaInfo.chunkCount||0));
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
      const serverTime = new Date(metaRow.updated_at || 0).getTime();
      const localTime = localBackup ? new Date(localBackup.updated_at || 0).getTime() : 0;

      // Server state is always authoritative after successful authentication.
      // A local IndexedDB preview may be newer because an attempted delete or
      // upload failed to reach the server. Never let that preview bypass the
      // verified server chunk load or trigger a write-back.
      if (renderedFromLocalBackup && localTime >= serverTime) {
        setStatus("work","로컬 임시 자료와 서버 최신 자료 확인 중...");
      }

      // Show only document metadata from the authenticated server immediately.
      // Never present stale detail rows as a current revision or permit edits
      // before verifying the complete, version-matched item snapshot.
      riskLoadPhase = "details";
      setAllArraysOfType("docs", metaRow.documents || []);
      setAllArraysOfType("items", []);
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
        const groups=[];
        for(let start=0;start<chunkIds.length;start+=2)
          groups.push(chunkIds.slice(start,start+2));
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
      const cleanedOrFixed = applyFullStateToPage(metaRow.documents || [], allLoadedItems, authoritativeUsers, metaInfo.itemMaps || null);
      const finalDocs = getPrimaryArray("docs");
      const finalItems = getPrimaryArray("items");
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
        riskLoadPhase = "ready";
        if (typeof renderAll === "function") renderAll();
        await saveToLocalIDB({
          documents: finalDocs,
          items: finalItems,
          users: authoritativeUsers,
          itemMaps: metaInfo.itemMaps || null,
          updated_at: metaRow.updated_at
        });
        // V24: never overwrite server data automatically after reading it.
        if (cleanedOrFixed) setStatus("work","자료 정리 결과를 확인해 주세요.");
        setStatus("ok", `실시간 DB 연동 완료 (${finalItems.length.toLocaleString()}건)`);
      }
      return;
    }

    setAllArraysOfType("users", authoritativeUsers);
    lastKnownUsersSnapshot = authoritativeUsers.map((u) => Object.assign({}, u));
    hasCompletedInitialLoad = true;
    applySessionUserState(true);
    // V24: new rows may only be created through explicit authorized operations.
  }

  // =========================================================================
  // 13. 화면 전환 즉시 감지 + 전 구간 3ms 중복 제거 + 35건 무한 스크롤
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
        if (e.target.id === "hyDocLocalSearchInput") return;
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
      if (target.id === "hyDocLocalSearchInput" || target.id === "hyUserPinInput" || target.type === "password" || target.type === "file") return;

      const ph = target.getAttribute("placeholder") || "";
      if (ph.includes("작업명") || ph.includes("검색") || target.type === "search") {
        e.stopImmediatePropagation();
        if (!isComposing) triggerDebouncedInput(target, 200);
      }
    }, true);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") {
        if (e.target.id === "hyDocLocalSearchInput") return;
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

  let infiniteScrollObserver = null;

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

        const bar = document.getElementById("hySmartPaginationBar");
        if (
          bar &&
          bar.style.display !== "none" &&
          activeVirtualizedContainer &&
          activeVirtualizedContainer._hyAllCards &&
          (activeVirtualizedContainer._hyShownCount || 0) < activeVirtualizedContainer._hyAllCards.length
        ) {
          const rect = bar.getBoundingClientRect();
          if (rect.top <= window.innerHeight + 260) {
            appendNextBatch(activeVirtualizedContainer);
          }
        }
        scrollTicking = false;
      });
    }, { passive: true });
  }

  function releaseInternalMutatingLockLater() {
    setTimeout(() => {
      isInternalDomMutating = false;
    }, 50);
  }

  function appendNextBatch(container) {
    if (!container || !Array.isArray(container._hyAllCards)) return;
    const total = container._hyAllCards.length;
    const current = container._hyShownCount || 0;
    if (current >= total) return;

    isInternalDomMutating = true;
    try {
      const nextEnd = Math.min(current + RENDER_BATCH_SIZE, total);
      const frag = document.createDocumentFragment();
      for (let i = current; i < nextEnd; i++) {
        const card = container._hyAllCards[i];
        if (card) {
          card._hyManagedCard = true;
          enrichSingleCardElement(card, i + 1);
          frag.appendChild(card);
        }
      }
      container.appendChild(frag);
      container._hyShownCount = nextEnd;
      updatePaginationBarUI(container);
    } finally {
      releaseInternalMutatingLockLater();
    }
  }

  function showAllRemainingCards(container) {
    if (!container || !Array.isArray(container._hyAllCards)) return;
    const total = container._hyAllCards.length;
    const current = container._hyShownCount || 0;
    if (current >= total) return;

    isInternalDomMutating = true;
    try {
      const frag = document.createDocumentFragment();
      for (let i = current; i < total; i++) {
        const card = container._hyAllCards[i];
        if (card) {
          card._hyManagedCard = true;
          enrichSingleCardElement(card, i + 1);
          frag.appendChild(card);
        }
      }
      container.appendChild(frag);
      container._hyShownCount = total;
      updatePaginationBarUI(container);
    } finally {
      releaseInternalMutatingLockLater();
    }
  }

  function ensureMasterCardsIndexedForSubSearch(container) {
    if (!container || !Array.isArray(container._hyMasterCards) || container._hySearchIndexed) return;
    const cards = container._hyMasterCards;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (!c) continue;
      const t = c.textContent || "";
      if (!c._hyDocName) {
        const m = t.match(/원본\s+(.+?)\s+항목\s+\d+/);
        c._hyDocName = m && m[1] ? m[1].trim() : "기타 문서";
      }
      if (!c._hySearchText) {
        c._hySearchText = t.toLowerCase();
      }
    }
    container._hySearchIndexed = true;
  }

  function applyLocalSubFilterToContainer(container) {
    if (!container || !Array.isArray(container._hyMasterCards)) return;

    ensureMasterCardsIndexedForSubSearch(container);

    const kw = (currentSubFilterKeyword || "").trim().toLowerCase();
    const docFilter = currentSubFilterDocName || "ALL";

    const filtered = container._hyMasterCards.filter((card) => {
      if (!card) return false;
      if (docFilter !== "ALL" && card._hyDocName !== docFilter) return false;
      if (kw && !(card._hySearchText || "").includes(kw)) return false;
      return true;
    });

    isInternalDomMutating = true;
    try {
      container._hyAllCards = filtered;
      Array.from(container.children).forEach((ch) => {
        if (ch.id === "hySubSearchFilterBar" || ch.id === "hySmartPaginationBar") return;
        if ((ch.textContent || "").slice(0, 300).includes("전체 문서 보기")) return;
        ch.remove();
      });

      if (filtered.length === 0) {
        const emptyBox = document.createElement("div");
        emptyBox.hyIsEmptyNotice = true;
        emptyBox._hyManagedCard = true;
        emptyBox.style.cssText = "padding:36px 20px;text-align:center;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#475569;font-size:14px;font-weight:600;";
        emptyBox.innerHTML = `🔍 현재 선택한 문서 내에서 <b>'${sheDisplayText(currentSubFilterKeyword)}'</b> 검색어와 일치하는 항목이 없습니다.<br><span style="font-size:12px;color:#94a3b8;font-weight:400;">검색어를 지우거나 다른 키워드(작업명, 위험요인, 안전대책, 번호 등)로 검색해 보세요.</span>`;
        container.appendChild(emptyBox);
        container._hyShownCount = 0;
      } else {
        const firstCount = Math.min(RENDER_BATCH_SIZE, filtered.length);
        const frag = document.createDocumentFragment();
        for (let i = 0; i < firstCount; i++) {
          filtered[i]._hyManagedCard = true;
          enrichSingleCardElement(filtered[i], i + 1);
          frag.appendChild(filtered[i]);
        }
        container.appendChild(frag);
        container._hyShownCount = firstCount;
      }

      updateSubSearchFilterBarCounts(container);
      updatePaginationBarUI(container);
    } finally {
      releaseInternalMutatingLockLater();
    }
  }

  function updateSubSearchFilterBarCounts(container) {
    const countBadge = document.getElementById("hyDocLocalSearchCountBadge");
    const clearBtn = document.getElementById("hyDocLocalSearchClearBtn");
    if (!container || !Array.isArray(container._hyMasterCards)) return;

    const masterTotal = container._hyMasterCards.length;
    const filteredTotal = Array.isArray(container._hyAllCards) ? container._hyAllCards.length : masterTotal;

    if (clearBtn) {
      clearBtn.style.display = currentSubFilterKeyword.length > 0 ? "inline-flex" : "none";
    }
    if (countBadge) {
      if (currentSubFilterKeyword || currentSubFilterDocName !== "ALL") {
        countBadge.textContent = `상세 검색: ${filteredTotal.toLocaleString()}건 / 전체 ${masterTotal.toLocaleString()}건`;
      } else {
        countBadge.textContent = `전체 ${masterTotal.toLocaleString()}건`;
      }
    }
  }

  function buildOrUpdateSubSearchFilterBar(container) {
    if (!container || !Array.isArray(container._hyMasterCards) || container._hyMasterCards.length === 0) return;

    const totalMaster = container._hyMasterCards.length;
    const docCounts = new Map();

    if (totalMaster <= 350) {
      ensureMasterCardsIndexedForSubSearch(container);
      container._hyMasterCards.forEach((c) => {
        const dName = c._hyDocName || "기타 문서";
        docCounts.set(dName, (docCounts.get(dName) || 0) + 1);
      });
    } else {
      const firstCard = container._hyMasterCards[0];
      const firstTxt = firstCard ? (firstCard.textContent || "") : "";
      const m = firstTxt.match(/원본\s+(.+?)\s+항목\s+\d+/);
      const firstDocName = m && m[1] ? m[1].trim() : "선택 문서";
      docCounts.set(firstDocName, totalMaster);
    }

    const docEntries = Array.from(docCounts.entries());
    const isSingleDoc = docEntries.length === 1;
    const singleDocTitle = isSingleDoc ? docEntries[0][0] : "";

    let filterBar = document.getElementById("hySubSearchFilterBar");
    if (!filterBar) {
      filterBar = document.createElement("div");
      filterBar.id = "hySubSearchFilterBar";
    }

    const firstItemCard = Array.from(container.children).find((ch) => {
      if (ch.id === "hySubSearchFilterBar" || ch.id === "hySmartPaginationBar") return false;
      return !((ch.textContent || "").slice(0, 300).includes("전체 문서 보기"));
    });

    if (firstItemCard) {
      container.insertBefore(filterBar, firstItemCard);
    } else if (container.parentElement) {
      container.parentElement.insertBefore(filterBar, container);
    }

    const placeholderText = isSingleDoc
      ? `🔍 [${singleDocTitle}] 문서 내에서만 상세 검색 (작업명·위험요인·안전대책·원본번호 등)...`
      : `🔍 현재 검색 결과(${totalMaster.toLocaleString()}건) 내에서 추가 상세 검색...`;

    let chipsHtml = "";
    if (docEntries.length > 1) {
      chipsHtml = `
        <div class="hy-doc-chip-list">
          <span style="font-size:12px;font-weight:800;color:#334155;margin-right:4px;">📂 파일별 선택 보기:</span>
          <button type="button" class="hy-doc-filter-chip ${currentSubFilterDocName === "ALL" ? "active" : ""}" data-doc="ALL">
            전체 파일 (${totalMaster.toLocaleString()}건)
          </button>
          ${docEntries.map(([dName, cnt]) => `
            <button type="button" class="hy-doc-filter-chip ${currentSubFilterDocName === dName ? "active" : ""}" data-doc="${sheDisplayText(dName)}">
              📄 ${sheDisplayText(dName)} (${cnt.toLocaleString()}건)
            </button>
          `).join("")}
        </div>
      `;
    } else if (isSingleDoc) {
      chipsHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">
          <span style="font-size:12.5px;font-weight:800;color:#1e40af;">
            📂 [${sheDisplayText(singleDocTitle)}] 문서 전용 상세 검색창 <span style="font-weight:500;color:#64748b;font-size:11.5px;">(총 ${totalMaster.toLocaleString()}개 항목 중에서만 빠르게 찾아줍니다)</span>
          </span>
        </div>
      `;
    }

    filterBar.innerHTML = `
      ${chipsHtml}
      <div class="hy-local-search-row">
        <div class="hy-local-search-input-wrap">
          <span style="position:absolute;left:12px;font-size:14px;color:#64748b;pointer-events:none;">🔎</span>
          <input
            id="hyDocLocalSearchInput"
            type="text"
            placeholder="${sheDisplayText(placeholderText)}"
            value="${sheDisplayText(currentSubFilterKeyword)}"
            autocomplete="off"
          />
          <button id="hyDocLocalSearchClearBtn" type="button" title="검색어 지우기">✕</button>
        </div>
        <div id="hyDocLocalSearchCountBadge">전체 ${totalMaster.toLocaleString()}건</div>
      </div>
    `;

    filterBar.querySelectorAll(".hy-doc-filter-chip").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        currentSubFilterDocName = chip.getAttribute("data-doc") || "ALL";
        filterBar.querySelectorAll(".hy-doc-filter-chip").forEach((c) => {
          c.classList.toggle("active", (c.getAttribute("data-doc") || "ALL") === currentSubFilterDocName);
        });
        applyLocalSubFilterToContainer(container);
      });
    });

    const localInput = document.getElementById("hyDocLocalSearchInput");
    const clearBtn = document.getElementById("hyDocLocalSearchClearBtn");
    let localTimer = null;

    if (localInput) {
      localInput.addEventListener("input", (e) => {
        e.stopPropagation();
        clearTimeout(localTimer);
        localTimer = setTimeout(() => {
          currentSubFilterKeyword = localInput.value || "";
          applyLocalSubFilterToContainer(container);
        }, 150);
      });
      localInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.stopPropagation();
          e.preventDefault();
          clearTimeout(localTimer);
          currentSubFilterKeyword = localInput.value || "";
          applyLocalSubFilterToContainer(container);
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        currentSubFilterKeyword = "";
        if (localInput) {
          localInput.value = "";
          localInput.focus();
        }
        applyLocalSubFilterToContainer(container);
      });
    }

    updateSubSearchFilterBarCounts(container);
  }

  function updatePaginationBarUI(container) {
    const bar = document.getElementById("hySmartPaginationBar");
    if (!bar || !container || !Array.isArray(container._hyAllCards)) return;

    const total = container._hyAllCards.length;
    const shown = container._hyShownCount || 0;
    const remaining = Math.max(0, total - shown);
    const pct = total > 0 ? Math.round((shown / total) * 100) : 100;

    if (total <= RENDER_BATCH_SIZE && remaining <= 0) {
      bar.style.display = "none";
      if (infiniteScrollObserver) infiniteScrollObserver.disconnect();
      return;
    }

    bar.style.display = "flex";

    if (remaining <= 0) {
      bar.innerHTML = `<div style="font-size:13px;font-weight:700;color:#16a34a;">✅ 전체 ${total.toLocaleString()}건 항목을 모두 불러왔습니다.</div>`;
      if (infiniteScrollObserver) infiniteScrollObserver.disconnect();
      return;
    }

    const nextStep = Math.min(RENDER_BATCH_SIZE, remaining);
    const isMobile = window.innerWidth <= 768;

    bar.innerHTML = `
      <div style="width:100%;max-width:420px;display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;color:#334155;">
          <span>현재 <b>${shown.toLocaleString()}건</b> 표시 중 (전체 ${total.toLocaleString()}건)</span>
          <span style="color:#2563eb;">${pct}%</span>
        </div>
        <div style="width:100%;height:6px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
          <div style="width:${pct}%;height:100%;background:#2563eb;border-radius:999px;transition:width 0.2s ease;"></div>
        </div>
      </div>
      <button id="hySmartLoadMoreBtn" type="button">
        ⬇️ 다음 ${nextStep}건 더 보기 (남은 항목 ${remaining.toLocaleString()}건)
      </button>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;">
        <span style="font-size:11.5px;color:#64748b;">
          ${isMobile ? "💡 화면을 아래로 내리면 자동으로 이어집니다" : "💡 스크롤을 내리거나 버튼을 눌러 이어보세요"}
        </span>
        <button id="hySmartShowAllBtn" type="button">전체 ${total.toLocaleString()}건 한 번에 펼치기</button>
      </div>
    `;

    const loadBtn = document.getElementById("hySmartLoadMoreBtn");
    if (loadBtn) {
      loadBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        appendNextBatch(container);
      });
    }
    const allBtn = document.getElementById("hySmartShowAllBtn");
    if (allBtn) {
      allBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        showAllRemainingCards(container);
      });
    }

    if (infiniteScrollObserver) infiniteScrollObserver.disconnect();
    if ("IntersectionObserver" in window && loadBtn) {
      infiniteScrollObserver = new IntersectionObserver((entries) => {
        if (entries.some((ent) => ent.isIntersecting)) {
          appendNextBatch(container);
        }
      }, { rootMargin: "260px 0px" });
      infiniteScrollObserver.observe(loadBtn);
    }
  }

  function findActiveItemCardsContainer() {
    const detailLinks = Array.from(document.querySelectorAll("main span, main a, main button, main div")).filter((el) => {
      return el.children.length === 0 && (el.textContent || "").includes("원본 위치 및 상세보기");
    });

    if (detailLinks.length === 0) {
      if (
        activeVirtualizedContainer &&
        document.body.contains(activeVirtualizedContainer) &&
        Array.from(activeVirtualizedContainer.children).some((ch) => ch.hyIsEmptyNotice === true)
      ) {
        return activeVirtualizedContainer;
      }
      return null;
    }

    if (detailLinks.length >= 2) {
      const ancestors1 = new Set();
      let p1 = detailLinks[0].parentElement;
      while (p1 && p1.tagName !== "MAIN" && p1.tagName !== "BODY") {
        ancestors1.add(p1);
        p1 = p1.parentElement;
      }
      let p2 = detailLinks[1].parentElement;
      while (p2 && p2.tagName !== "MAIN" && p2.tagName !== "BODY") {
        if (ancestors1.has(p2)) {
          return p2;
        }
        p2 = p2.parentElement;
      }
    }

    let cur = detailLinks[0];
    let outerMostSingleCard = null;
    while (cur && cur.parentElement && cur.tagName !== "MAIN" && cur.tagName !== "BODY") {
      const txt = cur.textContent || "";
      if (txt.includes("원본 안전대책") && txt.includes("원본 위치 및 상세보기") && !txt.slice(0, 300).includes("전체 문서 보기")) {
        outerMostSingleCard = cur;
      } else if (txt.slice(0, 300).includes("전체 문서 보기")) {
        break;
      }
      cur = cur.parentElement;
    }
    return outerMostSingleCard ? outerMostSingleCard.parentElement : null;
  }

  function applySmartListVirtualization() {
    if (window.__sheManagedPagination) return;
    if (isInternalDomMutating) return;

    const listContainer = findActiveItemCardsContainer();
    if (!listContainer) {
      const oldBar = document.getElementById("hySmartPaginationBar");
      const oldFilterBar = document.getElementById("hySubSearchFilterBar");
      if (oldBar) oldBar.remove();
      if (oldFilterBar) oldFilterBar.remove();
      activeVirtualizedContainer = null;
      return;
    }

    const rawChildren = Array.from(listContainer.children);
    const itemCards = rawChildren.filter((c) => {
      if (c.id === "hySubSearchFilterBar" || c.id === "hySmartPaginationBar") return false;
      const t = c.textContent || "";
      if (t.slice(0, 300).includes("전체 문서 보기") && !t.includes("원본 안전대책")) return false;
      return (t.includes("원본 안전대책") && t.includes("원본 위치 및 상세보기")) || c.hyIsEmptyNotice === true;
    });

    if (itemCards.length === 0) return;

    const hasNewUnmanagedCards = itemCards.some((c) => !c._hyManagedCard);
    if (!hasNewUnmanagedCards && activeVirtualizedContainer === listContainer) {
      return;
    }

    isInternalDomMutating = true;
    try {
      currentSubFilterDocName = "ALL";
      currentSubFilterKeyword = "";

      const seenDomDupKeys = new Set();
      const uniqueCards = [];

      for (let i = 0; i < itemCards.length; i++) {
        const c = itemCards[i];
        if (c.hyIsEmptyNotice) continue;
        const dupKey = getFastCardDupKey(c);
        if (dupKey && seenDomDupKeys.has(dupKey)) {
          continue;
        }
        if (dupKey) seenDomDupKeys.add(dupKey);
        c._hyManagedCard = true;
        uniqueCards.push(c);
      }

      listContainer._hyMasterCards = uniqueCards;
      listContainer._hyAllCards = uniqueCards;
      listContainer._hySearchIndexed = false;
      const showCount = Math.min(RENDER_BATCH_SIZE, uniqueCards.length);
      listContainer._hyShownCount = showCount;
      activeVirtualizedContainer = listContainer;

      const headerCards = rawChildren.filter(
        (c) => !itemCards.includes(c) && c.id !== "hySubSearchFilterBar" && c.id !== "hySmartPaginationBar"
      );

      const frag = document.createDocumentFragment();
      headerCards.forEach((hc) => frag.appendChild(hc));

      for (let i = 0; i < showCount; i++) {
        const card = uniqueCards[i];
        card._hyManagedCard = true;
        enrichSingleCardElement(card, i + 1);
        frag.appendChild(card);
      }

      listContainer.innerHTML = "";
      listContainer.appendChild(frag);

      buildOrUpdateSubSearchFilterBar(listContainer);

      let bar = document.getElementById("hySmartPaginationBar");
      if (!bar) {
        bar = document.createElement("div");
        bar.id = "hySmartPaginationBar";
      }
      bar._targetContainer = listContainer;
      if (listContainer.parentElement) {
        listContainer.parentElement.insertBefore(bar, listContainer.nextSibling);
      }
      updatePaginationBarUI(listContainer);
    } finally {
      releaseInternalMutatingLockLater();
    }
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
      sanitizeAdminUsersList();
      purgeLegacySampleSixDocsImmediate();

      if (typeof renderAll === "function") {
        try { renderAll(); } catch (e) {}
      } else {
        try { if (typeof renderDocCards === "function") renderDocCards(); } catch (e) {}
        try { if (typeof renderDocuments === "function") renderDocuments(); } catch (e) {}
        try { if (typeof renderItemCards === "function") renderItemCards(); } catch (e) {}
      }
      try { if (typeof renderUserList === "function") renderUserList(); } catch (e) {}
      try { if (typeof updateCurrentUserHeader === "function") updateCurrentUserHeader(); } catch (e) {}

      enhanceGateModalWithTabsAndPin();
      purgeAllTestBypassButtons();
      injectDocDeleteButtons();
      injectRefreshUsersButton();
      injectBulkDeleteTestUsersButton();
      lockUserManagementRowsAndDropdowns();
      applySmartListVirtualization();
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
      if (isInternalDomMutating || isRefreshingUI || scheduled) return;
      // The new portal/settings trees have independent event handlers. Do not run the legacy risk enhancement scan for their internal updates.
      if(records.length&&records.every(r=>r.target instanceof Element&&r.target.closest("#shePortal,#sheSecureAdmin")))return;
      scheduled = true;
      const delay = Math.max(0, 120 - (performance.now() - lastRun));
      setTimeout(() => requestAnimationFrame(() => {
        scheduled = false;
        if (isInternalDomMutating || isRefreshingUI) return;
        lastRun = performance.now();
        setupExcelSerialNumberExtractor();
        enhanceGateModalWithTabsAndPin();
        purgeAllTestBypassButtons();
        injectDocDeleteButtons();
        injectRefreshUsersButton();
        injectBulkDeleteTestUsersButton();
        lockUserManagementRowsAndDropdowns();
        applySmartListVirtualization();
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
    detectDataVariables(true);
    purgeLegacySampleSixDocsImmediate();

    setupMobileWebAppMeta();
    setupExcelSerialNumberExtractor();
    setupScrollAndInfiniteLoader();
    setupSearchInputOptimization();
    createStatusBadge();
    sanitizeAdminUsersList();
    setupSecurityInterceptors();
    enhanceGateModalWithTabsAndPin();
    purgeAllTestBypassButtons();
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
    return getPrimaryArray("items").length;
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
    refreshUsers: refreshUsersFromServerNow,
    saveRiskData: saveAllDataToSupabase,
    saveUsersMaster: saveUsersMasterToSupabase,
    applyServerUsers: (users) => {
      setAllArraysOfType('users', users.map(u => ({...u})));
      lastKnownUsersSnapshot = users.map(u => ({...u}));
      lastUsersSig = computeUsersSig();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initModule);
  } else {
    initModule();
  }
})();

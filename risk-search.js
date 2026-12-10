// Pure result selection: no DOM, storage, or network access.
(() => {
'use strict';
const safeStr=s=>String(s==null?'':s);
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
  function select({riskItemsData,currentSearchQuery,safetyDetailQuery,currentCategory,selectedDocumentId,currentItemSortField,currentItemSortOrder}) {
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
    return {query,detailQuery,list,duplicatesHidden,primaryMatchCount};
  }
  window.EHSRiskSearch=Object.freeze({numberFrom,fieldsOf,select});
})();

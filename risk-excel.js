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


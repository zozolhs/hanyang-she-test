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

      // One '유해위험요인' title may cover two data columns: the cause (고소작업대) on the left and the
      // hazard (끼임) on the right. Without this the cause was read as the hazard.
      if (causeCol === -1 && headerRowIdx >= 0 && hazardCol >= 0) {
        const title = rows2D[headerRowIdx] || [];
        const filled = [];
        for (let c = hazardCol; c < headers.length && (c === hazardCol || !cleanHeaderToken(title[c])); c++) {
          let count = 0;
          for (let r = startRow; r < sampleEnd; r++) {
            const row = rows2D[r] || [], val = String(row[c] || '').trim();
            if (val && !/^[★☆\s]+$/.test(val) && cleanHeaderToken(row[hazardCol]) !== cleanHeaderToken(title[hazardCol])) count++;
          }
          if (count >= 3) filled.push({ c, count });
        }
        if (filled.length === 2 && filled[0].c === hazardCol &&
            Math.min(filled[0].count, filled[1].count) * 2 >= Math.max(filled[0].count, filled[1].count)) {
          causeCol = filled[0].c;
          hazardCol = filled[1].c;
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

// EHS sheet extraction boundary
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

      return joinPageSplitRows(extracted, rows2D, headerRowIdx, serialColumn);
    }

    // A long item cut by a page break continues under the repeated title row, without a number.
    // Put that text back into its own item so that the numbers stay those of the printed sheet.
    // Anything that does not meet every condition is kept as it is and reported for a person to check.
    function joinPageSplitRows(items, rows2D, headerRowIdx, serialColumn) {
      const report = { joined: [], review: [] };
      const done = list => { list.splitReport = report; return list; };
      if (serialColumn < 0 || !items.some(it => it.sourceSerialNo !== null)) return done(items);

      const titles = (rows2D[headerRowIdx] || []).map(cleanHeaderToken);
      const mustBeBlank = [];
      titles.forEach((t, c) => {
        if (['위험성결정', '잔여위험성', '개선후위험성', '조치자', '확인자', '담당자'].includes(t)) mustBeBlank.push(c);
      });
      const rowIndex = it => parseInt(it.rowNo, 10) - 1;
      const titleBetween = (from, to) => {
        for (let r = from + 1; r < to; r++) {
          if (cleanHeaderToken((rows2D[r] || [])[serialColumn]) === titles[serialColumn]) return true;
        }
        return false;
      };
      const bodyOf = it => it.excelSourceParts?.body ?? it.measureText;
      let vocabulary = null;
      const joinText = (head, tail) => {
        // Some sheets repeat the end of the previous page: keep it once.
        for (let n = Math.min(head.length, tail.length); n >= 10; n--) {
          if (head.endsWith(tail.slice(0, n))) return head + tail.slice(n);
        }
        // '원상' + '복구' is one word when the same file writes '원상복구' elsewhere.
        const a = head.match(/\S+$/)?.[0] || '', b = tail.match(/^\S+/)?.[0] || '';
        vocabulary ??= [...new Set(items.flatMap(it => it.measureText.split(/\s+/)))].join('\n');
        const oneWord = /[가-힣]$/.test(a) && /^[가-힣]/.test(b) &&
          (/^(에|에서|을|를|은|는|의|로|으로)$/.test(b) || vocabulary.includes(a + b));
        return head + (oneWord ? '' : ' ') + tail;
      };

      const result = [];
      let owner = null, lastRow = -1;
      for (const it of items) {
        const r = rowIndex(it);
        if (it.sourceSerialNo !== null) { result.push(it); owner = it; lastRow = r; continue; }
        const isTail = owner && mustBeBlank.length >= 2 &&
          mustBeBlank.every(c => !String((rows2D[r] || [])[c] ?? '').trim()) &&
          titleBetween(lastRow, r) &&
          ['taskTitle', 'causeObj', 'hazardText'].every(k => owner[k] === it[k]);
        if (!isTail) { result.push(it); owner = null; report.review.push(it.rowNo); continue; }
        const before = bodyOf(owner), body = joinText(before, bodyOf(it));
        owner.measureText = body + owner.measureText.slice(before.length);
        if (owner.excelSourceParts) owner.excelSourceParts = { ...owner.excelSourceParts, body };
        report.joined.push({ no: owner.sourceSerialNo, rowNo: it.rowNo });
        lastRow = r;
      }
      return done(result);
    }


window.EHSRiskExcelParserReady='20261228-join1';

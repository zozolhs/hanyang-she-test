/**
 * 한양 EHS 테마점검 — 구글시트 자동 연동
 * 이 시트의 실적 DB · 불합리 DB 내용을 1시간마다 EHS로 보냅니다. EHS의 값을 읽어 오지는 않습니다.
 *
 * 설치 (처음 한 번)
 *  1. 구글시트에서 확장 프로그램 > Apps Script를 열고, 원래 있던 내용을 지운 뒤 이 파일 전체를 붙여 넣고 저장합니다.
 *  2. 시트로 돌아가 새로고침하면 위쪽에 'EHS 연동' 메뉴가 생깁니다.
 *  3. EHS 연동 > 자동 연동 시작을 누르고 권한을 승인한 뒤, EHS 일일테마점검 화면의 '시트 연동'에서 만든 키를 붙여 넣습니다.
 *
 * 키는 셀이나 이 코드에 적지 마세요. 시트에 보이지 않는 사용자 속성에 저장됩니다.
 */
var EHS_URL = 'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-theme-sync';
var EHS_STATUS = 'EHS 연동 상태';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('EHS 연동')
    .addItem('자동 연동 시작 (1시간마다)', 'ehsStart')
    .addItem('지금 보내기', 'ehsSendNow')
    .addItem('자동 연동 중지', 'ehsStop')
    .addToUi();
}

function ehsStart() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.prompt('EHS 연동 키', 'EHS 일일테마점검 화면의 시트 연동에서 만든 키(ehs_로 시작)를 붙여 넣으세요.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var key = answer.getResponseText().trim();
  if (!/^ehs_[0-9a-f]{64}$/.test(key)) { ui.alert('키 형식이 맞지 않습니다. 전체를 복사했는지 확인하세요.'); return; }
  PropertiesService.getUserProperties().setProperty(ehsKeyName_(), key);
  ehsRemoveTriggers_();
  var result = ehsSend_();
  if (result.ok) ScriptApp.newTrigger('ehsHourly').timeBased().everyHours(1).create();
  ui.alert(result.ok ? '자동 연동을 시작했습니다. 1시간마다 보냅니다.\n\n' + result.text : '시작하지 못했습니다.\n\n' + result.text);
}

function ehsSendNow() { SpreadsheetApp.getUi().alert(ehsSend_().text); }

function ehsStop() {
  ehsRemoveTriggers_();
  PropertiesService.getUserProperties().deleteProperty(ehsKeyName_());
  SpreadsheetApp.getUi().alert('자동 연동을 중지했습니다. EHS에 이미 모인 자료는 그대로 있습니다.');
}

function ehsHourly() { ehsSend_(); }

function ehsKeyName_() { return 'EHS_KEY_' + SpreadsheetApp.getActiveSpreadsheet().getId(); }

function ehsRemoveTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'ehsHourly') ScriptApp.deleteTrigger(t); });
}

/** 관리번호 머리글이 있는 실적 · 불합리 시트만 골라, 마지막 입력 행까지 읽습니다. */
function ehsSheets_(book) {
  var zone = book.getSpreadsheetTimeZone(), out = [];
  book.getSheets().forEach(function (sheet) {
    if (sheet.getName() === EHS_STATUS || !sheet.getLastRow()) return;
    var rows = sheet.getDataRange().getValues(), head = -1, id = -1;
    for (var i = 0; i < Math.min(rows.length, 20) && head < 0; i++) {
      var names = rows[i].map(function (v) { return String(v).replace(/\(팀\)/g, '').replace(/\s/g, ''); });
      if (names.indexOf('관리번호') >= 0 && (names.indexOf('점검수') >= 0 || names.indexOf('조치상태') >= 0)) { head = i; id = names.indexOf('관리번호'); }
    }
    if (head < 0) return;
    // 자동 계산 칸 때문에 비어 보이는 아래쪽 행은 보내지 않습니다. 관리번호 옆 칸(일자)까지 비어야 빈 행입니다.
    var last = rows.length;
    while (last > head + 1 && String(rows[last - 1][id]).trim() === '' && String(rows[last - 1][id + 1]).trim() === '') last--;
    out.push({
      name: sheet.getName(),
      rows: rows.slice(0, last).map(function (r) {
        return r.map(function (v) { return v instanceof Date ? Utilities.formatDate(v, zone, 'yyyy-MM-dd') : v; });
      })
    });
  });
  return out;
}

function ehsSend_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, text: '다른 전송이 진행 중입니다. 잠시 뒤 다시 시도하세요.' };
  var book = SpreadsheetApp.getActiveSpreadsheet(), result;
  try {
    var key = PropertiesService.getUserProperties().getProperty(ehsKeyName_());
    if (!key) result = { ok: false, text: "연동 키가 없습니다. 'EHS 연동 > 자동 연동 시작'을 먼저 누르세요.", problems: [] };
    else {
      var response = UrlFetchApp.fetch(EHS_URL, {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
        headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify({ sheets: ehsSheets_(book) })
      });
      var body = {};
      try { body = JSON.parse(response.getContentText()); } catch (e) { body = {}; }
      if (response.getResponseCode() === 200) {
        var line = function (x) { return '추가 ' + x.added + ' · 변경 ' + x.changed + ' · 그대로 ' + x.same; };
        result = { ok: true, problems: body.problems || [], text: '실적: ' + line(body.checks) + '\n불합리: ' + line(body.issues)
          + ((body.problems || []).length ? '\n\n보내지 않은 행:\n' + body.problems.join('\n') : '') };
      } else result = { ok: false, problems: [], text: body.error || 'EHS에 보내지 못했습니다. (' + response.getResponseCode() + ')' };
    }
  } catch (e) {
    result = { ok: false, problems: [], text: 'EHS에 보내지 못했습니다. ' + (e && e.message ? e.message : '') };
  } finally {
    try { if (result) ehsStatus_(book, result); } finally { lock.releaseLock(); }
  }
  return result;
}

/** 자동 전송 결과는 화면에 뜨지 않으므로 별도 시트에 남깁니다. */
function ehsStatus_(book, result) {
  var sheet = book.getSheetByName(EHS_STATUS) || book.insertSheet(EHS_STATUS, book.getNumSheets());
  var rows = [['마지막 전송', Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm')], ['결과', result.ok ? (result.problems.length ? '일부 행 확인 필요' : '정상') : '실패'], ['내용', result.text.split('\n\n')[0]]]
    .concat(result.problems.map(function (p, i) { return [i ? '' : '보내지 않은 행', p]; }));
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 2).setNumberFormat('@').setValues(rows);
  sheet.setColumnWidth(1, 120).setColumnWidth(2, 620);
}

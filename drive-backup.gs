/**
 * 한양 EHS — 구글 드라이브 이중 백업
 * 매일 새벽 EHS의 모든 업무 기록과 첨부 파일 사본을 이 구글 계정의 드라이브에 저장합니다. EHS의 값을 바꾸지는 않습니다.
 *
 * 설치 (처음 한 번)
 *  1. 'EHS 백업 현황' 시트에서 확장 프로그램 > Apps Script를 열고, 원래 있던 내용을 지운 뒤 이 파일 전체를 붙여 넣고 저장합니다.
 *  2. 시트로 돌아가 새로고침하면 위쪽에 'EHS 백업' 메뉴가 생깁니다.
 *  3. EHS 백업 > 자동 백업 시작을 누르고 권한을 승인한 뒤, EHS 설정의 '구글 드라이브 백업'에서 만든 연결 키를 붙여 넣습니다.
 *
 * 저장 위치: 내 드라이브 > EHS 백업 (비공개) > 업무 기록 / 첨부 파일
 *  - 업무 기록: 매일 1개. 최근 30일치와 매월 첫 백업 12개월치를 남기고 나머지는 휴지통으로 보냅니다.
 *  - 첨부 파일: 새로 생긴 것만 더합니다. EHS에서 지운 파일은 1년 뒤 휴지통으로 보냅니다.
 *  - 모든 파일은 잠겨 있고, 연결을 만들 때 저장한 '복구 열쇠' 파일이 있어야 열립니다.
 *
 * 연결 키는 셀이나 이 코드에 적지 마세요. 시트에 보이지 않는 사용자 속성에 저장됩니다.
 */
var BK_URL = 'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-backup';
var BK_SHEET = '백업 현황', BK_DAYS = 30, BK_MONTHS = 12, BK_ZIP = 30 * 1024 * 1024, BK_LIMIT_MS = 4.5 * 60 * 1000;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('EHS 백업')
    .addItem('자동 백업 시작 (매일 새벽)', 'bkStart')
    .addItem('지금 백업하기', 'bkNow')
    .addItem('자동 백업 중지', 'bkStop')
    .addToUi();
}

function bkStart() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getUserProperties();
  var answer = ui.prompt('EHS 백업 연결 키', 'EHS 설정 > 구글 드라이브 백업에서 만든 연결 키(ehsb_로 시작)를 붙여 넣으세요.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var key = answer.getResponseText().trim();
  if (!/^ehsb_[0-9a-f]{64}$/.test(key)) { ui.alert('키 형식이 맞지 않습니다. 전체를 복사했는지 확인하세요.'); return; }
  props.setProperty('BK_KEY', key);
  props.setProperty('BK_BOOK', SpreadsheetApp.getActiveSpreadsheet().getId());
  bkRemove_('bkDaily'); bkRemove_('bkMore');
  var r = bkRun_();
  // 첫 백업이 실패해도 매일 실행은 켜 둡니다. 키가 틀렸을 때만 켜지 않습니다.
  if (r.code !== 401) ScriptApp.newTrigger('bkDaily').timeBased().everyDays(1).atHour(4).inTimezone('Asia/Seoul').create();
  ui.alert((r.ok ? '첫 백업을 저장했습니다. 매일 새벽 4~5시에 자동으로 저장합니다.' : r.code === 401 ? '시작하지 못했습니다.' : '첫 백업은 실패했지만 매일 새벽 4~5시에 다시 시도합니다.') + '\n\n' + r.text);
}
function bkNow() { SpreadsheetApp.getUi().alert(bkRun_().text); }
function bkStop() {
  var ui = SpreadsheetApp.getUi();
  bkRemove_('bkDaily'); bkRemove_('bkMore');
  PropertiesService.getUserProperties().deleteProperty('BK_KEY');
  ui.alert('자동 백업을 중지했습니다. 이미 저장한 파일은 드라이브에 그대로 있습니다.');
}
/** 매일 실행. 실패하면 1시간 간격으로 두 번 더 시도하고, 그래도 안 되면 메일로 알립니다. */
function bkDaily() {
  bkRemove_('bkRetry');
  var props = PropertiesService.getUserProperties();
  props.setProperty('BK_TRY', '1');
  bkAuto_();
}
function bkRetry() { bkRemove_('bkRetry'); bkAuto_(); }
function bkAuto_() {
  var props = PropertiesService.getUserProperties(), r = bkRun_(), n = Number(props.getProperty('BK_TRY') || 1);
  if (r.ok) return;
  if (r.code !== 401 && n < 3) {
    props.setProperty('BK_TRY', String(n + 1));
    ScriptApp.newTrigger('bkRetry').timeBased().after(60 * 60 * 1000).create();
    return;
  }
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[한양 EHS] 구글 드라이브 백업 실패',
    '오늘 백업을 저장하지 못했습니다.\n\n' + r.text + '\n\nEHS 백업 현황 시트에서 EHS 백업 > 지금 백업하기를 눌러 보세요.\n' + SpreadsheetApp.openById(props.getProperty('BK_BOOK')).getUrl());
}
/** 첨부 파일이 많아 한 번에 다 못 받았을 때 이어서 받습니다. */
function bkMore() { bkRemove_('bkMore'); bkRun_(true); }

function bkRemove_(name) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === name) ScriptApp.deleteTrigger(t); });
}

function bkCall_(body, binary) {
  var key = PropertiesService.getUserProperties().getProperty('BK_KEY'), last;
  if (!key) throw bkError_('연결 키가 없습니다. EHS 백업 > 자동 백업 시작을 눌러 주세요.', 401);
  for (var i = 0; i < 3; i++) {
    if (i) Utilities.sleep(i * 5000);
    try {
      var res = UrlFetchApp.fetch(BK_URL, { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify(body), muteHttpExceptions: true });
      var code = res.getResponseCode();
      if (code === 200) return binary ? res.getBlob() : JSON.parse(res.getContentText());
      var text = ''; try { text = JSON.parse(res.getContentText()).error || ''; } catch (e) { /* 본문이 없을 수 있음 */ }
      last = bkError_((text || '서버 응답 오류') + ' (' + code + ')', code);
      if (code < 500) throw last;
    } catch (e) { if (e.code && e.code < 500) throw e; last = e.code ? e : bkError_('서버에 연결하지 못했습니다. ' + e.message, 0); }
  }
  throw last;
}
function bkError_(text, code) { var e = new Error(text); e.code = code; return e; }

function bkFolder_(parent, name, prop) {
  var props = PropertiesService.getUserProperties(), id = props.getProperty(prop), f = null;
  if (id) try { f = DriveApp.getFolderById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; }
  if (!f) { f = parent.createFolder(name); props.setProperty(prop, f.getId()); }
  return f;
}
function bkPrivate_(f) { return f.getSharingAccess() === DriveApp.Access.PRIVATE && !f.getEditors().length && !f.getViewers().length; }

function bkRun_(filesOnly) {
  var lock = LockService.getUserLock(), t0 = Date.now(), now = new Date(), step = '시작';
  if (!lock.tryLock(1000)) return { ok: false, code: 409, text: '다른 백업이 진행 중입니다. 잠시 뒤 다시 확인하세요.' };
  try {
    bkRemove_('bkMore');
    var root = bkFolder_(DriveApp.getRootFolder(), 'EHS 백업 (비공개)', 'BK_ROOT');
    if (!bkPrivate_(root)) throw bkError_('백업 폴더가 다른 사람과 공유되어 있습니다. 공유를 끈 뒤 다시 실행하세요.', 400);
    var dbFolder = bkFolder_(root, '업무 기록', 'BK_DB'), fileFolder = bkFolder_(root, '첨부 파일', 'BK_FILES');
    step = '업무 기록 만들기';
    var s = bkCall_({ action: 'start' }), bytes = 0;
    if (!filesOnly) {
      step = '업무 기록 저장';
      bytes = bkSaveDb_(s, dbFolder, now);
    }
    step = '첨부 파일 저장';
    var f = bkSaveFiles_(s.files, fileFolder, t0, now);
    step = '오래된 백업 정리';
    var kept = bkPrune_(dbFolder, now);
    step = '결과 기록';
    if (!bytes) bytes = bkSize_(dbFolder);
    bkCall_({ action: 'finish', rows: s.rows, bytes: bytes, files: s.files.length, files_left: f.left, kept: kept });
    if (f.left) ScriptApp.newTrigger('bkMore').timeBased().after(2 * 60 * 1000).create();
    var text = (filesOnly ? '첨부 이어받기' : '업무 기록 ' + s.rows + '행 (' + (bytes / 1048576).toFixed(1) + 'MB)') + ', 첨부 ' + s.files.length + '개 중 새로 ' + f.added + '개' + (f.left ? ', 남은 ' + f.left + '개는 잠시 뒤 이어서 저장' : '') + ', 보관 중인 백업 ' + kept + '일치';
    bkLog_(now, '정상', text);
    return { ok: true, text: text };
  } catch (e) {
    var why = step + ' 단계: ' + e.message;
    try { bkCall_({ action: 'fail', error: why }); } catch (x) { /* 서버에 닿지 않는 실패일 수 있음 */ }
    try { bkLog_(now, '실패', why); } catch (x) { /* 메일과 화면으로 알림 */ }
    return { ok: false, code: e.code, text: why };
  } finally { lock.releaseLock(); }
}

/** 조각을 압축 파일로 묶어 저장합니다. 모두 저장된 뒤에야 정식 이름을 붙여, 중간에 끊긴 파일이 백업으로 세어지지 않습니다. */
function bkSaveDb_(s, folder, now) {
  var stamp = Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd_HHmm'), blobs = [], size = 0, total = 0, saved = [];
  var old = folder.getFiles();
  while (old.hasNext()) { var o = old.next(); if (o.getName().indexOf('저장중_') === 0) o.setTrashed(true); }
  function flush() {
    if (!blobs.length) return;
    var file = folder.createFile(Utilities.zip(blobs, '저장중_' + stamp + '_' + (saved.length + 1) + '.zip'));
    if (file.getSize() < size) throw bkError_('드라이브에 저장된 크기가 다릅니다.', 500);
    total += file.getSize(); saved.push(file); blobs = []; size = 0;
  }
  for (var p = 0; p <= s.parts; p++) {
    var b = bkCall_({ action: 'part', run: s.run, part: p }, true), n = b.getBytes().length;
    if (size + n > BK_ZIP) flush();
    blobs.push(b.setName('part-' + ('000' + p).slice(-4) + '.ehsb')); size += n;
  }
  flush();
  saved.forEach(function (f, i) { f.setName('EHS_업무기록_' + stamp + (saved.length > 1 ? '_' + (i + 1) + '-' + saved.length : '') + '.zip'); });
  return total;
}

function bkSaveFiles_(list, folder, t0, now) {
  var have = {}, want = {}, it = folder.getFiles(), added = 0, left = 0;
  while (it.hasNext()) { var f = it.next(); have[f.getName()] = f; }
  list.forEach(function (x) {
    var name = x.key + '.ehsb'; want[name] = true;
    if (have[name]) { if (have[name].getDescription()) have[name].setDescription(''); return; }
    if (Date.now() - t0 > BK_LIMIT_MS) { left++; return; }
    try { folder.createFile(bkCall_({ action: 'file', id: x.id }, true).setName(name)); added++; }
    catch (e) { if (e.code !== 404) throw e; /* 백업하는 사이 지워진 파일 */ }
  });
  // EHS에서 지운 첨부는 처음 확인한 날을 적어 두고 1년 뒤 휴지통으로 보냅니다.
  Object.keys(have).forEach(function (name) {
    if (want[name] || !/\.ehsb$/.test(name)) return;
    var m = /^EHS에서 삭제됨 (\d{4}-\d\d-\d\d)$/.exec(have[name].getDescription() || '');
    if (!m) have[name].setDescription('EHS에서 삭제됨 ' + Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd'));
    else if (now - new Date(m[1] + 'T00:00:00+09:00') > 365 * 86400000) have[name].setTrashed(true);
  });
  return { added: added, left: left };
}

/** 남길 날짜: 최근 30일, 최근 12개월의 달마다 첫 백업, 그리고 가장 최근 7개. */
function bkKeep_(days, now) {
  var keep = {}, month = {}, sorted = days.slice().sort(), at = function (d) { return new Date(d + 'T00:00:00+09:00').getTime(); };
  var first = new Date(now.getTime()); first.setMonth(first.getMonth() - BK_MONTHS);
  sorted.forEach(function (d, i) {
    var m = d.slice(0, 7);
    if (i >= sorted.length - 7 || now.getTime() - at(d) <= BK_DAYS * 86400000) keep[d] = true;
    if (!month[m]) { month[m] = true; if (at(d) >= first.getTime()) keep[d] = true; }
  });
  return keep;
}
function bkPrune_(folder, now) {
  var it = folder.getFiles(), all = [], days = {};
  while (it.hasNext()) { var f = it.next(), m = /^EHS_업무기록_(\d{4}-\d\d-\d\d)_\d{4}(_\d+-\d+)?\.zip$/.exec(f.getName()); if (m) { all.push([m[1], f]); days[m[1]] = true; } }
  var keep = bkKeep_(Object.keys(days), now);
  all.forEach(function (x) { if (!keep[x[0]]) x[1].setTrashed(true); });
  return Object.keys(keep).length;
}
function bkSize_(folder) {
  var it = folder.getFiles(), last = '', size = {};
  while (it.hasNext()) { var f = it.next(), m = /^EHS_업무기록_(\d{4}-\d\d-\d\d_\d{4})/.exec(f.getName()); if (m) { size[m[1]] = (size[m[1]] || 0) + f.getSize(); if (m[1] > last) last = m[1]; } }
  return size[last] || 0;
}
function bkLog_(now, state, text) {
  var book = SpreadsheetApp.openById(PropertiesService.getUserProperties().getProperty('BK_BOOK')), sh = book.getSheetByName(BK_SHEET) || book.insertSheet(BK_SHEET, 0);
  if (!sh.getLastRow()) { sh.appendRow(['실행 시각', '결과', '내용']); sh.setFrozenRows(1); sh.setColumnWidth(1, 150); sh.setColumnWidth(3, 620); }
  sh.insertRowAfter(1);
  sh.getRange(2, 1, 1, 3).setValues([[Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm'), state, text]]).setFontWeight('normal').setFontColor(state === '정상' ? '#1c2740' : '#b42318');
  if (sh.getLastRow() > 400) sh.deleteRows(401, sh.getLastRow() - 400);
}

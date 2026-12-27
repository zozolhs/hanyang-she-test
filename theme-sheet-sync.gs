/**
 * 한양 EHS 테마점검 — 구글시트 자동 연동
 * 이 시트의 실적 DB · 불합리 DB 내용을 설문을 제출할 때와 1시간마다 EHS로 보냅니다. EHS의 값을 읽어 오지는 않습니다.
 *
 * 설치 (처음 한 번)
 *  1. 구글시트에서 확장 프로그램 > Apps Script를 열고, 원래 있던 내용을 지운 뒤 이 파일 전체를 붙여 넣고 저장합니다.
 *  2. 시트로 돌아가 새로고침하면 위쪽에 'EHS 연동' 메뉴가 생깁니다.
 *  3. EHS 연동 > 자동 연동 시작을 누르고 권한을 승인한 뒤, EHS 일일테마점검 화면의 '시트 연동'에서 만든 키를 붙여 넣습니다.
 *
 * 설문 폼 (선택)
 *  EHS 연동 > 설문 폼 만들기를 누르면 구글 폼이 만들어지고, 제출한 내용이 실적 DB · 불합리 DB에 한 줄씩 들어갑니다.
 *  항목 표에서 불량이 있으면 '부적합 작성' 쪽에서 문항별로 내용을 적고, 불량 문항마다 불합리 DB에 한 건씩 들어갑니다.
 *  목록 · 점검항목 시트를 바꾼 뒤 한 번 더 누르면 같은 폼의 선택 목록과 항목 표를 새로 고칩니다. 링크는 그대로입니다.
 *
 * 설문 화면 (불량 문항만 부적합을 적는 화면)
 *  Apps Script에서 배포 > 새 배포 > 유형 '웹 앱', 실행 '나', 액세스 '모든 사용자'로 배포하고 나온 주소를 점검자에게 보냅니다.
 *  이 파일을 바꾸면 배포 > 배포 관리 > 수정(연필) > 버전 '새 버전' > 배포를 눌러야 주소는 그대로 두고 화면이 바뀝니다.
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
    .addSeparator()
    .addItem('설문 폼 만들기 / 선택 목록 새로고침', 'ehsMakeForm')
    .addToUi();
}

/** 폼 제출로 실행될 때는 열려 있는 시트가 없을 수 있어, 기억해 둔 시트를 엽니다. */
function ehsBook_() {
  var props = PropertiesService.getScriptProperties(), book = SpreadsheetApp.getActiveSpreadsheet();
  if (book) { if (props.getProperty('EHS_BOOK') !== book.getId()) props.setProperty('EHS_BOOK', book.getId()); return book; }
  var id = props.getProperty('EHS_BOOK');
  if (!id) throw Error('연결된 시트를 찾을 수 없습니다.');
  return SpreadsheetApp.openById(id);
}

function ehsStart() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.prompt('EHS 연동 키', 'EHS 일일테마점검 화면의 시트 연동에서 만든 키(ehs_로 시작)를 붙여 넣으세요.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var key = answer.getResponseText().trim();
  if (!/^ehs_[0-9a-f]{64}$/.test(key)) { ui.alert('키 형식이 맞지 않습니다. 전체를 복사했는지 확인하세요.'); return; }
  PropertiesService.getUserProperties().setProperty(ehsKeyName_(), key);
  ehsRemoveTriggers_('ehsHourly');
  try { ehsAdoptForm_(ehsBook_()); } catch (e) { /* 폼 문제는 아래 전송 결과에 함께 나옵니다. */ }
  var result = ehsSend_();
  if (result.ok) ScriptApp.newTrigger('ehsHourly').timeBased().everyHours(1).create();
  ui.alert(result.ok ? '자동 연동을 시작했습니다. 1시간마다 보냅니다.\n\n' + result.text : '시작하지 못했습니다.\n\n' + result.text);
}

function ehsSendNow() { var ui = SpreadsheetApp.getUi(); CacheService.getScriptCache().remove('EHS_LISTS'); ui.alert(ehsSend_().text); }

function ehsStop() {
  // 설문 화면(웹 앱)에서 불러도 여기서 멈추도록, 화면 확인을 맨 앞에 둡니다.
  var ui = SpreadsheetApp.getUi();
  ehsRemoveTriggers_('ehsHourly');
  PropertiesService.getUserProperties().deleteProperty(ehsKeyName_());
  ui.alert('자동 연동을 중지했습니다. EHS에 이미 모인 자료는 그대로 있습니다.');
}

function ehsHourly() { ehsSend_(); }

function ehsKeyName_() { return 'EHS_KEY_' + ehsBook_().getId(); }

function ehsRemoveTriggers_(name) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === name) ScriptApp.deleteTrigger(t); });
}

/** 머리글 행을 찾습니다. {row: 머리글 줄(0부터), names: 칸 이름, kind: 'check' 또는 'issue'} */
function ehsHead_(rows) {
  for (var i = 0; i < Math.min(rows.length, 20); i++) {
    var names = rows[i].map(function (v) { return String(v).replace(/\(팀\)/g, '').replace(/\s/g, ''); });
    if (names.indexOf('관리번호') < 0) continue;
    if (names.indexOf('점검수') >= 0) return { row: i, names: names, kind: 'check' };
    if (names.indexOf('조치상태') >= 0) return { row: i, names: names, kind: 'issue' };
  }
  return null;
}

/** 관리번호 머리글이 있는 실적 · 불합리 시트만 골라, 마지막 입력 행까지 읽습니다. */
function ehsSheets_(book) {
  var zone = book.getSpreadsheetTimeZone(), out = [];
  book.getSheets().forEach(function (sheet) {
    if (sheet.getName() === EHS_STATUS || !sheet.getLastRow()) return;
    var rows = sheet.getDataRange().getValues(), found = ehsHead_(rows);
    if (!found) return;
    var head = found.row, id = found.names.indexOf('관리번호');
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
  var book, result;
  try {
    book = ehsBook_();
    var late = '';
    try { ehsCollect_(book); } catch (e) { late = '설문 응답을 시트에 옮기지 못했습니다. ' + (e && e.message ? e.message : ''); }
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
    if (late) { result.problems = [late].concat(result.problems); result.text += '\n\n' + late; }
  } catch (e) {
    result = { ok: false, problems: [], text: 'EHS에 보내지 못했습니다. ' + (e && e.message ? e.message : '') };
  } finally {
    try { if (result && book) ehsStatus_(book, result); } finally { lock.releaseLock(); }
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

// ---------------------------------------------------------------- 설문 폼

function ehsFormName_() { return 'EHS_FORM_' + ehsBook_().getId(); }

/** 목록 시트의 구분 · 테마명 · 공종 · 조치상태 */
function ehsLists_(book) {
  var out = null;
  book.getSheets().forEach(function (sheet) {
    if (out || !sheet.getLastRow()) return;
    var rows = ehsRows_(sheet);
    for (var i = 0; i < Math.min(rows.length, 10); i++) {
      var names = rows[i].map(function (v) { return String(v).trim(); }), k = names.indexOf('구분'), t = names.indexOf('테마명'), g = names.indexOf('공종');
      if (k < 0 || t < 0 || g < 0 || names.indexOf('관리번호') >= 0) continue;
      out = { themes: [], trades: [], status: ['접수', '조치중', '종결'] };
      rows.slice(i + 1).forEach(function (r) {
        var theme = String(r[t]).trim(), trade = String(r[g]).trim();
        if (theme) { var label = '[' + (String(r[k]).trim() || '일일') + '] ' + theme; if (out.themes.indexOf(label) < 0) out.themes.push(label); }
        if (trade && out.trades.indexOf(trade) < 0) out.trades.push(trade);
      });
      break;
    }
  });
  return out && out.themes.length && out.trades.length ? out : null;
}

/** 폼 문항을 제목으로 찾습니다. 불합리 문항은 나온 순서대로 1~3번째입니다. */
function ehsItems_(form) {
  var by = {}, one = function (title, n) { var a = by[title] || []; if (a.length <= (n || 0)) throw Error("설문 폼에서 '" + title + "' 문항을 찾을 수 없습니다."); return a[n || 0]; };
  form.getItems().forEach(function (i) { var t = String(i.getTitle()).trim(); (by[t] = by[t] || []).push(i.getId()); });
  return { date: one('점검일'), theme: one('테마명'), trade: one('공종'), zone: one('점검구간'), team: by['점검팀'] ? one('점검팀') : null, inspector: one('점검자'), teams: one('점검한 팀 수'), found: one('불합리가 있었나요?'), bad: one('불합리가 나온 팀 수'),
    finds: [0, 1, 2].map(function (n) { return { content: one('불합리 내용', n), place: one('위치', n), org: one('적발소속', n), measure: one('조치사항', n), status: one('조치상태', n), manager: one('조치담당자', n) }; }),
    grids: Object.keys(by).reduce(function (o, t) { if (t.indexOf('점검 항목: ') === 0) o[t.slice(7)] = by[t][by[t].length - 1]; return o; }, {}) };
}

/** 점검자에게 보낸 링크(설문 링크 시트)의 폼과 스크립트가 보는 폼이 다르면, 보낸 링크의 폼으로 맞춥니다. */
function ehsAdoptForm_(book) {
  var props = PropertiesService.getUserProperties(), saved = JSON.parse(props.getProperty(ehsFormName_()) || 'null'), sheet = book.getSheetByName('설문 링크');
  var found = sheet && sheet.getLastRow() >= 2 ? /\/forms\/d\/([\w-]{20,})\/edit/.exec(String(sheet.getDataRange().getValues()[1][1])) : null, form = null;
  if (found && !(saved && saved.form === found[1])) {
    try { form = FormApp.openById(found[1]); } catch (e) { form = null; }
    if (form) { saved = { form: found[1], items: ehsItems_(form), last: 0, done: [] }; props.setProperty(ehsFormName_(), JSON.stringify(saved)); }
  }
  if (!saved) return;
  ehsWatchForm_(form || FormApp.openById(saved.form));
}

function ehsMakeForm() {
  var ui = SpreadsheetApp.getUi(), lock = LockService.getScriptLock(), text;
  // 메뉴를 두 번 누르면 폼이 두 개 생기고 링크와 연결이 어긋납니다.
  if (!lock.tryLock(1000)) { ui.alert('이미 진행 중입니다. 끝났다는 창이 뜰 때까지 기다려 주세요.'); return; }
  try { text = ehsMakeForm_(ui); } finally { lock.releaseLock(); }
  if (text) ui.alert(text);
}

function ehsMakeForm_(ui) {
  var book = ehsBook_(), props = PropertiesService.getUserProperties();
  var lists = ehsLists_(book), kinds = ehsSheets_(book).map(function (s) { return ehsHead_(s.rows).kind; });
  if (!lists || kinds.indexOf('check') < 0 || kinds.indexOf('issue') < 0) return '실적 DB · 불합리 DB · 목록 시트가 있어야 합니다. 테마점검_입력시트를 먼저 가져오세요.';
  try { ehsAdoptForm_(book); } catch (e) { /* 열 수 없는 폼은 아래에서 새로 만들지 묻습니다. */ }
  var saved = JSON.parse(props.getProperty(ehsFormName_()) || 'null'), form = null;
  if (saved) { try { form = FormApp.openById(saved.form); form.getItemById(saved.items.theme).asListItem().getId(); form.getItemById(saved.items.trade).asListItem().setChoiceValues(lists.trades); } catch (e) { form = null; } }
  if (form) { ehsGrids_(book, form, saved.items, lists.themes); props.setProperty(ehsFormName_(), JSON.stringify(saved)); ehsWatchForm_(form); ehsLinks_(book, form); return '폼의 테마명 · 공종 · 점검 항목을 새로 고쳤습니다. 링크는 그대로입니다.'; }
  if (saved && ui.alert('전에 만든 폼을 열 수 없습니다(삭제했거나 필수 문항을 지운 경우). 새로 만들까요?', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return '';

  form = FormApp.create('일일테마점검 입력');
  form.setDescription('제출하면 테마점검 시트에 자동으로 기록됩니다. 사진은 나중에 EHS 화면에서 넣습니다.').setConfirmationMessage('제출되었습니다. 감사합니다.');
  var items = { finds: [] }, id = function (item) { return item.getId(); };
  var count = ehsCount_();
  items.date = id(form.addDateItem().setTitle('점검일').setHelpText('비워 두면 제출한 날짜로 기록됩니다.'));
  items.theme = id(form.addListItem().setTitle('테마명').setChoiceValues(lists.themes).setRequired(true));
  items.trade = id(form.addListItem().setTitle('공종').setChoiceValues(lists.trades).setRequired(true));
  items.zone = id(form.addTextItem().setTitle('점검구간').setHelpText('예: 1F M39'));
  items.inspector = id(form.addTextItem().setTitle('점검자').setHelpText('여러 명이면 쉼표로 구분합니다.').setRequired(true));
  items.teams = id(form.addTextItem().setTitle('점검한 팀 수').setHelpText('한 팀이면 1').setValidation(count).setRequired(true));
  var ask = form.addMultipleChoiceItem().setTitle('불합리가 있었나요?').setRequired(true);
  items.found = id(ask);
  for (var n = 1; n <= 3; n++) {
    var page = form.addPageBreakItem().setTitle('불합리 ' + n), f = {};
    ask.setChoices([ask.createChoice('없음', FormApp.PageNavigationType.SUBMIT), ask.createChoice('있음', page)]);
    if (n === 1) items.bad = id(form.addTextItem().setTitle('불합리가 나온 팀 수').setHelpText('한 팀이면 1').setValidation(count).setRequired(true));
    f.content = id(form.addParagraphTextItem().setTitle('불합리 내용').setRequired(true));
    f.place = id(form.addTextItem().setTitle('위치').setHelpText('비워 두면 점검구간으로 기록됩니다.'));
    f.org = id(form.addTextItem().setTitle('적발소속'));
    f.measure = id(form.addParagraphTextItem().setTitle('조치사항'));
    f.status = id(form.addListItem().setTitle('조치상태').setChoiceValues(lists.status).setRequired(true));
    f.manager = id(form.addTextItem().setTitle('조치담당자'));
    items.finds.push(f);
    if (n < 3) ask = form.addMultipleChoiceItem().setTitle('불합리가 더 있나요?').setRequired(true);
  }
  ehsGrids_(book, form, items, lists.themes);
  // 새 폼은 게시하지 않은 상태로 만들어질 수 있습니다.
  if (typeof form.setPublished === 'function') form.setPublished(true);
  form.setAcceptingResponses(true);
  props.setProperty(ehsFormName_(), JSON.stringify({ form: form.getId(), items: items, last: Date.now(), done: [] }));
  ehsWatchForm_(form); ehsLinks_(book, form);
  return "설문 폼을 만들었습니다.\n\n'설문 링크' 시트의 작성 링크를 점검자에게 보내면 됩니다. 제출한 내용은 실적 DB · 불합리 DB에 들어간 뒤 바로 EHS로 전송됩니다.";
}

/** 점검항목 시트(테마명 · 점검 항목)를 {테마명: [항목]}으로 읽습니다. 시트가 없으면 비어 있습니다. */
function ehsPoints_(book) {
  var out = {};
  book.getSheets().forEach(function (sheet) {
    if (!sheet.getLastRow()) return;
    var rows = ehsRows_(sheet);
    for (var i = 0; i < Math.min(rows.length, 10); i++) {
      var names = rows[i].map(function (v) { return String(v).replace(/\s/g, ''); }), t = names.indexOf('테마명'), p = names.indexOf('점검항목');
      if (t < 0 || p < 0) continue;
      rows.slice(i + 1).forEach(function (r) { var k = String(r[t]).replace(/\s/g, ''), v = String(r[p]).replace(/\s+/g, ' ').trim(); if (k && v) (out[k] = out[k] || []).push(v); });
      return;
    }
  });
  return out;
}

/**
 * 테마를 고르면 그 테마의 항목 표가 나오게 합니다. 다시 불러도 같은 문항을 고쳐 쓰므로 링크와 이전 응답이 유지됩니다.
 * 순서: 기본 문항 | 테마별 항목 표와 불량 여부 ... | 점검 결과(불합리 여부) | 불합리 1~3 | 테마별 부적합 작성 ...
 * 항목 표가 없는 테마(주간)만 점검 결과와 불합리 1~3을 씁니다. 찾은 문항 번호는 items.grids와 items.bads에 적습니다.
 */
function ehsGrids_(book, form, items, themes) {
  var HEAD = '점검 항목: ', END = '점검 결과', points = ehsPoints_(book), type = FormApp.ItemType, pages = {}, grids = {}, end = null;
  form.getItems(type.PAGE_BREAK).forEach(function (i) { var t = i.getTitle(); if (t.indexOf(HEAD) === 0) pages[t.slice(HEAD.length)] = i.asPageBreakItem(); else if (t === END) end = i.asPageBreakItem(); });
  form.getItems(type.GRID).forEach(function (i) { var t = i.getTitle(); if (t.indexOf(HEAD) === 0) grids[t.slice(HEAD.length)] = i.asGridItem(); });
  var list = form.getItemById(items.theme).asListItem(), rowsOf = function (label) { return points[label.replace(/^\[.+?\] /, '').replace(/\s/g, '')]; };
  var used = themes.filter(function (l) { return /^\[일일\]/.test(l) && rowsOf(l); });
  if (!used.length && !end) { list.setChoiceValues(themes); items.grids = {}; items.bads = {}; return; }
  if (!end) end = form.addPageBreakItem().setTitle(END);
  used.forEach(function (label) {
    if (!pages[label]) pages[label] = form.addPageBreakItem().setTitle(HEAD + label);
    if (!grids[label]) grids[label] = form.addGridItem().setTitle(HEAD + label);
    grids[label].setHelpText('해당하지 않는 항목은 해당없음을 고르세요.').setRows(rowsOf(label)).setColumns(['양호', '불량', '해당없음']).setRequired(true);
  });
  var bads = ehsBadPages_(form, used, rowsOf), asks = {};
  form.getItems(type.MULTIPLE_CHOICE).forEach(function (i) { var t = i.getTitle(), at = t.indexOf(EHS_ASK); if (at > 0) asks[t.slice(0, at)] = i.asMultipleChoiceItem(); });
  used.forEach(function (label) {
    var ask = asks[label] || (asks[label] = form.addMultipleChoiceItem().setTitle(label + EHS_ASK));
    ask.setHelpText("'있음'을 고르면 다음 쪽에서 불량 문항별로 부적합 내용을 적습니다.").setRequired(true);
    ask.setChoices([ask.createChoice('없음', FormApp.PageNavigationType.SUBMIT), ask.createChoice('있음', form.getItemById(bads[label].page).asPageBreakItem())]);
    bads[label].ask = ask.getId();
  });
  // 자리 맞추기: 표와 점검 결과를 첫 불합리 쪽 앞으로 옮깁니다. 쓰지 않게 된 표도 남겨 두지만 그 쪽으로는 가지 않습니다.
  var order = [], all = Object.keys(pages).filter(function (l) { return grids[l]; });
  all.forEach(function (l) { order.push(pages[l].getId(), grids[l].getId()); if (asks[l]) order.push(asks[l].getId()); });
  order.push(end.getId(), items.found);
  var now = form.getItems().map(function (i) { return i.getId(); }), rest = now.filter(function (i) { return order.indexOf(i) < 0; }), cut = rest.indexOf(items.bad) - 1;
  var want = rest.slice(0, cut).concat(order, rest.slice(cut));
  want.forEach(function (i, at) { var from = now.indexOf(i); if (from !== at) { form.moveItem(from, at); now.splice(at, 0, now.splice(from, 1)[0]); } });
  // 쪽 나누기의 이동 설정은 바로 앞 쪽이 끝났을 때 갈 곳입니다.
  all.forEach(function (l) { pages[l].setGoToPage(end); });
  list.setChoices(themes.map(function (l) { return list.createChoice(l, used.indexOf(l) < 0 ? end : pages[l]); }));
  form.getItems(type.PAGE_BREAK).forEach(function (i) { if (i.getTitle() === '불합리 1') i.asPageBreakItem().setHelpText('한 건씩 적습니다.'); });
  ehsMarkColumn_(book);
  items.bads = bads; items.grids = {}; used.forEach(function (l) { items.grids[l] = grids[l].getId(); });
}

var EHS_ASK = ': 불량으로 고른 문항이 있나요?';

/**
 * 테마마다 '부적합 작성' 쪽을 폼 맨 뒤에 둡니다. 문항마다 내용 칸이 하나씩 있어, 적은 내용이 어느 문항의 것인지 바로 정해집니다.
 * 구글 폼은 표의 답에 따라 쪽을 바꿀 수 없으므로 표 아래의 '있음 · 없음'으로 이동합니다.
 */
function ehsBadPages_(form, used, rowsOf) {
  var HEAD = '부적합 작성: ', type = FormApp.ItemType, parts = {}, part = null, out = {};
  form.getItems().forEach(function (i) {
    var t = i.getTitle();
    if (i.getType() == type.PAGE_BREAK) { part = t.indexOf(HEAD) === 0 ? (parts[t.slice(HEAD.length)] = { page: i.asPageBreakItem(), boxes: [], by: {}, last: i.getId() }) : null; return; }
    if (!part) return;
    part.last = i.getId();
    if (i.getType() == type.PARAGRAPH_TEXT) part.boxes.push(i.asParagraphTextItem()); else part.by[t] = i;
  });
  used.forEach(function (label) {
    var rows = rowsOf(label), p = parts[label], ids = [], fresh = !p;
    if (!p) { var page = form.addPageBreakItem().setTitle(HEAD + label); p = { page: page, boxes: [], by: {}, last: page.getId() }; }
    // 바로 앞 쪽이 끝나면 다음 테마로 넘어가지 않고 제출합니다.
    p.page.setGoToPage(FormApp.PageNavigationType.SUBMIT).setHelpText("'불량'으로 고른 문항의 칸에만 적고, 나머지는 비워 두세요.");
    // 새 문항은 폼 맨 뒤에 생기므로, 이 쪽이 맨 뒤가 아니면 쪽 안으로 옮깁니다.
    var place = function (item, after) { if (fresh) return item; var to = form.getItemById(after).getIndex() + 1, from = item.getIndex(); if (from !== to) form.moveItem(from, to); return item; };
    var after = p.page.getId();
    rows.forEach(function (text, n) {
      var box = p.boxes[n];
      if (!box) { box = place(form.addParagraphTextItem(), after); if (p.last === after) p.last = box.getId(); }
      if (box.getTitle() !== text) box.setTitle(text).setHelpText('부적합 내용');
      after = box.getId(); ids.push(after);
    });
    // 문항이 줄어도 칸을 지우지 않습니다. 지우면 폼에 남은 이전 응답도 사라집니다.
    p.boxes.slice(rows.length).forEach(function (box) { box.setTitle('(쓰지 않는 칸)').setHelpText(''); });
    var extra = function (title, make) { var item = p.by[title]; if (!item) { item = place(make().setTitle(title), p.last); p.last = item.getId(); } return item; };
    var status = extra('불량 문항의 조치상태', function () { return form.addGridItem().setRows(rows).setColumns(['접수', '조치중', '종결']).setHelpText('불량 문항만 고르세요. 비워 두면 접수로 기록됩니다.'); });
    if (p.by['불량 문항의 조치상태']) status.asGridItem().setRows(rows);
    out[label] = { page: p.page.getId(), boxes: ids, status: status.getId(),
      measure: extra('불량 문항의 조치사항', function () { return form.addTextItem().setHelpText('여러 건이면 어느 문항의 조치인지 함께 적으세요.'); }).getId(),
      manager: extra('불량 문항의 조치담당자', function () { return form.addTextItem(); }).getId(),
      teams: extra('불량이 나온 팀 수', function () { return form.addTextItem().setHelpText('여러 팀을 점검했을 때만 적으세요. 비워 두면 1팀입니다.').setValidation(ehsCount_()); }).getId() };
  });
  return out;
}

function ehsCount_() { return FormApp.createTextValidation().setHelpText('1 이상의 숫자만 입력하세요.').requireTextMatchesPattern('^[1-9][0-9]{0,3}$').build(); }

/** 실적 DB 오른쪽 끝에 항목결과 칸이 없으면 만듭니다. ○ 양호, × 불량, - 해당없음 */
function ehsMarkColumn_(book) {
  book.getSheets().forEach(function (sheet) {
    if (!sheet.getLastRow()) return;
    var rows = sheet.getDataRange().getValues(), h = ehsHead_(rows);
    if (!h || h.kind !== 'check' || h.names.indexOf('항목결과') >= 0) return;
    var c = h.names.length; while (c > 0 && !h.names[c - 1]) c--;
    sheet.getRange(h.row + 1, c + 1).setValue('항목결과');
  });
}

function ehsWatchForm_(form) { ehsRemoveTriggers_('ehsFormSubmit'); ScriptApp.newTrigger('ehsFormSubmit').forForm(form).onFormSubmit().create(); }

function ehsLinks_(book, form) {
  var name = '설문 링크', sheet = book.getSheetByName(name) || book.insertSheet(name, book.getNumSheets());
  sheet.clearContents();
  sheet.getRange(1, 1, 3, 2).setValues([['작성 링크 (점검자에게 보내기)', form.getPublishedUrl()], ['편집 링크 (관리자용, 보내지 마세요)', form.getEditUrl()], ['안내', '작성 링크를 아는 사람은 누구나 제출할 수 있습니다.']]);
  sheet.setColumnWidth(1, 260).setColumnWidth(2, 620);
}

/** 폼을 제출할 때마다 실행됩니다. 여기서 놓친 응답은 1시간마다 보낼 때 다시 확인합니다. */
function ehsFormSubmit() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  var book;
  try { book = ehsBook_(); ehsCollect_(book); }
  catch (e) { if (book) ehsStatus_(book, { ok: false, problems: [], text: '설문 응답을 시트에 옮기지 못했습니다. ' + (e && e.message ? e.message : '') }); else throw e; }
  finally { lock.releaseLock(); }
  ehsSendSoon_();
}

/** 아직 옮기지 않은 응답을 시트에 적습니다. 잠금을 잡은 상태에서만 부릅니다. */
function ehsCollect_(book) {
  var props = PropertiesService.getUserProperties(), saved = JSON.parse(props.getProperty(ehsFormName_()) || 'null');
  if (!saved) return 0;
  var hour = 3600000, from = Math.max(0, saved.last - hour), zone = book.getSpreadsheetTimeZone();
  var list = FormApp.openById(saved.form).getResponses(new Date(from)).map(function (r) { return { at: r.getTimestamp().getTime(), r: r }; })
    .filter(function (x) { return x.at > from && saved.done.indexOf(x.at) < 0; }).sort(function (a, b) { return a.at - b.at; });
  var notes = list.length ? ehsNotes_(book) : [];
  list.forEach(function (x) {
    // 이미 시트에 있는 응답(같은 제출 시각)은 다시 적지 않습니다.
    var mark = '설문 ' + Utilities.formatDate(new Date(x.at), zone, 'yyyy-MM-dd HH:mm:ss');
    if (notes.indexOf(mark) < 0) ehsRecord_(book, x, saved.items, zone, mark);
    saved.last = Math.max(saved.last, x.at);
    saved.done = saved.done.concat(x.at).filter(function (t) { return t > saved.last - 2 * hour; });
    props.setProperty(ehsFormName_(), JSON.stringify(saved));
  });
  return list.length;
}

/** 실적 DB의 비고 */
function ehsNotes_(book) {
  var out = [];
  ehsSheets_(book).forEach(function (s) { var h = ehsHead_(s.rows), c = h.names.indexOf('비고'); if (h.kind === 'check' && c >= 0) s.rows.slice(h.row + 1).forEach(function (r) { out.push(String(r[c]).trim()); }); });
  return out;
}

/** 응답 하나를 실적 한 줄과 불합리 줄로 적습니다. */
function ehsRecord_(book, x, q, zone, mark) {
  var got = {}; x.r.getItemResponses().forEach(function (i) { got[i.getItem().getId()] = i.getResponse(); });
  var val = function (id) { return ehsText_(got[id]); };
  var day = val(q.date) || Utilities.formatDate(new Date(x.at), zone, 'yyyy-MM-dd'), theme = /^\[(.+?)\] ([\s\S]*)$/.exec(val(q.theme)) || ['', '일일', val(q.theme)];
  var teams = Number(val(q.teams)), any = val(q.found) === '있음', bad = any ? Number(val(q.bad)) : 0;
  // 항목 표: 줄 순서대로 양호 · 불량 · 해당없음. 불량이 있는데 불합리 '없음'이면 불량 1팀으로 적습니다.
  var grid = q.grids && got[q.grids[val(q.theme)]], signs = Array.isArray(grid) ? grid.map(function (v) { return v === '양호' ? '○' : v === '불량' ? '×' : '-'; }) : [], own = [];
  var page = !any && signs.length && q.bads && q.bads[val(q.theme)];
  if (page && got[page.ask] !== undefined) {
    // 불량 문항마다 불합리 한 건. 내용을 비워도 빠뜨리지 않고, 불량이 아닌 문항에 적은 내용과 조치상태는 쓰지 않습니다.
    var names = x.r.getItemResponses().filter(function (i) { return i.getItem().getId() === q.grids[val(q.theme)]; })[0].getItem().asGridItem().getRows(), states = got[page.status] || [];
    signs.forEach(function (sign, n) {
      if (sign !== '×') return;
      own.push({ content: val(page.boxes[n]) || '내용 미입력: ' + ehsText_(names[n]), place: '', org: '', measure: val(page.measure), status: ehsText_(states[n]) || '접수', manager: val(page.manager) });
    });
    if (own.length) bad = Number(val(page.teams)) || 1;
  }
  var marks = signs.join('');
  var wrong = marks.split('').map(function (m, i) { return m === '×' ? i + 1 : 0; }).filter(Number);
  if (wrong.length && !bad) bad = 1;
  var finds = any ? q.finds.map(function (f) { var o = {}; Object.keys(f).forEach(function (k) { o[k] = val(f[k]); }); return o; }).filter(function (o) { return o.content; }) : own;
  ehsWrite_(book, zone, mark, { day: day, kind: theme[1], theme: theme[2], trade: val(q.trade), zone: val(q.zone), team: val(q.team), inspector: val(q.inspector), teams: teams, bad: bad, marks: marks, finds: finds });
}

/** 점검 하나를 실적 한 줄과 불합리 줄로 적고 관리번호를 돌려줍니다. 폼과 설문 화면이 같이 씁니다. */
function ehsWrite_(book, zone, mark, w) {
  var date = Utilities.parseDate(w.day, zone, 'yyyy-MM-dd'), wrong = w.marks.split('').map(function (m, i) { return m === '×' ? i + 1 : 0; }).filter(Number);
  var no = ehsAdd_(book, 'check', w.day, [{ '일자': date, '구분': w.kind, '테마명': w.theme, '공종': w.trade, '점검구간': w.zone, '점검팀': w.team || '', '점검자': w.inspector,
    '점검수': w.teams, '양호': w.bad > w.teams ? '' : w.teams - w.bad, '불량': w.bad, '불합리요약': (w.finds.map(function (o) { return o.content; }).join(' / ') || (wrong.length ? '불량 항목: ' + wrong.join(', ') + '번째 줄' : '')).slice(0, 1000), '비고': mark, '항목결과': w.marks }])[0];
  ehsAdd_(book, 'issue', w.day, w.finds.map(function (o) {
    return { '일시': date, '구분': w.kind, '테마명': w.theme, '공종': w.trade, '위치': o.place || w.zone, '적발자': w.inspector, '적발소속': o.org,
      '내용': o.content, '조치사항': o.measure, '조치상태': o.status, '조치담당자': o.manager, '불량팀': o.team || '', '비고': '실적 ' + no };
  }));
  return no;
}

/** 줄바꿈을 없애고, 수식으로 읽히지 않게 앞의 = 와 + 를 뺍니다. */
function ehsText_(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').replace(/^[\s=+]+/, '').trim().slice(0, 1000); }

/** 한 번의 제출을 처리하는 동안 같은 시트를 여러 번 읽지 않게 합니다. 그 밖에는 늘 새로 읽습니다. */
var EHS_SEEN = null;
function ehsRows_(sheet) {
  var name = sheet.getName();
  if (EHS_SEEN && EHS_SEEN[name]) return EHS_SEEN[name];
  var rows = sheet.getLastRow() ? sheet.getDataRange().getValues() : [];
  if (EHS_SEEN) EHS_SEEN[name] = rows;
  return rows;
}

/** 불합리 DB에 '불량팀' 칸이 없으면 머리글 맨 끝에 하나 만듭니다. 이미 있는 칸은 옮기지 않습니다. */
function ehsCrewColumn_(sheet, head) {
  var c = head.names.length;
  while (c > 0 && !head.names[c - 1]) c--;
  if (c + 1 > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
  var cell = sheet.getRange(head.row + 1, c + 1);
  sheet.getRange(head.row + 1, c).copyTo(cell, { formatOnly: true });
  cell.setValue('불량팀');
  head.names[c] = '불량팀';
}

/** '홍길동팀, 임꺽정팀'을 팀 이름으로 나눕니다. '홍길동팀' · '홍길동 팀' · '홍길동'은 한 팀입니다. */
function ehsCrews_(v) {
  var seen = {};
  return ehsText_(v).split(/[,，、\/]+/).map(function (t) { return t.trim(); }).filter(function (t) { var k = '#' + t.replace(/\s/g, '').replace(/팀$/, ''); if (k === '#' || seen[k]) return false; return seen[k] = true; });
}

/** 다음 빈 행부터 여러 줄을 한꺼번에 적고 관리번호들을 돌려줍니다. 자동 계산 칸은 건드리지 않습니다. */
function ehsAdd_(book, kind, day, list) {
  if (!list.length) return [];
  var sheet = null, rows, head;
  // 이름이 맞는 시트부터 봅니다. 보통 한 장만 읽고 끝납니다.
  var first = book.getSheetByName(kind === 'check' ? '실적 DB' : '불합리 DB');
  (first ? [first] : []).concat(book.getSheets()).forEach(function (s) { if (sheet) return; var r = ehsRows_(s), h = r.length ? ehsHead_(r) : null; if (h && h.kind === kind) { sheet = s; rows = r; head = h; } });
  if (!sheet) throw Error((kind === 'check' ? '실적 DB' : '불합리 DB') + ' 시트를 찾을 수 없습니다.');
  if ('불량팀' in list[0] && head.names.indexOf('불량팀') < 0) ehsCrewColumn_(sheet, head);
  var id = head.names.indexOf('관리번호'), last = rows.length;
  while (last > head.row + 1 && String(rows[last - 1][id]).trim() === '' && String(rows[last - 1][id + 1]).trim() === '') last--;
  // 지운 행의 번호를 다시 쓰면 EHS의 이전 자료를 덮어쓰므로, 쓴 번호 중 가장 큰 값을 기억합니다.
  var props = PropertiesService.getUserProperties(), prefix = '테마-' + day.slice(0, 7).replace('-', '') + '-', mark = 'EHS_NO_' + book.getId() + '_' + kind + '_' + prefix;
  var top = rows.reduce(function (m, r) { var t = String(r[id]).trim(), n = t.indexOf(prefix) === 0 ? Number(t.slice(prefix.length)) : 0; return n > m ? n : m; }, Number(props.getProperty(mark) || 0));
  var nos = list.map(function (v, i) { var n = String(top + i + 1), no = prefix + ('00' + n).slice(-Math.max(3, n.length)); v['관리번호'] = no; return no; }), row = last + 1;
  props.setProperty(mark, String(top + list.length));
  for (var need = last + list.length - sheet.getMaxRows(); need > 0; need--) sheet.insertRowAfter(sheet.getMaxRows());
  if (last > head.row + 1) sheet.getRange(last, 1, 1, head.names.length).getFormulasR1C1()[0].forEach(function (f, c) { if (f && !(head.names[c] in list[0])) sheet.getRange(row, c + 1, list.length, 1).setFormulaR1C1(f); });
  // 이어진 칸끼리 묶어 한 번에 적습니다. 칸마다 따로 적으면 제출이 느려집니다.
  for (var c = 0; c < head.names.length; c++) {
    if (!(head.names[c] in list[0])) continue;
    var end = c; while (end + 1 < head.names.length && head.names[end + 1] in list[0]) end++;
    var cells = list.map(function (v) { return head.names.slice(c, end + 1).map(function (name) { return v[name]; }); });
    sheet.getRange(row, c + 1, list.length, end - c + 1).setNumberFormats(cells.map(function (line) { return line.map(function (v) { return v instanceof Date ? 'yyyy-mm-dd' : typeof v === 'number' ? '0' : '@'; }); })).setValues(cells);
    c = end;
  }
  return nos;
}

// ---------------------------------------------------------------- 설문 화면 (웹 앱)

/** 배포한 주소를 열면 나오는 화면. 시트의 목록 · 점검항목을 그대로 씁니다. */
function doGet() {
  var data = JSON.stringify(ehsSurveyQuick_()).replace(/[<\u2028\u2029]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
  return HtmlService.createHtmlOutput(EHS_PAGE.replace('/*DATA*/null', function () { return data; })).setTitle('일일테마점검').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function ehsToday_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); }

/** 테마 · 공종 · 점검항목은 10분 동안 기억해, 화면을 열 때마다 시트를 다시 읽지 않습니다. '지금 보내기'를 누르면 바로 새로 읽습니다. */
function ehsSurveyQuick_() {
  var cache = CacheService.getScriptCache(), kept = cache.get('EHS_LISTS'), data;
  if (kept) data = JSON.parse(kept);
  else {
    var alone = !EHS_SEEN;
    if (alone) EHS_SEEN = {};
    try { data = ehsSurveyData_(ehsBook_()); } finally { if (alone) EHS_SEEN = null; }
    try { cache.put('EHS_LISTS', JSON.stringify(data), 600); } catch (e) { /* 너무 길면 기억하지 않고 매번 읽습니다. */ }
  }
  data.today = ehsToday_();
  return data;
}

function ehsSurveyData_(book) {
  var lists = ehsLists_(book), points = ehsPoints_(book), out = {};
  if (!lists) throw Error('목록 시트를 찾을 수 없습니다.');
  lists.themes.forEach(function (l) { var p = points[l.replace(/^\[.+?\] /, '').replace(/\s/g, '')]; if (p) out[l] = p; });
  return { themes: lists.themes, trades: lists.trades, status: lists.status, points: out, today: ehsToday_() };
}

/** 설문 화면의 제출. 주소를 아는 누구나 부를 수 있으므로 화면에서 확인한 것도 모두 다시 확인합니다. */
function ehsSurveySave(d) {
  EHS_SEEN = {};
  try { return ehsSurveyWrite_(d); } finally { EHS_SEEN = null; }
}

/** 화면이 완료를 보여준 뒤 부릅니다. 방금 제출한 번호표가 있어야 하고, 제출 하나에 한 번만 보냅니다. */
function ehsSurveySend(id) {
  var cache = CacheService.getScriptCache(), name = 'EHS_S_' + id;
  if (!/^[\w-]{8,60}$/.test(String(id)) || !cache.get(name) || cache.get(name + '_sent')) return false;
  cache.put(name + '_sent', '1', 21600);
  return ehsSendSoon_();
}

/** 제출 직후 EHS로 보냅니다. 실패해도 제출은 시트에 남아 있고, 1시간마다 보낼 때 다시 보냅니다. */
function ehsSendSoon_() {
  try { return !!PropertiesService.getUserProperties().getProperty(ehsKeyName_()) && ehsSend_().ok; } catch (e) { return false; }
}

function ehsSurveyWrite_(d) {
  var lock = LockService.getScriptLock(), no = function (t) { return { ok: false, error: t }; };
  if (!d || typeof d !== 'object' || !/^[\w-]{8,60}$/.test(String(d.id))) return no('제출 내용을 읽을 수 없습니다. 화면을 새로고침하세요.');
  if (!lock.tryLock(30000)) return no('다른 제출을 처리하는 중입니다. 잠시 뒤 다시 눌러 주세요.');
  try {
    // 응답이 끊겨 다시 누른 경우: 처음에 적은 관리번호를 돌려주고 또 적지 않습니다.
    var cache = CacheService.getScriptCache(), before = cache.get('EHS_S_' + d.id);
    if (before) return { ok: true, no: before };
    var book = ehsBook_(), now = ehsSurveyQuick_(), text = function (v, max) { return ehsText_(v).slice(0, max); }, count = function (v) { return /^[1-9][0-9]{0,3}$/.test(String(v)) ? Number(v) : 0; };
    var label = String(d.theme), day = String(d.day), marks = String(d.marks || ''), points = now.points[label] || [], teams = count(d.teams), theme = /^\[(.+?)\] ([\s\S]*)$/.exec(label);
    if (now.themes.indexOf(label) < 0 || !theme || now.trades.indexOf(d.trade) < 0) return no('테마명과 공종을 다시 고르세요.');
    if (!/^20[2-9]\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day) || day > now.today) return no('점검일을 확인하세요.');
    if (!teams || !text(d.inspector, 60)) return no('점검자 · 점검한 팀 수를 확인하세요.');
    if (marks.length !== points.length || !/^[○×-]*$/.test(marks)) return no('점검 항목이 바뀌었습니다. 화면을 새로고침한 뒤 다시 작성하세요.');
    var wrong = marks.split('×').length - 1, finds = Array.isArray(d.finds) ? d.finds : [];
    if (finds.length > 40 || (points.length && finds.length !== wrong)) return no('불량 문항과 부적합 내용의 수가 다릅니다.');
    finds = finds.map(function (f) { f = f || {}; return { team: ehsCrews_(f.team).join(', ').slice(0, 200), content: text(f.content, 1000), measure: text(f.measure, 1000), status: now.status.indexOf(f.status) < 0 ? now.status[0] : f.status, place: text(f.place, 200), manager: text(f.manager, 60), org: text(d.org, 60) }; });
    if (finds.some(function (f) { return !f.content; })) return no('부적합 내용을 입력하세요.');
    if (finds.some(function (f) { return !f.team; })) return no('불량팀을 입력하세요. 칸이 보이지 않으면 화면을 새로고침하세요.');
    // 불량팀 이름을 세어 불량(팀) 수를 정합니다.
    var bad = ehsCrews_(finds.map(function (f) { return f.team; }).join(',')).length;
    if (bad > teams) return no('불량팀이 점검한 팀 수보다 많습니다. 팀 이름을 똑같이 적었는지 확인하세요.');
    var zone = book.getSpreadsheetTimeZone(), made = ehsWrite_(book, zone, '설문화면 ' + Utilities.formatDate(new Date(), zone, 'yyyy-MM-dd HH:mm:ss'),
      { day: day, kind: theme[1], theme: theme[2], trade: d.trade, zone: text(d.zone, 200), inspector: text(d.inspector, 60), teams: teams, bad: bad, marks: marks, finds: finds });
    // 잠금을 풀기 전에 시트에 반영해, 다음 제출이 같은 줄에 적지 않게 합니다.
    SpreadsheetApp.flush();
    cache.put('EHS_S_' + d.id, made, 21600);
    return { ok: true, no: made };
  } catch (e) { return no('시트에 적지 못했습니다. ' + (e && e.message ? e.message : '')); }
  finally { lock.releaseLock(); }
}

var EHS_PAGE = String.raw`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><base target="_top"><style>
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:#eef3fa;color:#1c2740;font:16px/1.5 system-ui,-apple-system,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:680px;margin:0 auto;padding:16px 14px 40px}header{background:#16286e;color:#fff;border-radius:10px;padding:16px 18px;margin-bottom:12px}h1{margin:0;font-size:21px}header p{margin:4px 0 0;font-size:14px;color:#d5def5}
.card{background:#fff;border:1px solid #d7e2ee;border-radius:10px;padding:14px 16px;margin-bottom:10px}.card.miss{border-color:#b42318;box-shadow:0 0 0 1px #b42318}.card h2{margin:0 0 10px;font-size:16px;line-height:1.45}
label.f{display:block;margin-bottom:14px;font-weight:700;font-size:15px}label.f:last-child{margin-bottom:0}label.f small{font-weight:400;color:#526d8a}b.r{color:#b42318}
input,select,textarea{display:block;width:100%;margin-top:5px;padding:10px 11px;min-height:46px;border:1px solid #b9c7d8;border-radius:7px;background:#fff;color:inherit;font:inherit}textarea{min-height:76px;resize:vertical}
:is(input,select,textarea,button):focus-visible,.seg input:focus-visible+span{outline:3px solid #7fb0f5;outline-offset:1px}
.seg{display:flex;gap:6px;border:0;margin:0;padding:0}.seg label{flex:1;position:relative}.seg input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;min-height:0;cursor:pointer}.seg span{display:grid;place-items:center;min-height:46px;border:1px solid #b9c7d8;border-radius:7px;font-weight:700;font-size:15px;color:#40546e}
.seg input:checked+span{background:#16286e;border-color:#16286e;color:#fff}.seg input[value="×"]:checked+span{background:#b42318;border-color:#b42318}.seg input[value="-"]:checked+span{background:#5b6b80;border-color:#5b6b80}.cap{font-weight:700;font-size:15px;margin:14px 0 5px}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chips:not(:empty){margin:-6px 0 14px}.chips button{min-height:38px;padding:0 12px;font-size:14px}.bar{display:flex;gap:8px;margin-top:16px}button{min-height:50px;padding:0 20px;border:1px solid #b9c7d8;border-radius:8px;background:#fff;color:#16286e;font:inherit;font-weight:700;cursor:pointer}button.go{flex:1;background:#16286e;border-color:#16286e;color:#fff}button:disabled{opacity:.55;cursor:default}
#msg{background:#fdeceb;color:#8f1c13;border-radius:8px;padding:11px 14px;margin-bottom:10px;font-weight:700}.card .x{float:right;min-height:36px;padding:0 12px;font-size:14px;color:#b42318}#done{text-align:center;padding:36px 16px}#done strong{display:block;font-size:20px;margin-bottom:6px}
</style></head><body><main><header><h1>일일테마점검</h1><p id="step" aria-live="polite"></p></header><div id="msg" role="alert" hidden></div>
<section id="p1"><div class="card">
<label class="f">점검일 <b class="r">*</b><input id="day" type="date"></label><label class="f">테마명 <b class="r">*</b><select id="theme"></select></label><label class="f">공종 <b class="r">*</b><select id="trade"></select></label>
<label class="f">점검구간 <small>예: 1F M39</small><input id="zone" maxlength="200"></label>
<label class="f">점검자 <b class="r">*</b> <small>여러 명이면 쉼표로 구분</small><input id="inspector" maxlength="60"></label><label class="f">점검자 소속<input id="org" maxlength="60"></label><label class="f">점검한 팀 수 <b class="r">*</b> <small>점검을 받은 팀의 수</small><input id="teams" inputmode="numeric" maxlength="4" value="1"></label></div></section>
<section id="p2" hidden></section><section id="p3" hidden></section><div id="done" class="card" hidden><strong>제출되었습니다</strong><span id="doneText"></span></div>
<div class="bar"><button id="back" type="button">이전</button><button id="next" type="button" class="go">다음</button></div></main>
<script>(function(){"use strict";
var D=/*DATA*/null;
var $=function(i){return document.getElementById(i);},el=function(t,x,c){var n=document.createElement(t);if(x!==undefined)n.textContent=x;if(c)n.className=c;return n;};
var step=1,busy=false,marks=[],wrote=[],free=[],any="",crew="",req="",points=[],shown="";
var SIGN=[["○","양호"],["×","불량"],["-","해당없음"]];
function id(){return (window.crypto&&crypto.randomUUID)?crypto.randomUUID():"r"+Date.now()+Math.random().toString(36).slice(2);}
function pick(sel,list,name){sel.replaceChildren(new Option("선택하세요",""));list.forEach(function(x){sel.add(new Option(name?name(x):x,x));});}
/* 목록 시트의 일일 테마는 위에서부터 월~금입니다. 보이는 글자에만 요일을 붙이고, 보내는 값은 그대로입니다. */
function dayName(x){var i=D.themes.filter(function(t){return t.indexOf("[일일] ")===0;}).indexOf(x);return i>=0&&i<5?"월화수목금".charAt(i)+"요일 · "+x:x;}
function say(t,at){$("msg").textContent=t||"";$("msg").hidden=!t;if(t)(at||$("msg")).scrollIntoView({block:"center"});return false;}
function seg(name,list,value,change,label){var box=el("div",undefined,"seg");box.setAttribute("role","radiogroup");box.setAttribute("aria-label",label);list.forEach(function(o){var l=el("label"),i=el("input");i.type="radio";i.name=name;i.value=o[0];i.checked=o[0]===value;i.onchange=function(){change(o[0]);};l.append(i,el("span",o[1]));box.append(l);});return box;}
function field(o,k,label,need,max,area){var l=el("label",label+" ","f"),i=el(area?"textarea":"input");if(need)l.append(el("b","*","r"));i.maxLength=max;i.value=o[k]||"";i.dataset.k=k;i.oninput=function(){o[k]=i.value;};l.append(i);return l;}
function blank(){return {content:"",measure:"",status:D.status[0],place:"",manager:"",team:""};}
function crews(v){var seen={};return v.split(/[,，、\/]+/).map(function(t){return t.trim();}).filter(function(t){var k="#"+t.replace(/\s/g,"").replace(/팀$/,"");if(k==="#"||seen[k])return false;return seen[k]=true;});}
function written(){return points.length?wrong().map(function(n){return wrote[n];}):any==="있음"?free:[];}
// 다른 문항에 이미 적은 팀 이름은 눌러서 넣을 수 있게 버튼으로 보여줍니다.
var fields=[];
function chips(){var all=crews(written().map(function(x){return x.team;}).join(","));fields.forEach(function(f){var mine=crews(f.o.team);f.box.replaceChildren();all.filter(function(t){return crews(mine.concat(t).join(",")).length>mine.length;}).forEach(function(t){var b=el("button","+ "+t);b.type="button";b.onclick=function(){f.o.team=f.i.value=mine.concat(t).join(", ");f.i.oninput();};f.box.append(b);});});}
function crewField(o){var f=field(o,"team","불량팀",true,200),i=f.querySelector("input"),box=el("div",undefined,"chips"),w=el("div");i.placeholder="예: 홍길동팀 (여러 팀이면 쉼표)";i.oninput=function(){o.team=i.value;chips();};fields.push({o:o,i:i,box:box});w.append(f,box);return w;}
function table(){var r=$("p2");r.replaceChildren();points.forEach(function(t,n){var c=el("div",undefined,"card");c.append(el("h2",(n+1)+". "+t),seg("m"+n,SIGN,marks[n],function(v){marks[n]=v;c.classList.remove("miss");},t));r.append(c);});}
function finding(o,key,title,remove){var c=el("div",undefined,"card");if(remove){var x=el("button","빼기","x");x.type="button";x.onclick=remove;c.append(x);}c.append(el("h2",title));if(Number($("teams").value)>1)c.append(crewField(o));c.append(field(o,"content","부적합 내용",true,1000,true),field(o,"measure","조치사항",false,1000,true),el("div","조치상태","cap"),seg("s"+key,D.status.map(function(s){return [s,s];}),o.status,function(v){o.status=v;},title+" 조치상태"));var p=field(o,"place","위치",false,200),m=field(o,"manager","조치담당자",false,60);p.style.marginTop="14px";p.querySelector("input").placeholder=$("zone").value.trim();c.append(p,m);return c;}
function wrong(){var o=[];marks.forEach(function(m,n){if(m==="×")o.push(n);});return o;}
// 불량으로 고른 문항만 그립니다. 양호 · 해당없음 문항은 칸 자체가 없습니다.
function finds(){var r=$("p3");r.replaceChildren();fields=[];
 if(points.length)wrong().forEach(function(n){wrote[n]=wrote[n]||blank();r.append(finding(wrote[n],n,(n+1)+". "+points[n]));});
 else{var c=el("div",undefined,"card");c.append(el("h2","불합리가 있었나요?"),seg("any",[["없음","없음"],["있음","있음"]],any,function(v){any=v;if(v==="있음"&&!free.length)free.push(blank());draw();},"불합리 여부"));r.append(c);
  if(any==="있음"){free.forEach(function(o,n){r.append(finding(o,"f"+n,"불합리 "+(n+1),free.length>1?function(){free.splice(n,1);draw();}:null));});if(free.length<20){var a=el("button","불합리 추가");a.type="button";a.onclick=function(){free.push(blank());draw();};r.append(a);}}}
 // 한 팀만 점검했으면 불량팀을 한 번만 묻습니다.
 if(Number($("teams").value)===1&&(points.length||any==="있음")){var t=el("div",undefined,"card"),o={team:crew},f=crewField(o);f.addEventListener("input",function(){crew=o.team;});t.append(f);r.prepend(t);}
 chips();
}
function last(){return step===3||(step===2&&!wrong().length&&marks.filter(Boolean).length===points.length);}
function draw(){for(var i=1;i<4;i++)$("p"+i).hidden=step!==i;$("done").hidden=step!==4;if(step===3)finds();label();}
function label(){$("step").textContent=step===1?"기본 정보":step===2?"점검표 · "+dayName($("theme").value):step===3?(points.length?"불량 문항 부적합 작성 · "+wrong().length+"건":"불합리 작성"):"완료";$("back").hidden=step===1||step===4;$("next").textContent=busy?"제출 중입니다…":step===4?"하나 더 작성":last()?"제출":"다음";$("back").disabled=$("next").disabled=busy;}
function go(n){step=n;say("");draw();window.scrollTo(0,0);}
function check1(){var need=[["day","점검일을"],["theme","테마명을"],["trade","공종을"],["inspector","점검자를"]];for(var i=0;i<need.length;i++)if(!$(need[i][0]).value.trim())return say(need[i][1]+" 입력하세요.",$(need[i][0]));if($("day").value>D.today)return say("점검일은 오늘까지 고를 수 있습니다.",$("day"));if(!/^[1-9][0-9]{0,3}$/.test($("teams").value))return say("점검한 팀 수는 1 이상의 숫자로 입력하세요.",$("teams"));return true;}
function check2(){var miss=null,c=$("p2").children;for(var n=0;n<points.length;n++){c[n].classList.toggle("miss",!marks[n]);if(!marks[n]&&!miss)miss=c[n];}return miss?say("고르지 않은 문항이 있습니다.",miss):true;}
function check3(){if(!points.length&&!any)return say("불합리가 있었는지 고르세요.");var a=$("p3").querySelectorAll('[data-k="content"],[data-k="team"]'),names=[];for(var i=0;i<a.length;i++){var t=a[i].dataset.k==="team",v=a[i].value.trim();if(t?!crews(v).length:!v)return say(t?"불량팀을 입력하세요.":"부적합 내용을 입력하세요.",a[i]);if(t)names.push(v);}names=crews(names.join(","));if(names.length>Number($("teams").value))return say("불량팀("+names.join(", ")+")이 점검한 팀 수보다 많습니다. 팀 이름을 똑같이 적었는지 확인하세요.");return true;}
function submit(){var b={id:req=req||id(),marks:marks.join(""),finds:written().map(function(o){var x=Object.assign({},o);if(Number($("teams").value)===1)x.team=crew;return x;})};["day","theme","trade","zone","inspector","org","teams"].forEach(function(k){b[k]=$(k).value;});
 busy=true;say("");label();google.script.run.withSuccessHandler(function(r){busy=false;if(!r||!r.ok){label();say(r&&r.error||"제출하지 못했습니다. 다시 눌러 주세요.");return;}$("doneText").textContent="관리번호 "+r.no+" · EHS로 전송 중입니다.";go(4);var no=r.no,end=function(ok){if($("doneText").textContent.indexOf(no)>=0)$("doneText").textContent="관리번호 "+no+(ok===true?" · EHS에 전송했습니다.":" · EHS에는 1시간 안에 전송됩니다.");};google.script.run.withSuccessHandler(end).withFailureHandler(function(){end(false);}).ehsSurveySend(b.id);}).withFailureHandler(function(){busy=false;label();say("제출하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요. 같은 내용이 두 번 들어가지는 않습니다.");}).ehsSurveySave(b);}
$("next").onclick=function(){if(busy)return;
 if(step===4){marks=[];wrote=[];free=[];any="";crew="";req="";shown="";$("theme").value="";go(1);return;}
 if(step===1){if(!check1())return;var t=$("theme").value;if(shown!==t){shown=t;points=D.points[t]||[];marks=points.map(function(){return "";});wrote=[];free=[];any="";table();}go(points.length?2:3);return;}
 if(step===2){if(!check2())return;if(wrong().length)go(3);else submit();return;}
 if(check3())submit();};
$("back").onclick=function(){if(!busy)go(step===3&&points.length?2:1);};$("p2").addEventListener("change",label);
pick($("theme"),D.themes,dayName);pick($("trade"),D.trades);$("day").value=$("day").max=D.today;draw();
})();</script></body></html>`;

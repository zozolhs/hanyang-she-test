// Records everything the 위험성평가 page does, from Excel extraction to saving, deleting and refreshing, through
// the real UI against a small stateful fixture server (nothing reaches Supabase), and checks it against a record
// made with the code before the 2026-12 clean-up (qa/fixtures/risk-full-flow.json).
//   node qa/risk-full-flow-browser.mjs                    compares with the stored record
//   RISK_COMPARE_ROOT=/old/checkout node ...              also compares every step, texts included, with that checkout
//   RISK_FLOW_FUZZ=40 RISK_FLOW_SEED=9 node ...           more generated workbooks (only with RISK_COMPARE_ROOT)
//   RISK_FLOW_WRITE=1 RISK_FLOW_ROOT=/old/checkout ...    rewrites the stored record (only when the rules really changed)
//   RISK_FLOW_DUMP=file                                   writes everything that was recorded
//   RISK_FLOW_COVERAGE=file                               writes the functions of risk*.js that never ran
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const XLSX = req('xlsx');
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const site = 'https://risk-qa.invalid/', here = process.cwd();
const FIXTURE = 'qa/fixtures/risk-full-flow.json';
const types = {html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2'};
const clone = v => JSON.parse(JSON.stringify(v));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---------- workbooks ----------
const HEAD = ['순서', '작업명', '기인물', '위험요인', '위험성', '위험성 감소대책', '잔여위험성', '조치자', '확인자'];
const TASKS = ['준비 작업', '자재 반입 및 운반', '덕트 설치', '배관 설치', '정리정돈', 'TBM 진행'];
const CAUSES = ['조도', '지게차', '사다리', '릴선', '덕트', '고소작업대'], HAZARDS = ['넘어짐', '맞음', '떨어짐', '감전', '끼임'];
const MEASURES = ['어두운 작업장소 및 이동동선 내 조명을 설치하여 조도 150Lux 이상 확보', '신호수를 배치하고 작업반경 내 출입을 통제한다', '안전대를 착용하고 안전고리를 체결한다', '누전차단기를 설치하고 접지 상태를 확인한다', '2인 1조로 작업한다', '정리정돈 후 이동통로를 확보한다'];
const book = (sheets, bookType = 'xlsx') => {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa, merges] of sheets) { const ws = XLSX.utils.aoa_to_sheet(aoa); if (merges) ws['!merges'] = merges.map(m => XLSX.utils.decode_range(m)); XLSX.utils.book_append_sheet(wb, ws, name); }
  return Buffer.from(XLSX.write(wb, {type: 'array', bookType}));
};
const books = () => [
  ['평가A.xlsx', book([['갑지', [['위험성평가표'], ['결재', '검토']]], ['세부', [
    ['현장 최초 위험성평가 승인본'], [], HEAD,
    [1, '준비 작업', '조도', '넘어짐', '★★', MEASURES[0], '★', '김조치', '박확인'],
    [2, '', '', '', '★', MEASURES[1], '★', '김조치', ''],
    [3, '자재 반입 및 운반', '지게차', '맞음', '★★★', MEASURES[1], '★', '', '박확인'],
    HEAD,
    [4, '', '', '끼임', '★★', MEASURES[4], '★', '이조치', '최확인'],
    [], ['', '덕트 설치', '사다리', '떨어짐', '★★', '', '', '', ''],
    [5, '', '', '', '★★', MEASURES[2], '★', '이조치', '최확인'],
    [6, '덕트 설치', '사다리', '떨어짐', '★★', MEASURES[2], '★', '이조치', '최확인'],
    ['', '덕트 설치', '사다리', '떨어짐', '★★', MEASURES[0], '★', '이조치', '최확인'],
  ], ['A1:I1']]])],
  ['모눈종이.xls', book([['표지', [['표지']]], ['평가표', [
    ['순서', '작업단계 및 내용', '', '', '', '', '유해위험요인', '', '위험성 결정', '위험성 감소대책', '', '', '개선후 위험성', '담당자'],
    [1, '준비 작업', '', '', '조도', '', '넘어짐 (전도:사람)', '', '★★', '사고', '', MEASURES[0], '★', '홍'],
    [2, '', '', '', '릴선', '', '감전', '', '★★', '사고', '', MEASURES[3], '★', '홍'],
    [3, '배관 설치', '', '', '사다리', '', '떨어짐', '', '★★★', '사고', '', MEASURES[2], '★', '홍'],
    [4, '', '', '', '', '', '', '', '★', '사고', '', MEASURES[4], '★', '홍'],
    ['순서', '작업단계 및 내용', '', '', '', '', '유해위험요인', '', '위험성 결정', '위험성 감소대책', '', '', '개선후 위험성', '담당자'],
    [5, '', '', '', '덕트', '', '끼임', '', '★', '질병', '', MEASURES[5], '★', '홍'],
  ], ['B1:F1', 'G1:H1', 'J1:L1', 'B2:D3', 'E2:F2', 'B4:D5', 'E4:F5', 'G4:H5']]], 'biff8')],
  ['평가A.xlsx', book([['세부', [HEAD, [1, '준비 작업', '조도', '넘어짐', '★★', MEASURES[0], '★', '새조치', '새확인'], [2, '정리정돈', '조도', '넘어짐', '★', MEASURES[5], '★', '새조치', '새확인'], [3, '정리정돈', '조도', '넘어짐', '★', MEASURES[5], '★', '새조치', '새확인']]]])],
  ['목록.csv', Buffer.from('\ufeff번호,공정,작업명,기인물,위험요인,안전대책\n10,SUP,덕트 설치,덕트,끼임,' + MEASURES[4] + '\n11,SUP,,,감전,' + MEASURES[3] + '\n12,SUP,배관 설치,,,"줄바꿈이\n있는 대책 문장입니다"\n', 'utf8')],
  ['제목없음.xlsx', book([['Sheet1', [[1, '준비 작업', '조도', '넘어짐', MEASURES[0]], [2, '배관 설치', '사다리', '떨어짐', MEASURES[2]]]]])],
  ['빈파일.xlsx', book([['Sheet1', [[]]]])],
];
function randomBook(r) {
  const pick = a => a[Math.floor(r() * a.length)], n = 3 + Math.floor(r() * 40), extra = Math.floor(r() * 4);
  const aoa = [...Array(extra)].map(() => r() < .5 ? [] : [pick(['위험성평가표', '결재', '현장명 : FAB', '2026년'])]), merges = [];
  const head = HEAD.map(h => r() < .12 ? pick([h + ' ', h + '\n(필수)', '비고', '']) : h);
  if (r() < .92) aoa.push(head);
  let serial = 1;
  for (let i = 0; i < n; i++) {
    if (r() < .06) { aoa.push(head); continue; } if (r() < .05) { aoa.push([]); continue; }
    aoa.push([r() < .06 ? '' : r() < .05 ? pick(['1-1', '①', 2026, '3.']) : serial++, r() < .45 ? '' : pick(TASKS), r() < .45 ? '' : pick(CAUSES), r() < .4 ? '' : pick(HAZARDS), pick(['★', '★★', '']), r() < .06 ? '' : pick(MEASURES) + (r() < .3 ? ' ' + Math.floor(r() * 9) : ''), '★', r() < .3 ? '' : pick(['김조치', '이조치', '김, 이']), r() < .3 ? '' : '박확인']);
    if (r() < .12 && i + 3 < n) { const c = pick([1, 2, 3]), top = aoa.length - 1; merges.push(XLSX.utils.encode_range({s: {r: top, c}, e: {r: top + 1 + Math.floor(r() * 2), c}})); }
  }
  const sheets = [['세부', aoa, merges.filter((m, i) => merges.findIndex(x => x[0] === m[0] && Math.abs(XLSX.utils.decode_range(x).s.r - XLSX.utils.decode_range(m).s.r) < 3) === i)]];
  if (r() < .3) sheets.push(['추가', [HEAD, [1, pick(TASKS), pick(CAUSES), pick(HAZARDS), '★', pick(MEASURES), '★', '갑', '을']]]);
  return book(sheets, r() < .3 ? 'biff8' : 'xlsx');
}

// ---------- fixture server: the same rows and actions the page uses, kept in memory ----------
function fakeServer(log) {
  const base = (id, o) => ({id, docId: 'doc-a', docName: '덕트 설치 최초평가', evalType: '최초 평가', areaTag: 'FAB', taskTitle: '덕트 운반', causeObj: '지게차', hazardText: '협착', measureText: '신호수 배치', itemNo: '1', pageNo: '1페이지', duplicateInfo: '', fileName: 'a.xlsx', sheetName: '세부', rowNo: '4행', revInfo: 'Rev.1', approvalDate: '2026-12-01', ...o});
  let docs = [
    {id: 'doc-a', title: '덕트 설치 최초평가', evalType: '최초 평가', areaTag: 'FAB', fileName: 'a.xlsx', revNo: 'Rev.1', revDate: '2026-12-01', displayCount: 0},
    {id: 'doc-b', title: '배관 정기평가', evalType: '정기 평가', areaTag: 'SUP', fileName: 'b.pdf', revNo: 'Rev.2', revDate: '2026-12-02', displayCount: 0, revHistory: [{revNo: 'Rev.2', revDate: '2026-12-02', fileName: 'b.pdf', note: '개정'}, {revNo: 'Rev.1', revDate: '2026-11-02', fileName: 'b0.pdf', note: '등록'}]},
    {id: 'doc-c', title: '수시평가 <특수> & "문자"', evalType: '수시 평가', areaTag: 'CUB', fileName: 'c.xlsx', revNo: 'Rev.0', revDate: '', displayCount: 0},
  ];
  let items = [];
  // 80 rows of the first document: enough for three pages of the list. Rows repeat texts on purpose.
  for (let i = 0; i < 80; i++) items.push(base('a-' + i, {taskTitle: TASKS[i % 6], causeObj: CAUSES[i % 5], hazardText: HAZARDS[i % 4], measureText: MEASURES[i % 6] + (i % 6 < 2 ? '' : ' ' + i % 7) + ' 김조치 박확인', excelSourceParts: i % 3 ? {body: MEASURES[i % 6] + (i % 6 < 2 ? '' : ' ' + i % 7), actionBy: '김조치', checkedBy: i % 2 ? '박확인' : ''} : undefined, sourceSerialNo: i % 11 === 5 ? null : 80 - i, itemNo: i % 11 === 5 ? '번호 미기재' : 80 - i + '번 항목', rowNo: (i * 7 % 83) + 4 + '행', pageNo: Math.ceil((i + 4) / 18) + '페이지'}));
  for (let i = 0; i < 8; i++) items.push(base('b-' + i, {docId: 'doc-b', docName: '배관 정기평가', evalType: '정기 평가', fileName: 'b.pdf', sheetName: 'PDF', taskTitle: i % 2 ? '배관 점검' : '배관 설치', causeObj: '바닥', hazardText: '전도', measureText: '정리정돈 상태를 확인한다 ' + (i % 5), itemNo: String(i + 1), rowNo: 30 - i + '행'}));
  items.push(base('c-0', {docId: 'doc-c', docName: '수시평가 <특수> & "문자"', evalType: '수시 평가', fileName: '사진.png', sheetName: '작업장평가_원본이미지', taskTitle: '<b>굵게</b> 작업', causeObj: '', hazardText: '화상 & 화재', measureText: '소화기를 "비치"한다', itemNo: '', rowNo: '', imageUrl: PNG, imageFileName: '사진.png'}));
  let version = 1, seq = 0, parts = new Map();
  const stamp = () => new Date(Date.UTC(2026, 11, 10, 0, 0, version)).toISOString();
  const recount = () => { for (const d of docs) d.displayCount = items.filter(i => i.docId === d.id).length; };
  items = clone(items); recount();
  const row = id => {
    const chunks = Math.max(1, Math.ceil(items.length / 40));
    if (id === 'main_v10_meta') return {id, documents: clone(docs), items: [{__v10Meta: true, chunkCount: chunks, totalItems: items.length}], users: [], updated_at: stamp()};
    const m = /^main_v10_chunk_(\d+)$/.exec(id); if (!m || +m[1] >= chunks) return null;
    return {id, documents: [], items: clone(items.slice(m[1] * 40, (+m[1] + 1) * 40)), users: [], updated_at: stamp()};
  };
  const collect = x => { const p = parts.get(x.upload_id); parts.delete(x.upload_id); return {...p[0], items: p.flatMap(q => q.items)}; };
  return {
    state: () => ({docs: clone(docs), items: clone(items)}),
    // Another person's change, made behind this page's back.
    outside: fn => { fn({docs, items}); recount(); version++; },
    answer(a, x) {
      if (a === 'store_get') return {row: row(x.id)};
      if (a === 'store_get_batch') return {rows: (x.ids || []).map(row).filter(Boolean)};
      if (a === 'safety_import_part') {
        log.push(['part', x.part_index, x.part_count, x.import_mode, x.target_doc_id, x.base_meta_updated_at === stamp(), x.document, x.items]);
        if (!parts.has(x.upload_id)) parts.set(x.upload_id, []); parts.get(x.upload_id)[x.part_index] = clone(x); return {ok: true};
      }
      if (a === 'safety_snapshot_commit') { const p = collect(x); docs = p.document.documents; items = p.items; version++; log.push([a, items.length]); return {ok: true, total_items: items.length}; }
      if (a === 'safety_import_commit') {
        const p = collect(x), d = p.document; let doc = docs.find(q => q.id === p.target_doc_id);
        if (!doc && p.import_mode === 'new') doc = docs.find(q => q.title === d.title && q.evalType === d.evalType && q.areaTag === d.areaTag);
        if (!doc) docs.unshift(doc = {id: 'doc-srv-' + ++seq});
        const replaced = p.import_mode !== 'append';
        Object.assign(doc, {title: d.title, evalType: d.evalType, areaTag: d.areaTag, revNo: d.revNo, revDate: d.revDate, fileName: d.fileName});
        const added = p.items.map((it, i) => ({...it, id: `srv-${++seq}-${i}`, docId: doc.id, docName: doc.title}));
        items = (replaced ? items.filter(i => i.docId !== doc.id) : items).concat(added); recount(); version++;
        log.push([a, p.import_mode, added.length]); return {ok: true, doc_id: doc.id, document_title: doc.title, imported_items: added.length, duplicates_removed: 0};
      }
      if (a === 'safety_document_delete') {
        log.push([a, x.document_id, x.expected_title, x.expected_updated_at === stamp(), x.confirm_delete]);
        const n = items.length; docs = docs.filter(d => d.id !== x.document_id); items = items.filter(i => i.docId !== x.document_id); version++;
        return {ok: true, deleted_items: n - items.length, total_items: items.length};
      }
      log.push(['other', a]); return null;
    },
  };
}

async function record(browser, root, role, width, fuzz, seed, coverage) {
  const context = await browser.newContext({viewport: {width, height: 900}, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', acceptDownloads: true});
  const log = [], errors = [], server = fakeServer(log), data = [], screen = [];
  await context.addInitScript(() => {
    sessionStorage.setItem('she_v24_opaque_session_test', 'q'.repeat(43));
    // Dialog parts that were never painted (content-visibility) report no text: when they get painted varies from run to run.
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*{content-visibility:visible!important}'; document.head.append(st); });
  });
  await context.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (u.href.startsWith(site)) {
      const p = decodeURIComponent(u.pathname.slice(1));
      try { if (p.includes('..')) throw 0; return await route.fulfill({status: 200, contentType: types[p.split('.').pop()] || 'application/octet-stream', body: await fs.readFile(path.join(root, p))}); }
      catch { return route.fulfill({status: 404, body: ''}); }
    }
    if (u.hostname.endsWith('.supabase.co') && u.pathname.startsWith('/functions/v1/')) {
      const headers = {'access-control-allow-origin': '*', 'content-type': 'application/json'};
      if (r.method() === 'OPTIONS') return route.fulfill({status: 204, headers, body: ''});
      let x = {}; try { x = r.postDataJSON() || {}; } catch {}
      const send = (body, status = 200) => route.fulfill({status, headers, body: JSON.stringify(body)});
      if (['me', 'presence', 'session_check', 'presence_ping'].includes(x.action)) return send({account: {id: 'qa', login_id: 'qa', name: '검증 담당자', status: 'approved', role, permissions: {safety: true, safety_write: role !== 'viewer_admin'}}, presence_ok: true});
      const out = /^(store_get|store_get_batch|safety_)/.test(x.action || '') ? server.answer(x.action, x) : null;
      return out ? send(out) : send({error: 'fixture unavailable'}, 400);
    }
    return route.fulfill({status: 200, contentType: u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: ''});
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  let clock = Date.parse('2026-12-18T10:00:00+09:00');
  const tick = () => page.clock.setFixedTime(new Date(clock += 60000)); // new ids carry the time: one minute per step
  await tick();
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { log.push(['dialog', d.type(), d.message()]); void d.accept(); });
  if (coverage) await page.coverage.startJSCoverage({resetOnNavigation: false});
  const quiet = ms => page.waitForTimeout(ms);
  const ready = () => page.waitForFunction(() => window.SHEIndex && window.sheV32?.isRiskDataReady(), {}, {timeout: 20000});
  const saved = () => page.waitForFunction(() => /DB 저장됨|실패|차단|실시간/.test(document.getElementById('sheSafetySyncStatus').textContent), {}, {timeout: 15000});
  // One step: what the page holds and sent (data), and every text a person can see (screen).
  async function step(name, extra) {
    const v = await page.evaluate(() => {
      const visible = el => el && el.getClientRects().length > 0, clean = s => String(s).replace(/\s+/g, ' ').trim().replace(/(오전|오후) \d+:\d+:\d+/g, '시각');
      return {
        cards: [...document.querySelectorAll('#itemCardsContainer .she-risk-card')].filter(visible).map(n => n.dataset.itemId),
        cardText: [...document.querySelectorAll('#itemCardsContainer .she-risk-card')].filter(visible).map(n => clean(n.textContent)),
        docs: [...document.querySelectorAll('#documentCardsContainer > div')].filter(visible).map(n => clean(n.textContent)),
        counts: ['sheSafetyDetailCount', 'shePaginationCount', 'docCountText', 'totalItemCountText'].map(i => document.getElementById(i)).map(n => visible(n) ? clean(n.textContent) : null),
        modals: [...document.querySelectorAll('[id$="Modal"],#excelColumnMapperBox')].filter(visible).map(m => [m.id, clean(m.innerText), [...m.querySelectorAll('input:not([type=file]),select,textarea')].filter(visible).map(i => [i.id, i.type === 'checkbox' || i.type === 'radio' ? i.checked : i.value])]),
        text: clean(document.querySelector('main')?.innerText || document.body.innerText), toast: clean(document.getElementById('toastText').textContent),
        status: clean(document.getElementById('sheSafetySyncStatus').textContent), title: clean(document.getElementById('selectedDocTitle').textContent),
        html: document.getElementById('itemCardsContainer').innerHTML + document.getElementById('documentCardsContainer').innerHTML,
        items: riskItemsData, documents: documentsData, sort: [currentItemSortField, currentItemSortOrder], view: [currentCategory, selectedDocumentId, currentSearchQuery],
        maps: localStorage.getItem('hy_doc_table_maps_v24'), keys: Object.keys(localStorage).sort(),
      };
    });
    const {items, documents, maps, html, ...seen} = v;
    data.push([name, {cards: v.cards, counts: v.counts, view: v.view, sort: v.sort, items, documents, maps, sent: log.splice(0), extra: extra ?? null}]);
    screen.push([name, {...seen, html}]);
  }
  const allCards = async () => { for (let i = 0; i < 9 && await page.locator('#sheLoadMore').isVisible(); i++) { await page.locator('#sheLoadMore').click(); await quiet(60); } };
  const search = async q => { await page.fill('#searchInput', q); await page.press('#searchInput', 'Enter'); await quiet(300); };
  const act = (fn, ...a) => page.evaluate(([f, x]) => { const r = window[f](...x); return r === undefined ? null : r; }, [fn, a]);
  const event = fn => page.evaluate(f => { window[f]({preventDefault() {}, stopPropagation() {}}); }, fn);

  await page.goto(site + 'risk.html', {waitUntil: 'domcontentloaded'}); await ready(); await quiet(200);
  await step('open');
  for (const cat of ['최초 평가', '정기 평가', '수시 평가', '작업장 평가', '전체']) { await page.locator(`[data-cat="${cat}"]`).click(); await quiet(80); await step('category ' + cat); }
  await page.locator('[data-on-click="showAllItemsView"]').click(); await quiet(150); await step('all items first page');
  await allCards(); await step('all items to the end');
  for (const field of ['rowNo', 'taskTitle', 'itemNo']) for (const dir of ['sortDescBtn', 'sortAscBtn']) {
    await page.selectOption('#itemSortFieldSelect', field); await page.click('#' + dir); await quiet(60); await allCards(); await step(`sort ${field} ${dir}`);
  }
  for (const q of ['배관', '조명을 설치', '지게차', '"비치"', '<b>', '없는말', '  덕트 ', 'tbm']) { await search(q); await allCards(); await step('search ' + q); }
  for (const q of ['TBM', '자재 반입', '덕트', '조도']) { await act('quickSearch', q); await quiet(100); await step('quick ' + q); }
  for (const q of ['안전고리', '12', '박확인', 'rev', '']) { await page.fill('#sheSafetyDetailInput', q); await quiet(350); await allCards(); await step('detail search ' + q); }
  await page.fill('#sheSafetyDetailInput', '150'); await quiet(300); await page.click('#sheSafetyDetailClear'); await quiet(100); await step('detail cleared');
  await act('clearSearchInput', null).catch(() => {}); await quiet(100); await step('search cleared');
  if (await page.locator('#itemListView').isVisible()) await page.locator('#itemListView [data-on-click="switchToDocumentGrid"]').first().click();
  await quiet(80); await step('back to documents');
  await page.locator('[data-cat="최초 평가"]').click(); await page.locator('#documentCardsContainer h4', {hasText: '덕트 설치'}).first().click(); await quiet(150); await step('document a');
  await page.locator('[data-cat="전체"]').click();
  for (const id of ['a-3', 'a-5', 'a-0', 'b-1', 'c-0']) {
    await act('openItemDetailModal', id); await quiet(350); await page.evaluate(() => window.sheV32.enhanceDetailModal()); await step('detail ' + id);
    if (id === 'c-0') {
      await act('openOriginalImageViewerByCurrentModal'); await act('adjustViewerZoom', .25); await step('viewer'); await act('resetViewerZoom'); await act('closeOriginalImageViewer');
      const [dl] = await Promise.all([page.waitForEvent('download'), act('downloadCurrentModalImage')]); await step('viewer closed', dl.suggestedFilename());
    }
    await act('closeItemDetailModal');
  }
  if (width > 700) {
    const [dl] = await Promise.all([page.waitForEvent('download'), act('downloadTemplateExcel')]);
    const wb = XLSX.read(await fs.readFile(await dl.path())); await step('template', [dl.suggestedFilename(), wb.SheetNames, wb.SheetNames.map(s => XLSX.utils.sheet_to_json(wb.Sheets[s], {header: 1}))]);
  }

  if (role === 'viewer_admin') { // every entry point that changes something must refuse
    for (const [fn, ...a] of [['openAdminModal', 'excel'], ['openDocumentEditModal', 'doc-a'], ['openDirectReplaceModal', 'doc-a'], ['deleteCurrentItem'], ['toggleModalEditMode'], ['confirmExcelMappedImport']]) { await act(fn, ...a).catch(e => log.push(['throw', String(e.message).split('\n')[0]])); await quiet(40); }
    for (const fn of ['saveItemEdit', 'saveDocumentModalForm', 'handleManualAddItem']) await event(fn).catch(e => log.push(['throw', String(e.message).split('\n')[0]]));
    await act('handleImageFilesUpload'); await quiet(900); await step('refused');
  } else {
    await tick(); await act('openItemDetailModal', 'a-4'); await page.click('#toggleEditModeBtn'); await step('edit form');
    await page.fill('#editMeasureText', '고친 대책 문장'); await page.fill('#editHazardText', '고친 위험'); await event('saveItemEdit'); await quiet(900); await saved(); await quiet(150); await step('item saved');
    await act('closeItemDetailModal');
    await act('openItemDetailModal', 'b-2'); await page.click('#toggleEditModeBtn'); await page.fill('#editTaskTitle', '고친 작업'); await page.fill('#editRowNo', ''); await page.setInputFiles('#editItemImageInput', {name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(PNG.split(',')[1], 'base64')}); await quiet(100);
    await event('saveItemEdit'); await event('saveItemEdit'); await quiet(900); await saved(); await quiet(150); await step('item with image saved');
    await act('deleteCurrentItem'); await quiet(900); await saved(); await quiet(150); await step('item deleted');
    await tick(); await act('openAdminModal', 'manual'); await quiet(80);
    for (const [k, v] of [['newDocName', '직접 등록 문서'], ['newAreaTag', 'FAB'], ['newTaskTitle', '직접 작업'], ['newCauseObj', '공구'], ['newHazardText', '베임'], ['newMeasureText', '장갑 착용'], ['newItemNo', '1'], ['newPageNo', '1페이지'], ['newRowNo', '1행']]) await page.fill('#' + k, v);
    await event('handleManualAddItem'); await quiet(900); await saved(); await quiet(150); await step('added by hand');
    await tick(); await act('openAdminModal', 'manual'); for (const [k, v] of [['newDocName', '직접 등록 문서'], ['newTaskTitle', '직접 작업 2'], ['newCauseObj', '공구'], ['newHazardText', '베임'], ['newMeasureText', '장갑 착용 2']]) await page.fill('#' + k, v);
    await event('handleManualAddItem'); await quiet(900); await saved(); await quiet(150); await step('added by hand again');
    await act('openDocumentEditModal', 'doc-b'); await step('document form'); await page.fill('#docFormTitle', '배관 정기평가 개정'); await page.fill('#docFormRevNo', 'Rev.3'); await event('saveDocumentModalForm'); await quiet(900); await saved(); await quiet(150); await step('document saved');
    await tick(); await act('openDocumentEditModal'); await page.fill('#docFormTitle', '빈 문서'); await event('saveDocumentModalForm'); await quiet(900); await saved(); await quiet(150); await step('empty document added');
    // The next save of a page that someone else overtook must be refused, and refresh must show the newest rows.
    server.outside(s => { s.items.find(i => i.id === 'a-7').measureText = '다른 사람이 고친 대책'; });
    await act('openItemDetailModal', 'a-8'); await page.click('#toggleEditModeBtn'); await page.fill('#editCauseObj', '늦은 수정'); await event('saveItemEdit'); await quiet(1200); await step('overtaken save refused');
    await act('closeItemDetailModal'); await tick(); await page.reload({waitUntil: 'domcontentloaded'}); await ready(); await quiet(200); await step('refreshed');
    // Deleting a document: keep it first, then delete.
    for (const [name, button] of [['kept', '예, 저장 차단'], ['deleted', '아니오, 삭제 진행']]) { await act('openDocumentEditModal', 'doc-c'); await act('deleteDocumentFromModal'); await page.getByText(button).click(); await quiet(1200); await step('document ' + name); await act('closeDocumentEditModal'); }

    const upload = async (name, buffer) => {
      await act('openAdminModal', 'excel'); await quiet(30);
      await page.locator('#excelFileInput').setInputFiles({name, mimeType: 'application/octet-stream', buffer});
      await page.waitForFunction(n => activeExcelFileName === n || /오류|못했습니다/.test(document.getElementById('toastText').textContent), name, {timeout: 15000}); await quiet(420); // the serial map is stored a quarter second later
    };
    const extracted = () => page.evaluate(() => ({items: getCurrentMapperExtractedItems(), columns: ['mapperSheetSelect', 'mapperHeaderRowSelect', 'mapCol_task', 'mapCol_cause', 'mapCol_hazard', 'mapCol_measure'].map(i => { const e = document.getElementById(i); return [e.value, [...e.options].map(o => o.textContent)]; }), count: document.getElementById('mapperTotalExtractCountBadge').textContent}));
    const files = books(), plan = [[0, 'new'], [1, 'new'], [2, 'new'], [1, 'append'], [3, 'replace'], [4, 'new']];
    for (const [i, mode] of plan) {
      await tick(); await upload(...files[i]); await page.locator(`input[name="uploadModeRadio"][value="${mode}"]`).check(); await quiet(40);
      if (i === 0) { await page.fill('#uploadTargetDocTitle', '엑셀 평가 A'); await page.evaluate(() => { document.getElementById('uploadTargetAreaTag').value = 'FAB'; }); }
      if (i === 2) { await page.fill('#uploadTargetDocTitle', '엑셀 평가 A'); await page.evaluate(() => { document.getElementById('uploadTargetAreaTag').value = 'FAB'; }); }
      const first = await extracted(); await step(`excel ${files[i][0]} ${mode} preview`, first);
      if (i === 0) { await page.check('#mapperAllSheetsCheckbox'); await page.uncheck('#mapperForwardFillCheckbox'); const other = await extracted(); await page.uncheck('#mapperAllSheetsCheckbox'); await page.check('#mapperForwardFillCheckbox'); await step('excel options', other); }
      await act('confirmExcelMappedImport'); await quiet(1500); await step(`excel ${files[i][0]} ${mode} stored`); await allCards(); await step(`excel ${files[i][0]} ${mode} listed`);
      await act('closeAdminModal'); await act('switchToDocumentGrid');
    }
    // The same file name again as its registered document: the serial map is kept per document title.
    await tick(); await upload('a.xlsx', files[0][1]); await step('excel of a registered file', await extracted()); await act('cancelExcelMapper'); await act('closeAdminModal');
    await upload(...files[5]); await step('empty workbook', await extracted()); await act('confirmExcelMappedImport'); await quiet(100); await step('empty workbook refused'); await act('cancelExcelMapper'); await act('closeAdminModal');
    await act('openAdminModal', 'excel'); await page.evaluate(() => { document.getElementById('toastText').textContent = ''; });
    await page.locator('#excelFileInput').setInputFiles({name: '깨진.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('504b0304000000000000', 'hex')}); await quiet(900); await step('broken workbook'); await act('closeAdminModal');
    await tick(); await page.reload({waitUntil: 'domcontentloaded'}); await ready(); await quiet(200); await step('refreshed after uploads', server.state());
    await act('openItemDetailModal', 'a-3'); await quiet(300); await step('detail after uploads'); await act('closeItemDetailModal');
    // The same source row stored twice: the page must not open such a snapshot for editing.
    server.outside(s => { s.items.push({...s.items.find(i => i.id === 'a-3'), id: 'a-again'}); });
    await tick(); await page.reload({waitUntil: 'domcontentloaded'}); await page.waitForFunction(() => window.sheV32?.getRiskLoadPhase() === 'error', {}, {timeout: 20000}); await quiet(200); await step('repeated source row');
    server.outside(s => { s.items.pop(); }); await page.reload({waitUntil: 'domcontentloaded'}); await ready();
    const r = rng(seed);
    for (let i = 0; i < fuzz; i++) { await upload(`생성${i}.${r() < .5 ? 'xlsx' : 'xls'}`, randomBook(r)); data.push(['generated ' + i, await extracted()]); await act('cancelExcelMapper'); await act('closeAdminModal'); }
  }
  let unused = null;
  if (coverage) unused = await page.coverage.stopJSCoverage();
  await context.close();
  assert.deepEqual(errors, [], `${role} ${width}: page errors`);
  return {data, screen, unused};
}

const digest = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const firstDifference = (a, b, at = '') => {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = firstDifference(a[k], b[k], at + '/' + k); if (d) return d; }
  if (typeof a === 'string' && typeof b === 'string') { let i = 0; while (a[i] === b[i]) i++; return `${at} @${i}: ${JSON.stringify(a.slice(Math.max(0, i - 40), i + 160))} <> ${JSON.stringify(b.slice(Math.max(0, i - 40), i + 160))}`; }
  return `${at}: ${String(JSON.stringify(a)).slice(0, 300)} <> ${String(JSON.stringify(b)).slice(0, 300)}`;
};
const compareRoot = process.env.RISK_COMPARE_ROOT, fuzz = Number(process.env.RISK_FLOW_FUZZ || 6), seed = Number(process.env.RISK_FLOW_SEED || 1);
const browser = await pw.chromium.launch({env: {...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8"}, ...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
try {
  const stored = JSON.parse(await fs.readFile(path.join(here, FIXTURE), 'utf8').catch(() => '{}')), write = {};
  for (const [role, width] of [['super_admin', 1440], ['viewer_admin', 390]]) {
    const [now, before] = await Promise.all([record(browser, process.env.RISK_FLOW_ROOT || here, role, width, fuzz, seed, process.env.RISK_FLOW_COVERAGE), compareRoot ? record(browser, compareRoot, role, width, fuzz, seed) : null]);
    const marks = Object.fromEntries(now.data.map(([name, v]) => [name, digest(v)]));
    if (before) {
      assert.equal(now.data.length, before.data.length);
      for (const kind of ['data', 'screen']) now[kind].forEach(([name, v], i) => { const d = firstDifference(before[kind][i], [name, v]); assert.ok(!d, `${role} ${width} ${kind} step "${name}" differs (before <> now) ${d}`); });
      console.log(`SAME_AS_BEFORE ${role} ${width}px: ${now.data.length} steps, ${fuzz} generated workbooks`);
    }
    if (process.env.RISK_FLOW_DUMP) await fs.writeFile(`${process.env.RISK_FLOW_DUMP}-${role}.json`, JSON.stringify(now.data.map(([n, v], i) => ({name: n, ...v, screen: now.screen[i]?.[1]}))));
    if (process.env.RISK_FLOW_WRITE) write[role] = marks;
    else if (fuzz === 6 && seed === 1) { assert.ok(stored[role], 'stored record missing'); const bad = Object.keys({...stored[role], ...marks}).filter(k => stored[role][k] !== marks[k]); assert.deepEqual(bad, [], `${role}: steps that no longer match the stored record`); }
    if (process.env.RISK_FLOW_COVERAGE) {
      const never = new Map();
      for (const e of now.unused) { const f = e.url.split('/').pop().split('?')[0]; if (!/^risk/.test(f)) continue; for (const fn of e.functions) if (fn.functionName) { const k = f + ':' + e.source.slice(0, fn.ranges[0].startOffset).split('\n').length + ' ' + fn.functionName; never.set(k, (never.get(k) || 0) + fn.ranges[0].count); } }
      await fs.writeFile(process.env.RISK_FLOW_COVERAGE + '-' + role, [...never].filter(([, n]) => !n).map(([k]) => k).join('\n'));
    }
    console.log(`PASS risk full flow ${role} ${width}px (${now.data.length} steps)`);
  }
  if (process.env.RISK_FLOW_WRITE) { await fs.mkdir(path.join(here, 'qa/fixtures'), {recursive: true}); await fs.writeFile(path.join(here, FIXTURE), JSON.stringify(write, null, 1) + '\n'); console.log('stored record rewritten'); }
} finally { await browser.close(); }

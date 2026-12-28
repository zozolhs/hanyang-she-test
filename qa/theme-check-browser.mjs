// 일일테마점검 end to end: page + real edge function source + form file + monthly PPTX.
// The real form is confidential, so the default run draws a synthetic one with dummy items.
// Optional local runs: THEME_FORM=<real form.pptx>, THEME_PG="psql ..." (database from
// qa/security-guard-setup.sh + 20261224_theme_checks.sql), THEME_OUT=<directory for the results>.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const need = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json');
const {chromium} = need('playwright-core'), ts = need('typescript'), JSZip = need('jszip');
const OUT = process.env.THEME_OUT, PG = process.env.THEME_PG?.split(' ');
const accounts = {
  owner: {id: '00000000-0000-0000-0000-000000000001', role: 'super_admin', status: 'approved', permissions: {}},
  viewer: {id: '00000000-0000-0000-0000-0000000000b2', role: 'viewer_admin', status: 'approved', permissions: {accident: true}},
};
// ---- database: the real functions through psql, or a small stand-in with the same answers
const mem = {forms: [], checks: [], photos: [], issues: []};
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date());
function memory(actor, action, d) {
  const a = Object.values(accounts).find(x => x.id === actor), w = a.role === 'super_admin', no = code => ({code});
  const live = id => mem.checks.find(c => c.id === id && !c.gone);
  const group = (list, keys, sums) => Object.values(list.reduce((o, x) => { const k = JSON.stringify(keys.map(f => f(x))), g = o[k] ||= {k: keys.map(f => f(x)), n: 0, ...Object.fromEntries(sums.map(s => [s, 0]))}; g.n++; for (const s of sums) g[s] += x[s] || 0; return o; }, {}));
  if (action === 'list') return {code: 200, issues: mem.issues.filter(i => !i.gone && i.issue_date.startsWith(d.month)), stats: {
    checks: group(mem.checks.filter(c => !c.gone), [c => c.check_from.slice(0, 7), c => c.kind, c => c.theme_name, c => c.trade], ['teams', 'bad']).map(({k, ...v}) => ({m: k[0], kind: k[1], theme: k[2], trade: k[3], ...v})),
    issues: group(mem.issues.filter(c => !c.gone), [c => c.issue_date.slice(0, 7), c => c.status], []).map(({k, n}) => ({m: k[0], status: k[1], n}))}, writable: w, form_admin: w, forms: [...mem.forms].reverse(), rows: mem.checks.filter(c => !c.gone && c.check_from.startsWith(d.month)).sort((x, y) => x.check_from < y.check_from ? -1 : 1).map(c => ({...c, photos: mem.photos.filter(p => p.check_id === c.id)}))};
  if (action === 'photo_view') { const p = mem.photos.find(x => x.id === d.id); return p ? {code: 200, id: p.id, check_id: p.check_id} : no(404); }
  if (action === 'form_view') return mem.forms.some(f => f.id === d.id) ? {code: 200, id: d.id} : no(404);
  if (!w) return no(403);
  if (action.startsWith('link_')) { if (action !== 'link_status') mem.link = action === 'link_create' ? {hash: d.key_hash, created_at: new Date().toISOString(), last_at: null, last_result: null} : null; return {code: 200, link: mem.link || null}; }
  if (action === 'form_add') { mem.forms.push({id: d.id, version: mem.forms.length + 1, forms: d.forms, file_name: d.file_name}); return {code: 200, id: d.id}; }
  if (action === 'save') {
    if (d.id) { const c = live(d.id); if (c.revision !== d.revision) return no(409); Object.assign(c, {check_from: d.check_from, check_to: d.check_to, zone: d.zone, teams: d.teams, good: d.good, bad: d.bad, summary: d.summary, remark: d.remark, trade: d.trade, team: d.team, inspector: d.inspector, items: d.items, revision: c.revision + 1}); return {code: 200, id: c.id, revision: c.revision}; }
    const old = mem.checks.find(c => c.request_id === d.request_id); if (old) return {code: 200, id: old.id, revision: old.revision, repeated: true};
    const c = {id: crypto.randomUUID(), no: 'EHS-' + mem.checks.length, kind: d.theme[0] === 'w' ? '주간' : '일일', theme_name: d.theme_name, edited: true, request_id: d.request_id, form_id: d.form_id, theme: d.theme, check_from: d.check_from, check_to: d.check_to, zone: d.zone, teams: d.teams, good: d.good, bad: d.bad, summary: d.summary, remark: d.remark, trade: d.trade, team: d.team, inspector: d.inspector, items: d.items, revision: 1}; mem.checks.push(c); return {code: 200, id: c.id, revision: 1};
  }
  if (action === 'import') {
    const out = {};
    for (const [name, list] of [['checks', mem.checks], ['issues', mem.issues]]) { const n = out[name] = {added: 0, changed: 0, same: 0}; for (const x of d[name]) { const old = list.find(c => c.no === x.no && !c.gone); if (old) { n.same++; continue; } n.added++; list.push({id: crypto.randomUUID(), revision: 1, ...x, ...(name === 'checks' ? {check_to: x.check_from} : {})}); } }
    return {code: 200, ...out};
  }
  if (action === 'issue_save') { let i = mem.issues.find(x => x.id === d.id); if (i) { if (i.revision !== d.revision) return no(409); Object.assign(i, d, {revision: i.revision + 1}); } else mem.issues.push(i = {...d, id: crypto.randomUUID(), no: 'EHS불합리-' + mem.issues.length, revision: 1}); return {code: 200, id: i.id, revision: i.revision}; }
  if (action === 'issue_delete') { mem.issues.find(x => x.id === d.id).gone = true; return {code: 200, id: d.id}; }
  if (action === 'delete') { live(d.id).gone = true; return {code: 200, id: d.id}; }
  if (action === 'photo_check') return mem.photos.filter(p => p.check_id === d.check_id && p.kind === d.kind).length >= (d.kind === 'before' ? 8 : 6) ? no(409) : {code: 200};
  if (action === 'photo_add') { mem.photos.push({id: d.id, check_id: d.check_id, kind: d.kind, width: d.width, height: d.height}); return {code: 200}; }
  if (action === 'photo_delete') { const i = mem.photos.findIndex(p => p.id === d.id); const [p] = mem.photos.splice(i, 1); return {code: 200, id: p.id, check_id: p.check_id}; }
  return no(400);
}
const q = v => "'" + String(v).replaceAll("'", "''") + "'";
const rpc = async (name, {p_actor, p_action, p_data}) => {
  assert.equal(name, 'she_theme_api');
  if (!PG) return {data: structuredClone(memory(p_actor, p_action, p_data)), error: null};
  try { return {data: JSON.parse(execFileSync(PG[0], [...PG.slice(1), '-Atqc', `set role service_role;select public.she_theme_api(${q(p_actor)},${q(p_action)},${q(JSON.stringify(p_data))}::jsonb)`], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})), error: null}; }
  catch (e) { return {data: null, error: {code: 'P0001', message: String(e.stderr)}}; }
};
const objects = new Map(), storage = {from: () => ({
  upload: async (p, f) => { objects.set(p, Buffer.from(await f.arrayBuffer())); return {error: null}; },
  download: async p => objects.has(p) ? {data: new Blob([objects.get(p)]), error: null} : {data: null, error: Error('none')},
  remove: async ps => { ps.forEach(p => objects.delete(p)); return {error: null}; },
})};
// ---- the deployed function source, with only the gateway replaced
let handler; let base;
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
{
  let src = ts.transpileModule(fs.readFileSync('supabase/functions/she-v24-theme/index.ts', 'utf8'), {compilerOptions: {target: 'ES2022', module: 'ESNext'}}).outputText;
  src = src.replace(/import \{[^}]*\} from "\.\.\/_shared\/gateway\.ts";/, '').replaceAll('ORIGIN', 'ORIGIN()');
  const send = (req, status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  new Function('ORIGIN', 'db', 'ApiError', 'headers', 'send', 'readBounded', 'authenticate', 'setTrafficService', 'hashToken', 'Deno', src)(
    () => base.slice(0, -1), {rpc, storage}, ApiError, () => ({}), send, async r => r.text(),
    async r => { const a = accounts[(r.headers.get('Authorization') || '').slice(7)]; if (!a) throw new ApiError(401, '로그인이 필요합니다.'); return a; },
    () => {}, async k => createHash('sha256').update(k).digest('hex'), {serve: f => { handler = f; }});
}
const mime = {html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'application/javascript; charset=utf-8'};
const server = http.createServer(async (req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1));
  if (name === 'fn') {
    const parts = []; for await (const c of req) parts.push(c);
    const r = await handler(new Request(base + 'fn', {method: req.method, headers: req.headers, ...(parts.length ? {body: Buffer.concat(parts)} : {})}));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  const file = path.join(process.cwd(), name);
  if (!/^(vendor\/)?[\w.-]+\.(html|js|css)$/.test(name) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type': mime[name.split('.').pop()]}); res.end(fs.readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
base = 'http://127.0.0.1:' + server.address().port + '/';
if (PG) execFileSync(PG[0], [...PG.slice(1), '-qc', `truncate she_v24_theme_issues,she_v24_theme_photos,she_v24_theme_checks,she_v24_theme_forms; insert into she_v24_accounts(id,login_id,display_name,pwd_salt,pwd_hash,role,status,permissions) values('${accounts.viewer.id}','themeviewer','열람','s','h','viewer_admin','approved','{"accident":true}') on conflict do nothing`]);
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome', headless: true, env: {...process.env, LC_ALL: 'C.UTF-8'}, args: ['--no-sandbox', '--disable-dev-shm-usage']});
async function open(who, viewport = {width: 1600, height: 1000}) {
  const context = await browser.newContext({viewport, acceptDownloads: true});
  context.setDefaultTimeout(10000);
  await context.route(u => !u.href.startsWith(base) && !u.protocol.startsWith('blob') && !u.protocol.startsWith('data'), r => r.abort());
  await context.addInitScript(({who, p}) => {
    const permit = (x, m) => x.role === 'super_admin' || (m === 'performance' ? !!(x.permissions.accident || x.permissions.penalty) : x.permissions[m] === true);
    Object.defineProperty(window, 'SHESEC', {writable: false, value: Object.freeze({
      profile: p, permit, canWrite: (x, m) => x.role === 'super_admin' || x.permissions[m + '_write'] === true, guard: async m => ({ok: permit(p, m), profile: p}),
      edge: async (name, o) => {
        if (name !== 'she-v24-theme') throw Error(name);
        const headers = {Authorization: 'Bearer ' + who}; if (o.json) headers['Content-Type'] = 'application/json';
        const r = await fetch('/fn', {method: 'POST', headers, body: o.json ? JSON.stringify(o.json) : o.body});
        if (!r.ok) throw Error((await r.json()).error); return o.binary ? r.blob() : r.json();
      }})});
  }, {who, p: accounts[who]});
  // The page's own CSP only names the live server; the local endpoint is same-origin.
  await context.route('**/theme-check.html', async r => r.fulfill({contentType: 'text/html; charset=utf-8', body: fs.readFileSync('theme-check.html', 'utf8').replace('connect-src ', "connect-src 'self' ")}));
  await context.route('**/she-v24-index.js*', r => r.fulfill({contentType: 'application/javascript', body: ''}));
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && /Content Security/.test(m.text())) errors.push(m.text()); }); page.on('dialog', d => void d.accept());
  return {context, page, errors};
}
async function dummyForm(page, weekly = false) {
  const b64 = await page.evaluate(async weekly => {
    if (!window.PptxGenJS) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = './vendor/pptxgen-4.0.0.bundle.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const x = new window.PptxGenJS(); x.defineLayout({name: 'F', width: 10, height: 7.5}); x.layout = 'F';
    const c = (text, o = {}) => ({text, options: o});
    for (const [i, d] of (weekly ? ['하나', '둘'] : ['월', '화', '수', '목', '금']).entries()) {
      const s = x.addSlide(); s.addText(weekly ? '주간테마점검 체크시트' : '(' + d + '요일)  시험 체크시트', {x: 0, y: .1, w: 6, h: .4}); s.addText('시험 근거 : 예시', {x: .2, y: .5, w: 5, h: .2});
      const rows = [[c(weekly ? '( 가나다라 · 마바사아 ' + d + '  전수점검 )' : '( 시험 테마 ' + d + ' )', {colspan: 10})], [c('현장명'), c('시험 현장'), c('현장소장'), c('홍길동'), c('점검기간'), c('(date)', {colspan: 3}), c('점검자'), c('')],
        [c('No.'), c('점 검 내 용', {colspan: 4}), c('점검수'), c('양호'), c('불량'), c('불합리 내용 및 조치 결과', {colspan: 2})]];
      for (let g = 1; g <= 4; g++) for (let k = 0; k < 3; k++) rows.push([...(k ? [] : [c(String(g), {rowspan: 3})]), c(k ? '      -  세부 ' + g + k : '항목 ' + g, {colspan: 4}), c(''), c(''), c(''), c('', {colspan: 2})]);
      rows.push([c('점 검 사 진', {colspan: 5}), c('조 치 사 진', {colspan: 5})], [c('', {colspan: 5}), c('', {colspan: 5})]);
      s.addTable(rows, {x: .02, y: .87, w: 9.96, colW: [.55, 1.6, .73, 1.33, .97, .57, .57, .57, 1.24, 1.83], rowH: [.4, .3, .3, ...Array(12).fill(.266), .277, 1.5 - i * .05], fontSize: 9});
    }
    return x.write({outputType: 'base64'});
  }, weekly);
  return Buffer.from(b64, 'base64');
}
const shot = (page, name) => OUT ? page.screenshot({path: path.join(OUT, name), fullPage: true}) : null;
let failed = false;
try {
  const {page, errors, context} = await open('owner');
  await page.goto(base + 'theme-check.html');
  await page.getByText("먼저 '양식 등록'으로").waitFor();
  assert.equal(await page.locator('#create').isDisabled(), true); assert.equal(await page.locator('#download').isDisabled(), true);
  const formFile = process.env.THEME_FORM ? fs.readFileSync(process.env.THEME_FORM) : await dummyForm(page);
  await page.setInputFiles('#formFile', {name: 'bad.pptx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a zip')});
  await page.getByText('PPTX 파일을 열 수 없습니다.').waitFor();
  await page.setInputFiles('#formFile', {name: 'form.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: formFile});
  await page.getByText('월~금 양식 등록 완료').waitFor();
  // New sheet: the weekday of the date picks the form.
  await page.locator('#create').click(); await page.locator('#inspector').waitFor();
  const dates = page.locator('#sheet input[type=date]');
  // A past Monday inside the current month when there is one, else the last Monday of the previous month.
  const back = n => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10), monday = back((new Date(today).getUTCDay() + 6) % 7);
  await dates.first().fill(monday); assert.equal(await page.locator('#themePick').inputValue(), 'mon'); assert.equal(await page.locator('#sheet input[type=date]').nth(1).inputValue(), monday);
  await page.locator('.theme-actions .primary').click(); await page.getByText('점검자를 입력하세요.').waitFor();
  assert.deepEqual(await page.locator('#trade, #team, #inspector').evaluateAll(n => n.map(x => x.id)), ['trade', 'inspector']);
  await page.locator('#trade').fill('배관'); await page.locator('#inspector').fill('시험 점검자');
  await page.locator('[data-cell="0t"]').fill('1a2'); assert.equal(await page.locator('[data-cell="0t"]').inputValue(), '12');
  await page.locator('#zone').fill('1F'); await page.locator('#n_teams').fill('2'); await page.locator('#n_good').fill('1'); await page.locator('.theme-actions .primary').first().click(); await page.getByText('양호 + 불량이 점검수(팀)와 같아야 합니다.').waitFor(); await page.locator('#n_bad').fill('1');
  await page.locator('[data-cell="0g"]').fill('11'); await page.locator('[data-cell="0b"]').fill('1');
  const long = '통로 자재 방치 1건 확인, 즉시 정리 후 재발방지 교육 실시함. 다음 점검 시 동일 위치 재확인 예정 & <확인>';
  await page.locator('.theme-note:not(.theme-crew) textarea').first().fill(long); await page.locator('.theme-note:not(.theme-crew) textarea').nth(4).fill('정상');
  // Photos on an unsaved sheet save it first; each is compressed in the browser.
  const photos = await page.evaluate(async () => { const out = []; for (const [w, h, hue] of [[4000, 3000, 20], [3000, 4000, 200]]) { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); for (let i = 0; i < 60000; i++) { x.fillStyle = `hsl(${hue + Math.random() * 60} 60% ${20 + Math.random() * 60}%)`; x.fillRect(Math.random() * w, Math.random() * h, 40, 30); } x.fillStyle = '#fff'; x.fillRect(w * .1, h * .38, w * .8, h * .24); x.fillStyle = '#1b2a6b'; x.font = 'bold ' + Math.round(w * .13) + 'px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('예시 사진', w / 2, h / 2); const b = await c.convertToBlob({type: 'image/jpeg', quality: .95}); out.push([...new Uint8Array(await b.arrayBuffer())]); } return out; });
  const files = photos.map((b, i) => ({name: i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b)}));
  assert.ok(files[0].buffer.length > 1e6, 'test photo is large');
  await page.locator('[data-kind=before] input[type=file]').setInputFiles(files);
  await page.getByText(/사진 2장 저장 완료/).waitFor(); await page.locator('[data-kind=after] input[type=file]').setInputFiles(files[0]); await page.getByText(/사진 1장 저장 완료/).waitFor();
  for (const [k, v] of objects) if (k.startsWith('photos/')) assert.ok(v.length < 200 * 1024 && v[0] === 0xff, k + ' ' + v.length);
  await page.locator('[data-kind=before] input[type=file]').setInputFiles([...files, ...files, ...files, files[0]]); await page.getByText('점검 사진은 8장까지 넣을 수 있습니다. 지금은 6장 더 넣을 수 있습니다.').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.theme-shots img')].every(i => i.naturalWidth > 0));
  assert.equal(await page.locator('#rows tr[data-id]').count(), 1); assert.match(await page.locator('#rows tr').first().innerText(), /2 \/ 1/);
  await shot(page, 'sheet.png');
  // A second sheet without photos on another weekday of the same month.
  const other = [1, 2, 3, 4].map(n => new Date(Date.parse(monday) + n * 864e5).toISOString().slice(0, 10)).find(d => d <= today && d.startsWith(monday.slice(0, 7)));
  let count = 1;
  if (other) { await page.locator('#create').click(); await page.locator('#sheet input[type=date]').first().fill(other); await page.locator('#trade').fill('기계배관 및 덕트 보온공사'); await page.locator('#inspector').fill('둘째 점검자, 셋째 점검자'); await page.locator('.theme-actions .primary').click(); await page.getByText('저장 완료').waitFor(); count = 2; }
  // Edit and conflict.
  assert.deepEqual((await page.locator('#rows tr').first().locator('td').allInnerTexts()).slice(3, 5).map(t => t.trim()), ['배관', '시험 점검자']);
  await page.locator('#rows .theme-link').first().click(); await page.locator('#inspector').fill('수정 점검자'); await page.locator('.theme-actions .primary').click(); await page.getByText('저장 완료').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  assert.equal(dl.suggestedFilename(), '일일테마점검_' + monday.slice(0, 7) + '.pptx');
  const bytes = fs.readFileSync(await dl.path()); if (OUT) fs.writeFileSync(path.join(OUT, 'month.pptx'), bytes);
  const zip = await JSZip.loadAsync(bytes), slides = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  // Dashboard, trend and 실적 list come first (no findings yet), then one sheet per check.
  const texts = async n => [...(await zip.file('ppt/slides/slide' + n + '.xml').async('string')).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
  assert.equal(slides.length, 3 + count); assert.ok((await texts(1)).includes('테마점검 실적 대시보드')); assert.ok(zip.file('ppt/charts/chartTheme1.xml')); assert.ok((await texts(3)).includes('테마점검 실적'));
  const one = await zip.file('ppt/slides/slide4.xml').async('string'), text = [...one.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
  for (const t of ['배관 / 수정 점검자', monday.replaceAll('-', '.'), '12', '11', '정상', long.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')]) assert.ok(text.includes(t), 'slide has ' + t);
  assert.ok(!text.includes('(date)'), 'placeholder replaced'); assert.equal((one.match(/<p:pic[ >]/g) || []).length, 3);
  // pptxgen itself repeats an id in the synthetic form, so only the added pictures are checked.
  const ids = [...one.matchAll(/<p:cNvPr id="(\d+)" name="([^"]*)"/g)], added = ids.filter(m => /^(점검|조치)사진/.test(m[2]));
  assert.equal(added.length, 3); for (const m of added) assert.equal(ids.filter(n => n[1] === m[1]).length, 1, 'unique picture id');
  assert.equal(Object.values(zip.files).filter(f => f.dir).length, 0, 'no folder entries');
  const types = await zip.file('[Content_Types].xml').async('string'); assert.equal((types.match(/\/ppt\/slides\/slide/g) || []).length, 3 + count); assert.match(types, /Extension="jpe?g"/);
  for (const n of Object.keys(zip.files).filter(n => n.endsWith('.rels'))) { const dir = n.replace(/_rels\/[^/]+$/, ''); for (const m of (await zip.file(n).async('string')).matchAll(/Target="([^"]+)"(?![^>]*External)/g)) { const p = m[1].startsWith('/') ? m[1].slice(1) : path.posix.normalize(dir + m[1]); assert.ok(zip.file(p), n + ' → ' + p); } }
  if (other) assert.equal(((await zip.file('ppt/slides/slide5.xml').async('string')).match(/<p:pic[ >]/g) || []).length, 0, 'sheet without photos stays empty');
  // 해당없음 (an empty row on a counted sheet): a diagonal in the three count cells and gray in the rest, in the form and on screen; not on a sheet without counts.
  { const rows = await page.locator('.theme-no').count(), na = page.locator('.theme-na'); assert.equal((one.match(/<a:lnBlToTr /g) || []).length, 3 * (rows - 2)); assert.equal((one.match(/<a:solidFill><a:srgbClr val="EDEDED"\/><\/a:solidFill>\s*(?:<a:extLst.*?<\/a:extLst>\s*)?<\/a:tcPr>/g) || []).length, rows - 2); assert.equal(await na.count(), 5 * (rows - 2));
    assert.ok([...one.matchAll(/<a:tcPr[^>]*>(.*?)<\/a:tcPr>/gs)].filter(m => m[1].includes('lnBlToTr')).every(m => !/<a:ln[LRTB][ >]/.test(m[1].slice(m[1].indexOf('lnBlToTr')))), 'schema order');
    if (other) assert.ok(!(await zip.file('ppt/slides/slide5.xml').async('string')).includes('lnBlToTr'));
    assert.deepEqual(await na.evaluateAll(l => [l.filter(c => getComputedStyle(c).backgroundImage !== 'none').length, l.filter(c => getComputedStyle(c).backgroundColor === 'rgb(237, 237, 237)').length]), [3 * (rows - 2), 2 * (rows - 2)]);
    await shot(page, 'na.png'); const cell = page.locator('[data-cell="1t"]'); await cell.fill('1'); assert.equal(await na.count(), 5 * (rows - 3)); await cell.fill(''); }
  // 불량팀 has its own cell on screen and stands before the finding in the form, which has no such cell.
  // 점검팀 is not shown any more; a value saved earlier survives an edit.
  const kept = mem.checks.find(c => c.no === 'EHS-0'); if (kept) { kept.team = '보관 팀'; await Promise.all([page.waitForResponse(r => r.request().method() === 'POST'), page.locator('#refresh').click()]); await page.waitForTimeout(300); }
  await page.locator('#rows .theme-link').first().click(); await page.locator('.theme-crew textarea').nth(4).fill('홍길동팀'); await page.locator('.theme-actions .primary').click(); await page.getByText('저장 완료').waitFor(); assert.equal(await page.locator('.theme-crew textarea').nth(4).inputValue(), '홍길동팀'); assert.ok(!kept || (kept.team === '보관 팀' && kept.items[4].w === '홍길동팀')); await shot(page, 'team.png');
  // The boxes above the table share their column lines.
  const at = async w => { await page.setViewportSize({width: w, height: 900}); return page.locator('.theme-info .theme-field').evaluateAll(n => [...new Set(n.map(x => Math.round(x.getBoundingClientRect().left)))].length); }, size = page.viewportSize();
  assert.deepEqual([await at(1700), await at(1000)], [4, 2]); await shot(page, 'narrow.png'); await page.setViewportSize(size);
  // Weekly forms: added next to the daily ones, picked for a new sheet, printed on their own slide.
  await page.setInputFiles('#formFile', {name: 'week.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: await dummyForm(page, true)}); await page.getByText('주간 양식 등록 완료').waitFor();
  await page.locator('#create').click(); await page.locator('#sheet input[type=date]').first().fill(monday); assert.deepEqual((await page.locator('#themePick option').allInnerTexts()).slice(4), ['금요일 양식', '주간 · 가나다라 · 마바사아 하나 전수점검', '주간 · 가나다라 · 마바사아 둘 전수점검']);
  await page.locator('#themePick').selectOption({index: 6}); assert.match(await page.locator('.theme-head strong').innerText(), /^주간테마점검/); await page.locator('#themePick').selectOption({index: 1}); assert.match(await page.locator('.theme-head strong').innerText(), /화요일/); await page.locator('#themePick').selectOption({index: 6});
  await page.locator('#inspector').fill('주간 점검자'); await page.locator('.theme-crew textarea').first().fill('가팀'); await page.locator('.theme-note:not(.theme-crew) textarea').first().fill('주간 불합리'); await page.locator('.theme-actions .primary').click(); await page.getByText('저장 완료').waitFor(); await shot(page, 'weekly.png'); assert.match(await page.locator('#rows tr', {hasText: '주간 점검자'}).innerText(), /\[주간\] 가나다라 · 마바사아 둘 전수점검/);
  { const [w] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]), b = fs.readFileSync(await w.path()), z = await JSZip.loadAsync(b), all = await Promise.all(Object.keys(z.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map(n => z.file(n).async('string'))); if (OUT) fs.writeFileSync(path.join(OUT, 'week.pptx'), b);
    assert.equal(all.length, 4 + count); assert.ok(all.some(x => x.includes('주간테마점검 체크시트') && x.includes('마바사아 둘') && x.includes('[가팀] 주간 불합리'))); assert.ok(all.some(x => x.includes('[홍길동팀] 정상'))); }
  await page.locator('#rows tr', {hasText: '주간 점검자'}).locator('.theme-link').click(); await page.locator('.theme-actions .perf-danger').click(); await page.getByText('삭제 완료', {exact: true}).waitFor(); await page.locator('#rows .theme-link').first().click();
  // Full boxes: 8 점검 and 6 조치 photos, no more picker, and in the PPTX every photo inside its half without touching another.
  const pic = k => page.locator('[data-kind=' + k + '] figure'), add = async (k, n) => { await page.locator('[data-kind=' + k + '] input[type=file]').setInputFiles(Array.from({length: n}, (_, i) => files[i % 2])); await page.getByText('사진 ' + n + '장 저장 완료').waitFor({timeout: 40000}); };
  await add('before', 6); await add('after', 5); assert.deepEqual([await pic('before').count(), await pic('after').count(), await page.locator('.theme-drop').count()], [8, 6, 0]);
  await page.waitForFunction(() => [...document.querySelectorAll('.theme-shots img')].every(i => i.naturalWidth > 0)); await shot(page, 'photos14.png');
  { const [w] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]), b = fs.readFileSync(await w.path()), z = await JSZip.loadAsync(b); if (OUT) fs.writeFileSync(path.join(OUT, 'photos14.pptx'), b);
    const x = await z.file('ppt/slides/slide4.xml').async('string'), [W, H] = (await z.file('ppt/presentation.xml').async('string')).match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/).slice(1).map(Number);
    const box = [...x.matchAll(/<p:pic[ >].*?name="(점검|조치)사진 \d+".*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/gs)].map(m => [m[1], ...m.slice(2).map(Number)]); assert.equal(box.length, 14);
    for (const [i, [k, l, t, cw, ch]] of box.entries()) { assert.ok(l >= 0 && t >= 0 && l + cw <= W && t + ch <= H, 'photo on the slide'); assert.equal(k, i < 8 ? '점검' : '조치'); for (const [, l2, t2, w2, h2] of box.slice(i + 1)) assert.ok(l + cw <= l2 || l2 + w2 <= l || t + ch <= t2 || t2 + h2 <= t, 'photos do not overlap'); } }
  // On screen all photos of a side are the same size and undistorted, and the grid has no gap; a click shows the whole photo.
  const tiles = k => page.locator('[data-kind=' + k + '] .theme-shots').evaluate(g => ({w: g.clientWidth - 12, p: [...g.querySelectorAll('img')].map(i => { const b = i.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), getComputedStyle(i).objectFit, Math.round(b.top)].join(); })}));
  for (const [k, cols] of [['before', 4], ['after', 3]]) { const t = await tiles(k), rows = new Map(); for (const p of t.p) { const [w, h, fit, top] = p.split(','); assert.equal(fit, 'cover'); assert.ok(Math.abs(w / h - 4 / 3) < .03); rows.set(top, [...rows.get(top) || [], +w]); } assert.equal(new Set(t.p.map(p => p.split(',')[0])).size, 1); for (const r of rows.values()) { assert.equal(r.length, cols); assert.ok(Math.abs(r.reduce((a, b) => a + b + 6, -6) - t.w) < 6, 'row fills the box'); } }
  await page.locator('[data-kind=before] .theme-open').nth(1).click(); { const i = page.locator('.theme-zoom img'); await i.waitFor(); const [w, h, k] = await i.evaluate(i => [i.clientWidth, i.clientHeight, i.naturalWidth / i.naturalHeight]); assert.ok(Math.abs(w / h / k - 1) < .02, 'whole photo'); } await shot(page, 'full.png'); await page.keyboard.press('Escape'); await page.locator('.theme-zoom').waitFor({state: 'detached'});
  { const src = fs.readFileSync('theme-check-pptx.js', 'utf8'), plan = new Function(src.slice(src.indexOf('  const ratioOf ='), src.indexOf('  function fill(')) + 'return photoPlan;')();
    for (const h of [1180, 1450, 1720, 1980]) for (let k = 1; k <= 8; k++) for (const r of [[4, 3], [3, 4], [4, 3, 3, 4]]) { const l = Array.from({length: k}, (_, i) => ({width: r[i * 2 % r.length], height: r[i * 2 % r.length + 1]})), p = plan(l, 4990, h, 40), tag = [h, k, r].join();
      assert.equal(new Set(p.map(s => Math.round(s.w) + 'x' + Math.round(s.h))).size, 1, 'one size ' + tag); assert.ok(p.every(s => s.x > 39 && s.y > 39 && s.x + s.w < 4951 && s.y + s.h < h - 39), 'inside ' + tag);
      p.forEach((s, i) => assert.ok(Math.abs(l[i].width * (1 - 2 * s.cutX) / (l[i].height * (1 - 2 * s.cutY)) / (s.w / s.h) - 1) < .001, 'undistorted ' + tag)); if (k === 1) assert.ok(p[0].cutX + p[0].cutY < .001); } }
  for (const [k, n] of [['before', 2], ['after', 1]]) for (let i = await pic(k).count(); i > n; i--) { await pic(k).last().locator('button:not(.theme-open)').click(); await page.waitForFunction(([k, i]) => document.querySelectorAll('[data-kind=' + k + '] figure').length === i - 1, [k, i]); await page.getByText('사진 삭제 완료').waitFor(); }
  assert.deepEqual(errors, []); console.log('THEME form, sheet, photos, monthly PPTX PASS');
  // Sheets of the Excel file: samples skipped, wrong rows named, the rest stored, then in the PPTX.
  const book = (checks, issues) => page.evaluate(async ({checks, issues}) => {
    const X = await window.EHSLibs.ensure('xlsx'), wb = X.utils.book_new(), sheet = (name, title, head, rows) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([[title], ['안내'], head, ...rows, ['', '', '', '']]), name);
    sheet('실적 DB', '실적', ['관리번호', '일자', '주차', '요일', '구분', '테마명', '공종', '점검구간', '점검팀', '점검자', '점검수\n(팀)', '양호\n(팀)', '불량\n(팀)', '불량률', '불합리 요약', '사진', '비고', '예시구분'], checks);
    sheet('불합리 DB', '불합리', ['관리번호', '일시', '구분', '테마명', '공종', '위치', '적발자', '적발소속', '내용', '조치사항', '조치상태', '조치담당자', '사진', '비고', '예시구분'], issues);
    return [...new Uint8Array(X.write(wb, {type: 'array', bookType: 'xlsx'}))];
  }, {checks, issues});
  const upload = async bytes => page.setInputFiles('#importFile', {name: 'sheet.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(bytes)});
  const serial = Math.round((Date.parse(monday) - Date.UTC(1899, 11, 30)) / 864e5), theme = (await page.locator('#rows tr').first().locator('td').nth(2).innerText()).trim(), item = (await page.locator('.theme-text').nth(3).innerText()).replace(/^- /, '');
  const row = (n, o = {}) => Object.values({no: 'T-202612-' + n, date: monday, w: 1, d: '월', kind: '일일', theme, trade: '덕트', zone: '2F', team: 'A팀, B팀', who: '점검자' + n, t: 2, g: 1, b: 1, r: .5, s: '요약', p: 'X', m: '', e: '', ...o});
  const find = (n, o = {}) => Object.values({no: 'F-202612-' + n, date: serial, kind: '일일', theme, trade: '덕트', place: '2F', who: '적발', org: '소속', c: item + ' 누락', a: '즉시 조치', st: '종결', mg: '', p: 'X', m: '실적 T-202612-001', e: '', ...o});
  await upload(await book([row('001', {t: 5}), row('001'), row('002', {date: '2026-02-31'})], [find('001', {st: '완료'})]));
  await page.getByText('양호 + 불량이 점검수와 다릅니다.').waitFor(); const problems = await page.locator('#message').innerText(); for (const t of ['4행', '두 번', '날짜를 확인', '조치상태는']) assert.ok(problems.includes(t), t);
  assert.equal(await page.locator('#rows tr[data-id]').count(), count, 'nothing stored from a wrong file');
  const good = await book([row('예시', {no: '예시-1', e: '예시'}), row('001', {theme: theme.replace(' ', '  ')}), row('002', {date: serial, kind: '주간', theme: '주간 테마', trade: ''}), ...Array.from({length: 40}, (_, i) => row(String(i + 10).padStart(3, '0'), {t: 1, g: 1, b: 0, s: ''}))], [find('001'), find('002', {st: '접수', c: 'ZZZ', m: ''})]);
  await upload(good); await page.getByText('가져오기 완료').waitFor(); assert.match(await page.locator('#message').innerText(), /실적 \(추가 42 /); await upload(good); await page.getByText(/그대로 42/).waitFor();
  assert.equal(await page.locator('#rows tr[data-id]').count(), count + 42);
  await page.locator('#rows tr', {hasText: 'T-202612-001'}).locator('.theme-link').click(); assert.match(await page.locator('.theme-note:not(.theme-crew) textarea').nth(3).inputValue(), /누락 → 즉시 조치$/, 'finding placed on its item'); assert.equal(await page.locator('#summary').count(), 0); assert.equal(await page.locator('#remark').count(), 1); await page.locator('.theme-actions .primary').click(); await page.getByText('저장 완료').waitFor(); if (!PG) assert.equal(mem.checks.find(c => c.no === 'T-202612-001').summary, '요약', 'saving keeps the summary from the sheet');
  await page.locator('#tabIssues').click(); assert.equal(await page.locator('#issueRows .theme-link').count(), 2); await page.locator('#issueRows tr', {hasText: 'ZZZ'}).locator('.theme-link').click(); await page.locator('#issue_status').selectOption('조치중'); await page.locator('#issueForm .primary').click(); await page.getByText('저장 완료').waitFor();
  await page.locator('#issueCreate').click(); await page.locator('#issueForm .primary').click(); await page.getByText('내용을 입력하세요.').waitFor(); await page.locator('#issue_content').fill('화면 추가'); await page.locator('#issueForm .primary').click(); await page.getByText('저장 완료').waitFor(); await page.locator('#issueForm .perf-danger').click(); await page.getByText('삭제 완료', {exact: true}).waitFor(); assert.equal(await page.locator('#issueRows .theme-link').count(), 2); await shot(page, 'issues.png');
  await page.locator('#tabBoard').click(); assert.deepEqual((await page.locator('.theme-kpi strong').allInnerTexts()).slice(0, 4), [String(count + 42), '46', '3', '6.5%']); assert.equal(await page.locator('.theme-kpi strong').nth(6).innerText(), '1'); await shot(page, 'board.png');
  { const [d2] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]), b2 = fs.readFileSync(await d2.path()), z2 = await JSZip.loadAsync(b2); if (OUT) fs.writeFileSync(path.join(OUT, 'import.pptx'), b2);
    const all = []; for (let i = 1; z2.file('ppt/slides/slide' + i + '.xml'); i++) all.push((await z2.file('ppt/slides/slide' + i + '.xml').async('string')).replace(/<[^>]+>/g, '|'));
    const has = t => all.filter(x => x.includes(t)).length; assert.equal(all.filter(x => x.includes('점검기간')).length, count + 41, 'one sheet per daily check'); assert.ok(has('총 ' + (count + 42) + '건') >= 2, 'list split over pages'); assert.equal(has('T-202612-049'), 1); assert.equal(has('F-202612-002'), 1); assert.ok(has('6.5%') >= 2); }
  if (process.env.THEME_XLSX) { /* local only: a real workbook */ if (PG) execFileSync(PG[0], [...PG.slice(1), '-qc', 'truncate she_v24_theme_issues,she_v24_theme_photos,she_v24_theme_checks']);
    await page.locator('#tabChecks').click(); await upload(fs.readFileSync(process.env.THEME_XLSX)); await page.getByText('가져오기 완료').waitFor(); console.log(await page.locator('#message').innerText()); await shot(page, 'real-list.png'); await page.locator('#tabBoard').click(); await shot(page, 'real-board.png'); const [d3] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]); await d3.saveAs(path.join(OUT, 'real.pptx')); await browser.close(); server.close(); process.exit(0); }
  // Google Sheet key: made by the super admin, shown once, replaced, revoked.
  await page.locator('#linkOpen').click(); await page.getByRole('button', {name: '키 만들기'}).click(); await page.locator('#linkKey').waitFor(); const made = await page.locator('#linkKey').inputValue(); assert.match(made, /^ehs_[0-9a-f]{64}$/); await shot(page, 'link.png');
  if (!PG) assert.equal(mem.link.hash, createHash('sha256').update(made).digest('hex'));
  await page.locator('#linkPanel').getByRole('button', {name: '닫기'}).click(); await page.locator('#linkOpen').click(); await page.getByText('아직 시트에서 받은 내용이 없습니다.').waitFor(); assert.equal(await page.locator('#linkKey').count(), 0);
  await page.getByRole('button', {name: '새 키로 바꾸기'}).click(); await page.locator('#linkKey').waitFor(); assert.notEqual(await page.locator('#linkKey').inputValue(), made); await page.getByRole('button', {name: '연동 중지'}).click(); await page.getByRole('button', {name: '키 만들기'}).waitFor(); await page.locator('#linkOpen').click();
  await page.locator('#tabChecks').click(); await page.locator('#rows tr', {hasText: '수정 점검자'}).locator('.theme-link').click();
  assert.deepEqual(errors, []); console.log('THEME sheet import, findings, dashboard, report slides PASS');
  // Viewer: reads and downloads, never edits.
  const v = await open('viewer'); await v.page.goto(base + 'theme-check.html'); if (!monday.startsWith(today.slice(0, 7))) { await v.page.locator('#month').fill(monday.slice(0, 7)); await v.page.locator('#month').dispatchEvent('change'); }
  assert.equal(await v.page.locator('#importOpen').isVisible(), false); assert.equal(await v.page.locator('#linkOpen').isVisible(), false); await v.page.locator('#rows tr', {hasText: '수정 점검자'}).locator('.theme-link').click(); await v.page.locator('.theme-paper').waitFor();
  assert.equal(await v.page.locator('#create').isVisible(), false); assert.equal(await v.page.locator('#formOpen').isVisible(), false); assert.equal(await v.page.locator('#sheet button:not(.theme-open)').count(), 0); assert.equal(await v.page.locator('.theme-pick input:visible, #dropChecks:visible').count(), 0); assert.equal(await v.page.locator('#sheet input[type=file]').count(), 0); assert.equal(await v.page.locator('[data-cell="0t"]').getAttribute('readonly'), '');
  assert.equal(await v.page.evaluate(async () => (await fetch('/fn', {method: 'POST', headers: {Authorization: 'Bearer viewer', 'Content-Type': 'application/json'}, body: '{"action":"save","check_from":"2026-12-01","check_to":"2026-12-01","inspector":"x"}'})).status), 403);
  assert.equal(await v.page.evaluate(async () => (await fetch('/fn', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"action":"list"}'})).status), 401);
  assert.deepEqual(v.errors, []); await v.context.close();
  // Bad requests are refused before they reach the database, and phones cannot fetch the form file.
  const post = (body, ua = 'x') => handler(new Request(base + 'fn', {method: 'POST', headers: {Authorization: 'Bearer owner', 'Content-Type': 'application/json', 'User-Agent': ua}, body}));
  assert.equal((await post('{')).status, 400); assert.equal((await post('[]')).status, 400); assert.equal((await post('{"action":"photo_add"}')).status, 400);
  assert.equal((await post(JSON.stringify({action: 'form_view', id: crypto.randomUUID()}), 'iPhone Mobile')).status, 403);
  // Phone: no download, no sideways scroll.
  const m = await open('owner', {width: 390, height: 844}); await m.page.goto(base + 'theme-check.html'); if (!monday.startsWith(today.slice(0, 7))) { await m.page.locator('#month').fill(monday.slice(0, 7)); await m.page.locator('#month').dispatchEvent('change'); }
  await m.page.locator('#rows tr', {hasText: '수정 점검자'}).locator('.theme-link').click(); await m.page.locator('.theme-paper').waitFor(); assert.equal(await m.page.locator('#download').isVisible(), false); assert.ok(await m.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'no overflow'); await m.page.locator('.theme-sort-phone[data-sort=rows]').click(); assert.match(await m.page.locator('.theme-sort-phone[data-sort=rows]').innerText(), /▲/); await shot(m.page, 'phone.png'); assert.ok(await m.page.locator('#rows .theme-pick input').first().isVisible()); await m.context.close();
  // Photo and sheet delete.
  await page.locator('[data-kind=after] figure > button:not(.theme-open)').click(); await page.getByText('사진 삭제 완료').waitFor(); assert.equal([...objects.keys()].filter(k => k.startsWith('photos/')).length, 2);
  await page.locator('.theme-actions .perf-danger').click(); await page.getByText('삭제 완료', {exact: true}).waitFor(); assert.equal(await page.locator('#rows tr[data-id]').count(), count + 41);
  // Several rows at once: the finding tied to a deleted check goes too, a refused row is named and the rest is deleted.
  const n0 = count + 41, rowOf = no => page.locator('#rows tr', {hasText: no}), left = () => page.locator('#rows tr[data-id]').count(); assert.equal(await page.locator('#dropChecks').isDisabled(), true);
  // 관리번호 sort: up, down, up; ticks stay on their rows and the default order is by date.
  const nos = root => page.locator(root + ' td[data-label=관리번호]').allInnerTexts(), up = l => [...l].sort((a, b) => a.localeCompare(b, 'ko', {numeric: true})), first = await nos('#rows'), sort = page.locator('th [data-sort=rows]');
  assert.match(await sort.innerText(), /↕/); await sort.click(); assert.deepEqual(await nos('#rows'), up(first)); assert.equal(await page.locator('th[aria-sort=ascending]').count(), 1);
  await rowOf('T-202612-010').locator('input').check(); await sort.click(); assert.deepEqual(await nos('#rows'), up(first).reverse()); assert.ok(await rowOf('T-202612-010').locator('input').isChecked()); await shot(page, 'sort.png'); await sort.click(); assert.deepEqual(await nos('#rows'), up(first)); await rowOf('T-202612-010').locator('input').uncheck();
  await rowOf('T-202612-001').locator('input').check(); await rowOf('T-202612-010').locator('input').check(); assert.equal(await page.locator('#dropChecks').innerText(), '선택 삭제 (2)'); assert.equal(await page.locator('#pickChecks').evaluate(n => n.indeterminate), true); await shot(page, 'pick.png');
  await page.locator('#dropChecks').click(); await page.getByText('삭제 완료 (실적 2건, 불합리 1건)').waitFor(); assert.equal(await left(), n0 - 2); assert.equal(await page.locator('#dropChecks').innerText(), '선택 삭제');
  await page.route('**/fn', async r => { if (/"action":"delete"/.test(r.request().postData() || '') && !globalThis.once) { globalThis.once = true; await r.fulfill({status: 409, contentType: 'application/json', body: '{"error":"먼저 수정"}'}); } else await r.continue(); });
  await rowOf('T-202612-011').locator('input').check(); await rowOf('T-202612-012').locator('input').check(); await page.locator('#dropChecks').click(); await page.getByText(/1건 삭제, 1건은 삭제하지 못했습니다/).waitFor(); assert.equal(await left(), n0 - 3); await page.unroute('**/fn');
  await page.locator('#tabIssues').click(); assert.equal(await page.locator('#issueRows .theme-link').count(), 1); await page.locator('#pickIssues').check(); await page.locator('#dropIssues').click(); await page.getByText('삭제 완료 (불합리 1건)').waitFor(); assert.equal(await page.locator('#issueRows .theme-link').count(), 0); assert.equal(await page.locator('#pickIssues').isDisabled(), true);
  if (!PG) assert.equal(mem.checks.filter(c => c.gone).length, 5);
  await page.goto(base + 'performance.html'); await page.locator('#themeOpen').click(); await page.waitForURL('**/theme-check.html'); await context.close();
  console.log('THEME viewer, phone, delete, menu PASS');
} catch (e) { console.error(e); for (const p of browser.contexts().flatMap(c => c.pages())) console.error('message:', await p.locator('#message').innerText().catch(() => '')); failed = true; } finally { await browser.close(); server.close(); }
if (failed) process.exitCode = 1;

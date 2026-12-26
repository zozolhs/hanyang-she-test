// 현장기준 hub (OPS, 안전자료실) and the 안전자료실 page on PC and phone: real compression in the real
// worker under the page's own CSP, register, search, view, edit, delete, roles.
// The session script is replaced by a stub with an in-memory server; nothing reaches the live server.
// Optional: SL_OUT=<directory for screenshots>.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core');
const root = process.cwd(), OUT = process.env.SL_OUT;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp'};
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, {'Content-Type': types[path.extname(f)] || 'application/octet-stream'}).end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}/`;
const stub = role => `(()=>{const profile={status:"approved",role:"${role}",name:"시험",permissions:{}};window.store=[];window.calls=[];window.failUpload=0;
const listed=["OPS 시험 기준"].map((t,i)=>({document_no:"안전-0"+(i+1),category:"안전",title:t,revision:"Rev.08",printed_page:1,pdf_page:1}));
window.SHESEC={profile,permit:()=>true,guard:async()=>({ok:true,profile}),routineCheckDue:()=>false,edge:async(name,o)=>{
 if(name==="she-v24-site-standards")return {rows:listed};if(name!=="she-v24-safety-library")throw Error(name);
 if(o.body){const f=o.body,file=f.get("file");window.calls.push("upload");if(window.failUpload&&window.calls.filter(x=>x==="upload").length===window.failUpload)throw Error("시험 오류");
  store.unshift({id:f.get("id"),title:f.get("title"),doc_date:f.get("doc_date"),mime:file.type,width:+f.get("width"),height:+f.get("height"),file_size:file.size,source_size:+f.get("source_size"),thumb:f.get("thumb"),revision:1,file});return {id:f.get("id")};}
 const x=o.json,r=store.find(v=>v.id===x.id);window.calls.push(x.action);
 if(x.action==="list"){const m=store.filter(v=>!x.search||v.title.includes(x.search));return {rows:m.slice(x.offset,x.offset+24),total:m.length,page:24};}
 if(x.action==="view")return r.file;
 if(x.action==="update"){Object.assign(r,{title:x.title,doc_date:x.doc_date,revision:r.revision+1});return {row:{...r}};}
 if(x.action==="delete"){store.splice(store.indexOf(r),1);return {id:x.id};}}};})();`;
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : fs.existsSync('/opt/pw-browsers/chromium') ? {executablePath: '/opt/pw-browsers/chromium'} : {channel: 'chrome'});
async function open(role, viewport) {
  const context = await browser.newContext({viewport}), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  page.on('console', m => { if (/Content Security Policy|AVIF unavailable/.test(m.text())) errors.push(m.text()); });
  await context.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('blob:') || u.startsWith('data:')) return r.continue();
    if (!u.startsWith(site)) return r.abort();
    if (u.includes('/she-v24-index.js')) return r.fulfill({contentType: 'text/javascript', body: stub(role)});
    if (u.includes('/she-watermark.js')) return r.fulfill({contentType: 'text/javascript', body: ''});
    return r.continue(); });
  return {context, page, errors};
}
// A sheet with small Korean text and a noisy "photo", 1500x2100 PNG. Larger real files only take longer.
async function samples() {
  const p = await browser.newPage({viewport: {width: 750, height: 1050}, deviceScaleFactor: 2});
  await p.setContent(`<body style="margin:0;font-family:sans-serif;background:#fff"><h1 style="background:#16286e;color:#fff;margin:0;padding:20px">고소작업 안전수칙</h1><canvas width=700 height=300 style="margin:20px"></canvas>${'<p style="font-size:11px;margin:4px 20px">안전대는 체결 후 작업을 시작하고 작업발판 폭 40cm 이상을 유지합니다.</p>'.repeat(24)}<script>const x=document.querySelector('canvas').getContext('2d');for(let i=0;i<3000;i++){x.fillStyle='hsl('+i*7%360+' 60% '+(30+i%50)+'%)';x.beginPath();x.arc(i*37%700,i*53%300,3+i%19,0,7);x.fill();}</script>`);
  const sheet = await p.screenshot(); await p.setViewportSize({width: 300, height: 200});
  const small = await p.screenshot({type: 'jpeg', quality: 90}); await p.close();
  return {sheet, small};
}
try {
  const {sheet, small} = await samples();
  await Promise.all([['pc', {width: 1440, height: 900}], ['mobile', {width: 390, height: 844}]].map(async ([device, viewport]) => {
    const {context, page, errors} = await open('super_admin', viewport), shot = n => OUT && page.screenshot({path: path.join(OUT, `${device}-${n}.png`), fullPage: true});
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), device + ' sideways scroll');
    // 자료실 > 현장기준 > OPS / 안전자료실
    await page.goto(site + 'ehs-preview.html?module=library'); await page.locator('#cards .card', {hasText: '현장기준'}).click();
    await page.waitForURL('**module=standards**'); await page.locator('#cards .card').nth(1).waitFor();
    assert.deepEqual(await page.locator('#cards .card h3').allTextContents(), ['OPS', '안전자료실']); await noOverflow(); await shot('hub');
    await page.locator('#cards .card', {hasText: 'OPS'}).first().click(); await page.waitForURL('**/site-standards.html**');
    await page.getByText('OPS 시험 기준').waitFor(); assert.equal(await page.locator('h1:visible').innerText(), 'OPS'); await shot('ops');
    await page.locator('.crumb a', {hasText: '현장기준'}).click(); await page.waitForURL('**module=standards**');
    await page.locator('#cards .card', {hasText: '안전자료실'}).click(); await page.waitForURL('**/safety-library.html**');
    await page.getByText('등록된 안전자료가 없습니다.').waitFor();
    // 등록
    await page.locator('#slNew').click(); assert.equal(await page.locator('#slSave').isDisabled(), true);
    await page.locator('#slFile').setInputFiles([{name: '고소작업 안전수칙.png', mimeType: 'image/png', buffer: sheet}, {name: '개구부.jpg', mimeType: 'image/jpeg', buffer: small}, {name: '깨진파일.png', mimeType: 'image/png', buffer: Buffer.from('not an image at all')}]);
    await page.waitForFunction(() => document.querySelectorAll('.sl-pick-state strong').length === 2 && document.querySelector('.sl-pick-state.error') && !document.getElementById('slSave').disabled, null, {timeout: 100000});
    assert.match(await page.locator('.sl-pick-state.error').innerText(), /이미지를 읽을 수 없습니다/); await noOverflow(); await shot('editor');
    await page.locator('.sl-pick', {has: page.locator('.error')}).getByText('빼기').click();
    // One upload fails: the other stays registered and only the failed one is sent again.
    await page.evaluate(() => { window.failUpload = 2; }); await page.locator('#slSave').click(); await page.getByText('시험 오류').waitFor();
    assert.equal(await page.locator('.sl-pick').count(), 1); await page.locator('#slSave').click(); await page.getByText('1건을 등록했습니다.').waitFor();
    const rows = await page.evaluate(() => store.map(({file, thumb, ...r}) => ({...r, thumbSize: thumb.length})));
    assert.deepEqual(rows.map(r => r.title), ['고소작업 안전수칙', '개구부']);
    const big = rows[0]; assert.equal(big.mime, 'image/avif'); assert.deepEqual([big.width, big.height], [1371, 1920]);
    assert.ok(big.file_size < big.source_size * 0.2, 'at least 80% smaller: ' + big.source_size + ' -> ' + big.file_size); assert.ok(rows.every(r => r.thumbSize < 60000));
    console.log(`${device}: ${big.source_size} -> ${big.file_size} bytes`);
    await noOverflow(); await shot('list');
    // 검색, 보기, 확대, 수정, 삭제
    await page.locator('#slSearch').fill('개구부'); await page.locator('#slSearchForm [type=submit]').click(); await page.getByText('검색 결과 1건').waitFor(); await page.locator('#slReset').click(); await page.getByText('전체 2건').waitFor();
    await page.locator('.sl-card').first().click(); await page.locator('#slImage').waitFor(); assert.equal(await page.locator('#slImage').evaluate(i => i.naturalWidth), 1371); await noOverflow(); await shot('detail');
    // 압축된 이미지에서도 글자 획이 남아 있다: strong contrast inside a line of small text.
    const contrast = await page.locator('#slImage').evaluate(i => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(40, 1000, 600, 300).data; let lo = 255, hi = 0; for (let k = 0; k < d.length; k += 4) { lo = Math.min(lo, d[k]); hi = Math.max(hi, d[k]); } return hi - lo; });
    assert.ok(contrast > 180, 'text contrast ' + contrast);
    await page.locator('#slZoom').click(); assert.equal(await page.locator('#slZoom').innerText(), '화면 맞춤');
    await page.locator('#slEdit').click(); await page.locator('#slEditForm [name=title]').fill('수정 제목'); await page.locator('#slEditForm [type=submit]').click(); await page.getByText('수정했습니다.').waitFor(); assert.equal(await page.locator('#slTitle').innerText(), '수정 제목');
    await page.locator('#slDelete').click(); await page.getByText('삭제했습니다.').waitFor(); assert.equal(await page.locator('.sl-card').count(), 1);
    assert.deepEqual(errors, []); await context.close();
    // 일반 계정은 열람만
    const w = await open('worker', viewport); await w.page.goto(site + 'safety-library.html'); await w.page.getByText('등록된 안전자료가 없습니다.').waitFor(); assert.equal(await w.page.locator('#slNew').isHidden(), true); assert.deepEqual(w.errors, []); await w.context.close();
    console.log(`PASS ${device}: hub, OPS, register, retry, search, view, edit, delete, worker read-only`);
  }));
} finally { await browser.close(); server.close(); }

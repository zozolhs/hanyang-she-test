// 커뮤니티: 공지사항만 남았는지 PC와 모바일에서 확인한다 (건의·소통 제거, 2026-12-26).
// The session script is replaced by a stub, so nothing reaches the live server.
// Optional: NOTICE_OUT=<directory for screenshots>.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core');
const root = process.cwd(), OUT = process.env.NOTICE_OUT;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'};
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, {'Content-Type': types[path.extname(f)] || 'application/octet-stream'}).end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}/`;
const stub = role => `(()=>{const profile={status:"approved",role:"${role}",name:"시험",permissions:{}};const posts=[];window.calls=[];
window.SHESEC={profile,permit:()=>true,guard:async()=>({ok:true,profile}),routineCheckDue:()=>false,community:async(action,d)=>{window.calls.push([action,d]);
 if(d.board!=="announcements")throw Error("removed board called");const p=posts.find(x=>x.id===d.id);
 if(action==="list")return {posts,total:posts.length,counts:{received:posts.length,review:0,done:0}};
 if(action==="create"){posts.push({id:"p1",category:d.category,title:d.title,body:d.body,author_name:"시험",status:"received",pinned:false,views:0,created_at:"2026-12-26T00:00:00Z",version:1});return {id:"p1",notification:"not_requested"};}
 if(action==="detail")return {post:{...p,can_edit:true,can_delete:true},comments:[],comment_total:0,can_manage:profile.role==="super_admin"};
 if(action==="edit"){Object.assign(p,{title:d.title,body:d.body,version:p.version+1});return {ok:true};}
 if(action==="manage"){p.pinned=d.pinned;p.version++;return {ok:true};}
 if(action==="delete"){posts.splice(0);return {ok:true};}throw Error(action);}};})();`;
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : fs.existsSync('/opt/pw-browsers/chromium') ? {executablePath: '/opt/pw-browsers/chromium'} : {channel: 'chrome'});
async function open(role, viewport) {
  const context = await browser.newContext({viewport}), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.route('**/*', r => !r.request().url().startsWith(site) ? r.abort() : r.request().url().includes('/she-v24-index.js') ? r.fulfill({contentType: 'text/javascript', body: stub(role)}) : r.request().url().includes('/she-watermark.js') ? r.fulfill({contentType: 'text/javascript', body: ''}) : r.continue());
  return {context, page, errors};
}
try {
  for (const [device, viewport] of [['pc', {width: 1440, height: 900}], ['mobile', {width: 390, height: 844}]]) {
    const {context, page, errors} = await open('super_admin', viewport), shot = n => OUT && page.screenshot({path: path.join(OUT, `${device}-${n}.png`)});
    await page.goto(site + 'ehs-preview.html?module=community'); await page.locator('#cards .card').first().waitFor();
    assert.deepEqual(await page.locator('#cards .card h3').allTextContents(), ['공지사항']); await shot('hub');
    await page.locator('#cards .card').click(); await page.locator('#listing').waitFor();
    await page.getByText('등록된 게시글이 없습니다.').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /건의|소통|익명|댓글/);
    // 공지 등록, 수정, 고정, 삭제가 그대로 된다.
    await page.locator('#write').click(); await page.locator('#subject').fill('시험 공지'); await page.locator('#body').fill('본문'); await page.locator('#postForm [type=submit]').click();
    await page.getByText('게시글을 저장했습니다.').waitFor(); assert.equal(await page.locator('#postTitle').innerText(), '시험 공지');
    await page.locator('#edit').click(); await page.locator('#subject').fill('수정 공지'); await page.locator('#postForm [type=submit]').click();
    await page.locator('#postTitle', {hasText: '수정 공지'}).waitFor();
    await page.locator('#pinned').check(); await page.locator('#manageForm button').click(); await page.getByText('관리 내용을 저장했습니다.').waitFor();
    await page.locator('#back').click(); await page.getByText('[고정] 수정 공지').waitFor();
    assert.equal(await page.locator('#rows td').count(), await page.locator('thead th').count()); await shot('list');
    await page.locator('.post-link').click(); await page.locator('#remove').click(); await page.getByText('게시글을 삭제했습니다.').waitFor();
    // 예전 주소는 열리지 않는다.
    for (const [url, box, text] of [['community.html?board=suggestions', '#denied', '존재하지 않는 게시판입니다.'], ['community.html?board=communication', '#denied', '존재하지 않는 게시판입니다.'], ['ehs-preview.html?module=suggestions', '#access', '존재하지 않는 업무 모듈입니다.'], ['ehs-preview.html?module=communication', '#access', '존재하지 않는 업무 모듈입니다.']]) {
      await page.goto(site + url); await page.locator(box, {hasText: text}).waitFor(); assert.equal(await page.locator('#app').isHidden(), true);
      assert.deepEqual(await page.evaluate(() => window.calls), []);
    }
    assert.deepEqual(errors, []); await context.close();
    const worker = await open('worker', viewport); await worker.page.goto(site + 'community.html?board=announcements'); await worker.page.getByText('등록된 게시글이 없습니다.').waitFor();
    assert.equal(await worker.page.locator('#write').isHidden(), true); assert.deepEqual(worker.errors, []); await worker.context.close();
    console.log(`PASS ${device}: notice board only, write/edit/pin/delete, removed boards blocked, worker read-only`);
  }
} finally { await browser.close(); server.close(); }

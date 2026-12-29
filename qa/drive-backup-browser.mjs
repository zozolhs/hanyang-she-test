// 설정 > 구글 드라이브 백업: 복구 열쇠 저장 -> 연결 키 -> 상태 -> 받은 백업 파일 확인. 서버는 흉내, 암호화는 진짜 코드.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import zlib from 'node:zlib';
const {chromium} = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('playwright-core');
const server = http.createServer(async (req, res) => { try { const name = new URL(req.url, 'http://localhost').pathname.slice(1); if (!/^[A-Za-z0-9_.-]+\.(html|css|js)$/.test(name)) { res.writeHead(404).end(); return; } const body = await fs.readFile(name); res.writeHead(200, {'Content-Type': (name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html') + '; charset=utf-8'}); res.end(body); } catch { res.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port + '/';
const b = await chromium.launch({executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, env: {...process.env, LC_ALL: 'C.UTF-8'}, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const day = n => new Date(Date.now() - n * 86400000).toISOString();
async function open(options = {}) {
  const c = await b.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...options});
  await c.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await c.addInitScript(() => {
    let logged = false; window.__calls = []; window.__link = null;
    const profile = () => ({id: 'owner', name: '본인', role: 'super_admin', status: 'approved', permissions: {safety: true}, maintenance: false});
    window.SHESEC = {guard: async () => logged ? {ok: true, profile: profile()} : {ok: false, reason: 'login'}, permit: p => !!p, canWrite: () => true,
      login: async () => { logged = true; sessionStorage.setItem('she_v24_opaque_session_test', 'qa-token'); return profile(); }, logout: async () => { logged = false; },
      users: async () => [], registrationStatus: async () => ({enabled: false}), adminAccessSnapshot: async () => [], connectedUsers: async () => [], securityEvents: async () => [],
      edge: async (name, {json}) => { window.__calls.push([name, json]); if (json.action === 'create') { window.__link = {created_at: new Date().toISOString()}; return {link: window.__link, key: 'ehsb_' + 'ab'.repeat(32)}; } if (json.action === 'revoke') window.__link = null; return {link: window.__link}; }};
  });
  const p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => void d.accept());
  await p.goto(base + 'index.html', {waitUntil: 'domcontentloaded'});
  await p.locator('#sheGateName').fill('qa-user'); await p.locator('#sheGateBirth').fill('qa123456'); await p.locator('#sheGateSubmit').click();
  await p.waitForFunction(() => document.body.classList.contains('she-portal-active'));
  await p.evaluate(() => window.SHEIndex.openModule('admin')); await p.locator('#sheSecureAdmin').waitFor({state: 'visible'});
  await p.evaluate(() => document.getElementById('sheSettingsPermission')?.click());
  assert.equal(await p.evaluate(() => !!window.EHSDriveBackup), false, 'loaded only when used');
  await p.locator('#sheDriveBackupButton').click();
  return {c, p, errors, panel: p.locator('#sheDriveBackup')};
}
try {
  const {p, errors, panel} = await open(), shot = n => process.env.SHOT_DIR && panel.screenshot({path: process.env.SHOT_DIR + '/' + n + '.png'});
  const click = name => panel.getByRole('button', {name, exact: true}).click(), says = t => p.waitForFunction(x => document.getElementById('sheDriveBackup')?.innerText.includes(x), t);
  await says('아직 연결되지 않았습니다'); await shot('1-start');
  const wait = p.waitForEvent('download'); await click('연결 만들기'); const file = await wait;
  assert.match(file.suggestedFilename(), /^EHS_백업_복구열쇠_\d{4}-\d\d-\d\d\.txt$/); const keyPath = await file.path(), keyText = await fs.readFile(keyPath, 'utf8');
  assert.match(keyText, /BEGIN PRIVATE KEY/); await says('복구 열쇠 파일을 저장했고'); await shot('2-key');
  const next = panel.getByRole('button', {name: '연결 키 만들기'}); assert.equal(await next.isDisabled(), true, 'the key file must be confirmed first');
  await panel.locator('input[type=checkbox]').check(); await next.click(); await says('다시 볼 수 없습니다'); await shot('3-link');
  const sent = (await p.evaluate(() => window.__calls)).find(c => c[1].action === 'create')[1]; assert.deepEqual(Object.keys(sent).sort(), ['action', 'public_key'], 'only the public key leaves the browser');
  await click('키 복사'); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'ehsb_' + 'ab'.repeat(32));
  // 상태 표시
  await p.evaluate(a => { window.__link = {created_at: a, last_at: a, last_result: {rows: 2247, bytes: 12000000, files: 61, files_left: 0, kept: 30}, error_at: a, error: '시험 <b>오류</b>'}; }, day(3));
  await click('닫기'); await p.locator('#sheDriveBackupButton').click(); await says('이틀 넘게 백업이 없습니다'); await says('2,247행(11.4MB), 첨부 61개, 보관 중인 백업 30일치'); await says('<b>오류</b>'); await shot('4-status');
  // 받은 백업 확인: 서버와 같은 형식의 파일을 만들어 넣는다.
  const pub = crypto.createPublicKey({key: Buffer.from(sent.public_key, 'base64'), format: 'der', type: 'spki'});
  const seal = (text, label) => { const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), e = crypto.createCipheriv('aes-256-gcm', k, iv); e.setAAD(Buffer.from(label)); const body = Buffer.concat([e.update(zlib.gzipSync(text)), e.final(), e.getAuthTag()]), w = crypto.publicEncrypt({key: pub, oaepHash: 'sha256', padding: crypto.constants.RSA_PKCS1_OAEP_PADDING}, k); return Buffer.concat([Buffer.from('EHSB1\n'), Buffer.from([w.length >> 8, w.length & 255]), w, iv, body]); };
  const {default: JSZip} = await import(createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json').resolve('jszip'));
  const lines = '{"t":"public.she_v24_roster_workers","r":{"uid":"1","name":"가상"}}', build = async sha => { const z = new JSZip(); z.file('part-0000.ehsb', seal(JSON.stringify({run: 'r1', at: day(0), parts: 1, tables: {'public.she_v24_roster_workers': 1}, sha256: [sha], files: []}), 'manifest')); z.file('part-0001.ehsb', seal(lines, 'r1/1')); return z.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}); };
  const sha = crypto.createHash('sha256').update(lines).digest('hex');
  await click('백업 파일 확인'); await click('확인하기'); await says('모두 고르세요');
  await panel.locator('input[type=file]').nth(1).setInputFiles({name: 'key.txt', mimeType: 'text/plain', buffer: Buffer.from(keyText)});
  await panel.locator('input[type=file]').nth(0).setInputFiles({name: 'a.zip', mimeType: 'application/zip', buffer: await build('0'.repeat(64))}); await click('확인하기'); await says('내용이 저장할 때와 다릅니다');
  await panel.locator('input[type=file]').nth(0).setInputFiles({name: 'a.zip', mimeType: 'application/zip', buffer: await build(sha)}); await click('확인하기'); await says('정상입니다.'); await says('명단 1명'); await shot('5-check');
  await click('돌아가기'); await says('마지막 백업'); await click('백업 중지'); await says('백업을 중지했습니다');
  assert.deepEqual(errors, []);
  const m = await open({viewport: {width: 390, height: 844}, userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile'});
  await m.p.waitForFunction(() => document.getElementById('sheDriveBackup')?.innerText.includes('PC에서 할 수 있습니다')); assert.equal(await m.panel.getByRole('button', {name: '연결 만들기'}).count(), 0); assert.deepEqual(m.errors, []);
  console.log('PASS drive backup settings panel');
} finally { await b.close(); server.close(); }

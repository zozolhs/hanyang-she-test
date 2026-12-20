// Behaviour test (real browser, real sw.js): versioned scripts/styles are served from the
// service-worker cache on the next visit; pages, unversioned files and server calls are not.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', webp: 'image/webp'};
const hits = [];
const server = http.createServer(async (q, res) => { try { hits.push(q.url); const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); if (p.includes('..')) throw 0; const b = await fs.readFile(path.join(process.cwd(), p)); res.writeHead(200, {'Content-Type': types[p.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-cache'}); res.end(b); } catch { res.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
let passed = 0; const ok = n => { passed++; console.log('PASS ' + n); };
try {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(t => { sessionStorage.setItem('she_v24_opaque_session_test', t); sessionStorage.setItem('ehs_sw_test', '1'); }, 'a'.repeat(43));
  const api = [];
  await c.route(/supabase\.co|posthog|jsdelivr|netlify/, r => r.abort());
  await c.route(/supabase\.co\/functions\/v1\/she-v24-auth/, r => { api.push(r.request().url()); return r.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({account: {id: 'qa', name: '검증', role: 'super_admin', status: 'approved', permissions: {}}, ok: true})}); });
  await c.route(/supabase\.co\/functions\/v1\/she-v24-(?!auth)[a-z0-9-]+/, r => { api.push(r.request().url()); return r.fulfill({status: 200, contentType: 'application/json', body: '{}'}); });
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + 'nonconformity.html');
  await p.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, {timeout: 10000});
  await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(800); // first controlled visit fills the cache
  const firstApi = api.length;
  hits.length = 0;
  await p.reload(); await p.waitForTimeout(1200);
  const controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
  assert.ok(controlled, 'page controlled by sw.js');
  const versioned = hits.filter(u => /[?&]v=/.test(u) && /\.(js|css)\?/.test(u));
  assert.deepEqual(versioned, [], 'versioned files served from the cache: ' + versioned.join(', '));
  assert.ok(hits.some(u => u.startsWith('/nonconformity.html')), 'page itself still fetched from the server');
  ok('repeat visit: versioned scripts/styles from cache, page from server');
  assert.ok(api.length > firstApi, 'server calls still go out on every visit');
  const cached = await p.evaluate(async () => (await (await caches.open('ehs-static-v1')).keys()).map(r => new URL(r.url).pathname + new URL(r.url).search));
  assert.ok(cached.length > 0 && cached.every(u => /\.(js|css|svg|webp|png|woff2?)\?v=|^\/vendor\//.test(u)), 'only versioned static files cached: ' + cached.join(', '));
  assert.ok(!cached.some(u => u.endsWith('.html') || u.includes('sw.js')), 'no pages cached');
  ok('cache holds only versioned static files; server calls never cached');
  assert.deepEqual(errors, []);
  await c.close();
  console.log('STATIC_CACHE_BROWSER ' + passed + ' checks');
} finally { await browser.close(); server.close(); }

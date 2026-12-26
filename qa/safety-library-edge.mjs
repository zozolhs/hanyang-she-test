// she-v24-safety-library with an in-memory database and storage: roles, input checks, retry, cleanup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const ts = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('typescript');
let handler, account, rows = [], files = new Map(), failInsert = false, failRemove = false;
const query = table => { const f = []; let op = 'select', value, from = 0, to = 1e9;
  const run = one => { assert.equal(table, 'she_v24_safety_library'); let hit = rows.filter(r => f.every(t => t(r)));
    if (op === 'insert') { if (failInsert) return {error: {code: 'XX'}}; if (rows.some(r => r.id === value.id)) return {error: {code: '23505'}}; rows.push({revision: 1, ...value}); return {error: null}; }
    if (op === 'update') hit.forEach(r => Object.assign(r, value)); if (op === 'delete') rows = rows.filter(r => !hit.includes(r));
    return one ? {data: hit[0] || null, error: null} : {data: hit.slice(from, to + 1), count: hit.length, error: null}; };
  const q = {select: () => q, insert: v => (op = 'insert', value = v, q), update: v => (op = 'update', value = v, q), delete: () => (op = 'delete', q), order: () => q, range: (a, b) => (from = a, to = b, q),
    eq: (k, v) => (f.push(r => r[k] === v), q), ilike: (k, v) => (f.push(r => r[k].includes(v.slice(1, -1).replace(/\\(.)/g, '$1'))), q), maybeSingle: async () => run(true), then: (a, b) => Promise.resolve(run(false)).then(a, b)};
  return q; };
class ApiError extends Error { constructor(status, m) { super(m); this.status = status; } }
globalThis.__gw = {ORIGIN: 'https://site', ApiError, headers: () => ({'Content-Type': 'application/json'}), send: (q, status, body) => new Response(JSON.stringify(body), {status}), observeRead: async () => {}, readBounded: async q => q.text(), setTrafficService: () => {},
  authenticate: async () => { if (!account) throw new ApiError(401, 'x'); return account; },
  db: {from: query, storage: {from: b => { assert.equal(b, 'she-safety-library-private'); return {upload: async (p, f) => (files.set(p, f), {error: null}), download: async p => ({data: files.get(p), error: files.has(p) ? null : {}}), remove: async p => failRemove ? {error: {}} : (p.forEach(x => files.delete(x)), {error: null})}; }}}};
globalThis.Deno = {serve: h => { handler = h; }};
const js = ts.transpileModule(fs.readFileSync('supabase/functions/she-v24-safety-library/index.ts', 'utf8').replace(/import \{([\s\S]*?)\} from "[^"]+";/, (_, n) => `const {${n.replace(/type Account,/, '')}}=globalThis.__gw;`), {compilerOptions: {target: 'ES2022', module: 'ESNext'}}).outputText;
await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const call = async (body, headers = {}) => { const r = await handler(new Request('https://f', {method: 'POST', headers: {Origin: 'https://site', ...(body instanceof FormData ? {} : {'Content-Type': 'application/json'}), ...headers}, body: body instanceof FormData ? body : JSON.stringify(body)})); return {status: r.status, type: r.headers.get('content-type'), body: await r.clone().json().catch(() => null), bytes: (await r.arrayBuffer()).byteLength}; };
const avif = new Uint8Array(200); avif.set([0, 0, 0, 32, ...Buffer.from('ftypavif')]);
const id = '11111111-1111-4111-8111-111111111111';
const upload = (o = {}, bytes = avif) => { const f = new FormData(), v = {id, title: ' 안전 100% ', doc_date: '2026-12-26', width: 10, height: 20, source_size: 9999, thumb: 'data:image/webp;base64,AAAA', ...o}; for (const k in v) f.append(k, v[k]); f.append('file', new Blob([bytes]), 'evil.html'); return f; };
const admin = {id: 'a', role: 'super_admin', status: 'approved'}, worker = {id: 'w', role: 'worker', status: 'approved'}, manager = {id: 'm', role: 'admin', status: 'approved'};
assert.equal((await call({action: 'list'})).status, 401);
account = worker; assert.equal((await call({action: 'list'}, {Origin: 'https://other'})).status, 403);
for (account of [worker, manager]) { assert.equal((await call(upload())).status, 403); assert.equal((await call({action: 'delete', id, revision: 1})).status, 403); assert.equal((await call({action: 'update', id, revision: 1, title: 'x', doc_date: '2026-12-26'})).status, 403); }
assert.equal(files.size, 0);
account = {...admin, status: 'pending'}; assert.equal((await call({action: 'list'})).status, 403);
account = admin;
for (const bad of [{title: ' '}, {title: 'x'.repeat(201)}, {doc_date: '2026-02-30'}, {id: '../x'}, {thumb: 'data:text/html;base64,AAAA'}, {thumb: 'data:image/webp;base64,' + 'A'.repeat(60000)}, {width: 0}, {source_size: 'x'}]) assert.equal((await call(upload(bad))).status, 400, JSON.stringify(bad).slice(0, 60));
assert.equal((await call(upload({}, Buffer.from('<html>not an image</html>')))).status, 400); assert.equal((await call(upload({}, new Uint8Array(6e6)))).status, 413); assert.equal(files.size, 0);
failInsert = true; assert.equal((await call(upload())).status, 503); assert.equal(files.size, 0, 'file removed when the row fails'); failInsert = false;
assert.equal((await call(upload())).status, 200); assert.equal((await call(upload())).body.repeated, true); assert.equal(rows.length, 1);
assert.deepEqual([rows[0].title, rows[0].mime, rows[0].file_size, rows[0].created_by], ['안전 100%', 'image/avif', 200, 'a']);
account = worker; let r = await call({action: 'list', search: '100%'}); assert.equal(r.body.total, 1); assert.equal((await call({action: 'list', search: '%x'})).body.total, 0); assert.equal((await call({action: 'list', offset: -1})).status, 400);
r = await call({action: 'view', id}); assert.deepEqual([r.status, r.type, r.bytes], [200, 'image/avif', 200]);
assert.equal((await call({action: 'view', id: id.replace('1', '2')})).status, 404);
account = admin; assert.equal((await call({action: 'update', id, revision: 1, title: '새 제목', doc_date: '2026-12-25'})).body.row.title, '새 제목'); assert.equal((await call({action: 'update', id, revision: 1, title: 'x', doc_date: '2026-12-25'})).status, 409);
assert.equal((await call({action: 'delete', id, revision: 1})).status, 409); assert.equal((await call({action: 'delete', id, revision: 2})).status, 200); assert.equal(rows.length + files.size, 0);
assert.equal((await call({action: 'drop'})).status, 400);
console.log('SAFETY_LIBRARY_EDGE PASS roles, input checks, repeat, cleanup, stale edits');

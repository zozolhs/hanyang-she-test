// she-v24-site-standards `detail`: text plus the redrawn pictures, approved accounts only,
// and the text still arrives when the picture table cannot be read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const ts = createRequire(process.env.RUNNER_TEMP + '/ehsqa/package.json')('typescript');
let handler, account, failPictures = false;
const tables = {
  she_v24_site_standards: [{document_no: '시험-01', title: '시험 기준', body: '본문'}, {document_no: '시험-02', title: '그림 없음', body: '본문'}],
  she_v24_site_standard_pictures: [2, 1].map(seq => ({document_no: '시험-01', seq, caption: '그림 ' + seq, tags: [], image: 'data:image/webp;base64,AAAA'}))};
const query = table => { assert.ok(tables[table], table); let hit = tables[table], cols;
  const q = {select: c => (cols = c.split(','), q), eq: (k, v) => (hit = hit.filter(r => r[k] === v), q), order: k => (hit = [...hit].sort((a, b) => a[k] - b[k]), q),
    maybeSingle: async () => ({data: hit[0] || null, error: null}),
    then: (a, b) => Promise.resolve(failPictures ? {data: null, error: {}} : {data: hit.map(r => Object.fromEntries(cols.map(c => [c, r[c]]))), error: null}).then(a, b)};
  return q; };
class ApiError extends Error { constructor(status, m) { super(m); this.status = status; } }
globalThis.__gw = {ORIGIN: 'https://site', ApiError, headers: () => ({}), send: (q, status, body) => new Response(JSON.stringify(body), {status}), observeRead: async () => {}, readBounded: async q => q.text(), setTrafficService: () => {},
  authenticate: async () => { if (!account) throw new ApiError(401, 'x'); return account; }, db: {from: query}};
globalThis.Deno = {serve: h => { handler = h; }};
const source = fs.readFileSync('supabase/functions/she-v24-site-standards/index.ts', 'utf8').replace(/import \{[\s\S]*?\} from "[^"]+";/, 'const {ORIGIN,db,ApiError,headers,send,observeRead,readBounded,authenticate,setTrafficService}=globalThis.__gw;');
await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {compilerOptions: {target: 'ES2022', module: 'ESNext'}}).outputText).toString('base64'));
const call = async body => { const r = await handler(new Request('https://f', {method: 'POST', body: JSON.stringify(body)})); return {status: r.status, body: await r.json()}; };
const detail = document_no => call({action: 'detail', document_no});
assert.equal((await detail('시험-01')).status, 401);
account = {id: 'w', status: 'pending'}; let r = await detail('시험-01'); assert.equal(r.status, 403); assert.ok(!('pictures' in r.body));
account = {id: 'w', status: 'approved'}; r = await detail('시험-01');
assert.equal(r.status, 200); assert.equal(r.body.record.title, '시험 기준');
assert.deepEqual(r.body.pictures.map(p => p.caption), ['그림 1', '그림 2']); assert.deepEqual(Object.keys(r.body.pictures[0]), ['caption', 'tags', 'image']);
assert.deepEqual((await detail('시험-02')).body.pictures, []);
assert.equal((await detail('시험-09')).status, 404); assert.equal((await detail("x' or 1")).status, 400);
failPictures = true; const log = console.error; console.error = () => {}; r = await detail('시험-01'); console.error = log;
assert.equal(r.status, 200); assert.equal(r.body.record.body, '본문'); assert.equal(r.body.pictures, null);
console.log('SITE_STANDARDS_PICTURES_EDGE PASS access, order, none, unreadable');

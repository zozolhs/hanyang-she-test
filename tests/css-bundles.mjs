// CSS bundles (scripts/build-css.mjs) match their source stylesheets, and each page links its
// bundle with the current content hash instead of the individual files.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
const r = spawnSync(process.execPath, [new URL('../scripts/build-css.mjs', import.meta.url).pathname, '--check'], {encoding: 'utf8'});
assert.equal(r.status, 0, r.stderr || r.stdout);
const manifest = JSON.parse(fs.readFileSync(new URL('../css-bundles.json', import.meta.url), 'utf8'));
for (const [page, {bundle, tags}] of Object.entries(manifest)) {
  const html = fs.readFileSync(new URL('../' + page, import.meta.url), 'utf8');
  assert.equal(html.split(bundle + '?v=').length, 2, page + ' links its bundle once');
  for (const tag of tags) assert.ok(!html.includes(tag), page + ' no longer links ' + tag);
  const css = fs.readFileSync(new URL('../' + bundle, import.meta.url), 'utf8');
  for (const tag of tags) { const f = tag.match(/href="\.\/([\w.-]+\.css)/)[1]; assert.ok(css.includes('/* ' + f), bundle + ' contains ' + f); }
}
console.log('CSS_BUNDLES ' + Object.keys(manifest).length + ' pages PASS');

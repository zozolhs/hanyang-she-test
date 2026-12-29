// Internal site: every page must tell search engines not to list it.
// Do not add a robots.txt block: a blocked crawler cannot read noindex, so listed pages would stay listed.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pages = fs.readdirSync(new URL('..', import.meta.url)).filter(f => f.endsWith('.html'));
assert.ok(pages.length > 20);
for (const file of [...pages, '_includes/head-custom.html']) {
  const html = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const head = html.split(/<\/head>|<body/i)[0];
  assert.match(head, /<meta name="robots" content="noindex\b[^"]*">/, `${file}: robots noindex meta is missing`);
}
console.log(`search-noindex: ${pages.length} pages OK`);

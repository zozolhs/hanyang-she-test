// Puts the original <link> tags back in place of a page's CSS bundle (scripts/build-css.mjs),
// so source readers and tests that look for individual stylesheet tags keep working.
import fs from 'node:fs';
const manifest = JSON.parse(fs.readFileSync(new URL('../css-bundles.json', import.meta.url), 'utf8'));
export function expandCssBundles(page, html) {
  const entry = manifest[page];
  if (!entry) return html;
  const re = new RegExp('<link rel="stylesheet" href="\\./' + entry.bundle.replace(/\./g, '\\.') + '\\?v=\\w+">');
  if (!re.test(html)) throw new Error(page + ': bundle tag missing');
  return html.replace(re, () => entry.tags.join('\n'));
}

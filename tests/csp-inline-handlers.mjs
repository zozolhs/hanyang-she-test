// The five pages that used inline event attributes now declare handlers with data-on-* (ehs-actions.js)
// and forbid inline script in their CSP. Editing an inline <script> without updating its CSP hash would
// silently disable it in the browser, so the hashes are checked here.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
const pages = ['risk.html', 'roster.html', 'index.html', 'health_check.html', 'onepage-integrated.html'];
for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
  assert.ok(csp, page + ' has a CSP');
  const directives = Object.fromEntries(csp.split(';').map(d => d.trim()).filter(Boolean).map(d => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));
  assert.deepEqual(directives['script-src-attr'], ["'none'"], page + ': inline handlers forbidden');
  assert.equal(html.match(/\son[a-z]+\s*=/gi), null, page + ': no inline event attributes');
  assert.match(html, /<script (?:defer )?src="\.\/ehs-actions\.js\?v=[^"]+"><\/script>/, page + ' loads ehs-actions.js');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  if (directives['script-src-elem']) {
    assert.ok(!directives['script-src-elem'].includes("'unsafe-inline'"), page + ': no unsafe-inline scripts');
    assert.deepEqual(directives['script-src-elem'].filter(v => v.startsWith("'sha256-")).sort(), inline.sort(), page + ': CSP hashes match the inline scripts');
  } else assert.equal(inline.length, 0, page + ': inline scripts need a script-src-elem hash');
}
// Markup built by the pages' scripts must not reintroduce inline handlers either.
for (const file of ['risk-core.js', 'risk-import.js', 'risk-v24-ui.js', 'risk-server-compat.js', 'roster-dashboard-core.js', 'roster-smart-view.js', 'roster-person-popup.js', 'onepage-dashboard-core.js', 'portal-master.js', 'portal-admin-templates.js', 'health-check-core.js', 'ehs-workspace.js', 'she-v24-index.js'])
  assert.equal(fs.readFileSync(file, 'utf8').match(/[\s"'`]on[a-z]{3,12}\s*=\s*\\?["']/g), null, file + ' builds markup with an inline handler');
console.log('CSP_INLINE_HANDLERS ' + pages.length + ' pages PASS');

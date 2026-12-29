#!/usr/bin/env node
// Runs every repository test from one entry point.
//   node scripts/run-tests.mjs            static + browser tests
//   node scripts/run-tests.mjs --static   source/logic tests only (no browser, no deps)
//   node scripts/run-tests.mjs --browser  browser and fixture tests only
//   node scripts/run-tests.mjs roster     only tests whose path contains "roster"
// Browser tests load test-only packages from $RUNNER_TEMP/ehsqa (see .github/workflows/ci.yml):
//   npm install --prefix "$RUNNER_TEMP/ehsqa" --no-save playwright-core xlsx typescript jszip exceljs
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const only = args.includes('--static') ? 'static' : args.includes('--browser') ? 'browser' : 'all';
const filters = args.filter(a => !a.startsWith('--'));

// tests/: every *.mjs file is a test. Helper modules imported by tests are listed here.
const STATIC_HELPERS = new Set([
  'tests/education-source.mjs', 'tests/health-source.mjs', 'tests/onepage-source.mjs',
  'tests/portal-source.mjs', 'tests/roster-source.mjs', 'tests/css-bundle-source.mjs', 'tests/tight-source.mjs',
]);
// tests/security-live-smoke.mjs calls the deployed site; it runs in its own workflow.
const STATIC_EXCLUDED = new Set(['tests/security-live-smoke.mjs']);

// qa/: browser (Playwright) and fixture tests that run without a database or network.
// Not listed on purpose: database tests (*.sql, *.py: their own workflows with PostgreSQL),
// tests that compare against old commits or live services (education-response-parity,
// onepage-deferred-xlsx, onepage-photo-pdf, permission-v2-http-load, roster-scale),
// and the 2026-12-10 risk split snapshots (risk-split-browser, risk-phase4-browser), replaced by
// qa/risk-behavior-browser.mjs.
const BROWSER = [
  'qa/adaptive-worker.mjs', 'qa/adaptive-worker-browser.mjs', 'qa/auth-boot-browser.mjs', 'qa/access-browser.mjs', 'qa/realtime-economy-browser.mjs', 'qa/devtools-guard-browser.mjs', 'qa/watermark-browser.mjs', 'qa/security-guard-admin-browser.mjs', 'qa/drive-backup-browser.mjs', 'qa/static-cache-browser.mjs',
  'qa/edu-schedule-merge.mjs', 'qa/education-attendance-word.mjs', 'qa/education-schedule-batch.mjs',
  'qa/health-check-browser.mjs', 'qa/health-pdf-merge-browser.mjs', 'qa/community-notice-browser.mjs', 'qa/home-redesign-browser.mjs', 'qa/portal-refactor-browser.mjs',
  'qa/mobile-roster-privacy.mjs', 'qa/navigation-progressive.mjs', 'qa/newcomer-browser.mjs', 'qa/nonconformity-regdate-browser.mjs',
  'qa/optimization-regression.mjs', 'qa/performance-browser.mjs', 'qa/performance-module.mjs',
  'qa/phone-fit-browser.mjs', 'qa/regular-education-link.mjs', 'qa/response-latency.mjs', 'qa/responsive-memory-optimization.mjs',
  'qa/roster-batch-import.mjs', 'qa/roster-batch-visibility.mjs', 'qa/roster-date-sort.mjs',
  'qa/roster-delta-v2.mjs', 'qa/roster-delta-v2-edge.mjs', 'qa/roster-delta-v2-browser.mjs',
  'qa/roster-detail-navigation.mjs', 'qa/roster-detail-scroll-browser.mjs', 'qa/roster-export-xlsx.mjs', 'qa/roster-item-merge.mjs',
  'qa/roster-layout.mjs', 'qa/roster-phone-copy.mjs', 'qa/roster-rehire.mjs',
  'qa/safety-library-browser.mjs', 'qa/safety-library-edge.mjs', 'qa/site-standards-pictures-browser.mjs', 'qa/site-standards-pictures-edge.mjs', 'qa/statistics.mjs', 'qa/theme-check-browser.mjs', 'qa/theme-survey-browser.mjs', 'qa/virtual-25.mjs', 'qa/xlsx-upgrade-parity.mjs',
];

const staticTests = fs.readdirSync(path.join(root, 'tests'))
  .filter(f => f.endsWith('.mjs')).map(f => 'tests/' + f)
  .filter(f => !STATIC_HELPERS.has(f) && !STATIC_EXCLUDED.has(f)).sort();
const browserTests = BROWSER.filter(f => fs.existsSync(path.join(root, f)) || (console.error('missing ' + f), process.exit(2)));
// Optional browser tests that exist only after later changes.
for (const f of ['qa/risk-behavior-browser.mjs', 'qa/risk-full-flow-browser.mjs', 'qa/risk-back-navigation-browser.mjs', 'qa/module-kit-browser.mjs', 'qa/page-actions-browser.mjs'])
  if (fs.existsSync(path.join(root, f))) browserTests.push(f);

let list = only === 'static' ? staticTests : only === 'browser' ? browserTests : [...staticTests, ...browserTests];
if (filters.length) list = list.filter(f => filters.some(x => f.includes(x)));

const runnerTemp = process.env.RUNNER_TEMP || os.tmpdir();
const env = {...process.env, RUNNER_TEMP: runnerTemp, ROSTER_QA_DEPS: process.env.ROSTER_QA_DEPS || path.join(runnerTemp, 'ehsqa')};
const failed = [];
const started = Date.now();
// Every site script must parse as a classic browser script (the site has no build step).
if (only !== 'browser' && !filters.length) {
  const bad = [];
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.js')).sort()) {
    try { new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), {filename: f}); }
    catch (e) { bad.push(f + ': ' + e.message); }
  }
  console.log(`${bad.length ? 'FAIL' : 'PASS'} syntax of site scripts`);
  if (bad.length) { failed.push('syntax'); console.log('  ' + bad.join('\n  ')); }
}
for (const test of list) {
  const t = Date.now();
  const r = spawnSync(process.execPath, [test], {cwd: root, env, encoding: 'utf8', timeout: 600000, maxBuffer: 64 << 20});
  const ok = r.status === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${test} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  if (!ok) {
    failed.push(test);
    process.stdout.write(String(r.stdout || '').slice(-4000));
    process.stdout.write(String(r.stderr || '').slice(-4000));
    if (r.error) console.log(String(r.error));
  }
}
console.log(`\n${list.length - failed.length}/${list.length} passed in ${((Date.now() - started) / 1000).toFixed(0)}s`);
if (failed.length) { console.log('Failed:\n  ' + failed.join('\n  ')); process.exit(1); }

// 모든 업무 화면의 머리글이 같은 구성(로고 · HANYANG ENG · EHS 통합 플랫폼)이고
// 로고가 메인화면으로 가는 유일한 머리글 링크인지 확인한다.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const pages = ['risk', 'safety_menu', 'health_menu', 'health_check', 'health_followup', 'performance', 'performance-detail', 'theme-check', 'newcomer-review', 'statistics', 'ehs-preview', 'community',
  'kosha-resources', 'law', 'national-law', 'nonconformity', 'recurrence', 'safety-library', 'site-standards', 'weather'];
for (const name of pages) {
  const html = read(name + '.html');
  const headers = html.match(/<header class="(?:portal-header|top)">[\s\S]*?<\/header>/g) || [];
  assert.equal(headers.length, 1, name + ': 공통 머리글은 하나');
  const text = headers[0].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(text, 'HANYANG ENG EHS 통합 플랫폼', name + ': 머리글 문구');
  assert.equal((headers[0].match(/<svg/g) || []).length, 1, name + ': 로고');
  const links = headers[0].match(/<a [^>]*>/g) || [];
  assert.equal(links.length, 1, name + ': 머리글 링크는 로고 하나');
  assert.match(links[0], /class="(?:portal-brand|brand)" href="index\.html" aria-label="[^"]*메인화면으로 이동"/, name + ': 로고가 메인화면 링크');
  assert.match(html, /data-ehs-workspace=/, name + ': 왼쪽 업무 메뉴');
}
for (const name of ['roster', 'dashboard']) {
  const html = read(name + '.html');
  assert.equal((html.match(/<a class="portal-brand"[^>]* href="index\.html"/g) || []).length, 1, name + ': 로고가 메인화면 링크');
  assert.doesNotMatch(html, /<button[^>]*>[^<]*EHS 메인으로<\/button>/, name + ': 따로 있던 메인 버튼은 없음');
}
for (const name of ['risk', 'health_check', 'health_followup'])
  assert.match(read(name + '.html'), /ehs-shell\.css\?v=/, name + ': 공통 틀 스타일');
console.log('PASS module headers match on ' + pages.length + ' pages');

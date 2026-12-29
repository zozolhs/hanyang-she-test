#!/usr/bin/env node
// 업체용 신청 화면(newcomer-apply)만 vendor-site/ 폴더에 묶는다. Cloudflare Pages가 main이 바뀔 때마다 실행한다.
//   Build command: node scripts/vendor-site.mjs   Build output directory: vendor-site
// EHS의 다른 화면은 넣지 않고, 결과에 EHS 주소가 남아 있으면 실패해서 올라가지 않는다. (docs/operations/VENDOR_SITE.md)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.resolve(process.argv[2] || path.join(root, 'vendor-site'));
const FILES = [
  'newcomer-apply.css', 'newcomer-apply.js', 'newcomer-rules.js', 'ehs-deferred-libs.js', 'vendor/xlsx-0.20.3.full.min.js',
  'favicon.ico', 'assets/app-icon/ehs-32.png', 'assets/app-icon/ehs-apple-180.png',
];
const html = fs.readFileSync(path.join(root, 'newcomer-apply.html'), 'utf8');
const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
for (const [, file] of html.matchAll(/(?:src|href)="\.\/([^"?]+)/g))
  if (!FILES.includes(file)) throw new Error(`신청 화면이 쓰는 ${file}이 FILES에 없습니다.`);

fs.rmSync(out, {recursive: true, force: true});
for (const f of FILES) {
  fs.mkdirSync(path.dirname(path.join(out, f)), {recursive: true});
  fs.copyFileSync(path.join(root, f), path.join(out, f));
}
fs.writeFileSync(path.join(out, 'index.html'), html);
// 404.html이 없으면 Cloudflare가 없는 주소에도 index.html을 200으로 준다.
fs.writeFileSync(path.join(out, '404.html'), '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>없는 주소</title><p>없는 주소입니다. <a href="/">신청 화면으로</a></p></html>\n');
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// GitHub Pages에서는 넣을 수 없던 머리글. 다른 사이트가 이 화면을 끼워 넣지 못하게 한다.
fs.writeFileSync(path.join(out, '_headers'), `/*
  Content-Security-Policy: ${csp}; frame-ancestors 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`);
for (const f of fs.readdirSync(out, {recursive: true})) {
  const p = path.join(out, String(f));
  if (fs.statSync(p).isFile() && /github\.io|zozolhs|hanyang-she-test/i.test(fs.readFileSync(p, 'latin1'))) { fs.rmSync(out, {recursive: true, force: true}); throw new Error(`${f}에 EHS 주소가 들어 있습니다.`); }
}
console.log(`vendor-site: 파일 ${FILES.length + 4}개`);

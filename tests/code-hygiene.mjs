// 코드가 다시 어지러워지지 않게 막는 검사. 상한은 지금 값이며, 줄이면 숫자도 함께 낮춘다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const LIMIT = {important: 639, longLines: 96};
const root = fs.readdirSync('.'), read = f => fs.readFileSync(f, 'utf8');
const html = root.filter(f => f.endsWith('.html')), js = root.filter(f => /\.m?js$/.test(f)), css = root.filter(f => f.endsWith('.css'));
const source = Object.fromEntries([...html, ...js, 'css-bundles.json'].map(f => [f, read(f)]));

for (const f of js.filter(f => f.endsWith('.js'))) new vm.Script(source[f], {filename: f});

const unused = [...js, ...css].filter(f => f !== 'sw.js' && !Object.entries(source).some(([k, t]) => k !== f && t.includes(f)));
assert.deepEqual(unused, [], '아무 화면도 쓰지 않는 파일');

const missing = [];
for (const f of html) for (const m of source[f].matchAll(/(?:src|href)="\.?\/?([\w-][\w./-]*\.(?:js|css|html|png|webp|svg|ico))(?:[?#][^"]*)?"/g))
  if (!fs.existsSync(m[1])) missing.push(f + ' -> ' + m[1]);
assert.deepEqual(missing, [], '없는 파일을 부르는 화면');

const emoji = [...html, ...js].filter(f => /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2604}\u{26A0}\u{2705}\u{274C}]/u.test(source[f].replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')));
assert.deepEqual(emoji, [], '화면 문구에 이모지가 있는 파일');

const zoom = [...html, ...js].filter(f => /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?!\d)/.test(source[f]));
assert.deepEqual(zoom, [], '휴대폰 확대를 막는 파일');

const own = css.filter(f => !/bundle|tailwind/.test(f)).map(read).join('\n');
const important = (own.match(/!important/g) || []).length, longLines = js.reduce((n, f) => n + source[f].split('\n').filter(l => l.length > 300).length, 0);
assert.ok(important <= LIMIT.important, `!important ${important}개 (상한 ${LIMIT.important})`);
assert.ok(longLines <= LIMIT.longLines, `300자 넘는 줄 ${longLines}개 (상한 ${LIMIT.longLines})`);
console.log(`PASS code hygiene: ${html.length} pages, ${js.length} scripts, !important ${important}, long lines ${longLines}`);

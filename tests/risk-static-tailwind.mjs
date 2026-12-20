import assert from 'node:assert/strict';
import fs from 'node:fs';
import {expandCssBundles} from './css-bundle-source.mjs';
// risk.html must use the prebuilt stylesheet, not the in-browser Tailwind compiler.
const html=expandCssBundles('risk.html',fs.readFileSync('risk.html','utf8'));
assert.ok(!/<script[^>]+cdn\.tailwindcss\.com/.test(html),'Tailwind Play CDN script must not be loaded');
assert.equal(html.split('href="./risk-tailwind.css?v=20261217-perf1"').length,2);
const css=fs.readFileSync('risk-tailwind.css','utf8');
assert.ok(css.length>20000&&css.includes('tailwindcss v3.4.17'),'prebuilt Tailwind CSS present');
// Every utility used by a class attribute in risk.html is defined in the prebuilt file (spot check of common ones).
for(const cls of ['.hidden','.flex','.rounded-lg','.text-xs','.font-bold']) assert.ok(css.includes(cls+'{')||css.includes(cls+','),cls);
console.log('risk static tailwind ok');

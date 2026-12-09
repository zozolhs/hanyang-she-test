import fs from 'node:fs';import assert from 'node:assert/strict';
const html=fs.readFileSync('roster.html','utf8');
assert.ok(!html.includes('id="rosterBatchUploadButton"'));
assert.ok(html.includes('id="overwriteExcelUpload"'));
assert.ok(html.includes('[onclick*="overwriteExcelUpload"]'));
assert.ok(html.includes("if(!file||!requireRosterEdit()) return;"));
console.log('Both upload entry points retain roster write gate PASS');
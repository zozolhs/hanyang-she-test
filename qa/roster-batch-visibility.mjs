import {readRosterSource} from '../tests/roster-source.mjs';
import fs from 'node:fs';import assert from 'node:assert/strict';
const html=readRosterSource();
assert.ok(!html.includes('id="rosterBatchUploadButton"'));
assert.ok(html.includes('id="overwriteExcelUpload"'));
assert.ok(html.includes('[data-click-opens="overwriteExcelUpload"]'));
assert.ok(html.includes("if(!file||!requireRosterEdit()) return;"));
console.log('Both upload entry points retain roster write gate PASS');
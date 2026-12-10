import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {readRosterSource,rosterManifest} from './roster-source.mjs';
const before=execFileSync('git',['show','cf2289d69ea80b5c4bda9abb779c645c51c4e0d6:roster.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const after=fs.readFileSync(new URL('../roster.html',import.meta.url),'utf8');
assert.equal(readRosterSource(true),before,'Exact reconstruction of original HTML including stylesheet cascade and script order');
for(const item of rosterManifest){assert.ok(!/@import\b|url\s*\(/i.test(fs.readFileSync(new URL('../'+item.path,import.meta.url),'utf8')));}
console.log('ROSTER_PHASE1_PARITY',JSON.stringify({before:Buffer.byteLength(before),after:Buffer.byteLength(after),externalStyles:rosterManifest.length,exact:true}));

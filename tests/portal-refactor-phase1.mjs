import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {readPortalSource,portalManifest} from './portal-source.mjs';
const old=execFileSync('git',['show','eb94ef1a723a1ecaa8765b3e8fd62bb45b291681:index.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const live=fs.readFileSync('index.html','utf8');
assert.equal(readPortalSource(true),old,'exact cascade/script/markup reconstruction');
for(const item of portalManifest){assert.ok(!/@import\b|url\s*\(/i.test(fs.readFileSync(item.path,'utf8')));}
for(const m of live.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
console.log('PORTAL_PHASE1_PARITY',JSON.stringify({before:Buffer.byteLength(old),after:Buffer.byteLength(live),styles:portalManifest.length,exact:true}));

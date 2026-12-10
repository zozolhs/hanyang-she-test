import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {portalCore,readPortalSource} from './portal-source.mjs';
const old=execFileSync('git',['show','1bd228252f2510a19900d5cfe09da4bd1d4129ef:index.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const core=fs.readFileSync(portalCore.path,'utf8'),full=portalCore.open+core+portalCore.close,live=fs.readFileSync('index.html','utf8');
assert.equal(old.split(full).length,2);assert.equal(live,old.replace(full,()=>portalCore.tag));assert.ok(readPortalSource().includes(full));new vm.Script(core);
console.log('PORTAL_PHASE2_PARITY',JSON.stringify({before:Buffer.byteLength(old),after:Buffer.byteLength(live),coreBytes:Buffer.byteLength(core),exact:true,blockingClassic:true}));

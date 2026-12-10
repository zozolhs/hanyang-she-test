import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {healthCore,readHealthSource} from './health-source.mjs';
const before=execFileSync('git',['show','416f4c3f523f9befe815cfbb73adab8bf7b63e19:health_check.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const core=fs.readFileSync(healthCore.path,'utf8'),full='<script>'+core+'</script>',live=fs.readFileSync('health_check.html','utf8');
assert.equal(before.split(full).length,2);assert.equal(live,before.replace(full,()=>healthCore.tag));assert.ok(readHealthSource().includes(full));new vm.Script(core);
console.log('HEALTH_PHASE2_PARITY',JSON.stringify({before:Buffer.byteLength(before),after:Buffer.byteLength(live),coreBytes:Buffer.byteLength(core),exact:true,blockingClassic:true}));

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {onepageCore,readOnepageSource} from './onepage-source.mjs';
const before=execFileSync('git',['show','e996a1d46c2a2acdd7df0c03ab02f01257122bdb:onepage-integrated.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
const core=fs.readFileSync(onepageCore.path,'utf8'),full='<script>'+core+'</script>',live=fs.readFileSync('onepage-integrated.html','utf8');
assert.equal(before.split(full).length,2);assert.equal(live,before.replace(full,()=>onepageCore.tag));assert.ok(readOnepageSource().includes(full));new vm.Script(core);
console.log('ONEPAGE_PHASE2_PARITY',JSON.stringify({before:Buffer.byteLength(before),after:Buffer.byteLength(live),coreBytes:Buffer.byteLength(core),exact:true,blockingClassic:true}));

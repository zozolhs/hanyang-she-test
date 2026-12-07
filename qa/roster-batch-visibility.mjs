import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const s=fs.readFileSync('roster.html','utf8');
const start=s.indexOf('function canUploadRosterBatch()'),end=s.indexOf('function applyRosterWritePermissions()',start);
const button={style:{}},file={value:'test'};
const state={authorized:false,user:null};
const ctx=vm.createContext({rosterState:state,canEditRoster:()=>state.authorized&&state.user?.write===true,$:id=>id==='rosterBatchUploadButton'?button:file});
vm.runInContext(s.slice(start,end)+';globalThis.check=applyRosterBatchPermission',ctx);
for(const [authorized,role,write,visible] of [[false,'super_admin',true,false],[true,'admin',true,false],[true,'admin',false,false],[true,'super_admin',true,true],[true,'super_admin',false,false]]){state.authorized=authorized;state.user={role,write};ctx.check();assert.equal(button.hidden,!visible);assert.equal(button.disabled,!visible);assert.equal(file.disabled,!visible);assert.equal(button.style.display,visible?'':'none');}
assert.match(s,/id="rosterBatchUploadButton" hidden disabled/);
assert.ok(s.includes('if(!file||!requireRosterEdit()||!canUploadRosterBatch())return;'));
assert.ok(s.includes("if(!(await verifyRosterAccess(true))||!canUploadRosterBatch())throw Error"));
console.log('Roster batch visibility PASS');

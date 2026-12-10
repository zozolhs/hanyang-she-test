
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('v24-portal.js','utf8');
const part=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const id='main_v1_roster_master',version='2026-12-11T00:00:00.000Z',v2='2026-12-11T00:00:01.000Z';
for(const mode of ['ok','unsupported','conflict','denied','lost','failed','logout','duplicate']){
 let row={id,updated_at:version,items:[{uid:'u1',name:'가상',eduCommon:'2026-12-01 8h'},{uid:'u2',name:'가상2'}],documents:[],users:[]};
 if(mode==='duplicate')row.items[1].uid='u1';
 const before=JSON.stringify(row),calls=[];
 const context=vm.createContext({TextEncoder,token:'qa',account:{id:'a'},canEdit:()=>true,rowCache:new Map(),api:async(kind,action,data)=>{
  calls.push(action);
  if(action==='store_get'){if(mode==='logout')context.token=null;return {row:structuredClone(row),roster_delta_v2:mode!=='unsupported'};}
  assert.equal(action,'roster_delta_commit');assert.equal(data.ops.length,1);assert.equal(data.expected_updated_at,version);
  if(mode==='denied')throw Object.assign(Error('denied'),{status:403});
  if(mode==='failed')throw Object.assign(Error('failed'),{status:503});
  row={...row,items:[data.ops[0].item,row.items[1]],updated_at:v2};
  if(mode==='lost')throw Object.assign(Error('lost'),{status:503});
  return {status:'ok',updated_at:v2};
 }});
 vm.runInContext(part('function rosterEditEqual','function rosterEdit(item,index)')+';this.write=writeRosterEdit;',context);
 const pending=context.write(0,'u1',mode==='conflict'?v2:version,{name:'변경'});
 if(['ok','lost'].includes(mode)){await pending;assert.equal(row.items[0].name,'변경');assert.equal(row.items[0].eduCommon,'2026-12-01 8h');}
 else{await assert.rejects(pending);assert.equal(JSON.stringify(row),before);}
 assert.ok(!calls.includes('store_put'));assert.equal(calls.filter(x=>x==='roster_delta_commit').length,['ok','lost','denied','failed'].includes(mode)?1:0);
}
console.log('A2_LEGACY_PORTAL_PASS 8 isolated scenarios; no full writes');

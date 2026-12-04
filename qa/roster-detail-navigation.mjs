import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('roster-smart-view.js','utf8');
const html=fs.readFileSync('roster.html','utf8');
const get=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
const helpers=get('let mobileDetailReturn=null;','const eduFields=');
const hide=src.match(/function hideDetail\(returnToList=false\)\{[^\n]*\}/)[0];
assert.match(src,/main\.addEventListener\("click",\(\)=>openPersonDetail\(rec\.uid\)\)/);
assert.match(src,/if\(openUid&&rosterView\.byId\.has\(openUid\)\)detail\(openUid\)/);
assert.match(html,/roster-smart-view\.js\?v=20261204-performance1/);
for(const mobile of [true,false]){
 let jumps=0,returns=0,render=0;const raf=[];
 const side={hidden:true,scrollTop:99,scrollIntoView(o){assert.equal(o.block,'start');assert.equal(o.behavior,'instant');jumps++;}};
 const ctx={document:{documentElement:{classList:{contains:()=>mobile}}},matchMedia:()=>({matches:mobile}),window:{scrollX:0,scrollY:345,scrollTo(o){assert.equal(o.top,345);returns++;}},q:()=>side,requestAnimationFrame:f=>raf.push(f),side,loadPerfHistory:()=>{},clearPerfHistory:()=>{}};
 vm.createContext(ctx);
 vm.runInContext('let openUid=null;function detail(uid){openUid=uid;side.hidden=false;}'+helpers+hide+';globalThis.api={openPersonDetail,hideDetail,detail}',ctx);
 ctx.api.openPersonDetail('a');while(raf.length)raf.shift()();
 assert.equal(jumps,mobile?1:0);assert.equal(side.hidden,false);
 ctx.api.detail('a');while(raf.length)raf.shift()();assert.equal(jumps,mobile?1:0);
 ctx.api.hideDetail(true);while(raf.length)raf.shift()();assert.equal(returns,mobile?1:0);assert.equal(side.hidden,true);
 ctx.api.openPersonDetail('b');ctx.api.hideDetail();while(raf.length)raf.shift()();assert.equal(jumps,mobile?1:0);
}
console.log('Mobile explicit detail jump, list return, no background jump, PC unchanged: PASS');

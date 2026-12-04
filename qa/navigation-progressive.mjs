import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const ws=fs.readFileSync('ehs-workspace.js','utf8'),stats=fs.readFileSync('statistics.js','utf8');let passed=0;
function test(label,f){f();passed++;console.log('PASS',label);}
function hintFixture({mobile=false,saveData=false,effectiveType='4g',ram=8,cores=8,approved=true,allowed=true,disabled=false,portal=false}={}){
 const nodes=[],handlers={};const doc={hidden:false,baseURI:'https://example.test/ehs/index.html',head:{append:n=>nodes.push(n)},createElement:()=>({relList:{supports:()=>true},remove(){this.removed=true;}}),addEventListener:(k,f)=>handlers[k]=f};
 const src=ws.slice(ws.indexOf('let hinted=false'),ws.indexOf('window.SHEWorkspace=Object.freeze'));
 const ctx={document:doc,window:{matchMedia:()=>({matches:mobile})},navigator:{connection:{saveData,effectiveType},deviceMemory:ram,hardwareConcurrency:cores},location:{origin:'https://example.test'},URL,verified:approved?{}:null,allowed:()=>allowed,routes:{roster:'roster.html',safety:'safety_menu.html?v=20261202-response3'}};
 vm.runInNewContext(src,ctx);const button={disabled,dataset:{ehsModule:'roster'}},card={dataset:{sheModule:'safety'},querySelector:()=>button};
 const target={closest:s=>portal?s.startsWith('#shePortal')?card:null:s.startsWith('[data-ehs-workspace]')?button:null};
 return {nodes,handlers,event:()=>handlers.pointerover({type:'pointerover',pointerType:'mouse',target})};
}
test('one same-origin HTML hint only, reset removes it',()=>{const f=hintFixture();f.event();f.event();assert.equal(f.nodes.length,1);assert.equal(f.nodes[0].href,'https://example.test/ehs/roster.html');assert.equal(f.nodes[0].rel,'prefetch');f.handlers['she:session-reset']();assert.ok(f.nodes[0].removed);});
test('portal hint matches exact safety destination',()=>{const f=hintFixture({portal:true});f.event();assert.equal(f.nodes[0].href,'https://example.test/ehs/safety_menu.html?v=20261202-structure1');});
for(const config of [{mobile:true},{saveData:true},{effectiveType:'3g'},{ram:2},{cores:2},{approved:false},{allowed:false},{disabled:true}])test('prefetch suppressed '+JSON.stringify(config),()=>{const f=hintFixture(config);f.event();assert.equal(f.nodes.length,0);});
const nodes=new Map();let created=0;
class N{constructor(){this.children=[];this.style={};this.attrs={};this.hidden=false;this.textContent='';this.classList={toggle(){}};created++;}append(...n){this.children.push(...n);}prepend(...n){this.children.unshift(...n);}replaceChildren(...n){this.children=[...n];}setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}}
const doc={createElement:()=>new N(),getElementById:id=>{if(!nodes.has(id))nodes.set(id,new N());return nodes.get(id);}};
const src=stats.slice(0,stats.indexOf('for(const p of ["safe","edu"]){$(p+'));
const api=new Function('document','return '+src+';return {paint,selectTab,clear};})();')(doc);
const n=id=>doc.getElementById(id),contents=node=>node.textContent+' '+node.children.map(contents).join(' ');
const v={as_of:'2026-12-04',month:'2026-12',safety:{nonconformity:2,work_stopped:1,recurrence:1,companies:[{company:'A업체',nonconformity:2,work_stopped:1,recurrence:1},{company:'한양이엔지',nonconformity:4,work_stopped:0,recurrence:0}]},education:{five_scope:{target:5,complete:4},companies:[{company:'B업체',total:5,done:4},{company:'한양이엔지',total:4,done:4}]}};
test('overall first, hidden company DOM not built until requested',()=>{n('safeCompany').setAttribute('aria-pressed','false');n('eduCompany').setAttribute('aria-pressed','false');api.paint(v);assert.equal(n('safetyCompanyRows').children.length,0);assert.equal(n('eduCompanyRows').children.length,0);api.selectTab('safe',true);assert.ok(contents(n('safetyCompanyRows')).includes('A업체'));assert.ok(!contents(n('safetyCompanyRows')).includes('B업체'));assert.equal(n('eduCompanyRows').children.length,0);api.selectTab('edu',true);assert.ok(contents(n('eduCompanyRows')).includes('80.0%'));const count=created;api.selectTab('edu',false);api.selectTab('edu',true);assert.equal(created,count);});
test('refresh rebuilds current tab and clear prevents stale aggregate reuse',()=>{api.clear();assert.equal(n('eduCompanyRows').children.length,0);api.selectTab('edu',true);assert.equal(n('eduCompanyRows').children.length,0);api.paint({...v,education:{...v.education,companies:[{company:'C업체',total:10,done:9}]}});assert.ok(contents(n('eduCompanyRows')).includes('90.0%'));assert.ok(!contents(n('eduCompanyRows')).includes('B업체'));api.clear();api.selectTab('safe',true);assert.equal(n('safetyCompanyRows').children.length,0);});
console.log('NAVIGATION_PROGRESSIVE_TOTAL',passed);

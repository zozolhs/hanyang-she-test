import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('roster-smart-view.js','utf8');
const css=fs.readFileSync('mobile-roster-privacy.css','utf8');
const guard=fs.readFileSync('mobile-roster-privacy.js','utf8');
assert.match(src,/heading==="기본 정보"&&label==="연락처"&&copyablePhone\(value\)/);
assert.match(css,/\.roster-phone-copy-tools \{ display:none!important; \}/);
assert.match(guard,/if\(enabled\(\)\)e.preventDefault\(\)/);
const code=src.slice(src.indexOf('function copyablePhone('),src.indexOf('function detail(uid)'));
function env({mobile=true,authorized=true,ready=true,uid='a',phone='010-1234-5678',api='success',legacy=true}={}){
 const writes=[],listeners=new Set();
 const button={disabled:false,isConnected:true},feedback={textContent:''};
 const state={authorized,ready,user:{id:'account'}};
 const records=new Map([['a',{phone,name:'NEVER COPY',birth:'NEVER COPY'}]]);
 const doc={activeElement:button,body:{append(){}},createElement(){return {style:{},setAttribute(){},focus(){doc.activeElement=this;},select(){},setSelectionRange(){},remove(){doc.activeElement=button;}}},addEventListener(n,f){assert.equal(n,'copy');listeners.add(f);},removeEventListener(n,f){listeners.delete(f);},execCommand(n){assert.equal(n,'copy');if(!legacy)return false;const data={clearData(){},setData(type,v){assert.equal(type,'text/plain');writes.push(v);}};for(const f of listeners)f({clipboardData:data,preventDefault(){}});return true;}};
 const navigator=api==='absent'?{}:{clipboard:{async writeText(v){if(api==='reject')throw Error('denied');writes.push(v);}}};
 const ctx={document:doc,navigator,rosterState:state,rosterView:{byId:records},openUid:uid,isMobileDetail:()=>mobile};
 vm.createContext(ctx);vm.runInContext(code+';globalThis.api={copyRosterPhone,copyablePhone}',ctx);
 return {writes,button,feedback,state,records,listeners,api:ctx.api,click:()=>ctx.api.copyRosterPhone('a',button,feedback)};
}
for(const api of ['success','absent','reject']){
 const e=env({api});await e.click();assert.deepEqual(e.writes,['010-1234-5678']);assert.equal(e.feedback.textContent,'복사 완료');assert.equal(e.listeners.size,0);assert.equal(e.button.disabled,false);
}
for(const options of [{mobile:false},{authorized:false},{ready:false},{uid:'b'},{phone:'홍길동 010-1234-5678'},{phone:'010-1234-5678\n19900101'},{phone:''}]){
 const e=env(options);await e.click();assert.deepEqual(e.writes,[]);
}
const e=env({api:'reject',legacy:false});await e.click();assert.deepEqual(e.writes,[]);assert.equal(e.feedback.textContent,'복사 실패 · 다시 시도');assert.equal(e.listeners.size,0);
const f=env();f.button.isConnected=false;await f.click();assert.deepEqual(f.writes,[]);
console.log('Phone-only copy, clipboard fallback, invalid data, authorization, desktop and guard preservation: PASS');

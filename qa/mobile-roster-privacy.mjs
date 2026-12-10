import {readRosterSource} from '../tests/roster-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync('mobile-roster-privacy.js','utf8');
const css=fs.readFileSync('mobile-roster-privacy.css','utf8');
const html=readRosterSource();
const smart=fs.readFileSync('roster-smart-view.js','utf8');
assert.match(css,/\.roster-helper, \.she-smart-pager \{ display:none!important; \}/);
assert.match(html,/mobile-roster-privacy\.js/);
assert.match(html,/id="sheSmartMore" hidden/);
assert.match(smart,/addEventListener\("scroll",queueSmartScroll,\{passive:true\}\)/);
assert.match(smart,/appendSmartBatch\(\)/);
function environment(ua,matches,platform='',touch=0){
 const listeners={}, state={cls:false};
 let onChange;
 const media={matches,addEventListener(n,f){onChange=f;}};
 vm.runInNewContext(code,{window:{matchMedia:()=>media},navigator:{userAgent:ua,platform,maxTouchPoints:touch},document:{documentElement:{classList:{toggle(n,v){assert.equal(n,'ehs-roster-mobile-privacy');state.cls=v;}}},addEventListener(n,f,capture){assert.equal(capture,true);listeners[n]=f;}}});
 const fire=(name,editable=false)=>{let prevented=false;listeners[name]?.({target:{closest:()=>editable?{}:null},preventDefault(){prevented=true;}});return prevented;};
 return {state,fire,resize(v){media.matches=v;onChange();}};
}
for(const args of [['Android',false],['iPhone',false],['Macintosh',false,'MacIntel',5],['desktop',true]]){
 const e=environment(...args);assert.equal(e.state.cls,true);assert.equal(e.fire('copy'),true);assert.equal(e.fire('cut',true),true);assert.equal(e.fire('contextmenu'),true);assert.equal(e.fire('contextmenu',true),false);assert.equal(e.fire('paste',true),false);assert.equal(e.fire('scroll'),false);
}
const desktop=environment('Windows',false);assert.equal(desktop.state.cls,false);assert.equal(desktop.fire('copy'),false);assert.equal(desktop.fire('contextmenu'),false);desktop.resize(true);assert.equal(desktop.fire('copy'),true);desktop.resize(false);assert.equal(desktop.fire('copy'),false);
console.log('Mobile roster help/pager hidden; clipboard UI guard, editing, paste, desktop and scroll behavior: PASS');

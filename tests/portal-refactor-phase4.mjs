import assert from 'node:assert/strict';
import vm from 'node:vm';
import {verifyPhase4,loader,read} from './portal-refactor-phase4-verify.mjs';
const {old,actual,template}=verifyPhase4();new vm.Script(actual);new vm.Script(read('portal-admin-templates.js'));
const scripts=[],timers=new Map();let seq=0;const window={};
const c=vm.createContext({window,document:{createElement(){return {remove(){this.removed=true;}};},head:{appendChild(s){scripts.push(s);}}},setTimeout(fn,ms){assert.equal(ms,20000);timers.set(++seq,fn);return seq;},clearTimeout(i){timers.delete(i);}});
vm.runInContext(loader+'\nthis.ensure=ensurePortalAdminTemplates;',c);
const first=c.ensure();assert.equal(c.ensure(),first);assert.equal(scripts.length,1);const late=scripts[0].onload;[...timers.values()][0]();await assert.rejects(first,/시간 초과/);assert.equal(scripts[0].removed,true);
const fail=c.ensure();scripts[1].onerror();await assert.rejects(fail,/로딩 실패/);
const retry=c.ensure();late();window.EHSPortalAdminTemplates=template;scripts[2].onload();assert.equal(await retry,template);assert.equal(await c.ensure(),template);assert.equal(scripts.length,3);assert.equal(timers.size,0);
const open=actual.slice(actual.indexOf('async function openSecureAdmin(){'),actual.indexOf('let presencePending=null'));
for(const mode of ['ok','denied','role','token','account','close','transition','error','double']){
 let allowed=mode!=='denied',token='A',node=null,loads=0,creates=0,opens=0,alerts=0,resolve,reject;
 const state={current:{id:'qa'}};
 const d=vm.createContext({state,settingsSerial:0,authTransition:0,canControlUsers:()=>allowed,$:()=>node,sessionStorage:{getItem:()=>token},ensurePortalAdminTemplates:()=>{loads++;return new Promise((r,j)=>{resolve=r;reject=j;});},setupSecureAdmin:t=>{assert.equal(t,template);creates++;node={hidden:true};},stopUserTimer(){},setSettingsView(){opens++;d.settingsSerial++;},window:{SHEWorkspace:{apply(){}}},updateAdminMaintenanceUI(){},alert:()=>alerts++});
 vm.runInContext(open+'\nthis.run=openSecureAdmin;',d);
 const p=d.run();
 if(mode==='denied'){await p;assert.equal(loads,0);continue;}
 let second;
 if(mode==='double'){const firstResolve=resolve;second=d.run();firstResolve(template);}
 if(mode==='role')allowed=false;if(mode==='token')token='B';if(mode==='account')state.current={id:'other'};if(mode==='close')d.settingsSerial++;if(mode==='transition')d.authTransition++;
 if(mode==='error')reject(new Error('mock'));else resolve(template);
 await p;if(second)await second;
 assert.equal(creates,['ok','double'].includes(mode)?1:0,mode);assert.equal(opens,['ok','double'].includes(mode)?1:0,mode);assert.equal(alerts,mode==='error'?1:0,mode);
}
console.log('PORTAL_PHASE4_PARITY',JSON.stringify({templates:3,exact:true,initialSaved:Buffer.byteLength(old)-Buffer.byteLength(actual),retry:true,sessionRoleAndCloseRace:true}));

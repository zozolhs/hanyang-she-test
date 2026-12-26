import {open} from './labbrowser.mjs';import fs from 'node:fs';
const [,,page,user='2',base='0']=process.argv;const browser=await open(+base,[]);
const ctx=await browser.newContext({viewport:{width:1440,height:900}});
await ctx.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},('T'+user.padStart(3,'0')+'x').padEnd(43,'A'));
for(const mode of ['cold','warm']){const pg=await ctx.newPage();const c=await ctx.newCDPSession(pg);await c.send('Profiler.enable');await c.send('Profiler.setSamplingInterval',{interval:200});await c.send('Profiler.start');
const calls=[];const t0=Date.now();pg.on('request',r=>{const m=/functions\/v1\/she-v24-(.*)/.exec(r.url());if(m&&r.method()==='POST')calls.push([Date.now()-t0,m[1],(r.postData()||'').slice(0,110)]);});
await pg.goto('https://zozolhs.github.io/hanyang-she-test/'+page);await pg.waitForTimeout(+(process.env.W||3500));
const {profile}=await c.send('Profiler.stop');const self={},tot={};const by=new Map(profile.nodes.map(n=>[n.id,n]));const par=new Map();for(const n of profile.nodes)for(const ch of n.children||[])par.set(ch,n.id);
const key=n=>n.callFrame.functionName+' '+n.callFrame.url.split('/').pop().split('?')[0]+':'+(n.callFrame.lineNumber+1);
profile.samples.forEach((s,i)=>{const d=profile.timeDeltas[i]/1000;const n=by.get(s);self[key(n)]=(self[key(n)]||0)+d;const seen=new Set();for(let x=s;x;x=par.get(x)){const k=key(by.get(x));if(!seen.has(k)){seen.add(k);tot[k]=(tot[k]||0)+d;}}});
const top=(o,n)=>Object.entries(o).filter(([k])=>!/^\((idle|root)/.test(k)).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>'  '+v.toFixed(0).padStart(5)+' '+k).join('\n');
console.log('==',mode,'\nSELF\n'+top(self,14)+'\nTOTAL\n'+top(tot,30));if(process.env.C)console.log(calls.map(x=>x.join(' ')).join('\n'));await pg.close();}
await browser.close();

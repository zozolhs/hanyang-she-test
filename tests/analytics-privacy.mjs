// PostHog page-view capture: one small request, no personal or business data, DNT honoured.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('she-v24-index.js','utf8');
const start=source.indexOf('// Minimal usage analytics (PostHog).');
const end=source.lastIndexOf('})();\n})();');
assert.ok(start>0&&end>start,'analytics block present');
const code=source.slice(start,end+5);
function run({dnt=null,role='admin',protocol='https:'}={}){
  const sent=[],timers=[],store=new Map();
  const ctx=vm.createContext({
    navigator:{doNotTrack:dnt},window:{addEventListener:(e,f)=>f()},document:{readyState:'loading'},
    location:{protocol,pathname:'/hanyang-she-test/roster.html',origin:'https://zozolhs.github.io',host:'zozolhs.github.io',search:'?name=%ED%99%8D%EA%B8%B8%EB%8F%99',hash:'#w123'},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    crypto:{randomUUID:()=>'00000000-0000-4000-8000-000000000000'},
    performance:{getEntriesByType:()=>[{loadEventEnd:812.4,domContentLoadedEventEnd:400.2,responseStart:90.1,transferSize:20480}]},
    screen:{width:1920,height:1080},matchMedia:()=>({matches:false}),
    profile:{id:'acct-uuid-secret',login_id:'hong01',name:'홍길동',role,permissions:{health:true}},
    setTimeout:(f)=>{timers.push(f);},
    fetch:(url,opts)=>{sent.push({url,opts});return Promise.resolve();},
    JSON,Math,Number,Date
  });
  vm.runInContext(code,ctx);
  while(timers.length)timers.shift()();
  return sent;
}
let sent=run();
assert.equal(sent.length,1);
assert.equal(sent[0].url,'https://us.i.posthog.com/i/v0/e/');
assert.equal(sent[0].opts.credentials,'omit');
const body=sent[0].opts.body;
for(const secret of ['acct-uuid-secret','hong01','홍길동','name=','%ED','w123','permissions','health'])
  assert.ok(!body.includes(secret),'leaked '+secret);
const p=JSON.parse(body).properties;
assert.equal(p.role,'admin');assert.equal(p.$current_url,'https://zozolhs.github.io/hanyang-she-test/roster.html');
assert.equal(p.$process_person_profile,false);assert.equal(p.load_ms,812);assert.equal(p.transfer_kb,20);
assert.ok(Buffer.byteLength(body)<1024,'payload under 1 KB');
assert.equal(run({dnt:'1'}).length,0,'Do Not Track honoured');
assert.equal(run({protocol:'file:'}).length,0,'no capture outside https');
assert.equal(JSON.parse(run({role:'<script>'})[0].opts.body).properties.role,'unknown');
console.log('PASS analytics: one request <1KB, no account/worker data, DNT and https only, bytes='+Buffer.byteLength(body));

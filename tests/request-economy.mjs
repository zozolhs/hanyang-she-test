// Each server call must stay one request: cache:"no-store" on a cross-origin POST turns off the
// browser's CORS preflight cache and sends an extra OPTIONS before every single call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../',import.meta.url),read=f=>fs.readFileSync(new URL(f,root),'utf8');
let posts=0;
for(const f of fs.readdirSync(root).filter(f=>f.endsWith('.js')&&f!=='sw.js')){
  const s=read(f);
  for(const m of s.matchAll(/fetch\(/g)){
    // The option object that follows this call, up to its closing bracket.
    let depth=0,i=m.index+5,end=i;for(;i<s.length;i++){if(s[i]==='(')depth++;else if(s[i]===')'&&--depth===0){end=i;break;}}
    const call=s.slice(m.index,end).replace(/\/\/[^\n]*/g,'');
    if(!/method:\s*["'](POST|OPTIONS)["']/.test(call))continue;posts++;
    assert.ok(!/cache:\s*["']no-store["']/.test(call),f+': POST/OPTIONS fetch must not use cache:"no-store"');
  }
}
assert.ok(posts>=5,'fetch calls found: '+posts);
// Safe only because every answer says no-store itself and the preflight answer may be reused.
const gw=read('supabase/functions/_shared/gateway.ts');
assert.match(gw,/Cache-Control["']?\s*:\s*["'][^"']*no-store/i);
assert.match(gw,/Access-Control-Max-Age["']?\s*:\s*["']7200["']/i);
for(const d of fs.readdirSync(new URL('supabase/functions/',root)).filter(d=>d.startsWith('she-v24-'))){
  const s=read('supabase/functions/'+d+'/index.ts');
  if(s.includes('_shared/gateway.ts'))continue;
  if(/Access-Control-Max-Age/i.test(s))assert.ok(/Access-Control-Max-Age["']?\]?\s*[:=]\s*["']7200["']/i.test(s),d+': preflight reuse time');
}
console.log('request economy ok ('+posts+' calls)');

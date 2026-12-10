import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const base='3b9baa480291e3570ad18574b49e65b91228ab36';
const patterns=['main_v1_roster_master','roster_delta_commit','she_v24_cas_update_store','she_v24_cas_patch_store','she_confirm_education','she_confirm_iris','she_v24_roster_commit_v2','store_put','store_patch'];
const map={};
for(const p of patterns){
 let output;try{output=execFileSync('git',['grep','-n','-I','-F',p,base,'--','*.js','*.html','*.ts','*.sql'],{encoding:'utf8',maxBuffer:32*1024*1024});}catch(e){if(e.status===1)output='';else throw e;}
 map[p]=output.trim().split('\n').filter(Boolean).map(l=>{const m=l.match(/^[^:]+:(.+?):(\d+):/);return m?m[1]+':'+m[2]:'unparsed';}).filter(x=>! /^(qa\/|tests\/)/.test(x));
}
assert.ok(map.main_v1_roster_master.some(x=>x.startsWith('roster-dashboard-core.js:')));
assert.ok(map.roster_delta_commit.some(x=>x.startsWith('she-v24-index.js:')));
console.log('A1_STORAGE_REFERENCES '+JSON.stringify(map));
const roster=execFileSync('git',['show',base+':roster-dashboard-core.js'],{encoding:'utf8'});
const lines=roster.split('\n').map((l,i)=>({line:i+1,text:l})).filter(x=>/localStorage|sessionStorage|indexedDB/.test(x.text));
console.log('A1_ROSTER_BROWSER_STORAGE '+JSON.stringify(lines.map(x=>({line:x.line,kind:x.text.match(/localStorage|sessionStorage|indexedDB/)?.[0]}))));

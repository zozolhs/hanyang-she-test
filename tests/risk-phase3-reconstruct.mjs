import {readPhase3} from './risk-phase4-reconstruct.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
export const base='b892b23db7b83b3b33becb5f68890b787cab1a38';
export const rules={
  "risk-core.js": [
    [
      "loadUsersFromStorage",
      "return;"
    ],
    [
      "saveUsersToStorage",
      "return;"
    ]
  ],
  "risk-import.js": [
    [
      "simulateSamplePdfUpload",
      "return;"
    ],
    [
      "simulateUserPhotoExcelUpload",
      "return;"
    ]
  ],
  "risk-server-compat.js": [
    [
      "saveToLocalIDB",
      "return false;"
    ],
    [
      "loadFromLocalIDB",
      "return null;"
    ],
    [
      "updateUsersOnlyInLocalIDB",
      "return;"
    ],
    [
      "getAdminPassword",
      "return '';"
    ],
    [
      "setAdminPassword",
      "throw new Error('구형 관리자 암호 기능은 비활성화됐습니다. Supabase Auth 계정으로 관리하세요.');"
    ],
    [
      "saveUsersMasterToSupabase",
      "return;"
    ]
  ]
};
export const original=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
export function expectedPhase3(p){
 let s=original(p);
 if(p==='risk.html'){
  for(const path of Object.keys(rules)){
   const prev=path==='risk-server-compat.js'?'split1':'split2';
   const a='src="./'+path+'?v=20261210-risk-'+prev+'"';
   assert.equal(s.split(a).length,2,path);s=s.replace(a,'src="./'+path+'?v=20261210-risk-split3"');
  }
 }else for(const [name,terminal] of rules[p]||[]){
  const match=new RegExp('^( +)(?:async )?function '+name+'\\([^\\n]*\\) \\{\\n','m').exec(s);
  assert.ok(match,name);
  const indent=match[1],begin=match.index+match[0].length,end=s.indexOf('\n'+indent+'}',begin);
  const needle=indent+'  '+terminal+'\n',cut=s.slice(begin,end).indexOf(needle);
  assert.ok(end>begin&&cut>=0,name);
  assert.ok(cut===0||s[begin+cut-1]==='\n',name);
  const from=begin+cut+needle.length-1;
  assert.ok(s.slice(from,end).trim(),name);s=s.slice(0,from)+s.slice(end);
 }
 return s;
}
// Earlier structural reconstruction is meaningful only after the actual live file
// is independently checked against the exact allowlisted deletion transform.
export function readPhase2(p){
 const current=readPhase3(p);
 if(p==='risk.html'||Object.hasOwn(rules,p)){
  assert.equal(current,expectedPhase3(p),'Unexpected non-allowlisted change: '+p);
  return original(p);
 }
 return current;
}

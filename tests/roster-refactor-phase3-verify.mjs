import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
export const phase2='18a1a202e303538fde000fa1cd617fa957dab10a';
export const names=['initAllEduInputs','updateRowNumbers','getRowEducationState'];
export const oldTag='<script src="./roster-dashboard-core.js?v=20261210-roster-split2"></script>';
export const newTag=oldTag.replace('split2','split3');
export const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
export const read2=p=>execFileSync('git',['show',phase2+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
export function verifyPhase3(){
 const base=read2('roster-dashboard-core.js'),actual=read('roster-dashboard-core.js');
 const cuts=names.map(n=>{const m=base.match(new RegExp('^function '+n+'\\([^\\n]*\\) \\{\\n[\\s\\S]*?^\\}\\n','m'));assert.ok(m,n);return m[0];});
 let expected=base;
 for(const [i,cut] of cuts.entries()){assert.equal(expected.split(cut).length,2,names[i]);expected=expected.replace(cut,'');}
 assert.equal(actual,expected,'Only allowlisted function declarations may be removed');
 const oldHtml=read2('roster.html');assert.equal(oldHtml.split(oldTag).length,2);assert.equal(read('roster.html'),oldHtml.replace(oldTag,()=>newTag));
 return {base,actual,cuts};
}

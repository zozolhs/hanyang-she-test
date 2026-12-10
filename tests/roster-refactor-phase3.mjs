import assert from 'node:assert/strict';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {verifyPhase3,names,phase2} from './roster-refactor-phase3-verify.mjs';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const {base,actual,cuts}=verifyPhase3();
const parse=s=>{const sf=ts.createSourceFile('roster.js',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);assert.equal(sf.parseDiagnostics.length,0);return sf;};
const a=parse(base),b=parse(actual),removed=new Set();
for(const [i,n] of names.entries()){
 const matches=a.statements.filter(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n);
 assert.equal(matches.length,1,n);assert.equal(cuts[i].trim(),matches[0].getText(a));removed.add(matches[0]);
 const re=new RegExp('\\b'+n+'\\b','g');
 assert.equal([...base.matchAll(re)].length,1,n+' must have no other textual use in original core');
 assert.equal([...actual.matchAll(re)].length,0,n);
}
assert.deepEqual(a.statements.filter(n=>!removed.has(n)).map(n=>n.getText(a)),b.statements.map(n=>n.getText(b)));
const args=['grep','-n','-w','-E',names.join('|'),phase2,'--','*.js','*.html','*.ts','*.mjs','*.json',':!tests/**',':!qa/**',':!roster-dashboard-core.js'];
let matches='';try{matches=execFileSync('git',args,{encoding:'utf8',maxBuffer:4*1024*1024});}catch(e){if(e.status!==1)throw e;}
assert.equal(matches,'','Other tracked runtime code references a removal candidate');
new vm.Script(actual);
console.log('ROSTER_PHASE3_PARITY',JSON.stringify({removed:names.length,bytes:Buffer.byteLength(base)-Buffer.byteLength(actual),lines:base.split('\n').length-actual.split('\n').length,retainedStatementsUnchanged:true,noOtherRuntimeReferences:true}));

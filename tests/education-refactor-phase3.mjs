import assert from 'node:assert/strict';
import vm from 'node:vm';import {createRequire} from 'node:module';import {verifyPhase3,names} from './education-refactor-phase3-verify.mjs';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');const {base,actual,cuts}=verifyPhase3();
const parse=s=>{const sf=ts.createSourceFile('education.js',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);assert.equal(sf.parseDiagnostics.length,0);return sf;};const a=parse(base),b=parse(actual);
const declarations=(sf,n)=>sf.statements.filter(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n);
for(const [i,n] of names.entries()){const old=declarations(a,n),now=declarations(b,n);assert.equal(old.length,2,n);assert.equal(now.length,1,n);assert.equal(now[0].getText(b),old[1].getText(a));assert.equal(cuts[i].trim(),old[0].getText(a));}
const removed=new Set(names.map(n=>declarations(a,n)[0]));assert.deepEqual(a.statements.filter(n=>!removed.has(n)).map(n=>n.getText(a)),b.statements.map(n=>n.getText(b)));new vm.Script(actual);console.log('EDU_PHASE3_PARITY',JSON.stringify({removed:names.length,bytes:Buffer.byteLength(base)-Buffer.byteLength(actual),lines:base.split('\n').length-actual.split('\n').length,activeDeclarationsUnchanged:true}));

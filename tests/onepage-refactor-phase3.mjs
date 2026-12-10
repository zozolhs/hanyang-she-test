import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {verifyPhase3,names,cuts,read} from './onepage-refactor-phase3-verify.mjs';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const {old,actual}=verifyPhase3();
const parse=s=>{const f=ts.createSourceFile('onepage.js',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);assert.equal(f.parseDiagnostics.length,0);return f;};
const a=parse(old),b=parse(actual),removed=new Set();
for(const [i,n] of names.entries()){
 const nodes=a.statements.filter(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.length===1&&s.declarationList.declarations[0].name.getText(a)===n);
 assert.equal(nodes.length,1);assert.equal(nodes[0].getText(a),cuts[i].trim());
 const init=nodes[0].declarationList.declarations[0].initializer;assert.ok(ts.isArrayLiteralExpression(init));assert.ok(init.elements.every(x=>ts.isStringLiteral(x)));
 removed.add(nodes[0]);const re=new RegExp('\\b'+n+'\\b','g');assert.equal([...old.matchAll(re)].length,1);assert.ok(!new RegExp('\\b'+n+'\\b').test(actual));
 for(const file of ['onepage-integrated.html','mobile-export-guard.js','ehs-deferred-libs.js'])assert.ok(!new RegExp('\\b'+n+'\\b').test(read(file)),file+':'+n);
}
assert.deepEqual(a.statements.filter(s=>!removed.has(s)).map(s=>s.getText(a)),b.statements.map(s=>s.getText(b)));
assert.doesNotMatch(old,/\b(?:eval|Function)\s*\(/);new vm.Script(actual);
console.log('ONEPAGE_PHASE3_PARITY',JSON.stringify({removed:names.length,bytes:Buffer.byteLength(old)-Buffer.byteLength(actual),retainedStatementsUnchanged:true}));

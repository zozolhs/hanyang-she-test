import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {verifyPhase3,names} from './portal-refactor-phase3-verify.mjs';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const {old,actual}=verifyPhase3();
const parse=s=>{const f=ts.createSourceFile('portal.js',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);assert.equal(f.parseDiagnostics.length,0);return f;};
const a=parse(old),b=parse(actual),removed=new Set(names);
function declarations(f){const outer=f.statements.find(s=>ts.isExpressionStatement(s)&&ts.isCallExpression(s.expression));assert.ok(outer);const fn=outer.expression.expression;assert.ok(ts.isParenthesizedExpression(fn)&&ts.isArrowFunction(fn.expression));return fn.expression.body.statements;}
const as=declarations(a),bs=declarations(b);
const vars=(ss,f)=>ss.flatMap(s=>ts.isVariableStatement(s)?s.declarationList.declarations.map(d=>({name:d.name.getText(f),text:d.getText(f)})):[]);
const av=vars(as,a),bv=vars(bs,b);
for(const n of names){assert.equal(av.filter(d=>d.name===n).length,1);assert.equal(bv.filter(d=>d.name===n).length,0);assert.equal([...old.matchAll(new RegExp('\\b'+n+'\\b','g'))].length,1);assert.ok(!new RegExp('\\b'+n+'\\b').test(actual));}
assert.deepEqual(av.filter(d=>!removed.has(d.name)),bv);
assert.deepEqual(as.filter(s=>!ts.isVariableStatement(s)).map(s=>s.getText(a)),bs.filter(s=>!ts.isVariableStatement(s)).map(s=>s.getText(b)));
assert.doesNotMatch(old,/\b(?:eval|Function)\s*\(/);
new vm.Script(actual);
console.log('PORTAL_PHASE3_PARITY',JSON.stringify({removed:4,bytes:Buffer.byteLength(old)-Buffer.byteLength(actual),allRetainedDeclarationsUnchanged:true,allOtherStatementsUnchanged:true}));

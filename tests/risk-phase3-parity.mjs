import {readPhase3} from './risk-phase4-reconstruct.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {rules,original,expectedPhase3,readPhase2} from './risk-phase3-reconstruct.mjs';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
function find(source,name){
 const sf=ts.createSourceFile('risk.js',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);assert.equal(sf.parseDiagnostics.length,0);
 const matches=[];function walk(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)matches.push(n);ts.forEachChild(n,walk);}walk(sf);
 assert.equal(matches.length,1,name);return {sf,node:matches[0]};
}
const totals={before:0,after:0,functions:0,removedStatements:0};
for(const [p,rs] of Object.entries(rules)){
 const before=original(p),after=readPhase3(p);assert.equal(after,expectedPhase3(p));readPhase2(p);
 new vm.Script(after,{filename:p});totals.before+=Buffer.byteLength(before);totals.after+=Buffer.byteLength(after);
 for(const [name,terminal] of rs){
  const a=find(before,name),b=find(after,name),old=a.node.body.statements,now=b.node.body.statements;
  const last=now.length-1;
  assert.ok(old.length>now.length,name);assert.ok(ts.isReturnStatement(now[last])||ts.isThrowStatement(now[last]),name);
  assert.equal(now[last].getText(b.sf),terminal);
  assert.deepEqual(now.map(n=>n.getText(b.sf)),old.slice(0,now.length).map(n=>n.getText(a.sf)));
  // Removing unreachable var/function declarations could affect hoisted bindings.
  // Reject any such declarations in the removed tail, even in nested blocks.
  for(const n of old.slice(now.length)){
   function visit(x){
    assert.ok(!ts.isFunctionDeclaration(x),'hoisted function: '+name);
    if(ts.isVariableDeclarationList(x))assert.ok(x.flags & (ts.NodeFlags.Let|ts.NodeFlags.Const),'hoisted var: '+name);
    ts.forEachChild(x,visit);
   }visit(n);
  }
  function evaluate(fn,sf,trace){
   const storage={removeItem(k){trace.push(['removeItem',k]);},getItem(){throw Error('unexpected read');},setItem(){throw Error('unexpected write');}};
   const noAccess=new Proxy({}, {get(){throw Error('unexpected access');}});
   const c=vm.createContext({alert:m=>trace.push(['alert',m]),localStorage:storage,window:noAccess,indexedDB:noAccess,sb:noAccess});
   vm.runInContext(fn.getText(sf)+'\nthis.call='+name,c);return c.call;
  }
  async function run(fn){try{return {ok:true,result:await fn()};}catch(e){return {ok:false,error:e.message};}}
  const oldTrace=[],newTrace=[],oldResult=await run(evaluate(a.node,a.sf,oldTrace)),newResult=await run(evaluate(b.node,b.sf,newTrace));
  assert.deepEqual(newResult,oldResult,name);assert.deepEqual(newTrace,oldTrace,name);
  if(name==='loadUsersFromStorage')assert.deepEqual(newTrace,[['removeItem','HANYANG_SAFETY_USERS_V1']]);
  if(name.startsWith('simulate'))assert.equal(newTrace[0][0],'alert');
  if(name==='setAdminPassword')assert.equal(newResult.ok,false);
  totals.functions++;totals.removedStatements+=old.length-now.length;
  console.log('DEAD_TAIL_PARITY',name,'PASS');
 }
}
readPhase2('risk.html');assert.ok(totals.after<totals.before);console.log('RISK_PHASE3_PARITY',JSON.stringify({...totals,saved:totals.before-totals.after}));

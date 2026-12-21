import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const id='main_v1_roster_master',v='2026-12-09T00:00:00.000Z',v2='2026-12-09T00:00:01.000Z';
const batch='20000000-0000-4000-8000-000000000001';
for(const file of ['supabase/functions/she-v24-store/index.ts','supabase/functions/she-v24-extension-v2/index.ts']){
 // Inline the shared gateway core the way Deno links it, then drop the npm import (db is mocked).
 const gateway=fs.readFileSync('supabase/functions/_shared/gateway.ts','utf8').replace(/^export /gm,'');
 const source=fs.readFileSync(file,'utf8').replace(/^import \{\n[\s\S]*?\n\} from "\.\.\/_shared\/gateway\.ts";\n/m,()=>gateway).replace(/^import \{ createClient \} from [^;]+;/m,'');
 // Run the actual Deno handler after transpilation, with an isolated DB mock.
 const tr=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}});
 assert.equal(tr.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
 let handler,role='super_admin',permissions={},requests=[],commitErrors=[],commitData=null,delays=[];
 const original={uid:'qa-2',name:'가상',birth:'900101',phone:'private-phone',notes:'private-note',eduCommon:'2026-12-01 8h'};
 const delta={protocol:2,id,updated_at:v2,base_count:1,item_count:1,ops:[{kind:'delete',uid:'qa-1'},{kind:'add',uid:'qa-2',item:original}],documents:[{private:'never project'}],users:[{private:'never project'}]};
 const db={rpc:async(name,args)=>{
  requests.push({name,args});
  if(name==='she_v24_gateway_auth'||name==='she_v24_gateway_auth_net')return {data:{code:200,account:{id:'10000000-0000-4000-8000-000000000001',role,status:'approved',permissions}}};
  if(name==='she_v24_roster_read_delta_v2')return {data:delta};
  if(name==='she_v24_roster_stage_v2')return {data:{status:'ok',part_index:args.p_index}};
  if(name==='she_v24_roster_abort_v2')return {data:{status:'ok'}};
  if(name==='she_v24_roster_commit_v2'&&commitErrors.length)return {data:null,error:commitErrors.shift()};
  if(name==='she_v24_roster_commit_v2'&&commitData)return {data:commitData};
  if(name==='she_v24_roster_commit_v2')return {data:{status:'ok',updated_at:v2,unchanged:true}};
  if(name==='she_v24_sync_targets')return {data:[]};
  return {data:null,error:null};
 },from:table=>{
  const q={select(){return q;},eq(){return q;},is(){return q;},neq(){return q;},order(){return q;},range:async()=>({data:[]}),maybeSingle:async()=>({data:table==='hanyang_safety_store'?{id,updated_at:v2,items:[original],documents:[],users:[]}:null})};return q;
 }};
 const context=vm.createContext({console:{info(){},warn(){},error(){}},URL,Request,Response,TextEncoder,TextDecoder,crypto:webcrypto,AbortController,setTimeout:(f,ms)=>{if(ms>=200&&ms<=2400)delays.push(ms);return setTimeout(f,Math.min(ms,5));},clearTimeout,fetch:async()=>new Response('{}'),createClient:()=>db,Deno:{env:{get:key=>key==='SHE_V24_ALLOWED_ORIGIN'?'https://zozolhs.github.io':'mock-value'},serve:f=>{handler=f;}}});
 vm.runInContext(tr.outputText,context,{filename:file});
 assert.equal(typeof handler,'function');
 const call=async(body)=>{const res=await handler(new Request('https://qa.invalid/',{method:'POST',headers:{Origin:'https://zozolhs.github.io',Authorization:'Bearer '+'a'.repeat(43),'Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:res.status,data:await res.json()};};
 if(file.includes('store/')){
  let r=await call({action:'roster_delta_part',batch_id:batch,expected_updated_at:v,part_index:0,part_count:2,ops:[{kind:'delete',uid:'qa-1'}]});assert.equal(r.status,200);
  r=await call({action:'roster_delta_abort',batch_id:batch});assert.equal(r.status,200);
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops});assert.equal(r.status,200);
  // Without merge the original 9-argument call is unchanged; merge:true adds only p_merge.
  const commits=()=>requests.filter(x=>x.name==='she_v24_roster_commit_v2');
  assert.ok(!Object.hasOwn(commits().at(-1).args,'p_merge'));
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops,merge:false});assert.equal(r.status,200);
  assert.ok(!Object.hasOwn(commits().at(-1).args,'p_merge'));
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops,merge:true});assert.equal(r.status,200);
  assert.equal(commits().at(-1).args.p_merge,true);
  assert.deepEqual(Object.keys(commits().at(-1).args).filter(k=>k!=='p_merge'),Object.keys(commits().at(-2).args));
  const before=commits().length;
  for(const merge of ['true',1,null,{}]){
   r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops,merge});assert.equal(r.status,400);
  }
  assert.equal(commits().length,before);
  // Timeout retry: a rolled-back timeout/lock/deadlock error is sent again with identical arguments,
  // at most three more times; other errors and conflict answers are never retried.
  const body={action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops,merge:true};
  let n0=commits().length;delays=[];
  commitErrors=[{code:'57014',message:'canceling statement due to statement timeout'},{code:'55P03',message:'lock timeout'}];
  r=await call(body);assert.equal(r.status,200);assert.equal(commits().length-n0,3);
  assert.ok(commits().slice(-3).every(x=>JSON.stringify(x.args)===JSON.stringify(commits().at(-1).args)));
  assert.equal(delays.length,2);assert.ok(delays[0]>=200&&delays[0]<=600&&delays[1]>=400&&delays[1]<=1200,String(delays));
  n0=commits().length;commitErrors=[{code:'57014'},{code:'57014'},{code:'40P01'},{code:'57014'},{code:'57014'}];
  r=await call(body);assert.equal(r.status,503);assert.equal(commits().length-n0,4);commitErrors=[];
  for(const error of [{code:'42501',message:'permission denied'},{message:'fetch failed'},{code:'PGRST301'}]){
   n0=commits().length;commitErrors=[error];
   r=await call(body);assert.equal(r.status,503);assert.equal(commits().length-n0,1);
  }
  n0=commits().length;commitData={status:'conflict'};
  r=await call(body);assert.equal(r.status,409);assert.equal(commits().length-n0,1);commitData=null;
  n0=commits().length;commitErrors=[{code:'57014'}];
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops});assert.equal(r.status,200);
  assert.equal(commits().length-n0,2);assert.ok(!Object.hasOwn(commits().at(-1).args,'p_merge'));
  assert.ok(requests.filter(x=>x.name.startsWith('she_v24_roster_')&&x.args.p_actor).every(x=>/^[a-f0-9]{64}$/.test(x.args.p_session)));
  assert.equal(requests.filter(x=>x.name==='she_v24_sync_targets').length,0);
  role='viewer_admin';permissions={roster:true};
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:[]});assert.equal(r.status,403);
  r=await call({action:'roster_delta_part',batch_id:batch,expected_updated_at:v,part_index:0,part_count:1,ops:[{kind:'delete',uid:'qa-1'}]});assert.equal(r.status,403);
 }
 role='viewer_admin';permissions={education:true,education_schedule:true,roster:false};
 const digest=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode('[]'))).toString('hex');
 const scoped=file.includes('extension-v2'),view='education_redacted_v2:'+digest+(scoped?':education_schedule':'');
 const r=await call({action:scoped?'education_scoped_roster':'store_education_roster',scope:'education_schedule',if_updated_at:v,if_view:view,delta_v2:true});
 assert.equal(r.status,200,file+JSON.stringify(r.data));assert.ok(r.data.delta);assert.equal(r.data.delta.protocol,2);
 const serialized=JSON.stringify(r.data);
 assert.ok(!serialized.includes('private-phone')&&!serialized.includes('private-note')&&!serialized.includes('900101')&&!serialized.includes('never project'));
 assert.deepEqual(JSON.parse(serialized).delta.ops.map(x=>x.kind),['delete','add']);
 console.log('PASS actual transpiled Edge handler',file,'stage/permission or redacted projection');
}

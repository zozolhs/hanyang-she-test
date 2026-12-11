import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const id='main_v1_roster_master',v='2026-12-09T00:00:00.000Z',v2='2026-12-09T00:00:01.000Z';
const batch='20000000-0000-4000-8000-000000000001';
for(const variant of ['compatibility','strict']){
const file='supabase/functions/she-v24-store/index.ts';
 const source=(variant==='compatibility'?execFileSync('git',['show','106e8d1cca00b7a9509efe62554b2cee5f421776:'+file],{encoding:'utf8'}):fs.readFileSync(file,'utf8')).replace(/^import \{ createClient \} from [^;]+;/m,'');
 // Run the actual Deno handler after transpilation, with an isolated DB mock.
 const tr=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}});
 assert.equal(tr.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
 let handler,role='super_admin',permissions={},requests=[],authCode=200;
 const original={uid:'qa-2',name:'가상',birth:'900101',phone:'private-phone',notes:'private-note',eduCommon:'2026-12-01 8h'};
 const delta={protocol:2,id,updated_at:v2,base_count:1,item_count:1,ops:[{kind:'delete',uid:'qa-1'},{kind:'add',uid:'qa-2',item:original}],documents:[{private:'never project'}],users:[{private:'never project'}]};
 const db={rpc:async(name,args)=>{
  requests.push({name,args});
  if(name==='she_v24_gateway_auth')return {data:{code:authCode,account:{id:'10000000-0000-4000-8000-000000000001',role,status:'approved',permissions}}};
  if(name==='she_v24_roster_read_delta_v2')return {data:delta};
  if(name==='she_v24_roster_stage_v2')return {data:{status:'ok',part_index:args.p_index}};
  if(name==='she_v24_roster_abort_v2')return {data:{status:'ok'}};
  if(name==='she_v24_roster_commit_v2'||name==='she_v24_cas_update_store'||name==='she_v24_cas_patch_store'||name==='she_v24_confirm_education')return {data:{status:'ok',updated_at:v2,unchanged:true}};
  if(name==='she_v24_sync_targets')return {data:[]};
  return {data:null,error:null};
 },from:table=>{
  const q={select(){return q;},eq(){return q;},is(){return q;},neq(){return q;},order(){return q;},range:async()=>({data:[]}),maybeSingle:async()=>({data:table==='hanyang_safety_store'?{id,updated_at:v2,items:[original],documents:[],users:[]}:null})};return q;
 }};
 const context=vm.createContext({console:{info(){},warn(){},error(){}},URL,Request,Response,TextEncoder,TextDecoder,crypto:webcrypto,AbortController,setTimeout,clearTimeout,fetch:async()=>new Response('{}'),createClient:()=>db,Deno:{env:{get:key=>key==='SHE_V24_ALLOWED_ORIGIN'?'https://zozolhs.github.io':'mock-value'},serve:f=>{handler=f;}}});
 vm.runInContext(tr.outputText,context,{filename:file});
 assert.equal(typeof handler,'function');
 const call=async(body)=>{const res=await handler(new Request('https://qa.invalid/',{method:'POST',headers:{Origin:'https://zozolhs.github.io',Authorization:'Bearer '+'a'.repeat(43),'Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:res.status,data:await res.json()};};
 if(file.includes('store/')){
  const strict=variant==='strict',mutations=()=>requests.filter(x=>['she_v24_cas_update_store','she_v24_cas_patch_store','she_v24_roster_commit_v2','she_v24_roster_stage_v2','she_v24_roster_abort_v2','she_v24_confirm_education','she_v24_sync_targets'].includes(x.name)).length;
  const put={action:'store_put',id,expected_updated_at:v,documents:[],users:[],items:[{uid:'qa-valid'}]};
  const patch={action:'store_patch',id,expected_updated_at:v,documents:[],users:[],item_count:1,changes:[{index:0,key:'qa-2',item:original}]};
  for(const body of [put,patch]){
   let before=mutations();
   const reply=await call(body);
   assert.equal(reply.status,strict?426:200,variant+JSON.stringify(reply));
   assert.equal(mutations(),before+(strict?0:1));
   if(strict)assert.match(reply.data.error,/최신 화면/);
  }
  for(const items of [[{uid:'same'},{uid:'same'}],[{}],[{uid:''}],[{uid:1}],[null]]){
   const before=mutations();assert.equal((await call({...put,items})).status,strict?426:400);assert.equal(mutations(),before);
  }
  for(const [r,p] of [['viewer_admin',{roster:true}],['admin',{roster:true}],['admin',{education:true,education_write:true}],['worker',{}]]){
   role=r;permissions=p;const before=mutations();for(const body of [put,patch])assert.equal((await call(body)).status,403);assert.equal(mutations(),before);
  }
  role='admin';permissions={roster:true,roster_write:true};
  if(strict){const before=mutations();for(const body of [put,patch])assert.equal((await call(body)).status,426);assert.equal(mutations(),before);}
  authCode=401;{const before=mutations();assert.equal((await call(put)).status,401);assert.equal(mutations(),before);}authCode=200;
  role='super_admin';permissions={};
  const beforeOther=mutations();
  for(const body of [{...put,id:'main_v1_edu_schedule',items:[{id:'qa-edu'}]},{...put,id:'main_v1_health_followup',items:[{id:'qa-health'}]},{...patch,id:'main_v1_edu_schedule',changes:[{index:0,key:'qa-edu',item:{id:'qa-edu'}}]}])assert.equal((await call(body)).status,200,JSON.stringify(body));
  assert.equal(mutations(),beforeOther+3);
  {const before=mutations();assert.equal((await call({action:'store_put_batch',rows:[put]})).status,400);assert.equal(mutations(),before);}
  role='admin';permissions={education:true,education_write:true};
  {const before=mutations();assert.equal((await call({action:'store_confirm_education',event_id:'qa-edu',expected_updated_at:v,attendance:{'qa-2':'attended'}})).status,200);assert.equal(mutations(),before+1);}
  role='super_admin';permissions={};
  console.log('A7_LEGACY_ROUTE_MATRIX',variant,'authorized legacy, malformed UID, read-only roles, expired session, education/health writes, safety mixed batch and education domain transaction');
  const full=await call({action:'store_get',id});assert.equal(full.status,200);assert.equal(full.data.roster_delta_v2,true);assert.equal(full.data.row.id,id);
  let r=await call({action:'roster_delta_part',batch_id:batch,expected_updated_at:v,part_index:0,part_count:2,ops:[{kind:'delete',uid:'qa-1'}]});assert.equal(r.status,200);
  r=await call({action:'roster_delta_abort',batch_id:batch});assert.equal(r.status,200);
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops});assert.equal(r.status,200);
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
 console.log('A7_EDGE_PASS',variant,'V2 stage/abort/commit, viewer denied, redacted read contract');
}

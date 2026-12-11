import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const ts=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('typescript');
const id='main_v1_roster_master',v='2026-12-09T00:00:00.000Z',v2='2026-12-09T00:00:01.000Z';
const batch='20000000-0000-4000-8000-000000000001';
for(const file of ['supabase/functions/she-v24-store/index.ts','supabase/functions/she-v24-extension-v2/index.ts']){
 const source=fs.readFileSync(file,'utf8').replace(/^import \{ createClient \} from [^;]+;/m,'');
 // Run the actual Deno handler after transpilation, with an isolated DB mock.
 const tr=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}});
 assert.equal(tr.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
 let handler,role='super_admin',permissions={},requests=[];
 const original={uid:'qa-2',name:'가상',birth:'900101',phone:'private-phone',notes:'private-note',eduCommon:'2026-12-01 8h'};
 const delta={protocol:2,id,updated_at:v2,base_count:1,item_count:1,ops:[{kind:'delete',uid:'qa-1'},{kind:'add',uid:'qa-2',item:original}],documents:[{private:'never project'}],users:[{private:'never project'}]};
 let countReply={data:{id,updated_at:v2,items_count:1,documents_count:0,users_count:0}};
 const db={rpc:async(name,args)=>{
  requests.push({name,args});
  if(name==='she_v24_gateway_auth')return {data:{code:200,account:{id:'10000000-0000-4000-8000-000000000001',role,status:'approved',permissions}}};
  if(name==='she_v24_roster_counts_v1')return countReply;
  if(name==='she_v24_roster_read_delta_v2')return {data:delta};
  if(name==='she_v24_roster_stage_v2')return {data:{status:'ok',part_index:args.p_index}};
  if(name==='she_v24_roster_abort_v2')return {data:{status:'ok'}};
  if(name==='she_v24_roster_commit_v2'||name==='she_v24_cas_update_store')return {data:{status:'ok',updated_at:v2,unchanged:true}};
  if(name==='she_v24_sync_targets')return {data:[]};
  return {data:null,error:null};
 },from:table=>{
  requests.push({name:'table-read',table});
  const q={select(){return q;},eq(){return q;},is(){return q;},neq(){return q;},order(){return q;},range:async()=>({data:[]}),maybeSingle:async()=>({data:table==='hanyang_safety_store'?{id,updated_at:v2,items:[original],documents:[],users:[]}:null})};return q;
 }};
 const context=vm.createContext({console:{info(){},warn(){},error(){}},URL,Request,Response,TextEncoder,TextDecoder,crypto:webcrypto,AbortController,setTimeout,clearTimeout,fetch:async()=>new Response('{}'),createClient:()=>db,Deno:{env:{get:key=>key==='SHE_V24_ALLOWED_ORIGIN'?'https://zozolhs.github.io':'mock-value'},serve:f=>{handler=f;}}});
 vm.runInContext(tr.outputText,context,{filename:file});
 assert.equal(typeof handler,'function');
 const call=async(body)=>{const res=await handler(new Request('https://qa.invalid/',{method:'POST',headers:{Origin:'https://zozolhs.github.io',Authorization:'Bearer '+'a'.repeat(43),'Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:res.status,data:await res.json()};};
 if(file.includes('store/')){
  const countCall=()=>call({action:'store_counts',id});
  const queries=()=>requests.filter(r=>r.name==='table-read'&&r.table==='hanyang_safety_store').length;
  const rpcCount=()=>requests.filter(r=>r.name==='she_v24_roster_counts_v1').length;
  const before=queries();
  const summary=await countCall();
  assert.equal(summary.status,200);assert.equal(summary.data.items_count,1);
  assert.equal(summary.data.redacted_for_education,false);assert.equal(queries(),before);
  countReply={data:null};assert.equal((await countCall()).status,404);
  countReply={data:{invalid:true}};assert.equal((await countCall()).status,503);
  countReply={error:{code:'XX000'}};assert.equal((await countCall()).status,503);assert.equal(queries(),before);
  countReply={error:{code:'PGRST202'}};const fallback=await countCall();assert.deepEqual(fallback.data,summary.data);
  role='viewer_admin';permissions={education:true,roster:false};
  const calls=rpcCount();const redacted=await countCall();assert.equal(redacted.status,200);
  assert.equal(redacted.data.redacted_for_education,true);assert.equal(rpcCount(),calls);
  permissions={};assert.equal((await countCall()).status,403);assert.equal(rpcCount(),calls);
  role='super_admin';console.log('COUNT_EDGE_PARITY_OK');
  for(const items of [[{uid:'same'},{uid:'same'}],[{}],[{uid:''}],[{uid:1}],[null]]){const before=requests.filter(x=>x.name==='she_v24_cas_update_store').length;const invalid=await call({action:'store_put',id,expected_updated_at:v,documents:[],users:[],items});assert.equal(invalid.status,400);assert.equal(requests.filter(x=>x.name==='she_v24_cas_update_store').length,before);}
  const valid=await call({action:'store_put',id,expected_updated_at:v,documents:[],users:[],items:[{uid:'qa-valid'}]});assert.equal(valid.status,200);
  console.log('A2_EDGE_UID_PASS legacy valid compatibility; malformed UIDs rejected before CAS');
  let r=await call({action:'roster_delta_part',batch_id:batch,expected_updated_at:v,part_index:0,part_count:2,ops:[{kind:'delete',uid:'qa-1'}]});assert.equal(r.status,200);
  r=await call({action:'roster_delta_abort',batch_id:batch});assert.equal(r.status,200);
  r=await call({action:'roster_delta_commit',id,expected_updated_at:v,documents:[],users:[],item_count:1,ops:delta.ops});assert.equal(r.status,200);
  assert.ok(requests.filter(x=>x.name.startsWith('she_v24_roster_')&&x.args?.p_actor).every(x=>/^[a-f0-9]{64}$/.test(x.args.p_session)));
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

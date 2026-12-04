// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGIN = Deno.env.get("SHE_V24_ALLOWED_ORIGIN") || "https://zozolhs.github.io";
const URL = Deno.env.get("SUPABASE_URL");
const SECRET = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!URL || !SECRET) throw new Error("Missing server credentials");
const db = createClient(URL, SECRET, {auth:{persistSession:false,autoRefreshToken:false}});
const enc = new TextEncoder();
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";
type Account = {id:string; role:string; status:string; permissions:Record<string, boolean> | null;};
class ApiError extends Error {constructor(public status:number,message:string){super(message);}}
function headers(req:Request):HeadersInit {
  const origin=req.headers.get("Origin");
  return {
    ...(origin === ORIGIN ? {"Access-Control-Allow-Origin":origin}:{}),
    "Access-Control-Allow-Headers":"authorization,content-type",
    "Access-Control-Allow-Methods":"POST,OPTIONS",
    ...(req.method==="OPTIONS" && req.headers.get("Origin")===ORIGIN ? {"Access-Control-Max-Age":"600"} : {}),
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer",
    "X-Frame-Options":"DENY",
    "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Vary":"Origin"
  };
}
// BEGIN EHS TRAFFIC GUARD V1: bounded, observe-only; no database I/O.
const trafficService="recurrence_v2";
const trafficWindow={start:0,rejected:0,ok:0,largeOrLimited:0,warnedRejected:false,warnedOk:false,warnedSize:false,warnedAccount:false};
const trafficAccounts=new Map<string,number>();
function trafficRotate(now=Date.now()){
  if(now-trafficWindow.start>=60000||now<trafficWindow.start){
    Object.assign(trafficWindow,{start:now,rejected:0,ok:0,largeOrLimited:0,warnedRejected:false,warnedOk:false,warnedSize:false,warnedAccount:false});
    trafficAccounts.clear();
  }
}
function trafficWarn(event:string,count:number){
  try{console.warn("SHE_V24_TRAFFIC",JSON.stringify({service:trafficService,event,count,window_seconds:60,scope:"edge_isolate"}));}catch{/* telemetry never changes a response */}
}
function trafficObserveStatus(status:number,now=Date.now()){
  trafficRotate(now);
  if(status>=200&&status<300){
    trafficWindow.ok++;
    if(trafficWindow.ok>=600&&!trafficWindow.warnedOk){trafficWindow.warnedOk=true;trafficWarn("success_volume",trafficWindow.ok);}
    return;
  }
  if(![400,401,403,405,413,429].includes(status))return;
  trafficWindow.rejected++;
  if(status===413||status===429){
    trafficWindow.largeOrLimited++;
    if(!trafficWindow.warnedSize){trafficWindow.warnedSize=true;trafficWarn("size_or_existing_limit",trafficWindow.largeOrLimited);}
  }
  if(trafficWindow.rejected>=30&&!trafficWindow.warnedRejected){trafficWindow.warnedRejected=true;trafficWarn("rejected_burst",trafficWindow.rejected);}
}
function trafficObserveAccount(accountId:string,now=Date.now()){
  trafficRotate(now);
  if(typeof accountId!=="string"||accountId.length>64||!accountId)return;
  if(!trafficAccounts.has(accountId)&&trafficAccounts.size>=256)return;
  const count=(trafficAccounts.get(accountId)||0)+1;
  trafficAccounts.set(accountId,count);
  if(count>=120&&!trafficWindow.warnedAccount){trafficWindow.warnedAccount=true;trafficWarn("verified_account_volume",count);}
}
// END EHS TRAFFIC GUARD V1

function send(req:Request,status:number,body:Record<string,unknown>) {
  trafficObserveStatus(status);
  return new Response(JSON.stringify(body), {status,headers:headers(req)});
}
async function hashToken(raw:string):Promise<string> {
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(raw)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
// Only confirmed invalid tokens are cached; never cache successful authorization.
const invalidHashes=new Map<string,number>();
function knownInvalid(hash:string){
 const until=invalidHashes.get(hash);
 if(until===undefined)return false;
 if(until<=Date.now()){invalidHashes.delete(hash);return false;}
 return true;
}
function rememberInvalid(hash:string){
 if(invalidHashes.size>=512&&!invalidHashes.has(hash))invalidHashes.delete(invalidHashes.keys().next().value!);
 invalidHashes.set(hash,Date.now()+15000);
}
const readWindows=new Map<string,{start:number;calls:number;rows:number;warned:boolean}>();
async function observeRead(actorId:string,scope:string,rows:number){
 if(!Number.isSafeInteger(rows)||rows<1)return;
 const now=Date.now(),key=actorId+":"+scope;
 let win=readWindows.get(key);
 if(!win||now-win.start>=60000){
  if(readWindows.size>=512&&!readWindows.has(key))readWindows.delete(readWindows.keys().next().value!);
  win={start:now,calls:0,rows:0,warned:false};readWindows.set(key,win);
 }
 win.calls++;win.rows+=rows;
 console.info("SHE_V24_AUDIT",JSON.stringify({event:"sensitive_data_read",account_id:actorId,scope,rows}));
 if(win.warned||(win.calls<30&&win.rows<100000))return;
 win.warned=true;
 const details={scope,requests:win.calls,rows:win.rows,window_seconds:60};
 console.warn("SHE_V24_SECURITY",JSON.stringify({event:"sensitive_read_burst",account_id:actorId,...details}));
 try{const {error}=await db.from("she_v24_security_events").insert({actor_id:actorId,event_type:"sensitive_read_burst",severity:"warning",details});
 if(error)console.warn("SHE_V24_SECURITY_EVENT_WRITE_FAILED");}catch{console.warn("SHE_V24_SECURITY_EVENT_WRITE_FAILED");}
}
function optionalCompany(value:unknown):string {if(value===null||value===undefined)return "";if(typeof value!=="string"||value.trim().length>150)throw new ApiError(400,"업체명 확인 필요");return value.trim();}
async function readBounded(req:Request,max:number){
 if(!req.body)return "";
 const reader=req.body.getReader();const decoder=new TextDecoder();const pieces:string[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
 if(size>max){void reader.cancel().catch(()=>{});throw new ApiError(413,"요청 크기를 초과했습니다.");}
 pieces.push(decoder.decode(value,{stream:true}));}
 pieces.push(decoder.decode());return pieces.join("");
 }finally{try{reader.releaseLock();}catch{}}
}
async function authenticate(req:Request):Promise<Account>{
 const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
 if(!bearer)throw new ApiError(401,"로그인이 필요합니다.");
 const digest=await hashToken(bearer[1]);
 if(knownInvalid(digest))throw new ApiError(401,"로그인 세션이 만료되었습니다.");
 const {data,error}=await db.rpc("she_v24_gateway_auth",{p_hash:digest});
 if(error||!data)throw new ApiError(503,"세션 검증을 할 수 없습니다.");
 if(data.code===401){if(data.cacheable===true)rememberInvalid(digest);throw new ApiError(401,"로그인 세션이 만료되었습니다.");}
 if(data.code===403)throw new ApiError(403,"승인되지 않은 계정입니다.");
 if(data.code===503)throw new ApiError(503,"시스템 점검 중입니다.");
 if(data.code!==200||!data.account)throw new ApiError(503,"계정 검증을 할 수 없습니다.");
 trafficObserveAccount(String(data.account.id));
 return data.account as Account;
}



function moduleAllowed(a:Account,write=false){return a.status==="approved"&&(a.role==="super_admin"||((a.role==="admin"||a.role==="viewer_admin")&&a.permissions?.recurrence===true&&(!write||(a.role==="admin"&&a.permissions?.recurrence_write===true))));}
function requireModule(a:Account,write=false){if(!moduleAllowed(a,write))throw new ApiError(403,"해당 업무 권한이 없습니다.");}
const P="she_v24_recurrence_documents", B="she-recurrence-private";
const MAX=20*1024*1024, TOTAL=24*1024*1024;
const types:Record<string,string>={pdf:"application/pdf",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"};
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function str(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max)fail(400,"입력 항목을 확인하세요.");return v.trim();}
function uuid(v:unknown){if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))fail(400,"식별번호 오류");return v;}
function date(v:unknown){const s=str(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s+"T00:00:00Z").toISOString().slice(0,10)!==s)fail(400,"사고일자를 확인하세요.");return s;}
function requireAdmin(a:Account){if(a.role!=="super_admin"||a.status!=="approved")fail(403,"최고관리자 전용입니다.");}
async function checkFile(f:unknown,preview=false){
 if(!(f instanceof File)||f.size<1||f.size>MAX)fail(400,"파일은 20MB 이하로 선택하세요.");
 const ext=f.name.split(".").pop()?.toLowerCase()||"",type=types[ext];
 if(!type||(preview&&ext==="pptx"))fail(400,"PDF, JPG, PNG, WEBP 또는 PPTX 형식을 확인하세요.");
 const bytes=new Uint8Array(await f.slice(0,16).arrayBuffer()),ascii=String.fromCharCode(...bytes);
 const ok=ext==="pdf"?ascii.startsWith("%PDF-"):ext==="pptx"?bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4:ext==="png"?bytes[0]===137&&ascii.slice(1,4)==="PNG":ext==="webp"?ascii.startsWith("RIFF")&&ascii.slice(8,12)==="WEBP":bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(!ok)fail(400,"파일 내용과 확장자가 일치하지 않습니다.");
 return {file:f,type,ext};
}
async function multipart(req:Request){
 const ct=req.headers.get("Content-Type")||"";
 if(!ct.startsWith("multipart/form-data;"))fail(400,"업로드 형식 오류");
 const len=Number(req.headers.get("content-length")||0);
 if(len>TOTAL+65536)fail(413,"전체 파일은 24MB 이하로 등록하세요.");
 const reader=req.body?.getReader();if(!reader)fail(400,"파일이 없습니다.");
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>TOTAL+65536){await reader.cancel();fail(413,"전체 파일은 24MB 이하로 등록하세요.");}chunks.push(value);}}
 finally{try{reader.releaseLock();}catch{}}
 return await new Response(new Blob(chunks),{headers:{"Content-Type":ct}}).formData();
}
async function upload(req:Request,a:Account){
 const form=await multipart(req),id=uuid(form.get("id")),title=str(form.get("title"),200),incident_date=date(form.get("incident_date")),category=str(form.get("category"),80);
 const orig=await checkFile(form.get("original")),separate=orig.ext==="pptx";
 const preview=separate?await checkFile(form.get("preview"),true):orig;
 if(orig.file.size+(separate?preview.file.size:0)>TOTAL)fail(413,"전체 파일은 24MB 이하로 등록하세요.");
 const original_name=str(orig.file.name,250);
 const company=optionalCompany(form.get("company"));
 const row={id,title,incident_date,category,company,original_name,original_type:orig.type,original_size:orig.file.size,preview_type:preview.type,preview_size:preview.file.size,has_separate_preview:separate,created_by:a.id,status:"uploading"};
 const {error:insertError}=await db.from(P).insert(row);
 if(insertError){const {data}=await db.from(P).select("id,status,created_by").eq("id",id).maybeSingle();if(data?.created_by===a.id&&data.status==="ready")return {id,ready:true};fail(409,"이미 처리 중이거나 실패한 등록입니다. 목록을 새로고침하세요.");}
 const paths=[id+"/original",...(separate?[id+"/preview"]:[])];
 try{
  const u=await db.storage.from(B).upload(paths[0],orig.file,{contentType:orig.type,upsert:false,cacheControl:"0"});if(u.error)throw Error("original");
  if(separate){const v=await db.storage.from(B).upload(paths[1],preview.file,{contentType:preview.type,upsert:false,cacheControl:"0"});if(v.error)throw Error("preview");}
  requireModule(await authenticate(req),true);
  const {error}=await db.from(P).update({status:"ready"}).eq("id",id).eq("status","uploading");if(error)throw Error("metadata");
  return {id,ready:true};
 }catch(e){
  const cleanup=await db.storage.from(B).remove(paths);
  if(cleanup.error)await db.from(P).update({status:"failed"}).eq("id",id);
  else await db.from(P).delete().eq("id",id);
  if(e instanceof ApiError)throw e;fail(503,"파일 등록 실패. 목록을 새로고침한 뒤 재시도하세요.");
 }
}
async function record(id:unknown){
 const {data,error}=await db.from(P).select("*").eq("id",uuid(id)).maybeSingle();
 if(error)fail(503,"자료 조회 실패");if(!data)fail(404,"자료가 없습니다.");return data;
}
async function action(req:Request,a:Account,x:Record<string,unknown>){
 if(x.action==="list"){
  const {data,error}=await db.from(P).select("id,title,incident_date,category,company,original_name,original_size,preview_size,has_separate_preview,status,created_at").or("status.in.(ready,failed,deleting),and(status.eq.uploading,created_at.lt."+new Date(Date.now()-20*60000).toISOString()+")").order("incident_date",{ascending:false}).order("created_at",{ascending:false}).limit(1000);
  if(error)fail(503,"목록 조회 실패");return {rows:(data||[]).filter(r=>a.role==="super_admin"||r.status==="ready")};
 }
 if(x.action==="view"||x.action==="original"){
  const d=await record(x.id);if(d.status!=="ready")fail(409,"등록이 완료되지 않았습니다.");
  if(x.action==="original"&&(/Android|iPhone|iPad|Mobile|iPod/i.test(req.headers.get("User-Agent")||"")))fail(403,"모바일에서는 원본 다운로드가 제한됩니다.");
  const preview=x.action==="view",path=d.id+"/"+(preview&&d.has_separate_preview?"preview":"original");
  const {data,error}=await db.storage.from(B).download(path);if(error||!data)fail(503,"파일을 불러올 수 없습니다.");
  const checked=await authenticate(req);if(checked.id!==a.id)fail(403,"계정 확인 실패");if(x.action==="original")requireAdmin(checked);else requireModule(checked);
  await observeRead(a.id,"recurrence",1);
  const h=new Headers(headers(req));h.set("Content-Type",preview?d.preview_type:d.original_type);h.set("Content-Length",String(data.size));h.set("Content-Disposition","attachment");
  return new Response(data,{status:200,headers:h});
 }
 if(x.action==="update"){
  const id=uuid(x.id),title=str(x.title,200),incident_date=date(x.incident_date),category=str(x.category,80);
  const {data,error}=await db.from(P).update({title,incident_date,category,...(Object.hasOwn(x,"company")?{company:optionalCompany(x.company)}:{})}).eq("id",id).eq("status","ready").select("id").maybeSingle();
  if(error||!data)fail(409,"수정 실패. 목록을 다시 확인하세요.");return {id};
 }
 if(x.action==="delete"){
  const d=await record(x.id);if(d.status==="uploading"&&Date.now()-Date.parse(d.created_at)<20*60000)fail(409,"등록 처리 중입니다.");
  const {data,error}=await db.from(P).update({status:"deleting"}).eq("id",d.id).eq("status",d.status).select("id").maybeSingle();
  if(error||!data)fail(409,"삭제 준비 실패");
  const removed=await db.storage.from(B).remove([d.id+"/original",...(d.has_separate_preview?[d.id+"/preview"]:[])]);
  if(removed.error)fail(503,"파일 삭제 실패. 다시 삭제하세요.");
  const del=await db.from(P).delete().eq("id",d.id).eq("status","deleting");if(del.error)fail(503,"자료 삭제 실패. 다시 삭제하세요.");
  console.info("SHE_V24_AUDIT",JSON.stringify({event:"recurrence_delete",record_id:d.id,account_id:a.id}));return {id:d.id};
 }
 fail(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);requireModule(a);
 if((req.headers.get("Content-Type")||"").startsWith("multipart/form-data;")){requireModule(a,true);return send(req,200,await upload(req,a));}
 let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");
 if(x.action==="delete"||x.action==="original")requireAdmin(a);else if(x.action!=="list"&&x.action!=="view")requireModule(a,true);const result=await action(req,a,x);return result instanceof Response?result:send(req,200,result);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("recurrence request failed");return send(req,500,{error:"서버 오류"});}
});

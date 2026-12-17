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
const trafficService="nonconformity_v2";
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


function moduleAllowed(a:Account,write=false){return a.status==="approved"&&(a.role==="super_admin"||((a.role==="admin"||a.role==="viewer_admin")&&a.permissions?.nonconformity===true&&(!write||(a.role==="admin"&&a.permissions?.nonconformity_write===true))));}
function requireModule(a:Account,write=false){if(!moduleAllowed(a,write))throw new ApiError(403,"해당 업무 권한이 없습니다.");}
const P="she_v24_nonconformities";
const categories=["유해화학물질 노출/접촉/중독","질식","개인질환","폭파/파열","협착/감김","추락/떨어짐","충돌/부딪힘","낙하/맞음","베임/찔림/절단","화재","감전","붕괴/도괴","깔림/뒤집힘","소음/분진/유해광선","서류","근골격계질환","기타","개인보호구","고소작업","화기작업","전기작업","중량물 취급","작업절차 미준수","정리정돈","안전시설물"];
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function str(v:unknown,max:number,required=true){if(typeof v!=="string"||v.length>max||(required&&!v.trim()))fail(400,"필수 입력 항목과 글자 수를 확인하세요.");return (v as string).trim();}
function uuid(v:unknown){if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))fail(400,"식별번호 오류");return v as string;}
async function action(a:Account,x:Record<string,unknown>){
 requireModule(a,x.action!=="list"&&x.action!=="detail");if(x.action==="delete"&&a.role!=="super_admin")fail(403,"삭제는 최고관리자 전용입니다.");
 if(x.action==="list"){
  const month=str(x.month,6),search=str(x.search??"",100,false),offset=x.offset??0;
  if(!/^\d{4}(0[1-9]|1[0-2])$/.test(month)||!Number.isSafeInteger(offset)||Number(offset)<0||Number(offset)>100000)fail(400,"조회 조건 오류");
  const {data,error}=await db.rpc("she_v24_nc_list",{p_month:month,p_search:search,p_offset:offset});
  if(error||!data)fail(503,"부적합 조회 실패");
  await observeRead(a.id,"nonconformity",data.rows?.length||0);return data;
 }
 if(x.action==="detail"){
  const {data,error}=await db.from(P).select("id,management_no,registered_date,trade,company,location,work_name,team_leader,violator,detector,detector_org,category,content,corrective_action,work_stopped,penalty,worker_key,revision").eq("id",uuid(x.id)).maybeSingle();
  if(error)fail(503,"상세 조회 실패");if(!data)fail(404,"등록 내용을 찾을 수 없습니다.");return {record:data};
 }
 if(x.action==="delete"){
  const id=uuid(x.id), revision=x.revision;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<1)fail(400,"상세 내용을 다시 조회하세요.");
  const {data,error}=await db.rpc("she_v24_nc_delete",{p_actor:a.id,p_id:id,p_revision:revision});
  if(error)fail(503,"삭제 결과 확인 필요. 목록을 새로고침하세요.");
  if(data?.code!==200)fail([403,404,409].includes(data?.code)?data.code:400,"삭제 대상이 변경되었거나 권한이 없습니다. 다시 조회하세요.");
  return {id:data.id,management_no:data.management_no,renumbered:data.renumbered};
 }
 if(x.action==="create"||x.action==="update"){
  const record={trade:str(x.trade,100),company:str(x.company,100),location:str(x.location??"",200,false),work_name:str(x.work_name??"",200,false),team_leader:str(x.team_leader??"",100,false),violator:str(x.violator,100),detector:str(x.detector,100),detector_org:str(x.detector_org,20),category:str(x.category,50),content:str(x.content,5000),corrective_action:str(x.corrective_action??"",5000,false),work_stopped:x.work_stopped,penalty:str(x.penalty,10)};
  const workerKey=str(x.worker_key??"",180,false);
  const payload={...record,worker_key:workerKey};
  // Old cached clients may omit the key; SQL accepts only an unambiguous exact name/company match.
  if(!["시공사","한양","생명지킴이"].includes(record.detector_org)||!categories.includes(record.category)||typeof record.work_stopped!=="boolean"||!["none","1OUT","2OUT"].includes(record.penalty))fail(400,"선택 항목을 확인하세요.");
  if(x.action==="update"){
   const id=uuid(x.id), revision=x.revision;
   if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<1)fail(400,"상세 내용을 다시 조회하세요.");
   // Optional new registration date (YYYY-MM-DD). Empty keeps the date; SQL enforces the range and
   // moves the management number with the date (same month: date part only; other month: renumbered).
   const newDate=str(x.registered_date??"",10,false);
   if(newDate&&!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(newDate))fail(400,"등록일 형식을 확인하세요.");
   const {data,error}=await db.rpc("she_v24_nc_update_v2",{p_actor:a.id,p_id:id,p_revision:revision,p_data:{...payload,registered_date:newDate}});
   if(error)fail(503,"수정 결과 확인 필요. 상세 내용을 다시 조회하세요.");
   if(data?.code!==200)fail([403,404,409].includes(data?.code)?data.code:400,newDate&&data?.code===400?"등록일은 2020-01-01부터 오늘(한국 시간)까지 선택할 수 있습니다.":"다른 변경 사항이 있습니다. 다시 조회하세요.");
   return {id:data.id,management_no:data.management_no,old_management_no:data.old_management_no??data.management_no,renumbered:data.renumbered??0};
  }
  const request=uuid(x.request_id);
  // Optional registration date (YYYY-MM-DD). Empty means today (Asia/Seoul); SQL enforces the range.
  const registeredDate=str(x.registered_date??"",10,false);
  if(registeredDate&&!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(registeredDate))fail(400,"등록일 형식을 확인하세요.");
  const {data,error}=await db.rpc("she_v24_nc_create_v2",{p_actor:a.id,p_request:request,p_data:{...payload,registered_date:registeredDate}});
  if(error)fail(503,"등록 저장 실패. 동일 입력값으로 다시 시도하세요.");if(data?.code!==200)fail(data?.code===409?409:data?.code===403?403:400,registeredDate&&data?.code===400?"등록일은 2020-01-01부터 오늘(한국 시간)까지 선택할 수 있습니다.":"등록 요청을 확인하세요.");
  return {id:data.id,management_no:data.management_no,duplicate:data.duplicate};
 }
 fail(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");return send(req,200,await action(a,x));}
 catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("nonconformity request failed");return send(req,500,{error:"서버 오류"});}
});

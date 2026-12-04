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
const trafficService="permission_v2_staging";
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



const T="she_v24_accounts";
const columns="id,login_id,display_name,department,job_rank,role,status,permissions,created_at,locked_until,updated_at";
function publicRow(a:Record<string,unknown>){return {id:a.id,login_id:a.login_id,name:a.display_name,department:a.department,job_rank:a.job_rank,role:a.role,status:a.status,permissions:a.permissions,created_at:a.created_at,locked_until:a.locked_until,updated_at:a.updated_at};}
async function notify(accountId:string){
 try{const {data,error}=await db.rpc("she_v24_sync_targets",{p_areas:[],p_account:accountId});if(error||!Array.isArray(data))return;
 await Promise.all(data.slice(0,10).map(async t=>{
  if(typeof t.topic!=="string"||!/^ehs-session-v1:[a-f0-9]{64}$/.test(t.topic))return;
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),1600);
  try{await fetch(URL+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:SECRET,Authorization:"Bearer "+SECRET},body:JSON.stringify({messages:[{topic:t.topic,event:"permission_changed",payload:{kind:"permission_changed"},private:true}]}),signal:ctl.signal});}catch{}finally{clearTimeout(timer);}
 }));
 }catch{}
}
async function action(a:Account,x:Record<string,unknown>){
 if(a.status!=="approved"||a.role!=="super_admin")throw new ApiError(403,"최고관리자 전용입니다.");
 if(x.action==="list"){
 const {data,error}=await db.from(T).select(columns).order("created_at",{ascending:false}).limit(500);
 if(error)throw new ApiError(503,"계정 조회 실패");return {users:(data||[]).map(publicRow),server_now:new Date().toISOString()};
 }
 if(x.action==="save"){
 const id=x.account_id,stamp=x.expected_updated_at;
 if(typeof id!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||typeof stamp!=="string"||stamp.length>64||!Number.isFinite(Date.parse(stamp)))throw new ApiError(400,"계정 및 기존 서버 상태를 확인하세요.");
 if(id===a.id)throw new ApiError(403,"최고관리자 권한은 변경할 수 없습니다.");
 const {data,error}=await db.rpc("she_v24_set_user_permission_v2",{p_actor:a.id,p_target:id,p_role:x.role,p_status:x.status,p_permissions:x.permissions,p_expected_updated_at:stamp});
 if(error)throw new ApiError(503,"권한 저장 결과 확인 필요");
 if(data?.code!==200)throw new ApiError([400,403,409,423].includes(data?.code)?data.code:503,data?.code===409?"다른 변경 사항이 있습니다. 목록을 새로고침하세요.":data?.code===423?"세부 모듈 권한은 연동 검증 후 개방됩니다.":"권한 변경을 확인하세요.");
 let confirmed=null;try{const result=await db.from(T).select(columns).eq("id",id).maybeSingle();if(!result.error&&result.data)confirmed=result.data;}catch{}
 await notify(id);
 const verified=data.verified===true&&confirmed?.updated_at===data.updated_at&&confirmed?.role===x.role&&confirmed?.status===x.status&&Object.entries(x.permissions as Record<string,boolean>).every(([k,v])=>confirmed?.permissions?.[k]===v);
 return {verified,account:confirmed?publicRow(confirmed):null,server_now:new Date().toISOString(),message:verified?"저장 및 재조회 확인 완료":"저장 후 최신 상태 확인이 필요합니다."};
 }
 throw new ApiError(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x))throw new ApiError(400,"요청 형식 오류");
 return send(req,200,await action(a,x));
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("permission v2 staging request failed");return send(req,500,{error:"서버 오류"});}
});

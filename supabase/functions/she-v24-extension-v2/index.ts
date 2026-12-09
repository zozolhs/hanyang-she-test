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
const MAX_BODY_BYTES = 1_500_000;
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
const trafficService="extension";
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
function scopeOf(id:string):Scope|null {
  if (id === "main_v10_meta" || /^main_v10_chunk_(0|[1-9][0-9]{0,3})$/.test(id))return "safety";
  if (id === "main_v1_roster_master") return "roster";
  if (id === "main_v1_edu_schedule") return "education";
  if (/^main_v1_health(?:_[a-z0-9_-]{1,48})?$/.test(id)) return "health";
  if (id === "main_v12_users_master") return "users_admin";
  return null;
}
function canRead(a:Account,scope:Scope):boolean {
  if (a.role==="super_admin") return true;
  if (scope==="users_admin") return false;
  // Existing worker SAFETY search stays readable; admin/viewer SAFETY is selectable.
  if (scope==="safety" && a.role==="worker") return true;
  if (a.role!=="viewer_admin" && a.role!=="admin") return false;
  // Education schedules need a minimal redacted roster, not full ROSTER access.
  if (scope==="roster") return a.permissions?.roster===true || a.permissions?.education===true;
  return a.permissions?.[scope]===true;
}
function canWrite(a:Account,scope:Scope):boolean {
  if (scope==="users_admin") return false; // use she-v24-auth instead
  if (a.role==="super_admin")return true;
  return a.role==="admin" && EDIT_SCOPES.includes(scope as typeof EDIT_SCOPES[number]) &&
    a.permissions?.[scope]===true && a.permissions?.[scope+"_write"]===true;
}

const educationScopes=["education_schedule","education_iris","education_history","education_regular","education_reports"];
function eduAllowed(a:Account,scope:string,write=false){
 if(a.status!=="approved"||!educationScopes.includes(scope))return false;
 if(a.role==="super_admin")return true;
 if(a.role!=="admin"&&a.role!=="viewer_admin")return false;
 const p=a.permissions||{},explicit=educationScopes.some(k=>Object.hasOwn(p,k)),key=explicit?scope:"education";
 return p[key]===true&&(!write||(a.role==="admin"&&p[key+"_write"]===true));
}
async function educationScoped(a:Account,input:Record<string,unknown>,write=false){
 const scope=String(input.scope||"");if(!eduAllowed(a,scope,write))throw new ApiError(403,"교육 세부 권한이 없습니다.");
 const args=write?{p_actor:a.id,p_scope:scope,p_expected:input.expected_updated_at,p_values:input.values}:{p_actor:a.id,p_scope:scope};
 if(write&&(!["education_schedule","education_iris","education_reports"].includes(scope)||typeof input.expected_updated_at!=="string"||!Number.isFinite(Date.parse(input.expected_updated_at))||!Array.isArray(input.values)))throw new ApiError(400,"저장 형식 오류");
 const conditional=!write&&typeof input.if_updated_at==="string"&&input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at));
 const {data,error}=await db.rpc(write?"she_v24_education_save_scoped_v2":conditional?"she_v24_education_projection_conditional_v2":"she_v24_education_projection_v2",conditional?{...args,p_if_updated_at:input.if_updated_at}:args);
 if(error)throw new ApiError(503,"교육 자료 처리 실패");
 if(data?.code!==200)throw new ApiError([400,403,404,409,503].includes(data?.code)?data.code:503,"교육 자료 처리 권한 또는 저장 버전을 확인하세요.");
 return data as Record<string,unknown>;
}
async function educationRoster(a:Account,input:Record<string,unknown>={}) {
  if (!eduAllowed(a,String(input.scope||"")))throw new ApiError(403,"교육 연명부 조회 권한이 없습니다.");
  // Explicit ROSTER access only: canRead(roster) also permits redacted education reads.
  const includeBirth=a.role==="super_admin" || ((a.role==="admin" || a.role==="viewer_admin") && a.permissions?.roster===true);
  // Only the operational eligibility decision is exposed, never medical reasons or case records.
  const held=new Set<string>();
  for(let offset=0;;offset+=500){
    const {data,error}=await db.from("she_v24_health_followup_cases").select("worker_uid")
      .is("closed_on",null).neq("status","cleared").order("worker_uid").range(offset,offset+499);
    if(error)throw new ApiError(503,"홍채 대상자 자격 확인 실패");
    for(const item of data||[])held.add(String(item.worker_uid));
    if(!data||data.length<500)break;
    if(offset>=99500)throw new ApiError(503,"홍채 대상자 확인 범위 초과");
  }
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([...held].sort())));
  const revisionKey=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  const view=(includeBirth?"education_birth_v2":"education_redacted_v2")+":"+revisionKey+":"+String(input.scope);
  // The permission view is part of cache validation so a permission change forces a new projection.
  const {data:revision,error:revisionError}=await db.from("hanyang_safety_store")
    .select("updated_at").eq("id","main_v1_roster_master").maybeSingle();
  if (revisionError)throw new ApiError(503,"교육 연명부 버전 확인 실패");
  if (!revision)throw new ApiError(503,"교육 연명부가 없습니다.");
  if (typeof input.if_updated_at==="string" && input.if_updated_at.length<=64 &&
      input.if_updated_at===revision.updated_at && input.if_view===view)
    return {not_modified:true,updated_at:revision.updated_at,view};
  const safe=new Set(["uid","workerNo","name","company","job","resignDate","samsungStartDate",
    "eduCommon","edu13ho","edu38ho","edu4ho","edu35ho","eduClosed",
    "eduMsds","edu2ho","eduCrane"]);
  if(includeBirth)safe.add("birth");
  const required=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];
  const projectWorker=(r:Record<string,unknown>)=>({
    ...Object.fromEntries(Object.entries(r).filter(([k])=>safe.has(k))),
    irisEligible:!String(r.resignDate||"").trim()&&!String(r.samsungStartDate||"").trim()&&
      !held.has(String(r.uid||""))&&required.every(k=>Number(/(?:^|\s)(\d+(?:\.\d+)?)\s*h\b/i.exec(String(r[k]||""))?.[1]||0)>=8)
  });
  // V2 covers insertion/removal/reordering as well as edits. Project every
  // changed item through the exact existing field allowlist and eligibility
  // function; never include original documents, users, notes or health reasons.
  if(input.delta_v2===true&&input.if_view===view&&typeof input.if_updated_at==="string"&&
     input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error:deltaError}=await db.rpc("she_v24_roster_read_delta_v2",{p_base:input.if_updated_at});
    if(!deltaError&&delta?.protocol===2&&delta.id==="main_v1_roster_master"&&Array.isArray(delta.ops)){
      const ops=delta.ops.map((op:{kind:string,uid:string,item?:Record<string,unknown>})=>
        op.kind==="delete"?{kind:"delete",uid:op.uid}:{kind:op.kind,uid:op.uid,item:projectWorker(op.item||{})});
      await observeRead(a.id,"education_roster",ops.length);
      return {delta:{protocol:2,id:"main_v1_roster_master",base_updated_at:input.if_updated_at,updated_at:delta.updated_at,
        base_count:delta.base_count,item_count:delta.item_count,ops,...(Array.isArray(delta.order)?{order:delta.order}:{})},view};
    }
  }
  // A changed eligibility/permission view cannot reuse an older projection.
  if(input.delta_v1===true&&input.if_view===view&&typeof input.if_updated_at==="string"&&
     input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error:deltaError}=await db.rpc("she_v24_read_store_delta",{p_id:"main_v1_roster_master",p_base:input.if_updated_at});
    if(!deltaError&&delta?.id==="main_v1_roster_master"&&Array.isArray(delta.changes)){
      await observeRead(a.id,"education_roster",delta.changes.length);
      return {delta:{id:"main_v1_roster_master",base_updated_at:input.if_updated_at,updated_at:delta.updated_at,
        item_count:delta.item_count,changes:delta.changes.map((ch:{index:number,key:string,item:Record<string,unknown>})=>({index:ch.index,key:ch.key,item:projectWorker(ch.item)}))},view};
    }
  }
  const {data:row,error}=await db.from("hanyang_safety_store")
    .select("items,updated_at").eq("id","main_v1_roster_master").maybeSingle();
  if(error)throw new ApiError(503,"교육 연명부 조회 실패");
  if(!row||!Array.isArray(row.items))throw new ApiError(503,"교육 연명부가 없습니다.");
  await observeRead(a.id,"education_roster",row.items.length);
  return {workers:row.items.map(projectWorker),updated_at:row.updated_at,view};
}
const CASES="she_v24_health_followup_cases", ACTIONS="she_v24_health_followup_actions";
const CASE_FIELDS="id,worker_uid,worker_no,worker_name,company,planned_entry,opened_on,reason,status,next_action,closed_on,version,updated_at";
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
function healthPermission(a:Account,write=false) {
  const p=a.permissions;
  const legacy=canWrite(a,"health");
  const allowed=a.status==="approved"&&(a.role==="super_admin"||(p&&Object.hasOwn(p,"health_followup")?((a.role==="admin"||a.role==="viewer_admin")&&p.health_followup===true&&(!write||(a.role==="admin"&&p.health_followup_write===true))):legacy));
  if(!allowed)throw new ApiError(403,"보건 사후관리 담당 권한이 없습니다.");
}
function rosterFlagPermission(a:Account) {
  if(!canWrite(a,"roster"))throw new ApiError(403,"보건관리 상태는 연명부 담당자만 조회할 수 있습니다.");
}
function uuid(v:unknown) {
  if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))throw new ApiError(400,"관리 식별번호 확인 필요");
  return v;
}
function dateValue(v:unknown,optional=false) {
  if(optional&&(v===""||v===null||v===undefined))return null;
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new ApiError(400,"날짜 형식 오류");
  const parsed=new Date(v+"T00:00:00Z");
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==v)throw new ApiError(400,"날짜 확인 필요");
  return v;
}
function offsetValue(v:unknown) {
  if(v===undefined)return 0;
  if(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>1000000)throw new ApiError(400,"조회 페이지 오류");
  return Number(v);
}
function textValue(v:unknown,max:number) {
  if(v===undefined||v===null)return "";
  if(typeof v!=="string"||v.length>max)throw new ApiError(400,"문자 입력 형식 오류");
  return v.trim();
}
async function confirmDetails(a:Account,input:Record<string,unknown>) {
  if(!eduAllowed(a,"education_schedule",true))throw new ApiError(403,"교육 확정 권한이 없습니다.");
  const id=input.event_id,expected=input.expected_updated_at,attendance=input.attendance,details=input.details;
  if(typeof id!=="string"||id.length<1||id.length>150||typeof expected!=="string"||expected.length>60||
    !Number.isFinite(Date.parse(expected))||!plain(attendance)||!plain(details)||
    Object.keys(attendance).length>1000||Object.keys(details).length>1000)
    throw new ApiError(400,"교육 확정 요청 형식 오류");
  const states=new Set(["attended","partial","cancelled","postponed","absent"]);
  const reasons=new Set(["personal","company","work","health","no_notice","other"]);
  for(const [key,status] of Object.entries(attendance)){
    if(key.length>150||typeof status!=="string"||!states.has(status))throw new ApiError(400,"참석 상태 오류");
    if(status==="attended")continue;
    const d=details[key];
    if(!plain(d)||typeof d.reason!=="string"||!reasons.has(d.reason)||
       (d.note!==undefined&&(typeof d.note!=="string"||d.note.length>250)))throw new ApiError(400,"참석 사유 확인 필요");
    if(status==="partial"&&(typeof d.hours!=="number"||!Number.isFinite(d.hours)||d.hours<=0||d.hours>24||d.hours*2%1!==0))
      throw new ApiError(400,"부분 이수시간 확인 필요");
  }
  if(Object.keys(details).some(k=>!Object.hasOwn(attendance,k)))throw new ApiError(400,"수강자 정보 오류");
  const {data,error}=await db.rpc("she_v24_confirm_education_details_v2",{
    p_event_id:id,p_expected_updated_at:expected,p_actor:a.id,p_attendance:attendance,p_details:details});
  if(error)throw new ApiError(409,"교육 확정 실패: 일정, 대상자, 실제 이수시간 및 사유를 다시 확인하세요.");
  return data as Record<string,unknown>;
}
async function confirmIris(a:Account,input:Record<string,unknown>) {
  if(!eduAllowed(a,"education_iris",true))throw new ApiError(403,"홍채 확정 권한이 없습니다.");
  const id=input.event_id,expected=input.expected_updated_at,outcomes=input.outcomes;
  if(typeof id!=="string"||id.length<1||id.length>150||typeof expected!=="string"||expected.length>64||
     !Number.isFinite(Date.parse(expected))||!plain(outcomes)||Object.keys(outcomes).length<1||Object.keys(outcomes).length>1000)
     throw new ApiError(400,"홍채 확정 요청 형식 오류");
  for(const [key,value] of Object.entries(outcomes)){
    if(key.length>150||!["done","absent","bp"].includes(String(value)))throw new ApiError(400,"홍채 등록 결과 확인 필요");
  }
  const {data,error}=await db.rpc("she_v24_confirm_iris_v2",{
    p_event_id:id,p_expected_updated_at:expected,p_actor:a.id,p_outcomes:outcomes});
  if(error){
    const msg=String(error.message||"");
    if(["일정 변경됨","확정 가능한 홍채 일정 아님","미래 일정 확정 불가","대상자별 결과 필요","등록 결과 또는 취소 사유 확인 필요","근로자 식별 불가 또는 중복","근로자 고유번호 확인 필요","재직 및 필수 5종 이수 확인 필요","입사 가능 확인이 필요한 대상자 포함","이미 물산입사일이 있는 대상자는 혈압취소 등록 불가"].includes(msg))throw new ApiError(409,msg);
    throw new ApiError(409,"홍채 확정 실패: 일정 및 대상자의 최신 상태를 확인하세요.");
  }
  console.info("SHE_V24_AUDIT",JSON.stringify({event:"iris_confirm",account_id:a.id}));
  return data as Record<string,unknown>;
}
async function healthCandidates(a:Account){
  healthPermission(a);
  const {data,error}=await db.from("hanyang_safety_store").select("items").eq("id","main_v1_roster_master").maybeSingle();
  if(error||!data||!Array.isArray(data.items))throw new ApiError(503,"연명부를 확인하지 못했습니다.");
  const keys=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];
  const uidCounts=new Map<string,number>();
  for(const w of data.items){if(w&&typeof w.uid==="string")uidCounts.set(w.uid,(uidCounts.get(w.uid)||0)+1);}
  const birthOf=(w:Record<string,unknown>)=>{
    if(uidCounts.get(String(w.uid))!==1)return "";
    const v=String(w.birth??"").trim();
    return /^[0-9. /-]{6,12}$/.test(v)?v:"";
  };
  const workers=data.items.filter((w:Record<string,unknown>)=>w&&typeof w.uid==="string"&&typeof w.name==="string").map((w:Record<string,unknown>)=>({
    uid:w.uid,no:String(w.workerNo||""),name:String(w.name||""),company:String(w.company||""),job:String(w.job||""),
    birth:birthOf(w),
    entered:String(w.samsungStartDate||""),resigned:!!String(w.resignDate||"").trim(),
    complete:keys.every(k=>Number(/(?:^|\s)(\d+(?:\.\d+)?)\s*h\b/i.exec(String(w[k]||""))?.[1]||0)>=8)
  }));
  await observeRead(a.id,"health_candidates",workers.length);
  return {workers};
}
async function healthList(a:Account,input:Record<string,unknown>){
  healthPermission(a);
  const offset=offsetValue(input.offset),search=textValue(input.search,100),filter=textValue(input.filter,20);
  if(!["","due","overdue","long","hold","retest","results","cleared","entered","closed"].includes(filter))
    throw new ApiError(400,"조회 조건 오류");
  const {data,error}=await db.rpc("she_v24_health_followup_list",{p_offset:offset,p_active:input.active===true,p_search:search,p_filter:filter});
  if(error)throw new ApiError(503,"사후관리 목록 조회 실패");
  await observeRead(a.id,"health_list",Array.isArray(data?.cases)?data.cases.length:0);
  return data as Record<string,unknown>;
}
async function healthHistory(a:Account,input:Record<string,unknown>){
  healthPermission(a);
  const id=uuid(input.case_id),offset=offsetValue(input.offset);
  const {data,error,count}=await db.from(ACTIONS).select("id,action_on,status,next_action,note,actor_id,created_at",{count:"exact"})
    .eq("case_id",id).order("id",{ascending:false}).range(offset,offset+199);
  if(error)throw new ApiError(503,"조치 이력 조회 실패");
  // Resolve display names, never account identifiers or contact information.
  const ids=[...new Set((data||[]).map(x=>x.actor_id))];
  let names=new Map();
  if(ids.length){
    const {data:users,error:e}=await db.from("she_v24_accounts").select("id,display_name").in("id",ids);
    if(!e)names=new Map((users||[]).map(u=>[u.id,u.display_name]));
  }
  await observeRead(a.id,"health_history",(data||[]).length);
  return {actions:(data||[]).map(({actor_id,...x})=>({...x,actor:String(names.get(actor_id)||"담당자")})),total:count||0};
}
async function healthFlags(a:Account){
  rosterFlagPermission(a);
  const flags:Record<string,unknown>[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await db.from(CASES).select("worker_uid,status").is("closed_on",null).order("worker_uid").range(offset,offset+499);
    if(error)throw new ApiError(503,"보건관리 상태 조회 실패");
    flags.push(...(data||[]).map(x=>({worker_uid:x.worker_uid,status:x.status==="cleared"?"cleared":"hold"})));
    if(!data||data.length<500)break;
    if(offset>=99500)throw new ApiError(503,"보건관리 조회 범위 초과");
  }
  await observeRead(a.id,"health_flags",flags.length);
  return {flags};
}
async function healthAppend(a:Account,input:Record<string,unknown>){
  healthPermission(a,true);
  const editing=input.case_id!==undefined&&input.case_id!==null&&input.case_id!=="";
  const id=editing?uuid(input.case_id):null;
  if(editing&&(!Number.isSafeInteger(input.version)||Number(input.version)<1))throw new ApiError(400,"관리 버전 확인 필요");
  const status=textValue(input.status,20);
  if(!["hold","retest","results","cleared","entered","closed"].includes(status))throw new ApiError(400,"관리 상태 확인 필요");
  const reason=editing?null:textValue(input.reason,20);
  if(!editing&&!["bp","retest","doctor","treatment","result","other"].includes(reason||""))throw new ApiError(400,"관리 사유 확인 필요");
  const note=textValue(input.note,1000);
  const {data,error}=await db.rpc("she_v24_health_followup_append_v2",{
    p_actor:a.id,p_case_id:id,p_expected_version:editing?input.version:null,
    p_worker_uid:editing?null:textValue(input.worker_uid,100),p_planned_entry:editing?null:dateValue(input.planned_entry),
    p_opened_on:editing?null:dateValue(input.opened_on),p_reason:reason,p_status:status,
    p_next_action:dateValue(input.next_action,true),p_note:note
  });
  if(error){
    const m=String(error.message||"");
    if(error.code==="23505")throw new ApiError(409,"이미 진행 중인 관리 건이 있습니다. 기존 이력을 확인하세요.");
    if(["다른 담당자가 먼저 수정했습니다","연명부 식별 불가","입사 대기 재직자만 등록 가능","실제 물산입사일 확인 필요","다음 조치 예정일 확인 필요","종결된 관리 건 수정 불가","조치 이력을 입력하세요","신규 관리 정보 확인 필요","필수 5종 교육 미완료"].includes(m))throw new ApiError(409,m);
    throw new ApiError(409,"보건 이력 저장 실패. 입력값 및 최신 관리 상태를 확인하세요.");
  }
  console.info("SHE_V24_AUDIT",JSON.stringify({event:"health_followup_write",account_id:a.id}));
  return data as Record<string,unknown>;
}
async function deleteHealthCase(a:Account,input:Record<string,unknown>){
  if(a.role!=="super_admin"||a.status!=="approved")throw new ApiError(403,"최고관리자만 사후관리 건을 삭제할 수 있습니다.");
  if(input.confirm_delete!==true||!Number.isSafeInteger(input.version)||Number(input.version)<1)throw new ApiError(400,"삭제 요청 형식 오류");
  const id=uuid(input.case_id);
  const {data,error}=await db.rpc("she_v24_delete_health_case",{p_case_id:id,p_expected_version:input.version,p_actor:a.id});
  if(error)throw new ApiError(503,"사후관리 삭제 실패");
  if(data?.status==="forbidden")throw new ApiError(403,"최고관리자만 사후관리 건을 삭제할 수 있습니다.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 담당자가 수정했습니다. 새로고침 후 다시 시도하세요.");
  if(data?.status==="not_found")throw new ApiError(404,"삭제할 관리 건이 없습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"삭제 요청 오류");
  console.info("SHE_V24_AUDIT",JSON.stringify({event:"health_followup_delete",account_id:a.id,case_id:id}));
  return data as Record<string,unknown>;
}
async function deleteCompletedEducation(a:Account,input:Record<string,unknown>) {
  if(a.role!=="super_admin"||a.status!=="approved")throw new ApiError(403,"최고관리자만 완료 교육을 삭제할 수 있습니다.");
  const id=input.event_id,expected=input.expected_updated_at;
  if(input.confirm_delete!==true||typeof id!=="string"||id.length<1||id.length>150||
     typeof expected!=="string"||expected.length>60||!Number.isFinite(Date.parse(expected)))
    throw new ApiError(400,"삭제 요청 형식 오류");
  const {data,error}=await db.rpc("she_v24_delete_completed_education",{
    p_event_id:id,p_expected_updated_at:expected,p_actor:a.id});
  if(error)throw new ApiError(503,"완료 교육 삭제 실패");
  if(data?.status==="forbidden")throw new ApiError(403,"최고관리자만 완료 교육을 삭제할 수 있습니다.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 관리자가 일정을 변경했습니다. 새로고침 후 다시 시도하세요.");
  if(data?.status==="linked_report")throw new ApiError(409,"결과 보고서에 연결된 일정은 삭제할 수 없습니다.");
  if(data?.status==="not_found")throw new ApiError(404,"삭제할 교육 일정이 없습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"완료 교육 삭제 요청이 유효하지 않습니다.");
  return data as Record<string,unknown>;
}

// One consolidated invalidation per committed action, not per record or upload part.
// No worker identities, values, or medical information in Realtime payloads.
async function notifyCommitted(areas:string[],result:Record<string,unknown>){
  if(!result||result.unchanged===true||!areas.length||result.status==="already_completed")return result;
  // These wrappers run only after the existing mutation handler has validated success.
  // Education completion and health workflows return domain statuses rather than "ok".
  const dispatch=async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),1600);
  try{
    const {data,error}=await db.rpc("she_v24_sync_targets",{p_areas:areas,p_account:null}).abortSignal(controller.signal);
    if(error||!Array.isArray(data))return result;
    const messages=data.filter(t=>typeof t.topic==="string"&&/^ehs-session-v1:[a-f0-9]{64}:(safety|roster|education|health_followup)$/.test(t.topic)&&Array.isArray(t.keys)&&t.keys.length)
      .map(t=>({topic:t.topic,event:"data_committed",payload:{keys:t.keys},private:true}));
    for(let i=0;i<messages.length;i+=100){
      const response=await fetch(URL+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:SECRET,Authorization:"Bearer "+SECRET},body:JSON.stringify({messages:messages.slice(i,i+100)}),signal:controller.signal});
      if(!response.ok)break;
    }
  }catch{/* No notification error may change the successful save result. */}
  finally{clearTimeout(timer);}
  };
  const task=dispatch();
  // Supabase's runtime keeps the best-effort notification task alive after the
  // authoritative save response. A notification failure must not block saving.
  const runtime=(globalThis as unknown as {EdgeRuntime?:{waitUntil:(p:Promise<unknown>)=>void}}).EdgeRuntime;
  try{if(typeof runtime?.waitUntil==="function"){runtime.waitUntil(task);return result;}}catch{}
  await task;
  return result;
}

Deno.serve(async (req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{
    status:req.headers.get("Origin")===ORIGIN?204:403,headers:headers(req)});
  if(req.method!=="POST")return send(req,405,{error:"POST 요청만 허용됩니다."});
  const origin=req.headers.get("Origin");
  if(origin && origin!==ORIGIN)return send(req,403,{error:"허용되지 않은 출처입니다."});
  try {
    const lengthHeader=req.headers.get("Content-Length");
    if(lengthHeader && /^\d+$/.test(lengthHeader) && Number(lengthHeader)>MAX_BODY_BYTES)
      throw new ApiError(413,"요청 크기를 초과했습니다.");
    // Validate the session BEFORE parsing potentially large workbook-save JSON.
    // Authorized requests retain the original 1.5 MB body allowance.
    // Reject impossible empty requests before database access.
    if(req.body===null){
      if(!/^Bearer ([A-Za-z0-9_-]{43})$/.test(req.headers.get("Authorization")||""))
        throw new ApiError(401,"로그인이 필요합니다.");
      throw new ApiError(400,"JSON 형식 오류");
    }
    const a=await authenticate(req);
    const raw=await readBounded(req,MAX_BODY_BYTES);
    let input:Record<string,unknown>;
    try {input=JSON.parse(raw);} catch{throw new ApiError(400,"JSON 형식 오류");}
    if (!input || typeof input!=="object" || Array.isArray(input))
      throw new ApiError(400,"요청 형식 오류");
    switch(input.action){
      case "education_scoped_roster":return send(req,200,await educationRoster(a,input));
      case "education_scoped_read":return send(req,200,await educationScoped(a,input));
      case "education_scoped_save":return send(req,200,await notifyCommitted(["education"],await educationScoped(a,input,true)));
      case "iris_confirm":return send(req,200,await notifyCommitted(["roster","education","health"],await confirmIris(a,input)));
      case "education_confirm_details":return send(req,200,await notifyCommitted(["roster","education"],await confirmDetails(a,input)));
      case "education_delete_completed":return send(req,200,await notifyCommitted(["education"],await deleteCompletedEducation(a,input)));
      case "health_candidates":return send(req,200,await healthCandidates(a));
      case "health_list":return send(req,200,await healthList(a,input));
      case "health_history":return send(req,200,await healthHistory(a,input));
      case "health_flags":return send(req,200,await healthFlags(a));
      case "health_append":return send(req,200,await notifyCommitted(["health"],await healthAppend(a,input)));
      case "health_delete":return send(req,200,await notifyCommitted(["health"],await deleteHealthCase(a,input)));
      default:throw new ApiError(400,"지원하지 않는 요청입니다.");
    }
  }catch(error){
    if (error instanceof ApiError)return send(req,error.status,{error:error.message});
    console.error("V24 extension internal failure",error instanceof Error ? error.name:"unknown");
    return send(req,500,{error:"업무 데이터 서버 오류"});
  }
});

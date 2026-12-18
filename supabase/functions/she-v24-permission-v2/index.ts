// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("permission_v2_staging");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";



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

// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("performance");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";


async function action(a:Account,x:Record<string,unknown>){
 const action=x.action;
 if(typeof action!=="string"||action.length>40)throw new ApiError(400,"요청 구분 오류");
 const {data,error}=await db.rpc("she_perf_api",{p_actor:a.id,p_action:action,p_data:x});
 if(error){if(["22007","22008","22P02","23514","P0001","22001"].includes(error.code))throw new ApiError(400,"입력값 또는 대상 근로자를 확인하세요.");throw new ApiError(503,"실적관리 서버 요청 실패");}
 if(!data||data.code!==200)throw new ApiError([400,403,404,409].includes(data?.code)?data.code:503,data?.error||"권한 또는 최신 등록 상태를 확인하세요.");
 if(["worker_history","accident_list","penalty_list","accident_detail","penalty_detail","candidates"].includes(action))await observeRead(a.id,"performance_"+action,(data.rows||data.workers||data.penalties||data.accidents||[]).length||1);
 const {code,...response}=data;return response;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");return send(req,200,await action(a,x));}
 catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("performance request failed");return send(req,500,{error:"서버 오류"});}
});

// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("site_standards");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";





const P="she_v24_site_standards";
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function str(v:unknown,max:number){if(typeof v!=="string"||v.length>max)fail(400,"조회 조건을 확인하세요.");return v.trim();}
async function action(a:Account,x:Record<string,unknown>){
 if(a.status!=="approved")fail(403,"승인된 계정만 이용할 수 있습니다.");
 if(x.action==="list"){
  const {data,error}=await db.rpc("she_v24_site_standards_search",{p_search:str(x.search??"",100),p_category:str(x.category??"",30)});
  if(error)fail(503,"기준 목록 조회 실패");return {rows:data||[]};
 }
 if(x.action==="detail"){
  const id=str(x.document_no,30);
  if(!/^[가-힣]+-\d{2}$/.test(id))fail(400,"문서번호 오류");
  const [{data,error},pictures]=await Promise.all([db.from(P).select("document_no,category,title,revision,revision_date,printed_page,pdf_page,body,source_name,extracted_tables,picture_edits").eq("document_no",id).maybeSingle(),
   db.from("she_v24_site_standard_pictures").select("caption,tags,image").eq("document_no",id).order("seq")]);
  if(error)fail(503,"기준 조회 실패");if(!data)fail(404,"기준을 찾을 수 없습니다.");await observeRead(a.id,"site_standards",1);
  // The text is the standard itself, so it is still returned when only the pictures fail (null).
  if(pictures.error)console.error("site standard pictures unavailable");
  return {record:data,pictures:pictures.error?null:pictures.data||[]};
 }
 fail(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");return send(req,200,await action(a,x));
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("site standards request failed");return send(req,500,{error:"서버 오류"});}
});

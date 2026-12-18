// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("nonconformity_v2");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";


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

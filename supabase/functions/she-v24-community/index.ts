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
const trafficService="community";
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

const P="she_v24_community_posts",C="she_v24_community_comments";
const categories:Record<string,string[]>={suggestions:["안전·보건 개선","업무 개선","시스템 개선","기타"],communication:["정보 공유","질문","업무 소통","기타"],announcements:["공지사항"]};
const listFields="id,board,category,title,author_name,status,pinned,views,created_at,version";
const detailFields=listFields+",body,official_reply,updated_at,author_id";
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function boardValue(v:unknown){if(typeof v!=="string"||!Object.hasOwn(categories,v))fail(400,"게시판 구분 오류");return v as string;}
function idValue(v:unknown){if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))fail(400,"게시글 번호 오류");return v as string;}
function str(v:unknown,max:number,empty=false){if(typeof v!=="string"||v.length>max||(!empty&&!v.trim()))fail(400,"입력 내용 또는 글자 수를 확인하세요.");return (v as string).trim();}
function number(v:unknown,max:number){if(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>max)fail(400,"조회 조건 오류");return Number(v);}
function checked<T>(r:{data:T,error:unknown}):T{if(r.error)fail(503,"게시판 서버 처리 실패. 다시 시도해 주세요.");return r.data;}
async function name(a:Account){const u=checked(await db.from("she_v24_accounts").select("display_name").eq("id",a.id).single());return String(u.display_name);}
async function getPost(board:string,id:string){const p=checked(await db.from(P).select(detailFields).eq("board",board).eq("id",id).is("deleted_at",null).maybeSingle());if(!p)fail(404,"게시글을 찾을 수 없습니다.");return p;}
function canWriteAnnouncement(role:string){return role==="admin"||role==="super_admin";}
async function notifyAnnouncement(actor:string,id:string){
 try{
  const {data,error}=await db.rpc("she_v24_announcement_topics",{p_actor:actor,p_post:id});
  if(error)return "failed";
  const topics=(data||[]).map((row:{topic:string})=>row.topic).filter((t:string)=>/^ehs-session-v1:[a-f0-9]{64}$/.test(t));
  if(!topics.length)return "no_online";
  const res=await fetch(URL+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:SECRET!,Authorization:"Bearer "+SECRET},body:JSON.stringify({messages:topics.map((topic:string)=>({topic,event:"community_announcement",payload:{kind:"community_announcement",id},private:true}))}),signal:AbortSignal.timeout(5000)});
  return res.ok?"sent":"failed";
 }catch{return "failed";}
}
async function action(a:Account,x:Record<string,unknown>){
 if(a.status!=="approved")fail(403,"승인된 계정만 이용할 수 있습니다.");
 const admin=a.role==="super_admin";
 const board=boardValue(x.board),op=x.action;
 const anonymous=board==="communication",announcement=board==="announcements";
 if(announcement&&op!=="list"&&op!=="detail"&&!canWriteAnnouncement(a.role))fail(403,"관리자 이상만 공지사항을 작성하거나 관리할 수 있습니다.");
 if(announcement&&(op==="comment"||op==="delete_comment"))fail(403,"공지사항은 댓글을 지원하지 않습니다.");
 const displayName=async()=>anonymous?"익명":await name(a);
 if(op==="list"){
   const offset=number(x.offset??0,100000),search=str(x.search??"",100,true);
   let posts,total;
   if(search){const result=checked(await db.rpc("she_v24_community_search",{p_board:board,p_search:search,p_offset:offset}));posts=result.posts;total=result.total;}
   else{const r=await db.from(P).select(listFields,{count:"exact"}).eq("board",board).is("deleted_at",null).order("pinned",{ascending:false}).order("created_at",{ascending:false}).order("id").range(offset,offset+19);posts=checked(r);total=r.count||0;}
   if(announcement)return {posts,total,counts:{received:total,review:0,done:0}};
   const counts=await Promise.all(["received","review","done"].map(status=>db.from(P).select("id",{count:"exact",head:true}).eq("board",board).eq("status",status).is("deleted_at",null)));
   for(const c of counts)if(c.error)fail(503,"통계 조회 실패");
   return {posts:anonymous?(posts||[]).map(({author_name,...post})=>({...post,author_name:"익명"})):posts,total,counts:{received:counts[0].count||0,review:counts[1].count||0,done:counts[2].count||0}};
 }
 if(op==="create"){
   const category=str(x.category,30);if(!categories[board].includes(category))fail(400,"게시글 분류 오류");
   const post=checked(await db.from(P).insert({board,category,title:str(x.title,150),body:str(x.body,10000),author_id:a.id,author_name:await displayName()}).select("id").single());
   const notification=announcement&&x.notify===true?await notifyAnnouncement(a.id,post.id):"not_requested";
   return {id:post.id,notification};
 }
 const id=idValue(x.id);
 if(op==="detail"){
   if(x.count_view===true){await getPost(board,id);checked(await db.rpc("she_v24_community_view",{p_id:id,p_board:board}));}
   const post=await getPost(board,id);
   if(announcement){const {author_id,...visible}=post;const permitted=canWriteAnnouncement(a.role);return {post:{...visible,can_edit:permitted&&(admin||author_id===a.id),can_delete:permitted&&(admin||author_id===a.id)},comments:[],comment_total:0,can_manage:admin};}
   const offset=number(x.comment_offset??0,100000);
   const r=await db.from(C).select("id,author_id,author_name,body,created_at",{count:"exact"}).eq("post_id",id).is("deleted_at",null).order("created_at").order("id").range(offset,offset+99);
   const {author_id,author_name,...visible}=post;
   return {post:{...visible,author_name:anonymous?"익명":author_name,can_edit:author_id===a.id,can_delete:admin||author_id===a.id},comments:(checked(r)||[]).map(({author_id,author_name,...c})=>({...c,author_name:anonymous?"익명":author_name,can_delete:admin||author_id===a.id})),comment_total:r.count||0,can_manage:admin};
 }
 if(op==="comment"){
   await getPost(board,id);
   checked(await db.from(C).insert({post_id:id,author_id:a.id,author_name:await displayName(),body:str(x.body,2000)}));
   return {ok:true};
 }
 if(op==="delete_comment"){
   await getPost(board,id);
   let q=db.from(C).update({deleted_at:new Date().toISOString()}).eq("id",idValue(x.comment_id)).eq("post_id",id).is("deleted_at",null);
   if(!admin)q=q.eq("author_id",a.id);
   const r=checked(await q.select("id").maybeSingle());
   if(!r)fail(404,"댓글을 찾을 수 없거나 삭제 권한이 없습니다.");return {ok:true};
 }
 const version=number(x.version,2147483646);if(!version)fail(400,"게시글 버전 확인 필요");
 let patch:Record<string,unknown>={version:version+1,updated_at:new Date().toISOString()};
 if(op==="edit"){const category=str(x.category,30);if(!categories[board].includes(category))fail(400,"게시글 분류 오류");Object.assign(patch,{category,title:str(x.title,150),body:str(x.body,10000)});}
 else if(op==="delete"){if(x.confirm_delete!==true)fail(400,"삭제 확인 필요");patch.deleted_at=new Date().toISOString();}
 else if(op==="manage"){if(!admin)fail(403,"최고관리자만 게시글을 관리할 수 있습니다.");if(typeof x.pinned!=="boolean")fail(400,"고정 상태 오류");patch.pinned=x.pinned;if(board==="suggestions"){if(!["received","review","done"].includes(String(x.status)))fail(400,"처리 상태 오류");patch.status=x.status;patch.official_reply=str(x.official_reply??"",10000,true);}}
 else fail(400,"지원하지 않는 요청입니다.");
 let q=db.from(P).update(patch).eq("id",id).eq("board",board).eq("version",version).is("deleted_at",null);
 if((op==="edit"&&!(announcement&&admin))||(op==="delete"&&!admin))q=q.eq("author_id",a.id);
 const row=checked(await q.select("id").maybeSingle());
 if(!row)fail(409,"게시글이 변경되었거나 삭제되었거나 수정 권한이 없습니다. 새로고침 후 다시 확인하세요.");
 return {ok:true};
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  const a=await authenticate(req);if(a.status!=="approved")fail(403,"승인된 계정만 이용할 수 있습니다.");
  let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}
  if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");
  return send(req,200,await action(a,x));
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("community request failed");return send(req,500,{error:"서버 오류"});}
});

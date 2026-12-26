// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("community");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";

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
   // A resend after a lost answer carries the same request_id, which is the post's own key:
   // the first insert wins and the resend gets that post back instead of creating a second one.
   const request=x.request_id===undefined?null:idValue(x.request_id);
   const saved=await db.from(P).insert({...(request?{id:request}:{}),board,category,title:str(x.title,150),body:str(x.body,10000),author_id:a.id,author_name:await displayName()}).select("id").single();
   if(request&&saved.error?.code==="23505"){
     const prior=checked(await db.from(P).select("id").eq("id",request).eq("board",board).eq("author_id",a.id).maybeSingle());
     if(!prior)fail(409,"다시 작성해 주세요.");
     return {id:prior.id,notification:"not_requested",duplicate:true};
   }
   const post=checked(saved);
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

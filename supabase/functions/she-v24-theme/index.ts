// HANYANG SHE V24 — 실적 > 일일테마점검 gateway.
// Every request is re-authenticated; permissions and data rules live in public.she_theme_api.
// The form file and photos stay in a private bucket and are only streamed through this function.
import {ORIGIN, db, type Account, ApiError, headers, send, readBounded, authenticate, hashToken, setTrafficService} from "../_shared/gateway.ts";
setTrafficService("theme");
const B="she-theme-private",MAX_BODY=2_000_000,MAX_PHOTO=600*1024,MAX_FORM=4*1024*1024;
const PPTX="application/vnd.openxmlformats-officedocument.presentationml.presentation";
const JSON_ACTIONS=["list","save","delete","photo_delete","issue_save","issue_delete","import","link_status","link_create","link_revoke"];
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function uuid(v:unknown){if(typeof v!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))fail(400,"식별번호 오류");return (v as string).toLowerCase();}
function int(v:unknown){const n=Number(v);if(!Number.isInteger(n)||n<1||n>4000)fail(400,"사진 크기 오류");return n;}
async function rpc(a:Account,action:string,data:Record<string,unknown>){
 const {data:r,error}=await db.rpc("she_theme_api",{p_actor:a.id,p_action:action,p_data:data});
 if(error){if(["22007","22008","22P02","22003","23502","23514","23505","P0001","22001"].includes(error.code))fail(400,"입력값을 확인하세요.");fail(503,"테마점검 서버 요청 실패");}
 if(!r||r.code!==200)fail([400,403,404,409].includes(r?.code)?r.code:503,r?.error||(r?.code===403?"해당 업무 권한이 없습니다.":r?.code===404?"자료가 없습니다. 목록을 새로고침하세요.":"요청을 처리할 수 없습니다."));
 const {code:_code,...rest}=r;return rest as Record<string,unknown>;
}
async function multipart(req:Request){
 const ct=req.headers.get("Content-Type")||"",max=MAX_FORM+131072,reader=req.body?.getReader();
 if(!reader)fail(400,"파일이 없습니다.");
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader!.read();if(done)break;size+=value.byteLength;if(size>max){await reader!.cancel();fail(413,"파일 크기를 확인하세요.");}chunks.push(value);}}
 finally{try{reader!.releaseLock();}catch{}}
 try{return await new Response(new Blob(chunks as BlobPart[]),{headers:{"Content-Type":ct}}).formData();}catch{return fail(400,"업로드 형식 오류");}
}
async function signature(f:File,bytes:number[]){const b=new Uint8Array(await f.slice(0,bytes.length).arrayBuffer());return bytes.every((v,i)=>b[i]===v);}
async function store(path:string,file:File,type:string,commit:()=>Promise<Record<string,unknown>>){
 const up=await db.storage.from(B).upload(path,file,{contentType:type,upsert:false,cacheControl:"0"});
 if(up.error)fail(503,"파일 저장 실패. 다시 시도하세요.");
 try{return await commit();}
 catch(e){const gone=await db.storage.from(B).remove([path]);if(gone.error)console.warn("SHE_V24_THEME_ORPHAN",path);throw e;}
}
async function upload(req:Request,a:Account){
 const form=await multipart(req),action=form.get("action"),file=form.get("file");
 if(!(file instanceof File)||file.size<1)fail(400,"파일을 선택하세요.");
 const f=file as File,id=crypto.randomUUID();
 if(action==="photo_add"){
  if(f.size>MAX_PHOTO||!await signature(f,[0xff,0xd8,0xff]))fail(400,"사진은 압축된 JPG(600KB 이하)만 저장할 수 있습니다.");
  const data={id,check_id:uuid(form.get("check_id")),kind:form.get("kind"),width:int(form.get("width")),height:int(form.get("height")),file_size:f.size};
  await rpc(a,"photo_check",data);
  await store("photos/"+data.check_id+"/"+id+".jpg",f,"image/jpeg",()=>rpc(a,"photo_add",data));
  return {id};
 }
 if(action==="form_add"){
  if(a.role!=="super_admin")fail(403,"최고관리자 전용입니다.");
  if(f.size>MAX_FORM||!await signature(f,[0x50,0x4b,3,4]))fail(400,"PPTX 양식(4MB 이하)을 선택하세요.");
  let forms;try{forms=JSON.parse(String(form.get("forms")));}catch{fail(400,"양식 내용 오류");}
  return await store("forms/"+id+".pptx",f,PPTX,()=>rpc(a,"form_add",{id,forms,file_name:f.name,file_size:f.size}));
 }
 return fail(400,"지원하지 않는 요청입니다.");
}
async function binary(req:Request,a:Account,x:Record<string,unknown>){
 const photo=x.action==="photo_view",id=uuid(x.id),r=await rpc(a,String(x.action),{id});
 const {data,error}=await db.storage.from(B).download(photo?"photos/"+r.check_id+"/"+id+".jpg":"forms/"+id+".pptx");
 if(error||!data)fail(503,"파일을 불러올 수 없습니다.");
 const h=new Headers(headers(req));h.set("Content-Type",photo?"image/jpeg":PPTX);h.set("Content-Disposition","attachment");
 return new Response(data,{status:200,headers:h});
}
function parse(raw:string):Record<string,unknown>{
 let x:unknown;try{x=JSON.parse(raw);}catch{fail(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x)||typeof (x as Record<string,unknown>).action!=="string")fail(400,"요청 형식 오류");
 return x as Record<string,unknown>;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  const a=await authenticate(req);
  if((req.headers.get("Content-Type")||"").startsWith("multipart/form-data;"))return send(req,200,await upload(req,a));
  const x=parse(await readBounded(req,MAX_BODY));
  if(x.action==="form_view"&&/Android|iPhone|iPad|Mobile|iPod/i.test(req.headers.get("User-Agent")||""))fail(403,"모바일에서는 PPTX 다운로드가 제한됩니다.");
  if(x.action==="photo_view"||x.action==="form_view")return await binary(req,a,x);
  if(!JSON_ACTIONS.includes(x.action as string))fail(400,"지원하지 않는 요청입니다.");
  if(x.action==="link_create"){
   // Shown once to the super admin; only its hash is stored.
   const key="ehs_"+[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join(""),r=await rpc(a,"link_create",{key_hash:await hashToken(key)});
   console.info("SHE_V24_AUDIT",JSON.stringify({event:"theme_link_create",account_id:a.id}));return send(req,200,{...r,key});
  }
  const r=await rpc(a,x.action as string,x);
  if(x.action==="link_revoke")console.info("SHE_V24_AUDIT",JSON.stringify({event:"theme_link_revoke",account_id:a.id}));
  if(x.action==="photo_delete"){
   const gone=await db.storage.from(B).remove(["photos/"+r.check_id+"/"+r.id+".jpg"]);
   if(gone.error)console.warn("SHE_V24_THEME_ORPHAN","photos/"+r.check_id+"/"+r.id+".jpg");
  }
  if(x.action==="issue_delete"||x.action==="import")console.info("SHE_V24_AUDIT",JSON.stringify({event:"theme_"+x.action,record_id:r.id,account_id:a.id}));
  if(x.action==="delete")console.info("SHE_V24_AUDIT",JSON.stringify({event:"theme_check_delete",record_id:r.id,account_id:a.id}));
  return send(req,200,r);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("theme request failed");return send(req,500,{error:"서버 오류"});}
});

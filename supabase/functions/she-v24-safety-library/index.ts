// 현장기준 > 안전자료실: safety pictures, already compressed in the browser (safety-image-worker.mjs).
// Every approved account may list and view; only the super admin uploads, edits and deletes.
import {
  ORIGIN, db, type Account, ApiError, headers, send, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("safety_library");
const T="she_v24_safety_library",B="she-safety-library-private",MAX=5*1024*1024,PAGE=24;
const COLUMNS="id,title,doc_date,mime,width,height,file_size,source_size,revision";
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function title(v:unknown){if(typeof v!=="string"||!v.trim()||v.trim().length>200)fail(400,"제목을 확인하세요.");return v.trim();}
function uuid(v:unknown){if(typeof v!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v))fail(400,"식별번호 오류");return v;}
function date(v:unknown){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v+"T00:00:00Z").toISOString().slice(0,10)!==v)fail(400,"일자를 확인하세요.");return v;}
function integer(v:unknown,min:number,max:number,message:string){const n=typeof v==="string"&&/^\d{1,12}$/.test(v)?Number(v):v;if(typeof n!=="number"||!Number.isSafeInteger(n)||n<min||n>max)fail(400,message);return n;}
function requireAdmin(a:Account){if(a.role!=="super_admin")fail(403,"최고관리자만 등록·수정·삭제할 수 있습니다.");}
/** The type comes from the file's own first bytes, never from its name. */
function imageType(b:Uint8Array){
 const four=(i:number)=>String.fromCharCode(...b.subarray(i,i+4));
 if(four(4)==="ftyp"&&["avif","mif1"].includes(four(8)))return "image/avif";
 if(four(0)==="RIFF"&&four(8)==="WEBP")return "image/webp";
 if(b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
 if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return "image/png";
 fail(400,"이미지 파일만 등록할 수 있습니다.");
}
async function form(req:Request){
 const limit=MAX+131072,ct=req.headers.get("Content-Type")||"";
 if(Number(req.headers.get("content-length")||0)>limit)fail(413,"압축된 이미지가 5MB를 넘습니다.");
 const reader=req.body?.getReader();if(!reader)fail(400,"파일이 없습니다.");
 const chunks:Uint8Array[]=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail(413,"압축된 이미지가 5MB를 넘습니다.");}chunks.push(value);}
 try{return await new Response(new Blob(chunks),{headers:{"Content-Type":ct}}).formData();}catch{fail(400,"업로드 형식 오류");}
}
async function upload(req:Request,a:Account){
 const f=await form(req),file=f.get("file"),thumb=f.get("thumb");
 if(!(file instanceof File)||file.size<12||file.size>MAX)fail(400,"5MB 이하 이미지 파일만 등록할 수 있습니다.");
 if(typeof thumb!=="string"||thumb.length>60000||!/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(thumb))fail(400,"목록 이미지 오류");
 const row={id:uuid(f.get("id")),title:title(f.get("title")),doc_date:date(f.get("doc_date")),
  mime:imageType(new Uint8Array(await file.slice(0,16).arrayBuffer())),
  width:integer(f.get("width"),1,16000,"이미지 크기 오류"),height:integer(f.get("height"),1,16000,"이미지 크기 오류"),
  file_size:file.size,source_size:integer(f.get("source_size"),1,1e10,"원본 용량 오류"),thumb,created_by:a.id};
 const {data:old,error}=await db.from(T).select("id,created_by").eq("id",row.id).maybeSingle();
 if(error)fail(503,"자료 조회 실패");
 if(old){if(old.created_by===a.id)return {id:row.id,repeated:true};fail(409,"이미 등록된 자료입니다.");}
 // upsert: a retry after a half-finished upload replaces the leftover file of the same id.
 const saved=await db.storage.from(B).upload(row.id,file,{contentType:row.mime,upsert:true,cacheControl:"0"});
 if(saved.error)fail(503,"파일 저장 실패. 다시 시도하세요.");
 const added=await db.from(T).insert(row);
 // 23505: the same request arrived twice and the other one finished first; the file is shared.
 if(added.error&&added.error.code!=="23505"){await db.storage.from(B).remove([row.id]);fail(503,"자료 등록 실패. 다시 시도하세요.");}
 return {id:row.id};
}
async function action(req:Request,a:Account,x:Record<string,unknown>){
 if(x.action==="list"){
  const offset=integer(x.offset??0,0,1e6,"쪽 번호 오류"),search=typeof x.search==="string"?x.search.trim().slice(0,100):"";
  let q=db.from(T).select(COLUMNS+",thumb",{count:"exact"});
  if(search)q=q.ilike("title","%"+search.replace(/[\\%_]/g,"\\$&")+"%");
  const {data,error,count}=await q.order("doc_date",{ascending:false}).order("created_at",{ascending:false}).order("id").range(offset,offset+PAGE-1);
  // PGRST103: the asked page is past the end (rows were deleted meanwhile).
  if(error){if(error.code==="PGRST103")return {rows:[],total:0,page:PAGE,past_end:true};fail(503,"목록 조회 실패");}
  return {rows:data||[],total:count||0,page:PAGE};
 }
 if(x.action==="view"){
  const {data:d,error}=await db.from(T).select("id,mime").eq("id",uuid(x.id)).maybeSingle();
  if(error)fail(503,"자료 조회 실패");if(!d)fail(404,"삭제된 자료입니다. 목록을 새로고침하세요.");
  const file=await db.storage.from(B).download(d.id);if(file.error||!file.data)fail(503,"이미지를 불러올 수 없습니다.");
  await observeRead(a.id,"safety_library",1);
  const h=new Headers(headers(req));h.set("Content-Type",d.mime);h.set("Content-Disposition","attachment");
  return new Response(file.data,{status:200,headers:h});
 }
 requireAdmin(a);
 if(x.action==="update"){
  const revision=integer(x.revision,1,1e9,"목록을 다시 조회하세요.");
  const {data,error}=await db.from(T).update({title:title(x.title),doc_date:date(x.doc_date),revision:revision+1,updated_at:new Date().toISOString()}).eq("id",uuid(x.id)).eq("revision",revision).select(COLUMNS).maybeSingle();
  if(error)fail(503,"수정 실패");if(!data)fail(409,"다른 변경 사항이 있습니다. 목록을 다시 조회하세요.");return {row:data};
 }
 if(x.action==="delete"){
  const revision=integer(x.revision,1,1e9,"목록을 다시 조회하세요.");
  const {data,error}=await db.from(T).delete().eq("id",uuid(x.id)).eq("revision",revision).select("id").maybeSingle();
  if(error)fail(503,"삭제 실패");if(!data)fail(409,"다른 변경 사항이 있습니다. 목록을 다시 조회하세요.");
  const gone=await db.storage.from(B).remove([data.id]);
  if(gone.error)console.error("safety library file left in storage",data.id);
  console.info("SHE_V24_AUDIT",JSON.stringify({event:"safety_library_delete",record_id:data.id,account_id:a.id}));
  return {id:data.id};
 }
 fail(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  const a=await authenticate(req);if(a.status!=="approved")fail(403,"승인된 계정만 이용할 수 있습니다.");
  if((req.headers.get("Content-Type")||"").startsWith("multipart/form-data;")){requireAdmin(a);return send(req,200,await upload(req,a));}
  let x;try{x=JSON.parse(await readBounded(req,16_000));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}
  if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");
  const result=await action(req,a,x);return result instanceof Response?result:send(req,200,result);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("safety library request failed");return send(req,500,{error:"서버 오류"});}
});

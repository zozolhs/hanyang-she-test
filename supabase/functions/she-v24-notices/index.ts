// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("library_notices");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";




const P="she_v24_library_notices",B="she-notices-private",MAX=20*1024*1024;
function fail(status:number,message:string):never{throw new ApiError(status,message);}
function str(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max)fail(400,"입력 항목을 확인하세요.");return v.trim();}
function uuid(v:unknown){if(typeof v!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))fail(400,"식별번호 오류");return v;}
function date(v:unknown){const s=str(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s+"T00:00:00Z").toISOString().slice(0,10)!==s)fail(400,"일자를 확인하세요.");return s;}
function requireAdmin(a:Account){if(a.role!=="super_admin"||a.status!=="approved")fail(403,"개발 기간에는 최고관리자만 이용할 수 있습니다.");}
function rev(v:unknown){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<1)fail(400,"목록을 다시 조회하세요.");return v;}
async function multipart(req:Request){
 const ct=req.headers.get("Content-Type")||"";
 if(!ct.startsWith("multipart/form-data;"))fail(400,"업로드 형식 오류");
 if(Number(req.headers.get("content-length")||0)>MAX+65536)fail(413,"이미지는 20MB 이하로 등록하세요.");
 const reader=req.body?.getReader();if(!reader)fail(400,"파일이 없습니다.");
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX+65536){await reader.cancel();fail(413,"이미지는 20MB 이하로 등록하세요.");}chunks.push(value);}}
 finally{try{reader.releaseLock();}catch{}}
 return await new Response(new Blob(chunks),{headers:{"Content-Type":ct}}).formData();
}
async function checkPng(f:unknown){
 if(!(f instanceof File)||f.size<33||f.size>MAX||!/\.png$/i.test(f.name))fail(400,"20MB 이하 PNG 파일만 등록할 수 있습니다.");
 const h=new Uint8Array(await f.slice(0,33).arrayBuffer());
 if(![137,80,78,71,13,10,26,10].every((v,i)=>h[i]===v)||String.fromCharCode(...h.slice(12,16))!=="IHDR")fail(400,"올바른 PNG 파일이 아닙니다.");
 const d=new DataView(h.buffer),w=d.getUint32(16),height=d.getUint32(20);
 if(d.getUint32(8)!==13||w<1||height<1||w>16000||height>16000||w*height>40000000)fail(400,"이미지 해상도가 너무 큽니다. 4천만 픽셀 이하로 등록하세요.");
 return f;
}
function format(name:string){return /\.webp$/i.test(name)?{ext:"webp",mime:"image/webp"}:/\.jpe?g$/i.test(name)?{ext:"jpg",mime:"image/jpeg"}:{ext:"png",mime:"image/png"};}
function pathFor(id:string,name:string){return id+"/notice."+format(name).ext;}
function dimensions(h:Uint8Array,ext:string){const d=new DataView(h.buffer,h.byteOffset,h.byteLength),four=(i:number)=>String.fromCharCode(...h.subarray(i,i+4));if(ext==="webp"){if(h.length<30||four(0)!=="RIFF"||four(8)!=="WEBP"||d.getUint32(4,true)+8!==h.length)fail(400,"WebP 형식 오류");const tag=four(12);if(tag==="VP8X"){if(h[20]&2)fail(400,"움직이는 WebP는 지원하지 않습니다.");return [1+h[24]+(h[25]<<8)+(h[26]<<16),1+h[27]+(h[28]<<8)+(h[29]<<16)];}if(tag==="VP8L"&&h[20]===47){const bits=d.getUint32(21,true);return [(bits&16383)+1,((bits>>>14)&16383)+1];}if(tag==="VP8 "&&h[23]===157&&h[24]===1&&h[25]===42)return [d.getUint16(26,true)&16383,d.getUint16(28,true)&16383];fail(400,"WebP 형식 오류");}if(h.length<12||h[0]!==255||h[1]!==216||h[2]!==255)fail(400,"JPEG 형식 오류");let i=2;while(i<h.length){if(h[i++]!==255)break;while(i<h.length&&h[i]===255)i++;const m=h[i++];if(m===217||m===218)break;if(m===1||m>=208&&m<=215)continue;if(i+2>h.length)break;const n=d.getUint16(i);if(n<2||i+n>h.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m)&&n>=8)return [d.getUint16(i+5),d.getUint16(i+3)];i+=n;}fail(400,"JPEG 형식 오류");}
async function checkImage(f:unknown){if(!(f instanceof File)||f.size<12||f.size>MAX||!/\.(png|jpe?g|webp)$/i.test(f.name))fail(400,"20MB 이하 이미지 파일만 등록할 수 있습니다.");const fmt=format(f.name);if(fmt.ext==="png")return await checkPng(f);const [w,h]=dimensions(new Uint8Array(await f.arrayBuffer()),fmt.ext);if(w<1||h<1||w>16000||h>16000||w*h>40000000)fail(400,"해상도 제한 초과");return f;}
async function record(id:unknown){
 const {data,error}=await db.from(P).select("*").eq("id",uuid(id)).maybeSingle();
 if(error)fail(503,"공지사항 조회 실패");if(!data)fail(404,"공지사항이 없습니다.");return data;
}
async function upload(req:Request,a:Account){
 const f=await multipart(req),id=uuid(f.get("id")),title=str(f.get("title"),200),notice_date=date(f.get("notice_date")),file=await checkImage(f.get("file")),file_name=str(file.name,250);
 const row={id,title,notice_date,file_name,file_size:file.size,created_by:a.id,status:"uploading"};
 const {error:insertError}=await db.from(P).insert(row);
 if(insertError){const {data}=await db.from(P).select("id,status,created_by").eq("id",id).maybeSingle();if(data?.created_by===a.id&&data.status==="ready")return {id,ready:true};fail(409,"이미 처리 중이거나 실패한 등록입니다. 목록을 새로고침하세요.");}
 const path=pathFor(id,file_name);
 try{
 const u=await db.storage.from(B).upload(path,file,{contentType:format(file_name).mime,upsert:false,cacheControl:"0"});if(u.error)throw Error("storage");
 requireAdmin(await authenticate(req));
 const {data,error}=await db.from(P).update({status:"ready"}).eq("id",id).eq("status","uploading").select("id").maybeSingle();if(error||!data)throw Error("metadata");
 return {id,ready:true};
 }catch(e){
 const clean=await db.storage.from(B).remove([path]);
 if(clean.error)await db.from(P).update({status:"failed"}).eq("id",id).eq("status","uploading");
 else await db.from(P).delete().eq("id",id).eq("status","uploading");
 if(e instanceof ApiError)throw e;fail(503,"파일 등록 실패. 목록을 확인한 뒤 재시도하세요.");
 }
}
async function action(req:Request,a:Account,x:Record<string,unknown>){
 if(x.action==="list"){
 const {data,error}=await db.from(P).select("id,title,notice_date,file_name,file_size,status,revision,created_at").or("status.in.(ready,failed,deleting),and(status.eq.uploading,created_at.lt."+new Date(Date.now()-20*60000).toISOString()+")").order("notice_date",{ascending:false}).order("created_at",{ascending:false}).limit(1000);
 if(error)fail(503,"목록 조회 실패");return {rows:(data||[]).filter(r=>a.role==="super_admin"||r.status==="ready")};
 }
 if(x.action==="view"){
 const d=await record(x.id);if(d.status!=="ready")fail(409,"등록이 완료되지 않았습니다.");
 const {data,error}=await db.storage.from(B).download(pathFor(d.id,d.file_name));if(error||!data)fail(503,"이미지를 불러올 수 없습니다.");
 const verified=await authenticate(req);if(verified.status!=="approved"||verified.id!==a.id)fail(403,"접속 권한이 변경되었습니다.");await observeRead(a.id,"library_notices",1);
 const h=new Headers(headers(req));h.set("Content-Type",format(d.file_name).mime);h.set("Content-Length",String(data.size));h.set("Content-Disposition","attachment");
 return new Response(data,{status:200,headers:h});
 }
 if(x.action==="update"){
 const id=uuid(x.id),revision=rev(x.revision),title=str(x.title,200),notice_date=date(x.notice_date);
 const {data,error}=await db.from(P).update({title,notice_date,revision:revision+1}).eq("id",id).eq("revision",revision).eq("status","ready").select("id").maybeSingle();
 if(error||!data)fail(409,"다른 변경 사항이 있습니다. 목록을 다시 조회하세요.");return {id};
 }
 if(x.action==="delete"){
 const d=await record(x.id),revision=rev(x.revision);if(d.revision!==revision)fail(409,"목록을 다시 조회하세요.");
 if(d.status==="uploading"&&Date.now()-Date.parse(d.created_at)<20*60000)fail(409,"등록 처리 중입니다.");
 const {data,error}=await db.from(P).update({status:"deleting"}).eq("id",d.id).eq("status",d.status).eq("revision",revision).select("id").maybeSingle();if(error||!data)fail(409,"삭제 준비 실패");
 const removed=await db.storage.from(B).remove([pathFor(d.id,d.file_name)]);if(removed.error)fail(503,"파일 삭제 실패. 다시 삭제하세요.");
 const del=await db.from(P).delete().eq("id",d.id).eq("status","deleting");if(del.error)fail(503,"자료 삭제 실패. 다시 삭제하세요.");
 console.info("SHE_V24_AUDIT",JSON.stringify({event:"library_notice_delete",record_id:d.id,account_id:a.id}));return {id:d.id};
 }
 fail(400,"지원하지 않는 요청입니다.");
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);if(a.status!=="approved")fail(403,"승인된 계정만 이용할 수 있습니다.");
 if((req.headers.get("Content-Type")||"").startsWith("multipart/form-data;")){requireAdmin(a);return send(req,200,await upload(req,a));}
 let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;fail(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x))fail(400,"요청 형식 오류");
 if(x.action!=="list"&&x.action!=="view")requireAdmin(a);const result=await action(req,a,x);return result instanceof Response?result:send(req,200,result);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("library notice request failed");return send(req,500,{error:"서버 오류"});}
});

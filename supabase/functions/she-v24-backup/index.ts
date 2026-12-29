// HANYANG SHE V24 — 구글 드라이브 이중 백업.
// 두 종류의 호출만 받는다.
//  1) 설정 화면(최고관리자 로그인): 연결 만들기, 상태, 중지. 브라우저가 만든 공개키만 받는다.
//  2) 훈님 구글 계정의 Apps Script(drive-backup.gs): 연결 키로 잠긴 조각과 첨부 파일을 받아 간다.
// 나가는 자료는 모두 공개키로 잠근다. 푸는 열쇠는 서버에 없으므로 연결 키만으로는 내용을 볼 수 없다.
import {ORIGIN, db, ApiError, headers, send, readBounded, authenticate, hashToken, knownInvalid, rememberInvalid, setTrafficService} from "../_shared/gateway.ts";
setTrafficService("backup");
const MAX_BODY=8192;
const bytes=(b64:string)=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
type Row=Record<string,unknown>;
function parse(raw:string):Row{
 let x:unknown;try{x=JSON.parse(raw);}catch{throw new ApiError(400,"요청 형식 오류");}
 if(!x||typeof x!=="object"||Array.isArray(x)||typeof (x as Row).action!=="string")throw new ApiError(400,"요청 형식 오류");
 return x as Row;
}
const publicKey=(spki:string)=>crypto.subtle.importKey("spki",bytes(spki),{name:"RSA-OAEP",hash:"SHA-256"},false,["encrypt"]);
/** "EHSB1\n" + 잠긴 AES 키 길이(2) + 잠긴 AES 키 + IV(12) + AES-256-GCM. label은 조각이 바뀌어 끼워지는 것을 막는다. */
async function seal(data:Uint8Array,spki:string,label:string){
 const raw=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt"]);
 const body=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(label)},key,data as BufferSource);
 const wrapped=new Uint8Array(await crypto.subtle.encrypt({name:"RSA-OAEP"},await publicKey(spki),raw));
 return new Blob([new TextEncoder().encode("EHSB1\n"),new Uint8Array([wrapped.length>>8,wrapped.length&255]),wrapped,iv,body]);
}
const gzip=async(t:string)=>new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());

async function admin(req:Request){
 const a=await authenticate(req),x=parse(await readBounded(req,MAX_BODY)),action=x.action as string;
 if(a.role!=="super_admin")throw new ApiError(403,"최고관리자 전용입니다.");
 if(!["status","create","revoke"].includes(action))throw new ApiError(400,"지원하지 않는 요청입니다.");
 const data:Row={};let key="";
 if(action==="create"){
  try{const k=await publicKey(String(x.public_key));if((k.algorithm as RsaHashedKeyAlgorithm).modulusLength<3072)throw 0;}catch{throw new ApiError(400,"복구 열쇠 형식 오류");}
  // 한 번만 보여 주고 해시만 남긴다.
  key="ehsb_"+[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join("");
  data.public_key=x.public_key;data.key_hash=await hashToken(key);
 }
 const {data:r,error}=await db.rpc("she_backup_admin",{p_actor:a.id,p_action:action,p_data:data});
 if(error||r?.code!==200)throw new ApiError(r?.code===403?403:503,r?.code===403?"최고관리자 전용입니다.":"백업 상태를 처리할 수 없습니다.");
 if(action!=="status")console.info("SHE_V24_AUDIT",JSON.stringify({event:"drive_backup_"+action,account_id:a.id}));
 return send(req,200,{link:r.link,...(key?{key}:{})});
}

const plain=(status:number,body:Row)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const binary=(b:Blob)=>new Response(b,{headers:{"Content-Type":"application/octet-stream","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function script(req:Request,key:string){
 const hash=await hashToken(key),dead="연결 키가 올바르지 않거나 중지되었습니다. EHS 설정에서 새로 만들어 주세요.";
 if(knownInvalid(hash))throw new ApiError(401,dead);
 const {action,...data}=parse(await readBounded(req,MAX_BODY));
 if(!["start","part","file","finish","fail"].includes(action as string))throw new ApiError(400,"지원하지 않는 요청입니다.");
 const {data:r,error}=await db.rpc("she_backup_run",{p_hash:hash,p_action:action,p_data:data});
 if(error){console.error("SHE_V24_BACKUP",action,error.code);throw new ApiError(503,"서버가 백업을 만들지 못했습니다("+(error.code||"통신")+").");}
 if(r?.code===401){rememberInvalid(hash);throw new ApiError(401,dead);}
 if(r?.code!==200)throw new ApiError([400,404,409,429].includes(r?.code)?r.code:503,r?.error||"요청을 처리할 수 없습니다.");
 if(action==="part")return binary(await seal(await gzip(r.text),r.public_key,Number(data.part)===0?"manifest":`${data.run}/${Number(data.part)}`));
 if(action==="file"){
  const f=await db.storage.from(r.bucket).download(r.name);
  if(f.error||!f.data)throw new ApiError(503,"첨부 파일을 읽지 못했습니다.");
  return binary(await seal(new Uint8Array(await f.data.arrayBuffer()),r.public_key,`file/${data.id}`));
 }
 const {code:_code,...rest}=r;
 if(action==="start"||action==="fail")console.info("SHE_V24_AUDIT",JSON.stringify({event:"drive_backup_"+action,rows:r.rows}));
 return plain(200,rest);
}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("Origin"),key=origin?"":/^Bearer (ehsb_[0-9a-f]{64})$/.exec(req.headers.get("Authorization")||"")?.[1];
 if(origin&&origin!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{return key?await script(req,key):await admin(req);}
 catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("backup request failed",(e as Error)?.name);return send(req,500,{error:"서버 오류"});}
});

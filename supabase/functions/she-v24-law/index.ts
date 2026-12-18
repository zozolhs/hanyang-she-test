// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("library_law");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";





const BUCKET="she-law-private", SIZE=82497952, CHUNK=5242880;
const HASHES=["b4fd35f6c365b5b651c2d94273935d57e775d0f0e8271f789bf4f65a902734e4","b900136b650e4dcfe1d0a61937621859d07c138689a74a2f2ac8f3c874d4ff9c","48f8caada2bd0c4a2bcf2b53c5d851de2846a11d4fca34aff1146e84b4134ad6","0b5973f48048278e916956cbf2761adedf19b411f61fe6e0891fdeddd1e418a4","7be3ee56f7cd4f6d4ed54c4a9fcbb0de71d722daf1e3cafa2f683dd80ec6b44e","a38629bc4f84ded1e0d6db7093d70dbfbc17c47754fb4312a1d486e0e95bf508","9ad20ad075986923ca3717ca3144d7c37612a148d2e4d8072c28087df32ca2ea","3584810c9f2aca0887193aaf257188a59ba5af30a709d8cf7ca9666bcd7ec151","affe92bb33cca4f6de4d0590ad2946c974a454db077dd0d9575c2eb7c9be8dca","eb98d84d2fe2b06ce368267d9022fd0de9c867ad8052a7cafd05679f0e4009da","a2b78d5aa69b853848a3439a60f4792474a939844a39b30036d265fd172065af","db7bb0ea691e2291294d82de46381b18cf50208ae036a4703a267f45ff910111","212af1d8db580d95c3a5bc4f3c934959ab3234d6fef69d7662180e325bfb506f","7814088fc6a2ede39f742524789e333a97b93c4556f4d4b419ef24147288adca","248f5c0ce8e81426cb75318e47fe23539b66e273f6a5dc280d6460330bfd0965","8178d80fae093aca9f7fbacc53dc89f1f9e4b4071c07ac3f08ce9d3f2031005e"];
const OPT_SIZE=33363690;
const OPT_HASHES=["d8e900b9c9f236d6067163a8e135fcd1ac55f5917c761d383cd6d64b5d16e32b","b3af3f1c387dcb166e34e513533c99bd94bfe49e833410c324c52d1cb9114067","411b904930897dbe1c58e9bbef8877809f38e97e45c1eef7a0cf4540c6439da9","eeaea4424855d5752cf199410132afc1cdd2b62ef1fb4ca14187d7f14018a5eb","da831a8f48915e955ed33acb7c46338115f20ebdf7062c96cb2702942016ec3f","7b77146236da5d65d5364c05c7931c20a251fe99cf684917ed38d91d81503ac4","e72c4e21db26c038c7eb4890eb9da59b06bac08a30dcc0ced60e360d45dbffae"];
const name=(i:number,optimized=false)=>(optimized?"2027-opt2-part-":"2027-rule-part-")+String(i).padStart(2,"0")+".bin";
const size=(i:number,optimized=false)=>Math.min(CHUNK,(optimized?OPT_SIZE:SIZE)-i*CHUNK);
async function bytes(req:Request,limit:number){
 const reader=req.body?.getReader();if(!reader)throw new ApiError(400,"파일 없음");
 const out=new Uint8Array(limit);let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(n+value.byteLength>limit){await reader.cancel();throw new ApiError(413,"파일 크기 오류");}out.set(value,n);n+=value.byteLength;}}finally{reader.releaseLock();}
 if(n!==limit)throw new ApiError(400,"파일 크기 오류");return out;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  const account=await authenticate(req);
  if(account.status!=="approved")throw new ApiError(403,"승인 계정만 이용할 수 있습니다.");
  const q=new globalThis.URL(req.url).searchParams,action=q.get("action"),raw=q.get("part");
  const edition=q.get("edition")||"original";if(edition!=="original"&&edition!=="optimized")throw new ApiError(400,"문서 버전 오류");
  const optimized=edition==="optimized",hashes=optimized?OPT_HASHES:HASHES;
  if(action==="status"){
   const {data,error}=await db.storage.from(BUCKET).list("",{limit:32});
   if(error)throw new ApiError(503,"원문 등록 상태 확인 실패");
   const found=new Map((data||[]).map(o=>[o.name,Number(o.metadata?.size)]));
   const missing=HASHES.map((_,i)=>i).filter(i=>found.get(name(i))!==size(i));
   const optimizedMissing=OPT_HASHES.map((_,i)=>i).filter(i=>found.get(name(i,true))!==size(i,true));
   return send(req,200,{ready:missing.length===0,canUpload:account.role==="super_admin",missing:account.role==="super_admin"?missing:[],optimizedReady:optimizedMissing.length===0,optimizedMissing:account.role==="super_admin"?optimizedMissing:[]});
  }
  if(raw===null||!/^\d{1,2}$/.test(raw))throw new ApiError(400,"구간 번호 오류");
  const i=Number(raw);if(i<0||i>=hashes.length)throw new ApiError(400,"구간 번호 오류");
  if(action==="upload"){
   if(account.role!=="super_admin")throw new ApiError(403,"최고관리자만 등록할 수 있습니다.");
   if(req.headers.get("Content-Type")!=="application/octet-stream")throw new ApiError(400,"파일 형식 오류");
   const body=await bytes(req,size(i,optimized));
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",body)),v=>v.toString(16).padStart(2,"0")).join("");
   if(digest!==hashes[i])throw new ApiError(400,"원본 PDF와 일치하지 않습니다.");
   const fresh=await authenticate(req);if(fresh.role!=="super_admin"||fresh.status!=="approved")throw new ApiError(403,"등록 권한이 변경되었습니다.");
   const {error}=await db.storage.from(BUCKET).upload(name(i,optimized),body,{contentType:"application/octet-stream",upsert:true,cacheControl:"0"});
   if(error)throw new ApiError(503,"원문 구간 등록 실패");
   return send(req,200,{ok:true});
  }
  if(action==="read"){
   const {data,error}=await db.storage.from(BUCKET).download(name(i,optimized));if(error||!data||data.size!==size(i,optimized))throw new ApiError(503,"원문 구간을 불러올 수 없습니다.");
   const hh=new Headers(headers(req));hh.set("Content-Type","application/octet-stream");hh.set("Content-Disposition","inline");
   trafficObserveStatus(200);return new Response(data,{status:200,headers:hh});
  }
  throw new ApiError(400,"지원하지 않는 요청");
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("law request failed");return send(req,500,{error:"법령 자료 서버 오류"});}
});

// HANYANG SHE V24 — 신규자 신청(join)과 퇴사 요청(leave).
// Two callers share this function:
//  * vendors: one account per company, kept apart from the EHS accounts (she_v24_newcomer_vendors). They can add
//    requests and see the names, results and reasons of their own requests. They never learn whether a person is
//    already in the roster and cannot open anything else in EHS.
//  * staff (EHS login session): list, approve, reject and the vendor accounts. Rules live in public.she_newcomer_api.
import {ORIGIN, URL as BASE, SECRET, db, ApiError, headers, send, readBounded, authenticate, hashToken, clientNet, observeRead, setTrafficService} from "../_shared/gateway.ts";
import "./newcomer-rules.js";
setTrafficService("newcomer");
const MAX_BODY=400_000,VENDOR=["login","logout","open","mine","submit"],STAFF=["list","approve","reject","vendors","vendor_create","vendor_reset","vendor_close","vendor_reopen","accept_on","accept_off"],KINDS=["join","leave"];
type Raw=Record<string,unknown>;
const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,ITERATIONS=310_000,LETTERS="abcdefghjkmnpqrstuvwxyz23456789";
const rules=(globalThis as unknown as {EHSNewcomer:{MAX_PEOPLE:number;text:(v:unknown)=>string;checkAll:(l:unknown[],kind:string)=>{value:Raw;errors:Raw}[]}}).EHSNewcomer;
function result(data:Raw|null,error:unknown,messages:Record<number,string>):Raw{
 if(error||!data)throw new ApiError(503,"서버가 잠시 응답하지 않습니다. 잠시 뒤 다시 해 주세요.");
 const code=Number(data.code);
 if(code!==200)throw new ApiError([400,401,403,404,409,429].includes(code)?code:503,String(data.error||messages[code]||"요청을 처리할 수 없습니다."));
 const {code:_code,...rest}=data;return rest;
}
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function derive(password:string,salt:string,iterations:number){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 return hex(new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations,salt:Uint8Array.from(salt.match(/../g)!,h=>parseInt(h,16))},key,256)));
}
function same(a:string,b:string){let d=a.length^b.length;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
// The server makes every password (10 letters, about 49 bits), so capitals, spaces and the hyphen can be ignored at login.
const plain=(v:unknown)=>typeof v==="string"&&v.length<=60?v.normalize("NFKC").toLowerCase().replace(/[\s-]/g,""):"";
async function newPassword(){
 let p="";while(p.length<10)for(const b of crypto.getRandomValues(new Uint8Array(16)))if(b<248&&p.length<10)p+=LETTERS[b%31];
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
 return {password:p.slice(0,5)+"-"+p.slice(5),stored:{salt,hash:await derive(p,salt,ITERATIONS),iterations:ITERATIONS}};
}
const CLOSED="지금은 신청을 받지 않습니다. 담당자에게 문의해 주세요.",WRONG="업체명이나 비밀번호가 맞지 않습니다. 비밀번호를 잊었으면 담당자에게 새로 받아 주세요.";
async function vendorCall(req:Request,x:Raw){
 const net=clientNet(req),source=await hashToken("newcomer:"+(net.ip||"unknown"));
 const run=async(action:string,session:string,data:Raw,messages:Record<number,string>={})=>{
  const {data:r,error}=await db.rpc("she_newcomer_public",{p_session:session,p_action:action,p_source:source,p_ip:net.ip,p_country:net.country,p_data:data});
  return result(r,error,{400:"요청 형식 오류",401:"로그인이 필요합니다.",403:"접속이 허용되지 않은 네트워크입니다.",404:CLOSED,429:"신청이 너무 많이 들어왔습니다. 잠시 뒤 다시 하거나 담당자에게 알려 주세요.",...messages});
 };
 if(x.action==="login"){
  const company=rules.text(x.company),password=plain(x.password);
  if(!company||company.length>60||!password)throw new ApiError(400,"업체명과 비밀번호를 적어 주세요.");
  if(x.replace!==undefined&&(typeof x.replace!=="string"||!UUID.test(x.replace)))throw new ApiError(400,"요청 형식 오류");
  const {vendor}=await run("login_start","",{company},{429:"로그인을 여러 번 시도했습니다. 10분 뒤 다시 해 주세요."}) as {vendor:{id:string;salt:string;hash:string;iterations:number}|null};
  // An unknown company takes the same time and gets the same answer.
  const got=await derive(password,vendor?.salt||"0".repeat(32),vendor?.iterations||ITERATIONS);
  if(!vendor||!same(got,vendor.hash))throw new ApiError(401,WRONG);
  const token=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const out=await run("login_finish",await hashToken(token),{id:vendor.id,hash:vendor.hash,replace:x.replace??null},{401:WRONG,409:"사용이 중지된 계정입니다. 담당자에게 문의해 주세요."});
  return out.duplicate?{duplicate:out.duplicate}:{session:token,company:out.company};
 }
 if(typeof x.session!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(x.session))throw new ApiError(401,"로그인이 필요합니다.");
 const data:Raw={};
 if(x.action==="submit"){
  const people=x.people,manager=rules.text(x.manager),phone=rules.text(x.phone).replace(/[\s.()-]/g,"");
  if(!KINDS.includes(x.kind as string)||typeof x.request_id!=="string"||!UUID.test(x.request_id))throw new ApiError(400,"요청 형식 오류");
  if(x.agreed!==true||!manager||manager.length>40||!/^0\d{8,10}$/.test(phone))throw new ApiError(400,"신청 담당자 정보를 확인해 주세요.");
  if(!Array.isArray(people)||people.length<1||people.length>rules.MAX_PEOPLE)throw new ApiError(400,`한 번에 1명부터 ${rules.MAX_PEOPLE}명까지 신청할 수 있습니다.`);
  const checked=rules.checkAll(people,x.kind as string);
  if(checked.some(c=>Object.keys(c.errors).length))throw new ApiError(400,"고쳐야 할 칸이 남아 있습니다.");
  // The company comes from the account, never from the browser.
  Object.assign(data,{kind:x.kind,request_id:x.request_id,manager,phone,people:checked.map(c=>c.value)});
 }
 return await run(String(x.action),await hashToken(x.session),data);
}
// Open roster screens reload after an approval, the same way as after a save in she-v24-store.
async function notifyRoster(){
 try{
  const signal=AbortSignal.timeout(1600),{data}=await db.rpc("she_v24_sync_targets",{p_areas:["roster"],p_account:null}).abortSignal(signal);
  const messages=(Array.isArray(data)?data:[]).filter(t=>typeof t.topic==="string"&&/^ehs-session-v1:[a-f0-9]{64}:roster$/.test(t.topic)&&Array.isArray(t.keys)&&t.keys.length)
   .slice(0,100).map(t=>({topic:t.topic,event:"data_committed",payload:{keys:t.keys},private:true}));
  if(messages.length)await fetch(BASE+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:SECRET!,Authorization:"Bearer "+SECRET},body:JSON.stringify({messages}),signal});
 }catch{/* the approval is already saved */}
}
async function staffCall(req:Request,x:Raw){
 const a=await authenticate(req),action=String(x.action),login=action==="vendor_create"||action==="vendor_reset"?await newPassword():null;
 const data:Raw=action.startsWith("vendor_")?{id:x.id,company:rules.text(x.company),...login?.stored}:{kind:x.kind,ids:x.ids,reason:x.reason};
 if(["list","approve","reject"].includes(action)&&!KINDS.includes(x.kind as string))throw new ApiError(400,"요청 형식 오류");
 if(/^vendor_(reset|close|reopen)$/.test(action)&&(typeof x.id!=="string"||!UUID.test(x.id)))throw new ApiError(400,"요청 형식 오류");
 if((action==="approve"||action==="reject")&&(!Array.isArray(x.ids)||x.ids.length<1||x.ids.length>200||!x.ids.every(i=>typeof i==="string"&&UUID.test(i))))
  throw new ApiError(400,"한 번에 1명부터 200명까지 처리할 수 있습니다.");
 const {data:r,error}=await db.rpc("she_newcomer_api",{p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),p_action:action,p_data:data});
 const out=result(r,error,{403:action==="list"?"연명부 권한이 없습니다.":"연명부 수정 권한이 없습니다."});
 if(action==="list")await observeRead(a.id,"newcomer",(out.pending as unknown[]).length+(out.done as unknown[]).length);
 else if(action!=="vendors")console.info("SHE_V24_AUDIT",JSON.stringify({event:"newcomer_"+action,kind:x.kind,account_id:a.id,count:out.count}));
 if(action==="approve")await notifyRoster();
 // The new password is shown to staff once; only its hash is stored.
 return login?{...out,password:login.password}:out;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  let x:Raw;try{x=JSON.parse(await readBounded(req,MAX_BODY));}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,"요청 형식 오류");}
  if(VENDOR.includes(x?.action as string))return send(req,200,await vendorCall(req,x));
  if(STAFF.includes(x?.action as string))return send(req,200,await staffCall(req,x));
  throw new ApiError(400,"지원하지 않는 요청입니다.");
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("newcomer request failed");return send(req,500,{error:"서버 오류"});}
});

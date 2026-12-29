// HANYANG SHE V24 — 신규자 신청(join)과 퇴사 요청(leave).
// Two callers share this function:
//  * the public form (no login): "open" and "submit" with the key from the shared address. It can only add
//    requests; it never learns whether a person is already in the roster.
//  * staff (login session): list, approve, reject and the shared address. Rules live in public.she_newcomer_api.
import {ORIGIN, URL as BASE, SECRET, db, ApiError, headers, send, readBounded, authenticate, hashToken, clientNet, observeRead, setTrafficService} from "../_shared/gateway.ts";
import "./newcomer-rules.js";
setTrafficService("newcomer");
const MAX_BODY=400_000,STAFF=["list","approve","reject","link_create","link_revoke"],KINDS=["join","leave"];
type Raw=Record<string,unknown>;
const rules=(globalThis as unknown as {EHSNewcomer:{MAX_PEOPLE:number;text:(v:unknown)=>string;checkAll:(l:unknown[],kind:string)=>{value:Raw;errors:Raw}[]}}).EHSNewcomer;
function result(data:Raw|null,error:unknown,messages:Record<number,string>):Raw{
 if(error||!data)throw new ApiError(503,"서버가 잠시 응답하지 않습니다. 잠시 뒤 다시 해 주세요.");
 const code=Number(data.code);
 if(code!==200)throw new ApiError([400,403,404,409,429].includes(code)?code:503,String(data.error||messages[code]||"요청을 처리할 수 없습니다."));
 const {code:_code,...rest}=data;return rest;
}
async function publicCall(req:Request,x:Raw){
 if(typeof x.key!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(x.key))throw new ApiError(404,"신청 주소가 올바르지 않습니다.");
 const net=clientNet(req),data:Raw={};
 if(x.action==="submit"){
  const people=x.people,manager=rules.text(x.manager),company=rules.text(x.company),phone=rules.text(x.phone).replace(/[\s.()-]/g,"");
  if(!KINDS.includes(x.kind as string)||typeof x.request_id!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x.request_id))throw new ApiError(400,"요청 형식 오류");
  if(x.agreed!==true||!company||company.length>60||!manager||manager.length>40||!/^0\d{8,10}$/.test(phone))throw new ApiError(400,"업체 정보를 확인해 주세요.");
  if(!Array.isArray(people)||people.length<1||people.length>rules.MAX_PEOPLE)throw new ApiError(400,`한 번에 1명부터 ${rules.MAX_PEOPLE}명까지 신청할 수 있습니다.`);
  const checked=rules.checkAll(people,x.kind as string);
  if(checked.some(c=>Object.keys(c.errors).length))throw new ApiError(400,"고쳐야 할 칸이 남아 있습니다.");
  Object.assign(data,{kind:x.kind,request_id:x.request_id,company,manager,phone,people:checked.map(c=>c.value)});
 }
 const source=await hashToken("newcomer:"+x.key+":"+(net.ip||"unknown"));
 const {data:r,error}=await db.rpc("she_newcomer_public",{p_key:x.key,p_action:x.action,p_source:source,p_ip:net.ip,p_country:net.country,p_data:data});
 return result(r,error,{400:"요청 형식 오류",403:"접속이 허용되지 않은 네트워크입니다.",404:"지금은 신청을 받지 않는 주소입니다. 담당자에게 새 주소를 받아 주세요.",429:"신청이 너무 많이 들어왔습니다. 잠시 뒤 다시 하거나 담당자에게 알려 주세요."});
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
 const a=await authenticate(req),action=String(x.action),data:Raw=action==="link_create"
  ?{key:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
  :{kind:x.kind,ids:x.ids,reason:x.reason};
 if(!action.startsWith("link_")&&!KINDS.includes(x.kind as string))throw new ApiError(400,"요청 형식 오류");
 if((action==="approve"||action==="reject")&&(!Array.isArray(x.ids)||x.ids.length<1||x.ids.length>200||!x.ids.every(i=>typeof i==="string"&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(i))))
  throw new ApiError(400,"한 번에 1명부터 200명까지 처리할 수 있습니다.");
 const {data:r,error}=await db.rpc("she_newcomer_api",{p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),p_action:action,p_data:data});
 const out=result(r,error,{403:action==="list"?"연명부 권한이 없습니다.":"연명부 수정 권한이 없습니다."});
 if(action==="list")await observeRead(a.id,"newcomer",(out.pending as unknown[]).length+(out.done as unknown[]).length);
 else console.info("SHE_V24_AUDIT",JSON.stringify({event:"newcomer_"+action,kind:x.kind,account_id:a.id,count:out.count}));
 if(action==="approve")await notifyRoster();
 return out;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{
  let x:Raw;try{x=JSON.parse(await readBounded(req,MAX_BODY));}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,"요청 형식 오류");}
  if(x?.action==="open"||x?.action==="submit")return send(req,200,await publicCall(req,x));
  if(STAFF.includes(x?.action as string))return send(req,200,await staffCall(req,x));
  throw new ApiError(400,"지원하지 않는 요청입니다.");
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("newcomer request failed");return send(req,500,{error:"서버 오류"});}
});

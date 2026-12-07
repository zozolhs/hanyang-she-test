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
const trafficService="national_law";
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





const list=(v:any):any[]=>v==null?[]:Array.isArray(v)?v:[v];
const str=(v:any):string=>typeof v==="string"||typeof v==="number"?String(v):Array.isArray(v)?v.map(str).join("\n"):"";
function parseSearch(raw:any){
 const root=raw?.LawSearch;if(!root||!/^\d+$/.test(str(root.totalCnt)))throw new ApiError(502,"법령 검색 응답 형식 오류");
 const rows=list(root.law).map(x=>({mst:str(x.법령일련번호),id:str(x.법령ID),name:str(x.법령명한글||x.법령명_한글),effective:str(x.시행일자),promulgated:str(x.공포일자),kind:str(x.법령구분명),agency:str(x.소관부처명),status:str(x.현행연혁코드)})).filter(x=>/^\d{1,12}$/.test(x.mst)&&x.name);
 return {total:Number(root.totalCnt),rows};
}
function collectContent(x:any,depth=0):string[]{
 if(depth>12||x==null)return [];if(Array.isArray(x))return x.flatMap(v=>collectContent(v,depth+1));if(typeof x!=="object")return [];
 let out:string[]=[];for(const [k,v] of Object.entries(x)){
 if(["조문내용","항내용","호내용","목내용","부칙내용","별표내용"].includes(k)){const t=str(v);if(t)out.push(t);}
 else if(["조문단위","항","호","목","부칙단위","별표단위"].includes(k))out.push(...collectContent(v,depth+1));
 }return out;
}
function parseDetail(raw:any){
 const r=raw?.법령,b=r?.기본정보;if(!r||!b)throw new ApiError(502,"법령 본문 응답 형식 오류");
 const name=str(b.법령명_한글||b.법령명한글);
 const articles=list(r.조문?.조문단위).map(a=>({number:str(a.조문번호),branch:str(a.조문가지번호),title:str(a.조문제목),effective:str(a.조문시행일자),text:collectContent(a).join("\n") })).filter(a=>a.text);
 if(!name||!articles.length)throw new ApiError(502,"법령 조문을 확인할 수 없습니다.");
 return {name,effective:str(b.시행일자),promulgated:str(b.공포일자),articles,appendices:collectContent(r.부칙).join("\n")};
}
const memo=new Map<string,{until:number,data:any,bytes:number}>();let memoBytes=0;const requests=new Map<string,{until:number,count:number}>();
function limit(id:string){const now=Date.now();let r=requests.get(id);if(!r||r.until<=now){if(requests.size>=256&&!requests.has(id))requests.delete(requests.keys().next().value!);r={until:now+60000,count:0};requests.set(id,r);}if(++r.count>30)throw new ApiError(429,"조회가 많습니다. 잠시 후 다시 검색하세요.");}
async function lookup(action:string,x:any){
 const oc=Deno.env.get("LAW_API_OC");if(!oc)throw new ApiError(503,"국가법령정보 API 인증값 등록이 필요합니다.");
 const search=action==="search",u=new globalThis.URL("https://www.law.go.kr/DRF/"+(search?"lawSearch.do":"lawService.do"));
 u.searchParams.set("OC",oc);u.searchParams.set("target","law");u.searchParams.set("type","JSON");
 let key:string;
 if(search){const q=typeof x.query==="string"?x.query.trim():"",page=Number(x.page||1),scope=x.scope==="body"?"2":"1";if(!q||q.length>100||!Number.isInteger(page)||page<1||page>100)throw new ApiError(400,"검색 조건을 확인하세요.");u.searchParams.set("query",q);u.searchParams.set("search",scope);u.searchParams.set("display","20");u.searchParams.set("page",String(page));key=JSON.stringify([action,q,page,scope]);}
 else {const mst=typeof x.mst==="string"?x.mst:"";if(!/^\d{1,12}$/.test(mst))throw new ApiError(400,"법령 번호 오류");u.searchParams.set("MST",mst);key=JSON.stringify([action,mst]);}
 const old=memo.get(key);if(old&&old.until>Date.now())return old.data;if(old){memo.delete(key);memoBytes-=old.bytes;}
 let res:Response;try{res=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});}catch{throw new ApiError(502,"국가법령정보센터 연결 실패");}
 if(!res.ok)throw new ApiError(502,"국가법령정보센터 응답 오류");
 let raw:any;try{raw=JSON.parse(await readBounded(res as unknown as Request,8*1024*1024));}catch{throw new ApiError(502,"법령 응답을 읽을 수 없습니다. API 인증 상태를 확인하세요.");}
 const data={...(search?parseSearch(raw):parseDetail(raw)),fetchedAt:new Date().toISOString()};
 const bytes=enc.encode(JSON.stringify(data)).length;
 if(bytes<=2*1024*1024){while(memo.size>=32||memoBytes+bytes>8*1024*1024){const k=memo.keys().next().value;if(k===undefined)break;memoBytes-=memo.get(k)!.bytes;memo.delete(k);}memo.set(key,{until:Date.now()+300000,data,bytes});memoBytes+=bytes;}
 return data;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);if(a.status!=="approved")throw new ApiError(403,"승인 계정만 이용할 수 있습니다.");
 let x:any;try{x=JSON.parse(await readBounded(req,4096));}catch{throw new ApiError(400,"요청 형식 오류");}
 if(!x||!["search","detail"].includes(x.action))throw new ApiError(400,"지원하지 않는 요청");
 limit(a.id);const data=await lookup(x.action,x);return send(req,200,data);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});return send(req,500,{error:"법령 조회 실패"});}
});

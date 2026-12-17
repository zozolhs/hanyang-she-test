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
const trafficService="statistics";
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


// Main screen summary: counts only, identical for every approved account, so one
// computation is shared by all callers of this isolate for HOME_TTL_MS.
const HOME_TTL_MS=60_000;
let homeCache:{at:number;value:Record<string,unknown>}|null=null;
let homePending:Promise<Record<string,unknown>>|null=null;
// Site weather for the main screen: KMA (기상청) ultra short-term observation +
// forecast for one fixed location (경기도 평택시 고덕동, grid 61/115). Server-side only,
// cached 10 minutes per isolate; never blocks or fails the summary (null on any error).
const WEATHER_TTL_MS=10*60_000,WEATHER_RETRY_MS=60_000,WEATHER_TIMEOUT_MS=4000;
const WEATHER_SITE={label:"경기도 평택시 고덕동",nx:61,ny:115};
const KMA_BASE="https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/";
let weatherCache:{at:number;ttl:number;value:Record<string,unknown>|null}|null=null;
let weatherPending:Promise<Record<string,unknown>|null>|null=null;
function kstParts(ms:number){const d=new Date(ms+9*3600_000);const p=(n:number)=>String(n).padStart(2,"0");return {date:`${d.getUTCFullYear()}${p(d.getUTCMonth()+1)}${p(d.getUTCDate())}`,hour:p(d.getUTCHours())};}
let weatherIssue="";
async function kma(op:string,base:{date:string;time:string},key:string){
 const q=new URLSearchParams({serviceKey:key,pageNo:"1",numOfRows:"80",dataType:"JSON",base_date:base.date,base_time:base.time,nx:String(WEATHER_SITE.nx),ny:String(WEATHER_SITE.ny)});
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),WEATHER_TIMEOUT_MS);
 try{const r=await fetch(KMA_BASE+op+"?"+q.toString(),{signal:ctl.signal});if(!r.ok){weatherIssue="http_"+r.status;return null;}
  const text=await r.text();if(text.length>200_000){weatherIssue="too_large";return null;}
  let j:any;try{j=JSON.parse(text);}catch{weatherIssue=(/<returnAuthMsg>([A-Z_]{1,60})</.exec(text)?.[1])||"not_json";return null;}
  if(j?.response?.header?.resultCode!=="00"){weatherIssue="kma_"+String(j?.response?.header?.resultCode||"none").slice(0,8);return null;}const items=j?.response?.body?.items?.item;return Array.isArray(items)?items as Record<string,string>[]:null;
 }catch{weatherIssue=ctl.signal.aborted?"timeout":"fetch_error";return null;}finally{clearTimeout(t);}
}
const PTY:Record<string,[string,string]>={"1":["rain","비"],"2":["sleet","비/눈"],"3":["snow","눈"],"5":["rain","빗방울"],"6":["sleet","빗방울·눈날림"],"7":["snow","눈날림"]};
const SKY:Record<string,[string,string]>={"1":["clear","맑음"],"3":["partly","구름많음"],"4":["cloudy","흐림"]};
async function loadWeather(){
 let key=(Deno.env.get("KMA_SERVICE_KEY")||"").trim();if(!key||key.length>400){weatherIssue="no_key";return null;}
 if(key.includes("%")){try{key=decodeURIComponent(key);}catch{return null;}}
 const now=Date.now();
 const obsAt=kstParts(now-40*60_000),fcAt=kstParts(now-45*60_000);
 const [obs,fc]=await Promise.all([kma("getUltraSrtNcst",{date:obsAt.date,time:obsAt.hour+"00"},key),kma("getUltraSrtFcst",{date:fcAt.date,time:fcAt.hour+"30"},key)]);
 if(!obs)return null;
 const ov=(c:string)=>{const v=obs.find(i=>i.category===c)?.obsrValue;const n=Number(v);return v!==undefined&&Number.isFinite(n)&&Math.abs(n)<900?n:null;};
 let sky:string|undefined;
 if(fc){const rows=fc.filter(i=>i.category==="SKY").sort((a,b)=>(a.fcstDate+a.fcstTime).localeCompare(b.fcstDate+b.fcstTime));sky=rows[0]?.fcstValue;}
 const pty=String(ov("PTY")??0);
 const [condition,label]=PTY[pty]||(sky&&SKY[sky])||["unknown","-"];
 return {location:WEATHER_SITE.label,condition,label,temp:ov("T1H"),wind:ov("WSD"),humidity:ov("REH"),rain_1h:ov("RN1"),observed_at:obsAt.hour+":00",source:"기상청"};
}
async function siteWeather(){
 const now=Date.now();
 if(weatherCache&&now-weatherCache.at<weatherCache.ttl&&now>=weatherCache.at)return weatherCache.value;
 if(!weatherPending)weatherPending=(weatherIssue="",loadWeather()).catch(()=>null).then(v=>{
  // Outcome only; never the key or the request URL.
  try{console.info("SHE_V24_WEATHER",JSON.stringify({ok:!!v,issue:v?undefined:(weatherIssue||"no_data")}));}catch{}weatherCache={at:Date.now(),ttl:v?WEATHER_TTL_MS:WEATHER_RETRY_MS,value:v};return v;}).finally(()=>{weatherPending=null;});
 return await weatherPending;
}
async function homeCore(a:Account){
 const now=Date.now();
 if(homeCache&&now-homeCache.at<HOME_TTL_MS&&now>=homeCache.at)return homeCache.value;
 if(!homePending)homePending=(async()=>{
  const {data,error}=await db.rpc("she_v24_home_summary",{p_actor:a.id});
  if(error||!data)throw new ApiError(503,"메인 집계 조회 실패");
  if(data.code!==200)throw new ApiError(data.code===403?403:503,"메인 집계 조회 권한 확인 필요");
  const {code,...response}=data;homeCache={at:Date.now(),value:response};return response;
 })().finally(()=>{homePending=null;});
 return await homePending;
}
// 패널티 대상자 panel: worker names, so gated per account on the penalty read permission
// (checked in SQL). Cached per account for HOME_TTL_MS; never fails the summary (null).
const PENALTY_CACHE_MAX=500;
const penaltyCache=new Map<string,{at:number;value:Record<string,unknown>}>();
async function homePenalties(a:Account){
 const now=Date.now(),hit=penaltyCache.get(a.id);
 if(hit&&now-hit.at<HOME_TTL_MS&&now>=hit.at)return hit.value;
 try{
  const {data,error}=await db.rpc("she_v24_home_penalties",{p_actor:a.id});
  if(error||!data||data.code!==200)return null;
  const {code,...value}=data;
  if(penaltyCache.size>=PENALTY_CACHE_MAX)penaltyCache.clear();
  penaltyCache.set(a.id,{at:Date.now(),value});return value;
 }catch{return null;}
}
async function homeSummary(a:Account){
 const [summary,weather,penalties]=await Promise.all([homeCore(a),siteWeather(),homePenalties(a)]);
 return {...summary,weather,penalties};
}
async function action(a:Account,x:Record<string,unknown>){
 if(a.status!=="approved")throw new ApiError(403,"승인된 계정만 이용할 수 있습니다.");
 if(x.action==="home")return await homeSummary(a);
 if(x.action!=="monthly"||typeof x.month!=="string"||!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(x.month))throw new ApiError(400,"조회 월을 확인하세요.");
 const {data,error}=await db.rpc("she_v24_statistics",{p_actor:a.id,p_month:x.month});
 if(error||!data)throw new ApiError(503,"통계 조회 실패");
 if(data.code!==200)throw new ApiError(data.code===403?403:400,"조회 권한 또는 월 확인 필요");
 const {code,...response}=data;return response;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);let x;try{x=JSON.parse(await readBounded(req,MAX_BODY_BYTES));}catch(e){if(e instanceof ApiError)throw e;(()=>{throw new ApiError(400,"요청 형식 오류");})();}if(!x||typeof x!=="object"||Array.isArray(x))(()=>{throw new ApiError(400,"요청 형식 오류");})();return send(req,200,await action(a,x));}
 catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});console.error("statistics request failed");return send(req,500,{error:"서버 오류"});}
});

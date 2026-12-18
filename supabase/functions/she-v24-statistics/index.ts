// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("statistics");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";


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

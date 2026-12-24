// HANYANG SHE V24 — 일일테마점검: receives the rows of the user's Google Sheet (theme-sheet-sync.gs).
// There is no login session here. The caller proves itself with the key a super admin made on the
// page; the key can only import theme-check rows (public.she_theme_sync) and reads nothing back.
import {db, ApiError, readBounded, hashToken, knownInvalid, rememberInvalid, setTrafficService} from "../_shared/gateway.ts";
import "./theme-data.js";
setTrafficService("theme_sync");
const MAX_BODY=2_000_000;
type Table={name:string;rows:unknown[][]};
type Parsed={checks:unknown[];issues:unknown[];problems:string[]};
const {readTables,weekly}=(globalThis as unknown as {EHSThemeData:{readTables:(t:Table[],form:unknown,today:string,strict:boolean)=>Parsed;weekly:(l:unknown)=>unknown}}).EHSThemeData;
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function rpc(hash:string,action:string,data:Record<string,unknown>={}){
 const {data:r,error}=await db.rpc("she_theme_sync",{p_hash:hash,p_action:action,p_data:data});
 if(error)throw new ApiError(["22007","22008","22P02","22003","23502","23514","23505","P0001","22001"].includes(error.code)?400:503,"시트 값을 저장하지 못했습니다. 잠시 뒤 다시 시도합니다.");
 if(r?.code===401){rememberInvalid(hash);throw new ApiError(401,"연동 키가 올바르지 않거나 중지되었습니다. EHS에서 새 키를 만들어 주세요.");}
 if(r?.code!==200)throw new ApiError(r?.code===400?400:503,r?.error||"요청을 처리할 수 없습니다.");
 return r;
}
function tables(raw:string):Table[]{
 let x:{sheets?:unknown};try{x=JSON.parse(raw);}catch{throw new ApiError(400,"요청 형식 오류");}
 const list=x?.sheets;
 if(!Array.isArray(list)||list.length>10||!list.every(t=>typeof t?.name==="string"&&Array.isArray(t.rows)&&t.rows.length<=5000&&t.rows.every((r:unknown)=>Array.isArray(r)&&r.length<=60)))throw new ApiError(400,"요청 형식 오류");
 return list as Table[];
}
Deno.serve(async (req:Request)=>{
 // Browsers have no business here: no CORS headers, POST only.
 if(req.method!=="POST"||req.headers.get("Origin"))return reply(405,{error:"요청 방식 오류"});
 try{
  const key=/^Bearer (ehs_[0-9a-f]{64})$/.exec(req.headers.get("Authorization")||"")?.[1];
  const hash=key?await hashToken(key):"";
  if(!key||knownInvalid(hash))throw new ApiError(401,"연동 키가 올바르지 않거나 중지되었습니다. EHS에서 새 키를 만들어 주세요.");
  const context=await rpc(hash,"context"),sheets=tables(await readBounded(req,MAX_BODY));
  let d:Parsed;try{d=readTables(sheets,{...(context.form||{}),weekly:weekly(context.weekly)},context.today,false);}catch(e){throw new ApiError(400,(e as Error).message);}
  const problems=d.problems.slice(0,30).map(p=>p.slice(0,200)),r=await rpc(hash,"import",{checks:d.checks,issues:d.issues,problems});
  return reply(200,{checks:r.checks,issues:r.issues,problems,form:!!context.form});
 }catch(e){if(e instanceof ApiError)return reply(e.status,{error:e.message});console.error("theme sync failed");return reply(500,{error:"서버 오류"});}
});

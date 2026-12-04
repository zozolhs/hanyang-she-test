// HANYANG SHE V24 — TEST read-only application data API.
// Deliberately separate from the deployed she-v24-auth function.
// No client-side service-role credentials, legacy PIN, or Supabase Auth JWT required.
// IMPORTANT: This service uses the service role internally, so EVERY request must
// validate the V24 opaque session AND authorize the exact data identifier.
//
// Deploy only to HANYANG-SHE-TEST after review and negative authorization tests.
// This is NOT a replacement for the existing V23 RLS policies.
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("SHE_V24_ALLOWED_ORIGIN") || "https://zozolhs.github.io";
const dbURL = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!dbURL || !serviceRoleKey) throw new Error("Server credentials not configured");
const db = createClient(dbURL, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const encoder = new TextEncoder();

class APIError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function responseHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return {
    ...(origin === allowedOrigin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization,content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Vary": "Origin",
  };
}
// BEGIN EHS TRAFFIC GUARD V1: bounded, observe-only; no database I/O.
const trafficService="data";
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

function respond(req: Request, status: number, result: Record<string, unknown>) {
  trafficObserveStatus(status);
  return new Response(JSON.stringify(result), { status, headers: responseHeaders(req) });
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
type Account = {
  id: string;
  status: string;
  role: string;
  permissions: Record<string, boolean> | null;
};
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
 if(size>max){void reader.cancel().catch(()=>{});throw new APIError(413,"요청 크기를 초과했습니다.");}
 pieces.push(decoder.decode(value,{stream:true}));}
 pieces.push(decoder.decode());return pieces.join("");
 }finally{try{reader.releaseLock();}catch{}}
}
async function authenticatedAccount(req:Request):Promise<Account>{
 const bearer=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
 if(!bearer)throw new APIError(401,"로그인이 필요합니다.");
 const digest=await sha256Hex(bearer[1]);
 if(knownInvalid(digest))throw new APIError(401,"로그인 세션이 만료되었습니다.");
 const {data,error}=await db.rpc("she_v24_gateway_auth",{p_hash:digest});
 if(error||!data)throw new APIError(503,"세션 검증을 할 수 없습니다.");
 if(data.code===401){if(data.cacheable===true)rememberInvalid(digest);throw new APIError(401,"로그인 세션이 만료되었습니다.");}
 if(data.code===403)throw new APIError(403,"승인되지 않은 계정입니다.");
 if(data.code===503)throw new APIError(503,"시스템 점검 중입니다.");
 if(data.code!==200||!data.account)throw new APIError(503,"계정 검증을 할 수 없습니다.");
 trafficObserveAccount(String(data.account.id));
 return data.account as Account;
}
type DataScope = "safety_view" | "roster" | "education" | "health" | "users_admin";
function scopeForId(id: string): DataScope | null {
  if (id === "main_v10_meta" || /^main_v10_chunk_(0|[1-9][0-9]{0,3})$/.test(id))
    return "safety_view";
  if (id === "main_v1_roster_master") return "roster";
  if (id === "main_v1_edu_schedule") return "education";
  if (/^main_v1_health(?:_[a-z0-9_-]{1,48})?$/.test(id)) return "health";
  if (id === "main_v12_users_master") return "users_admin";
  return null;
}
function permit(account: Account, scope: DataScope): boolean {
  if (account.role === "super_admin") return true;
  if (scope === "users_admin") return false;
  // Preserve the legacy worker safety search, but honor selectable
  // SAFETY read permission for administrators and viewer administrators.
  if (scope === "safety_view")
    return account.role === "worker" ||
      ((account.role === "admin" || account.role === "viewer_admin") &&
        account.permissions?.safety === true);
  if (account.role !== "admin" && account.role !== "viewer_admin") return false;
  if (scope === "roster")
    return account.permissions?.roster === true || account.permissions?.education === true;
  return account.permissions?.[scope] === true;
}
function educationRosterView(row:Record<string,unknown>) {
  const safe = new Set(["uid","workerNo","name","company","job","process","educationType",
    "edu2ho","edu4ho","edu13ho","edu35ho","edu38ho","eduMsds","eduCrane",
    "eduClosed","eduCommon","eduRegular"]);
  const items=(row.items as Record<string,unknown>[]).map(item=>
    Object.fromEntries(Object.entries(item).filter(([key])=>safe.has(key))));
  return {
    id:row.id, updated_at:row.updated_at, documents:[],
    items, users:[], redacted_for_education:true
  };
}
async function readStore(
  account: Account, action: "store_counts" | "store_get", data: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const id = data.id;
  if (typeof id !== "string" || id.length > 80) throw new APIError(400, "데이터 ID 입력 오류");
  const scope = scopeForId(id);
  if (!scope || !permit(account, scope)) throw new APIError(403, "해당 데이터 조회 권한이 없습니다.");

  // Fixed table, fixed column selection, exact equality. No arbitrary SQL,
  // URL, table, filter, role, or column is accepted from the caller.
  const { data: row, error } = await db
    .from("hanyang_safety_store")
    .select("id,documents,items,users,updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new APIError(503, "업무 데이터 조회 실패");
  if (!row) throw new APIError(404, "해당 데이터가 없습니다.");
  if (!Array.isArray(row.documents) || !Array.isArray(row.items) ||
      !Array.isArray(row.users)) throw new APIError(503, "저장 데이터 형식 오류");

  // Match the current store API: education-only roles receive an allowlisted roster.
  const restricted = scope === "roster" && account.role !== "super_admin" &&
    account.permissions?.roster !== true;
  const scoped = restricted ? educationRosterView(row) : row;
  if (action === "store_counts") {
    return {
      id: scoped.id, scope, updated_at: scoped.updated_at,
      documents_count: scoped.documents.length,
      items_count: scoped.items.length,
      users_count: scoped.users.length,
      ...(restricted ? { redacted_for_education: true } : {}),
    };
  }
  if(scope==="roster"||scope==="health")await observeRead(account.id,scope,scoped.items.length);
  return { row: scoped };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: req.headers.get("Origin") === allowedOrigin ? 204 : 403,
      headers: responseHeaders(req),
    });
  }
  if (req.method !== "POST") return respond(req, 405, { error: "POST 요청만 허용됩니다." });
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin)
    return respond(req, 403, { error: "허용되지 않은 출처입니다." });

  try {
    const sizeHint = req.headers.get("Content-Length");
    if (sizeHint && /^\d+$/.test(sizeHint) && Number(sizeHint) > 2048)
      throw new APIError(413, "요청 크기 초과");
    // Existing bearer syntax check, before reading the body.
    if(!/^Bearer ([A-Za-z0-9_-]{43})$/.test(req.headers.get("Authorization")||""))
      throw new APIError(401,"로그인이 필요합니다.");
    if(req.body===null)throw new APIError(400,"JSON 형식 오류");
    const raw = await readBounded(req,2048);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new APIError(400, "JSON 형식 오류"); }
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new APIError(400, "요청 형식 오류");
    const request = body as Record<string, unknown>;
    // Authentication is mandatory for every operation (including counts).
    if (request.action !== "store_counts" && request.action !== "store_get")
      throw new APIError(400, "지원하지 않는 요청입니다.");
    const account = await authenticatedAccount(req);
    return respond(req, 200, await readStore(account, request.action, request));
  } catch (e) {
    if (e instanceof APIError) return respond(req, e.status, { error: e.message });
    // Do not log request headers, tokens, personally identifying data or row contents.
    console.error("V24 data internal error", e instanceof Error ? e.name : "unknown");
    return respond(req, 500, { error: "업무 데이터 서버 오류" });
  }
});
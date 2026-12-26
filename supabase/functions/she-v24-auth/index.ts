// HANYANG SHE V24 - TEST username/password API.
// Independent from V23 Supabase Auth. Never expose the service-role key to browsers.
// This API DOES NOT grant a Supabase Auth JWT or direct PostgREST/RLS access.
// Application data must later be served through separately authorized server endpoints.
import { createClient } from "npm:@supabase/supabase-js@2";

const TABLE = "she_v24_accounts";
const SESSIONS = "she_v24_sessions";
const ITERATIONS = 310000;
const SESSION_HOURS = 8;
const enc = new TextEncoder();
const ALLOWED_ORIGIN = Deno.env.get("SHE_V24_ALLOWED_ORIGIN") || "https://zozolhs.github.io";
// Registration is controlled by the super-admin from the portal, and expires automatically.
const LOGIN_ID = /^[a-z0-9][a-z0-9._-]{3,31}$/;
const MODULES = ["safety", "health", "roster", "education"];

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceKey) throw new Error("Supabase server credentials not configured");
const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function headers(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return {
    ...(origin === ALLOWED_ORIGIN ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization,content-type,x-she-bootstrap-secret",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    ...(req.method==="OPTIONS" && req.headers.get("Origin")===ALLOWED_ORIGIN ? {"Access-Control-Max-Age":"7200"} : {}),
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
const trafficService="auth";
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

function reply(req: Request, code: number, data: Record<string, unknown>): Response {
  trafficObserveStatus(code);
  return new Response(JSON.stringify(data), { status: code, headers: headers(req) });
}
class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
// Client network as seen by Supabase's Cloudflare edge (set by Cloudflare, not by the browser).
// Used only for the IP/country policy and incident records; never as proof of identity.
function clientNet(req: Request): { ip: string | null; country: string | null } {
  const raw = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "").trim();
  const ip = raw.length <= 45 && /^[0-9a-fA-F:.]+$/.test(raw) ? raw : null;
  const c = (req.headers.get("cf-ipcountry") || "").trim().toUpperCase();
  return { ip, country: /^[A-Z0-9]{2}$/.test(c) ? c : null };
}
const NETWORK_DENIED = "접속이 허용되지 않은 네트워크입니다. 최고관리자에게 문의하세요.";
function requiredString(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.length > maxLength) throw new ApiError(400, name + " 입력 오류");
  return value;
}
function credentials(body: Record<string, unknown>) {
  const loginId = requiredString(body.login_id, "아이디", 32);
  const password = requiredString(body.password, "비밀번호", 256);
  if (!LOGIN_ID.test(loginId)) throw new ApiError(400, "아이디는 영문 소문자·숫자로 시작하는 4~32자리여야 합니다.");
  if ([...password].length < 6 || [...password].length > 128) throw new ApiError(400, "비밀번호는 6~128자리여야 합니다.");
  return { loginId, password };
}
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("invalid hex");
  return new Uint8Array((hex.match(/.{2}/g) || []).map(v => parseInt(v, 16)));
}
async function digest(value: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value))));
}
async function pbkdf2(password: string, salt: string, rounds: number): Promise<string> {
  if (!Number.isInteger(rounds) || rounds < ITERATIONS || rounds > 1000000) throw new Error("invalid rounds");
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(salt), iterations: rounds, hash: "SHA-256" }, key, 256
  );
  return toHex(new Uint8Array(bits));
}
function equalHex(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  const aa = fromHex(a), bb = fromHex(b);
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
async function newCredential(password: string) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return { pwd_salt: salt, pwd_hash: await pbkdf2(password, salt, ITERATIONS), pwd_iterations: ITERATIONS };
}
function publicAccount(a: Record<string, unknown>) {
  return {
    id: a.id, login_id: a.login_id, name: a.display_name, department: a.department,
    role: a.role, status: a.status, permissions: a.permissions,
  };
}
async function maintenance(): Promise<boolean> {
  const { data, error } = await db.from("she_settings").select("maintenance_mode").limit(1);
  if (error) throw new ApiError(503, "점검 상태 확인 실패");
  return Array.isArray(data) && data.some(row => row.maintenance_mode === true);
}
const badAuthHashes=new Map<string,number>();
function deniedHash(hash:string){
 const expiry=badAuthHashes.get(hash);
 if(expiry===undefined)return false;
 if(expiry<=Date.now()){badAuthHashes.delete(hash);return false;}
 return true;
}
function cacheBadHash(hash:string){
 if(badAuthHashes.size>=512&&!badAuthHashes.has(hash))badAuthHashes.delete(badAuthHashes.keys().next().value!);
 badAuthHashes.set(hash,Date.now()+15000);
}
async function readBoundedAuth(req:Request,max:number){
 if(!req.body)return "";
 const reader=req.body.getReader(),decoder=new TextDecoder();const pieces:string[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
 if(size>max){void reader.cancel().catch(()=>{});throw new ApiError(413,"요청 크기 초과");}
 pieces.push(decoder.decode(value,{stream:true}));}
 pieces.push(decoder.decode());return pieces.join("");
 }finally{try{reader.releaseLock();}catch{}}
}

async function requireAccount(req: Request, onlySuper = false) {
  const header = req.headers.get("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
  if (!match) throw new ApiError(401, "로그인이 필요합니다.");
  const hash = await digest(match[1]);
  if(deniedHash(hash))throw new ApiError(401,"로그인 세션이 만료되었습니다.");
  // One round trip: session + account + maintenance (same rules as before).
  const net = clientNet(req);
  const { data: ctx, error } = await db.rpc("she_v24_auth_context_net", { p_hash: hash, p_ip: net.ip, p_country: net.country });
  if (error || !ctx) throw new ApiError(503, "세션 검증을 할 수 없습니다.");
  if (ctx.code === 401) {
    if (ctx.cacheable === true) cacheBadHash(hash);
    throw new ApiError(401, "로그인 세션이 만료되었습니다.");
  }
  if (ctx.code === 403 && ctx.network === true) throw new ApiError(403, NETWORK_DENIED);
  if (ctx.code === 403) throw new ApiError(403, "승인된 계정이 아닙니다.");
  if (ctx.code === 503) throw new ApiError(503, "시스템 점검 중입니다.");
  if (ctx.code !== 200 || !ctx.session || !ctx.account) throw new ApiError(503, "세션 검증을 할 수 없습니다.");
  const session = ctx.session as { id: string; account_id: string; last_activity_at: string };
  const account = ctx.account as Record<string, unknown> & { id: string; role: string; status: string };
  const maintenanceActive = ctx.maintenance === true;
  if (onlySuper && account.role !== "super_admin")
    throw new ApiError(403, "최고관리자만 이용할 수 있습니다.");
  trafficObserveAccount(String(account.id));
  return { account, session, maintenanceActive };
}
async function register(body: Record<string, unknown>) {
  const { data: registration, error: windowError } = await db.from("she_v24_signup_config")
    .select("enabled_until").eq("id","main").maybeSingle();
  if (windowError) throw new ApiError(503, "회원가입 접수 설정을 확인할 수 없습니다.");
  if (!registration?.enabled_until || Date.parse(registration.enabled_until) <= Date.now())
    throw new ApiError(503, "신규 가입 접수가 현재 비활성화되어 있습니다.");
  const { loginId, password } = credentials(body);
  const displayName = requiredString(body.display_name, "성명", 100).trim();
  const department = typeof body.department === "string" ? body.department.trim() : "";
  if (!displayName || department.length > 80) throw new ApiError(400, "성명 또는 소속 입력 오류");
  // Atomic global TEST signup cap: 30 applications per hour. This bounds
  // public registration flooding regardless of spoofed client IP headers.
  // The server-only database function never accepts a caller-supplied bucket.
  const { data: allowed, error: guardError } = await db.rpc("she_v24_allow_signup");
  if (guardError) throw new ApiError(503, "회원가입 제한 기능을 확인할 수 없습니다.");
  if (allowed !== true) throw new ApiError(429, "회원가입 신청이 많습니다. 잠시 후 다시 신청하세요.");
  const hashFields = await newCredential(password);
  const { error } = await db.from(TABLE).insert({
    login_id: loginId, display_name: displayName, department, ...hashFields,
    role: "worker", status: "pending",
  });
  if (error) {
    if (error.code === "23505") throw new ApiError(409, "이미 사용 중인 아이디입니다.");
    throw new ApiError(503, "가입 신청을 처리할 수 없습니다.");
  }
  return { message: "가입 신청이 접수되었습니다. 최고관리자 승인 후 로그인할 수 있습니다." };
}
// Private signal only; a failed realtime notification must never block authentication.
async function sendSessionSignal(topic: unknown,event: string,payload: Record<string,unknown>) {
  if(typeof topic!=="string"||!/^ehs-session-v1:[a-f0-9]{64}$/.test(topic))return false;
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),1600);
  try{
    const response=await fetch(url+"/realtime/v1/api/broadcast",{
      method:"POST",headers:{"Content-Type":"application/json",apikey:serviceKey,Authorization:"Bearer "+serviceKey},
      body:JSON.stringify({messages:[{topic,event,payload,private:true}]}),signal:controller.signal
    });
    return response.ok;
  }catch{return false;}finally{clearTimeout(timer);}
}
// Delivery is best-effort; the committed database mutation remains authoritative.
async function sendScopedSyncProbe(topic:string,nonce:string){
  if(!/^ehs-session-v1:[a-f0-9]{64}:(safety|roster|education|health_followup)$/.test(topic))return false;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),1600);
  try{
    const response=await fetch(url+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:serviceKey,Authorization:"Bearer "+serviceKey},body:JSON.stringify({messages:[{topic,event:"sync_probe",payload:{nonce},private:true}]}),signal:controller.signal});
    return response.ok;
  }catch{return false;}finally{clearTimeout(timer);}
}
async function notifyPermissionChanged(accountId:string){
  try{
    const {data,error}=await db.rpc("she_v24_sync_targets",{p_areas:[],p_account:accountId});
    if(error||!Array.isArray(data))return;
    await Promise.all(data.slice(0,10).map(t=>sendSessionSignal(t.topic,"permission_changed",{kind:"permission_changed"})));
  }catch{/* retain successful account mutation */}
}
async function login(req: Request, body: Record<string, unknown>) {
  const { loginId, password } = credentials(body);
  // Atomic server-side throttling is applied BEFORE expensive PBKDF2 work.
  // Existing username/password, approval and 8-hour session behavior are unchanged.
  const { data: allowed, error: limitError } = await db.rpc("she_v24_allow_login", {
    p_login_id: loginId,
  });
  if (limitError) throw new ApiError(503, "로그인 보호 기능을 확인할 수 없습니다.");
  if (allowed !== true) throw new ApiError(429, "로그인 요청이 많아 일시 제한되었습니다. 최대 약 5분 후 다시 시도하세요.");
  const { data: account, error } = await db.from(TABLE)
    .select("id,login_id,display_name,department,role,status,permissions,pwd_salt,pwd_hash,pwd_iterations,failed_attempts,locked_until")
    .eq("login_id", loginId).maybeSingle();
  if (error) throw new ApiError(503, "인증 서버 연결 실패");
  // Uniform failure response; run a dummy KDF for unknown/locked users.
  const dummySalt = "00000000000000000000000000000000";
  const checkSalt = account?.pwd_salt || dummySalt;
  const rounds = account?.pwd_iterations || ITERATIONS;
  let verified = false;
  try { verified = equalHex(await pbkdf2(password, checkSalt, rounds), account?.pwd_hash || "0".repeat(64)); }
  catch { verified = false; }
  const locked = account?.locked_until && Date.parse(account.locked_until) > Date.now();
  // Do not reveal account existence, approval or lock details until the password is verified.
  if (!verified || !account) {
    if (account && !locked) {
      const { error: failError } = await db.rpc("she_v24_record_failed_login", { p_account_id: account.id });
      if (failError) throw new ApiError(503, "인증 제한 기능을 확인할 수 없습니다.");
    }
    throw new ApiError(401, "아이디·비밀번호 또는 계정 상태를 확인하세요.");
  }
  if (locked) {
    const minutes=Math.max(1,Math.ceil((Date.parse(account.locked_until)-Date.now())/60000));
    throw new ApiError(423, "로그인 제한 중입니다. 약 "+minutes+"분 후 다시 시도하세요. (비밀번호 오류에 따른 보안 제한)");
  }
  if(account.status==="pending")throw new ApiError(403,"가입 승인 대기 중입니다. 최고관리자가 승인 및 권한 저장을 완료하면 바로 로그인할 수 있습니다.");
  if(account.status==="blocked"||account.status==="rejected")throw new ApiError(403,"계정 접속이 제한되었습니다. 최고관리자에게 문의하세요.");
  if(account.status!=="approved")throw new ApiError(403,"승인 상태를 확인할 수 없습니다. 최고관리자에게 문의하세요.");
  if (await maintenance() && account.role !== "super_admin") throw new ApiError(503, "시스템 점검 중입니다.");
  // IP / country policy (exempt accounts always pass). Checked after the password so that a
  // blocked network cannot probe which login IDs exist.
  {
    const net = clientNet(req);
    const { data: denial, error: netError } = await db.rpc("she_v24_network_denial", { p_account: account.id, p_ip: net.ip, p_country: net.country });
    if (netError) throw new ApiError(503, "접속 네트워크를 확인할 수 없습니다.");
    if (denial) {
      try { await db.rpc("she_v24_record_network_denial", { p_account: account.id, p_ip: net.ip, p_country: net.country, p_reason: denial, p_module: "login" }); } catch { /* record is best effort */ }
      throw new ApiError(403, NETWORK_DENIED);
    }
  }
  // Recheck credentials and approved status inside the account-row-locked transaction.
  // A confirmation is bound to the exact session observed by the previous login.
  const expected = body.replace_session_id;
  if (expected !== undefined && expected !== null && (typeof expected !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(expected)))
    throw new ApiError(400, "중복 접속 확인 정보가 올바르지 않습니다.");
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const {data: issued,error: sessionError}=await db.rpc("she_v24_issue_single_session",{
    p_account_id:account.id,p_verified_password_hash:account.pwd_hash,
    p_refresh_hash:await digest(token),p_expected_session:expected||null
  });
  if(sessionError)throw new ApiError(503,"로그인 세션 생성 실패");
  if(issued?.status==="duplicate")return {duplicate_session:true,session_id:issued.session_id,message:"다른 기기에서 동일 계정을 사용 중입니다."};
  if(issued?.status==="forbidden")throw new ApiError(401,"아이디·비밀번호 또는 계정 상태를 확인하세요.");
  if(issued?.status==="maintenance")throw new ApiError(503,"시스템 점검 중입니다.");
  if(issued?.status!=="issued")throw new ApiError(503,"로그인 세션 생성 실패");
  if(issued.replaced_topic)await sendSessionSignal(issued.replaced_topic,"session_revoked",{kind:"session_revoked"});
  return {token,expires_at:issued.expires_at,session_id:issued.session_id,last_activity_at:issued.last_activity_at,account:{...issued.account,maintenance:await maintenance()}};
}
// Existing super-administrator passwords stay valid until voluntarily changed.
// No existing account is reset or locked during rollout.
function strongSuperPassword(password: string, loginId: string) {
  const points=[...password];
  const lower=password.normalize("NFKC").toLowerCase();
  const id=loginId.normalize("NFKC").toLowerCase();
  if(points.length<15 || points.length>128) return false;
  if(lower.trim().length===0 || lower===id || (id.length>=4 && lower.includes(id))) return false;
  if(new Set(points).size<4) return false;
  if(/^(?:1234567890?|0123456789|password|qwerty|admin|letmein|han(yang)?)+$/i.test(lower.replace(/[^a-z0-9]/g,""))) return false;
  return true;
}

async function bootstrap(req: Request, body: Record<string, unknown>) {
  const secret = Deno.env.get("SHE_V24_BOOTSTRAP_SECRET") || "";
  const supplied = req.headers.get("x-she-bootstrap-secret") || "";
  // Require independent, high-entropy secret; never pass this from browser UI or commit it.
  if (secret.length < 48 || supplied.length !== secret.length) throw new ApiError(403, "초기 등록 허용 안 됨");
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ supplied.charCodeAt(i);
  if (diff) throw new ApiError(403, "초기 등록 허용 안 됨");
  const { loginId, password } = credentials(body);
  const displayName = requiredString(body.display_name, "성명", 100).trim();
  if (!displayName) throw new ApiError(400, "성명을 입력하세요.");
  const { data, error: selectError } = await db.from(TABLE).select("id").eq("role", "super_admin").limit(1);
  if (selectError) throw new ApiError(503, "초기 상태 확인 실패");
  if (data && data.length) throw new ApiError(409, "최고관리자 계정이 이미 있습니다.");
  if(!strongSuperPassword(password,loginId))throw new ApiError(400,"최고관리자 비밀번호는 추측하기 어려운 15~128자리로 설정하세요.");
  // she_v24_one_super partial unique index also guards concurrent bootstrap attempts.
  const { error } = await db.from(TABLE).insert({
    login_id: loginId, display_name: displayName, department: "",
    ...await newCredential(password), role: "super_admin", status: "approved",
    permissions: { safety: true, health: true, roster: true, education: true },
  });
  if (error) throw new ApiError(409, "초기 최고관리자 등록 실패");
  return { message: "최고관리자 계정 등록 완료. 초기 등록 비밀값을 즉시 폐기하세요." };
}
async function setMaintenance(req: Request, body: Record<string,unknown>) {
  const {account}=await requireAccount(req,true);
  if (typeof body.enabled !== "boolean")throw new ApiError(400,"점검 설정 형식 오류");
  const {data,error}=await db.rpc("she_v24_settings_maintenance",{p_actor:account.id,p_enabled:body.enabled});
  if(error||data?.code!==200)throw new ApiError(503,"서버 점검 설정 저장 실패");
  return {enabled:data.enabled,maintenance:data.enabled,revoked_count:data.revoked_count};
}
async function registrationStatus(req: Request) {
  await requireAccount(req,true);
  const { data, error } = await db.from("she_v24_signup_config")
    .select("enabled_until").eq("id","main").maybeSingle();
  if (error) throw new ApiError(503, "회원가입 접수 설정을 확인할 수 없습니다.");
  const expiresAt = data?.enabled_until || null;
  return { enabled: !!expiresAt && Date.parse(expiresAt)>Date.now(), expires_at: expiresAt };
}
async function setRegistration(req: Request, body: Record<string, unknown>) {
  const { account }=await requireAccount(req,true);
  if(typeof body.enabled !== "boolean")throw new ApiError(400,"회원가입 설정 형식 오류");
  // Automatically expires after 2 hours even if the admin closes their browser.
  const enabled_until=body.enabled ? new Date(Date.now()+2*3600_000).toISOString() : null;
  const {error}=await db.from("she_v24_signup_config")
    .update({enabled_until,changed_by:account.id,updated_at:new Date().toISOString()}).eq("id","main");
  if(error)throw new ApiError(503,"회원가입 접수 설정 변경 실패");
  return {enabled:body.enabled,expires_at:enabled_until};
}
async function updateUser(actorId: string, body: Record<string, unknown>) {
  const accountId = requiredString(body.account_id, "계정", 64);
  if (!/^[a-f0-9-]{36}$/i.test(accountId)) throw new ApiError(400, "계정 식별자 오류");
  const role = body.role, status = body.status, permissions = body.permissions;
  if (!["worker", "admin", "viewer_admin"].includes(String(role)) ||
      !["pending", "approved", "blocked", "rejected"].includes(String(status)))
    throw new ApiError(400, "역할 또는 승인 상태 오류");
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions) ||
      MODULES.some(key => typeof (permissions as Record<string, unknown>)[key] !== "boolean" ||
        typeof (permissions as Record<string, unknown>)[key+"_write"] !== "boolean"))
    throw new ApiError(400, "열람/수정 권한 형식 오류. 권한 관리 화면을 새로고침하세요.");
  const requested = permissions as Record<string, boolean>;
  if (MODULES.some(key => requested[key+"_write"] && !requested[key]))
    throw new ApiError(400, "수정 권한을 부여하려면 열람 권한이 필요합니다.");
  if (role !== "admin" && MODULES.some(key => requested[key+"_write"]))
    throw new ApiError(400, "수정 권한은 관리자 역할에만 부여할 수 있습니다.");
  const normalized = Object.fromEntries(MODULES.flatMap(key =>
    [[key,requested[key]],[key+"_write",requested[key+"_write"]]]));
  const {data,error}=await db.rpc("she_v24_set_user_audited",{p_actor:actorId,p_target:accountId,p_role:role,p_status:status,p_permissions:normalized});
  if(error)throw new ApiError(503,"계정 권한 변경 실패");
  if(data?.code===403)throw new ApiError(403,"변경할 수 없는 계정입니다.");
  if(data?.code===400)throw new ApiError(400,"역할 또는 권한 형식 오류");
  if(data?.code!==200)throw new ApiError(503,"계정 권한 변경 실패");
  // The write RPC has committed. Verify the effective row, not a browser-side draft.
  let confirmed=null;
  try {
    const {data:row,error:verifyError}=await db.from(TABLE)
      .select("id,login_id,display_name,department,role,status,permissions,locked_until,updated_at")
      .eq("id",accountId).maybeSingle();
    if(!verifyError&&row)confirmed=row;
  }catch{/* The committed result is not reported as a failed write. */}
  await notifyPermissionChanged(accountId);
  const verified=!!confirmed&&confirmed.role===role&&confirmed.status===status&&
    Object.entries(normalized).every(([key,value])=>confirmed.permissions?.[key]===value);
  return { message: verified ? "계정 권한 변경 및 서버 확인 완료" : "저장 요청은 완료됐으나 최신 상태 확인이 필요합니다. 회원 목록을 새로고침하세요.",
    verified, account:confirmed ? {...publicAccount(confirmed),locked_until:confirmed.locked_until,updated_at:confirmed.updated_at}:null,
    server_now:new Date().toISOString() };
}
async function deleteUser(req: Request, body: Record<string, unknown>) {
  // The opaque bearer session is freshly validated for super_admin privileges.
  const { account } = await requireAccount(req, true);
  const accountId = requiredString(body.account_id, "삭제 계정", 64);
  const expectedLoginId = requiredString(body.expected_login_id, "확인 아이디", 32);
  if (!/^[a-f0-9-]{36}$/i.test(accountId) ||
      !LOGIN_ID.test(expectedLoginId) || accountId === account.id)
    throw new ApiError(400, "삭제 계정 또는 확인 아이디가 올바르지 않습니다.");

  // Atomic server-only procedure verifies both role and target ID again,
  // permanently deletes the account, cascades its sessions, and records
  // a minimal audit entry. No client-provided role or status is trusted.
  const { data, error } = await db.rpc("she_v24_delete_account", {
    p_actor_id: account.id,
    p_target_id: accountId,
    p_expected_login_id: expectedLoginId,
  });
  if (error) throw new ApiError(503, "계정 삭제를 처리할 수 없습니다.");
  if (data?.status === "forbidden") throw new ApiError(403, "최고관리자 계정만 삭제를 실행할 수 있습니다.");
  if (data?.status === "not_found") throw new ApiError(409, "계정이 없거나 아이디가 변경되었습니다. 회원 목록을 새로고침하세요.");
  if (data?.status !== "deleted") throw new ApiError(400, "삭제 요청이 올바르지 않습니다.");
  return { message: "계정이 삭제되고 기존 로그인 세션이 종료되었습니다.", login_id: data.login_id };
}
// Report only observed use of application-owned export paths. A browser signal
// is not cryptographic proof of device identity; never issue a permanent ban.
async function mobileExportAttempt(req: Request, body: Record<string, unknown>) {
  const { account, session } = await requireAccount(req);
  const key = requiredString(body.export_key, "다운로드 기능", 48);
  const ua = req.headers.get("User-Agent") || "";
  const chMobile = req.headers.get("sec-ch-ua-mobile") === "?1";
  const looksMobile = /Android|iPhone|iPad|iPod|Mobile|Tablet|Windows Phone/i.test(ua) || chMobile;
  // Window resizing, desktop responsive mode and touch-enabled PCs must not
  // suspend a legitimate user's account.
  if (!looksMobile) return { status:"desktop_ignored", enforced:false };
  const {data,error}=await db.rpc("she_v24_report_mobile_export", {
    p_account_id:account.id, p_session_id:session.id, p_export_key:key
  });
  if(error)throw new ApiError(503,"모바일 다운로드 보호 기록에 실패했습니다.");
  if(!data || !["session_revoked","locked"].includes(data.status))
    throw new ApiError(409,"모바일 다운로드 보호 상태를 확인할 수 없습니다.");
  console.warn("SHE_V24_MOBILE_EXPORT_GUARD",JSON.stringify({
    event:"mobile_spreadsheet_export_attempt",
    account_id:account.id,export_key:key,attempts:data.count,
    result:data.status
  }));
  return {status:data.status,enforced:true,count:data.count,
    locked_until:data.locked_until||null};
}
// Developer-tools shortcut report. The account and session come only from the verified
// bearer token, never from the request body, so nobody can report (and block) someone else.
// The database decides: exempt account, policy off, record only, or block + revoke all sessions.
const DEVTOOLS_SIGNALS = new Set(["f12","ctrl_shift_i","ctrl_shift_j","ctrl_shift_c","ctrl_u",
  "cmd_opt_i","cmd_opt_j","cmd_opt_c","cmd_opt_u","cmd_shift_c","ctrl_u_editable","webdriver"]);
const DEVTOOLS_HIGH = new Set(["f12","ctrl_shift_i","ctrl_shift_j","ctrl_shift_c","ctrl_u","cmd_opt_i","cmd_opt_j","cmd_opt_c","cmd_opt_u","cmd_shift_c"]);
async function devtoolsSignal(req: Request, body: Record<string, unknown>) {
  const { account, session } = await requireAccount(req);
  const signal = String(body.signal || "");
  if (!DEVTOOLS_SIGNALS.has(signal)) throw new ApiError(400, "보안 이벤트 형식 오류");
  const module = typeof body.module === "string" && /^[a-z0-9_.-]{1,60}$/.test(body.module) ? body.module : null;
  const net = clientNet(req);
  // Topics are read before the sessions are revoked, so every open tab of the account hears it.
  let topics: string[] = [];
  try {
    const { data } = await db.rpc("she_v24_sync_targets", { p_areas: [], p_account: account.id });
    if (Array.isArray(data)) topics = data.slice(0, 10).map((t: { topic: string }) => t.topic);
  } catch { /* the revoke is still enforced on the next request */ }
  const { data, error } = await db.rpc("she_v24_report_devtools", {
    p_account: account.id, p_session: session.id, p_signal: signal,
    p_confidence: DEVTOOLS_HIGH.has(signal) ? "high" : "low", p_module: module, p_ip: net.ip, p_country: net.country,
  });
  if (error || !data) throw new ApiError(503, "보안 이벤트 기록 실패");
  if (data.status === "blocked") {
    await Promise.all(topics.map(t => sendSessionSignal(t, "session_revoked", { kind: "session_revoked", reason: "security_block" })));
    console.warn("SHE_V24_DEVTOOLS_BLOCK", JSON.stringify({ account_id: account.id, signal, module, sessions_revoked: data.sessions_revoked }));
  }
  return { status: data.status };
}
async function changePassword(req: Request, body: Record<string, unknown>) {
  const { account } = await requireAccount(req);
  // A stolen session cannot request unlimited PBKDF2 password guesses.
  // The 30-per-5-minute ceiling applies only to changing a password.
  const { data: permitted, error: limitError } = await db.rpc("she_v24_allow_password_change", {
    p_account_id: account.id,
  });
  if (limitError) throw new ApiError(503, "비밀번호 변경 보호 기능을 확인할 수 없습니다.");
  if (permitted !== true) throw new ApiError(429, "비밀번호 변경 요청이 많습니다. 잠시 후 다시 시도하세요.");
  const oldPassword = requiredString(body.old_password, "현재 비밀번호", 256);
  const newPassword = requiredString(body.new_password, "새 비밀번호", 256);
  if ([...newPassword].length < 6 || [...newPassword].length > 128)
    throw new ApiError(400, "새 비밀번호는 6~128자리여야 합니다.");
  if(account.role==="super_admin" && !strongSuperPassword(newPassword,String(account.login_id)))
    throw new ApiError(400,"최고관리자 비밀번호는 아이디를 포함하지 않는 추측하기 어려운 15~128자리로 설정하세요.");
  const { data: existing, error } = await db.from(TABLE)
    .select("pwd_salt,pwd_hash,pwd_iterations").eq("id", account.id).single();
  if (error || !existing || !equalHex(
    await pbkdf2(oldPassword, existing.pwd_salt, existing.pwd_iterations), existing.pwd_hash
  )) throw new ApiError(401, "현재 비밀번호가 일치하지 않습니다.");
  const { error: updateError } = await db.from(TABLE).update({
    ...await newCredential(newPassword), updated_at: new Date().toISOString(),
  }).eq("id", account.id);
  if (updateError) throw new ApiError(503, "비밀번호 변경 실패");
  const { error: revokeError } = await db.from(SESSIONS)
    .update({ revoked_at: new Date().toISOString() }).eq("account_id", account.id).is("revoked_at", null);
  if (revokeError) throw new ApiError(503, "기존 세션 해제 실패. 관리자에게 문의하세요.");
  return { message: "비밀번호가 변경되었습니다. 다시 로그인하세요." };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, {
    status: req.headers.get("Origin") === ALLOWED_ORIGIN ? 204 : 403, headers: headers(req),
  });
  if (req.method !== "POST") return reply(req, 405, { error: "POST 요청만 허용됩니다." });
  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return reply(req, 403, { error: "허용되지 않은 출처입니다." });
  try {
    const lengthHint = req.headers.get("Content-Length");
    if (lengthHint && /^\d+$/.test(lengthHint) && Number(lengthHint) > 8192)
      throw new ApiError(413, "요청 크기 초과");
    if(req.body===null)throw new ApiError(400,"JSON 형식 오류");
    const raw = await readBoundedAuth(req,8192);
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "요청 형식 오류");
    let result: Record<string, unknown>;
    switch (body.action) {
      case "register": result = await register(body); break;
      case "login": result = await login(req, body); break;
      case "bootstrap": result = await bootstrap(req, body); break;
      case "me": {
        const { account, session, maintenanceActive } = await requireAccount(req);
        // Optional piggyback: a presence write failure must not break existing me checks.
        const age=body.activity_age_ms;
        let presence_ok=false;
        // Optional: the same policy answer as the devtools_policy action, saving the page a second call.
        const policy=body.devtools_policy===true?db.rpc("she_v24_devtools_policy",{p_account:account.id}).then(r=>r,()=>null):null;
        if(typeof age==="number" && Number.isInteger(age) && age>=0 && age<3600000){
          try{
            const {data,error}=await db.rpc("she_v24_touch_presence",{p_session_id:session.id,p_activity_age_ms:age});
            presence_ok=!error&&!!data;
          }catch{/* independent presence signal; preserve verified auth response */}
        }
        result = { account: {...publicAccount(account),maintenance:maintenanceActive}, session_id:session.id,last_activity_at:session.last_activity_at,presence_ok };
        if(policy){
          const p=(await policy)?.data;
          if(p)result.devtools_policy={enabled:p.enabled===true,action:p.action,exempt:p.exempt===true};
        }
        break;
      }
      case "realtime_probe": {
        const nonce=body.nonce;
        if(typeof nonce!=="string"||!/^[a-f0-9]{32}$/.test(nonce))throw new ApiError(400,"실시간 확인 정보 오류");
        const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
        if(!match)throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const hash=await digest(match[1]);
        if(deniedHash(hash))throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const {data,error}=await db.rpc("she_v24_realtime_probe",{p_hash:hash});
        if(error)throw new ApiError(503,"실시간 연결 확인 실패");
        result={ok:typeof data==="string"&&await sendSessionSignal(data,"session_probe",{nonce})};
        break;
      }
      case "realtime_sync_watch": {
        const nonce=body.nonce,scope=body.scope;
        if(typeof nonce!=="string"||!/^[a-f0-9]{32}$/.test(nonce)||typeof scope!=="string"||!["safety","roster","education","health_followup"].includes(scope))throw new ApiError(400,"동기화 확인 정보 오류");
        const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
        if(!match)throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const hash=await digest(match[1]);
        if(deniedHash(hash))throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const {data:allowed,error:limitError}=await db.rpc("she_v24_realtime_probe",{p_hash:hash});
        if(limitError||typeof allowed!=="string"){result={ok:false};break;}
        const {data,error}=await db.rpc("she_v24_sync_watch",{p_hash:hash,p_scope:scope});
        if(error){result={ok:false};break;}
        result={ok:typeof data==="string"&&await sendScopedSyncProbe(data,nonce)};
        break;
      }
      case "session_check": {
        // Read-only fast session check: a single database RPC, no presence write or password KDF.
        const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
        if(!match)throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const hash=await digest(match[1]);
        if(deniedHash(hash))throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        const net=clientNet(req);
        const {data,error}=await db.rpc("she_v24_gateway_auth_net",{p_hash:hash,p_ip:net.ip,p_country:net.country});
        if(error)throw new ApiError(503,"세션 확인 실패");
        if(data?.code===401){if(data.cacheable===true)cacheBadHash(hash);throw new ApiError(401,"로그인 세션이 만료되었습니다.");}
        if(data?.code===403&&data.network===true)throw new ApiError(403,NETWORK_DENIED);
        if(data?.code===403)throw new ApiError(403,"승인된 계정이 아닙니다.");
        if(data?.code===503)throw new ApiError(503,"시스템 점검 중입니다.");
        if(data?.code!==200)throw new ApiError(503,"세션 확인 실패");
        result={ok:true};break;
      }
      case "presence": {
        const {session}=await requireAccount(req);
        const age=body.activity_age_ms;
        if(typeof age!=="number" || !Number.isInteger(age) || age<0 || age>=3600000)
          throw new ApiError(400,"활동시간 형식 오류");
        const {data,error}=await db.rpc("she_v24_touch_presence",{p_session_id:session.id,p_activity_age_ms:age});
        if(error)throw new ApiError(503,"접속 상태 확인 실패");
        if(!data)throw new ApiError(401,"로그인 세션이 만료되었습니다.");
        result={ok:true};break;
      }
      case "presence_users": {
        await requireAccount(req,true);
        if(body.include_last_access===true){
          const {data,error}=await db.rpc("she_v24_admin_access_snapshot");
          if(error)throw new ApiError(503,"최근 접속 상태 확인 실패");
          const rows=data||[];
          result={connected:rows.filter((r:{online:boolean})=>r.online===true).map((r:{account_id:string})=>r.account_id),access:rows.map((r:{account_id:string,display_name:string,department:string,online:boolean,last_access_at:string|null})=>({account_id:r.account_id,display_name:r.display_name,department:r.department,online:r.online===true,last_access_at:r.last_access_at}))};break;
        }
        const {data,error}=await db.rpc("she_v24_connected_accounts");
        if(error)throw new ApiError(503,"접속 상태 확인 실패");
        result={connected:(data||[]).map((r:{account_id:string})=>r.account_id)};break;
      }
      case "logout": {
        const { session } = await requireAccount(req);
        const { error } = await db.from(SESSIONS).update({ revoked_at: new Date().toISOString() })
          .eq("id", session.id);
        if (error) throw new ApiError(503, "로그아웃 처리 실패");
        result = { message: "로그아웃 완료" }; break;
      }
      case "users": {
        await requireAccount(req, true);
        const { data, error } = await db.from(TABLE)
          .select("id,login_id,display_name,department,job_rank,role,status,permissions,created_at,locked_until")
          .order("created_at", { ascending: false }).limit(500);
        if (error) throw new ApiError(503, "회원 목록 확인 실패");
        result = { users: data, server_now:new Date().toISOString() }; break;
      }
      case "settings_profile_edit": {
        const {account}=await requireAccount(req,true);
        const target=requiredString(body.account_id,"계정",64);
        if(!/^[a-f0-9-]{36}$/i.test(target))throw new ApiError(400,"계정 식별자 오류");
        const department=requiredString(body.department,"부서",100).trim();
        const rank=body.job_rank;
        if(!["선임","책임","수석"].includes(String(rank))||typeof body.expected_department!=="string"||typeof body.expected_rank!=="string"||body.expected_department.length>1000||body.expected_rank.length>10)throw new ApiError(400,"직급 또는 기존 정보 확인 필요");
        const {data,error}=await db.rpc("she_v24_settings_profile_edit",{p_actor:account.id,p_target:target,p_department:department,p_rank:rank,p_expected_department:body.expected_department,p_expected_rank:body.expected_rank});
        if(error)throw new ApiError(503,"부서 및 직급 저장 실패");
        if(data?.code!==200)throw new ApiError(data?.code===409?409:data?.code===403?403:400,"계정 정보가 변경되었거나 입력값이 올바르지 않습니다. 새로고침 후 확인하세요.");
        await notifyPermissionChanged(target);
        result={verified:true};break;
      }
      case "settings_approve": {
        const {account}=await requireAccount(req,true);
        const target=requiredString(body.account_id,"계정",64);
        if(!/^[a-f0-9-]{36}$/i.test(target))throw new ApiError(400,"계정 식별자 오류");
        const status=body.status;
        if(status!=="approved"&&status!=="rejected")throw new ApiError(400,"승인 상태 오류");
        const department=status==="approved"?requiredString(body.department,"부서",100).trim():null;
        const rank=status==="approved"?body.job_rank:null;
        if(status==="approved"&&!["선임","책임","수석"].includes(String(rank)))throw new ApiError(400,"직급을 선택하세요.");
        const {data,error}=await db.rpc("she_v24_settings_approve",{p_actor:account.id,p_target:target,p_department:department,p_rank:rank,p_status:status});
        if(error)throw new ApiError(503,"가입 승인 저장 실패");
        if(data?.code!==200)throw new ApiError(data?.code===409?409:data?.code===403?403:400,"가입 요청 상태 또는 입력값을 확인하세요.");
        await notifyPermissionChanged(target);
        result={verified:true,status};break;
      }
      case "set_user": {
        const {account}=await requireAccount(req,true);
        result = await updateUser(String(account.id),body); break;
      }
      case "security_events": {
        await requireAccount(req,true);
        const {data,error}=await db.from("she_v24_security_events")
          .select("id,created_at,actor_id,target_id,event_type,severity,details").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(200);
        if(error)throw new ApiError(503,"보안 이력 조회 실패");
        result={events:data||[]};break;
      }
      case "devtools_policy": {
        const {account}=await requireAccount(req);
        const {data,error}=await db.rpc("she_v24_devtools_policy",{p_account:account.id});
        if(error||!data)throw new ApiError(503,"보안 정책 확인 실패");
        result={enabled:data.enabled===true,action:data.action,exempt:data.exempt===true};break;
      }
      case "devtools_signal": result = await devtoolsSignal(req, body); break;
      case "security_overview": {
        await requireAccount(req,true);
        const {data,error}=await db.rpc("she_v24_security_overview");
        if(error||!data)throw new ApiError(503,"보안 관리 정보 조회 실패");
        result={...data,your_ip:clientNet(req).ip,your_country:clientNet(req).country};break;
      }
      case "security_review": {
        const {account}=await requireAccount(req,true);
        const id=body.incident_id,decision=body.decision;
        if(!Number.isSafeInteger(id)||(id as number)<1||!["restore","keep"].includes(String(decision)))throw new ApiError(400,"검토 요청 형식 오류");
        const {data,error}=await db.rpc("she_v24_security_review",{p_actor:account.id,p_incident:id,p_decision:decision});
        if(error||!data)throw new ApiError(503,"차단 검토 저장 실패");
        if(data.code===409)throw new ApiError(409,data.deleted?"삭제된 계정입니다.":"이미 처리됐거나 계정 상태가 바뀌었습니다. 새로고침하세요.");
        if(data.code!==200)throw new ApiError(data.code===403?403:data.code===404?404:400,"차단 검토를 처리할 수 없습니다.");
        await notifyPermissionChanged(String(data.account_id));
        result={verified:true};break;
      }
      case "set_security_policy": {
        const {account}=await requireAccount(req,true);
        const countries=body.allowed_countries;
        if(typeof body.devtools_guard!=="boolean"||typeof body.ip_guard!=="boolean"||!["block","record"].includes(String(body.devtools_action))||
          !Array.isArray(countries)||countries.length>50||countries.some(c=>typeof c!=="string"||!/^[A-Z]{2}$/.test(c)))throw new ApiError(400,"보안 정책 형식 오류");
        const {data,error}=await db.rpc("she_v24_set_security_policy",{p_actor:account.id,p_devtools_guard:body.devtools_guard,p_devtools_action:body.devtools_action,p_ip_guard:body.ip_guard,p_allowed_countries:countries,p_actor_country:clientNet(req).country});
        if(error||!data)throw new ApiError(503,"보안 정책 저장 실패");
        if(data.code===409)throw new ApiError(409,"현재 접속한 국가가 허용 목록에 없어 저장하지 않았습니다. (잠금 방지)");
        if(data.code!==200)throw new ApiError(data.code===403?403:400,"보안 정책을 저장할 수 없습니다.");
        result={verified:true};break;
      }
      case "ip_block_add": {
        const {account}=await requireAccount(req,true);
        const cidr=requiredString(body.cidr,"IP",50).trim(),reason=typeof body.reason==="string"?body.reason.trim().slice(0,100):"";
        const minutes=body.minutes===null||body.minutes===undefined?null:body.minutes;
        if(minutes!==null&&(!Number.isSafeInteger(minutes)||(minutes as number)<5||(minutes as number)>525600))throw new ApiError(400,"차단 기간 오류");
        const {data,error}=await db.rpc("she_v24_ip_block_add",{p_actor:account.id,p_cidr:cidr,p_reason:reason,p_minutes:minutes,p_actor_ip:clientNet(req).ip});
        if(error||!data)throw new ApiError(503,"IP 차단 저장 실패");
        if(data.reason==="too_broad")throw new ApiError(400,"대역이 너무 넓습니다. (IPv4 /16, IPv6 /32 이하만 허용)");
        if(data.reason==="self_ip")throw new ApiError(409,"현재 접속한 IP가 포함되어 저장하지 않았습니다. (잠금 방지)");
        if(data.reason==="limit")throw new ApiError(409,"차단 목록이 500건을 넘을 수 없습니다.");
        if(data.code!==200)throw new ApiError(data.code===403?403:400,"IP 형식을 확인하세요. 예: 203.0.113.7 또는 203.0.113.0/24");
        result={verified:true,id:data.id};break;
      }
      case "ip_block_remove": {
        const {account}=await requireAccount(req,true);
        if(!Number.isSafeInteger(body.id)||(body.id as number)<1)throw new ApiError(400,"차단 항목 오류");
        const {data,error}=await db.rpc("she_v24_ip_block_remove",{p_actor:account.id,p_id:body.id});
        if(error||!data)throw new ApiError(503,"IP 차단 해제 실패");
        if(data.code!==200)throw new ApiError(data.code===403?403:404,"이미 해제된 항목입니다.");
        result={verified:true};break;
      }
      case "delete_user": result = await deleteUser(req, body); break;
      case "set_maintenance": result = await setMaintenance(req, body); break;
      case "registration_status": result = await registrationStatus(req); break;
      case "set_registration": result = await setRegistration(req, body); break;
      case "change_password": result = await changePassword(req, body); break;
      case "mobile_export_attempt": result = await mobileExportAttempt(req, body); break;
      default: throw new ApiError(400, "지원하지 않는 요청입니다.");
    }
    return reply(req, 200, result);
  } catch (err) {
    if (err instanceof ApiError) return reply(req, err.status, { error: err.message });
    if (err instanceof SyntaxError) return reply(req, 400, { error: "JSON 형식 오류" });
    console.error("V24 auth internal error", err instanceof Error ? err.name : "unknown");
    return reply(req, 500, { error: "서버 인증 오류" });
  }
});

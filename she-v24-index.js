/* HANYANG SHE V24 compatibility bridge.
 * Preserves existing V23-designed index.html and module pages.
 * All authentication/data operations are validated by V24 Edge Functions.
 * No legacy email auth, browser master PIN, or direct PostgREST data calls.
 * TEST ONLY. Do not publish until full regression tests are complete.
 */
(()=>{
"use strict";
if(window.SHESEC) return;
const ENDPOINT="https://ahmqthuympannqsrszvv.supabase.co/functions/v1/";
const STORAGE_KEY="she_v24_opaque_session_test";
const LEGACY_KEYS=["hy_super_admin_verified_v15","hy_admin_verified_session_v15",
  "hy_logged_user_session_v15","hy_health_manager_verified"];
const MODULES=["safety","health","roster","education"];
let token=sessionStorage.getItem(STORAGE_KEY)||null;
let profile=null,verifiedAt=0,ongoing=null,notifiedToken=null;
const versions=new Map(),fullRows=new Map();
// Read caches exist only in this browser tab's memory, never in persistent storage.
const pendingRows=new Map(),pendingBatches=new Map();
let sessionEpoch=0,authorizationEpoch=0,educationRosterCache=null,educationRosterPending=null;
// Presence is current state only. The opaque bearer stays in sessionStorage.
const IDLE_MS=3600000, BEAT_MS=60000, SESSION_CHECK_MS=15000, SESSION_CHECK_HIDDEN_MS=120000, IDLE_PREFIX="she_v24_idle_test:";
let sessionCheckTimer=null,sessionCheckPending=false,lastSessionCheck=0,serverEnded=false;
const REALTIME_KEY="sb_publishable_K7UKB4Kn2wiijlqPBXZL0Q_NOt3frvV",REALTIME_URL="wss://ahmqthuympannqsrszvv.supabase.co/realtime/v1/websocket";
const REALTIME_CHECK_MS=60000,ROUTINE_CHECK_MS=300000,HIDDEN_BEAT_MS=180000;
// A visible screen nobody has touched for a while checks in every 2 minutes instead of every
// minute, only while the realtime channel is proven. The first input checks again at once.
const QUIET_AFTER_MS=180000,QUIET_MS=120000;
// The round trip server -> realtime -> this tab is proven once and trusted for 10 minutes for the
// same login in the same tab. Every page still joins the private channel, and the server refuses
// that join for an ended session. Any channel failure drops the proof, so the next join is probed.
const RT_PROOF_KEY="she_v24_rt_proof",RT_PROOF_MS=600000;
function realtimeProofs(){
  try{const v=JSON.parse(sessionStorage.getItem(RT_PROOF_KEY)||"null");if(token&&v&&v.t===token.slice(-16)&&v.at&&typeof v.at==="object")return v.at;}catch{}
  return {};
}
function realtimeProven(name){const age=Date.now()-Number(realtimeProofs()[name]||NaN);return age>=0&&age<RT_PROOF_MS;}
function recordRealtimeProof(name){if(token)writeTab(RT_PROOF_KEY,JSON.stringify({t:token.slice(-16),at:{...realtimeProofs(),[name]:Date.now()}}));}
function dropRealtimeProof(name){
  try{
    if(!name){sessionStorage.removeItem(RT_PROOF_KEY);return;}
    const at={...realtimeProofs()};delete at[name];
    if(token)writeTab(RT_PROOF_KEY,JSON.stringify({t:token.slice(-16),at}));
  }catch{}
}
let rtSyncProof=false,rtSyncTimer=null,rtSyncDeadline=null,permissionHintTimer=null,rtEverProved=false;
const syncKeys=new Set();
const syncScope=(()=>{const path=location.pathname.split("/").pop();
  return path==="roster.html"?"roster":path==="dashboard.html"?"education":path==="health_followup.html"?"health_followup":(path==="risk.html"||(path==="index.html"&&new URLSearchParams(location.search).get("view")==="risk"))?"safety":null;
})();
const scopeKeys={roster:["roster","roster_flags"],education:["education_schedule","education_roster"],health_followup:["health_list","health_candidates"],safety:["safety"]};
function flushSyncKeys(){
  clearTimeout(rtSyncTimer);rtSyncTimer=null;
  if(document.hidden||!token||!syncKeys.size||ending||forcedEnd)return;
  const keys=[...syncKeys];syncKeys.clear();
  document.dispatchEvent(new CustomEvent("she:sync-change",{detail:{keys}}));
}
function queueSyncKeys(keys){
  const allowed=scopeKeys[syncScope]||[];
  for(const key of Array.isArray(keys)?keys:[])if(allowed.includes(key))syncKeys.add(key);
  if(!rtSyncTimer&&syncKeys.size&&!document.hidden)rtSyncTimer=setTimeout(flushSyncKeys,syncScope==='roster'?300:700);
}
function queuePermissionHint(){
  inFlightReads.clear();
  clearTimeout(permissionHintTimer);
  permissionHintTimer=setTimeout(()=>{
    permissionHintTimer=null;
    if(token&&!ending&&!forcedEnd)document.dispatchEvent(new Event("she:permission-hint"));
  },150);
}
let rtSocket=null,rtRetry=null,rtHeartbeat=null,rtDeadline=null,rtAwaiting=null,rtProof=false,rtStarting=false,rtFailures=0,rtSequence=0,rtSuspended=false,rtHintPending=false;
const IDLE_SESSION_KEY=IDLE_PREFIX+"session", IDLE_ACTIVITY_KEY=IDLE_PREFIX+"activity";
let sessionId=null,lastActivity=0,lastPersist=0,lastBeat=0,beatTimer=null,deadlineTimer=null,beatPending=false,ending=false,forcedEnd=false,busyWrites=0;
const readLocal=k=>{try{return localStorage.getItem(k);}catch{return null;}};
const writeLocal=(k,v)=>{try{localStorage.setItem(k,String(v));}catch{}};
const readTab=k=>{try{return sessionStorage.getItem(k);}catch{return null;}};
const writeTab=(k,v)=>{try{sessionStorage.setItem(k,String(v));}catch{}};
function activityKey(){return sessionId?IDLE_PREFIX+"activity:"+sessionId:null;}
function beatKey(){return sessionId?IDLE_PREFIX+"beat:"+sessionId:null;}
function sessionCheckKey(){return sessionId?IDLE_PREFIX+"check:"+sessionId:null;}
function recordSessionCheck(){lastSessionCheck=Date.now();const k=sessionCheckKey();if(k)writeLocal(k,lastSessionCheck);}
function latestSessionCheck(){const n=Number(readLocal(sessionCheckKey()));return Math.max(lastSessionCheck,n>0&&n<=Date.now()?n:0);}
// A hidden tab cannot act without the user, and becoming visible runs an immediate check.
function quietScreen(){return rtProof&&Date.now()-latestActivity()>=QUIET_AFTER_MS;}
function sessionCheckPeriod(){return document.hidden?SESSION_CHECK_HIDDEN_MS:quietScreen()?QUIET_MS:rtProof?REALTIME_CHECK_MS:SESSION_CHECK_MS;}
function latestActivity(){
  const key=activityKey(), now=Date.now();
  const shared=key?Number(readLocal(key)):0;
  if(shared>0&&shared<=now)lastActivity=Math.max(lastActivity,shared);
  return lastActivity;
}
function persistActivity(){
  writeTab(IDLE_ACTIVITY_KEY,lastActivity);
  const key=activityKey();if(key&&Number(readLocal(key))<lastActivity)writeLocal(key,lastActivity);
  lastPersist=lastActivity;
}
// The main screen keeps its newest-notice answer for a minute (ehs-home-dashboard.js).
function dropHomeNotice(){try{sessionStorage.removeItem("ehs_home_notice_v1");}catch{}}
let announcementPending=null,announcementBanner=null,announcementSeen=new Set();
function clearAnnouncement(){announcementPending=null;announcementSeen.clear();announcementBanner?.remove();announcementBanner=null;}
function showAnnouncement(){
 if(!announcementPending||document.hidden||!document.body||!token||ending||forcedEnd||profile?.status!=="approved")return;
 const id=announcementPending;announcementPending=null;if(announcementSeen.has(id))return;
 announcementSeen.add(id);if(announcementSeen.size>64)announcementSeen.delete(announcementSeen.values().next().value);
 announcementBanner?.remove();
 const box=document.createElement("section");box.setAttribute("role","status");box.setAttribute("aria-live","polite");
 Object.assign(box.style,{position:"fixed",bottom:"max(16px, env(safe-area-inset-bottom))",right:"12px",left:"auto",width:"min(360px, calc(100vw - 24px))",padding:"16px",border:"1px solid #b6cce7",borderRadius:"14px",background:"#fff",color:"#16286e",boxShadow:"0 6px 24px #16286e33",zIndex:"2147483000",fontFamily:"inherit",fontSize:"14px",boxSizing:"border-box"});
 const title=document.createElement("strong");title.textContent="새 공지사항이 등록되었습니다.";title.style.display="block";
 const desc=document.createElement("p");desc.textContent="커뮤니티 공지사항에서 확인하세요.";desc.style.margin="8px 0 12px";
 const link=document.createElement("a");link.textContent="공지사항 보기";link.href="community.html?board=announcements&v=20261207-announcements";Object.assign(link.style,{color:"#0755c8",fontWeight:"700",marginRight:"18px",textDecoration:"underline"});
 const close=document.createElement("button");close.type="button";close.textContent="닫기";Object.assign(close.style,{border:"1px solid #cbd5e1",background:"#fff",color:"#16286e",padding:"7px 12px",borderRadius:"8px"});close.onclick=()=>{box.remove();if(announcementBanner===box)announcementBanner=null;};
 box.append(title,desc,link,close);document.body.append(box);announcementBanner=box;
}
function queueAnnouncement(payload){
 if(payload?.kind!=="community_announcement"||typeof payload.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id)||announcementSeen.has(payload.id))return;
 announcementPending=payload.id;showAnnouncement();
}
function stopPresence(){
  clearAnnouncement();
  stopRealtime();rtSuspended=false;rtFailures=0;rtHintPending=false;rtEverProved=false;
  clearTimeout(deadlineTimer);clearTimeout(beatTimer);clearTimeout(sessionCheckTimer);
  sessionCheckTimer=null;sessionCheckPending=false;lastSessionCheck=0;serverEnded=false;
  deadlineTimer=beatTimer=null;beatPending=false;lastBeat=0;lastActivity=0;lastPersist=0;sessionId=null;ending=false;forcedEnd=false;
  try{sessionStorage.removeItem(IDLE_SESSION_KEY);sessionStorage.removeItem(IDLE_ACTIVITY_KEY);}catch{}
}
function protectWrite(fn){
  busyWrites++;
  return Promise.resolve().then(fn).finally(()=>{
    busyWrites=Math.max(0,busyWrites-1);
    if(!busyWrites&&token&&sessionId&&(forcedEnd||Date.now()-latestActivity()>=IDLE_MS))expireIdle();
  });
}
function coverEndedSession(waiting=false){
  if(!document.body)return;
  let shield=document.getElementById("sheIdleLock");
  if(!shield){
    shield=document.createElement("div");
    shield.id="sheIdleLock";shield.setAttribute("role","status");
    shield.style.cssText="position:fixed;inset:0;z-index:2147483647;background:#f1f5f9;display:grid;place-items:center;color:#16286e;font:700 16px sans-serif;";
    document.body.append(shield);
  }
  shield.replaceChildren();
  if(waiting)shield.textContent="접속이 종료되었습니다. 진행 중인 서버 요청을 정리하고 있습니다.";
  else{
    const link=document.createElement("a");link.href="./index.html?session_ended=1";link.textContent="로그인 세션이 종료되었습니다. 다시 로그인";
    shield.append(link);
  }
  for(const child of document.body.children)if(child!==shield)child.inert=true;
}
function expireIdle(){
  if(ending||!token)return;
  forcedEnd=true;
  if(busyWrites){if(serverEnded)coverEndedSession(true);clearTimeout(deadlineTimer);deadlineTimer=setTimeout(checkDeadline,1000);return;}
  ending=true;
  const expiredToken=token,key=activityKey();
  // No advance warning; native beforeunload protection remains for unsaved work.
  // A pending mutation is never aborted by this timer.
  if(key)writeLocal(key,0);
  if(!serverEnded)try{void fetch(ENDPOINT+"she-v24-auth",{method:"POST",
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+expiredToken},
    credentials:"omit",keepalive:true,body:JSON.stringify({action:"logout"})}).catch(()=>{});}catch{}
  reset();
  ending=true;
  // The server has already revoked the old token on a duplicate login; never send a second logout.
  coverEndedSession(false);
  location.replace(new URL("./index.html?session_ended=1",location.href).href);
}
function checkDeadline(){
  clearTimeout(deadlineTimer);deadlineTimer=null;
  if(!token||!sessionId||ending)return;
  if(forcedEnd||readLocal(activityKey())==="0"){expireIdle();return;}
  const remaining=IDLE_MS-(Date.now()-latestActivity());
  if(remaining<=0){expireIdle();return;}
  deadlineTimer=setTimeout(checkDeadline,remaining);
}
function beatPeriod(){return document.hidden?HIDDEN_BEAT_MS:quietScreen()?QUIET_MS:BEAT_MS;}
function scheduleBeat(delay=beatPeriod()){
  clearTimeout(beatTimer);beatTimer=null;
  if(token&&sessionId&&!ending)beatTimer=setTimeout(sendPresence,delay);
}
async function sendPresence(force=false){
  if(!token||!sessionId||ending||forcedEnd||beatPending)return;
  const now=Date.now(),age=now-latestActivity();
  if(age>=IDLE_MS){checkDeadline();return;}
  const shared=Number(readLocal(beatKey()))||0;
  const previous=Math.max(lastBeat,shared<=now?shared:0);
  if(!force&&now-previous<beatPeriod()){scheduleBeat(beatPeriod()-(now-previous));return;}
  const epoch=sessionEpoch;beatPending=true;
  try{
    await request("auth","presence",{activity_age_ms:Math.max(0,Math.floor(age))});
    if(epoch===sessionEpoch&&sessionId){lastBeat=Date.now();writeLocal(beatKey(),lastBeat);}
  }catch(e){
    // Transient network/maintenance errors must not clear data or restart modules.
    // Authentication expiry is handled by the shared request guard.
  }finally{
    if(epoch===sessionEpoch){beatPending=false;scheduleBeat();}
  }
}
// Real-time logout signals are only hints; the existing server check remains authoritative.
// A 60-second fallback is enabled ONLY after the live private channel receives our fresh server probe.
function scheduleSessionCheck(immediate=false){
  clearTimeout(sessionCheckTimer);sessionCheckTimer=null;
  if(!token||!sessionId||ending||forcedEnd||sessionCheckPending)return;
  const period=sessionCheckPeriod(),last=latestSessionCheck();
  const delay=immediate?0:Math.max(0,period-(Date.now()-last))+Math.floor(Math.random()*300);
  sessionCheckTimer=setTimeout(runSessionCheck,delay);
}
async function runSessionCheck(){
  sessionCheckTimer=null;
  if(!token||!sessionId||ending||forcedEnd||sessionCheckPending)return;
  if(Date.now()-latestSessionCheck()<sessionCheckPeriod()){scheduleSessionCheck();return;}
  // A presence beat already on the wire verifies the same session; look again when it is done.
  if(beatPending){sessionCheckTimer=setTimeout(runSessionCheck,1500);return;}
  const epoch=sessionEpoch,sid=sessionId;sessionCheckPending=true;
  const check=async()=>{
    if(epoch!==sessionEpoch||sid!==sessionId||!token||ending||forcedEnd||Date.now()-latestSessionCheck()<sessionCheckPeriod())return;
    try{await request("auth","session_check");}
    catch(e){if(epoch===sessionEpoch&&token&&e.status===403){serverEnded=true;forcedEnd=true;expireIdle();}}
  };
  try{
    // Web Locks prevent simultaneous duplicate checks across cloned same-session tabs.
    if(globalThis.navigator?.locks?.request){
      await navigator.locks.request("she-v24-session-check:"+sid,{ifAvailable:true},async lock=>{if(lock)await check();});
    }else await check();
  }catch{/* browser lock unavailable: next timer will retry */}
  finally{
    if(epoch===sessionEpoch){
      sessionCheckPending=false;
      // A failed check must not refresh the shared successful-check timestamp.
      lastSessionCheck=Date.now();scheduleSessionCheck();
    }
  }
}
function rtHex(bytes){return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");}
async function realtimeTopic(bearer){
  const enc=new TextEncoder();
  const hash=rtHex(await crypto.subtle.digest("SHA-256",enc.encode(bearer)));
  return "realtime:ehs-session-v1:"+rtHex(await crypto.subtle.digest("SHA-256",enc.encode("she-v24-rt-v1:"+hash)));
}
function stopRealtime(){
  rtSequence++;rtProof=false;rtSyncProof=false;rtStarting=false;rtAwaiting=null;
  clearTimeout(rtSyncTimer);clearTimeout(rtSyncDeadline);clearTimeout(permissionHintTimer);
  rtSyncTimer=rtSyncDeadline=permissionHintTimer=null;syncKeys.clear();
  clearTimeout(rtSettle);rtSettle=null;
  clearTimeout(rtRetry);clearTimeout(rtDeadline);clearInterval(rtHeartbeat);
  rtRetry=rtDeadline=rtHeartbeat=null;
  const old=rtSocket;rtSocket=null;
  if(old){old.onopen=old.onmessage=old.onclose=old.onerror=null;try{old.close();}catch{}}
}
function retryRealtime(){
  if(rtSuspended||!token||!sessionId||forcedEnd||ending)return;
  rtFailures=Math.min(rtFailures+1,6);
  clearTimeout(rtRetry);
  rtRetry=setTimeout(()=>{rtRetry=null;void startRealtime();},Math.min(120000,10000*2**(rtFailures-1))+Math.floor(Math.random()*1500));
}
async function checkRealtimeHint(epoch){
  if(epoch!==sessionEpoch||!token||forcedEnd||ending||rtHintPending)return;
  rtHintPending=true;
  try{await request("auth","session_check");}
  catch(e){if(epoch===sessionEpoch&&token&&e.status===403){serverEnded=true;forcedEnd=true;expireIdle();}}
  finally{if(epoch===sessionEpoch)rtHintPending=false;}
}
// The realtime channel (one socket plus one or two server calls) opens once the page has
// settled, so passing through a menu page does not open and drop a connection. "me" has just
// verified the session, and the 15-second session check runs until the channel is proven.
const RT_SETTLE_MS=1200;
let rtSettle=null;
function startRealtimeSoon(){
  if(rtSettle||rtSocket||rtStarting||rtRetry)return;
  rtSettle=setTimeout(()=>{rtSettle=null;void startRealtime();},RT_SETTLE_MS);
}
async function startRealtime(){
  if(rtSuspended||rtSocket||rtStarting||rtRetry||!token||!sessionId||forcedEnd||ending||typeof WebSocket!=="function"||!globalThis.crypto?.subtle)return;
  rtStarting=true;const serial=++rtSequence,epoch=sessionEpoch,bearer=token;
  const current=()=>serial===rtSequence&&epoch===sessionEpoch&&bearer===token&&!forcedEnd&&!ending&&!rtSuspended;
  let ws,topic,seq=1,joined=false,probeSeen=false,probeAccepted=false,nonce="",joinRef="1";
  let scopedTopic=null,scopeJoinRef=null,scopeNonce="",scopeSeen=false,scopeAccepted=false,scopeJoined=false;
  function failScope(){
    clearTimeout(rtSyncDeadline);rtSyncDeadline=null;rtSyncProof=false;
    const previousTopic=scopedTopic,previousRef=scopeJoinRef;
    dropRealtimeProof(syncScope);
    if(previousTopic&&scopeJoined){try{send("phx_leave",{},String(++seq),previousTopic);}catch{}}
    scopeJoined=false;scopeSeen=false;scopeAccepted=false;scopeNonce="";scopeJoinRef=null;scopedTopic=null;
    // A failed roster data subscription must recover even while the session
    // channel remains healthy. Old sockets cannot retry after a session change.
    if(syncScope==="roster"&&previousRef)setTimeout(()=>{if(current()&&rtProof&&!scopeJoinRef)joinScope();},10000+Math.floor(Math.random()*1500));
  }
  function proveScope(){
    if(!current()||!scopeJoined||!scopeSeen||!scopeAccepted||rtSyncProof)return;
    clearTimeout(rtSyncDeadline);rtSyncDeadline=null;rtSyncProof=true;
    // Reconcile once on initial/reconnected subscription to cover missed commits.
    queueSyncKeys(scopeKeys[syncScope]);
  }
  function joinScope(){
    if(!current()||!syncScope||scopeJoinRef)return;
    scopedTopic=topic+":"+syncScope;scopeJoinRef=String(++seq);
    rtSyncDeadline=setTimeout(failScope,12000);
    try{send("phx_join",{config:{broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[],private:true}},scopeJoinRef,scopedTopic);}catch{failScope();}
  }
  const fail=()=>{if(!current())return;dropRealtimeProof();stopRealtime();scheduleSessionCheck();retryRealtime();};
  function prove(){
    if(!current()||!joined||!probeAccepted||!probeSeen||rtProof)return;
    clearTimeout(rtDeadline);rtDeadline=null;rtProof=true;rtFailures=0;scheduleSessionCheck();if(rtEverProved)queuePermissionHint();rtEverProved=true;joinScope();
  }
  function send(event,payload,ref,channel=topic){
    if(!current()||!ws||ws.readyState!==1)throw Error("Socket disconnected");
    ws.send(JSON.stringify({topic:channel,event,payload,ref,join_ref:channel==="phoenix"?null:channel===scopedTopic?scopeJoinRef:joinRef}));
  }
  try{
    topic=await realtimeTopic(bearer);
    if(!current())return;
    ws=new WebSocket(REALTIME_URL+"?apikey="+encodeURIComponent(REALTIME_KEY)+"&vsn=1.0.0");
    rtSocket=ws;rtStarting=false;
    rtDeadline=setTimeout(fail,12000);
    ws.onopen=()=>{try{send("phx_join",{config:{broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[],private:true}},joinRef);}catch{fail();}};
    ws.onmessage=async event=>{
      if(!current()||typeof event.data!=="string")return;
      let msg;try{msg=JSON.parse(event.data);}catch{return;}
      if(msg.topic==="phoenix"&&msg.event==="phx_reply"&&msg.ref===rtAwaiting){rtAwaiting=null;return;}
      if(scopedTopic&&msg.topic===scopedTopic){
        if(msg.event==="phx_error"||msg.event==="phx_close"){failScope();return;}
        if(msg.event==="phx_reply"&&msg.ref===scopeJoinRef&&!scopeJoined){
          if(msg.payload?.status!=="ok"){failScope();return;}
          scopeJoined=true;
          // This session is already registered for the scope and the path was proven minutes ago.
          if(realtimeProven(syncScope)){scopeSeen=scopeAccepted=true;proveScope();return;}
          scopeNonce=rtHex(crypto.getRandomValues(new Uint8Array(16)));
          clearTimeout(rtSyncDeadline);rtSyncDeadline=setTimeout(failScope,12000);
          try{const ref=scopeJoinRef,nonceAtStart=scopeNonce;const result=await request("auth","realtime_sync_watch",{scope:syncScope,nonce:nonceAtStart});if(!current()||scopeJoinRef!==ref||scopeNonce!==nonceAtStart)return;scopeAccepted=result?.ok===true;if(!scopeAccepted){failScope();return;}proveScope();}catch{failScope();}
          return;
        }
        if(msg.event==="broadcast"&&scopeJoined){
          const p=msg.payload;
          if(p?.event==="sync_probe"&&scopeNonce&&p.payload?.nonce===scopeNonce){scopeSeen=true;recordRealtimeProof(syncScope);proveScope();}
          else if(p?.event==="data_committed"&&rtSyncProof)queueSyncKeys(p.payload?.keys);
        }
        return;
      }
      if(msg.topic!==topic)return;
      if(msg.event==="phx_error"||msg.event==="phx_close"){fail();return;}
      if(msg.event==="phx_reply"&&msg.ref===joinRef&&!joined){
        if(msg.payload?.status!=="ok"){fail();return;}
        joined=true;const proven=realtimeProven("session");if(!proven)nonce=rtHex(crypto.getRandomValues(new Uint8Array(16)));
        clearTimeout(rtDeadline);rtDeadline=setTimeout(fail,12000);
        rtHeartbeat=setInterval(()=>{
          if(!current())return;
          if(rtAwaiting!==null){fail();return;}
          try{rtAwaiting=String(++seq);send("heartbeat",{},rtAwaiting,"phoenix");}catch{fail();}
        },20000);
        if(proven){probeAccepted=probeSeen=true;prove();return;}
        try{const result=await request("auth","realtime_probe",{nonce});if(!current())return;probeAccepted=result?.ok===true;if(!probeAccepted){fail();return;}prove();}
        catch{fail();}
        return;
      }
      if(msg.event==="broadcast"&&joined){
        const p=msg.payload;
        if(p?.event==="session_probe"&&nonce&&p.payload?.nonce===nonce){probeSeen=true;recordRealtimeProof("session");prove();}
        else if(p?.event==="session_revoked"&&p.payload?.kind==="session_revoked")void checkRealtimeHint(epoch);
        else if(p?.event==="community_announcement"&&rtProof){dropHomeNotice();queueAnnouncement(p.payload);}
        else if(p?.event==="permission_changed"&&p.payload?.kind==="permission_changed"){queuePermissionHint();if(!rtSyncProof&&!scopeJoinRef)joinScope();}
      }
    };
    ws.onerror=fail;ws.onclose=fail;
  }catch{if(current())fail();}
  finally{if(serial===rtSequence)rtStarting=false;}
}
function startPresence(result,fresh=false){
  if(!token||typeof result.session_id!=="string")return; // compatible with pre-update API
  if(sessionId===result.session_id){checkDeadline();return;}
  const sid=result.session_id,now=Date.now(),serverTime=Date.parse(result.last_activity_at||"");
  const saved=readTab(IDLE_SESSION_KEY)===sid?Number(readTab(IDLE_ACTIVITY_KEY)):0;
  sessionId=sid;ending=false;writeTab(IDLE_SESSION_KEY,sid);
  const validSaved=saved>0&&saved<=now?saved:0;
  lastActivity=fresh?now:Math.max(validSaved,Number.isFinite(serverTime)?Math.min(now,serverTime):0);
  // Existing pre-rollout sessions are enrolled on first verified navigation.
  if(!lastActivity)lastActivity=now;
  latestActivity();
  if(!fresh&&readLocal(activityKey())==="0"){expireIdle();return;}
  persistActivity();
  checkDeadline();
  if(token&&sessionId){scheduleBeat(fresh?BEAT_MS:0);recordSessionCheck();scheduleSessionCheck();startRealtimeSoon();}
  // Remove only obsolete, non-secret timestamp keys; never retain activity history.
  try{for(let i=localStorage.length-1;i>=0;i--){
    const k=localStorage.key(i);
    if(k&&k.startsWith(IDLE_PREFIX)&&k!==activityKey()&&k!==beatKey()&&now-Number(localStorage.getItem(k))>9*3600000)localStorage.removeItem(k);
  }}catch{}
}
function onActivity(e){
  if(!e.isTrusted||!token||!sessionId||ending||forcedEnd)return;
  const now=Date.now();
  // Avoid synchronously reading storage for every mouse move.
  if(now-lastPersist<1000){lastActivity=Math.max(lastActivity,now);return;}
  const age=now-latestActivity(),wasQuiet=quietScreen();
  if(readLocal(activityKey())==="0"||age>=IDLE_MS){expireIdle();return;}
  lastActivity=now;
  persistActivity();
  // A late genuine input must reach the server before the previous idle deadline.
  if(age>=50*60000)void sendPresence(true);
  else if(wasQuiet){void sendPresence();scheduleSessionCheck();}
}
for(const name of ["pointerdown","pointermove","keydown","wheel","touchstart"]){
  document.addEventListener(name,onActivity,{capture:true,passive:true});
}
window.addEventListener("storage",e=>{
  if(!sessionId||e.key!==activityKey())return;
  if(e.newValue==="0"&&token){forcedEnd=true;expireIdle();return;}
  latestActivity();checkDeadline();
});
document.addEventListener("visibilitychange",()=>{if(token&&sessionId){if(!document.hidden){checkDeadline();void sendPresence();void startRealtime();flushSyncKeys();showAnnouncement();}scheduleSessionCheck(!document.hidden);}});
window.addEventListener("pagehide",()=>{rtSuspended=true;stopRealtime();});
window.addEventListener("pageshow",()=>{rtSuspended=false;if(token&&sessionId){checkDeadline();void sendPresence();scheduleSessionCheck(true);void startRealtime();}});

function clearLegacy(){
  for(const k of LEGACY_KEYS)sessionStorage.removeItem(k);
}
function setToken(next){
  if((next||null)!==token)clearBootProfile();
  token=next||null;
  if(token)sessionStorage.setItem(STORAGE_KEY,token);
  else sessionStorage.removeItem(STORAGE_KEY);
}
function failure(message,status){
  const err=new Error(message);err.status=status;return err;
}
// Merge only simultaneous, identical business reads, never completed responses.
const inFlightReads=new Map();
function request(kind,action,data={},signal=null){
  // A read its screen may cancel is never shared with another reader.
  if(signal)return requestDirect(kind,action,data,signal);
  const share=kind==="store"&&["store_get","store_get_batch","store_list","store_counts","store_education_roster","roster_query","roster_rows","roster_match","education_people","education_schedule"].includes(action)||
    kind==="extension"&&["health_candidates","health_list","health_summary","health_history","health_flags","education_scoped_read","education_scoped_roster","education_scoped_people"].includes(action)||
    kind==="community"&&["list","detail"].includes(action)&&data.count_view!==true||
    kind==="statistics"&&["monthly","home"].includes(action)||kind==="nonconformity"&&["list","detail"].includes(action)||kind==="performance"&&["candidates","worker_history","accident_list","accident_detail","penalty_list","penalty_detail"].includes(action);
  if(!share||!token){
    // Any mutation or auth request separates subsequent reads from older ones.
    if(!["me","presence","presence_users","security_events","security_overview","devtools_policy","session_check","realtime_probe","realtime_sync_watch"].includes(action)||kind!=="auth")inFlightReads.clear();
    return requestDirect(kind,action,data);
  }
  const key=JSON.stringify([sessionEpoch,authorizationEpoch,kind,action,data]);
  const clone=v=>typeof structuredClone==="function"?structuredClone(v):JSON.parse(JSON.stringify(v));
  const prior=inFlightReads.get(key);
  if(prior){prior.shared=true;return prior.task.then(clone);}
  const entry={task:requestDirect(kind,action,data),shared:false};
  inFlightReads.set(key,entry);
  const finish=()=>{if(inFlightReads.get(key)===entry)inFlightReads.delete(key);};
  entry.task.then(finish,finish);
  return entry.task.then(v=>entry.shared?clone(v):v);
}
async function requestDirect(kind,action,data={},signal=null){
  const currentToken=token,epoch=sessionEpoch,authEpoch=authorizationEpoch;
  let response;
  // Only timeout idempotent reads. Aborting an import commit could make a
  // successful server transaction look like a failed upload to the operator.
  const readOnly = kind==="auth" && ["me","presence","presence_users","security_events","security_overview","devtools_policy","session_check","realtime_probe","realtime_sync_watch"].includes(action) ||
    kind==="store" && ["store_get","store_get_batch","store_list","store_counts","store_education_roster","roster_query","roster_rows","roster_match","education_people","education_schedule"].includes(action) ||
    kind==="extension" && ["health_candidates","health_list","health_summary","health_history","health_flags","education_scoped_read","education_scoped_roster","education_scoped_people"].includes(action) ||
    kind==="community" && ["list","detail"].includes(action) && data.count_view!==true || kind==="statistics" && ["monthly","home"].includes(action) || kind==="nonconformity" && ["list","detail"].includes(action) || kind==="performance" && ["candidates","worker_history","accident_list","accident_detail","penalty_list","penalty_detail"].includes(action);
  const controller=readOnly ? new AbortController() : null;
  let timeoutId=null;
  const cancel=()=>controller?.abort();
  if(signal){if(signal.aborted)throw failure("조회가 새 조회로 대체됐습니다.",499);signal.addEventListener("abort",cancel,{once:true});}
  if(controller) timeoutId=setTimeout(()=>controller.abort(),["session_check","realtime_probe","realtime_sync_watch"].includes(action)?5000:30000);
  try{
    response=await fetch(ENDPOINT+(kind==="auth"?"she-v24-auth":kind==="extension"?"she-v24-extension-v2":kind==="community"?"she-v24-community":kind==="nonconformity"?"she-v24-nonconformity-v2":kind==="performance"?"she-v24-performance":kind==="statistics"?"she-v24-statistics":"she-v24-store"),{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        ...(token?{Authorization:"Bearer "+token}:{})
      },
      // No cache:"no-store" here: in Chromium it also disables the CORS preflight cache, which
      // doubled every server call (one OPTIONS per POST). POST responses are never served from
      // the HTTP cache and the server sends Cache-Control: no-store as well.
      credentials:"omit",body:JSON.stringify({action,...data}),
      ...(controller?{signal:controller.signal}:{})
    });
  }catch{
    if(signal?.aborted)throw failure("조회가 새 조회로 대체됐습니다.",499);
    if(controller?.signal.aborted)
      throw failure("서버 조회가 30초를 초과해 중단됐습니다. 서버 데이터는 변경되지 않았습니다. 새로고침 후 다시 시도하세요.",504);
    throw failure("인증 서버와 연결할 수 없습니다. 네트워크를 확인하세요.",503);
  }finally{
    if(timeoutId!==null)clearTimeout(timeoutId);
  }
  let value;
  try{value=await response.json();}
  catch{if(signal?.aborted)throw failure("조회가 새 조회로 대체됐습니다.",499);throw failure("서버 응답 형식이 올바르지 않습니다.",503);}
  // Responses from the previous session must never change or populate a new session.
  if((currentToken||action==="login"||action==="register")&&(currentToken!==token||epoch!==sessionEpoch))throw failure("이전 로그인 세션의 응답입니다.",401);
  if(kind!=="auth"&&readOnly&&authEpoch!==authorizationEpoch)throw failure("업무 권한이 변경되어 다시 조회해야 합니다.",403);
  if(!response.ok){
    if(response.status===401&&action!=="login"&&currentToken===token&&epoch===sessionEpoch){
      if(sessionId&&/세션이 만료/.test(String(value.error||""))){
        // The old token is already invalid at the server. Lock now and finish in-flight writes.
        serverEnded=true;forcedEnd=true;coverEndedSession(!!busyWrites);
        if(activityKey())writeLocal(activityKey(),0);
        if(busyWrites){clearTimeout(deadlineTimer);deadlineTimer=setTimeout(checkDeadline,1000);}
        else expireIdle();
      }else reset();
    }
    throw failure(String(value.error||"서버 요청이 거부됐습니다.").slice(0,240),response.status);
  }
  if(currentToken&&currentToken===token&&epoch===sessionEpoch&&!["realtime_probe","realtime_sync_watch"].includes(action))recordSessionCheck();
  return value;
}
function normalize(a){
  if(!a)return null;
  return {
    id:a.id,login_id:a.login_id,
    name:a.name||a.display_name,department:a.department||"",job_rank:a.job_rank||"",
    role:a.role,status:a.status,
    permissions:a.permissions||{},
    maintenance:a.maintenance===true
  };
}
function reset(){
  stopPresence();
  sessionEpoch++;authorizationEpoch++;ongoing=null;inFlightReads.clear();
  void riskCacheClear();
  setToken(null);profile=null;verifiedAt=0;notifiedToken=null;versions.clear();fullRows.clear();
  pendingRows.clear();pendingBatches.clear();
  educationRosterCache=null;educationRosterPending=null;
  clearLegacy();
  document.dispatchEvent(new Event("she:session-reset"));
}
function permitted(p,mod,write=false){
  if(!p||p.status!=="approved"||(p.maintenance&&p.role!=="super_admin"))
    return false;
  if(mod==="statistics")return !write;
  if(p.role==="super_admin")return true;
  if(mod==="admin"||mod==="users_admin")return false;
  // The portal login guard remains valid even without module access.
  if(mod==="safety_view")return !write;
  // Preserve existing worker access to basic SAFETY search only.
  if(mod==="safety"&&p.role==="worker")return !write;
  if(mod==="safety_menu")return !write&&["safety","nonconformity","recurrence"].some(m=>permitted(p,m));
  if(mod==="health_menu")return !write&&["health","health_followup"].some(m=>permitted(p,m));
  const educationScopes=["education_schedule","education_iris","education_history","education_regular","education_reports"];
  if(mod==="education_menu")return !write&&(permitted(p,"education")||educationScopes.some(m=>permitted(p,m)));
  if(educationScopes.includes(mod)){
    if(write&&["education_history","education_regular"].includes(mod))return false;
    if(!educationScopes.some(m=>Object.hasOwn(p.permissions||{},m)))return permitted(p,"education",write);
    if(p.role!=="admin"&&p.role!=="viewer_admin")return false;
    return p.permissions?.[mod]===true&&(!write||p.role==="admin"&&p.permissions?.[mod+"_write"]===true);
  }
  if(mod==="health_followup"&&!Object.hasOwn(p.permissions||{},"health_followup"))return permitted(p,"health",true);
  if(mod==="performance")return !write&&["accident","penalty"].some(m=>permitted(p,m));
  if(!MODULES.includes(mod)&&!["nonconformity","recurrence","health_followup","accident","penalty"].includes(mod))return false;
  if(p.role!=="admin"&&p.role!=="viewer_admin")return false;
  const canRead=p.permissions?.[mod]===true;
  if(!write)return canRead;
  return p.role==="admin"&&canRead&&p.permissions?.[mod+"_write"]===true;
}
// Page-to-page boot: the profile verified on the previous page of this tab (at most
// BOOT_PROFILE_MS old) lets the page start its data reads while the server re-verifies
// in the background. Every data request is still authorized by the server; a refused
// re-verification resets the session and a changed profile re-runs module checks.
const BOOT_PROFILE_KEY="she_v24_boot_profile",BOOT_PROFILE_MS=120000;
function bootTag(t){return t?t.slice(-16):"";}
function saveBootProfile(p){try{if(token&&p)sessionStorage.setItem(BOOT_PROFILE_KEY,JSON.stringify({t:bootTag(token),at:Date.now(),p}));}catch{}}
function clearBootProfile(){try{sessionStorage.removeItem(BOOT_PROFILE_KEY);}catch{}}
function readBootProfile(){
  try{
    const v=JSON.parse(sessionStorage.getItem(BOOT_PROFILE_KEY)||"null"),now=Date.now();
    if(!v||v.t!==bootTag(token)||!(now-Number(v.at)<BOOT_PROFILE_MS&&now>=Number(v.at)))return null;
    const p=normalize(v.p);return p&&p.status==="approved"?p:null;
  }catch{return null;}
}
// Developer-tools policy carried by the "me" answer (set by the guard at the end of this file).
let policyRelay=null,policyRequested=false;
// Before "me" answers, a freshly loaded page knows its session only from this tab's storage.
function bootActivity(){
  const sid=readTab(IDLE_SESSION_KEY);
  if(!sid)return null;
  const now=Date.now(),shared=readLocal(IDLE_PREFIX+"activity:"+sid);
  if(shared==="0")return null;
  const at=Math.max(Number(readTab(IDLE_ACTIVITY_KEY))||0,Number(shared)||0);
  return at>0&&at<=now?{sid,age:now-at,beat:Number(readLocal(IDLE_PREFIX+"beat:"+sid))||0}:null;
}
async function refresh(force=false){
  if(ongoing)return ongoing;
  if(!force&&profile&&Date.now()-verifiedAt<10_000)return profile;
  const epoch=sessionEpoch,session=token;
  const boot=!profile&&token?readBootProfile():null;
  if(boot)profile=boot;
  ongoing=(async()=>{
    try{
      if(!token)throw failure("로그인이 필요합니다.",401);
      const age=Date.now()-latestActivity();
      const sharedBeat=sessionId?Number(readLocal(beatKey()))||0:0;
      const attach=!!sessionId&&!forcedEnd&&!beatPending&&age>=0&&age<IDLE_MS&&Date.now()-Math.max(lastBeat,sharedBeat)>=BEAT_MS;
      const early=!sessionId&&!forcedEnd&&!beatPending?bootActivity():null;
      const attachEarly=!!early&&early.age<IDLE_MS&&Date.now()-early.beat>=BEAT_MS;
      const wantPolicy=policyRelay?.needed()===true;
      if(attach)beatPending=true;
      if(wantPolicy)policyRequested=true;
      let res;
      try{res=await request("auth","me",{...(attach?{activity_age_ms:Math.floor(age)}:attachEarly?{activity_age_ms:Math.floor(early.age)}:{}),...(wantPolicy?{devtools_policy:true}:{})});}
      finally{if(attach&&epoch===sessionEpoch){beatPending=false;scheduleBeat();}if(wantPolicy)policyRequested=false;}
      if(epoch!==sessionEpoch||session!==token)throw failure("로그인 세션이 변경되었습니다.",401);
      if(attach&&res.presence_ok===true){lastBeat=Date.now();writeLocal(beatKey(),lastBeat);}
      if(attachEarly&&res.presence_ok===true&&res.session_id===early.sid)writeLocal(IDLE_PREFIX+"beat:"+early.sid,Date.now());
      if(wantPolicy)policyRelay.receive(res.devtools_policy);
      const next=normalize(res.account);
      if(profile&&next&&(profile.id!==next.id||profile.role!==next.role||profile.status!==next.status||
        profile.maintenance!==next.maintenance||!equalJson(profile.permissions,next.permissions))){
        authorizationEpoch++;inFlightReads.clear();
        versions.clear();fullRows.clear();pendingRows.clear();pendingBatches.clear();void riskCacheClear();
        educationRosterCache=null;educationRosterPending=null;
        if(boot)queuePermissionHint();
      }
      profile=next;
      if(profile&&profile.status==="approved")saveBootProfile(profile);
      if(!profile||profile.status!=="approved")throw failure("승인된 계정이 아닙니다.",403);
      verifiedAt=Date.now();
      startPresence(res);
      if(!token)throw failure("로그인 세션이 만료되었습니다.",401);
      // Old login flags must not authorize any server action.
      clearLegacy();
      // Full business-data synchronization is launched only once per session.
      // A permission check or browser focus must not reload all risk data.
      if(permitted(profile,"safety") && notifiedToken!==token){
        notifiedToken=token;
        document.dispatchEvent(new CustomEvent("she:authorized",{detail:profile}));
      }
      return profile;
    }catch(e){
      if((e.status===401||e.status===403)&&epoch===sessionEpoch&&!forcedEnd)reset();
      throw e;
    }
  })();
  const task=ongoing;
  const settle=()=>{if(ongoing===task)ongoing=null;};
  if(boot){
    task.then(settle,settle);
    if(permitted(boot,"safety")&&notifiedToken!==token){notifiedToken=token;document.dispatchEvent(new CustomEvent("she:authorized",{detail:boot}));}
    return boot;
  }
  try{return await task;}finally{settle();}
}
async function guard(mod="safety_view",force=true){
  try{
    const p=await refresh(force);
    return {
      ok:permitted(p,mod,false),profile:p,
      reason:p.maintenance&&p.role!=="super_admin"?"maintenance":
        p.status!=="approved"?"not-approved":"forbidden"
    };
  }catch(error){return {ok:false,profile:null,
    reason:error.status===503&&/점검/.test(error.message)?"maintenance":"login",error};}
}
// Google OTP screens load only when the server asks for that step or its settings are opened.
let otpPending=null;
function otpScreens(){
  if(window.EHSOtp)return Promise.resolve(window.EHSOtp);
  return otpPending||=new Promise((resolve,reject)=>{
    const s=document.createElement("script");s.src="./ehs-otp.js?v=20261230-otp1";
    const fail=()=>{s.remove();reject(failure("OTP 화면을 불러오지 못했습니다. 네트워크를 확인하고 다시 시도하세요.",503));};
    s.onload=()=>window.EHSOtp?resolve(window.EHSOtp):fail();s.onerror=fail;document.head.append(s);
  }).finally(()=>{otpPending=null;});
}
// "Do not ask again on this device": a random value the server knows only by its hash. It replaces the
// OTP number only; the password is still required.
const OTP_DEVICE="she_v24_otp_device:",OTP_ON="she_v24_otp_on";
function noteOtp(on){try{if(on)sessionStorage.setItem(OTP_ON,"1");else sessionStorage.removeItem(OTP_ON);}catch{}}
async function login(login_id,password){
  reset();
  const loginEpoch=sessionEpoch;
  const device=readLocal(OTP_DEVICE+login_id);
  let otp=device?{otp_device:device}:{};
  let result=await request("auth","login",{login_id,password,presence_v1:true,...otp});
  if(result.otp){
    const passed=await (await otpScreens()).login(result,extra=>request("auth","login",{login_id,password,presence_v1:true,...extra}));
    result=passed.result;otp=passed.remember?{otp_remember:true}:{};
  }
  // The server discloses a conflict only after checking the password.
  // Confirm against that exact session; if a third device won the race, ask again.
  for(let attempt=0;result.duplicate_session===true&&attempt<2;attempt++){
    if(typeof result.session_id!=="string"||!result.session_id)throw failure("중복 접속 확인에 실패했습니다.",409);
    if(!window.confirm("다른 기기에서 동일한 계정을 사용 중입니다.\n\n기존 접속을 종료하고 현재 기기에서 로그인하시겠습니까?\n\n기존 기기의 미저장 작업은 저장되지 않을 수 있습니다."))throw failure("로그인을 취소했습니다. 기존 기기의 접속은 유지됩니다.",409);
    result=await request("auth","login",{login_id,password,presence_v1:true,...otp,...(result.otp_pass?{otp_pass:result.otp_pass}:{}),replace_session_id:result.session_id});
    // The remembered period ran out between the two requests.
    if(result.otp)throw failure("OTP 확인 시간이 지났습니다. 다시 로그인해 주세요.",409);
  }
  if(loginEpoch!==sessionEpoch||token)throw failure("로그인 상태가 변경되었습니다. 다시 시도하세요.",409);
  if(result.duplicate_session===true)throw failure("다른 로그인과 충돌했습니다. 다시 로그인해 주세요.",409);
  if(!result.token||result.account?.status!=="approved")
    throw failure("로그인 세션을 발급받지 못했습니다.",403);
  setToken(result.token);
  if(result.otp_device)writeLocal(OTP_DEVICE+login_id,result.otp_device);
  noteOtp(result.otp_enabled===true);
  void riskCacheClear();
  profile=normalize(result.account);
  saveBootProfile(profile);
  startPresence(result,true);
  verifiedAt=Date.now();
  clearLegacy();
  return profile;
}
async function register(login_id,password,display_name,department){
  return request("auth","register",{login_id,password,display_name,department});
}
async function logout(){
  const key=activityKey();
  try{if(token)await request("auth","logout");}
  finally{if(key)writeLocal(key,0);reset();}
}
async function securityEvents(){
  if(profile?.role!=="super_admin"||!token)throw failure("최고관리자 권한이 필요합니다.",403);
  const epoch=sessionEpoch,session=token;
  const result=await request("auth","security_events");
  if(epoch!==sessionEpoch||session!==token||profile?.role!=="super_admin")
    throw failure("로그인 세션이 변경되었습니다.",401);
  return Array.isArray(result.events)?result.events:[];
}
async function superAuth(action,data={}){
  if(profile?.role!=="super_admin"||!token)throw failure("최고관리자 권한이 필요합니다.",403);
  const epoch=sessionEpoch,session=token;
  const result=await request("auth",action,data);
  if(epoch!==sessionEpoch||session!==token||profile?.role!=="super_admin")
    throw failure("로그인 세션이 변경되었습니다.",401);
  return result;
}
const securityAdmin=Object.freeze({
  overview:()=>superAuth("security_overview"),
  review:(incident_id,decision)=>superAuth("security_review",{incident_id,decision}),
  setPolicy:(policy)=>superAuth("set_security_policy",policy),
  addIpBlock:(cidr,reason,minutes)=>superAuth("ip_block_add",{cidr,reason,minutes:minutes??null}),
  removeIpBlock:(id)=>superAuth("ip_block_remove",{id})
});
const otp=Object.freeze({
  // Known from the last login of this tab; the settings screen asks the server again.
  get available(){return readTab(OTP_ON)==="1";},
  settings:async()=>(await otpScreens()).settings((action,data)=>request("auth",action,data)),
  admin:async(host)=>(await otpScreens()).admin(host,superAuth,{onPolicy:on=>{noteOtp(on);document.dispatchEvent(new Event("she:otp-policy"));}})
});
async function connectedUsers(){
  if(profile?.role!=="super_admin"||!token)throw failure("최고관리자 권한이 필요합니다.",403);
  const result=await request("auth","presence_users");
  return Array.isArray(result.connected)?result.connected:[];
}
async function adminAccessSnapshot(){
  if(profile?.role!=="super_admin"||!token)throw failure("최고관리자 권한이 필요합니다.",403);
  const result=await request("auth","presence_users",{include_last_access:true});
  if(profile?.role!=="super_admin"||!token)throw failure("최고관리자 권한이 필요합니다.",403);
  if(!Array.isArray(result.access))throw failure("최근 접속 조회 기능을 확인할 수 없습니다.",503);
  return result.access;
}
async function changePassword(old_password,new_password){
  await refresh(true);
  const result=await request("auth","change_password",{old_password,new_password});
  reset();
  return result;
}
async function users(){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  const data=await request("auth","users");
  return (data.users||[]).map(a=>({...normalize(a),locked_until:a.locked_until||null,server_now:data.server_now||null}));
}
async function editAccountProfile(account_id,department,job_rank,expected_department,expected_rank){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  return request("auth","settings_profile_edit",{account_id,department,job_rank,expected_department,expected_rank});
}
async function approveAccount(account_id,department,job_rank,status){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  return request("auth","settings_approve",{account_id,department,job_rank,status});
}
async function setUser(account_id,role,status,permissions){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  return request("auth","set_user",{account_id,role,status,permissions});
}
async function deleteUser(account_id,expected_login_id){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  if(!/^[0-9a-f-]{36}$/i.test(account_id||"")||
     !/^[a-z0-9][a-z0-9._-]{3,31}$/.test(expected_login_id||"")||
     account_id===profile.id)throw failure("삭제할 계정 정보가 올바르지 않습니다.",400);
  return request("auth","delete_user",{account_id,expected_login_id});
}
async function maintenance(enabled){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  const result=await request("auth","set_maintenance",{enabled:!!enabled});
  profile={...profile,maintenance:result.enabled===true};
  verifiedAt=0;
  return profile;
}
async function registrationStatus(){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  return request("auth","registration_status");
}
async function setRegistration(enabled){
  await refresh(true);
  if(profile?.role!=="super_admin")throw failure("최고관리자 권한이 필요합니다.",403);
  return request("auth","set_registration",{enabled:!!enabled});
}
// Keep an independent server snapshot for the two delta-enabled modules.
function deltaKey(id){
  return id==="main_v1_roster_master"?"uid":id==="main_v1_edu_schedule"?"id":null;
}
function jsonCopy(value){return JSON.parse(JSON.stringify(value));}
function equalJson(a,b){
  if(a===b)return true;
  if(a===null||b===null||typeof a!=="object"||typeof b!=="object")return false;
  if(Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>equalJson(v,b[i]));
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalJson(a[k],b[k]));
}
function buildStorePatch(old,next){
  const key=deltaKey(next.id);
  if(!key||!old||old.redacted_for_education===true||old.updated_at!==next.expected_updated_at||
     !Array.isArray(old.items)||!Array.isArray(next.items)||old.items.length!==next.items.length||
     old.items.length>20000||!Array.isArray(next.documents)||!Array.isArray(next.users))return null;
  const changes=[],seen=new Set();
  for(let i=0;i<next.items.length;i++){
    const before=old.items[i],after=next.items[i],id=before?.[key];
    if(typeof id!=="string"||!id||after?.[key]!==id||seen.has(id)||
       !before||!after||Array.isArray(before)||Array.isArray(after)||
       typeof before!=="object"||typeof after!=="object")return null;
    seen.add(id);
    if(!equalJson(before,after)){
      if(key==="id"&&before.status==="completed"&&before.attendeeDetails&&
         Object.keys(before.attendeeDetails).length)return null;
      changes.push({index:i,key:id,item:after});
      if(changes.length>100)return null;
    }
  }
  let documents=next.documents;
  // The screen regenerates these two audit metadata values on every save.
  // If all actual data and all other document fields are equal, retain the
  // previous audit metadata so the existing atomic CAS can skip a no-op.
  if(!changes.length&&equalJson(old.users,next.users)&&Array.isArray(old.documents)&&
     old.documents.length&&documents.length&&
     ["hanyang_roster_v1","hanyang_edu_schedule_v2"].includes(old.documents[0]?.__schema)&&
     old.documents[0].__schema===documents[0]?.__schema){
    const withoutVolatile=docs=>docs.map((d,i)=>{
      if(i!==0)return d;const copy={...d};delete copy.updatedAt;delete copy.updatedBy;return copy;
    });
    if(equalJson(withoutVolatile(old.documents),withoutVolatile(documents)))documents=old.documents;
  }
  const patch={id:next.id,expected_updated_at:next.expected_updated_at,documents,users:next.users,
    item_count:next.items.length,changes};
  // Structural edits and large changes retain the established full-save path.
  if(changes.length){
    const patchLength=JSON.stringify(patch).length;
    // Every validated item is an object, requiring at least "{}" plus a
    // separator. This is a conservative lower bound, not a size estimate.
    // Only skip full serialization if the original 70% decision is certain.
    const minimumNextLength=next.items.length*3-1;
    if(patchLength>=minimumNextLength*0.7&&patchLength>=JSON.stringify(next).length*0.7)return null;
  }
  return patch;
}
function selectColumns(row,cols){
  if(!row)return row;
  const result=cols==="*"||!cols?row:Object.fromEntries(cols.split(",").map(s=>s.trim()).filter(Boolean)
    .filter(s=>Object.hasOwn(row,s)).map(s=>[s,row[s]]));
  return deltaKey(row.id)?jsonCopy(result):result;
}
// Risk-assessment cache across page loads (IndexedDB). A cached row is only a
// candidate: it is used solely after the server's conditional batch confirms the
// exact same updated_at for this account, so the latest server data always wins.
// Cleared on logout, session reset and permission change; entries expire after 8 h.
const RISK_CACHE_DB="ehs-risk-cache-v1",RISK_CACHE_TTL_MS=8*3600000;
const RISK_ID=/^main_v10_(meta|chunk_[0-9]+)$/;
let riskCacheDb=null,riskCacheGeneration=0;
const riskCandidates=new Map();
let riskCacheRead=null;
// Version of the metadata row whose complete chunk set was last verified on this device.
const RISK_SNAPSHOT_KEY="she_v24_risk_snapshot";
function riskCacheOpen(){
  if(riskCacheDb)return riskCacheDb;
  riskCacheDb=new Promise(resolve=>{
    try{
      if(typeof indexedDB==="undefined")return resolve(null);
      const req=indexedDB.open(RISK_CACHE_DB,1);
      req.onupgradeneeded=()=>{try{req.result.createObjectStore("rows");}catch{}};
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);
    }catch{resolve(null);}
  });
  return riskCacheDb;
}
function riskCacheTx(mode,fn){
  return riskCacheOpen().then(db=>new Promise(resolve=>{
    if(!db)return resolve(null);
    try{
      const tx=db.transaction("rows",mode),store=tx.objectStore("rows");
      let out=null;const r=fn(store);
      if(r)r.onsuccess=()=>{out=r.result;};
      tx.oncomplete=()=>resolve(out);tx.onerror=tx.onabort=()=>resolve(null);
    }catch{resolve(null);}
  })).catch(()=>null);
}
function riskCacheKey(id){return typeof profile?.id==="string"&&profile.id?profile.id+"\u0000"+id:null;}
function riskCacheClear(){
  riskCacheGeneration++;riskCandidates.clear();riskCacheRead=null;
  try{localStorage.removeItem(RISK_SNAPSHOT_KEY);}catch{}
  return riskCacheTx("readwrite",store=>store.clear());
}
function riskCachePut(row){
  const key=riskCacheKey(row?.id);
  if(!key||!RISK_ID.test(row.id)||typeof row.updated_at!=="string"||
     ![row.documents,row.items,row.users].every(Array.isArray))return;
  const gen=riskCacheGeneration;
  const value={account:profile.id,saved_at:Date.now(),row:{id:row.id,documents:row.documents,items:row.items,users:row.users,updated_at:row.updated_at}};
  void riskCacheTx("readwrite",store=>gen===riskCacheGeneration?store.put(value,key):null);
}
async function riskCacheLoad(ids){
  const account=profile?.id,gen=riskCacheGeneration;
  if(typeof account!=="string"||!account)return;
  const want=ids.filter(id=>RISK_ID.test(id)&&!fullRows.has(id)&&!riskCandidates.has(id));
  if(!want.length)return;
  const timeout=new Promise(resolve=>setTimeout(()=>resolve(null),1500));
  // The store is read once per page: later chunk groups reuse that read instead of copying
  // the whole store again (rows received by this page are already in fullRows).
  const first=!riskCacheRead,reading=riskCacheRead??=riskCacheTx("readonly",store=>store.getAll());
  const found=await Promise.race([reading,timeout]);
  if(!first)return;
  riskCacheRead=reading.then(()=>null,()=>null);
  if(gen!==riskCacheGeneration||profile?.id!==account||!Array.isArray(found))return;
  const now=Date.now(),stale=[];
  for(const v of found){
    const row=v?.row;
    if(v?.account!==account||!(now-Number(v.saved_at)<RISK_CACHE_TTL_MS&&now>=Number(v.saved_at))){
      if(row?.id)stale.push((v?.account||"")+"\u0000"+row.id);continue;
    }
    if(RISK_ID.test(row?.id||"")&&!fullRows.has(row.id)&&typeof row.updated_at==="string"&&[row.documents,row.items,row.users].every(Array.isArray))
      riskCandidates.set(row.id,row);
  }
  if(stale.length)void riskCacheTx("readwrite",store=>{for(const k of stale)store.delete(k);return null;});
}
// True only if every chunk of the snapshot verified under this exact metadata version is still
// on this device. The caller may then revalidate up to 30 chunks per conditional request.
async function riskSnapshotCached(ids,version){
  if(!Array.isArray(ids)||!ids.length||typeof version!=="string"||readLocal(RISK_SNAPSHOT_KEY)!==version)return false;
  await riskCacheLoad(ids);
  return ids.every(id=>fullRows.has(id)||riskCandidates.has(id));
}
function riskSnapshotVerified(version){if(typeof version==="string")writeLocal(RISK_SNAPSHOT_KEY,version);}
function rememberRow(row){
  const existing=fullRows.get(row.id);
  // A slower response must never overwrite a newer successful local save.
  if(existing && (existing.redacted_for_education===true)===(row.redacted_for_education===true) &&
     Date.parse(existing.updated_at)>Date.parse(row.updated_at))return existing;
  fullRows.set(row.id,row);versions.set(row.id,row.updated_at);
  return row;
}
 // Roster delta v2: UID operations, not array positions. Negotiate capability
// on a freshly authorized full-view read; legacy clients and servers stay compatible.
const rosterDeltaV2Rows=new WeakSet();
function markRosterDeltaV2(row,res){
  if(row&&row.id==="main_v1_roster_master"){
    if(row.redacted_for_education!==true&&res?.roster_delta_v2===true)rosterDeltaV2Rows.add(row);
    else rosterDeltaV2Rows.delete(row);
  }
  return row;
}
function rosterUidMap(items){
  if(!Array.isArray(items)||items.length>20000)return null;
  const map=new Map();
  for(const item of items){
    const uid=item?.uid;
    if(!item||typeof item!=="object"||Array.isArray(item)||typeof uid!=="string"||!uid||uid.length>100||map.has(uid))return null;
    map.set(uid,item);
  }
  return map;
}
function buildRosterDeltaV2(old,next){
  if(!old||old.updated_at!==next.expected_updated_at||old.redacted_for_education===true||next.id!=="main_v1_roster_master"||
     !Array.isArray(next.documents)||!Array.isArray(next.users))return null;
  const before=rosterUidMap(old.items),after=rosterUidMap(next.items);
  if(!before||!after)return null;
  const ops=[];
  for(const [uid,item] of before){
    if(!after.has(uid))ops.push({kind:"delete",uid});
    else if(!equalJson(item,after.get(uid)))ops.push({kind:"replace",uid,item:after.get(uid)});
  }
  for(const [uid,item] of after)if(!before.has(uid))ops.push({kind:"add",uid,item});
  const natural=[...before.keys()].filter(uid=>after.has(uid)).concat([...after.keys()].filter(uid=>!before.has(uid)));
  const target=[...after.keys()];
  let documents=next.documents;
  if(!ops.length&&equalJson(old.users,next.users)&&Array.isArray(old.documents)&&old.documents.length&&documents.length&&
    old.documents[0]?.__schema==="hanyang_roster_v1"&&documents[0]?.__schema==="hanyang_roster_v1"){
    const clean=docs=>docs.map((d,i)=>{if(i)return d;const copy={...d};delete copy.updatedAt;delete copy.updatedBy;return copy;});
    if(equalJson(clean(old.documents),clean(documents)))documents=old.documents;
  }
  return {id:next.id,expected_updated_at:next.expected_updated_at,documents,users:next.users,
    item_count:next.items.length,ops,...(equalJson(natural,target)?{}:{order:target})};
}
function applyRosterDeltaV2(base,d,id){
  if(id!=="main_v1_roster_master"||!base||base.redacted_for_education===true||d?.id!==id||d.protocol!==2||
    d.base_updated_at!==base.updated_at||typeof d.updated_at!=="string"||!Number.isFinite(Date.parse(d.updated_at))||
    Date.parse(d.updated_at)<Date.parse(base.updated_at)||d.updated_at===base.updated_at||
    d.base_count!==base.items?.length||!Number.isInteger(d.item_count)||d.item_count<0||d.item_count>20000||
    !Array.isArray(d.ops)||d.ops.length>40000)return null;
  const map=rosterUidMap(base.items),seen=new Set();
  if(!map)return null;
  for(const op of d.ops){
    const uid=op?.uid;
    if(typeof uid!=="string"||!uid||uid.length>100||seen.has(uid))return null;
    seen.add(uid);
    if(op.kind==="delete"){if(!map.has(uid)||Object.hasOwn(op,"item"))return null;map.delete(uid);}
    else if(op.kind==="add"||op.kind==="replace"){
      if((op.kind==="add")===map.has(uid)||!op.item||typeof op.item!=="object"||Array.isArray(op.item)||op.item.uid!==uid)return null;
      map.set(uid,op.item);
    }else return null;
  }
  if(map.size!==d.item_count)return null;
  let items=[...map.values()];
  if(Object.hasOwn(d,"order")){
    if(!Array.isArray(d.order)||d.order.length!==map.size||new Set(d.order).size!==map.size||d.order.some(uid=>!map.has(uid)))return null;
    items=d.order.map(uid=>map.get(uid));
  }
  if(Object.hasOwn(d,"documents")&&!Array.isArray(d.documents)||Object.hasOwn(d,"users")&&!Array.isArray(d.users))return null;
  return {...base,items,documents:d.documents??base.documents,users:d.users??base.users,updated_at:d.updated_at};
}
function rosterRequestBytes(action,data){return new TextEncoder().encode(JSON.stringify({action,...data})).length;}
function rosterDeltaParts(ops){
  const parts=[];let current=[],bytes=0;
  for(const op of ops){
    const size=new TextEncoder().encode(JSON.stringify(op)).length+2;
    if(size>850000)throw failure("개별 근로자 데이터가 저장 크기 제한을 초과했습니다.",413);
    if(current.length&&(current.length>=1000||bytes+size>850000)){parts.push(current);current=[];bytes=0;}
    current.push(op);bytes+=size;
  }
  if(current.length)parts.push(current);
  if(parts.length>64)throw failure("연명부 변경량이 안전한 분할 저장 한도를 초과했습니다.",413);
  return parts;
}
async function sendRosterDeltaV2(delta,epoch,session){
  const active=()=>{if(sessionEpoch!==epoch||token!==session)throw failure("로그인 세션이 변경되었습니다.",401);};
  active();
  if(rosterRequestBytes("roster_delta_commit",delta)<=900000)return request("store","roster_delta_commit",delta);
  const {ops,...metadata}=delta;
  const batch_id=crypto.randomUUID(),parts=rosterDeltaParts(ops);
  if(!parts.length||rosterRequestBytes("roster_delta_commit",{...metadata,batch_id})>1300000)
    throw failure("연명부 메타데이터가 저장 크기 제한을 초과했습니다.",413);
  try{
    const send=async i=>{
      active();
      const ack=await request("store","roster_delta_part",{batch_id,expected_updated_at:delta.expected_updated_at,part_index:i,part_count:parts.length,ops:parts[i]});
      if(ack?.status!=="ok"||ack.part_index!==i)throw failure("연명부 분할 저장을 확인할 수 없습니다.",503);
    };
    // Part 0 opens the batch on the server; the others may then travel together. Every sender
    // has stopped before an error leaves here, so no part can arrive after the abort below.
    await send(0);
    let next=1,failed=null;
    const sender=async()=>{while(!failed&&next<parts.length){try{await send(next++);}catch(error){failed??=error;}}};
    await Promise.all([sender(),sender(),sender()]);
    if(failed)throw failed;
    active();
  }catch(error){
    // A failed staging request cannot have committed business data. Best-effort
    // discard only this exact batch. Never retry or abort an ambiguous final commit.
    if(sessionEpoch===epoch&&token===session)try{await request("store","roster_delta_abort",{batch_id});}catch{}
    throw error;
  }
  return request("store","roster_delta_commit",{...metadata,batch_id});
}

// Split roster access: a screen reads only the rows it shows, and saves only the workers it changed
// ({kind,uid,item,at}: "at" is the version that worker was read at). The server checks every row.
async function commitRosterGroup(ops,meta){
  const epoch=sessionEpoch,session=token;
  const active=()=>{if(sessionEpoch!==epoch||token!==session)throw failure("로그인 세션이 변경되었습니다. 저장 결과를 다시 확인하세요.",401);};
  let res;
  if(rosterRequestBytes("roster_commit_rows",{ops,meta})<=900000)res=await request("store","roster_commit_rows",{ops,meta});
  else{
    const batch_id=crypto.randomUUID(),parts=rosterDeltaParts(ops);
    // A part is stored once under its own number, so a part whose answer was lost can be sent again.
    const send=async i=>{
      for(let attempt=0;;attempt++){
        active();
        try{
          const ack=await request("store","roster_stage_rows",{batch_id,part_index:i,part_count:parts.length,ops:parts[i]});
          if(ack?.status!=="ok"||ack.part_index!==i)throw failure("연명부 분할 저장을 확인할 수 없습니다.",503);
          return;
        }catch(error){
          if(attempt>=2||![502,503,504].includes(error.status))throw error;
          await new Promise(resolve=>setTimeout(resolve,500*2**attempt));
        }
      }
    };
    try{
      await send(0);
      let next=1,failed=null;
      const sender=async()=>{while(!failed&&next<parts.length){try{await send(next++);}catch(error){failed??=error;}}};
      await Promise.all([sender(),sender(),sender()]);
      if(failed)throw failed;
      active();
    }catch(error){
      if(sessionEpoch===epoch&&token===session)try{await request("store","roster_delta_abort",{batch_id});}catch{}
      throw error;
    }
    res=await request("store","roster_commit_rows",{batch_id,meta});
  }
  active();
  if(res?.status!=="ok"||typeof res.updated_at!=="string")throw failure("저장 결과를 확인할 수 없습니다.",503);
  // Whole-roster copies of this tab (other modules) are revalidated by their own version checks.
  educationRosterCache=null;
  return res;
}
// One group is one transaction. A save of up to SAVE_GROUP workers is all or nothing, as before. A larger one goes in groups,
// in the given order, one at a time: done(group,res) tells the screen what is stored, so after a failure only the rest is
// sent again. Repeating a group is safe: the server takes a worker that is already stored as sent for unchanged.
const SAVE_GROUP=3000,SAVE_GROUP_BYTES=12000000;
async function commitRosterRows(ops,meta,done){
  let next=0,size=SAVE_GROUP,failures=0,first=null,last=null,unchanged=true,chained=true;
  const encoder=new TextEncoder();
  while(next<ops.length){
    let end=next,bytes=0;
    while(end<ops.length&&end-next<size){
      bytes+=encoder.encode(JSON.stringify(ops[end])).length+2;
      if(end>next&&bytes>SAVE_GROUP_BYTES)break;
      end++;
    }
    const group=ops.slice(next,end);let res;
    try{res=await commitRosterGroup(group,meta);}
    catch(error){
      if([502,503,504].includes(error.status)&&group.length>500&&failures<4){ // too much for one transaction, or a lost answer
        failures++;size=Math.max(250,Math.floor(group.length/2));
        await new Promise(resolve=>setTimeout(resolve,700*failures));continue;
      }
      if(next)error.partial={saved:next,total:ops.length};
      throw error;
    }
    if(last&&res.base!==last.updated_at)chained=false; // somebody else saved between two groups
    first??=res;last=res;if(res.unchanged!==true)unchanged=false;next=end;
    done?.(group,res);
  }
  return {...last,base:chained?first.base:null,unchanged};
}
const rosterSplit=Object.freeze({
  query:(q,signal)=>request("store","roster_query",{q},signal),
  rows:(p,signal)=>request("store","roster_rows",p,signal),
  match:(p,signal)=>request("store","roster_match",p,signal),
  commit:(ops,meta,done)=>protectWrite(()=>commitRosterRows(ops,meta,done))
});
// Split education access: counts, one page or the people of the opened event; changed events only when saving.
const educationSplit=Object.freeze({
  people:(q,scope)=>scope?extensionRequest("education_scoped_people",{scope,q}):request("store","education_people",{q}),
  schedule:q=>request("store","education_schedule",{q}),
  commit:(ops,meta)=>protectWrite(async()=>{
    const res=await request("store","education_commit_events",{ops,meta});
    fullRows.delete("main_v1_edu_schedule");
    if(res?.status!=="ok"||typeof res.updated_at!=="string")throw failure("저장 결과를 확인할 수 없습니다.",503);
    return res;
  })
});

function applyReadDelta(base,d,id){
  if(d?.protocol===2)return applyRosterDeltaV2(base,d,id);
  const key=deltaKey(id);
  if(!key||!base||base.redacted_for_education===true||d?.id!==id||d.base_updated_at!==base.updated_at||
     typeof d.updated_at!=="string"||d.updated_at===base.updated_at||!Number.isFinite(Date.parse(d.updated_at))||
     Date.parse(d.updated_at)<Date.parse(base.updated_at)||!Array.isArray(base.items)||d.item_count!==base.items.length||
     !Array.isArray(d.changes)||d.changes.length>100)return null;
  const items=base.items.slice(),seen=new Set();
  for(const ch of d.changes){
    if(!Number.isInteger(ch?.index)||ch.index<0||ch.index>=items.length||seen.has(ch.index)||
       typeof ch.key!=="string"||!ch.key||items[ch.index]?.[key]!==ch.key||ch.item?.[key]!==ch.key)return null;
    seen.add(ch.index);items[ch.index]=ch.item;
  }
  if(Object.hasOwn(d,"documents")&&!Array.isArray(d.documents)||Object.hasOwn(d,"users")&&!Array.isArray(d.users))return null;
  return {...base,items,documents:d.documents??base.documents,users:d.users??base.users,updated_at:d.updated_at};
}
async function fetchRow(id){
  if(pendingRows.has(id))return pendingRows.get(id);
  const epoch=sessionEpoch,session=token,cached=fullRows.get(id);
  const task=(async()=>{
    const data={id};
    if(cached && typeof cached.updated_at==="string"){
      data.if_updated_at=cached.updated_at;
      data.if_view=cached.redacted_for_education===true?"education_redacted":"full";
      if(deltaKey(id)&&data.if_view==="full"){data.delta_v1=true;if(id==="main_v1_roster_master")data.delta_v2=true;}
    }
    let res=await request("store","store_get",data);
    if(sessionEpoch!==epoch||token!==session)throw failure("로그인 세션이 변경되었습니다.",401);
    if(res.not_modified){
      const latest=fullRows.get(id);
      const view=latest?.redacted_for_education===true?"education_redacted":"full";
      if(latest && latest.updated_at===res.updated_at && view===res.view)return markRosterDeltaV2(latest,res);
      // Session or cache changed while the request was running: re-fetch safely.
      res=await request("store","store_get",{id});
      if(sessionEpoch!==epoch||token!==session)throw failure("로그인 세션이 변경되었습니다.",401);
    }
    if(res.delta){
      const updated=res.view==="full"&&fullRows.get(id)===cached?applyReadDelta(cached,res.delta,id):null;
      if(updated)return markRosterDeltaV2(rememberRow(updated),res);
      res=await request("store","store_get",{id});
      if(sessionEpoch!==epoch||token!==session)throw failure("로그인 세션이 변경되었습니다.",401);
    }
    if(!res.row)throw failure("서버에서 업무 자료를 받지 못했습니다.",503);
    return markRosterDeltaV2(rememberRow(res.row),res);
  })();
  pendingRows.set(id,task);
  try{return await task;}
  finally{if(pendingRows.get(id)===task)pendingRows.delete(id);}
}
async function findRows(filter,columns,single=false){
  const id=filter.id;
  if(typeof id==="string"){
    try{
      const row=await fetchRow(id);
      // This opt-in is only used by automatic roster reconciliation. fetchRow
      // has already revalidated the session, permission, view and revision.
      // Never expose a cached full snapshot to an education-only view.
      if(single&&id==="main_v1_roster_master"&&row?.redacted_for_education!==true&&
         typeof filter.ifUnchanged==="string"&&row?.updated_at===filter.ifUnchanged)
        return {data:{updated_at:row.updated_at},error:null};
      return {data:single?selectColumns(row,columns):[selectColumns(row,columns)],error:null};
    }catch(e){
      if(e.status===404)return {data:single?null:[],error:null};
      return {data:null,error:e};
    }
  }
  if(Array.isArray(id)){
    if(id.length===0)return {data:single?null:[],error:null};
    try{
      // Typical risk-assessment startup asks for 10 chunk IDs, most absent.
      // One authorized batch request replaces up to 30 individual requests.
      if(id.length<=30 && id.every(key=>typeof key==="string")){
        const ids=[...new Set(id)];
        const key=ids.join("\u0000");
        let batch=pendingBatches.get(key);
        if(!batch){
          const epoch=sessionEpoch,session=token;
          batch=(async()=>{
            // Only risk chunks may use the conditional batch protocol. Keep the
            // same in-memory cache and fresh server permission check on every request.
            const riskOnly=ids.every(id=>/^main_v10_(meta|chunk_[0-9]+)$/.test(id));
            if(riskOnly)await riskCacheLoad(ids);
            if(sessionEpoch!==epoch||token!==session)
              throw failure("로그인 세션이 변경되었습니다.",401);
            // Server-confirmed rows only: an in-memory row first, else a persisted candidate.
            const candidate=id=>fullRows.get(id)||riskCandidates.get(id);
            const if_versions=riskOnly?Object.fromEntries(ids.flatMap(id=>{
              const cached=candidate(id);
              return typeof cached?.updated_at==="string"?[[id,cached.updated_at]]:[];
            })):{};
            const sent=Object.fromEntries(ids.map(id=>[id,candidate(id)]));
            let res=await request("store","store_get_batch",{ids,...(Object.keys(if_versions).length?{if_versions}:{})});
            if(sessionEpoch!==epoch||token!==session)
              throw failure("로그인 세션이 변경되었습니다.",401);
            const markers=Array.isArray(res.not_modified)?res.not_modified:[];
            const reusable=markers.every(marker=>riskOnly&&ids.includes(marker.id)&&
              typeof marker.updated_at==="string"&&if_versions[marker.id]===marker.updated_at&&
              (fullRows.get(marker.id)||sent[marker.id])?.updated_at===marker.updated_at);
            if(!reusable){
              // A concurrent write/reset may have invalidated a cached chunk.
              // Re-fetch one complete snapshot; never combine a stale/missing row.
              res=await request("store","store_get_batch",{ids});
              if(sessionEpoch!==epoch||token!==session)
                throw failure("로그인 세션이 변경되었습니다.",401);
              if(Array.isArray(res.not_modified)&&res.not_modified.length)
                throw failure("서버 일괄 자료를 다시 확인할 수 없습니다.",503);
            }
            const rows=new Map();
            if(reusable)for(const marker of markers){
              const live=fullRows.get(marker.id);
              rows.set(marker.id,live?.updated_at===marker.updated_at?live:rememberRow(sent[marker.id]));
            }
            for(const id of ids)riskCandidates.delete(id);

            for(const row of res.rows||[]){
              if(!ids.includes(row.id))continue;
              const kept=rememberRow(row);
              rows.set(row.id,kept);
              if(riskOnly&&kept===row)riskCachePut(row);
            }
            return rows;
          })();
          pendingBatches.set(key,batch);
        }
        let result;
        try{result=await batch;}
        finally{if(pendingBatches.get(key)===batch)pendingBatches.delete(key);}
        const rows=id.map(key=>result.get(key)).filter(Boolean).map(row=>selectColumns(row,columns));
        return {data:single?rows[0]||null:rows,error:null};
      }
      const all=await Promise.all(id.map(async key=>{
        try{return await fetchRow(key);}
        catch(e){if(e.status===404)return null;throw e;}
      }));
      const rows=all.filter(Boolean).map(row=>selectColumns(row,columns));
      return {data:single?rows[0]||null:rows,error:null};
    }catch(e){return {data:null,error:e};}
  }
  return {data:null,error:failure("데이터 조회 ID가 필요합니다.",400)};
}
// Risk workbook uploads are staged in small authenticated parts and committed
// atomically by the server. The existing client snapshot is never mutated on a
// failed upload; server-side CAS prevents stale-tab overwrites.
async function importSafetyDocument(opts,onProgress){
  await refresh(true);
  if(!permitted(profile,"safety",true))
    throw failure("위험성평가 수정 권한이 없습니다.",403);
  if(!opts||!Array.isArray(opts.items)||opts.items.length<1)
    throw failure("업로드할 위험성평가 항목이 없습니다.",400);
  const base=await fetchRow("main_v10_meta");
  if(!base||!base.updated_at)throw failure("서버 기준 버전을 확인하지 못했습니다.",409);
  const uploadId=crypto.randomUUID();
  const epoch=sessionEpoch,session=token;
  const chunkSize=160,partCount=Math.ceil(opts.items.length/chunkSize);
  if(partCount>100)throw failure("한 번에 등록할 수 있는 최대 항목 수를 초과했습니다.",413);
  for(let part=0;part<partCount;part++){
    if(epoch!==sessionEpoch||session!==token)
      throw failure("로그인 세션이 변경되어 업로드를 중단했습니다.",401);
    const items=opts.items.slice(part*chunkSize,(part+1)*chunkSize);
    await request("store","safety_import_part",{
      upload_id:uploadId,part_index:part,part_count:partCount,
      base_meta_updated_at:base.updated_at,
      import_mode:opts.mode,target_doc_id:opts.targetDocId||null,
      document:opts.document,items
    });
    if(typeof onProgress==="function")onProgress(part+1,partCount);
  }
  if(epoch!==sessionEpoch||session!==token)
    throw failure("로그인 세션이 변경되어 업로드를 중단했습니다.",401);
  const result=await request("store","safety_import_commit",{upload_id:uploadId});
  for(const key of [...fullRows.keys()]){
    if(/^main_v10_(meta|chunk_\d+)$/.test(key)){
      fullRows.delete(key);versions.delete(key);pendingRows.delete(key);
    }
  }
  pendingBatches.clear();void riskCacheClear();
  return result;
}

// General edits use the same atomic staged protocol as workbook imports.
// Old bulk JSON upserts exceeded the gateway limit once a second workbook was added.
async function saveSafetySnapshot(opts,onProgress){
  await refresh(true);
  if(!permitted(profile,"safety",true))
    throw failure("위험성평가 저장 권한이 없습니다.",403);
  if(!opts||!Array.isArray(opts.items)||opts.items.length<1||
     !Array.isArray(opts.documents)||opts.documents.length<1)
    throw failure("비정상적인 빈 위험성평가 저장을 차단했습니다.",409);
  const base=await fetchRow("main_v10_meta");
  if(!base?.updated_at)throw failure("서버 최신 버전 확인에 실패했습니다.",409);
  if(!opts.expectedVersion || base.updated_at!==opts.expectedVersion)
    throw failure("서버에 새 개정이 등록된 뒤 오래된 화면에서 저장을 시도했습니다. 기존 자료를 덮어쓰지 않고 차단했습니다. 자료를 새로고침하세요.",409);
  const uploadId=crypto.randomUUID(),chunkSize=160;
  const partCount=Math.ceil(opts.items.length/chunkSize);
  if(partCount>100)throw failure("저장할 항목 수가 안전 한도를 초과했습니다.",413);
  const epoch=sessionEpoch,session=token;
  for(let part=0;part<partCount;part++){
    if(epoch!==sessionEpoch||session!==token)
      throw failure("로그인 세션이 변경되어 저장을 중단했습니다.",401);
    await request("store","safety_import_part",{
      upload_id:uploadId,part_index:part,part_count:partCount,
      base_meta_updated_at:base.updated_at,
      import_mode:"snapshot",target_doc_id:null,
      document:{documents:opts.documents},
      items:opts.items.slice(part*chunkSize,(part+1)*chunkSize)
    });
    if(typeof onProgress==="function")onProgress(part+1,partCount);
  }
  if(epoch!==sessionEpoch||session!==token)
    throw failure("로그인 세션이 변경되어 저장을 중단했습니다.",401);
  const result=await request("store","safety_snapshot_commit",{upload_id:uploadId});
  for(const key of [...fullRows.keys()]){
    if(/^main_v10_(meta|chunk_\d+)$/.test(key)){
      fullRows.delete(key);versions.delete(key);pendingRows.delete(key);
    }
  }
  pendingBatches.clear();void riskCacheClear();
  return result;
}

// Destructive changes are authorized only through an explicit named-document
// transaction. The normal snapshot writer never gets a mass-loss bypass.
async function deleteSafetyDocument(documentId,expectedTitle){
  await refresh(true);
  if(!permitted(profile,"safety",true))
    throw failure("위험성평가 문서 삭제 권한이 없습니다.",403);
  if(typeof documentId!=="string"||typeof expectedTitle!=="string"||
     !documentId||!expectedTitle)
    throw failure("삭제할 문서 정보가 올바르지 않습니다.",400);
  // Always get the latest metadata. The server still CAS-checks this
  // version against the real row at deletion time.
  const meta=await fetchRow("main_v10_meta");
  if(!meta||!Array.isArray(meta.documents))
    throw failure("서버에서 문서 목록을 확인하지 못했습니다.",503);
  const target=meta.documents.find(d=>d?.id===documentId);
  if(!target||target.title!==expectedTitle)
    throw failure("선택한 문서가 서버의 최신 목록과 다릅니다. 새로고침하세요.",409);
  const result=await request("store","safety_document_delete",{
    document_id:documentId,
    expected_title:expectedTitle,
    expected_updated_at:meta.updated_at,
    confirm_delete:true
  });
  for(const key of [...fullRows.keys()]){
    if(/^main_v10_(meta|chunk_\d+)$/.test(key)){
      fullRows.delete(key);versions.delete(key);pendingRows.delete(key);
    }
  }
  pendingBatches.clear();void riskCacheClear();
  return result;
}

async function writeSafetyBatch(raws){
  if(!Array.isArray(raws)||!raws.length)throw failure("저장할 자료가 없습니다.",400);
  const rows=[];
  for(const raw of raws){
    const id=raw.id,version=versions.get(id),old=fullRows.get(id);
    if(!/^main_v10_(meta|chunk_\d+)$/.test(id)||!old||!version){
      throw failure("서버에 기록된 안전 자료 버전이 없습니다. 최신 자료를 다시 불러오세요.",409);
    }
    rows.push({id,expected_updated_at:version,
      documents:raw.documents??old.documents,
      items:raw.items??old.items,
      users:raw.users??old.users});
  }
  const res=await request("store","store_put_batch",{rows});
  for(const r of res.rows||[]){
    const item=rows.find(x=>x.id===r.id);
    if(!item)continue;
    const current={id:item.id,documents:item.documents,items:item.items,
      users:item.users,updated_at:r.updated_at};
    versions.set(item.id,r.updated_at);fullRows.set(item.id,current);riskCandidates.delete(item.id);riskCachePut(current);
  }
  return (res.rows||[]).map(r=>fullRows.get(r.id));
}
// After a merged save (roster commit or education schedule patch) the local copy
// is NOT the server row (another administrator's changes to other workers/events
// were kept). Re-read it through the normal read path; never fall back to the local copy.
async function rereadMergedRow(id,res,documents){
  const fresh=row=>row&&row.redacted_for_education!==true&&typeof row.updated_at==="string"&&
    Date.parse(row.updated_at)>=Date.parse(res.updated_at);
  let error=null;
  try{
    let row=await fetchRow(id);
    if(!fresh(row))row=await fetchRow(id);
    if(fresh(row))return {...row,merged:true};
  }catch(e){error=e;}
  // Committed, but not confirmed locally: drop the cache so the next read is a full copy.
  fullRows.delete(id);versions.delete(id);
  if(error?.status===401)throw error;
  return {id,updated_at:res.updated_at,documents,merged:true};
}
async function writeOne(raw,expectedFromQuery,options={}){
  if(!raw||typeof raw.id!=="string")throw failure("저장할 데이터 ID가 없습니다.",400);
  const id=raw.id;
  let old=fullRows.get(id);
  if(!old)old=await fetchRow(id);
  const expected=expectedFromQuery||versions.get(id);
  if(!expected)throw failure("최초 데이터 버전 정보가 없어 저장을 차단했습니다.",409);
  if(!old)throw failure("저장 데이터가 없어 신규 행은 생성할 수 없습니다.",404);
  const epoch=sessionEpoch,session=token;
  let next={
    id,expected_updated_at:expected,
    documents:raw.documents??old.documents,
    items:raw.items??old.items,
    users:raw.users??old.users
  };
  if(deltaKey(id))next=jsonCopy(next);
  const delta=rosterDeltaV2Rows.has(old)?buildRosterDeltaV2(old,next):null;
  // Item-level merge only for callers that can resync their screen (they ask for "merged").
  if(delta&&options.merge===true&&delta.ops.length&&!delta.order)delta.merge=true;
  const patch=delta?null:buildStorePatch(old,next);
  // Event-level merge only for callers that can resync their screen (they ask for "merged").
  if(patch&&options.merge===true&&id==="main_v1_edu_schedule"&&patch.changes.length)patch.merge=true;
  // Never retry a failed/ambiguous write through another path.
  const res=delta?await sendRosterDeltaV2(delta,epoch,session):patch?await request("store","store_patch",patch):await request("store","store_put",next);
  if(epoch!==sessionEpoch||session!==token)
    throw failure("로그인 세션이 변경되었습니다. 저장 결과를 다시 확인하세요.",401);
  if(!res||typeof res.updated_at!=="string")throw failure("저장 결과를 확인할 수 없습니다.",503);
  if(delta&&res.merged===true){
    educationRosterCache=null;
    return rereadMergedRow(id,res,delta.documents);
  }
  if(patch?.merge===true&&res.merged===true)return rereadMergedRow(id,res,patch.documents);
  const updated={...old,documents:delta?delta.documents:patch?patch.documents:next.documents,items:next.items,
    users:next.users,updated_at:res.updated_at};
  if(delta)rosterDeltaV2Rows.add(updated);
  fullRows.set(id,updated);versions.set(id,res.updated_at);
  if(id==="main_v1_roster_master")educationRosterCache=null;
  return updated;
}
class StoreQuery {
  constructor(mode,table,data=null){this.mode=mode;this.table=table;this.payload=data;
    this.conditions={};this.columns="*";this.isSingle=false;}
  select(cols="*"){
    this.columns=cols;
    if(this.mode==="update"||this.mode==="insert"||this.mode==="upsert")return this;
    return this;
  }
  eq(k,v){if(k==="id")this.conditions.id=v;
    else if(k==="updated_at")this.conditions.expected=v;
    return this;}
  is(k,v){if(k==="updated_at"&&v===null)this.conditions.expected=null;return this;}
  in(k,v){if(k==="id")this.conditions.id=v;return this;}
  ifUnchanged(version){if(this.mode==="select"&&typeof version==="string")this.conditions.ifUnchanged=version;return this;}
  maybeSingle(){this.isSingle=true;return this.execute();}
  single(){this.isSingle=true;return this.execute();}
  async execute(){
    if(this.mode==="select")return this.executeOriginal();
    return protectWrite(()=>this.executeOriginal());
  }
  async executeOriginal(){
    if(this.table!=="hanyang_safety_store")
      return {data:null,error:failure("허용되지 않은 데이터 테이블입니다.",403)};
    try{
      if(this.mode==="select")return await findRows(this.conditions,this.columns,this.isSingle);
      if(this.mode==="insert")
        return {data:null,error:failure("기존 자료 행이 없는 신규 생성은 아직 지원하지 않습니다.",403)};
      if(this.mode==="update"){
        if(typeof this.conditions.id!=="string")throw failure("수정할 행 식별자가 필요합니다.",400);
        const id=this.conditions.id,expected=this.conditions.expected;
        if(!expected)throw failure("업데이트 버전 정보가 누락되어 저장을 차단했습니다.",409);
        const cached=fullRows.get(id);
        // For the two versioned modules the server write itself checks live
        // permissions and the exact expected revision atomically. Do not
        // duplicate that check with a separate read of the same snapshot.
        const useCached=!!deltaKey(id)&&cached?.updated_at===expected&&cached.redacted_for_education!==true;
        const base=useCached?cached:await fetchRow(id);
        if(!base)throw failure("수정할 데이터가 없습니다.",404);
        if(base.updated_at!==expected)return {data:[],error:null};
        let updated;
        const merge=(id==="main_v1_roster_master"||id==="main_v1_edu_schedule")&&String(this.columns).split(",").map(s=>s.trim()).includes("merged");
        try{updated=await writeOne({...this.payload,id:base.id},expected,{merge});}
        catch(e){
          // Keep the existing UI's conflict/auto-save pause behavior.
          if(useCached&&e.status===409)return {data:[],error:null};
          throw e;
        }
        return {data:[selectColumns(updated,this.columns)],error:null};
      }
      if(this.mode==="upsert"){
        const raws=Array.isArray(this.payload)?this.payload:[this.payload];
        if(raws.every(r=>/^main_v10_(meta|chunk_\d+)$/.test(r?.id||""))){
          const updated=await writeSafetyBatch(raws);
          return {data:updated.map(r=>selectColumns(r,this.columns)),error:null};
        }
        const updated=[];
        for(const row of raws)updated.push(await writeOne(row,null));
        return {data:updated.map(r=>selectColumns(r,this.columns)),error:null};
      }
      throw failure("지원하지 않는 DB 동작입니다.",400);
    }catch(e){return {data:null,error:e};}
  }
  then(onFulfilled,onRejected){return this.execute().then(onFulfilled,onRejected);}
}
function channel(){
  // No direct browser Realtime stream: authenticated refresh via protected requests.
  const obj={on(){return obj;},subscribe(){return obj;}};
  return obj;
}
async function rpc(name,args={}){
  if(name==="she_education_roster_v2"){
    let task=null;
    try{
      if(!educationRosterPending){
        const epoch=sessionEpoch,session=token,cached=educationRosterCache;
        educationRosterPending=(async()=>{
          let res=await request("store","store_education_roster",
            cached?.view?{if_updated_at:cached.updated_at,if_view:cached.view,delta_v1:true,delta_v2:true}:{});
          if(epoch!==sessionEpoch||session!==token)
            throw failure("로그인 세션이 변경되었습니다.",401);
          if(res.not_modified && cached && educationRosterCache===cached && cached.updated_at===res.updated_at && cached.view && cached.view===res.view)
            return {data:cached.workers,not_modified:true,updated_at:cached.updated_at,view:cached.view,error:null};
          if(res.delta){
            const base=cached&&educationRosterCache===cached&&cached.view===res.view?{id:"main_v1_roster_master",items:cached.workers,documents:[],users:[],updated_at:cached.updated_at}:null;
            const updated=applyReadDelta(base,res.delta,"main_v1_roster_master");
            if(updated){
              educationRosterCache={workers:updated.items,updated_at:updated.updated_at,view:res.view};
              return {data:updated.items,not_modified:false,updated_at:updated.updated_at,view:res.view,error:null};
            }
            res=await request("store","store_education_roster");
            if(epoch!==sessionEpoch||session!==token)throw failure("로그인 세션이 변경되었습니다.",401);
          }
          if(res.not_modified){
            const full=await request("store","store_education_roster");
            if(epoch!==sessionEpoch||session!==token)
              throw failure("로그인 세션이 변경되었습니다.",401);
            educationRosterCache={workers:full.workers||[],updated_at:full.updated_at,view:full.view};
          }else educationRosterCache={workers:res.workers||[],updated_at:res.updated_at,view:res.view};
          return {data:educationRosterCache.workers,not_modified:false,updated_at:educationRosterCache.updated_at,view:educationRosterCache.view,error:null};
        })();
      }
      task=educationRosterPending;
      return await task;
    }catch(e){return {data:null,error:e};}
    finally{if(educationRosterPending===task)educationRosterPending=null;}
  }
  if(name==="she_confirm_iris"){
    try{
      const res=await extensionRequest("iris_confirm",{
        event_id:args.p_event_id,expected_updated_at:args.p_expected_updated_at,outcomes:args.p_outcomes});
      educationRosterCache=null;
      fullRows.delete("main_v1_edu_schedule");fullRows.delete("main_v1_roster_master");
      return {data:res,error:null};
    }catch(e){return {data:null,error:e};}
  }
  if(name==="she_confirm_education_v2"){
    try{
      const res=await request("store","store_confirm_education",{
        event_id:args.p_event_id,expected_updated_at:args.p_expected_updated_at,
        attendance:args.p_attendance
      });
      educationRosterCache=null;
      return {data:res,error:null};
    }catch(e){return {data:null,error:e};}
  }
  if(name==="she_delete_completed_education"){
    try{
      const res=await extensionRequest("education_delete_completed",{
        event_id:args.p_event_id,expected_updated_at:args.p_expected_updated_at,confirm_delete:args.p_confirm_delete
      });
      const id="main_v1_edu_schedule",epoch=sessionEpoch,session=token;
      const pending=pendingRows.get(id);
      if(pending){try{await pending;}catch{}}
      if(epoch!==sessionEpoch||session!==token)throw failure("로그인 세션이 변경되었습니다. 삭제 결과를 다시 확인하세요.",401);
      fullRows.delete(id);versions.delete(id);
      return {data:res,error:null};
    }catch(e){return {data:null,error:e};}
  }
  if(name==="she_confirm_education_details"){
    try{
      const res=await extensionRequest("education_confirm_details",{
        event_id:args.p_event_id,expected_updated_at:args.p_expected_updated_at,
        attendance:args.p_attendance,details:args.p_details
      });
      educationRosterCache=null;
      return {data:res,error:null};
    }catch(e){return {data:null,error:e};}
  }
  return {data:null,error:failure("허용되지 않은 데이터 함수입니다.",403)};
}
async function extensionRequest(action,data={}){
  const epoch=sessionEpoch,session=token;
  const result=await request("extension",action,data);
  if(epoch!==sessionEpoch||session!==token)throw failure("로그인 세션이 변경되었습니다.",401);
  return result;
}
async function scopedEducationRoster(scope,version,view,workers){
  const cached=typeof version==="string"&&typeof view==="string"&&Array.isArray(workers);
  const res=await extensionRequest("education_scoped_roster",{scope,...(version&&view?{if_updated_at:version,if_view:view,...(cached?{delta_v2:true}:{})}:{})});
  if(!res.delta)return res;
  const base=cached&&res.view===view?{id:"main_v1_roster_master",items:workers,documents:[],users:[],updated_at:version}:null;
  const updated=applyReadDelta(base,res.delta,"main_v1_roster_master");
  if(updated)return {workers:updated.items,updated_at:updated.updated_at,view:res.view};
  // Missing/invalid base must never be interpreted as an empty roster.
  return extensionRequest("education_scoped_roster",{scope});
}
// One HTTP path for module pages that talk to their own Edge Function (법령, 재발방지, 현장기준 등).
// The module keeps its own state checks through isCurrent(); a 401/403 calls onDenied() so the
// module re-runs its access check. Responses are parsed as JSON unless binary is "blob" or true.
async function edgeCall(name,o={}){
  if(!/^she-v24-[a-z0-9-]+$/.test(String(name)))throw Error("지원하지 않는 서버 기능입니다.");
  const bearer=readTab(STORAGE_KEY);if(!bearer)throw Error(o.loginMessage||"로그인이 필요합니다.");
  const ctl=new AbortController(),outer=o.signal;
  if(outer){if(outer.aborted)ctl.abort();else outer.addEventListener("abort",()=>ctl.abort(),{once:true});}
  const timer=o.timeoutMs?setTimeout(()=>ctl.abort(),o.timeoutMs):null;
  const stale=o.staleMessage||"접속 권한이 변경되었습니다.";
  const current=()=>readTab(STORAGE_KEY)===bearer&&(!o.isCurrent||!!o.isCurrent());
  try{
    const headers={Authorization:"Bearer "+bearer};let body=o.body;
    if(o.json!==undefined){headers["Content-Type"]="application/json";body=JSON.stringify(o.json);}
    else if(o.contentType)headers["Content-Type"]=o.contentType;
    const query=o.query?"?"+new URLSearchParams(o.query):"";
    const res=await fetch(ENDPOINT+name+query,{method:"POST",headers,body,credentials:"omit",signal:ctl.signal});
    if(!current())throw Error(stale);
    if(!res.ok){let e;try{e=await res.json();}catch{}if((res.status===401||res.status===403)&&typeof o.onDenied==="function")o.onDenied(res.status);throw Error(e?.error||o.failMessage||"서버 요청 실패");}
    const value=o.binary==="blob"?await res.blob():o.binary?new Uint8Array(await res.arrayBuffer()):await res.json();
    if(!current())throw Error(stale);
    return value;
  }finally{if(timer)clearTimeout(timer);}
}
const healthFollowup=Object.freeze({
  candidates:()=>extensionRequest("health_candidates"),
  list:(offset=0,active=false,search="",filter="")=>extensionRequest("health_list",{offset,active,search,filter}),
  summary:()=>extensionRequest("health_summary"),
  history:(case_id,offset=0)=>extensionRequest("health_history",{case_id,offset}),
  flags:()=>extensionRequest("health_flags"),
  append:data=>protectWrite(()=>extensionRequest("health_append",data)),
  remove:data=>protectWrite(()=>extensionRequest("health_delete",data))
});
const client=Object.freeze({
  from(table){
    return {
      select(cols="*"){const q=new StoreQuery("select",table);return q.select(cols);},
      update(data){return new StoreQuery("update",table,data);},
      insert(data){return new StoreQuery("insert",table,data);},
      upsert(data){return new StoreQuery("upsert",table,data).execute();}
    };
  },
  rpc:(name,args)=>["she_confirm_iris","she_confirm_education_v2","she_confirm_education_details","she_delete_completed_education"].includes(name)?protectWrite(()=>rpc(name,args)):rpc(name,args),channel
});
window.SHESEC=Object.freeze({
  statistics:(month)=>request("statistics","monthly",{month}),
  homeSummary:()=>request("statistics","home",{}),
  performance:(action,data)=>["candidates","worker_history","accident_list","accident_detail","penalty_list","penalty_detail"].includes(action)?request("performance",action,data):protectWrite(()=>request("performance",action,data)),
  nonconformity:(action,data)=>["list","detail"].includes(action)?request("nonconformity",action,data):protectWrite(()=>request("nonconformity",action,data)),
  community:(action,data)=>["list","detail"].includes(action)&&data?.count_view!==true?request("community",action,data):protectWrite(()=>request("community",action,data).finally(dropHomeNotice)),
  edge:edgeCall,client,rosterSplit,educationSplit,healthFollowup,securityAdmin,otp,educationScoped:Object.freeze({
    read:(scope,version)=>extensionRequest("education_scoped_read",{scope,...(version?{if_updated_at:version}:{})}),
    roster:scopedEducationRoster,
    save:(scope,expected_updated_at,values)=>protectWrite(()=>extensionRequest("education_scoped_save",{scope,expected_updated_at,values}))
  }),refresh,guard,login,register,logout,users,connectedUsers,adminAccessSnapshot,securityEvents,setUser,approveAccount,editAccountProfile,deleteUser,
  maintenance,registrationStatus,setRegistration,changePassword,
  importSafetyDocument:(...args)=>protectWrite(()=>importSafetyDocument(...args)),
  saveSafetySnapshot:(...args)=>protectWrite(()=>saveSafetySnapshot(...args)),
  deleteSafetyDocument:(...args)=>protectWrite(()=>deleteSafetyDocument(...args)),
  riskSnapshotCached,riskSnapshotVerified,
  permit:(p,m)=>permitted(p,m,false),
  canWrite:(p,m)=>permitted(p,m,true),
  get profile(){return profile;},
  get realtimeReady(){return rtProof;},
  get syncReady(){return rtSyncProof;},
  // Routine (timer) permission re-checks are skipped while the realtime channel is proven:
  // permission changes and revocations arrive there and trigger an immediate check.
  // A full server check still runs at least every ROUTINE_CHECK_MS.
  routineCheckDue:()=>!rtProof||!profile||Date.now()-verifiedAt>=ROUTINE_CHECK_MS,
  onReadyFor:async m=>(await guard(m,true)).ok
});
// 12단계: developer-tools shortcuts. Browsers cannot reliably detect or stop every way of
// opening developer tools (browser menu, tools opened before the page, remote debugging), so
// this only handles clearly identified shortcut key presses, event-driven (no polling, no
// debugger loops). The server decides what happens: it reads the account from the session
// token (never from this script), skips exempt accounts, and may block the account and end
// every session. Editing this script can only stop reports; it cannot unblock or exempt anyone.
(()=>{
  const POLICY_KEY="she_v24_devtools_policy",DEV_KEY="ehs_dev_device",TTL=600000;
  const page=(location.pathname.split("/").pop()||"index.html").toLowerCase().replace(/[^a-z0-9_.-]/g,"").slice(0,60)||"index.html";
  let policy=null,fetching=null,ending=false;const sent=new Set();
  const tag=()=>token?token.slice(-16):"";
  const fresh=v=>v&&v.t===tag()&&Date.now()-v.at<TTL;
  function cached(){
    if(policy&&policy.t===tag())return policy;
    try{const v=JSON.parse(sessionStorage.getItem(POLICY_KEY)||"null");if(v&&v.t===tag()){policy=v;return v;}}catch{}
    return null;
  }
  function remember(v){
    policy={enabled:v.enabled!==false,exempt:v.exempt===true,t:tag(),at:Date.now()};
    try{sessionStorage.setItem(POLICY_KEY,JSON.stringify(policy));}catch{}
    // Only used before login (where nothing is reported) so the owner's own browser keeps F12.
    try{if(policy.exempt)localStorage.setItem(DEV_KEY,"1");else localStorage.removeItem(DEV_KEY);}catch{}
  }
  function loadPolicy(){
    // The page's own "me" request is already bringing the policy; receive() falls back if it does not.
    if(!token||fetching||policyRequested||fresh(cached()))return fetching;
    const t=tag();
    fetching=request("auth","devtools_policy").then(r=>{if(t===tag())remember(r);}).catch(()=>{}).finally(()=>{fetching=null;});
    return fetching;
  }
  policyRelay={
    needed:()=>!!token&&!fetching&&!fresh(cached()),
    receive:v=>{
      policyRequested=false;
      if(v&&typeof v.enabled==="boolean")remember(v);else void loadPolicy();
    }
  };
  function allowed(){
    if(!token){try{return localStorage.getItem(DEV_KEY)==="1";}catch{return false;}}
    const p=cached();
    if(!fresh(p))void loadPolicy();
    return !!p&&(p.exempt||!p.enabled);
  }
  function editable(t){
    return !!t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName||""));
  }
  function classify(e){
    const code=e.code||"",key=String(e.key||"").toLowerCase();
    if(code==="F12"||key==="f12")return "f12";
    // e.code is the physical key, so Korean input mode and macOS Option characters still match.
    const letter=/^Key[A-Z]$/.test(code)?code.slice(3).toLowerCase():key.length===1?key:"";
    const c=e.ctrlKey,m=e.metaKey,a=e.altKey,s=e.shiftKey;
    if(c&&s&&!a&&!m&&["i","j","c"].includes(letter))return "ctrl_shift_"+letter;
    if(c&&!s&&!a&&!m&&letter==="u")return editable(e.target)?"ctrl_u_editable":"ctrl_u";
    if(m&&a&&!c&&["i","j","c","u"].includes(letter))return "cmd_opt_"+letter;
    if(m&&s&&!a&&!c&&letter==="c")return "cmd_shift_c";
    return null;
  }
  function showBlocked(){
    if(ending)return;ending=true;
    try{if(activityKey())writeLocal(activityKey(),0);}catch{}
    reset();
    const paint=()=>{
      let shield=document.getElementById("sheSecurityBlock");
      if(!shield){
        shield=document.createElement("div");shield.id="sheSecurityBlock";shield.setAttribute("role","alert");
        shield.style.cssText="position:fixed;inset:0;z-index:2147483647;background:#f8fafc;display:grid;place-items:center;padding:24px;text-align:center;color:#7f1d1d;font:700 16px/1.7 sans-serif;";
        const box=document.createElement("div");
        const msg=document.createElement("p");msg.textContent="보안 정책에 따라 개발자 도구 실행 시도가 감지되어 계정 접속이 차단되었습니다.";
        const sub=document.createElement("p");sub.style.cssText="font-weight:400;color:#334155;font-size:14px";sub.textContent="실수로 누른 경우 최고관리자에게 확인을 요청하면 기존 권한 그대로 복구할 수 있습니다.";
        const link=document.createElement("a");link.href="./index.html";link.textContent="처음 화면으로";
        box.append(msg,sub,link);shield.append(box);document.body.append(shield);
      }
      for(const child of document.body.children)if(child!==shield)child.inert=true;
    };
    if(document.body)paint();else document.addEventListener("DOMContentLoaded",paint,{once:true});
  }
  async function report(signal){
    if(!token||sent.has(signal)||ending)return;
    sent.add(signal);
    try{
      const r=await request("auth","devtools_signal",{signal,module:page});
      if(r?.status==="blocked")showBlocked();
      else if(r?.status==="exempt")remember({enabled:true,exempt:true});
      else if(r?.status==="disabled")remember({enabled:false,exempt:false});
    }catch(e){
      // Already blocked or signed out elsewhere: the normal session check ends this tab.
      if(e?.status!==401&&e?.status!==403)sent.delete(signal);
    }
  }
  window.addEventListener("keydown",e=>{
    if(!e.isTrusted)return;
    const signal=classify(e);
    if(!signal||allowed())return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat)void report(signal);
  },true);
  // Browser automation flag (Playwright/Selenium set navigator.webdriver). Recorded only.
  function automation(){
    try{
      if(navigator.webdriver!==true||!token)return;
      const k="she_v24_webdriver_reported:"+tag();
      if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,"1");void report("webdriver");
    }catch{}
  }
  document.addEventListener("she:authorized",()=>{void loadPolicy();automation();});
  document.addEventListener("she:session-reset",()=>{policy=null;sent.clear();try{sessionStorage.removeItem(POLICY_KEY);}catch{}});
  const later=()=>setTimeout(()=>{if(token&&profile){void loadPolicy();automation();}},4000);
  if(document.readyState==="complete")later();else window.addEventListener("load",later,{once:true});
})();
// Static-file cache for versioned scripts/styles (sw.js). Pages and server data are never cached.
(()=>{
  try{
    // Local test servers opt in per tab (qa/static-cache-browser.mjs); the live site is https.
    if(!("serviceWorker" in navigator)||!(location.protocol==="https:"||sessionStorage.getItem("ehs_sw_test")==="1"))return;
    const register=()=>navigator.serviceWorker.register(new URL("./sw.js",location.href).href,{scope:"./"}).catch(()=>{});
    if(document.readyState==="complete")register();else window.addEventListener("load",register,{once:true});
  }catch{}
})();
// Warm-up of rarely used Edge Functions. The first request a new server worker serves
// is slower (12-18 logs, Seoul: first-after-boot p95 1.9 s, warm p95 0.4 s). A CORS
// preflight-only OPTIONS request (no token, no body, answered 204 without any database
// work) starts the worker while the user is still on the menu or the page is loading.
(()=>{
  const PAGES={"site-standards.html":"site-standards","recurrence.html":"recurrence-v2","nonconformity.html":"nonconformity-v2",
    "performance.html":"performance","performance-detail.html":"performance","statistics.html":"statistics","community.html":"community",
    "notices.html":"notices","law.html":"law","national-law.html":"national-law","kosha-resources.html":"kosha-resources",
    "health_followup.html":"extension-v2"};
  const KEY="she_v24_warm",GAP=240000;
  const warm=fn=>{
    try{
      if(!fn||!token)return;
      const seen=JSON.parse(sessionStorage.getItem(KEY)||"{}"),now=Date.now();
      if(now-Number(seen[fn]||0)<GAP&&now>=Number(seen[fn]||0))return;
      seen[fn]=now;sessionStorage.setItem(KEY,JSON.stringify(seen));
      void fetch(ENDPOINT+"she-v24-"+fn,{method:"OPTIONS",mode:"cors",credentials:"omit",referrerPolicy:"no-referrer"}).catch(()=>{});
    }catch{}
  };
  const pageOf=href=>{try{const u=new URL(href,location.href);return u.origin===location.origin?u.pathname.split("/").pop():"";}catch{return "";}};
  // Menu pages navigate with buttons, so they warm the modules they lead to.
  const MENUS={"safety_menu.html":["nonconformity-v2","recurrence-v2"],"health_menu.html":["extension-v2"],
    "performance.html":["performance"],"ehs-preview.html":["site-standards","law","national-law","kosha-resources","community"]};
  const here=pageOf(location.href);
  warm(PAGES[here]);
  const menuWarm=()=>{for(const fn of MENUS[here]||[])warm(fn);};
  if(MENUS[here])document.addEventListener("she:authorized",menuWarm,{once:true}),setTimeout(menuWarm,1500);
  const onIntent=e=>{const a=e.target?.closest?.("a[href]");if(a)warm(PAGES[pageOf(a.getAttribute("href"))]);};
  for(const t of ["pointerover","touchstart","focusin"])document.addEventListener(t,onIntent,{capture:true,passive:true});
})();
// Minimal usage analytics (PostHog). One page-view event per page load with the
// page path, the account role and load timings, plus uncaught script errors
// ($exception: error type, a scrubbed message and file:line frames of this site's
// own scripts, at most 5 per page). No names, login IDs, account IDs, worker,
// health or education data, no autocapture, no session recording, and no
// third-party script (the request goes to the host allowed in each page's CSP).
// Honours Do Not Track. Any failure is ignored and never affects the page.
(()=>{
  const KEY="phc_sizrPpJM2LT7skaysFh4bE3duBDk2cBu3ssimHWBf8e9";
  const HOST="https://us.i.posthog.com";
  const ID_KEY="ehs_analytics_anon_id";
  try{
    if(navigator.doNotTrack==="1"||window.doNotTrack==="1"||location.protocol!=="https:")return;
    let id=null;
    try{id=localStorage.getItem(ID_KEY);}catch{}
    if(typeof id!=="string"||!/^[0-9a-f-]{36}$/.test(id)){
      id=crypto.randomUUID();try{localStorage.setItem(ID_KEY,id);}catch{}
    }
    const path=location.pathname.slice(0,200);
    const roleOf=()=>["super_admin","admin","viewer_admin","worker"].includes(profile?.role)?profile.role:"unknown";
    const base=()=>({
      distinct_id:id,$process_person_profile:false,
      $current_url:location.origin+path,$pathname:path,$host:location.host,
      $screen_width:screen.width,$screen_height:screen.height,
      mobile:matchMedia("(max-width: 767px)").matches,role:roleOf()
    });
    const post=(event,props)=>{
      try{
        void fetch(HOST+"/i/v0/e/",{method:"POST",mode:"cors",credentials:"omit",keepalive:true,
          referrerPolicy:"no-referrer",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({api_key:KEY,event,properties:{...base(),...props},timestamp:new Date().toISOString()})}).catch(()=>{});
      }catch{}
    };
    const send=()=>{
      try{
        const nav=performance.getEntriesByType?.("navigation")?.[0];
        const ms=v=>Number.isFinite(v)&&v>=0?Math.round(v):null;
        post("$pageview",{
          load_ms:ms(nav?.loadEventEnd),dom_ready_ms:ms(nav?.domContentLoadedEventEnd),
          ttfb_ms:ms(nav?.responseStart),transfer_kb:nav?Math.round((nav.transferSize||0)/1024):null
        });
      }catch{}
    };
    // After load and the first account check, off the critical path.
    const later=()=>setTimeout(()=>(window.requestIdleCallback||setTimeout)(send),3000);
    if(document.readyState==="complete")later();else window.addEventListener("load",later,{once:true});

    // Uncaught errors. The message is scrubbed: quoted text (which can hold data,
    // e.g. JSON parse errors) and long digit runs are masked, and it is cut to 200
    // characters. Only frames from this site's own files are kept, without query.
    const seen=new Set();let sent=0;
    const scrub=m=>String(m||"").replace(/(["'`])(?:(?!\1)[^\n]){0,500}\1/g,(q,c)=>/^.[A-Za-z_$][\w$.]{0,40}.$/.test(q)?q:c+"…"+c)
      .replace(/\d{6,}/g,"#").replace(/\s+/g," ").trim().slice(0,200);
    const frames=stack=>{
      const out=[];
      for(const line of String(stack||"").split("\n")){
        const m=line.match(/(?:at\s+(?:(.*?)\s+\()?|^(.*?)@)(https?:\/\/[^\s)]+?):(\d+):(\d+)\)?\s*$/);
        if(!m)continue;
        let u;try{u=new URL(m[3]);}catch{continue;}
        if(u.origin!==location.origin)continue;
        out.push({filename:u.pathname.slice(0,200),function:String(m[1]||m[2]||"?").slice(0,80),
          lineno:+m[4],colno:+m[5],in_app:true,platform:"web:javascript"});
        if(out.length>=10)break;
      }
      return out.reverse();
    };
    const report=(err,fallback,kind)=>{
      try{
        if(sent>=5)return;
        const type=String(err?.name||(err instanceof Error?"Error":kind)).slice(0,60);
        const value=scrub(err?.message??fallback);
        if(!value||value==="Script error.")return;
        const fr=frames(err?.stack);
        if(!fr.length&&fallback?.filename){
          let u;try{u=new URL(fallback.filename);}catch{}
          if(!u||u.origin!==location.origin)return;
          fr.push({filename:u.pathname.slice(0,200),function:"?",lineno:fallback.lineno|0,colno:fallback.colno|0,in_app:true,platform:"web:javascript"});
        }
        if(!fr.length)return;
        const key=type+value+fr[fr.length-1].filename+fr[fr.length-1].lineno;
        if(seen.has(key))return;seen.add(key);sent++;
        post("$exception",{$exception_list:[{type,value,mechanism:{type:kind,handled:false,synthetic:false},
          stacktrace:{type:"raw",frames:fr}}],$exception_level:"error"});
      }catch{}
    };
    window.addEventListener("error",e=>{
      if(!(e instanceof ErrorEvent))return; // resource load errors carry no script error
      report(e.error,{message:e.message,filename:e.filename,lineno:e.lineno,colno:e.colno},"onerror");
    });
    window.addEventListener("unhandledrejection",e=>{
      const r=e.reason;
      if(r instanceof Error)report(r,null,"onunhandledrejection");
    });
  }catch{}
})();
})();

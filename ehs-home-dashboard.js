/* EHS main screen: date chip, banner shortcuts and the site dashboard.
   - Never loads module data sets. It reads one small server summary
     (counts only, the same for every approved account; cached 60 s on the
     server and 5 min in this tab).
   - Shows "-" when a value is unavailable; never invents numbers.
   - The notice bar reads the 커뮤니티 공지사항 list and shows its newest post.
   - All text is written with textContent. */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const CACHE_KEY="ehs_home_summary_v2",CACHE_MS=5*60*1000;
let seq=0,loading=null,lastAccount="",failedAt=0;
const RETRY_MS=60*1000;

function paintDate(){
 const el=$("sheHomeDateText");if(!el)return;
 try{
  const parts=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",weekday:"short"}).formatToParts(new Date());
  const v=t=>parts.find(p=>p.type===t)?.value||"";
  el.textContent=`${v("year")}. ${v("month")}. ${v("day")} (${v("weekday")})`;
 }catch(_){el.textContent=new Date().toLocaleDateString("ko-KR");}
}
function bindShortcuts(){
 document.querySelectorAll("#shePortal [data-she-shortcut]").forEach(btn=>btn.addEventListener("click",()=>{
  // Delegate to the module card so the existing permission checks and routing apply unchanged.
  document.querySelector(`#shePortal .she-modules [data-she-module="${btn.dataset.sheShortcut}"]`)?.click();
 }));
}
const fmt=n=>Number.isFinite(n)&&n>=0?Math.round(n).toLocaleString("ko-KR"):"-";
function setKpi(key,value,allowed){
 const card=document.querySelector(`#sheHomeDashboard [data-kpi="${key}"]`);if(!card)return;
 const out=card.querySelector("[data-kpi-value]");
 card.classList.toggle("is-locked",!allowed);card.classList.toggle("is-empty",allowed&&fmt(value)==="-");
 out.textContent=allowed?fmt(value):"권한 없음";
 if(!allowed)out.style.fontSize="15px";else out.style.removeProperty("font-size");
}
function listRows(panel,rows,emptyText){
 const box=document.querySelector(`#sheHomeDashboard [data-panel="${panel}"]`);if(!box)return;
 const ul=box.querySelector("[data-list]"),empty=box.querySelector("[data-empty]");
 ul.replaceChildren();
 for(const r of rows){
  const li=document.createElement("li");
  if(r.time){const t=document.createElement("span");t.className="she-home-time";t.textContent=r.time;li.append(t);}
  const label=document.createElement("span");label.textContent=r.label;label.style.flex="1";li.append(label);
  if(r.value!==undefined){const b=document.createElement("span");b.className="she-home-badge"+(r.warn?" is-warn":"");b.textContent=r.value;li.append(b);}
  ul.append(li);
 }
 if(empty&&emptyText)empty.textContent=emptyText;
}
const arr=v=>Array.isArray(v)?v:[];
const num=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
const str=(v,max=40)=>typeof v==="string"?v.slice(0,max):"";
const WX=new Set(["clear","partly","cloudy","rain","snow","sleet"]);
function paintWeather(w){
 // Fixed site: 경기도 평택시 고덕동 (KMA grid 61/115). Values come only from the server summary.
 const ok=w&&typeof w==="object"&&WX.has(w.condition);
 const box=document.querySelector("#sheHomeDashboard .she-home-weather");
 const one=v=>typeof v==="number"&&Number.isFinite(v)?(Math.round(v*10)/10).toLocaleString("ko-KR",{maximumFractionDigits:1}):"-";
 if(box)box.dataset.condition=ok?w.condition:"unknown";
 const set=(sel,t)=>{const e=document.querySelector(`#sheHomeDashboard [${sel}]`);if(e)e.textContent=t;};
 set("data-wx-temp",ok?one(w.temp):"-");set("data-wx-label",ok?str(w.label,12)||"-":"-");
 set("data-wx-wind",ok?one(w.wind):"-");set("data-wx-hum",ok&&num(w.humidity)!==null?String(Math.round(w.humidity)):"-");
 set("data-wx-note","경기도 평택시 고덕동 · "+(ok&&str(w.observed_at,5)?"기상청 "+str(w.observed_at,5)+" 실황":"기상 정보 확인 중"));
 const chip=document.querySelector("#shePortal [data-wx-chip]");
 if(chip)chip.textContent=ok&&num(w.temp)!==null?`${str(w.label,12)} ${one(w.temp)}°C${num(w.wind)!==null?" · 풍속 "+one(w.wind)+" m/s":""}`:"현장 기상정보";
}
// 패널티 대상자 (실적 > 패널티관리와 같은 기준): 업체명 · 공종 · 이름 · 1OUT/2OUT.
// The server sends names only to accounts with the penalty read permission.
function paintPenalties(p,msg){
 const box=document.querySelector('#sheHomeDashboard [data-panel="penalty"]');if(!box)return;
 const ul=box.querySelector("[data-list]"),empty=box.querySelector("[data-empty]"),count=box.querySelector("[data-count]");
 ul.replaceChildren();if(count)count.textContent="";
 if(!p||typeof p!=="object"){if(empty)empty.textContent=msg||"패널티 현황을 불러오지 못했습니다.";return;}
 if(p.allowed!==true){if(empty)empty.textContent="패널티 열람 권한이 있는 계정만 볼 수 있습니다.";return;}
 const rows=arr(p.rows);
 for(const r of rows){
  if(!r||typeof r!=="object")continue;
  const li=document.createElement("li"),who=document.createElement("span"),name=document.createElement("strong"),meta=document.createElement("small");
  who.className="she-home-pen-who";name.textContent=str(r.name)||"이름 미확인";
  meta.textContent=[str(r.company,60)||"업체 미지정",str(r.trade,60)||"공종 미지정"].join(" · ");
  who.append(name,meta);
  const level=r.level==="2OUT"?"2OUT":"1OUT",b=document.createElement("span");
  b.className="she-home-badge she-home-pen-badge"+(r.held===true?" is-held":level==="1OUT"?" is-out1":" is-out2");
  b.textContent=r.held===true?level+" · 지속관리":level;
  li.append(who,b);ul.append(li);
 }
 const total=num(p.total);
 if(count&&total!==null)count.textContent=fmt(total)+"명";
 if(empty)empty.textContent="현재 패널티 대상자가 없습니다.";
}
function renderPending(msg="집계 연결 준비중입니다."){
 // No summary available: keep the layout, show "-" and never a made-up number.
 for(const k of ["active","todayEducation","monthAccidents","healthTargets"]){const c=document.querySelector(`#sheHomeDashboard [data-kpi="${k}"]`);if(!c)continue;c.classList.remove("is-locked");c.classList.add("is-empty");const o=c.querySelector("[data-kpi-value]");o.textContent="-";o.style.removeProperty("font-size");}
 for(const k of ["schedule","expiring","findings"])listRows(k,[],msg);
 paintPenalties(undefined,msg);
 paintWeather(null);
 listRows("alerts",[{label:"정기교육 미이수",value:"-"},{label:"교육 만료 도래",value:"-"},{label:"유소견자 확인",value:"-"}]);
 const a=$("sheHomeAsOf");if(a)a.textContent=msg==="집계 연결 준비중입니다."?"집계 연결 준비중":"집계 조회 실패 · 잠시 후 다시 시도합니다";
}
function render(s){
 const roster=s&&typeof s.roster==="object"?s.roster:null;
 const edu=s&&typeof s.education==="object"?s.education:null;
 const perf=s&&typeof s.performance==="object"?s.performance:null;
 const health=s&&typeof s.health==="object"?s.health:null;
 setKpi("active",num(roster?.active),true);
 setKpi("todayEducation",num(edu?.today_count),true);
 setKpi("monthAccidents",num(perf?.month_accidents),true);
 setKpi("healthTargets",num(health?.active_cases),true);
 listRows("schedule",edu?arr(edu.today).slice(0,5).map(e=>({time:str(e.time,5)||"-",label:str(e.title)||"교육",value:num(e.count)!==null?fmt(e.count)+"명":undefined})):[],edu?"오늘 등록된 교육 일정이 없습니다.":"집계를 불러오지 못했습니다.");
 const alerts=[];
 if(edu&&num(edu.regular_incomplete)!==null)alerts.push({label:"정기교육 미이수",value:fmt(edu.regular_incomplete)+"명",warn:edu.regular_incomplete>0});
 if(edu&&num(edu.expiring_count)!==null)alerts.push({label:"교육 만료 도래",value:fmt(edu.expiring_count)+"명",warn:edu.expiring_count>0});
 if(health&&num(health.active_cases)!==null)alerts.push({label:"유소견자 확인",value:fmt(health.active_cases)+"명"});
 listRows("alerts",alerts,s?"확인할 알림이 없습니다.":"집계를 불러오지 못했습니다.");
 paintPenalties(s?s.penalties:undefined);
 listRows("expiring",edu?arr(edu.expiring).slice(0,4).map(c=>({label:str(c.course)||"교육",value:(num(c.days)!==null?"D-"+c.days+" · ":"")+fmt(num(c.count))+"명",warn:num(c.days)!==null&&c.days<=7})):[],edu?"만료가 도래한 교육이 없습니다.":"집계를 불러오지 못했습니다.");
 listRows("findings",health?arr(health.groups).slice(0,4).map(g=>({label:str(g.label)||"관리 대상",value:fmt(num(g.count))+"명"})):[],health?"확인할 유소견자가 없습니다.":"집계를 불러오지 못했습니다.");
 paintWeather(s&&typeof s.weather==="object"?s.weather:null);
 const asOf=$("sheHomeAsOf");
 if(asOf)asOf.textContent=s?.as_of?`기준 ${str(s.as_of,10)}${s.generated_at?" "+str(s.generated_at,5):""}`:"";
}
function readCache(account){
 try{const c=JSON.parse(sessionStorage.getItem(CACHE_KEY)||"null");
  const age=Date.now()-c?.at;if(c&&c.account===account&&age>=0&&age<CACHE_MS&&c.data)return {data:c.data,age};}catch(_){}
 return null;
}
function writeCache(account,data){try{sessionStorage.setItem(CACHE_KEY,JSON.stringify({account,at:Date.now(),data}));}catch(_){}}
async function load(force=false){
 const sec=window.SHESEC,profile=sec?.profile;
 if(!profile||profile.status!=="approved"||document.body.classList.contains("she-locked"))return;
 const account=String(profile.id||profile.login_id||"")+":"+String(profile.role||"")+":"+JSON.stringify(profile.permissions||{});
 if(account!==lastAccount){
  // First run of this page: show this tab's last summary at once. The server itself reuses one
  // summary for 60 s, so only an older copy is asked for again (behind what is already shown).
  const first=!lastAccount;lastAccount=account;force=true;
  const kept=first&&readCache(account);
  if(kept){render(kept.data);if(kept.age<60*1000)return;}
 }
 const cached=!force&&readCache(account);if(cached){render(cached.data);return;}
 if(typeof sec.homeSummary!=="function"){renderPending();return;}
 if(loading)return loading;
 if(!force&&failedAt&&Date.now()-failedAt<RETRY_MS)return;
 const n=++seq;
 loading=(async()=>{try{const data=await sec.homeSummary();if(n!==seq)return;failedAt=0;writeCache(account,data);render(data);}
  catch(_){if(n===seq){failedAt=Date.now();renderPending("집계를 불러오지 못했습니다.");}}finally{loading=null;}})();
 return loading;
}
// 최신 공지 바: newest 커뮤니티 공지사항 by registration time. The board list puts
// pinned posts first, so the newest one is picked here, not taken from the top.
const NOTICE_MS=60*1000,NOTICE_NEW_MS=3*24*60*60*1000;
// Kept in this tab for a minute so going back and forth between menus asks once.
// she-v24-index.js drops it when a post is written here or a new one is announced.
const NOTICE_KEY="ehs_home_notice_v1";
let noticeSeq=0,noticeAccount="",noticeAt=0;
function keptNotice(account){
 try{const c=JSON.parse(sessionStorage.getItem(NOTICE_KEY)||"null"),age=Date.now()-c?.at;if(c&&c.account===account&&age>=0&&age<NOTICE_MS)return c;}catch(_){}
 return null;
}
function paintNotice(post,msg){
 const bar=$("sheHomeNotice");if(!bar)return;
 const at=post?Date.parse(post.created_at):NaN,known=Number.isFinite(at);
 bar.classList.toggle("is-empty",!post);
 bar.querySelector("[data-notice-title]").textContent=post?str(post.title,150)||"제목 없음":msg;
 bar.querySelector("[data-notice-new]").hidden=!known||Date.now()-at>=NOTICE_NEW_MS;
 const d=bar.querySelector("[data-notice-date]");
 if(!known){d.textContent="";d.removeAttribute("datetime");return;}
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(at));
 const v=t=>parts.find(p=>p.type===t).value;
 d.textContent=`${v("year")}. ${v("month")}. ${v("day")}`;d.dateTime=`${v("year")}-${v("month")}-${v("day")}`;
}
async function loadNotice(force=false){
 const sec=window.SHESEC,profile=sec?.profile;
 if(typeof sec?.community!=="function"||profile?.status!=="approved"||document.body.classList.contains("she-locked"))return;
 const account=String(profile.id||profile.login_id||"");
 if(!force&&account===noticeAccount&&Date.now()-noticeAt<NOTICE_MS)return;
 const first=account!==noticeAccount,n=++noticeSeq,kept=!force&&first&&keptNotice(account);noticeAccount=account;noticeAt=Date.now();
 if(kept){noticeAt=kept.at;paintNotice(kept.post,"등록된 공지사항이 없습니다.");return;}
 try{
  const r=await sec.community("list",{board:"announcements",offset:0,search:""});if(n!==noticeSeq)return;
  const newest=arr(r?.posts).reduce((a,p)=>!a||Date.parse(p.created_at)>Date.parse(a.created_at)?p:a,null);
  paintNotice(newest,"등록된 공지사항이 없습니다.");
  try{sessionStorage.setItem(NOTICE_KEY,JSON.stringify({account,at:Date.now(),post:newest&&{title:newest.title,created_at:newest.created_at}}));}catch(_){}
 }catch(_){if(n===noticeSeq&&first){paintNotice(null,"공지사항을 불러오지 못했습니다. 눌러서 게시판에서 확인하세요.");}}
}
function clearNotice(){noticeSeq++;noticeAccount="";noticeAt=0;try{sessionStorage.removeItem(NOTICE_KEY);}catch(_){}paintNotice(null,"공지 확인 중");}
function clear(){clearNotice();seq++;lastAccount="";failedAt=0;try{sessionStorage.removeItem(CACHE_KEY);}catch(_){}renderPending();}

// PC fit: scale the whole main screen uniformly so it uses ~90% of the window
// width and ends ~10% above the window bottom (person's request 2026-12-16).
// Uses CSS zoom on #shePortal only (settings dialog and modals live outside it).
// Readability floor (2026-12-18 audit): never below 90%. On short windows
// (1536x864 = 1920x1080 at 125%, 1366x768) the bottom margin shrinks to ~2%
// first; if it still does not fit, the page scrolls instead of shrinking text.
const FIT_KEY="she_v24_home_fit",FIT_MIN=1280,Z_MIN=.9,Z_MAX=1.6;
let fitFrame=0;
function resetFit(el){el.style.removeProperty("zoom");el.style.removeProperty("width");el.style.removeProperty("max-width");delete el.dataset.fitZoom;}
function fitPortal(){
 const el=$("shePortal");if(!el)return;
 const active=document.body.classList.contains("she-portal-active")&&!document.body.classList.contains("she-locked");
 if(window.innerWidth<FIT_MIN||!active||!("zoom" in el.style)){resetFit(el);return;}
 const vw=document.documentElement.clientWidth,vh=window.innerHeight;
 // Start from the zoom that fitted this window size last time: one layout pass instead of four.
 const size=vw+"x"+vh;let known=0;
 try{const m=/^(\d+x\d+):([\d.]+)$/.exec(localStorage.getItem(FIT_KEY)||"");if(m&&m[1]===size)known=Math.min(Z_MAX,Math.max(Z_MIN,Number(m[2])))||0;}catch(_){}
 let z=parseFloat(el.dataset.fitZoom)||known||1;
 for(let i=0;i<4;i++){
  el.style.setProperty("zoom",String(z));
  el.style.setProperty("width",Math.floor(vw*.9/z)+"px","important");
  el.style.setProperty("max-width","none","important");
  const r=el.getBoundingClientRect(),top=r.top+window.scrollY,natural=r.height/z;
  let target=vh*.9-top;
  if(target/natural<Z_MIN)target=vh*.98-top;
  const next=Math.min(Z_MAX,Math.max(Z_MIN,target/natural));
  if(Math.abs(next-z)<.005){z=next;break;}
  z=next;
 }
 el.style.setProperty("zoom",String(z));
 el.style.setProperty("width",Math.floor(vw*.9/z)+"px","important");
 el.dataset.fitZoom=String(z);
 if(z!==known)try{localStorage.setItem(FIT_KEY,size+":"+z);}catch(_){}
}
function scheduleFit(){cancelAnimationFrame(fitFrame);fitFrame=requestAnimationFrame(fitPortal);}
function init(){
 paintDate();bindShortcuts();renderPending();
 // While the page is still opening (locked, nothing shown yet, same signed-in tab) keep the last summary.
 const opening=()=>{try{return !lastAccount&&!!sessionStorage.getItem("she_v24_opaque_session_test");}catch(_){return false;}};
 new MutationObserver(()=>{if(document.body.classList.contains("she-locked")){if(!opening())clear();}else{void load();void loadNotice();}scheduleFit();}).observe(document.body,{attributes:true,attributeFilter:["class"]});
 document.addEventListener("she:session-reset",clear);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden){paintDate();void load();void loadNotice();}});
 if(!document.body.classList.contains("she-locked")){void load();void loadNotice();}
 // Back from the notice board (bfcache): show a post that was just written.
 window.addEventListener("pageshow",e=>{if(e.persisted)void loadNotice(true);});
 window.addEventListener("resize",scheduleFit);document.fonts?.ready?.then(scheduleFit);scheduleFit();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();

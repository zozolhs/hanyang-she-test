(()=>{"use strict";const $=id=>document.getElementById(id),fmt=n=>Number.isFinite(n)?n.toLocaleString("ko-KR"):"—";
let epoch=0,seq=0,profile=null,pending=null;
const nowMonth=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit"}).format(new Date()).slice(0,7);
const valid=m=>/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(m)&&m<=nowMonth();
function clear(){seq++;$("results").hidden=true;for(const id of ["safetyRows","healthRows","rosterRows","performanceRows","fiveRows","courseRows","regularRows"])$(id).replaceChildren();$("asOf").textContent="";}
function lock(text){epoch++;profile=null;clear();$("app").hidden=true;$("gateText").textContent=text;$("gate").hidden=false;window.SHEWorkspace?.clear();}
function msg(s,error=false){$("message").textContent=s;$("message").className="msg"+(error?" error":"");$("message").hidden=!s;}
async function verify(){if(pending)return pending;const e=epoch;const task=(async()=>{try{const r=await window.SHESEC.guard("statistics",true);if(e!==epoch)return false;if(!r.ok||r.profile?.role!=="super_admin"){lock("최고관리자 전용입니다.");return false;}profile=r.profile;window.SHEWorkspace?.apply(profile);$("gate").hidden=true;$("app").hidden=false;return true;}catch(_){if(e===epoch)lock("통계 접속 권한 확인 실패");return false;}})();pending=task;try{return await task;}finally{if(pending===task)pending=null;}}
function rows(id,values){const root=$(id);root.replaceChildren();for(const [label,value,unit] of values){const div=document.createElement("div");div.className="stats-line"+(typeof value==="string"?" unavailable":"");const l=document.createElement("span"),v=document.createElement("strong");l.textContent=label;v.textContent=typeof value==="string"?value:fmt(value)+(Number.isFinite(value)?unit||"":"");div.append(l,v);root.append(div);}}
const palette={navy:"#16286e",blue:"#397dbd",light:"#89b5dc",gray:"#7c8da2",red:"#dc2626",orange:"#ea580c",soft:"#dce5ef"};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const validCount=n=>Number.isFinite(n)&&n>=0;
function bars(id,title,values,unit){
 const root=$(id),fig=el("figure","stats-figure");fig.append(el("figcaption","stats-figure-title",title+" ("+unit+")"));
 const available=values.filter(x=>validCount(x[1]));
 if(!available.length){fig.append(el("p","stats-chart-empty","집계 자료 없음"));root.prepend(fig);return;}
 const max=Math.max(...available.map(x=>x[1]),0),step=Math.max(1,Math.ceil(max/4)),cap=step*4;
 const shell=el("div","stats-bar-shell"),axis=el("div","stats-axis"),plot=el("div","stats-plot"),grid=el("div","stats-gridlines"),cols=el("div","stats-bar-columns"),labels=el("div","stats-bar-labels");
 for(let i=4;i>=0;i--){axis.append(el("span","",fmt(i*step)));grid.append(el("i"));}
 cols.style.gridTemplateColumns=labels.style.gridTemplateColumns="repeat("+values.length+",minmax(0,1fr))";
 for(const [label,n,color] of values){const known=validCount(n),col=el("div","stats-bar-column"),stack=el("div","stats-bar-stack"),fill=el("div","stats-bar-fill");stack.style.height=(known?n/cap*100:0)+"%";fill.style.backgroundColor=palette[color]||palette.blue;stack.append(el("span","stats-bar-value",known?fmt(n):"—"),fill);col.append(stack);cols.append(col);labels.append(el("span","",label));}
 plot.append(grid,cols);shell.append(axis,plot,el("div"),labels);fig.append(shell);root.prepend(fig);
}
function pie(id,title,done,total){
 const root=$(id),fig=el("figure","stats-figure");fig.append(el("figcaption","stats-figure-title",title));
 if(!validCount(done)||!validCount(total)||done>total||total===0){fig.append(el("p","stats-chart-empty",total===0?"집계 대상 0명":"집계 자료 없음"));root.prepend(fig);return;}
 const share=done/total*100,body=el("div","stats-pie-body"),disk=el("div","stats-pie"),center=el("div","stats-pie-center");
 disk.style.background="conic-gradient("+palette.blue+" 0% "+share+"%, "+palette.soft+" "+share+"% 100%)";center.append(el("strong","",pct(done,total)),el("span","","이수율"));disk.append(center);const legend=el("div","stats-pie-legend");
 for(const [label,count,color] of [["이수 완료",done,"blue"],["미이수",total-done,"soft"]]){const row=el("div","stats-legend-row"),swatch=el("i","stats-legend-swatch");swatch.style.backgroundColor=palette[color];row.append(swatch,el("span","",label),el("strong","",fmt(count)+"명"));legend.append(row);}
 body.append(disk,legend);fig.append(body);root.prepend(fig);
}
function paintCharts(s,h,r,e,p,n){
 bars("safetyRows","선택 월 안전관리 건수",[["부적합",s.nonconformity,"navy"],["작업중지",s.work_stopped,"orange"],["재발방지",s.recurrence,"light"]],"건");
 bars("healthRows","선택 월 보건관리 건수",[["신규 등록",h.new_cases,"blue"],["종결",h.closed_cases,"light"]],"건");
 bars("rosterRows","선택 월 입·퇴사 인원",[["입사",r.entries,"navy"],["재입사",r.rehired,"light"],["퇴사",r.resigned,"gray"]],"명");
 bars("performanceRows","선택 월 사고·패널티 건수",[["사고",p.accident_cases,"navy"],["패널티",p.penalty_cases,"blue"],["1OUT",p.out1_cases,"red"],["2OUT",p.out2_cases,"orange"]],"건");
 bars("performanceRows","선택 월 사고·패널티 인원",[["사고",p.accident_workers,"navy"],["패널티",p.penalty_workers,"blue"],["1OUT",p.out1_workers,"red"],["2OUT",p.out2_workers,"orange"]],"명");
 pie("fiveRows","필수 5종 이수율",e.five_complete,e.active);pie("regularRows","선택 월 정기교육 이수율",n,e.active);
 bars("courseRows","기타 교육",courses.slice(5).map(([k,label])=>[label,e.courses?.[k],"blue"]),"명");
 bars("courseRows","필수 5종 교육",courses.slice(0,5).map(([k,label])=>[label,e.courses?.[k],"blue"]),"명");
}

const pct=(n,d)=>Number.isFinite(n)&&Number.isFinite(d)&&d>0?(n/d*100).toFixed(1)+"%":"—";
const courses=[["eduCommon","공통교육"],["edu13ho","13호(운반)"],["edu38ho","38호(화재)"],["edu4ho","4호"],["edu35ho","35호"],["eduClosed","밀폐"],["edu2ho","2호(용접)"],["eduCrane","크레인"]];
function paint(v){const s=v.safety||{},h=v.health||{},r=v.roster||{},e=v.education||{},p=v.performance||{};rows("safetyRows",[["부적합 등록",s.nonconformity,"건"],["작업중지",s.work_stopped,"건"],["재발방지 자료",s.recurrence,"건"]]);rows("healthRows",[["보건관리대상 신규",h.new_workers,"명"],["신규 관리 건수",h.new_cases,"건"],["종결",h.closed_cases,"건"],["현재 관리 중",h.active_cases,"건"],["유소견자 관리","연동 준비 중"]]);rows("rosterRows",[["해당 월 입사",r.entries,"명"],["해당 월 재입사",r.rehired,"명"],["해당 월 퇴사",r.resigned,"명"],["현재 재직",r.active,"명"],["현재 연명부 전체",r.total,"명"]]);rows("performanceRows",[["사고 대상 인원",p.accident_workers,"명"],["사고 발생",p.accident_cases,"건"],["패널티 대상 인원",p.penalty_workers,"명"],["패널티 부여",p.penalty_cases,"건"],["1OUT 대상",p.out1_workers,"명"],["2OUT 대상",p.out2_workers,"명"]]);rows("fiveRows",[["재직 대상",e.active,"명"],["필수 5종 완료",e.five_complete,"명"],["미완료",e.five_incomplete,"명"],["이수율",pct(e.five_complete,e.active)]]);rows("courseRows",courses.map(([k,l])=>[l,e.courses?.[k],"명"]));const n=e.regular_available?e.regular_complete:null;rows("regularRows",[["재직 대상",e.active,"명"],["정기교육 이수",n,"명"],["미이수",Number.isFinite(n)&&Number.isFinite(e.active)?e.active-n:null,"명"],["이수율",pct(n,e.active)]]);paintCharts(s,h,r,e,p,n);$("asOf").textContent="조회 기준일 "+v.as_of+" · "+v.month;$("results").hidden=false;}
async function load(){const m=$("month").value;if(!profile||!valid(m))return;clear();const e=epoch,s=++seq;msg("조회 중");try{const r=await window.SHESEC.statistics(m);if(e!==epoch||s!==seq||m!==$("month").value)return;paint(r);msg();}catch(err){if(e===epoch&&s===seq){msg(err.message||"통계 조회 실패",true);if([401,403].includes(err.status))void verify();}}}
function setMonth(m){if(!valid(m))return;$("month").value=m;$("nextMonth").disabled=m>=nowMonth();void load();}
function shift(n){const [y,m]=$("month").value.split("-").map(Number),d=new Date(Date.UTC(y,m-1+n,1));setMonth(d.toISOString().slice(0,7));}
$("query").onsubmit=e=>{e.preventDefault();void load();};$("month").onchange=()=>setMonth($("month").value);$("prevMonth").onclick=()=>shift(-1);$("nextMonth").onclick=()=>shift(1);$("thisMonth").onclick=()=>setMonth(nowMonth());
document.addEventListener("she:session-reset",()=>lock("로그인 세션이 종료되었습니다."));document.addEventListener("she:permission-hint",()=>{clear();void verify().then(ok=>{if(ok)void load();});});window.addEventListener("pageshow",e=>{if(e.persisted){lock("접속 권한 확인 중");void start();}});document.addEventListener("visibilitychange",()=>{if(!document.hidden&&profile)void verify();});async function start(){if(await verify()){$("month").max=nowMonth();setMonth(nowMonth());}}void start();})();
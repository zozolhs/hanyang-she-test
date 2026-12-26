/* SHE EDUCATION TEST: read-only history, expiry filters and iris candidate lookup.
 * Reuses authenticated education roster already fetched by dashboard.
 * Does not issue new API calls, mutate saved data, or change ROSTER permissions.
 */
(()=>{
"use strict";
const COURSE_FIELDS=[
 ["eduCommon","공통교육"],["edu13ho","13호(운반)"],["edu38ho","38호(화재)"],
 ["edu4ho","4호(인화)"],["edu35ho","35호(허가)"],["eduClosed","34호(밀폐)"],
 ["edu2ho","2호(용접)"],["eduCrane","크레인"]
];
const REQUIRED=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];
const compareWorkerNo=new Intl.Collator("ko",{numeric:true}).compare;
const MAX_ROWS=35;
let overlay=null,mode=null,status="all",historyDue="all",page=0,returnFocus=null;
let title,description,filters,search,summary,tableHead,tableBody,pagerInfo,prev,next;
const e=(tag,cls,value)=>{
 const element=document.createElement(tag);
 if(cls)element.className=cls;
 if(value!==undefined)element.textContent=String(value);
 return element;
};
const textVal=v=>String(v??"").trim();
const normalize=v=>textVal(v).normalize("NFKC").toLocaleLowerCase("ko");
const canRead=()=>typeof state!=="undefined"&&state.authorized===true&&state.ready===true&&
 state.rosterReady===true&&state.rosterAllowed===true&&(Array.isArray(state.roster)||globalThis.EHSEducationPaged?.active===true);
function workers(){
 return state.roster.filter(w=>w&&typeof w==="object");
}
function nextDate(value){
 return value instanceof Date&&!Number.isNaN(value.getTime())?formatDate(value):"—";
}
function setStatus(value){
 status=value;page=0;render();
}
function setHistoryDue(value){
 historyDue=historyDue===value?"all":value;page=0;render();
}
// Reuse the dashboard's existing educationState and calendar-month rule.
function historyDueEntry(worker,today,filter){
 if(filter==="all"||!today||textVal(worker.resignDate))return null;
 const cutoff=filter==="week"?today.getTime()+7*86400000:
  filter==="month1"?addCalendarMonths(today,1).getTime():
  filter==="month2"?addCalendarMonths(today,2).getTime():Infinity;
 let nearest=null;
 for(const [key,label] of COURSE_FIELDS){
  if(key==="eduCrane"&&typeof isWelder==="function"&&isWelder(worker))continue;
  const info=educationState(worker[key],today);
  if(info.completed||!(info.dueDate instanceof Date))continue;
  const dueMs=info.dueDate.getTime();
  if(!Number.isFinite(dueMs))continue;
  if(filter==="expired"? !info.expired : (info.expired||dueMs>cutoff))continue;
  const days=Math.round((dueMs-today.getTime())/86400000);
  if(!nearest||dueMs<nearest.dueMs)nearest={dueMs,days,due:nextDate(info.dueDate),labels:[label]};
  else if(dueMs===nearest.dueMs)nearest.labels.push(label);
 }
 return nearest;
}
function close(){
 if(!overlay)return;
 overlay.hidden=true;overlay.style.display="none";mode=null;
 if(returnFocus?.isConnected)returnFocus.focus();
 returnFocus=null;
}
function ensure(){
 if(overlay)return;
 overlay=e("div","she-lookup-overlay");overlay.hidden=true;overlay.style.display="none";
 const dialog=e("section","she-lookup-dialog");
 dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");
 dialog.setAttribute("aria-labelledby","sheLookupTitle");
 const header=e("div","she-lookup-header");
 const headings=e("div");title=e("h2");title.id="sheLookupTitle";
 description=e("p","she-lookup-note");
 headings.append(title,description);
 const closeBtn=e("button","btn btn-outline btn-sm","닫기");
 closeBtn.type="button";closeBtn.addEventListener("click",close);
 header.append(headings,closeBtn);
 filters=e("div","she-lookup-filters");
 const searchWrap=e("div","she-lookup-search");
 search=e("input");search.type="search";search.id="sheLookupSearch";
 search.placeholder="근로자번호 · 이름 · 업체 · 생년월일 검색";
 search.setAttribute("aria-label","근로자 검색");
 let searchFrame=0;
 search.addEventListener("input",()=>{page=0;if(searchFrame)return;searchFrame=requestAnimationFrame(()=>{searchFrame=0;render();});});
 searchWrap.append(search);
 summary=e("p","she-lookup-summary");summary.setAttribute("aria-live","polite");
 const wrap=e("div","she-lookup-table-wrap");
 const table=e("table","she-lookup-table");
 tableHead=e("thead");tableBody=e("tbody");table.append(tableHead,tableBody);wrap.append(table);
 const footer=e("div","she-lookup-footer");
 pagerInfo=e("span");
 prev=e("button","btn btn-outline btn-sm","이전");prev.type="button";
 prev.addEventListener("click",()=>{page=Math.max(0,page-1);render();});
 next=e("button","btn btn-outline btn-sm","다음");next.type="button";
 next.addEventListener("click",()=>{page++;render();});
 footer.append(pagerInfo,prev,next);
 const note=e("p","she-lookup-note");
 note.id="sheLookupFootnote";
 dialog.append(header,filters,searchWrap,summary,wrap,footer,note);
 overlay.append(dialog);document.body.append(overlay);
 overlay.addEventListener("click",event=>{if(event.target===overlay)close();});
 document.addEventListener("keydown",event=>{
  if(overlay&&!overlay.hidden&&event.key==="Escape"){event.preventDefault();close();}
 });
}
function setColumns(labels){
 const tr=e("tr");
 labels.forEach(label=>tr.append(e("th","",label)));
 tableHead.replaceChildren(tr);
}
function addTextCells(tr,values){
 for(const value of values)tr.append(e("td","",value));
}
function renderEmpty(text,columns){
 const tr=e("tr"),td=e("td","she-lookup-empty",text);
 td.colSpan=columns;tr.append(td);tableBody.replaceChildren(tr);
}
// The server filters, sorts and cuts the page over the whole roster; undefined: not split, null: not here yet.
function serverPage(){
 const paged=globalThis.EHSEducationPaged;if(!paged?.active)return undefined;
 const res=paged.page("lookup",{mode:mode==="history"?"history":"iris",search:normalize(search.value),page,...(mode==="history"?{status,due:historyDue}:{})},render);
 if(res)page=res.page;
 return res;
}
function pageRows(rows,found){
 const count=Math.max(1,Math.ceil((found?found.matched:rows.length)/MAX_ROWS));
 page=Math.max(0,Math.min(page,count-1));
 pagerInfo.textContent="조회 "+(found?found.matched:rows.length).toLocaleString("ko-KR")+"건 · "+(page+1)+" / "+count+" 페이지";
 prev.disabled=page===0;next.disabled=page>=count-1;
 return found?rows:rows.slice(page*MAX_ROWS,(page+1)*MAX_ROWS);
}
function badge(value){
 const node=e("span","she-lookup-pill "+value.kind,value.label);
 if(value.tooltip)node.title=value.tooltip;
 return node;
}
function statusOf(worker,key,today){
 const raw=textVal(worker[key]);
 const v=educationState(raw,today);
 if(v.completed)return {label:"8h 이수",kind:"done",tooltip:raw};
 if(v.expired)return {label:"만료",kind:"expired",tooltip:raw+" / 만료일 "+nextDate(v.dueDate)};
 if(v.hours>0)return {label:v.hours+"h 진행",kind:"partial",tooltip:raw+" / 만료 예정 "+nextDate(v.dueDate)};
 return {label:"미이수",kind:"none",tooltip:raw||"교육기록 없음"};
}
function buildHistoryFilters(){
 filters.replaceChildren();
 const choices=[["all","전체"],["active","재직자"],["resigned","퇴사자"],["complete","5종 8h 이수"],["incomplete","5종 미이수"]];
 choices.forEach(([key,label])=>{
  const b=e("button","she-lookup-filter",label);b.type="button";
  b.setAttribute("aria-pressed",String(status===key));
  b.addEventListener("click",()=>setStatus(key));filters.append(b);
 });
 const divider=e("span","she-lookup-note","│ 도래일(만료):");
 divider.style.alignSelf="center";filters.append(divider);
 const dates=[["nearest","만료 임박순"],["week","7일 이내"],["month1","1개월 이내"],["month2","2개월 이내"],["expired","만료자"]];
 dates.forEach(([key,label])=>{
  const b=e("button","she-lookup-filter",label);b.type="button";
  b.setAttribute("aria-pressed",String(historyDue===key));
  b.addEventListener("click",()=>setHistoryDue(key));filters.append(b);
 });
}
function renderHistory(){
 const today=strictDate(todayString());
 const found=serverPage();if(found===null){buildHistoryFilters();summary.textContent="조회 중…";return;}
 const all=found?[]:workers();
 const q=normalize(search.value);
 const dueFilter=historyDue!=="all",dueByWorker=new Map();
 if(found&&dueFilter)for(const w of found.rows)dueByWorker.set(w,historyDueEntry(w,today,historyDue));
 const people=found?found.rows:all.filter(w=>{
  const resigned=Boolean(textVal(w.resignDate));
  if(status==="active"&&resigned)return false;
  if(status==="resigned"&&!resigned)return false;
  if(q&&![w.workerNo,w.name,w.company,w.birth].some(v=>normalize(v).includes(q)))return false;
  if(status==="complete"||status==="incomplete"){
   const complete=REQUIRED.every(key=>educationState(w[key],today).completed);
   if(status==="complete"&&!complete)return false;
   if(status==="incomplete"&&complete)return false;
  }
  if(dueFilter){
   const due=historyDueEntry(w,today,historyDue);
   if(!due)return false;
   dueByWorker.set(w,due);
  }
  return true;
 });
 if(!found)people.sort((a,b)=>(dueFilter?dueByWorker.get(a).dueMs-dueByWorker.get(b).dueMs:0)||
  Number(Boolean(textVal(a.resignDate)))-Number(Boolean(textVal(b.resignDate)))||
  textVal(a.company).localeCompare(textVal(b.company),"ko")||
  compareWorkerNo(textVal(a.workerNo),textVal(b.workerNo)));
 title.textContent="교육이력관리 상세보기";
 description.textContent="근로자별 교육 항목의 8h 이수·진행·만료·미이수 상태를 한눈에 확인합니다.";
 buildHistoryFilters();
 setColumns(["근로자번호","이름","업체","생년월일",...(dueFilter?["가장 빠른 만료일 / 남은 기간"]:[]),...COURSE_FIELDS.map(([,label])=>label)]);
 const visible=pageRows(people,found),frag=document.createDocumentFragment();
 for(const w of visible){
  const tr=e("tr",textVal(w.resignDate)?"she-lookup-retired":"");
  addTextCells(tr,[textVal(w.workerNo)||"—",textVal(w.name)||"—",textVal(w.company)||"—",textVal(w.birth)||"—"]);
  if(dueFilter){
   const due=dueByWorker.get(w),td=e("td");
   td.append(e("div","",due.due));
   td.append(badge({kind:due.days<=0?"expired":due.days<=7?"urgent":"partial",
     label:due.days<0?"만료 "+Math.abs(due.days)+"일":due.days===0?"오늘 만료":"D-"+due.days,
     tooltip:due.labels.join(", ")}));
   td.append(e("div","she-lookup-note",due.labels.join(", ")));
   tr.append(td);
  }
  for(const [key] of COURSE_FIELDS){
   const td=e("td");td.append(badge(statusOf(w,key,today)));tr.append(td);
  }
  frag.append(tr);
 }
 if(!people.length)renderEmpty(dueFilter?"해당 기간에 만료 대상인 재직 근로자가 없습니다.":"해당 조건에 맞는 근로자가 없습니다.",4+COURSE_FIELDS.length+(dueFilter?1:0));
 else tableBody.replaceChildren(frag);
 const total=found?found.total:all.length,matched=found?found.matched:people.length;
 const retired=found?found.total-found.active:all.filter(w=>Boolean(textVal(w.resignDate))).length;
 summary.textContent="전체 "+total.toLocaleString("ko-KR")+"명 · 재직 "+(total-retired).toLocaleString("ko-KR")+
 "명 · 퇴사 "+retired.toLocaleString("ko-KR")+"명 · 검색 "+matched.toLocaleString("ko-KR")+"명"+(dueFilter&&people.length?" · 가장 빠른 만료일 "+(found?found.first_due:dueByWorker.get(people[0]).due):"");
 document.getElementById("sheLookupFootnote").textContent=
  "교육별 8h 이수 기준이며, 만료는 기존 연명부 규칙(교육일 + 2개월, 8h 미만)을 따릅니다. 정기교육 월별 이수 현황은 상단의 정기안전교육 완료 현황 ‘간편 보기’에서 확인할 수 있습니다. 퇴사일 입력자는 회색 표시합니다."+(dueFilter?" 도래일 필터는 재직자 중 날짜가 있는 8h 미만 교육만 대상으로 하며, 용접공 크레인은 제외합니다. 만료 임박은 남은 기간 오름차순, 만료자는 오래된 만료일부터 표시합니다.":"");
}
// Read-only iris candidates: active, all five required courses complete, no site entry date.
function isIrisCandidate(w,today){
 return w.irisEligible===true&&!textVal(w.resignDate)&&!textVal(w.samsungStartDate)&&
  REQUIRED.every(key=>educationState(w[key],today).completed);
}
function renderIrisCandidates(){
 const today=strictDate(todayString()),q=normalize(search.value);
 const found=serverPage();if(found===null){summary.textContent="조회 중…";return;}
 const candidates=found?[]:workers().filter(w=>isIrisCandidate(w,today));
 const rows=found?found.rows:candidates.filter(w=>!q||[w.workerNo,w.name,w.company,w.birth].some(v=>normalize(v).includes(q)));
 if(!found)rows.sort((a,b)=>textVal(a.company).localeCompare(textVal(b.company),"ko")||
  compareWorkerNo(textVal(a.workerNo),textVal(b.workerNo))||
  textVal(a.name).localeCompare(textVal(b.name),"ko"));
 title.textContent="홍채등록 대상자 바로 확인";
 description.textContent="필수 5종 교육을 모두 이수하고 물산입사일이 입력되지 않은 재직 근로자입니다.";
 filters.replaceChildren();
 const guide=e("span","she-lookup-note","필수 5종 8h 이수 · 물산입사일 미입력 · 재직자 · 홍채등록 가능");
 filters.append(guide);
 setColumns(["근로자번호","이름","업체","생년월일",...COURSE_FIELDS.filter(([key])=>REQUIRED.includes(key)).map(([,label])=>label),"물산입사일","상태"]);
 const visible=pageRows(rows,found),frag=document.createDocumentFragment();
 for(const w of visible){
  const tr=e("tr");
  addTextCells(tr,[textVal(w.workerNo)||"—",textVal(w.name)||"—",textVal(w.company)||"—",textVal(w.birth)||"—"]);
  for(const key of REQUIRED){
   const td=e("td");td.append(badge(statusOf(w,key,today)));tr.append(td);
  }
  addTextCells(tr,["미입력"]);
  const td=e("td");td.append(badge({kind:"partial",label:"홍채 대상"}));tr.append(td);
  frag.append(tr);
 }
 if(!rows.length)renderEmpty("조건에 맞는 홍채등록 대상자가 없습니다.",4+REQUIRED.length+2);
 else tableBody.replaceChildren(frag);
 summary.textContent="전체 홍채등록 대상 "+(found?found.all:candidates.length).toLocaleString("ko-KR")+"명 · 검색 "+(found?found.matched:rows.length).toLocaleString("ko-KR")+"명";
 document.getElementById("sheLookupFootnote").textContent=
  "필수 5종 이수 및 물산입사일 미입력인 재직자 중 홍채등록 가능 인원만 표시합니다. 완료 확정 후 물산입사일이 입력되면 제외됩니다. 입사 가능 확인이 필요한 인원은 확인 후 다시 표시됩니다.";
}
function render(){
 if(!overlay||overlay.hidden)return;
 if(!canRead()){close();return;}
 if(mode==="history")renderHistory();
 else if(mode==="iris"||mode==="expiry")renderIrisCandidates();
}
function open(which){
 if(!["history","iris","expiry"].includes(which))return;
 if(!canRead()){
  if(typeof notify==="function")notify("근로자 교육 상세 조회 권한이 없거나 연명부를 불러오는 중입니다.");
  return;
 }
 ensure();
 mode=which;status="all";historyDue="all";page=0;
 search.value="";
 returnFocus=document.activeElement;
 overlay.hidden=false;overlay.style.display="flex";
 render();search.focus();
}
window.SHEEducationLookup=Object.freeze({open,close});
for(const name of ["she:edu-roster-ready","she:edu-schedule-updated"]){
 document.addEventListener(name,()=>{if(overlay&&!overlay.hidden)render();});
}
document.addEventListener("visibilitychange",()=>{if(overlay&&!overlay.hidden&&!document.hidden)render();});
})();

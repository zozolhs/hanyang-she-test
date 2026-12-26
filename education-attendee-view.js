/* Hanyang SHE: read-only complete attendee list for each existing education schedule.
 * Uses the already-authorized dashboard state; no server writes or new data endpoint.
 */
(()=>{
"use strict";
let overlay=null, heading=null, meta=null, search=null, summary=null, tableBody=null;
let selectedEventId=null, focusReturn=null,downloadButton=null,templateInput=null,exporting=false;
const create=(tag,className,text)=>{
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=String(text);
 return element;
};
const isAuthorized=()=>typeof state!=="undefined" && state.authorized===true && state.ready===true;
const educationEvent=id=>isAuthorized()?state.events?.find(e=>String(e.id)===String(id)&&e.kind==="education"):null;
const normalize=value=>String(value??"").normalize("NFKC").toLocaleLowerCase("ko").trim();
function ensureDialog(){
 if(overlay)return;
 overlay=create("div","she-attendee-overlay");
 overlay.hidden=true;overlay.style.display="none";
 const panel=create("section","she-attendee-panel");
 panel.setAttribute("role","dialog");
 panel.setAttribute("aria-modal","true");
 panel.setAttribute("aria-labelledby","sheAttendeeHeading");
 const top=create("div","she-attendee-top");
 heading=create("h2");heading.id="sheAttendeeHeading";
 const close=create("button","she-attendee-close","닫기");
 close.type="button";close.addEventListener("click",hide);
 const actions=create("div","she-attendee-actions");
 actions.style.cssText="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end";
 downloadButton=create("button","she-attendee-close","명단 다운로드 (Word)");
 downloadButton.type="button";downloadButton.id="sheAttendeeWordDownload";downloadButton.hidden=true;
 downloadButton.addEventListener("click",()=>download());
 templateInput=create("input");templateInput.type="file";templateInput.accept=".docx";templateInput.hidden=true;templateInput.id="sheAttendeeWordTemplate";
 templateInput.addEventListener("change",async()=>{
  const file=templateInput.files?.[0];templateInput.value="";
  if(file)await download(file);
 });
 actions.append(downloadButton,close,templateInput);top.append(heading,actions);
 meta=create("p","she-attendee-meta");
 search=create("input","she-attendee-search");
 search.type="search";search.placeholder="이름 · 업체 · 생년월일 · 근로자번호 검색";
 search.setAttribute("aria-label","수강자 전체 명단 검색");
 summary=create("p","she-attendee-summary");
 summary.setAttribute("role","status");summary.setAttribute("aria-live","polite");
 const wrap=create("div","she-attendee-table-wrap"),table=create("table","she-attendee-table");
 const head=create("thead"),headRow=create("tr");
 ["번호","이름","업체","생년월일","근로자번호","수강 상태","실제 시간","사유"].forEach(label=>headRow.append(create("th","",label)));
 head.append(headRow);tableBody=create("tbody");table.append(head,tableBody);wrap.append(table);
 panel.append(top,meta,search,summary,wrap);overlay.append(panel);document.body.append(overlay);
 search.addEventListener("input",render);
 overlay.addEventListener("click",event=>{if(event.target===overlay)hide();});
 document.addEventListener("keydown",event=>{
  if(!overlay.hidden && event.key==="Escape"){event.preventDefault();hide();}
 });
}
function hide(){
 if(!overlay)return;
 overlay.hidden=true;overlay.style.display="none";
 selectedEventId=null;
 if(templateInput)templateInput.hidden=true;
 if(focusReturn?.isConnected)focusReturn.focus();
 focusReturn=null;
}
function rosterLookup(keys=null,strict=false){
 const map=new Map(),paged=globalThis.EHSEducationPaged;
 if(paged?.active){
  for(const key of keys||educationEvent(selectedEventId)?.attendeeKeys||[]){const rows=paged.rows(key);if(rows.length)map.set(key,strict&&rows.length>1?null:rows[0]);}
  return map;
 }
 if(!Array.isArray(state.roster)||(keys&&!keys.size))return map;
 // A dense request uses the original full-map path. Do not pay an extra
 // membership check per record or allocate a second dense key set.
 if(keys&&keys.size*4>state.roster.length)keys=null;
 if(!keys&&!strict){
  state.roster.forEach((raw,index)=>{
   if(!raw||typeof raw!=="object")return;
   const key=typeof attendeeKey==="function"?attendeeKey(raw,index):
    (raw.workerNo?"worker:"+String(raw.workerNo).trim():raw.uid?"uid:"+String(raw.uid).trim():"legacy:"+index);
   if(!map.has(key))map.set(key,raw);
  });
  return map;
 }
 // Index only participants of this event; preserve first-match display and
 // fail-closed duplicate detection for Word export.
 for(let index=0;index<state.roster.length;index++){
  const raw=state.roster[index];
  if(!raw||typeof raw!=="object")continue;
  const key=typeof attendeeKey==="function"?attendeeKey(raw,index):
   (raw.workerNo?"worker:"+String(raw.workerNo).trim():raw.uid?"uid:"+String(raw.uid).trim():"legacy:"+index);
  if(keys&&!keys.has(key))continue;
  if(!map.has(key))map.set(key,raw);else if(strict)map.set(key,null);
  if(!strict&&keys&&map.size===keys.size)break;
 }
 return map;
}
function attendeeRows(event){
 const registered=Array.isArray(event.attendeeKeys)?event.attendeeKeys:[];
 const guests=Array.isArray(event.guests)?event.guests:[];
 const confirmed=Array.isArray(event.confirmedKeys)?new Set(event.confirmedKeys):null;
 const completed=event.status==="completed";
 const workers=rosterLookup(registered.length*4<=(state.roster?.length||0)?new Set(registered):null);
 const outcomes=event.attendeeOutcomes || {};
 const statusText={attended:"참석·이수",partial:"부분 이수(조퇴)",absent:"미참석",postponed:"연기",cancelled:"취소"};
 const reasonText={personal:"개인사정",company:"업체 요청",work:"현장 업무 복귀",health:"건강상 사유",no_notice:"사전 연락 없음",other:"기타"};
 const rows=registered.map(key=>{
  const worker=workers.get(key);
  let attendance="등록";
  if(completed){
   const outcome=outcomes[key];
   attendance=statusText[outcome]||((confirmed===null||confirmed.has(key))?"참석·이수":"미참석");
   if(confirmed && !confirmed.has(key) && attendance==="참석·이수")attendance="미참석";
  }
  const part=completed&&outcomes[key]==="partial"?Number(event.attendeeActualHours?.[key]??event.attendeeDetails?.[key]?.hours)||0:0;
  const details=event.attendeeDetails?.[key];
  const counted=completed&&(attendance==="참석·이수"||part>0);
  return {
   name:String(worker?.name||"연명부 확인 불가"),
   company:String(worker?.company||"—"),
   birth:String(worker?.birth||worker?.birthDate||"—"),
   workerNo:String(worker?.workerNo||(/^worker:/.test(key)?key.slice(7):"—")),
   attendance,
   countedAttended:counted,partial:part>0,hours:completed?(part|| (counted?Number(event.hours)||0:0))+"h":"—",
   reason:completed&&details?[reasonText[details.reason],details.note].filter(Boolean).join(" · "):"—"
  };
 });
 guests.forEach(name=>rows.push({
  name:String(name),company:"—",birth:"—",workerNo:"—",
  attendance:"외부 수강자 · 출석 미연계",countedAttended:false,partial:false,hours:"—",reason:"—"
 }));
 return {rows,registeredCount:registered.length,guestCount:guests.length,completed};
}
// Match the roster's existing birth-data access restriction; do not expose
// birth dates to education-only users or provide a mobile export bypass.
function exportAllowed(event){
 return !!event&&["new","special"].includes(event.category)&&event.status==="scheduled"&&
  isAuthorized()&&state.rosterAllowed===true&&state.rosterReady===true&&
  window.SHEMobileExportGuard?.isMobileLayout()===false&&typeof verifyAccess==="function";
}
function exportRows(event){
 const keys=new Set(event.attendeeKeys||[]),roster=rosterLookup(keys,true);
 const rows=[];
 for(const key of keys){
  const w=roster.get(key);
  if(!w||!String(w.name||"").trim())throw Error("연명부에서 수강자를 고유하게 확인할 수 없습니다. 명단을 확인하세요.");
  rows.push({name:String(w.name),birth:String(w.birth||w.birthDate||"")});
 }
 for(const name of event.guests||[])rows.push({name:String(name),birth:""});
 return rows;
}
async function loadWordModule(){
 if(window.SHEAttendanceWord)return window.SHEAttendanceWord;
 await new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  script.src="./education-attendance-word.js?v=20261226-opt1";
  script.onload=resolve;script.onerror=()=>{script.remove();reject(Error("Word 다운로드 모듈 로딩 실패"));};document.head.append(script);
 });
 if(!window.SHEAttendanceWord)throw Error("Word 다운로드 모듈을 확인할 수 없습니다.");
 return window.SHEAttendanceWord;
}
async function download(file){
 const initial=educationEvent(selectedEventId);
 if(exporting||!exportAllowed(initial))return;
 const eventId=selectedEventId,userId=state.user?.id;
 const current=()=>!overlay.hidden&&selectedEventId===eventId&&state.user?.id===userId&&exportAllowed(educationEvent(eventId));
 exporting=true;downloadButton.disabled=true;
 try{
  if(!await verifyAccess(true)||!current())return;
  const mod=await loadWordModule();
  if(!current())return;
  const template=await mod.getSharedTemplate(file||null);
  if(!current())return;
  if(!template){
   window.alert("공용 원본 양식이 아직 등록되지 않았습니다. 원본 Word 파일을 한 번 선택하면 권한 있는 모든 PC에서 자동으로 사용됩니다.");
   templateInput.hidden=false;templateInput.style.maxWidth="240px";templateInput.click();return;
  }
  templateInput.hidden=true;
  const paged=globalThis.EHSEducationPaged;
  await paged?.ensureEvents([eventId]);if(paged?.active)await paged.ensure(educationEvent(eventId).attendeeKeys);
  if(!current())return;
  const event=educationEvent(eventId),rows=exportRows(event);
  if(!rows.length)throw Error("다운로드할 수강자가 없습니다.");
  const missing=rows.filter(r=>!r.birth).length;
  if(missing&&!window.confirm("생년월일이 없는 수강자 "+missing+"명은 해당 칸을 공란으로 다운로드합니다. 계속하시겠습니까?"))return;
  const result=await mod.build(template,rows,event);
  if(!current()||!await verifyAccess(true)||!current())return;
  const url=URL.createObjectURL(new Blob([result.blob],{type:result.type})),a=document.createElement("a");
  a.href=url;a.download=result.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 }catch(e){if(current())window.alert(e instanceof Error?e.message:"명단 다운로드 실패");}
 finally{exporting=false;if(downloadButton){downloadButton.disabled=false;if(!overlay.hidden)render();}}
}
function render(){
 const event=educationEvent(selectedEventId);
 if(!event){hide();return;}
 const paged=globalThis.EHSEducationPaged;
 if(paged?.needEvents("attendees",[event.id],render)||paged?.need("attendees",event.attendeeKeys||[],render))return;
 heading.textContent=event.title+" · 수강자 전체 명단";
 meta.textContent=event.date+" · "+(event.status==="completed"?"교육완료 확정":event.status==="cancelled"?"취소된 교육":"등록된 교육")+" · "+(event.location||"장소 미정");
 const info=attendeeRows(event);
 downloadButton.hidden=!exportAllowed(event);downloadButton.style.display=downloadButton.hidden?'none':'';downloadButton.disabled=exporting||!info.rows.length;if(downloadButton.hidden)templateInput.hidden=true;
 const term=normalize(search.value);
 const filtered=info.rows.filter(row=>!term ||
  [row.name,row.company,row.birth,row.workerNo].some(value=>normalize(value).includes(term)));
 const attended=info.rows.filter(row=>row.countedAttended).length;
 const partial=info.rows.filter(row=>row.partial).length;
 summary.textContent="등록 "+info.rows.length+"명 (연명부 "+info.registeredCount+"명 · 외부 "+info.guestCount+"명)"
  +(info.completed?" · 실제 참석 "+attended+"명 (부분 "+partial+"명)":"")
  +" · 검색 결과 "+filtered.length+"명";
 const fragment=document.createDocumentFragment();
 filtered.forEach((row,index)=>{
  const tr=create("tr");
  [index+1,row.name,row.company,row.birth,row.workerNo,row.attendance,row.hours,row.reason].forEach(cell=>tr.append(create("td","",cell)));
  fragment.append(tr);
 });
 if(!filtered.length){
  const tr=create("tr"),td=create("td","",info.rows.length?"검색된 수강자가 없습니다.":"등록된 수강자가 없습니다.");
  td.colSpan=8;tr.append(td);fragment.append(tr);
 }
 tableBody.replaceChildren(fragment);
}
function open(eventId){
 if(!educationEvent(eventId))return;
 ensureDialog();
 focusReturn=document.activeElement;
 selectedEventId=eventId;
 search.value="";
 if(globalThis.EHSEducationPaged?.active){heading.textContent=educationEvent(eventId).title+" · 수강자 전체 명단";meta.textContent="";summary.textContent="조회 중…";tableBody.replaceChildren();downloadButton.hidden=true;downloadButton.style.display="none";}
 render();
 if(selectedEventId===null)return;
 overlay.hidden=false;overlay.style.display="flex";
 search.focus();
}
function init(){
 const button=document.getElementById("sheAttendeeOverviewBtn");
 if(button)button.addEventListener("click",()=>{
  if(typeof state!=="undefined"&&state.editingId)open(state.editingId);
 });
}
window.SHEEducationAttendees=Object.freeze({open,close:hide});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
document.addEventListener("she:edu-schedule-updated",()=>{if(selectedEventId!==null)render();});
document.addEventListener("she:edu-roster-ready",()=>{if(selectedEventId!==null)render();});
document.addEventListener("visibilitychange",()=>{if(selectedEventId!==null && !document.hidden)render();});
})();

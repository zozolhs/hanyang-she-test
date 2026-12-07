import {identify,CAPACITY,demoState,parseMessage,enroll,weekWindow,changeEvent,gate,seatCount,capacity} from "./core.mjs";
import {promoteTemporaryWorker,confirmationRows} from "./identity.mjs";
import {parseRosterText,parseRosterMatrix,applyRosterRequest} from "./roster-request.mjs";
import {parseEmploymentText,parseEmploymentMatrix,applyEmployment} from "./employment.mjs";
const $=id=>document.getElementById(id);
let state=employmentDemo(), seq=0;
function employmentDemo(){const s=demoState();s.approvedCompanies.push("가상신규업체");s.roster[0]={...s.roster[0],workerNo:"12345678"};return s;}
const now=()=>$("clock").value+":00+09:00";
function el(tag,content){const n=document.createElement(tag);n.textContent=content;return n;}
function render(){
 try{
  const w=weekWindow(now(),state.settings.openHour);
  $("window").textContent=state.settings.enabled?"정기 접수 범위: "+w.from+" ~ "+w.to:"자동 접수 중지";
  $("events").replaceChildren(...state.events.map(e=>{const box=el("article","");box.className="event";box.append(el("strong",e.location),el("p",e.date+" / "+e.title),el("p",seatCount(e)+" / "+capacity(e)+"명"),el("p",gate(e,"가상업체",now(),state.settings)?"접수 가능":"접수 마감 또는 기간 외"),el("p","강사: "+(e.instructor||"미지정")));return box;}));
  $("roster").replaceChildren(...state.roster.map(w=>{const row=el("tr","");for(const v of [w.name,w.company,w.birth,w.process||'—',w.job||'—',w.resignDate||'—',w.rehireDate||'—',w.workerNo?"기존 근로번호":"임시 UID / 등록 확인 대기"])row.append(el("td",v));return row;}));
   renderPending();
 }catch{$("window").textContent="기준 시각을 확인하세요.";}
}
function editLoad(){
 const e=state.events.find(x=>x.id===$("event").value);if(!e)return;
 $("date").value=e.date;$("instructor").value=e.instructor;$("capacity").value=capacity(e);$("capacity").max=CAPACITY[e.location];$("forceClosed").checked=!!e.forceClosed;$("special").checked=!!e.exception;$("until").value=e.exception?new Date(Date.parse(e.exception.until)+9*3600000).toISOString().slice(0,16):$("clock").value.slice(0,10)+"T18:00";$("company").value=e.exception?.company??"가상업체";
}
function setup(){ $("event").replaceChildren(...state.events.map(e=>{const opt=el("option",e.location);opt.value=e.id;return opt;}));editLoad();render();}
$("event").addEventListener("change",editLoad);
$("clock").addEventListener("change",render);
$("hour").addEventListener("change",()=>{state.settings={...state.settings,openHour:Number($("hour").value)};render();});
$("enabled").addEventListener("change",()=>{state.settings={...state.settings,enabled:$("enabled").checked};render();});
$("save").addEventListener("click",()=>{
 const result=changeEvent(state,$("event").value,{date:$("date").value,instructor:$("instructor").value,capacity:Number($("capacity").value),forceClosed:$("forceClosed").checked,exception:$("special").checked?{from:now(),until:$("until").value+":00+09:00",company:$("company").value.trim()}:null});
 if(result.ok){state=result.state;render();}$("editResult").textContent=result.ok?"가상 일정 수정 완료":result.message;
});
$("receive").addEventListener("click",()=>{
 try{const parsed=parseMessage($("message").value,now()),result=enroll(state,parsed,{now:now(),uidFactory:()=>crypto.randomUUID(),messageId:"demo-"+(++seq)});
 if(result.ok){state=result.state;render();}
 $("result").textContent=[result.message,result.ok?"등록: "+result.registered+"명 / 신규 UID: "+result.newWorkers+"명 / 잔여: "+result.remaining+"석":"처리 코드: "+result.code,result.window?"접수 범위: "+result.window.from+" ~ "+result.window.to:"",result.alternatives?.length?"대체 교육장: "+result.alternatives.map(x=>x.location+" "+x.remaining+"석").join(", "):""].filter(Boolean).join("\n");
 }catch{$("result").textContent="처리 실패. 입력값을 확인하세요.";}
});
$("reset").addEventListener("click",()=>{state=employmentDemo();seq=0;$("hour").value="9";$("enabled").checked=true;$("clock").value="2026-12-07T09:00";$("employmentResult").textContent="";$("employmentApproved").checked=false;$("rosterRequestResult").textContent="";$("identityResult").textContent="";$("assignedNumber").value="";$("editResult").textContent="";$("result").textContent="가상 데이터 초기화 완료";setup();});
function renderPending(){
 const select=$("pendingWorker"),prior=select.value;
 select.replaceChildren(...state.roster.filter(w=>!w.workerNo&&w.registrationStatus==="pending").map(w=>{const option=el("option",w.name+" / "+w.birth+" / "+w.company);option.value=w.uid;return option;}));
 if([...select.options].some(o=>o.value===prior))select.value=prior;
 $("promoteWorker").disabled=!select.options.length;
}
$("promoteWorker").addEventListener("click",()=>{
 const result=promoteTemporaryWorker(state,$("pendingWorker").value,$("assignedNumber").value);
 if(result.ok){state=result.state;render();$("assignedNumber").value="";}
 $("identityResult").textContent=result.ok?"가상 근로번호 확정 · "+result.affected+"개 교육 일정 이력 유지":result.message;
});
$("previewRows").addEventListener("click",()=>{
 const result=confirmationRows(state,$("event").value);
 $("identityResult").textContent=result.ok?[result.message,...result.rows.map((w,i)=>(i+1)+". "+w.name+" / "+w.birth)].join("\n"):result.message;
});

function handleRosterRequest(mode){
 try{
  const req=mode==="matrix"?parseRosterMatrix($("rosterMatrix").value.replace(/\r/g,"").trimEnd().split("\n").map(x=>x.split("\t")),now()):parseRosterText($("rosterText").value,now());
  const result=applyRosterRequest(state,req,{now:now(),messageId:"roster-"+(++seq),uidFactory:()=>crypto.randomUUID(),identify,verifiedCompany:"가상업체"});
  if(result.ok){state=result.state;render();}
  $("rosterRequestResult").textContent=[result.message,result.row?"확인 행: "+result.row:"",...(result.results||[]).map(x=>x.name+" · "+x.status)].filter(Boolean).join("\n");
 }catch{$("rosterRequestResult").textContent="가상 신청 처리 실패";}
}
$("applyRosterText").addEventListener("click",()=>handleRosterRequest("text"));
$("applyRosterMatrix").addEventListener("click",()=>handleRosterRequest("matrix"));

function handleEmployment(mode){
 try{
  const req=mode==="matrix"?parseEmploymentMatrix($("employmentMatrix").value.replace(/\r/g,"").trimEnd().split("\n").map(x=>x.split("\t")),now()):parseEmploymentText($("employmentText").value,now());
  const result=applyEmployment(state,req,{messageId:"employment-"+(++seq),verifiedCompany:$("employmentCompany").value,adminApproved:$("employmentApproved").checked});
  $("employmentApproved").checked=false;
  if(result.ok){state=result.state;render();}
  $("employmentResult").textContent=[result.message,result.row?"확인 행: "+result.row:"",...(result.results||[]).map(x=>x.name+" · "+x.status+(x.from?" · "+x.from+" → "+x.to:"")+(x.upcoming?" · 예정 교육 "+x.upcoming+"건 확인 필요":""))].filter(Boolean).join("\n");
 }catch{$("employmentResult").textContent="가상 처리 오류";}
}
$("employmentTextApply").addEventListener("click",()=>handleEmployment("text"));
$("employmentMatrixApply").addEventListener("click",()=>handleEmployment("matrix"));

setup();

/* SHE TEST 2026-11: additive smart roster. Server storage and existing editor unchanged. */
(()=>{
"use strict";
const host=document.getElementById("sheSmartRoster");
if(!host)return;
const q=id=>document.getElementById(id);
const transferKey="she_education_selected_workers_v1";
const irisTransferKey="she_iris_selected_workers_v1";
const selected=new Set();
const SMART_BATCH_SIZE=matchMedia("(max-width:900px), (pointer:coarse)").matches?24:40;
// Split reading (roster-paged.js): the list below holds only the cards loaded so far, the server counts the rest.
const paged=()=>window.EHSRosterPaged?.active?window.EHSRosterPaged:null;
let pagedSeq=0,pagedAbort=null,pagedBusy=false,pagedCount=0,pagedTotal=0;
let smartMemo=null;
function getSmartMemo(all){
 if(typeof todayCacheInvalidation==="function")todayCacheInvalidation();
 const epoch=rosterView.filterEpoch,day=rosterView.lastDay;
 if(smartMemo?.source===all&&smartMemo.epoch===epoch&&smartMemo.day===day)return smartMemo;
 const counts={active:0,expired:0,soon:0,incomplete:0},names=new Set(),search=null,incomplete=new Set();
 for(const rec of all){if(rec.company)names.add(rec.company);const st=recordState(rec);if(st.resigned)continue;counts.active++;if(st.expired)counts.expired++;if(st.soon)counts.soon++;if(!must.every(k=>parseEducation(rec[k]).completed)){counts.incomplete++;incomplete.add(rec);}}
 smartMemo={source:all,epoch,day,counts,companies:[...names].sort((a,b)=>a.localeCompare(b,"ko")),search,incomplete};return smartMemo;
}
function normalizedSmartSearch(rec){return [rec.name,rec.workerNo,rec.company,rec.job,rec.process,rec.phoneModel].join(" ").normalize("NFKC").toLowerCase();}
function smartSearchText(rec){
 if(smartMemo?.source===rosterView.records&&smartMemo.epoch===rosterView.filterEpoch){
  if(smartMemo.search===null){const index=new Map();for(const row of smartMemo.source)index.set(row.uid,normalizedSmartSearch(row));smartMemo.search=index;}
  const cached=smartMemo.search.get(rec.uid);if(cached!==undefined)return cached;
 }
 return normalizedSmartSearch(rec);
}
document.addEventListener("she:session-reset",()=>{smartMemo=null;pagedSeq++;pagedAbort?.abort();pagedBusy=false;pagedCount=pagedTotal=0;selected.clear();currentResults=[];renderedCount=0;lastAccount=null;resetScroll=true;hideDetail();q("sheSmartList").replaceChildren();try{sessionStorage.removeItem(transferKey);sessionStorage.removeItem(irisTransferKey);}catch{}});
let mode="",quick="active",openUid=null,pending=false,lastAccount=null;
let currentResults=[],renderedCount=0,resetScroll=true,scrollPending=false;
let mobileDetailReturn=null;
function isMobileDetail(){return document.documentElement.classList.contains("ehs-roster-mobile-privacy")||matchMedia("(max-width:767px), (hover:none) and (pointer:coarse)").matches;}
function jumpMobileDetail(side,uid){
 if(!isMobileDetail()||side.hidden||openUid!==uid)return;
 side.scrollTop=0;
 side.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});
}
function openPersonDetail(uid){
 const mobile=isMobileDetail();
 if(mobile)mobileDetailReturn={x:window.scrollX,y:window.scrollY};
 detail(uid);
 const side=q("sheRosterDetail");
 if(mobile&&!side.hidden&&openUid===uid)requestAnimationFrame(()=>jumpMobileDetail(side,uid));
 if(openUid===uid)void loadPerfHistory(uid);
}
const eduFields=[
 ["eduCommonSupervisor","관리감독자 공통"],["eduCommonOther","기타부서 공통"],["edu13ho","운반"],["edu38ho","화재"],["eduMsds","MSDS"],
 ["edu4ho","4호(인화)"],["edu35ho","35호(허가)"],["eduClosed","34호(밀폐)"],
 ["edu2ho","2호(용접)"],["eduCrane","크레인"]
];
const must=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];
function node(tag,cls,txt){
 const n=document.createElement(tag);if(cls)n.className=cls;
 if(txt!==undefined)n.textContent=String(txt);return n;
}
function educationTypeLabel(value){
 const label=node("span","she-roster-education-label",String(value??"").trim()||"—");
 if(typeof applyRosterEducationTypeColor==="function")applyRosterEducationTypeColor(label,value);
 return label;
}
const healthAvailable=()=>typeof rosterHealthAvailable==="function"&&rosterHealthAvailable();
const healthLabel=rec=>healthAvailable()?rosterHealthLabel(rec):"";
function allowedToTransfer(kind="any"){
 return rosterState.authorized&&rosterState.ready&&
   (window.SHESEC?.canWrite(rosterState.user,"education")===true||(kind!=="iris"&&window.SHESEC?.canWrite(rosterState.user,"education_schedule")===true||kind!=="education"&&window.SHESEC?.canWrite(rosterState.user,"education_iris")===true));
}
function setMode(next,remember=true){
 mode=next==="smart"?"smart":"full";
 document.body.classList.toggle("she-roster-smart",mode==="smart");
 q("sheSmartMode").setAttribute("aria-pressed",String(mode==="smart"));
 q("sheFullMode").setAttribute("aria-pressed",String(mode==="full"));
 if(remember&&rosterState.user?.id)sessionStorage.setItem("she_roster_view_"+rosterState.user.id,mode);
 if(mode==="smart")render();
 else{hideDetail();void paged()?.openFull();}
}
function status(rec){
 const r=recordState(rec);
 if(r.resigned)return ["퇴사","neutral"];
 if(r.expired)return ["교육 만료","danger"];
 if(r.soon)return ["7일 이내 도래","warning"];
 if(must.every(k=>parseEducation(rec[k]).completed))return ["필수교육 완료","success"];
 return ["교육 미이수","warning"];
}
function matches(rec,term,company){
 if(company&&rec.company!==company)return false;
 if(term&&!smartSearchText(rec).includes(term))return false;
 const st=recordState(rec);
 if(quick==="active"&&st.resigned)return false;
 if(quick==="resigned"&&!st.resigned)return false;
 if(quick==="iris"&&String(rec.samsungStartDate??"").trim())return false;
 if(quick==="health"&&!healthLabel(rec))return false;
 if(quick==="expired"&&(!st.expired||st.resigned))return false;
 if(quick==="soon"&&(!st.soon||st.resigned))return false;
 if(quick==="month1"&&(!st.month1||st.resigned))return false;
 if(quick==="month2"&&(!st.month2||st.resigned))return false;
 if(quick==="incomplete"&&(st.resigned||!(smartMemo?.source===rosterView.records&&smartMemo.epoch===rosterView.filterEpoch?smartMemo.incomplete.has(rec):!must.every(k=>parseEducation(rec[k]).completed))))return false;
 return true;
}
function hideDetail(returnToList=false){clearPerfHistory();if(openUid)globalThis.EHSRosterPaged?.pin(openUid,false);const side=q("sheRosterDetail");const previous=mobileDetailReturn;mobileDetailReturn=null;side.hidden=true;openUid=null;if(returnToList&&previous&&isMobileDetail())requestAnimationFrame(()=>{if(!openUid)window.scrollTo({left:previous.x,top:previous.y,behavior:"instant"});});}
// Only a verified, currently visible roster phone field can be copied by this button.
function copyablePhone(value){
 const phone=String(value??"").trim();
 const digits=phone.replace(/[^0-9]/g,"");
 return phone.length<=32&&/^\+?[0-9(][0-9() .-]*[0-9)]$/.test(phone)&&digits.length>=7&&digits.length<=15?phone:"";
}
function legacyCopyPhone(phone){
 if(typeof document.execCommand!=="function")return false;
 const previous=document.activeElement;
 const field=document.createElement("textarea");
 field.value=phone;field.readOnly=true;field.tabIndex=-1;
 field.setAttribute("aria-label","전화번호 복사");
 field.style.cssText="position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;user-select:text!important;-webkit-user-select:text!important;font-size:16px";
 let written=false;
 // The global clipboard guard remains in effect. Only this synchronous, scoped
 // copy event receives the validated number; no selection is allowed through.
 const write=e=>{
  if(document.activeElement!==field||!e.clipboardData)return;
  e.preventDefault();
  try{e.clipboardData.clearData();e.clipboardData.setData("text/plain",phone);written=true;}catch(_){}
 };
 document.body.append(field);
 document.addEventListener("copy",write,true);
 try{field.focus({preventScroll:true});field.select();field.setSelectionRange(0,phone.length);return document.execCommand("copy")&&written;}
 catch(_){return false;}
 finally{document.removeEventListener("copy",write,true);field.remove();if(previous?.isConnected)previous.focus?.({preventScroll:true});}
}
async function copyRosterPhone(uid,button,feedback){
 if(!isMobileDetail()||!rosterState.ready||!rosterState.authorized||openUid!==uid||!button.isConnected||button.disabled)return;
 const account=rosterState.user?.id;
 const phone=copyablePhone(rosterView.byId.get(uid)?.phone);
 if(!account||!phone)return;
 button.disabled=true;feedback.textContent="";
 const stillAllowed=()=>isMobileDetail()&&rosterState.ready&&rosterState.authorized&&rosterState.user?.id===account&&openUid===uid&&button.isConnected&&copyablePhone(rosterView.byId.get(uid)?.phone)===phone;
 let ok=false;
 try{
  if(navigator.clipboard&&typeof navigator.clipboard.writeText==="function"){
   try{await navigator.clipboard.writeText(phone);ok=true;}catch(_){if(stillAllowed())ok=legacyCopyPhone(phone);}
  }else if(stillAllowed())ok=legacyCopyPhone(phone);
 }catch(_){}
 finally{if(button.isConnected){button.disabled=false;if(stillAllowed())feedback.textContent=ok?"복사 완료":"복사 실패 · 다시 시도";}}
}
let perfHistory=null,perfSeq=0;
function perfWorkerKey(rec){const no=String(rec.workerNo||"").trim();return no?"worker:"+no:rec.uid?"uid:"+rec.uid:"";}
function perfPermissions(){const p=window.SHESEC?.profile||rosterState.user;return {accident:window.SHESEC?.permit(p,"accident")===true,penalty:window.SHESEC?.permit(p,"penalty")===true};}
function paintPerfHistory(side,rec,title){
 const allowed=perfPermissions(),key=perfWorkerKey(rec);
 if(!key||!allowed.accident&&!allowed.penalty)return;
 const wrapper=node("div","she-roster-perf-history");wrapper.dataset.workerKey=key;
 const record=perfHistory?.key===key?perfHistory:null;
 if(!record||record.loading){wrapper.append(node("p","she-perf-note","사고 · 패널티 이력 조회 중"));side.append(wrapper);return;}
 if(record.error){wrapper.append(node("p","she-perf-note","이력 조회 실패"));const retry=node("button","she-smart-action","다시 조회");retry.type="button";retry.onclick=()=>void loadPerfHistory(rec.uid);wrapper.append(retry);side.append(wrapper);return;}
 const r=record.data;
 if(allowed.accident&&r.accident_allowed){
  const section=node("section","she-smart-detail-section she-perf-section");section.append(node("h4","she-smart-detail-title","사고이력"));
  for(const a of r.accidents||[]){const row=node("div","she-perf-row");row.append(node("strong","",a.occurred_on),node("p","",a.circumstance));section.append(row);}
  if(!(r.accidents||[]).length)section.append(node("p","she-perf-note","사고이력 없음"));wrapper.append(section);
 }
 if(allowed.penalty&&r.penalty_allowed){
  title.classList.toggle("she-perf-red",r.held===true);
  const section=node("section","she-smart-detail-section she-perf-section");section.append(node("h4","she-smart-detail-title","패널티 이력"));
  if(r.held)section.append(node("p","she-perf-red","지속관리 대상 · 관리자 조치 전까지 빨간색 유지"));
  for(const p of r.penalties||[]){const cls=p.held&&p.level==="2OUT"?"she-perf-red":p.expired||p.source_cancelled?"she-perf-gray":p.level==="1OUT"?"she-perf-red":"she-perf-orange";const row=node("div","she-perf-row "+(p.expired?"she-perf-retired":""));row.append(node("strong",cls,p.level+" · "+p.issued_on),node("p",cls,p.source_cancelled?"원본 취소 · "+p.reason:p.reason));
   if(p.can_archive){const remove=node("button","she-smart-action","삭제");remove.type="button";remove.onclick=async()=>{if(remove.disabled||!window.SHESEC?.canWrite(window.SHESEC.profile||rosterState.user,"penalty")||!confirm("60일 경과 이력을 목록에서 삭제하시겠습니까?"))return;remove.disabled=true;try{await window.SHESEC.performance("penalty_archive",{id:p.id});if(openUid===rec.uid)void loadPerfHistory(rec.uid);}catch(e){alert(e.message||"삭제 실패");remove.disabled=false;}};row.append(remove);}
   section.append(row);}
  if(!(r.penalties||[]).length)section.append(node("p","she-perf-note","패널티 이력 없음"));wrapper.append(section);
 }
 side.append(wrapper);
}
async function loadPerfHistory(uid){
 const rec=rosterView.byId.get(uid),allowed=perfPermissions();if(!rec||openUid!==uid||!rosterState.authorized||!allowed.accident&&!allowed.penalty||!window.SHESEC?.performance)return;
 const key=perfWorkerKey(rec),serial=++perfSeq,account=rosterState.user?.id;if(!key)return;
 perfHistory={key,loading:true};detail(uid);
 try{const data=await window.SHESEC.performance("worker_history",{worker_key:key});if(serial!==perfSeq||openUid!==uid||rosterState.user?.id!==account||!rosterState.authorized)return;perfHistory={key,data};}
 catch(e){if(serial!==perfSeq||openUid!==uid||rosterState.user?.id!==account)return;perfHistory={key,error:true};}
 if(openUid===uid)detail(uid);
}
function clearPerfHistory(){perfSeq++;perfHistory=null;q("sheRosterDetail")?.querySelector?.(".she-roster-perf-history")?.remove();q("sheRosterDetail")?.querySelector?.(".she-smart-detail-head h3")?.classList.remove("she-perf-red");}
document.addEventListener("she:session-reset",clearPerfHistory);
document.addEventListener("she:permission-hint",()=>{clearPerfHistory();if(openUid&&rosterState.authorized){detail(openUid);void loadPerfHistory(openUid);}});

function detail(uid){
 if(!rosterState.authorized)return;
 const rec=rosterView.byId.get(uid);if(!rec)return;
 if(openUid&&openUid!==uid)paged()?.pin(openUid,false);
 openUid=uid;paged()?.pin(uid,true);
 const side=q("sheRosterDetail");
 side.classList.toggle("she-roster-resigned",recordState(rec).resigned);
 side.replaceChildren();
 const head=node("div","she-smart-detail-head");
 const title=node("h3","",rec.name||"성명 미입력");
 const close=node("button","she-smart-action","닫기");
 close.type="button";close.addEventListener("click",()=>hideDetail(true));
 head.append(title,close);side.append(head);
 const [tag,kind]=status(rec);side.append(node("span","she-smart-state "+kind,tag));
 const general=[["근로번호",rec.workerNo],["업체",rec.company],["직종",rec.job],
   ["공종",rec.process],["재직 상태",recordState(rec).resigned?"퇴사":"재직"],
   ["성별",rec.gender],["생년월일",rec.birth],["혈액형",rec.blood],["차수",rec.educationBatch],["교육시작일",rec.educationStartDate],
   ["핸드폰 기종",rec.phoneModel],["연락처",rec.phone],["교육구분",rec.educationType],
   ["홍채등록일",rec.samsungStartDate],["퇴사일",rec.resignDate],
   ["재입사",rec.rehireDate],["정기교육",rec.eduRegular],
   ["건설업경력 1년미만 여부",rec.experienceUnder1],["자격현황(교육예정포함)",rec.qualificationStatus],["직변",rec.employeeId],["비고",rec.notes]];
 if(healthAvailable())general.push(["보건관리 상태",healthLabel(rec)||"—"]);
 const sections=[["기본 정보",general],["교육별 이수 현황",eduFields.map(([key,label])=>{
  const e=parseEducation(rec[key],key);
  const value=String(rec[key]||"").trim()||"미이수";
  const irrelevant=key==="eduCrane"&&recordState(rec).welding;
  return [label,irrelevant?"해당 없음":value+(e.expired?" · 만료":e.soon?" · 도래 예정":"")];
 })]];
 const sectionsGrid=node("div","she-smart-detail-sections");
 for(const [heading,items] of sections){
  const section=node("section","she-smart-detail-section");
  section.append(node("h4","she-smart-detail-title",heading));
  const list=node("dl","she-smart-detail-list");
  for(const [label,value] of items){
   const dd=node("dd","",label==="교육구분"?undefined:(value||"—"));
   if(label==="교육구분")dd.append(educationTypeLabel(value));
   if(heading==="기본 정보"&&label==="연락처"&&copyablePhone(value)){
    dd.classList.add("roster-phone-copy-cell");
    const tools=node("span","roster-phone-copy-tools");
    const copy=node("button","roster-phone-copy-button","복사");
    copy.type="button";copy.setAttribute("aria-label","연락처 전화번호 복사");
    const feedback=node("span","roster-phone-copy-feedback");
    feedback.setAttribute("role","status");feedback.setAttribute("aria-live","polite");
    copy.addEventListener("click",()=>void copyRosterPhone(uid,copy,feedback));
    tools.append(copy,feedback);dd.append(tools);
   }
   const dt=node("dt","",label);
   if(label==="보건관리 상태"){dt.dataset.rosterHealthOnly="true";dd.dataset.rosterHealthOnly="true";}
   list.append(dt,dd);
  }
  section.append(list);
  sectionsGrid.append(section);
 }
 side.append(sectionsGrid);
 paintPerfHistory(side,rec,title);
 if(window.SHESEC?.canWrite(rosterState.user,"roster")){
  const edit=node("button","she-smart-action primary","전체 표에서 수정");
  edit.type="button";edit.addEventListener("click",()=>{
   hideDetail();setMode("full");
   const input=q("searchInput");input.value=String(rec.workerNo||rec.name||"");
   for(const id of ["filterCompany","filterBatch","filterJob","filterProcess","filterResign","filterDueDate","filterEducationHours","filterHealthStatus"])if(q(id))q(id).value="";
   document.querySelectorAll(".edu-filter:checked").forEach(el=>el.checked=false);
   const shown=filterTable();
   const focusRow=()=>requestAnimationFrame(()=>q("tableBody").querySelector('tr[data-uid="'+CSS.escape(rec.uid)+'"] input[data-field]')?.focus());
   if(paged())void Promise.resolve(shown).then(focusRow);else focusRow();
  });
  const actions=node("div","she-smart-detail-actions");
  actions.append(edit);
  side.append(actions);
 }
 side.hidden=false;
}
// Result of the split list: the number of matches, and the records loaded so far (always the first ones).
class SmartWindow{
 constructor(length){this.length=length;this.uids=[];}
 get loaded(){return this.uids.length;}
 *[Symbol.iterator](){for(const uid of this.uids){const rec=rosterView.byId.get(uid);if(rec)yield rec;}}
}
function smartRequest(limit=SMART_BATCH_SIZE){
 const term=q("sheSmartSearch").value.normalize("NFKC").toLowerCase().trim(),company=q("sheSmartCompany").value;
 return {view:"smart",quick,...(term?{search:term}:{}),...(company?{company}:{}),...(quick==="health"?{health_uids:[...rosterHealthFlags.keys()]}:{}),offset:0,limit};
}
function paintCompanies(companies){
 const companyInput=q("sheSmartCompany"),prev=companyInput.value,signature=JSON.stringify(companies);
 if(companyInput.dataset.signature===signature&&companyInput.options.length===companies.length+1)return true;
 const frag=document.createDocumentFragment(),first=node("option","","전체 업체");first.value="";frag.append(first);
 companies.forEach(name=>{const opt=node("option","",name);opt.value=name;frag.append(opt);});
 companyInput.replaceChildren(frag);companyInput.dataset.signature=signature;
 companyInput.value=companies.includes(prev)?prev:"";
 return companyInput.value===prev;
}
async function renderPaged(){
 const p=paged(),seq=++pagedSeq,root=q("sheSmartList");
 pagedAbort?.abort();const abort=pagedAbort=new AbortController();pagedBusy=true;
 const limit=Math.min(500,resetScroll?SMART_BATCH_SIZE:Math.max(SMART_BATCH_SIZE,renderedCount)),sent=new Set(selected);
 const slow=setTimeout(()=>{if(seq===pagedSeq)q("sheSmartSummary").textContent="조회 중…";},400);
 try{
  const res=await p.ask(p.withSelection(smartRequest(limit),sent),abort.signal);
  if(seq!==pagedSeq||mode!=="smart"||!rosterState.ready||!rosterState.authorized)return;
  p.take(res);
  if(!paintCompanies([...p.facets.companies_raw].sort((a,b)=>a.localeCompare(b,"ko")))){clearTimeout(slow);return renderPaged();}
  for(const uid of res.selected_gone||[])selected.delete(uid);
  currentResults=new SmartWindow(res.matched);currentResults.uids=res.rows.map(r=>r.item.uid);
  pagedTotal=res.selectable;pagedCount=p.countSelection(res,sent);
  for(const uid of selected)if(!sent.has(uid)&&currentResults.uids.includes(uid))pagedCount++;
  for(const uid of sent)if(!selected.has(uid)&&!(res.selected_gone||[]).includes(uid)&&currentResults.uids.includes(uid))pagedCount--;
  const previousScroll=root.scrollTop,counts=p.facets.counts;
  root.replaceChildren();renderedCount=0;pagedBusy=false;
  q("sheSmartSummary").textContent="조회 "+res.matched.toLocaleString("ko-KR")+"명 / 전체 "+p.total.toLocaleString("ko-KR")+"명";
  q("sheSmartCounters").textContent="재직 "+counts.active+"명 · 교육 만료 "+counts.expired+"명 · 도래 예정 "+counts.soon+"명 · 필수교육 미이수 "+counts.incomplete+"명";
  appendSmartBatch(currentResults.loaded);
  if(!res.matched)root.append(node("div","she-smart-empty","해당 조건에 맞는 근로자가 없습니다."));
  root.scrollTop=resetScroll?0:previousScroll;resetScroll=false;queueSmartScroll();
  q("sheSmartTransfer").hidden=!allowedToTransfer("education");
  if(q("sheSmartIrisTransfer"))q("sheSmartIrisTransfer").hidden=!allowedToTransfer("iris");
  updateTransfer();
  if(openUid&&rosterView.byId.has(openUid))detail(openUid);
 }catch(error){
  if(seq!==pagedSeq||error.status===499)return;
  q("sheSmartSummary").textContent=error.overlay?error.message:"조회 실패 · 다시 검색하거나 새로고침하세요.";
 }finally{clearTimeout(slow);if(seq===pagedSeq)pagedBusy=false;}
}
// Reads the next cards, then draws them. One request at a time; a new search replaces it.
async function loadSmartBatch(count){
 if(pagedBusy)return;
 const p=paged(),win=currentResults,seq=pagedSeq,abort=pagedAbort;pagedBusy=true;
 try{
  const res=await p.ask({...smartRequest(Math.min(500,Math.max(count,SMART_BATCH_SIZE*2))),offset:win.loaded},abort?.signal);
  if(seq!==pagedSeq||currentResults!==win)return;
  if(res.updated_at!==p.version||res.matched!==win.length){schedule();return;}
  p.take(res);win.uids.push(...res.rows.map(r=>r.item.uid));pagedBusy=false;
  if(res.rows.length){appendSmartBatch(count);queueSmartScroll();}
 }catch(error){if(seq===pagedSeq&&error.status!==499)q("sheSmartPage").textContent="조회 실패 · 아래로 다시 스크롤하세요.";}
 finally{if(seq===pagedSeq)pagedBusy=false;}
}
window.EHSRosterSmart=Object.freeze({
 isSmart:()=>mode?mode==="smart":((sessionStorage.getItem("she_roster_view_"+(rosterState.user?.id||""))||((rosterState.user?.role==="viewer_admin"||matchMedia("(max-width:720px)").matches)?"smart":"full"))==="smart"),
 request:()=>smartRequest(),
 uses:uid=>openUid===uid||mode==="smart"&&currentResults instanceof SmartWindow&&currentResults.uids.includes(uid)
});
function render(){
 if(mode!=="smart"||!rosterState.ready||!rosterState.authorized)return;
 if(quick==="health"&&!healthAvailable()){
  quick="active";resetScroll=true;document.querySelectorAll("[data-she-roster-quick]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.sheRosterQuick==="active")));
 }
 const account=rosterState.user?.id||null;
 if(lastAccount!==account){smartMemo=null;selected.clear();lastAccount=account;resetScroll=true;hideDetail();}
 if(paged()){void renderPaged();return;}
 pruneSmartSelection();
 const all=rosterView.records||[];
 const {companies,counts}=getSmartMemo(all);
 const companyInput=q("sheSmartCompany"),prev=companyInput.value;
 const signature=JSON.stringify(companies);
 if(companyInput.dataset.signature!==signature||companyInput.options.length!==companies.length+1){
  const frag=document.createDocumentFragment(),first=node("option","","전체 업체");first.value="";frag.append(first);
  companies.forEach(name=>{const opt=node("option","",name);opt.value=name;frag.append(opt);});
  companyInput.replaceChildren(frag);companyInput.dataset.signature=signature;
  companyInput.value=companies.includes(prev)?prev:"";
 }
 const term=q("sheSmartSearch").value.normalize("NFKC").toLowerCase().trim();
 const company=companyInput.value;
 const result=all.filter(rec=>matches(rec,term,company));
 currentResults=result;

 const root=q("sheSmartList"),previousScroll=root.scrollTop,previousCount=renderedCount;
 root.replaceChildren();
 const summary=q("sheSmartSummary");
 summary.textContent="조회 "+result.length.toLocaleString("ko-KR")+"명 / 전체 "+all.length.toLocaleString("ko-KR")+"명";
 q("sheSmartCounters").textContent="재직 "+counts.active+"명 · 교육 만료 "+counts.expired+"명 · 도래 예정 "+counts.soon+"명 · 필수교육 미이수 "+counts.incomplete+"명";
 const target=Math.min(result.length,resetScroll?SMART_BATCH_SIZE:Math.max(SMART_BATCH_SIZE,previousCount));
 renderedCount=0;
 appendSmartBatch(target);
 if(!result.length)root.append(node("div","she-smart-empty","해당 조건에 맞는 근로자가 없습니다."));
 root.scrollTop=resetScroll?0:previousScroll;
 resetScroll=false;
 queueSmartScroll();

 q("sheSmartTransfer").hidden=!allowedToTransfer("education");
 if(q("sheSmartIrisTransfer"))q("sheSmartIrisTransfer").hidden=!allowedToTransfer("iris");
 updateTransfer();
 if(openUid&&rosterView.byId.has(openUid))detail(openUid);
}
function smartSelectable(rec){return Boolean(rec&&!(rosterView.cache.get(rec.uid)?.resigned??rosterCurrentlyResigned(rec)));}
function pruneSmartSelection(){if(paged())return; // the server reports the workers that can no longer be chosen
 for(const uid of selected){if(!smartSelectable(rosterView.byId.get(uid)))selected.delete(uid);}}
function smartPersonCard(rec,canTransfer){
  const item=node("article","she-smart-person");
  if(recordState(rec).resigned) item.classList.add("she-roster-resigned");
  const [tag,kind]=status(rec);
  if(canTransfer){
   const checkbox=node("input","she-smart-check");
   checkbox.type="checkbox";checkbox.disabled=!smartSelectable(rec);checkbox.checked=!checkbox.disabled&&selected.has(rec.uid);
   checkbox.dataset.uid=rec.uid;
   checkbox.setAttribute("aria-label",(rec.name||"근로자")+(checkbox.disabled?" 퇴사자 선택 불가":" 교육 대상 선택"));
   if(checkbox.disabled)checkbox.title="퇴사자는 교육 대상자로 선택할 수 없습니다.";
   const hit=node("label","roster-check-hit");
   hit.append(checkbox);item.append(hit);
  }
  const main=node("button","she-smart-person-main");
  main.type="button";main.append(
   node("strong","",rec.name||"성명 미입력"),
   node("span","",rec.company||"업체 미입력"),
   node("small","",(rec.workerNo||"근로번호 미입력")+" · "+(rec.job||"직종 미입력")+(String(rec.phoneModel??"").trim()?" · "+String(rec.phoneModel).trim():""))
  );
  if(String(rec.educationType??"").trim()){
   const label=educationTypeLabel(rec.educationType);
   label.setAttribute("aria-label","교육구분: "+String(rec.educationType).trim());
   main.insertBefore(label,main.lastElementChild);
  }
  const health=healthLabel(rec);
  if(health){const badge=node("span","roster-health-badge",health);badge.dataset.state=health==="입사 가능 확인"?"cleared":"hold";main.insertBefore(badge,main.lastElementChild);}
  main.dataset.uid=rec.uid;
  item.append(main,node("span","she-smart-state "+kind,tag));return item;
}
function updateSmartScrollStatus(){
 const status=q("sheSmartPage"),more=q("sheSmartMore");
 const remaining=renderedCount<currentResults.length;
 status.textContent=renderedCount.toLocaleString("ko-KR")+" / "+currentResults.length.toLocaleString("ko-KR")+"명 표시"+
  (remaining?" · 아래로 스크롤하면 계속 표시":" · 전체 표시 완료");
 if(more)more.hidden=!remaining;
 for(const id of ["sheSmartPrev","sheSmartNext"]){const old=q(id);if(old)old.hidden=true;}
}
function appendSmartBatch(count=SMART_BATCH_SIZE){
 if(mode!=="smart"||!rosterState.ready||!rosterState.authorized)return;
 const root=q("sheSmartList");
 const split=paged(),end=Math.min(split?currentResults.loaded:currentResults.length,renderedCount+count);
 if(split&&end===renderedCount&&renderedCount<currentResults.length){void loadSmartBatch(count);return;}
 if(end>renderedCount){
  const frag=document.createDocumentFragment(),canTransfer=allowedToTransfer();
  for(let i=renderedCount;i<end;i++){const rec=split?rosterView.byId.get(currentResults.uids[i]):currentResults[i];if(rec)frag.append(smartPersonCard(rec,canTransfer));}
  root.append(frag);renderedCount=end;
 }
 updateSmartScrollStatus();
}
function queueSmartScroll(){
 if(scrollPending)return;
 scrollPending=true;
 requestAnimationFrame(()=>{
  scrollPending=false;
  if(mode!=="smart"||!rosterState.ready||!rosterState.authorized||resetScroll||renderedCount>=currentResults.length)return;
  const root=q("sheSmartList");
  if(!root.clientHeight)return;
  if(root.scrollHeight-root.scrollTop-root.clientHeight<=320){
   appendSmartBatch();
   if(!pagedBusy&&renderedCount<currentResults.length&&root.scrollHeight-root.scrollTop-root.clientHeight<=320)queueSmartScroll();
  }
 });
}
function toggleSmartResults(selection,records,checked){
 for(const rec of records){if(checked&&smartSelectable(rec))selection.add(rec.uid);else selection.delete(rec.uid);}
}
function smartSelectionState(selection,records){
 if(records instanceof SmartWindow)return {total:pagedTotal,count:pagedCount,checked:pagedTotal>0&&pagedCount===pagedTotal,partial:pagedCount>0&&pagedCount<pagedTotal};
 let total=0,count=0;
 for(const rec of records){if(smartSelectable(rec)){total++;if(selection.has(rec.uid))count++;}}
 return {total,count,checked:total>0&&count===total,partial:count>0&&count<total};
}
function syncSmartChecks(){
 q("sheSmartList").querySelectorAll(".she-smart-check").forEach(cb=>{cb.disabled=!smartSelectable(rosterView.byId.get(cb.dataset.uid));cb.checked=!cb.disabled&&selected.has(cb.dataset.uid);});
}
function updateSmartSelection(){
 const master=q("sheSmartSelectAll"),bar=q("sheSmartSelectionBar");
 if(!master||!bar)return;
 const allowed=allowedToTransfer();
 bar.hidden=!allowed;
 const result=smartSelectionState(selected,currentResults);
 master.checked=result.checked;master.indeterminate=result.partial;
 master.disabled=!allowed||result.total===0;
 const total=paged()?selected.size:[...selected].filter(uid=>rosterView.byId.has(uid)).length;
 q("sheSmartSelectedCount").textContent="조회 선택 "+result.count+"명 / 전체 선택 "+total+"명";
}
// "Select all" covers the whole result, also the cards that are not on screen.
async function selectPagedResults(on){
 const p=paged(),win=currentResults,master=q("sheSmartSelectAll");
 if(!on){selected.clear();pagedCount=0;syncSmartChecks();updateTransfer();return;}
 master.disabled=true;
 try{
  const res=await p.ask({...smartRequest(0),want_uids:true});
  if(currentResults!==win)return;
  if(res.updated_at!==p.version){schedule();return;}
  for(const uid of res.uids)selected.add(uid);pagedCount=pagedTotal=res.uids.length;
 }catch(error){if(error.status!==499)alert("전체 선택에 실패했습니다. "+(error.message||""));}
 finally{syncSmartChecks();updateTransfer();}
}
function currentSmartResults(){
 const term=q("sheSmartSearch").value.normalize("NFKC").toLowerCase().trim();
 const company=q("sheSmartCompany").value;
 return (rosterView.records||[]).filter(rec=>matches(rec,term,company));
}
function initSmartSelection(){
 const summary=q("sheSmartSummary");
 const bar=node("div","roster-smart-selection");bar.id="sheSmartSelectionBar";bar.hidden=true;
 const label=node("label","roster-smart-select-all");
 const master=node("input","");master.id="sheSmartSelectAll";master.type="checkbox";
 master.setAttribute("aria-label","현재 검색 결과 전체 선택 (아직 표시되지 않은 인원 포함)");
 label.append(master,node("span","","조회 결과 전체 선택"));
 const count=node("span","she-ux-muted");count.id="sheSmartSelectedCount";count.setAttribute("aria-live","polite");
 const hint=node("span","roster-smart-select-hint","미표시 재직자 포함 · 퇴사자 선택 불가 · 교육 전송은 재직자 150명 이하");
 bar.append(label,count,hint);summary.after(bar);
 master.addEventListener("change",()=>{
  if(!allowedToTransfer()){updateSmartSelection();return;}
  if(paged()){void selectPagedResults(master.checked);return;}
  currentResults=currentSmartResults();
  if(master.checked)toggleSmartResults(selected,currentResults,true);
  else selected.clear();
  syncSmartChecks();updateTransfer();
 });
}
function updateTransfer(){
 pruneSmartSelection();
 updateSmartSelection();
 const count=selected.size; // pruneSmartSelection has already removed missing or ineligible UIDs.
 q("sheSmartTransfer").textContent="교육일정 등록 ("+count+"명)";
 q("sheSmartTransfer").disabled=count===0||!allowedToTransfer("education");
 const iris=q("sheSmartIrisTransfer");
 if(iris){iris.textContent="홍채일정 등록 ("+count+"명)";iris.disabled=count===0||!allowedToTransfer("iris");}

}
function transfer(kind="education",loaded=false){
 if(!allowedToTransfer(kind)){alert("교육일정 수정 권한이 필요합니다.");return;}
 const split=paged();
 if(split&&!loaded&&selected.size&&selected.size<=2000){
  split.rowsOf([...selected]).then(()=>transfer(kind,true),error=>alert("선택한 인원을 불러오지 못했습니다. "+(error.message||"")));return;
 }
 if(split&&selected.size>2000)return alert("한 번에 150명 이하를 선택해 주세요.");
 const keys=[...selected].map(uid=>rosterView.byId.get(uid)).filter(rec=>rec&&!recordState(rec).resigned)
  .map(rec=>String(rec.workerNo||"").trim()? "worker:"+String(rec.workerNo).trim()
    : rec.uid?"uid:"+rec.uid:null).filter(Boolean);
 if(!keys.length)return alert("근로번호 또는 고유 식별값이 있는 재직자를 선택해 주세요.");
 if(keys.length>150)return alert("한 번에 150명 이하를 선택해 주세요.");
 const visible=smartSelectionState(selected,split?currentResults:currentSmartResults()).count;
 const notice=rosterSelectionNotice(keys.length,visible);
 if(notice&&!confirm(notice+"선택된 전체 인원을 전송하시겠습니까?"))return;
 const route=kind==="iris"?"iris":"education";
 sessionStorage.removeItem(transferKey);
 sessionStorage.removeItem(irisTransferKey);
 sessionStorage.setItem(route==="iris"?irisTransferKey:transferKey,JSON.stringify({
  owner:rosterState.user.id,issued_at:Date.now(),kind:route,keys:[...new Set(keys)]
 }));
 location.href="dashboard.html?from=roster&register="+route+(window.SHESEC?.canWrite(rosterState.user,"education")?"":"&scope="+(route==="iris"?"education_iris":"education_schedule"));
}
function schedule(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;render();});}
// Delegation retains two listeners regardless of how many cards are appended.
function smartListChange(event){
 const checkbox=event.target.closest?.(".she-smart-check");
 if(!checkbox||!q("sheSmartList").contains(checkbox))return;
 const uid=checkbox.dataset.uid;
 const had=selected.has(uid);
 if(checkbox.checked&&allowedToTransfer()&&smartSelectable(rosterView.byId.get(uid)))selected.add(uid);
 else{selected.delete(uid);checkbox.checked=false;}
 if(globalThis.EHSRosterPaged?.active)pagedCount+=Number(selected.has(uid))-Number(had);
 updateTransfer();
}
function smartListClick(event){
 const button=event.target.closest?.(".she-smart-person-main");
 if(button&&q("sheSmartList").contains(button))openPersonDetail(button.dataset.uid);
}
function init(){
 initSmartSelection();
 q("sheSmartList").addEventListener("change",smartListChange);
 q("sheSmartList").addEventListener("click",smartListClick);
 q("sheSmartMode").addEventListener("click",()=>setMode("smart"));
 q("sheFullMode").addEventListener("click",()=>setMode("full"));
 bindRosterSearchInput(q("sheSmartSearch"),()=>{resetScroll=true;schedule();});
 q("sheSmartCompany").addEventListener("change",()=>{resetScroll=true;schedule();});
 document.querySelectorAll("[data-she-roster-quick]").forEach(button=>button.addEventListener("click",()=>{
  quick=button.dataset.sheRosterQuick;resetScroll=true;
  document.querySelectorAll("[data-she-roster-quick]").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
  schedule();
 }));
 q("sheSmartList").addEventListener("scroll",queueSmartScroll,{passive:true});
 q("sheSmartMore")?.addEventListener("click",()=>{if(!resetScroll){appendSmartBatch();queueSmartScroll();}});
 window.addEventListener("resize",queueSmartScroll,{passive:true});
 q("sheSmartTransfer").addEventListener("click",()=>transfer("education"));
 q("sheSmartIrisTransfer")?.addEventListener("click",()=>transfer("iris"));
 document.addEventListener("she:roster-view-updated",()=>{
  if(!mode&&rosterState.ready){
   const saved=sessionStorage.getItem("she_roster_view_"+(rosterState.user?.id||""));
   setMode(saved||((rosterState.user?.role==="viewer_admin"||matchMedia("(max-width:720px)").matches)?"smart":"full"),false);
  }
  schedule();
 });
 // Existing page performs its own async load. Don't initiate a second fetch.
 if(rosterState.ready){
  setMode("smart",false);
  schedule();
 }
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
})();

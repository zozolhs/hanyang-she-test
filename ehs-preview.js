(()=>{"use strict";
const $=id=>document.getElementById(id);
const icons={community:'<path d="M20 11a7 7 0 0 1-7 7H8l-5 3 1.5-5A7 7 0 0 1 10 4h3a7 7 0 0 1 7 7Z"/><path d="M8 10h8M8 13h5"/>',performance:'<path d="M4 19h16M6 16V9m6 7V5m6 11v-4"/><path d="m4 7 6-4 5 4 5-5"/>',statistics:'<path d="M3 3v18h18M7 16v-5m5 5V7m5 9v-9"/>',library:'<path d="M3 7V5h7l2 2h9v13H3z"/><path d="M3 10h18"/>',accident:'<path d="M12 3 2 20h20L12 3zM12 9v4m0 3v.1"/>',penalty:'<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>',standards:'<path d="M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h4"/>',notices:'<path d="M3 10v5h4l12 5V5L7 10H3zm4 5 2 6h3"/>',law:'<path d="M12 3v17M5 20h14M4 7h16M5 7l-3 7h6L5 7zm14 0-3 7h6l-3-7z"/>'};
const modules={
 community:{title:"커뮤니티",description:"공지사항",children:["announcements"]},
 announcements:{title:"공지사항",description:"EHS 업무 공지 · 관리자 작성 및 전 계정 열람",parent:"community"},
 performance:{title:"실적",description:"현장 사고 및 패널티 관리",children:["accident","penalty"]},
 statistics:{title:"통계",description:"EHS 업무 현황 및 지표 통계"},
 library:{title:"자료실",description:"현장 기준 · 기상안전관리 · 안전보건 법령 · MSDS",children:["standards","weather","law","msds"]},
 accident:{title:"사고관리",description:"사고 현황 및 관리 이력",parent:"performance"},
 penalty:{title:"패널티관리",description:"패널티 현황 및 관리 이력",parent:"performance"},
 standards:{title:"현장기준",description:"원페이지시트(OPS) · 안전자료실",parent:"library",children:["ops","safety_library"]},
 ops:{title:"OPS",description:"안전보건기준 원페이지시트 · 분류별 열람 및 본문 검색",parent:"standards"},
 safety_library:{title:"안전자료실",description:"현장 안전 자료 이미지 등록 및 열람",parent:"standards"},
 weather:{title:"기상안전관리",description:"현장 기상정보 및 기상안전관리",parent:"library"},
 law:{title:"안전보건 법령",description:"법령 원문 · 개정이력 · 안전보건 스마트검색",parent:"library",children:["law_pdf","national_law","smart_search","law_changes"]},
 law_pdf:{title:"산업안전보건법",description:"2027 만화로 보는 산업안전보건기준에 관한 규칙 · PDF 연속 열람 및 조문 검색",parent:"law"},
 national_law:{title:"국가법령정보 검색",description:"법제처 공식 법령 검색 · 조문 열람 · 시행일 확인",parent:"law"},
 smart_search:{title:"안전보건 스마트검색",description:"안전보건공단 공식 자료 검색",parent:"law"},
 law_changes:{title:"법령 개정이력",description:"선택 기간 내 조문 개정이력 조회",parent:"law"},
 msds:{title:"MSDS",description:"화학물질명·CAS 번호 검색 및 16개 항목 조회",parent:"library"}
};
icons.ops=icons.standards;icons.safety_library='<path d="M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.5"/>';
icons.weather='<path d="M5 17a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4 4 0 1 1 2 9Z"/>';icons.announcements=icons.notices;icons.law_pdf=icons.standards;icons.national_law=icons.law;icons.smart_search=icons.law;icons.law_changes=icons.standards;icons.msds='<path d="M8 3h8M10 3v7L4 20h16l-6-10V3M7 16h10"/>';
const key=new URLSearchParams(location.search).get("module");
const entry=Object.prototype.hasOwnProperty.call(modules,key)?modules[key]:null;
const communityEntry=["community","announcements"].includes(key);const libraryEntry=["library","standards","ops","safety_library","weather","law","law_pdf","national_law","msds","smart_search","law_changes"].includes(key);const openEntry=communityEntry||libraryEntry;
const route=k=>k==="msds"?"kosha-resources.html?mode=msds":k==="smart_search"?"kosha-resources.html?mode=smart":k==="law_changes"?"kosha-resources.html?mode=changes":k==="announcements"?"community.html?board=announcements&v=20261207-announcements":k==="law"?"ehs-preview.html?module=law&v=20261207-lawhub":k==="law_pdf"?"law.html?v=20261207-lawhub":k==="national_law"?"national-law.html?v=20261207-lawhub":k==="standards"?"ehs-preview.html?module=standards&v=20261226-ops1":k==="ops"?"site-standards.html?v=20261226-ops1":k==="safety_library"?"safety-library.html?v=20261226-1":k==="weather"?"weather.html?v=20261215-1":"ehs-preview.html?module="+encodeURIComponent(k);
const svg=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
let generation=0,pending=null,authorized=false;
function lock(message){window.SHEWorkspace?.clear();generation++;authorized=false;$("app").hidden=true;$("cards").replaceChildren();$("accessMessage").textContent=message;$("access").hidden=false;}
function render(){
 $("previewEyebrow").textContent=communityEntry?"HANYANG EHS · 커뮤니티":libraryEntry?"HANYANG EHS · 자료실":"HANYANG EHS · 최고관리자 개발 전용";$("previewNote").textContent=openEntry?"승인된 계정은 모두 열람할 수 있습니다.":"개발 기간에는 최고관리자만 접근할 수 있습니다. 일반 계정의 권한 부여와 접속 개방은 별도 확정 후 적용합니다.";$("location").textContent=entry.title;$("title").textContent=entry.title;$("description").textContent=entry.description;$("symbol").innerHTML=svg(key);document.title="한양EHS | "+entry.title;
 if(entry.parent){$("parent").textContent=modules[entry.parent].title;$("parent").href=route(entry.parent);$("parent").hidden=false;$("separator").hidden=false;}
 $("cards").replaceChildren();$("cards").classList.toggle("law-module-cards",["law","standards"].includes(key));$("heading").textContent=key==="law"?"법령 자료 및 검색":key==="standards"?"현장기준 모듈":entry.children?"업무 기능":"개발 상태";$("placeholder").hidden=!!entry.children;
 for(const k of entry.children||[]){const m=modules[k],a=document.createElement("a");a.className="card";a.href=route(k);a.innerHTML=svg(k);const h=document.createElement("h3");h.textContent=m.title;const p=document.createElement("p");p.textContent=m.description;const label=document.createElement("span");label.className="open";label.textContent=["standards","ops","safety_library","weather","law","law_pdf","national_law","msds","smart_search","law_changes"].includes(k)?"업무 화면 열기 →":key==="community"?"게시판 열기 →":"개발 화면 열기 →";a.append(h,p,label);$("cards").append(a);}
 $("communityWorkspace").hidden=!openEntry;$("access").hidden=true;$("app").hidden=false;
}
async function verify(){
 if(pending)return pending;
 const n=generation;
 const task=(async()=>{try{
  if(!entry){lock("존재하지 않는 업무 모듈입니다.");return false;}
  const result=await window.SHESEC.guard(openEntry?"safety_view":"admin",true);
  if(n!==generation)return false;
  if(!result?.ok||(!openEntry&&result.profile?.role!=="super_admin")||result.profile?.status!=="approved"){lock(result?.reason==="maintenance"?"현재 서버 점검 중입니다.":(openEntry?"승인된 계정만 접속할 수 있습니다.":"준비중인 모듈입니다. 최고관리자만 접속할 수 있습니다."));return false;}
  if(libraryEntry){document.querySelector("[data-ehs-workspace]").dataset.ehsWorkspace="library";const footer=document.querySelector(".sidebar-footer small");if(footer)footer.textContent="LIBRARY";$("communityWorkspace").setAttribute("aria-label","자료실 업무 메뉴");}window.SHEWorkspace?.apply(result.profile);if(!authorized){authorized=true;if(key==="announcements"||["weather","ops","safety_library","law_pdf","national_law","msds","smart_search","law_changes"].includes(key)){location.replace(route(key));return true;}render();}return true;
 }catch(_){if(n===generation)lock("인증에 실패했습니다. EHS 메인에서 다시 접속해 주세요.");return false;}})();
 pending=task;try{return await task;}finally{if(pending===task)pending=null;}
}
document.addEventListener("she:session-reset",()=>{pending=null;lock("로그인 세션이 종료되었습니다. 다시 로그인해 주세요.");});
document.addEventListener("she:permission-hint",()=>void verify());
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void verify();});
window.addEventListener("pageshow",e=>{if(e.persisted){generation++;pending=null;authorized=false;$("app").hidden=true;void verify();}});
setInterval(()=>{if(authorized&&!document.hidden&&window.SHESEC?.routineCheckDue?.()!==false)void verify();},45000);
void verify();
})();
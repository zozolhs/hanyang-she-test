(()=>{"use strict";
const routes=Object.freeze({"home":"index.html","safety":"safety_menu.html?v=20261202-response3","health":"health_menu.html","roster":"roster.html","education":"dashboard.html","performance":"performance.html","statistics":"statistics.html","community":"ehs-preview.html?module=community&v=20261207-announcements","library":"ehs-preview.html?module=library&v=20261207-announcements","admin":"index.html?view=admin"});
let verified=null,epoch=0,busy=false;
const allowed=(p,m)=>!!p&&((m==="home"||m==="community"||m==="library")?window.SHESEC?.permit(p,"safety_view")===true:window.SHESEC?.permit(p,m==="safety"?"safety_menu":m==="health"?"health_menu":m==="education"?"education_menu":m)===true);
function paint(){
 document.querySelectorAll("[data-ehs-workspace]").forEach(nav=>{
  const current=nav.dataset.ehsWorkspace;
  if(!nav.querySelector('[data-ehs-module="performance"]')){
   const b=document.createElement("button");b.type="button";b.className="ehs-workspace-link";b.dataset.ehsModule="performance";b.disabled=true;
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 19h16M6 16V9m6 7V5m6 11v-4M4 7l6-4 5 4 5-5"/></svg><span class="ehs-workspace-label">실적</span><svg class="ehs-workspace-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
   nav.insertBefore(b,nav.querySelector('[data-ehs-module="library"],[data-ehs-module="community"],[data-ehs-module="admin"]'));
  }
  if(!nav.querySelector('[data-ehs-module="statistics"]')){
   const b=document.createElement("button");b.type="button";b.className="ehs-workspace-link";b.dataset.ehsModule="statistics";b.disabled=true;
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 3v18h18M7 16v-5m5 5V7m5 9v-9"/></svg><span class="ehs-workspace-label">통계</span><svg class="ehs-workspace-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
   nav.insertBefore(b,nav.querySelector('[data-ehs-module="library"],[data-ehs-module="community"],[data-ehs-module="admin"]'));
  }
  if(!nav.querySelector('[data-ehs-module="community"]')){
   const b=document.createElement("button");b.type="button";b.className="ehs-workspace-link";b.dataset.ehsModule="community";b.disabled=true;b.setAttribute("aria-disabled","true");
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a7 7 0 0 1-7 7H8l-5 3 1.5-5A7 7 0 0 1 10 4h3a7 7 0 0 1 7 7Z"/><path d="M8 10h8M8 13h5"/></svg><span class="ehs-workspace-label">커뮤니티</span><svg class="ehs-workspace-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
   nav.insertBefore(b,nav.querySelector('[data-ehs-module="admin"]'));
  }
  if(!nav.querySelector('[data-ehs-module="library"]')){const b=document.createElement("button");b.type="button";b.className="ehs-workspace-link";b.dataset.ehsModule="library";b.disabled=true;b.setAttribute("aria-disabled","true");b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5h7l2 2h9v13H3zM3 10h18"/></svg><span class="ehs-workspace-label">자료실</span><svg class="ehs-workspace-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';nav.insertBefore(b,nav.querySelector('[data-ehs-module="admin"]'));}
  const library=nav.querySelector('[data-ehs-module="library"]'),community=nav.querySelector('[data-ehs-module="community"]');
  if(library&&community&&library.nextElementSibling!==community)nav.insertBefore(library,community);
  nav.querySelectorAll("button[data-ehs-module]").forEach(b=>{
   const k=b.dataset.ehsModule;if(k==="admin"){const label=b.querySelector(".ehs-workspace-label");if(label)label.textContent="설정";}const ok=allowed(verified,k),active=k===current||(current==="risk"&&k==="safety");
   b.classList.toggle("side-current",active);
   if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
   b.disabled=!ok;b.setAttribute("aria-disabled",String(b.disabled));b.dataset.ehsPermitted=String(ok);
   b.title=!ok?"접속 권한 없음":active?"현재 업무 모듈 첫 화면으로 이동":"업무 화면 이동";
  });
 });
}
function apply(p){verified=p||null;paint();}
function clear(){epoch++;busy=false;apply(null);}
document.addEventListener("she:session-reset",clear);
document.addEventListener("click",async e=>{
 const b=e.target.closest?.("[data-ehs-workspace] button[data-ehs-module]");
 if(!b)return;e.preventDefault();if(b.disabled||busy)return;
 const m=b.dataset.ehsModule;if(!Object.prototype.hasOwnProperty.call(routes,m)||!allowed(verified,m))return;
 const run=epoch;busy=true;
  try{ // Destination still performs its own forced server guard before unlocking any data.
   if(run!==epoch||!allowed(verified,m))return;
  try{sessionStorage.setItem("she_nav_from_portal",routes[m].split("?")[0]);}catch(_){}
  location.href=routes[m];
 }catch(_){if(run===epoch)clear();}finally{if(run===epoch)busy=false;}
});
// Hint only one static document on actual navigation intent; never request business data.
let hinted=false,prefetchLink=null;
function hintNavigation(e){
 if(hinted||!verified||document.hidden)return;
 const conn=navigator.connection;
 if(conn?.saveData||/^(slow-2g|2g|3g)$/.test(conn?.effectiveType||"")||
    (navigator.deviceMemory>0&&navigator.deviceMemory<=2)||(navigator.hardwareConcurrency>0&&navigator.hardwareConcurrency<=2)||
    window.matchMedia?.("(pointer:coarse), (max-width:900px)")?.matches)return;
 if(e.type==="pointerover"&&e.pointerType!=="mouse")return;
 const workspace=e.target.closest?.("[data-ehs-workspace] button[data-ehs-module]");
 const portal=e.target.closest?.("#shePortal [data-she-module]");
 const b=workspace||portal?.querySelector("button");
 const mod=workspace?.dataset.ehsModule||portal?.dataset.sheModule;
 if(!b||b.disabled||!["safety","health","roster","education","performance","statistics"].includes(mod)||!allowed(verified,mod))return;
 const path=portal&&mod==="safety"?"safety_menu.html?v=20261202-structure1":routes[mod];
 const url=new URL(path,document.baseURI);
 if(url.origin!==location.origin||!url.pathname.endsWith(".html"))return;
 const link=document.createElement("link");
 if(link.relList?.supports&&!link.relList.supports("prefetch"))return;
 hinted=true;link.rel="prefetch";link.href=url.href;prefetchLink=link;document.head.append(link);
}
document.addEventListener("pointerover",hintNavigation,{passive:true});
document.addEventListener("focusin",hintNavigation);
document.addEventListener("she:session-reset",()=>{prefetchLink?.remove();prefetchLink=null;});
window.SHEWorkspace=Object.freeze({apply,clear});
function initializeWorkspace(){
 // Collapse once on phones. Subsequent permission refreshes respect the user's choice.
 if(window.matchMedia?.("(max-width:600px)")?.matches){
  for(const menu of document.querySelectorAll("details.workspace-disclosure[open], .ehs-risk-workspace > details[open]")){
   const toggle=menu.querySelector("summary.workspace-toggle")||menu.querySelector(":scope > summary");
   if(!toggle||!menu.querySelector("[data-ehs-workspace]"))continue;
   menu.open=false;
   const label=toggle.querySelector(".sidebar-caption");
   if(label)label.textContent="업무 메뉴";else if(!toggle.children.length)toggle.textContent="업무 메뉴";
   toggle.setAttribute("aria-label","업무 메뉴 펼치기 또는 접기");
  }
 }
 paint();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initializeWorkspace,{once:true});else initializeWorkspace();
})();
(()=>{"use strict";
const routes=Object.freeze({"home":"index.html","safety":"safety_menu.html","health":"health_menu.html","roster":"roster.html","education":"dashboard.html","admin":"index.html?view=admin"});
let verified=null,epoch=0,busy=false;
const allowed=(p,m)=>!!p&&(m==="home"?window.SHESEC?.permit(p,"safety_view")===true:window.SHESEC?.permit(p,m)===true);
function paint(){
 document.querySelectorAll("[data-ehs-workspace]").forEach(nav=>{
  const current=nav.dataset.ehsWorkspace;
  nav.querySelectorAll("button[data-ehs-module]").forEach(b=>{
   const k=b.dataset.ehsModule,ok=allowed(verified,k),active=k===current||(current==="risk"&&k==="safety");
   b.classList.toggle("side-current",active);
   if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
   b.disabled=!ok||k===current;b.setAttribute("aria-disabled",String(b.disabled));b.dataset.ehsPermitted=String(ok);
   b.title=!ok?"접속 권한 없음":k===current?"현재 업무 화면":"업무 화면 이동";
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
 try{const result=await window.SHESEC.guard(m==="home"?"safety_view":m,true);
  if(run!==epoch)return;apply(result?.profile);if(!result?.ok||!allowed(result.profile,m))return;
  try{sessionStorage.setItem("she_nav_from_portal",routes[m].split("?")[0]);}catch(_){}
  location.href=routes[m];
 }catch(_){if(run===epoch)clear();}finally{if(run===epoch)busy=false;}
});
window.SHEWorkspace=Object.freeze({apply,clear});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",paint,{once:true});else paint();
})();
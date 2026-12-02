(()=>{"use strict";
const $=id=>document.getElementById(id);
let seq=0,pending=null,allowed=false,ncAllowed=false;
const message={loading:"\uC11C\uBC84 \uAD8C\uD55C \uD655\uC778 \uC911\u2026",denied:"\uC548\uC804 \uC5F4\uB78C \uAD8C\uD55C\uC774 \uD544\uC694\uD569\uB2C8\uB2E4. EHS \uBA54\uC778\uC5D0\uC11C \uB85C\uADF8\uC778 \uBC0F \uAD8C\uD55C\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.",error:"\uC778\uC99D \uC5F0\uACB0 \uC2E4\uD328 \u00B7 \uB2E4\uC2DC \uD655\uC778\uD574 \uC8FC\uC138\uC694.",maintenance:"\uD604\uC7AC \uC11C\uBC84 \uC810\uAC80 \uC911\uC785\uB2C8\uB2E4."};
function lock(text){allowed=false;ncAllowed=false;$("nonconformityPreview").disabled=true;$("nonconformityPreview").classList.add("planned-module");$("ncEnterLabel").textContent="개발중";$("recurrencePreview").disabled=true;$("recurrencePreview").classList.add("planned-module");$("recurrenceEnterLabel").textContent="개발중";window.SHEWorkspace?.clear();$("riskOpen").disabled=true;$("menu").hidden=true;$("gate").hidden=false;$("gateText").textContent=text;$("retry").hidden=false;$("retry").disabled=false;}
async function verify(){
 if(pending)return pending;
 const n=++seq;
 if(!allowed){$("gateText").textContent=message.loading;$("retry").disabled=true;}
 const task=(async()=>{let timer;try{
  if(!window.SHESEC?.guard)throw Error("Missing authentication module");
  const r=await Promise.race([window.SHESEC.guard("safety",true),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Authentication timeout")),12000);})]);
  if(n!==seq)return false;
  if(!r?.ok||window.SHESEC.permit(r.profile,"safety")!==true){lock(r?.reason==="maintenance"?message.maintenance:message.denied);return false;}
  window.SHEWorkspace?.apply(r.profile);allowed=true;ncAllowed=r.profile?.role==="super_admin"&&r.profile?.status==="approved";$("nonconformityPreview").disabled=!ncAllowed;$("nonconformityPreview").classList.toggle("planned-module",!ncAllowed);$("ncEnterLabel").textContent=ncAllowed?"업무 화면 열기":"개발중";$("recurrencePreview").disabled=!ncAllowed;$("recurrencePreview").classList.toggle("planned-module",!ncAllowed);$("recurrenceEnterLabel").textContent=ncAllowed?"업무 화면 열기":"개발중";$("riskOpen").disabled=false;$("gate").hidden=true;$("menu").hidden=false;return true;
 }catch(_){if(n===seq)lock(message.error);return false;}finally{clearTimeout(timer);}})();
 pending=task;try{return await task;}finally{if(pending===task)pending=null;}
}
$("retry").addEventListener("click",verify);
$("nonconformityPreview").addEventListener("click",()=>{if(!ncAllowed||$("nonconformityPreview").disabled)return;location.href="nonconformity.html?v=20261202-layout1";});
$("recurrencePreview").addEventListener("click",()=>{if(!ncAllowed||$("recurrencePreview").disabled)return;location.href="recurrence.html?v=20261202-r1";});
$("riskOpen").addEventListener("click",()=>{if(!allowed||$("riskOpen").disabled)return;try{sessionStorage.setItem("she_nav_from_portal","risk.html");}catch(_){}location.href="risk.html?view=risk";});
document.addEventListener("she:permission-hint",()=>void verify());
document.addEventListener("she:session-reset",()=>{seq++;pending=null;lock(message.denied);});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)verify();});
window.addEventListener("pageshow",e=>{if(e.persisted){lock(message.loading);verify();}});
setInterval(()=>{if(!document.hidden&&allowed)verify();},45000);
verify();
})();

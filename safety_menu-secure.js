(()=>{"use strict";
const $=id=>document.getElementById(id);let seq=0,pending=null,allowed=false;
function locked(message){allowed=false;window.SHEWorkspace?.clear();$("riskOpen").disabled=true;$("menu").hidden=true;$("gate").hidden=false;$("gateText").textContent=message;$("retry").hidden=false;}
async function verify(){
 if(pending)return pending;const n=++seq;
 const task=(async()=>{let timer;try{
  if(!window.SHESEC?.guard)throw new Error("인증 모듈을 불러오지 못했습니다.");
  const result=await Promise.race([window.SHESEC.guard("safety",true),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("서버 권한 확인 시간 초과")),35000);})]);if(n!==seq)return false;
  if(!result?.ok){locked(result?.reason==="maintenance"?"현재 서버 점검 중입니다.":"승인된 안전 열람 권한이 필요합니다. EHS 메인에서 로그인 또는 권한을 확인해 주세요.");return false;}
  allowed=true;window.SHEWorkspace?.apply(result.profile);$("riskOpen").disabled=false;$("gate").hidden=true;$("menu").hidden=false;return true;
 }catch(_){if(n===seq)locked("권한 확인에 실패했습니다. 네트워크 상태를 확인하고 다시 확인해 주세요.");return false;}finally{clearTimeout(timer);}})();
 pending=task;try{return await task;}finally{if(pending===task)pending=null;}
}
$("retry").addEventListener("click",verify);
$("riskOpen").addEventListener("click",async()=>{if(!allowed||$("riskOpen").disabled)return;if(await verify()){try{sessionStorage.setItem("she_nav_from_portal","index.html");}catch(_){}location.href="index.html?view=risk";}});
document.addEventListener("she:session-reset",()=>{seq++;pending=null;locked("로그인 세션이 변경되었습니다. 다시 로그인해 주세요.");});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)verify();});
window.addEventListener("pageshow",event=>{if(event.persisted){locked("접속 권한을 다시 확인합니다.");verify();}});
setInterval(()=>{if(!document.hidden&&allowed&&window.SHESEC?.routineCheckDue?.()!==false)verify();},45000);verify();
})();

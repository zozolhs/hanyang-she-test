(()=>{"use strict";
const ua=navigator.userAgent||"";
const nativeWebView=/; wv\)|\bwv\b/i.test(ua);
const ios=/iPad|iPhone|iPod/i.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const mode=window.matchMedia("(display-mode: standalone)");
let installPrompt=null,installed=false,busy=false;
function standalone(){return installed||mode.matches||navigator.standalone===true;}
function entries(){return document.querySelectorAll(".ehs-pwa-entry");}
function update(){for(const el of entries()){el.hidden=nativeWebView||standalone()||(!installPrompt&&!ios);}}
function help(message){for(const el of entries()){const p=el.querySelector(".ehs-pwa-help");if(p){p.textContent=message;p.hidden=!message;}}}
window.addEventListener("beforeinstallprompt",event=>{if(nativeWebView||standalone())return;event.preventDefault();installPrompt=event;update();});
window.addEventListener("appinstalled",()=>{installed=true;installPrompt=null;help("");update();});
mode.addEventListener?.("change",update);
for(const el of entries()){el.querySelector("button")?.addEventListener("click",async()=>{
  if(busy||standalone())return;
  if(installPrompt){busy=true;const p=installPrompt;installPrompt=null;try{await p.prompt();const choice=await p.userChoice;if(choice?.outcome==="accepted")installed=true;else help("브라우저 메뉴에서도 앱을 설치할 수 있습니다.");}catch(_){help("브라우저 메뉴에서 앱 설치를 선택해 주세요.");}finally{busy=false;update();}}
  else if(ios)help("Safari에서 공유 버튼 → 홈 화면에 추가 → 웹 앱으로 열기 → 추가를 선택하세요.");
});}
update();
// No preload, no polling, no forced reload, no background sync.
if(!nativeWebView&&window.isSecureContext&&"serviceWorker" in navigator){
 const register=()=>navigator.serviceWorker.register("./ehs-pwa-sw.js",{scope:"./",updateViaCache:"none"}).catch(()=>{});
 if(document.readyState==="complete")register();else window.addEventListener("load",register,{once:true});
}
})();

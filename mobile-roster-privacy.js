/* UI deterrent only. Existing server auth and mobile export policy remain unchanged. */
(()=>{"use strict";
 const mobile=window.matchMedia("(max-width:767px), (hover:none) and (pointer:coarse)");
 const mobileUA=/Android|iPhone|iPad|iPod|Windows Phone/i.test(navigator.userAgent||"") ||
   (navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
 const enabled=()=>mobileUA||mobile.matches;
 const update=()=>document.documentElement.classList.toggle("ehs-roster-mobile-privacy",enabled());
 update();
 if(mobile.addEventListener)mobile.addEventListener("change",update);
 else if(mobile.addListener)mobile.addListener(update);
 const stop=e=>{if(enabled())e.preventDefault();};
 // Copy and cut both export to the clipboard; typing, selection for editing and paste are unaffected.
 document.addEventListener("copy",stop,true);
 document.addEventListener("cut",stop,true);
 document.addEventListener("contextmenu",e=>{
   if(!enabled())return;
   const target=e.target;
   // Preserve editing and paste UI in editable fields.
   if(target?.closest?.('input:not([readonly]):not([disabled]), textarea:not([readonly]):not([disabled]), [contenteditable="true"]'))return;
   e.preventDefault();
 },true);
 // No logging, server calls, forced logout, or change to scrolling.
})();

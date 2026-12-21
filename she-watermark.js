// Screen watermark (2026-12-21): the signed-in user's name, login ID and the current date/time,
// faint and diagonal, repeated over every page and printed with it. It discourages photographing
// or forwarding screens; it does not prevent screenshots (those stay allowed on purpose).
// Display only: no server call, nothing stored, nothing collected. The overlay never takes
// pointer events, so clicking, selecting, scrolling and typing work exactly as before.
// Identity comes from the page's verified session profile (she-v24-index.js), or, on pages that
// do not load it (the ONE-PAGE frame), from the profile that script saved in this tab for the same
// session token. With no signed-in session there is no watermark.
(()=>{
  "use strict";
  const ID="sheWatermark",TOKEN_KEY="she_v24_opaque_session_test",BOOT_KEY="she_v24_boot_profile";
  let layer=null,painted="",timer=0;
  const pad=n=>String(n).padStart(2,"0");
  function stamp(d=new Date()){
    return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes());
  }
  function identity(){
    let token=null;
    try{token=sessionStorage.getItem(TOKEN_KEY);}catch{}
    if(!token)return null;
    let p=null;
    try{p=window.SHESEC&&window.SHESEC.profile;}catch{}
    if(!p||!p.login_id){
      // Same tab, same session token only: the saved profile is tagged with the token's tail.
      try{
        const v=JSON.parse(sessionStorage.getItem(BOOT_KEY)||"null");
        if(v&&v.t===token.slice(-16)&&v.p)p=v.p;
      }catch{}
    }
    if(!p||(p.status&&p.status!=="approved"))return null;
    const name=String(p.name||p.display_name||"").trim().slice(0,40);
    const login=String(p.login_id||"").trim().slice(0,40);
    if(!name&&!login)return null;
    return name&&login?name+" ("+login+")":name||login;
  }
  const xml=s=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function tile(text){
    // One 360x220 tile, text rotated -28 degrees; the browser repeats it. Two lines so long
    // names stay inside the tile. Low opacity keeps every screen readable.
    const [who,when]=text.split("\n");
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220" viewBox="0 0 360 220">'+
      '<g transform="rotate(-28 180 110)" fill="#475569" fill-opacity="0.13" font-family="Malgun Gothic,Apple SD Gothic Neo,Noto Sans KR,sans-serif" font-size="15" font-weight="600" text-anchor="middle">'+
      '<text x="180" y="104">'+xml(who)+'</text><text x="180" y="126">'+xml(when)+'</text></g></svg>';
    return 'url("data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)+'")';
  }
  // Styles go on the element through the CSSOM (allowed by the pages' style-src 'self' policy,
  // which would refuse an injected <style>). Inline !important also wins over any page print rule.
  const STYLE={position:"fixed",inset:"0",display:"block","z-index":"2147483000","pointer-events":"none",
    "user-select":"none","-webkit-user-select":"none","background-repeat":"repeat","background-position":"0 0",
    "-webkit-print-color-adjust":"exact","print-color-adjust":"exact",visibility:"visible",opacity:"1",margin:"0",padding:"0"};
  function styleLayer(el){for(const [k,v] of Object.entries(STYLE))el.style.setProperty(k,v,"important");}
  function remove(){painted="";if(layer){layer.remove();layer=null;}}
  function paint(){
    if(!document.body)return;
    const who=identity();
    if(!who){remove();return;}
    const text=who+"\n"+stamp();
    if(layer&&layer.isConnected&&painted===text)return;
    if(!layer||!layer.isConnected){
      layer=document.getElementById(ID)||document.createElement("div");
      layer.id=ID;layer.setAttribute("aria-hidden","true");styleLayer(layer);
      document.body.append(layer);
    }
    layer.style.backgroundImage=tile(text);
    painted=text;
  }
  function start(){
    paint();
    // Minute clock: one cheap string compare per minute; the image is rebuilt only when the text changes.
    if(!timer)timer=setInterval(paint,60000);
  }
  document.addEventListener("she:authorized",()=>setTimeout(paint,0));
  document.addEventListener("she:session-reset",remove);
  window.addEventListener("beforeprint",paint);
  window.addEventListener("storage",e=>{if(e.key===null||e.key===TOKEN_KEY)paint();});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")paint();});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
  // The verified profile can arrive a moment after load (first page of a tab).
  window.addEventListener("load",()=>{setTimeout(paint,1500);setTimeout(paint,5000);},{once:true});
})();

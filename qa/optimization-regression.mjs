import {readHealthSource} from '../tests/health-source.mjs';
import {readPortalSource} from '../tests/portal-source.mjs';
import {readRosterSource} from '../tests/roster-source.mjs';
import {readEducationSource} from '../tests/education-source.mjs';
import fs from "node:fs/promises";
import {createRequire} from "node:module";
import vm from "node:vm";
const require=createRequire(process.env.RUNNER_TEMP+"/ehsqa/package.json"),{chromium}=require("playwright-core");
let count=0,failed=0;
function check(name,v){console.log("OPT_CHECK",name,v?"PASS":"FAIL");count++;if(!v)failed++;}
const read=n=>n==="health_check.html"?Promise.resolve(readHealthSource()):n==="index.html"?Promise.resolve(readPortalSource()):fs.readFile(n,"utf8");
function between(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+1);if(i<0||j<0)throw Error("anchor "+a);return s.slice(i,j);}
const files=["index.html","risk.html","roster.html","dashboard.html","health_menu.html","health_followup.html","health_check.html","safety_menu.html","nonconformity.html","recurrence.html","community.html","site-standards.html","notices.html","ehs-preview.html"];
for(const n of files){const s=n==="roster.html"?readRosterSource():n==="dashboard.html"?readEducationSource():await read(n);try{for(const m of s.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);check(n+"_syntax",true);}catch{check(n+"_syntax",false);}}
for(const n of ["she-v24-index.js","roster-smart-view.js"]){try{new vm.Script(await read(n));check(n+"_syntax",true);}catch{check(n+"_syntax",false);}}
const auth=await read("she-v24-index.js"),wrapper=between(auth,"const inFlightReads=new Map();","async function requestDirect(");
const h=new Function("structuredClone","let token='A',sessionEpoch=1,authorizationEpoch=1,calls=0,pending=[];function requestDirect(k,a,d){calls++;return new Promise((resolve,reject)=>pending.push({resolve,reject,k,a,d}));}"+wrapper+";return {request,pending,calls:()=>calls,epoch:()=>authorizationEpoch++,logout:()=>{token=null;sessionEpoch++;inFlightReads.clear()},login:()=>{token='B';sessionEpoch++}}")(structuredClone);
let a=h.request("extension","education_scoped_read",{scope:"education_schedule"}),b=h.request("extension","education_scoped_read",{scope:"education_schedule"});
check("identical_reads_coalesced",h.calls()===1);h.pending.shift().resolve({rows:[1]});const [x,y]=await Promise.all([a,b]);x.rows.push(2);check("duplicate_result_isolation",y.rows.length===1);
a=h.request("extension","education_scoped_read",{scope:"education_schedule"});check("no_completed_response_cache",h.calls()===2);h.pending.shift().resolve({ok:true});await a;
a=h.request("extension","education_scoped_read",{scope:"education_schedule"});b=h.request("extension","education_scoped_read",{scope:"education_iris"});check("scope_isolation",h.calls()===4);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b]);
a=h.request("extension","education_scoped_read",{scope:"education_schedule"});h.epoch();b=h.request("extension","education_scoped_read",{scope:"education_schedule"});check("authorization_epoch_isolation",h.calls()===6);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b]);
a=h.request("extension","education_scoped_read",{scope:"education_schedule"});const w=h.request("extension","education_scoped_save",{scope:"education_schedule"});b=h.request("extension","education_scoped_read",{scope:"education_schedule"});check("mutation_boundary",h.calls()===9);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b,w]);
a=h.request("extension","education_scoped_save",{scope:"education_schedule"});b=h.request("extension","education_scoped_save",{scope:"education_schedule"});check("writes_never_coalesced",h.calls()===11);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b]);
a=h.request("auth","session_check");b=h.request("auth","session_check");check("auth_checks_never_coalesced",h.calls()===13);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b]);
a=h.request("extension","education_scoped_read",{scope:"education_schedule"});h.logout();h.login();b=h.request("extension","education_scoped_read",{scope:"education_schedule"});check("session_boundary",h.calls()===15);h.pending.splice(0).forEach(p=>p.resolve({ok:true}));await Promise.all([a,b]);
const risk=await read("risk-server-compat.js"),map=new Function(between(risk,"async function mapRiskBatches(","  async function loadAllDataFromSupabase(")+"\nreturn mapRiskBatches")();
for(const limit of [2,3]){let active=0,peak=0;const result=await map(Array.from({length:8},(_,i)=>i),limit,async i=>{peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,2));active--;return i});check("risk_limit_"+limit,peak===limit&&result.every((v,i)=>v===i));}
const roster=await read("roster-smart-view.js"),memo=between(roster,"let smartMemo=null;","document.addEventListener(\"she:session-reset\"");
const m=new Function("rosterView","recordState","parseEducation","must","todayCacheInvalidation",memo+"\nreturn getSmartMemo");
let evaluations=0;const rv={filterEpoch:0,lastDay:"2026-12-03"},records=[{uid:"1",name:"QA",company:"A",edu:"8h"},{uid:"2",name:"QB",company:"B",edu:"2h"}],f=m(rv,r=>{evaluations++;return {resigned:false,expired:false,soon:false}},v=>({completed:v==="8h"}),["edu"],()=>{});
const first=f(records);f(records);check("roster_memo_reuse",evaluations===2&&first.counts.active===2&&first.counts.incomplete===1);records[1].edu="8h";rv.filterEpoch++;const second=f(records);check("roster_memo_edit_invalidation",evaluations===4&&second.counts.incomplete===0);rv.lastDay="2026-12-04";f(records);check("roster_memo_day_invalidation",evaluations===6);
const searchRows=Array.from({length:10000},(_,i)=>({uid:String(i),name:" ＡＢＣ 김"+i,company:"업체"+(i%5),workerNo:"W"+i,job:"배관",process:"P5",phoneModel:i%2?"Ａ１２":null,edu:"8h"}));
const searchRV={records:searchRows,filterEpoch:0,lastDay:"2026-12-09"};
const lazy=new Function("rosterView","recordState","parseEducation","must","todayCacheInvalidation",memo+"\nreturn {getSmartMemo,smartSearchText}")(searchRV,()=>({resigned:false,expired:false,soon:false}),()=>({completed:true}),["edu"],()=>{});
const lazyFirst=lazy.getSmartMemo(searchRows);
check("smart_search_no_eager_index_10000",lazyFirst.search===null);
const referenceSearch=rec=>[rec.name,rec.workerNo,rec.company,rec.job,rec.process,rec.phoneModel].join(" ").normalize("NFKC").toLowerCase();
check("smart_search_exact_parity_10000",searchRows.every(rec=>lazy.smartSearchText(rec)===referenceSearch(rec)));
const lazyIndex=lazyFirst.search;lazy.smartSearchText(searchRows[0]);
check("smart_search_reuses_index",lazyFirst.search===lazyIndex&&lazyIndex.size===10000);
searchRows[0].name="수정";searchRV.filterEpoch++;const lazyNext=lazy.getSmartMemo(searchRows);
check("smart_search_rebuild_after_edit",lazyNext.search===null&&lazy.smartSearchText(searchRows[0])===referenceSearch(searchRows[0])&&lazyNext.search!==lazyIndex);
const smartCount=new Function("smartSelectable","class SmartWindow{}\n"+between(roster,"function smartSelectionState(","function syncSmartChecks(")+"\nreturn smartSelectionState")(rec=>Boolean(rec&&!rec.resigned));
for(const n of [0,1,24,150,5285,10000]){
 const records=Array.from({length:n},(_,i)=>({uid:String(i),resigned:i%7===0}));
 for(const step of [1,2,7,150,10001]){
  const selection=new Set(records.filter((_,i)=>i%step===0).map(x=>x.uid));selection.add("missing");
  const eligible=records.filter(rec=>!rec.resigned),total=eligible.length,count=eligible.reduce((k,rec)=>k+Number(selection.has(rec.uid)),0);
  const expected={total,count,checked:total>0&&count===total,partial:count>0&&count<total};
  check("smart_selection_parity_"+n+"_"+step,JSON.stringify(smartCount(selection,records))===JSON.stringify(expected));
 }
}
check("smart_company_snapshot",roster.includes("const company=companyInput.value;\n const result=all.filter(rec=>matches(rec,term,company));"));
const dashboard=readEducationSource();check("scoped_read_version",dashboard.includes("educationScoped.read(scoped,state.ready&&!discardDirty?state.scheduleTimestamp:null)"));check("scoped_roster_view_version",dashboard.includes("educationScoped.roster(scoped,cached?state.rosterVersion:null,cached?state.rosterView:null,cached?state.roster:null)"));check("scoped_revision_guard",dashboard.includes("if(!current()||state.dirty&&!discardDirty||state.revision!==revision||state.scheduleTimestamp!==base||discardDirty&&state.saving)return false;"));
const old=await read("index.html");check("forced_postlogin_check_preserved",old.includes("if(!await checkAccess(true)&&!state.maintenance"));
let browser;
try{
 browser=await chromium.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const site="https://zozolhs.github.io/hanyang-she-test/";
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.hostname==="ahmqthuympannqsrszvv.supabase.co")return route.fulfill({status:401,contentType:"application/json",body:'{"error":"QA no session"}'});
  if(u.href.startsWith(site)){
   const name=u.pathname.slice(new URL(site).pathname.length);
   if(!/^[A-Za-z0-9_.-]+\.(html|js|css)$/.test(name))return route.continue();
   try{const body=await fs.readFile(name);return route.fulfill({status:200,contentType:name.endsWith(".js")?"application/javascript; charset=utf-8":name.endsWith(".css")?"text/css; charset=utf-8":"text/html; charset=utf-8",body});}catch{return route.continue();}
  }
  return route.continue();
 });
 const p=await context.newPage();
 await p.goto(site+"index.html",{waitUntil:"domcontentloaded",timeout:30000});
 await p.locator("#sheGateMobileSwitch").waitFor({state:"visible",timeout:15000});
 check("mobile_login_switch",await p.locator("#sheGateModeWrap").isHidden()&&await p.locator("#sheGatePin").isHidden());
 await p.locator("#sheGateBirth").fill("synthetic-password");await p.locator("#sheGateMobileSwitch").click();
 check("mobile_signup_view",await p.locator("#sheGatePin").isVisible()&&await p.locator("#sheGateTitle").textContent()==="신규 회원가입"&&await p.locator("#sheGateBirth").inputValue()==="");
 await p.locator("#sheGateMobileSwitch").click();check("mobile_login_return",await p.locator("#sheGatePin").isHidden());
 for(const width of [320,390,768,1440]){
  await p.setViewportSize({width,height:844});
  const v=await p.evaluate(()=>{const b=document.querySelector("#sheAuthOverlay .she-gate-box").getBoundingClientRect();return {left:b.left,right:b.right,w:innerWidth,mode:getComputedStyle(document.getElementById("sheGateModeWrap")).display};});
  check("login_width_"+width,v.left>=-1&&v.right<=v.w+1&&(width<901?v.mode==="none":v.mode!=="none"));
 }
 for(const [file,num] of [["nonconformity.html",8],["recurrence.html",5],["community.html",5]]){
  try{
   await p.setViewportSize({width:390,height:844});await p.goto(site+file,{waitUntil:"domcontentloaded",timeout:25000});
   const setup=await p.evaluate(n=>{const t=document.querySelector("table.ehs-mobile-list");if(!t)return false;for(let e=t;e;e=e.parentElement){e.hidden=false;if(getComputedStyle(e).display==="none")e.style.display="block";}const body=t.tBodies[0]||t.createTBody();body.replaceChildren();const tr=body.insertRow();for(let i=0;i<n;i++){const td=tr.insertCell();td.textContent="가상 시험 데이터 "+i+" · 긴 자료명";}return true;},num);
   if(!setup)throw Error("fixture");
   const mobile=await p.evaluate(()=>{const t=document.querySelector("table.ehs-mobile-list"),r=t.tBodies[0].rows[0];return {style:getComputedStyle(r).display,labels:[...r.cells].every(c=>getComputedStyle(c,"::before").content!=="none"&&getComputedStyle(c,"::before").content!=='""'),width:t.getBoundingClientRect().width,container:t.parentElement.clientWidth}});
   check(file+"_mobile_cards",mobile.style==="grid"&&mobile.labels&&mobile.width<=mobile.container+2);
   await p.setViewportSize({width:1440,height:900});const desktop=await p.evaluate(()=>getComputedStyle(document.querySelector("table.ehs-mobile-list tbody tr")).display);check(file+"_desktop_table",desktop==="table-row");
  }catch(e){check(file+"_layout",false);console.log("LAYOUT_ERROR",file,String(e.message).slice(0,140));}
 }
 await p.goto(site+"notices.html",{waitUntil:"domcontentloaded"});await p.waitForURL("**/ehs-preview.html?module=library");check("retired_notice_redirect",true);
 await p.goto(site+"weather.html",{waitUntil:"domcontentloaded"});check("weather_no_unauthorized_frame",await p.locator("#weatherFrame iframe").count()===0);
 await import("../tests/law-workspace-navigation.mjs");
 check("library_home_weather", (await read("index.html")).includes("현장기준 · 기상안전관리 · 산업안전보건법"));
 // Use the real session client with isolated auth responses and a local frame fixture.
 const weatherPage=await context.newPage();
 weatherPage.setDefaultTimeout(8000);
 let approved=true;
 await weatherPage.route("https://ahmqthuympannqsrszvv.supabase.co/**",route=>route.fulfill({
  json:{account:{id:"qa",role:"user",status:approved?"approved":"blocked",permissions:{}}}
 }));
 await weatherPage.route("https://endearing-cendol-87a590.netlify.app/weather",route=>route.fulfill({
  contentType:"text/html",
  body:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
   body{margin:0}
   header{height:69px}
   #qaMap{position:absolute;inset:69px 620px 0 0}
   #qaLayers{position:absolute;top:16px;left:16px;width:280px;height:180px}
   #qaSite{position:absolute;left:50%;top:50%}
   #qaPanel{position:absolute;inset:69px 0 0 auto;width:620px;overflow-y:auto}
   @media(max-width:1023px){
    #qaMap{right:0;bottom:90px}
    #qaPanel{inset:auto 0 0;width:100%;height:90px}
   }
  </style><header>QA weather</header><main id="qaMap"><aside id="qaLayers">위험 레이어</aside><span id="qaSite"></span></main>
  <aside id="qaPanel"><p>기상 예보</p><div style="height:1500px">시간별 예보</div></aside>
  <script>
   const map=document.getElementById("qaMap"),site=document.getElementById("qaSite");
   let mobileMapSize=0;
   function projectSite(){
    if(innerWidth<1024){
     mobileMapSize=Math.min(718,innerWidth-(innerWidth<=380?26:34));
    }else if(mobileMapSize){
     site.style.left=(map.clientWidth+mobileMapSize)/2+"px";
     site.style.top=(map.clientHeight+mobileMapSize)/2+"px";
     mobileMapSize=0;
    }
   }
   projectSite();
   window.addEventListener("resize",projectSite);
  </script>`
 }));
 await weatherPage.addInitScript(origin=>{
  if(location.origin===origin)sessionStorage.setItem("she_v24_opaque_session_test","qa-session");
 },new URL(site).origin);
 await weatherPage.goto(site+"ehs-preview.html?module=library");
 await weatherPage.locator('a[href*="weather.html"]').click();
 const frame=weatherPage.locator("#weatherFrame iframe");
 const provider=weatherPage.frameLocator("#weatherFrame iframe");
 await frame.waitFor();
 await frame.scrollIntoViewIfNeeded();
 await provider.getByText("QA weather").waitFor();
 check("weather_approved_lazy",await frame.getAttribute("loading")==="lazy"&&await frame.getAttribute("src")===await weatherPage.locator("#weatherFallback").getAttribute("href"));
 for(const width of [320,390,768,1440]){
  await weatherPage.setViewportSize({width,height:844});
  const box=await frame.boundingBox();
  check("weather_width_"+width,box&&box.width>0&&box.x>=-1&&box.x+box.width<=width+1);
 }
 // The provider's map fills the visible area and the live frame survives every view change.
 await weatherPage.setViewportSize({width:390,height:844});
 await frame.evaluate(e=>e.dataset.instance="first");
 const wide=weatherPage.locator("#weatherWide"),exit=weatherPage.locator("#weatherExit"),view=weatherPage.locator("#weatherView");
 await wide.click();
 await exit.waitFor();
 const landscapeFit=()=>weatherPage.evaluate(()=>{
  const viewport=document.getElementById("weatherViewport");
  return viewport.clientWidth>viewport.clientHeight&&[viewport,document.getElementById("weatherView"),document.getElementById("weatherExit")].every(element=>{
   const {left,top,right,bottom}=element.getBoundingClientRect();
   return left>=-1&&top>=-1&&right<=innerWidth+1&&bottom<=innerHeight+1;
  });
 });
 const mapFillsViewport=async(checkSite=false)=>{
  await weatherPage.locator("#weatherFrame.map-sizing").waitFor({state:"detached"});
  const crop=await weatherPage.locator("#weatherViewport").evaluate(element=>{
   const iframe=element.querySelector("iframe");
   return {left:-iframe.offsetLeft,top:-iframe.offsetTop,width:element.clientWidth,height:element.clientHeight};
  });
  return provider.locator("#qaMap").evaluate((element,{visible,checkSite})=>{
   const map=element.getBoundingClientRect();
   const layers=element.querySelector("#qaLayers").getBoundingClientRect();
   const fills=layers.right<=visible.left&&map.left<=visible.left&&map.top<=visible.top
    &&map.right>=visible.left+visible.width&&map.bottom>=visible.top+visible.height;
   if(!checkSite)return fills;
   const site=element.querySelector("#qaSite").getBoundingClientRect();
   const nearCenter=(x,y)=>Math.abs(x-visible.left-visible.width/2)<16&&Math.abs(y-visible.top-visible.height/2)<16;
   return fills&&nearCenter(site.left,site.top)&&nearCenter(map.left+map.width/2,map.top+map.height/2);
  },{visible:crop,checkSite});
 };
 check("weather_portrait_to_wide",await landscapeFit()&&await mapFillsViewport());
 check("weather_portrait_site_stays_centered",await mapFillsViewport(true));
 await exit.click();
 await weatherPage.waitForFunction(()=>!document.fullscreenElement);
 check("weather_wide_restore",await exit.isHidden()&&await frame.getAttribute("data-instance")==="first");
 await weatherPage.evaluate(()=>Object.defineProperty(document,"fullscreenEnabled",{value:false,configurable:true}));
 await weatherPage.setViewportSize({width:844,height:390});
 await wide.click();
 check("weather_landscape_map_fills_viewport",await landscapeFit()&&await mapFillsViewport()
  &&await weatherPage.locator("#weatherViewport").evaluate(element=>element.clientHeight===element.closest(".weather-stage").clientHeight));
 const mapSize=await frame.evaluate(element=>[element.clientWidth,element.clientHeight].join("x"));
 await view.click();
 const panelFit=async()=>{
  const {x,width,scale,view,verticalFit}=await frame.evaluate(element=>{
   const frameBox=element.getBoundingClientRect(),viewport=element.parentElement.getBoundingClientRect();
   return {x:frameBox.left-viewport.left,width:element.clientWidth,scale:frameBox.width/element.clientWidth,view:viewport.width,
    verticalFit:Math.abs(frameBox.top-viewport.top)<2&&Math.abs(frameBox.bottom-viewport.bottom)<2};
  });
  const panel=await provider.locator("#qaPanel").evaluate(element=>({left:element.offsetLeft,width:element.clientWidth,scrolls:element.scrollHeight>element.clientHeight}));
  return verticalFit&&Math.abs(x+width*scale-view)<2&&x+panel.left*scale>=view*.55
   &&panel.width*scale>=180&&panel.scrolls;
 };
 check("weather_info_docked_beside_map",await landscapeFit()&&await panelFit()
  &&await frame.getAttribute("data-instance")==="first");
 check("weather_dock_leaves_map_interactive",await frame.evaluate(element=>document.elementFromPoint(250,150)===element));
 const layers=weatherPage.locator("#weatherLayers");
 await layers.click();
 check("weather_layers_keep_map_visible",await frame.evaluate(element=>element.offsetLeft===0)&&await frame.getAttribute("data-instance")==="first");
 await layers.click();
 check("weather_info_dock_restored",await panelFit());
 await view.click();
 check("weather_map_toggle",await mapFillsViewport()&&await frame.getAttribute("data-instance")==="first"
  &&await frame.evaluate(element=>[element.clientWidth,element.clientHeight].join("x"))===mapSize);
 await exit.click();
 await weatherPage.setViewportSize({width:360,height:740});
 await wide.click();
 check("weather_wide_fallback",await landscapeFit()&&await mapFillsViewport()&&await exit.isVisible());
 approved=false;
 await weatherPage.evaluate(()=>document.dispatchEvent(new Event("she:permission-hint")));
 await frame.waitFor({state:"detached"});
 check("weather_revoked",await weatherPage.locator("#access").isVisible()&&!await weatherPage.locator("#weatherFallback").getAttribute("href"));
 check("weather_wide_revoke",await exit.isHidden()&&await weatherPage.evaluate(()=>!document.documentElement.classList.contains("weather-wide")));
 approved=true;
 await weatherPage.reload();
 await frame.waitFor();
 await weatherPage.evaluate(()=>document.dispatchEvent(new Event("she:session-reset")));
 check("weather_session_reset",await frame.count()===0&&await weatherPage.locator("#app").isHidden());
 await context.close();
}catch(e){check("browser_execution",false);console.log("BROWSER_ERROR",String(e.message).slice(0,180));}finally{if(browser)await browser.close();}
console.log("OPT_TOTAL",count-failed,count);if(failed)process.exitCode=1;

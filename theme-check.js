(()=>{"use strict";
const $=id=>document.getElementById(id),FN="she-v24-theme";
const DAY={mon:"월",tue:"화",wed:"수",thu:"목",fri:"금"},ORDER=Object.keys(DAY),KIND={before:"점검 사진",after:"조치 사진"},PER_SIDE=3;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const btn=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;};
const kst=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const weekday=d=>new Date(d+"T00:00:00Z").getUTCDay(),shift=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
const mobile=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1)||matchMedia("(max-width:700px)").matches;
let profile=null,epoch=0,verification=null,busy=false,dirty=false,writable=false,formAdmin=false,rows=[],forms=[],loaded=false,current=null,urls=new Map(),month=kst().slice(0,7);
const canWrite=()=>["accident","penalty"].some(m=>window.SHESEC?.canWrite(profile,m)===true);
function msg(text="",error=false){$("message").textContent=text;$("message").className="msg"+(error?" error":" success");$("message").hidden=!text;}
function dropUrls(){for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();}
function clearSheet(){current=null;dirty=false;dropUrls();$("sheet").replaceChildren();$("sheet").hidden=true;$("empty").hidden=false;mark();}
function lock(text){epoch++;profile=null;busy=writable=formAdmin=loaded=false;rows=[];forms=[];clearSheet();$("rows").replaceChildren();$("app").hidden=true;$("gateText").textContent=text;$("gate").hidden=false;msg("");window.SHEWorkspace?.clear();}
function leave(){return !busy&&(!dirty||confirm("입력 중인 내용을 저장하지 않고 이동하시겠습니까?"));}
async function api(action,data={}){const n=epoch;return window.SHESEC.edge(FN,{json:{action,...data},isCurrent:()=>n===epoch&&!!profile,onDenied:()=>void verify()});}
async function file(action,id){const n=epoch;return window.SHESEC.edge(FN,{json:{action,id},binary:"blob",isCurrent:()=>n===epoch&&!!profile,onDenied:()=>void verify()});}
async function send(fields){const body=new FormData(),n=epoch;for(const [k,v] of Object.entries(fields))body.append(k,v);return window.SHESEC.edge(FN,{body,isCurrent:()=>n===epoch&&!!profile,onDenied:()=>void verify()});}
function controls(){
 $("create").hidden=!writable;$("create").disabled=busy||!newest();$("month").disabled=$("refresh").disabled=busy;
 $("download").hidden=mobile();$("download").disabled=busy||!rows.length;
 $("formOpen").hidden=!formAdmin||mobile();$("formOpen").disabled=busy;$("formOpen").textContent=newest()?"양식 교체":"양식 등록";
 for(const n of $("sheet").querySelectorAll("button,input,select,textarea"))n.disabled=busy||n.dataset.fixed==="1";
 for(const b of $("rows").querySelectorAll("button"))b.disabled=busy;
}
async function run(text,fn){if(busy||!profile)return false;const n=epoch;busy=true;controls();msg(text);try{await fn();return n===epoch;}catch(e){if(n===epoch)msg(e?.message||"작업 실패",true);return false;}finally{if(n===epoch){busy=false;controls();}}}
const newest=()=>forms[0]||null,formOf=s=>forms.find(f=>f.id===s.form_id)?.forms?.[s.theme]||null;
const sum=(s,k)=>s.items.reduce((n,x)=>n+(Number(x[k])||0),0),photos=(s,k)=>s.photos.filter(p=>p.kind===k).length;
const strip=t=>String(t||"").replace(/^\(\s*|\s*\)$/g,"");
function mark(){for(const tr of $("rows").querySelectorAll("tr[data-id]"))tr.classList.toggle("theme-on",tr.dataset.id===current?.id);}
function renderList(){
 const root=$("rows");root.replaceChildren();
 for(const s of rows){const tr=el("tr");tr.dataset.id=s.id;const add=(label,v,cls)=>{const td=el("td",typeof v==="string"?v:undefined,cls);td.dataset.label=label;if(typeof v!=="string")td.append(v);tr.append(td);};
  const link=btn(EHSThemePptx.period(s.check_from,s.check_to)+" ("+DAY[s.theme]+")",()=>{if(current?.id!==s.id&&leave()){msg("");openSheet(s);}},"theme-link");
  add("점검일",link);add("테마",strip(formOf(s)?.title));add("공종",s.trade||"-");add("점검팀",s.team||"-");add("점검자",s.inspector);const bad=sum(s,"b");add("불량",String(bad),bad?"theme-bad":"");
  add("사진",photos(s,"before")+" / "+photos(s,"after"));root.append(tr);}
 if(!rows.length){const tr=el("tr"),td=el("td",newest()?"이 달에 등록된 점검표가 없습니다.":formAdmin?"먼저 '양식 등록'으로 월~금 PPTX 양식을 올려 주세요.":"등록된 양식이 없습니다. 최고관리자에게 양식 등록을 요청하세요.","empty");td.colSpan=5;tr.append(td);root.append(tr);}
 $("count").textContent=rows.length+"건";mark();
}
async function load(keep){const n=epoch,want=month,r=await api("list",{month:want});if(n!==epoch||want!==month)return;rows=r.rows||[];forms=r.forms||[];writable=r.writable===true&&canWrite();formAdmin=r.form_admin===true;loaded=true;renderList();
 if(keep){const s=rows.find(x=>x.id===keep);if(s)openSheet(s);else clearSheet();}}
const reload=(text="조회 중")=>run(text,async()=>{await load(current?.id);msg("");});
function draftFor(date){let d=date;while([0,6].includes(weekday(d)))d=shift(d,-1);const theme=ORDER[weekday(d)-1],form=newest();return {id:null,request_id:crypto.randomUUID(),form_id:form.id,theme,check_from:d,check_to:d,trade:"",team:"",inspector:"",items:blank(form.forms[theme]),photos:[],revision:0};}
const blank=form=>form.items.map(()=>({t:null,g:null,b:null,n:""}));
function create(){if(!writable||!newest()||!leave())return;msg("");const today=kst(),last=shift(month+"-01",31).slice(0,8)+"01";openSheet(draftFor(today.startsWith(month)?today:shift(last,-1)<today?shift(last,-1):today));$("sheetPanel").scrollIntoView({block:"start",behavior:"instant"});}
function openSheet(source){
 dropUrls();current=structuredClone(source);dirty=false;$("empty").hidden=true;$("sheet").hidden=false;renderSheet();mark();controls();}
function touch(){dirty=true;$("sheetState").textContent="저장 전";}
function field(label,input){const w=el("label",undefined,"theme-field");w.append(el("span",label),input);return w;}
function renderSheet(){
 const s=current,form=formOf(s),root=$("sheet"),edit=writable;root.replaceChildren();if(!form){root.append(el("p","이 점검표의 양식을 찾을 수 없습니다.","empty"));return;}
 const paper=el("div",undefined,"theme-paper"),head=el("div",undefined,"theme-head");
 head.append(el("strong","("+DAY[s.theme]+"요일)  일일테마점검 체크시트"));const state=el("span",s.id?"저장됨":"새 점검표","hint");state.id="sheetState";head.append(state);
 paper.append(head);if(form.basis)paper.append(el("p",form.basis,"theme-basis"));paper.append(el("div",form.title,"theme-title"));
 const info=el("div",undefined,"theme-info"),input=(type,value,change)=>{const i=el("input");i.type=type;i.value=value;i.readOnly=!edit;if(type==="date"){if(!edit)i.dataset.fixed="1";}i.addEventListener("input",()=>{change(i.value);touch();});return i;};
 info.append(field("현장명",Object.assign(el("output",form.site||"—"))),field("현장소장",el("output",form.manager||"—")));
 const from=input("date",s.check_from,v=>{const same=s.check_to===s.check_from||s.check_to<v;s.check_from=v;if(same&&v){s.check_to=v;to.value=v;}if(!s.id&&v&&![0,6].includes(weekday(v)))setTheme(ORDER[weekday(v)-1],true);});from.max=kst();
 const to=input("date",s.check_to,v=>{s.check_to=v;});from.setAttribute("aria-label","점검기간 시작");to.setAttribute("aria-label","점검기간 끝");
 const range=el("span",undefined,"theme-range");range.append(from,el("span","~"),to);const wrap=el("div",undefined,"theme-field theme-period");wrap.append(el("span","점검기간"),range);info.append(wrap);
 const br=el("i");br.className="theme-break";info.append(br);
 for(const [key,label] of [["trade","공종"],["team","점검팀"]]){const box=input("text",s[key]||"",v=>{s[key]=v;});box.maxLength=30;box.id=key;info.append(field(label,box));}
 const who=input("text",s.inspector,v=>{s.inspector=v;});who.maxLength=60;who.id="inspector";info.append(field("점검자",who));
 if(!s.id){const pick=el("select");pick.id="themePick";for(const k of ORDER)pick.add(new Option(DAY[k]+"요일 양식",k));pick.value=s.theme;pick.onchange=()=>{if(!setTheme(pick.value))pick.value=s.theme;};info.append(field("양식 선택",pick));}
 paper.append(info);
 const grid=el("div",undefined,"theme-grid");for(const t of ["No.","점검 내용","점검수","양호","불량","불합리 내용 및 조치 결과"])grid.append(el("div",t,"theme-th"));
 form.items.forEach((it,i)=>{const v=s.items[i],first=!!it.no,cell=(node,cls)=>{node.classList.add("theme-td",...cls.split(" "));if(first)node.classList.add("theme-first");grid.append(node);return node;};
  cell(el("div",it.no),"theme-no");cell(el("div",(it.sub?"- ":"")+it.text),it.sub?"theme-text theme-sub":"theme-text");
  for(const [k,label] of [["t","점검수"],["g","양호"],["b","불량"]]){const c=el("label"),n=el("input");c.dataset.label=label;n.type="text";n.inputMode="numeric";n.maxLength=4;n.value=v[k]??"";n.readOnly=!edit;n.setAttribute("aria-label",(i+1)+"행 "+label);n.dataset.cell=i+k;n.addEventListener("input",()=>{const x=n.value.replace(/\D/g,"");if(x!==n.value)n.value=x;v[k]=x===""?null:Number(x);touch();});c.append(n);cell(c,"theme-num");}
  const c=el("label"),n=el("textarea");c.dataset.label="불합리 내용 및 조치 결과";n.rows=1;n.maxLength=200;n.value=v.n;n.readOnly=!edit;n.setAttribute("aria-label",(i+1)+"행 불합리 내용 및 조치 결과");const grow=()=>{n.style.height="auto";n.style.height=n.scrollHeight+"px";};n.addEventListener("input",()=>{v.n=n.value;touch();grow();});if(v.n)requestAnimationFrame(grow);c.append(n);cell(c,"theme-note");});
 paper.append(grid);
 const pics=el("div",undefined,"theme-photos");for(const kind of ["before","after"])pics.append(photoBox(kind));paper.append(pics);root.append(paper);
 if(edit){const bar=el("div",undefined,"actions theme-actions");if(s.id)bar.append(btn("삭제",remove,"perf-danger"));bar.append(btn("닫기",()=>{if(leave()){msg("");clearSheet();}}),btn("저장",()=>void run("저장 중",async()=>{await save();msg("저장 완료");}),"primary"));root.append(bar);}
}
function setTheme(theme,quiet=false){const s=current;if(theme===s.theme)return true;const used=s.items.some(x=>x.t!==null||x.g!==null||x.b!==null||x.n);if(used){if(quiet)return false;if(!confirm("양식을 바꾸면 입력한 점검 결과가 지워집니다. 바꾸시겠습니까?"))return false;}s.theme=theme;s.items=blank(formOf(s));renderSheet();touch();controls();return true;}
function photoBox(kind){
 const s=current,box=el("section",undefined,"theme-photo"),list=el("div",undefined,"theme-shots"),mine=s.photos.filter(p=>p.kind===kind);box.append(el("h3",KIND[kind]));box.dataset.kind=kind;
 for(const p of mine){const fig=el("figure"),img=el("img");img.alt=KIND[kind];img.width=p.width;img.height=p.height;fig.append(img);if(writable)fig.append(btn("삭제",()=>{if(confirm("이 사진을 삭제하시겠습니까?"))void run("사진 삭제 중",async()=>{await api("photo_delete",{id:p.id});await afterPhoto();msg("사진 삭제 완료");});}));list.append(fig);void show(p,img);}
 if(writable&&mine.length<PER_SIDE){const pick=el("label",undefined,"theme-drop"),input=el("input");input.type="file";input.accept="image/*";input.multiple=true;input.setAttribute("aria-label",KIND[kind]+" 추가");input.onchange=()=>{const files=[...input.files];input.value="";void addPhotos(kind,files);};pick.append(input,el("span","사진을 끌어다 놓거나 눌러서 선택 ("+mine.length+"/"+PER_SIDE+")"));list.append(pick);
  box.addEventListener("dragover",e=>{e.preventDefault();box.classList.add("theme-over");});box.addEventListener("dragleave",()=>box.classList.remove("theme-over"));box.addEventListener("drop",e=>{e.preventDefault();box.classList.remove("theme-over");void addPhotos(kind,[...e.dataTransfer.files]);});}
 else if(!mine.length)list.append(el("p","등록된 사진이 없습니다.","hint"));
 box.append(list);return box;
}
async function show(p,img){const owner=current;try{let u=urls.get(p.id);if(!u){const blob=await file("photo_view",p.id);if(owner!==current)return;u=URL.createObjectURL(blob);urls.set(p.id,u);}img.src=u;}catch{if(owner===current)img.alt="사진을 불러오지 못했습니다.";}}
// 1280px JPEG first, then lower quality and size until about 100KB (never above 150KB unless the photo is extreme).
async function compress(source){
 let bitmap;try{bitmap=await createImageBitmap(source,{imageOrientation:"from-image"});}catch{throw Error(source.name+": 열 수 없는 사진 형식입니다. JPG 또는 PNG로 바꿔 주세요.");}
 try{const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{alpha:false});let best=null;
  for(const [side,quality] of [[1280,.72],[1280,.6],[1120,.58],[1024,.52],[900,.48],[760,.42]]){const k=Math.min(1,side/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*k));canvas.height=Math.max(1,Math.round(bitmap.height*k));ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingQuality="high";ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const blob=await new Promise(r=>canvas.toBlob(r,"image/jpeg",quality));if(!blob)throw Error("사진을 압축하지 못했습니다.");best={blob,width:canvas.width,height:canvas.height};if(blob.size<=110*1024)break;}
  canvas.width=canvas.height=1;return best;}finally{bitmap.close();}
}
async function afterPhoto(){const id=current.id,r=await api("list",{month});rows=r.rows||[];forms=r.forms||[];const s=rows.find(x=>x.id===id);if(s&&current?.id===id){current.photos=s.photos;for(const kind of ["before","after"])$("sheet").querySelector('.theme-photo[data-kind="'+kind+'"]').replaceWith(photoBox(kind));}renderList();}
async function addPhotos(kind,files){
 if(!writable||busy||!files.length)return;const room=PER_SIDE-photos(current,kind);if(files.length>room){msg("사진은 칸마다 "+PER_SIDE+"장까지 넣을 수 있습니다. 지금은 "+room+"장 더 넣을 수 있습니다.",true);return;}
 await run("사진 압축 및 저장 중",async()=>{if(!current.id||dirty)await save();const id=current.id;let bytes=0,done=0;
  try{for(const f of files){const c=await compress(f);await send({action:"photo_add",check_id:id,kind,width:c.width,height:c.height,file:new File([c.blob],"photo.jpg",{type:"image/jpeg"})});bytes+=c.blob.size;done++;}}finally{if(done)await afterPhoto();}
  msg("사진 "+done+"장 저장 완료 (장당 약 "+Math.round(bytes/done/1024)+"KB)");});
}
async function save(){
 const s=current;if(!s.check_from||!s.check_to)throw Error("점검기간을 입력하세요.");if(!s.inspector.trim()){$("inspector")?.focus();throw Error("점검자를 입력하세요.");}
 const body={check_from:s.check_from,check_to:s.check_to,trade:(s.trade||"").trim(),team:(s.team||"").trim(),inspector:s.inspector.trim(),items:s.items};let r;
 if(s.id)r=await api("save",{...body,id:s.id,revision:s.revision});
 else{r=await api("save",{...body,request_id:s.request_id,form_id:s.form_id,theme:s.theme});
  // The first attempt had been stored although its answer was lost: write the present input over it.
  if(r.repeated)r=await api("save",{...body,id:r.id,revision:r.revision});}
 s.id=r.id;s.revision=r.revision;dirty=false;
 if(!s.check_from.startsWith(month)){month=s.check_from.slice(0,7);$("month").value=month;}
 await load(s.id);
}
function remove(){const s=current;if(!confirm(EHSThemePptx.period(s.check_from,s.check_to)+" 점검표를 삭제하시겠습니까?"))return;void run("삭제 중",async()=>{await api("delete",{id:s.id,revision:s.revision});clearSheet();await load();msg("삭제 완료");});}
let zipLib=null;
function library(){if(window.JSZip)return Promise.resolve();return zipLib||=new Promise((ok,no)=>{const s=document.createElement("script"),t=setTimeout(()=>s.onerror(),25000);s.src="./vendor/pptxgen-4.0.0.bundle.js";s.onload=()=>{clearTimeout(t);window.JSZip?ok():s.onerror();};s.onerror=()=>{clearTimeout(t);zipLib=null;s.remove();no(Error("PPTX 처리 라이브러리를 불러오지 못했습니다. 다시 시도하세요."));};document.head.append(s);});}
async function pool(jobs,size,fn){let i=0;await Promise.all(Array.from({length:Math.min(size,jobs.length)},async()=>{while(i<jobs.length)await fn(jobs[i++]);}));}
function download(){
 if(mobile()||!rows.length)return;if(dirty){msg("입력 중인 점검표를 먼저 저장하세요.",true);return;}
 void run("PPTX 만드는 중",async()=>{const n=epoch;await library();await load(current?.id);const target=month,sheets=rows.map(s=>({...s,pictures:[]})),templates=new Map();
  await pool([...new Set(sheets.map(s=>s.form_id))],2,async id=>{templates.set(id,await (await file("form_view",id)).arrayBuffer());});
  const jobs=sheets.flatMap(s=>s.photos.map((p,i)=>({s,p,i})));let done=0;
  await pool(jobs,4,async({s,p,i})=>{s.pictures[i]={...p,data:await (await file("photo_view",p.id)).arrayBuffer()};msg("사진 불러오는 중 "+(++done)+"/"+jobs.length);});
  const blob=await EHSThemePptx.build(sheets,templates);if(n!==epoch)return;
  const url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download="일일테마점검_"+target+".pptx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  msg(target.replace("-","년 ")+"월 점검표 "+sheets.length+"장을 PPTX로 내려받았습니다.");});
}
async function registerForm(f){
 if(!f||!formAdmin)return;await run("양식 확인 중",async()=>{if(f.size>4*1048576)throw Error("양식 파일은 4MB 이하여야 합니다.");await library();const parsed=await EHSThemePptx.readForm(await f.arrayBuffer());
  if(!confirm("아래 양식을 등록하시겠습니까?\n\n"+ORDER.map(k=>DAY[k]+": "+strip(parsed[k].title)+" ("+parsed[k].items.length+"항목)").join("\n")+"\n\n새로 작성하는 점검표부터 적용되고, 기존 점검표는 작성 당시 양식을 유지합니다.")){msg("");return;}
  await send({action:"form_add",forms:JSON.stringify(parsed),file:f});await load(current?.id);msg("월~금 양식 등록 완료");});
}
async function verify(){if(verification)return verification;const n=epoch;verification=(async()=>{try{const r=await window.SHESEC.guard("performance",true);if(n!==epoch)return false;if(!r.ok){lock("승인된 실적관리 권한이 필요합니다.");return false;}
 const prior=profile;profile=r.profile;window.SHEWorkspace?.apply(profile);$("gate").hidden=true;$("app").hidden=false;
 if(prior&&(prior.id!==profile.id||prior.role!==profile.role||JSON.stringify(prior.permissions)!==JSON.stringify(profile.permissions))){clearSheet();loaded=false;}
 if(!loaded&&!busy)void reload();controls();return true;}catch{if(n===epoch)lock("접속 권한 확인 실패");return false;}})();try{return await verification;}finally{verification=null;}}
$("month").value=month;$("month").max=kst().slice(0,7);
$("month").onchange=()=>{const v=$("month").value;if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(v)||!leave()){$("month").value=month;return;}month=v;clearSheet();void reload();};
$("refresh").onclick=()=>{if(leave())void reload();};$("create").onclick=create;$("download").onclick=download;
$("formOpen").onclick=()=>$("formFile").click();$("formFile").onchange=()=>{const f=$("formFile").files[0];$("formFile").value="";void registerForm(f);};
$("perfMenuLink").addEventListener("click",e=>{if(!leave()){e.preventDefault();return;}dirty=false;try{sessionStorage.setItem("she_nav_from_portal","performance.html");}catch{}});
// A photo dropped beside the boxes must not replace the page.
for(const t of ["dragover","drop"])window.addEventListener(t,e=>e.preventDefault());
document.addEventListener("she:session-reset",()=>lock("로그인 세션이 종료되었습니다."));document.addEventListener("she:permission-hint",()=>void verify());document.addEventListener("visibilitychange",()=>{if(!document.hidden&&profile)void verify();});
window.addEventListener("pageshow",e=>{if(e.persisted){lock("접속 확인 중");void verify();}});window.addEventListener("beforeunload",e=>{if(dirty||busy){e.preventDefault();e.returnValue="";}});
setInterval(()=>{if(profile&&!document.hidden&&window.SHESEC?.routineCheckDue?.()!==false)void verify();},45000);void verify();
})();

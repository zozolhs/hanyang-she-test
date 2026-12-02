(()=>{"use strict";
const $=id=>document.getElementById(id),endpoint="https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-site-standards",sessionKey="she_v24_opaque_session_test";
let auth=false,epoch=0,verifying=null,busy=false,all=[],rows=[],category="",search="",current=null,view="stList";
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e;};
function tableText(t){return (t.cells||[]).map(c=>String(c[4]||"")+(c[5]?tableText(c[5]):"")).join("");}
function normalizedChars(s){return [...String(s).replace(/\s+/gu,"")].sort().join("");}
function validTable(t,depth=0){
 if(!t||depth>2||!Number.isInteger(t.rows)||!Number.isInteger(t.cols)||t.rows<1||t.rows>100||t.cols<1||t.cols>40||!Array.isArray(t.cells))return false;
 const occupied=new Set();
 for(const cell of t.cells){if(!Array.isArray(cell)||cell.length<5)return false;const [r,c,rs,cs,v,nested]=cell;
 if(![r,c,rs,cs].every(Number.isInteger)||r<0||c<0||rs<1||cs<1||r+rs>t.rows||c+cs>t.cols||typeof v!=="string"||(nested&&!validTable(nested,depth+1)))return false;
 for(let y=r;y<r+rs;y++)for(let x=c;x<c+cs;x++){const k=y*t.cols+x;if(occupied.has(k))return false;occupied.add(k);}
 }return occupied.size===t.rows*t.cols;
}
function buildTable(t,nested=false){
 const wrap=el("div",undefined,"st-table-wrap"+(nested?" st-nested":""));wrap.tabIndex=0;wrap.setAttribute("role","region");wrap.setAttribute("aria-label","현장기준 표 (가로 스크롤 가능)");
 const table=el("table",undefined,"st-data-table"+(t.cols>=5?" st-wide-table":""));const tbody=el("tbody");
 const cellsByRow=Array.from({length:t.rows},()=>[]);for(const c of t.cells)cellsByRow[c[0]].push(c);
 for(let i=0;i<t.rows;i++){const tr=el("tr"),cells=cellsByRow[i].sort((a,b)=>a[1]-b[1]);for(const [r,c,rs,cs,value,inner] of cells){const td=el(i===0&&t.rows>1?"th":"td");td.rowSpan=rs;td.colSpan=cs;if(i===0&&t.rows>1)td.scope=cs>1?"colgroup":"col";if(value)td.append(el("div",value,"st-cell-text"));if(inner)td.append(buildTable(inner,true));tr.append(td);}tbody.append(tr);}
 table.append(tbody);wrap.append(table);return wrap;
}
function renderRecord(record,raw=false){
 const target=$("stBody");target.replaceChildren();target.classList.toggle("st-original",raw);
 const body=String(record?.body||""),lines=body.split("\n");
 if(raw){target.append(el("pre",body,"st-raw-text"));return;}
 const addText=text=>{if(!text.trim())return;const block=el("div",undefined,"st-text-block");let blanks=0;for(const ln of text.split("\n")){const s=ln.trim();if(!s){if(blanks++===0)block.append(el("div",undefined,"st-text-space"));continue;}blanks=0;const item=el(/^□/.test(s)?"h3":"div",s,/^□/.test(s)?"st-subhead":"st-text-line");block.append(item);}target.append(block);};
 const tables=(Array.isArray(record?.extracted_tables)?record.extracted_tables:[]).filter(t=>validTable(t));
 const inline=[],separate=[];
 for(const t of tables){if(Number.isInteger(t.start)&&Number.isInteger(t.end)&&t.start>=0&&t.end>t.start&&t.end<=lines.length&&normalizedChars(lines.slice(t.start,t.end).join("\n"))===normalizedChars(tableText(t)))inline.push(t);else separate.push(t);}
 inline.sort((a,b)=>a.start-b.start||a.end-b.end);let cursor=0;
 for(const t of inline){if(t.start<cursor){separate.push(t);continue;}addText(lines.slice(cursor,t.start).join("\n"));target.append(buildTable(t));cursor=t.end;}
 addText(lines.slice(cursor).join("\n"));
 if(separate.length){const group=el("section",undefined,"st-review-tables");group.append(el("h3","추출 표 · 원본 위치 또는 셀 대조 필요"),el("p","아래 표는 본문을 삭제하지 않고 별도로 표시합니다. 현장 적용 전 원본과 대조하세요.","note"));for(const t of separate)group.append(buildTable(t));target.append(group);}
}
function msg(text,error=false){const n=$("stMessage");n.textContent=text;n.hidden=!text;n.classList.toggle("error",error);}
function controls(){for(const e of document.querySelectorAll(".community-content button,.community-content input"))e.disabled=busy;const i=rows.findIndex(x=>x.document_no===current?.document_no);$("stPrev").disabled=busy||i<=0;$("stNext").disabled=busy||i<0||i>=rows.length-1;}
function screen(id){view=id;$("stList").hidden=id!=="stList";$("stDetail").hidden=id!=="stDetail";controls();}
function lock(text){epoch++;auth=false;busy=false;verifying=null;all=[];rows=[];current=null;category=search="";$("stRows").replaceChildren();$("stCategories").replaceChildren();$("stBody").textContent="";for(const k of ["stTitle","stDoc","stRev","stDate","stPage","stSource","stResultCount"])$(k).textContent="";for(const k of ["stCount","stGroups","stRevision"])$(k).textContent="–";$("stSearch").value="";window.SHEWorkspace?.clear();$("app").hidden=true;$("communityWorkspace").hidden=true;$("accessMessage").textContent=text;$("access").hidden=false;msg("");}
async function verify(){if(verifying)return verifying;const n=epoch;const task=(async()=>{try{const r=await window.SHESEC.guard("admin",true);if(n!==epoch)return false;if(!r?.ok||r.profile?.role!=="super_admin"||r.profile?.status!=="approved"){lock(r?.reason==="maintenance"?"현재 서버 점검 중입니다.":"최고관리자만 이용할 수 있습니다.");return false;}window.SHEWorkspace?.apply(r.profile);if(!auth){auth=true;$("access").hidden=true;$("app").hidden=false;$("communityWorkspace").hidden=false;screen("stList");void run(init);}return true;}catch{if(n===epoch)lock("인증에 실패했습니다. 다시 로그인하세요.");return false;}})();verifying=task;try{return await task;}finally{if(verifying===task)verifying=null;}}
async function api(action,data={}){if(!auth)throw Error("접속 권한이 없습니다.");const n=epoch,token=sessionStorage.getItem(sessionKey);if(!token)throw Error("로그인이 필요합니다.");const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);try{const res=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action,...data}),credentials:"omit",cache:"no-store",signal:ctl.signal});const result=await res.json();if(n!==epoch||!auth||sessionStorage.getItem(sessionKey)!==token)throw Error("접속 권한이 변경되었습니다.");if(!res.ok){if(res.status===401||res.status===403)void verify();throw Error(result?.error||"서버 요청 실패");}return result;}finally{clearTimeout(timer);}}
async function run(fn){if(!auth||busy)return;const n=epoch;busy=true;controls();msg("");try{await fn();}catch(e){if(n===epoch)msg(e?.message||"작업 실패",true);}finally{if(n===epoch){busy=false;controls();}}}
function categories(){const counts=new Map();for(const r of all)counts.set(r.category,(counts.get(r.category)||0)+1);$("stGroups").textContent=counts.size+"종";$("stCount").textContent=all.length+"건";$("stRevision").textContent=all[0]?.revision||"–";const nav=$("stCategories");nav.replaceChildren();for(const [name,count] of [["",all.length],...counts]){const b=el("button",undefined,name===category?"active":"");b.type="button";b.append(el("span",name||"전체"),el("span",count));b.setAttribute("aria-pressed",String(name===category));b.onclick=()=>void run(async()=>{category=name;await load();});nav.append(b);}}
function render(){categories();$("stResultCount").textContent="검색 결과 "+rows.length+"건";const body=$("stRows");body.replaceChildren();for(const r of rows){const tr=el("tr"),title=el("td"),b=el("button",r.title,"post-link");b.type="button";b.onclick=()=>void run(()=>open(r.document_no));title.append(b);tr.append(el("td",r.document_no),title,el("td",String(r.printed_page).padStart(2,"0")));body.append(tr);}if(!rows.length){const tr=el("tr"),td=el("td","검색 결과가 없습니다.");td.colSpan=3;tr.append(td);body.append(tr);}}
async function init(){const r=await api("list");all=r.rows||[];rows=all;render();}
async function load(){if(!search)rows=all.filter(r=>!category||r.category===category);else rows=(await api("list",{category,search})).rows||[];render();}
async function open(id){const result=await api("detail",{document_no:id}),r=result.record;if(!r)throw Error("기준 자료가 없습니다.");current=r;$("stTitle").textContent=r.title;$("stDoc").textContent=r.document_no;$("stRev").textContent=r.revision;$("stDate").textContent=r.revision_date;$("stPage").textContent="기준 "+String(r.printed_page).padStart(2,"0")+" / PDF "+r.pdf_page+"페이지";renderRecord(r);$("stWrap").textContent="원문 보기";$("stSource").textContent="출처: "+r.source_name+" · "+r.revision;$("stBody").scrollTop=0;$("stBody").scrollLeft=0;screen("stDetail");$("stDetail").scrollIntoView({block:"start"});}
$("stSearchForm").addEventListener("submit",e=>{e.preventDefault();void run(async()=>{search=$("stSearch").value.trim();await load();});});
$("stReset").onclick=()=>void run(async()=>{search=category="";$("stSearch").value="";await load();});
$("stBack").onclick=()=>{current=null;$("stBody").textContent="";screen("stList");msg("");};
$("stWrap").onclick=()=>{if(!current)return;const raw=!$("stBody").classList.contains("st-original");renderRecord(current,raw);$("stWrap").textContent=raw?"표 보기":"원문 보기";};
$("stPrev").onclick=()=>{const i=rows.findIndex(r=>r.document_no===current?.document_no);if(i>0)void run(()=>open(rows[i-1].document_no));};$("stNext").onclick=()=>{const i=rows.findIndex(r=>r.document_no===current?.document_no);if(i>=0&&i+1<rows.length)void run(()=>open(rows[i+1].document_no));};
document.addEventListener("she:session-reset",()=>lock("로그인 세션이 종료되었습니다."));document.addEventListener("she:permission-hint",()=>void verify());document.addEventListener("visibilitychange",()=>{if(!document.hidden)void verify();});window.addEventListener("pageshow",e=>{if(e.persisted){lock("접속 확인이 필요합니다.");void verify();}});setInterval(()=>{if(auth&&!document.hidden)void verify();},45000);void verify();
})();
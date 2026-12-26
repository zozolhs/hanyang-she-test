// 휴대폰 한 화면 보기 (2026-12-26). On phones (max-width 767px) only:
//  - long lists are split into pages that fit the screen, turned with a button instead of scrolling
//  - long pages made of several sections show one section at a time, chosen with tabs
// Works on what the page already rendered: no server calls, no data access.
(()=>{"use strict";
const phone=window.matchMedia("(max-width:767px)"),$=id=>document.getElementById(id);
const MIN_ROWS=3,PAGER=52,EDGE=8;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
// Lists that were re-rendered away are dropped here.
const lists=new Set(),live=()=>[...lists].filter(l=>l.body.isConnected||!lists.delete(l)),all=()=>live().forEach(l=>l.queue());
// A new search, month or filter starts at the first page.
const restart=e=>live().forEach(l=>{if(!l.body.contains(e.target))l.first();});

// body: element whose children are the rows. prev/next: the page's own server paging buttons,
// pressed when the reader goes past the first or last screen page.
// frame: the dialog around the list, so that the whole dialog fits. min: rows a page has at least.
// fresh: new content always starts at its first page (documents rather than lists).
function pageList(body,{prev,next,grid,frame,min=MIN_ROWS,fresh,scope="main,#app",end}={}){
  if(!body||body.dataset.fitPaged)return;
  body.dataset.fitPaged="1";
  const table=body.closest("table");
  if(grid)table?.classList.add("fit-list");
  const holder=table?.parentElement||body,bar=el("div",undefined,"fit-pager"),back=el("button","◀ 이전"),label=el("span"),on=el("button","다음 ▶");
  back.type=on.type="button";bar.setAttribute("role","group");bar.setAttribute("aria-label","목록 페이지 이동");label.setAttribute("aria-live","polite");
  bar.append(back,label,on);bar.hidden=true;end?holder.parentElement.append(bar):holder.after(bar);
  const prevBtn=prev?$(prev):null,nextBtn=next?$(next):null,native=prevBtn?.parentElement||null;
  let page=0,pages=[],goLast=false,queued=false;
  const can=b=>!!b&&!b.disabled&&!b.hidden,items=()=>[...body.children];
  function show(){
    items().forEach((r,i)=>r.classList.toggle("fit-off",pages.length>1&&!(i>=pages[page][0]&&i<pages[page][1])));
    const more=can(prevBtn)||can(nextBtn);
    bar.hidden=!phone.matches||(pages.length<2&&!more);
    label.textContent=(page+1)+" / "+Math.max(1,pages.length)+(can(nextBtn)?" · 이어짐":"");
    back.disabled=page===0&&!can(prevBtn);on.disabled=page>=pages.length-1&&!can(nextBtn);
  }
  function layout(){
    queued=false;
    native?.classList.toggle("fit-native",phone.matches);
    const rows=items();
    if(!phone.matches){for(const r of rows)r.classList.remove("fit-off");pages=[];bar.hidden=true;return;}
    if(!body.getClientRects().length)return;
    for(const r of rows)r.classList.remove("fit-off");
    const area=body.getBoundingClientRect(),dialog=frame&&body.closest(frame);
    // Room: what is left of the screen (or dialog) after everything above and just below the list.
    const main=body.closest(scope)||document.body,below=Math.min(140,Math.max(EDGE,main.getBoundingClientRect().bottom-holder.getBoundingClientRect().bottom-(bar.hidden?0:PAGER)));
    const room=dialog?window.innerHeight*.93-(dialog.scrollHeight-area.height-(bar.hidden?0:PAGER)):window.innerHeight-area.top-window.scrollY-below;
    // Row bottoms, so that the gaps between cards count too.
    const box=rows.map(r=>r.getBoundingClientRect()),end=box.length?box[box.length-1].bottom-box[0].top:0;
    pages=[];let start=0;
    if(end>room||can(prevBtn)||can(nextBtn))box.forEach((r,i)=>{if(i>start&&r.bottom-box[start].top>room-PAGER&&i-start>=min){pages.push([start,i]);start=i;}});
    pages.push([start,rows.length]);
    if(goLast){page=pages.length-1;goLast=false;}
    page=Math.max(0,Math.min(page,pages.length-1));show();
  }
  const queue=()=>{if(!queued){queued=true;requestAnimationFrame(layout);}};
  back.onclick=()=>{if(page>0){page--;show();}else if(can(prevBtn)){goLast=true;prevBtn.click();}};
  on.onclick=()=>{if(page<pages.length-1){page++;show();}else if(can(nextBtn)){page=0;nextBtn.click();}};
  new MutationObserver(()=>{if(fresh)page=0;queue();}).observe(body,{childList:true});
  if(native)new MutationObserver(()=>{if(phone.matches&&pages.length)show();}).observe(native,{subtree:true,attributes:true,attributeFilter:["disabled"]});
  if(window.ResizeObserver)new ResizeObserver(queue).observe(holder);
  lists.add({body,queue,first:()=>{page=0;}});queue();
}

// panes: [name, elements to show]. Everything named in any pane and not in the chosen one is hidden.
function tabs(before,label,panes,keep){
  const bar=el("div",undefined,"fit-tabs"),every=new Set(panes.flatMap(p=>p[1]));
  bar.setAttribute("role","group");bar.setAttribute("aria-label",label);
  const pick=i=>{
    [...bar.children].forEach((b,k)=>b.setAttribute("aria-pressed",String(k===i)));
    for(const e of every)e.classList.toggle("fit-away",!panes[i][1].includes(e));
    keep&&(keep.at=i);all();
  };
  panes.forEach(([name],i)=>{const b=el("button",name);b.type="button";b.onclick=()=>pick(i);bar.append(b);});
  const onPhone=()=>{bar.hidden=!phone.matches;};
  phone.addEventListener?.("change",onPhone);onPhone();
  before.before(bar);pick(Math.min(keep?.at||0,panes.length-1));return pick;
}

for(const [id,o] of [["rows",{prev:"prev",next:"next",grid:true}],["rpRows",{grid:true}],["caseRows",{prev:"prev",next:"next",grid:true}],
  ["issueRows",{grid:true}],["stRows",{grid:true}],["nlRows",{prev:"nlPrev",next:"nlNext"}],["krRows",{prev:"krPrev",next:"krNext"}],
  ["documentCardsContainer",{}],["itemCardsContainer",{min:2}],["nlArticles",{min:1,fresh:true}],["stBody",{min:1,fresh:true}],
  ["dayAgendaList",{frame:".modal-card",min:1,fresh:true}],["attendeeList",{frame:".modal-card"}],["irisList",{frame:".modal-card"}]])pageList($(id),o);

const home=document.querySelector(".she-home-panels");
if(home){
  const short={schedule:"금일 교육",alerts:"업무 알림",weather:"기상정보",penalty:"패널티",expiring:"교육 만료",findings:"유소견자"};
  const panels=[...home.querySelectorAll(":scope>.she-home-panel")];
  if(panels.length)tabs(home,"현장 종합 대시보드 항목",panels.map(p=>[short[p.dataset.panel]||p.querySelector("h3")?.textContent||"",[p]]));
  const list=home.querySelector(".she-home-penalties");if(list)pageList(list,{scope:".she-home-panels",end:true,min:2});
}

const edu=$("eduLayout"),grid=document.querySelector(".stats-grid");
if(edu&&grid){
  const all4=[...grid.children],wide=edu.closest(".stats-section"),[five,regular]=edu.children,course=wide.querySelector(".stats-course-section");
  const one=["안전","보건","입·퇴사","실적"],panes=all4.filter(s=>s!==wide).map((s,i)=>[one[i]||s.querySelector("h2").textContent,[s]]);
  panes.push(["필수 5종",[wide,edu,five]],["정기교육",[wide,edu,regular]]);
  if(course)panes.push(["교육별",[wide,course]]);
  tabs(grid,"통계 항목",panes);
  // Company figures: a bar inside the number cell replaces the wide column chart on phones.
  for(const id of ["safetyCompanyRows","eduCompanyRows"]){const root=$(id);new MutationObserver(()=>{
    const body=root.querySelector("tbody");if(!body)return;
    const col=id==="eduCompanyRows"?4:1,cells=[...body.rows].slice(0,-1).map(r=>r.cells[col]).filter(Boolean),n=c=>parseFloat(c.textContent.replace(/,/g,""))||0;
    const max=id==="eduCompanyRows"?100:Math.max(1,...cells.map(n));
    for(const c of cells){c.classList.add("fit-bar");c.style.setProperty("--fit-bar",(n(c)/max*100).toFixed(1)+"%");}
    pageList(body);
  }).observe(root,{childList:true});}
}

// 테마점검: the check sheet takes the whole screen, with a way back to the list that keeps the sheet as it is.
const sheet=$("sheet"),checks=$("viewChecks");
if(sheet&&checks){
  const back=el("button","◀ 목록","fit-back");back.type="button";back.onclick=()=>checks.classList.add("fit-list-view");sheet.before(back);
  const onPhone=()=>{back.hidden=!phone.matches;};phone.addEventListener?.("change",onPhone);onPhone();
  new MutationObserver(()=>{if(!sheet.hidden){checks.classList.remove("fit-list-view");}all();}).observe(sheet,{childList:true,attributes:true,attributeFilter:["hidden"]});
}

const board=$("viewBoard");
if(board){
  const keep={at:0},build=()=>{
    const box=board.querySelector(".theme-board");if(!box||board.querySelector(".fit-tabs"))return;
    const names=["테마별","공종별","주차별","조치상태","월별"],parts=[...box.children];
    tabs(box,"대시보드 항목",parts.map((s,i)=>[names[i]||s.querySelector("h2,h3")?.textContent||"",[s]]),keep);
    for(const s of parts)pageList(s.querySelector("tbody"));
  };
  new MutationObserver(build).observe(board,{childList:true});build();
}

document.addEventListener("submit",restart,true);
document.addEventListener("change",e=>{if(e.target.matches?.("input[type=month],select"))restart(e);},true);
// 교육일정 상세보기: the edit dialog in three tabs, the attendee tables as aligned rows.
const eventForm=$("eventForm"),eventModal=$("eventModal");
if(eventForm&&eventModal){
  const fields=eventForm.querySelector(".form-grid"),color=fields.querySelector(".event-color-settings"),
    people=[$("sheAttendeeOverview"),$("sheAttendeeEditor"),$("guestAttendees")?.closest(".field")].filter(Boolean);
  const panes=[["일정 정보",[...fields.children].filter(e=>e!==color&&!people.includes(e))],["수강자",people],["색상",[color]]];
  const pick=tabs(eventForm.firstElementChild,"교육 일정 상세 항목",panes);
  new MutationObserver(()=>{if(!eventModal.hidden)pick(0);}).observe(eventModal,{attributes:true,attributeFilter:["hidden"]});
  // A required field in a hidden tab must be visible before the browser can point at it.
  eventForm.addEventListener("invalid",e=>{const i=panes.findIndex(p=>p[1].some(x=>x.contains(e.target)));if(i>=0&&e.target.closest(".fit-away"))pick(i);},true);
  const rows=root=>{for(const [sel,frame] of [[".she-attendee-table",".she-attendee-panel"],[".she-regular-quick-table",".she-regular-quick-dialog"],["#confirmAttendees .batch-report-table",".modal-card"]]){
    const t=root.querySelector(sel);if(t?.tBodies[0])pageList(t.tBodies[0],{grid:true,frame});}};
  new MutationObserver(()=>rows(document)).observe(document.body,{childList:true});
  if($("confirmAttendees"))new MutationObserver(()=>rows(document)).observe($("confirmAttendees"),{childList:true});
}

phone.addEventListener?.("change",all);window.addEventListener("resize",all,{passive:true});
// Tab switches inside a page show lists that had no size before.
document.addEventListener("click",()=>setTimeout(all,0));
all();
})();

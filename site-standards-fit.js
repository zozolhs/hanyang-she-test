// 현장기준(OPS) 휴대폰 보기 (2026-12-26). On phones (max-width 767px) the list and the text are
// shown one screen at a time, turned with a button. Works on what the page already rendered.
(()=>{"use strict";
const phone=window.matchMedia("(max-width:767px)"),$=id=>document.getElementById(id);
const PAGER=50,EDGE=4,MIN=110;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const update=[];

// holder: what is paged. split(room): pages as [start,end]. paint(page|null): shows one page, or everything.
function pager(holder,content,split,paint){
  const bar=el("div",undefined,"fit-pager"),back=el("button","◀ 이전"),label=el("span"),on=el("button","다음 ▶");
  back.type=on.type="button";bar.setAttribute("role","group");bar.setAttribute("aria-label","화면 넘기기");label.setAttribute("aria-live","polite");
  bar.append(back,label,on);bar.hidden=true;holder.after(bar);
  let page=0,pages=[],queued=false,fill=0;
  const show=()=>{
    paint(pages[page],fill);bar.hidden=pages.length<2;
    label.textContent=(page+1)+" / "+pages.length;back.disabled=page===0;on.disabled=page>=pages.length-1;
  };
  const layout=()=>{
    queued=false;
    paint(null);
    if(!phone.matches){bar.hidden=true;return;}
    if(!holder.getClientRects().length)return;
    const box=holder.getBoundingClientRect(),main=document.querySelector("main").getBoundingClientRect();
    const below=main.bottom-box.bottom-(bar.hidden?0:bar.offsetHeight+6);
    const room=window.innerHeight-(box.top+window.scrollY)-below-EDGE;
    fill=Math.max(MIN,room-PAGER);pages=box.height<=room?[[0,Infinity]]:split(fill);
    page=Math.max(0,Math.min(page,pages.length-1));show();
  };
  const queue=()=>{if(!queued){queued=true;requestAnimationFrame(layout);}};
  const turn=step=>{page+=step;show();window.scrollTo(0,0);};
  back.onclick=()=>turn(-1);on.onclick=()=>turn(1);
  new MutationObserver(()=>{page=0;queue();}).observe(content,{childList:true});
  update.push(queue);queue();
}

// List: whole rows.
const list=$("stRows"),table=list.closest("table");table.classList.add("fit-list");
pager(table.parentElement,list,room=>{
  const top=table.getBoundingClientRect().top,rows=[...list.children].map(r=>r.getBoundingClientRect()),head=rows[0].top-top,pages=[];
  let start=0;rows.forEach((r,i)=>{if(i>start&&r.bottom-rows[start].top>room-head){pages.push([start,i]);start=i;}});
  pages.push([start,rows.length]);return pages;
},page=>[...list.children].forEach((r,i)=>r.classList.toggle("fit-off",!!page&&!(i>=page[0]&&i<page[1]))));

// Text: a window over the document. A page ends between lines, never through one, and where
// possible between table rows or paragraphs; a heading is not left alone at the end of a page.
// A table that goes on over the page keeps its heading row, and merged cells keep their text in view.
const body=$("stBody"),frame=el("div",undefined,"fit-window"),head=el("div",undefined,"st-body fit-head");
body.before(frame);head.setAttribute("aria-hidden","true");head.hidden=true;frame.append(head,body);
let tables=[],moved=[];
function heading(t){
  const row=t.rows[0],cells=[...row.cells];
  if(t.rows.length<3||t.matches(".st-procedure-table")||cells.some(c=>c.rowSpan>1||c.tagName!=="TH"))return null;
  const copy=t.cloneNode(false),tr=el("tr"),part=el("tbody");copy.style.cssText="table-layout:fixed;min-width:0;width:"+t.getBoundingClientRect().width+"px";
  for(const c of cells){const n=c.cloneNode(true);n.colSpan=1;n.style.cssText="box-sizing:border-box;width:"+c.getBoundingClientRect().width+"px";tr.append(n);}
  part.append(tr);copy.append(part);return {copy,height:row.getBoundingClientRect().height};
}
function lines(top){
  const out=[],walk=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),range=document.createRange();
  while(walk.nextNode()){
    if(!walk.currentNode.data.trim())continue;
    range.selectNodeContents(walk.currentNode);
    for(const r of range.getClientRects())if(r.height)out.push([r.top-top,r.bottom-top]);
  }
  return out;
}
pager(frame,body,room=>{
  const box=body.getBoundingClientRect(),top=box.top,text=lines(top);
  const clear=y=>!text.some(([a,b])=>a<y-1&&b>y+1);
  const good=[...body.querySelectorAll(".st-text-line,.st-subhead,.st-table-wrap,tr")].filter(e=>e.previousElementSibling?.className!=="st-subhead"&&
    !(e.matches(".st-table-wrap")&&e.previousElementSibling?.lastElementChild?.className==="st-subhead")&&!(e.matches("tr")&&!e.previousElementSibling?.previousElementSibling))
    .map(e=>e.getBoundingClientRect().top-top).filter(clear).sort((a,b)=>a-b);
  const any=text.map(([a])=>a-1).filter(clear).sort((a,b)=>a-b),pages=[];
  let start=0;
  tables=[...body.querySelectorAll(":scope>.st-table-wrap>table")].map(t=>{const r=t.getBoundingClientRect();return {t,top:r.top-top,bottom:r.bottom-top,head:heading(t)};});
  const over=y=>tables.find(t=>t.head&&y>t.top+t.head.height+1&&y<t.bottom-3&&t.head.height<room/3);
  for(;;){
    const table=over(start),left=room-(table?table.head.height:0);
    if(box.height-start<=left+1){pages.push([start,box.height,table]);return pages;}
    const last=(list,from)=>list.filter(y=>y>start+from&&y<=start+left).pop();
    const end=last(good,left*.6)??last(any,left*.3)??last(good,1)??last(any,1)??start+left;
    pages.push([start,end,table]);start=end;
  }
},(page,fill)=>{
  const all=!page||page[1]===Infinity;
  for(const e of moved)e.style.transform="";
  moved=[];head.replaceChildren();head.hidden=true;head.dataset.font=body.dataset.font||"";
  if(all){frame.style.height=frame.style.marginBottom=body.style.transform="";return;}
  const [start,end,table]=page,extra=table?table.head.height:0;
  head.style.height=extra+"px";head.hidden=!table;if(table)head.append(table.head.copy);
  frame.style.height=end-start+extra+"px";
  frame.style.marginBottom=Math.max(0,fill-(end-start+extra))+"px"; // the buttons stay in one place
  body.style.transform="translateY("+-start+"px)";frame.scrollTop=0;
  const top=body.getBoundingClientRect().top;
  for(const cell of body.querySelectorAll("td[rowspan]")){
    const text=cell.querySelector(":scope>.st-cell-text"),c=cell.getBoundingClientRect(),from=c.top-top,to=Math.min(c.bottom-top,end);
    if(!text||cell.rowSpan<2||from>=start-1||to<=start+4)continue;
    const r=text.getBoundingClientRect();
    if(r.bottom-top<=start+1&&r.height+4<=to-start){text.style.transform="translateY("+(start-from)+"px)";moved.push(text);}
  }
});
// Keyboard focus and find-in-page may scroll the window; the pager alone moves it.
frame.addEventListener("scroll",()=>{frame.scrollTop=0;});

const all=()=>update.forEach(f=>f());
new MutationObserver(all).observe(body,{attributes:true,attributeFilter:["data-font"]});
for(const id of ["stList","stDetail","app","stMessage"])new MutationObserver(all).observe($(id),{attributes:true,attributeFilter:["hidden"]});
document.querySelector("#communityWorkspace details")?.addEventListener("toggle",all);
window.addEventListener("resize",all,{passive:true});phone.addEventListener?.("change",all);
document.fonts?.ready.then(all);
})();

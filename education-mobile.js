// The existing calendar supplies only the dates and events visible to this user.
(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const dialog=$('monthViewer'), source=$('calendarGrid'), compact=$('monthCompact');
  if(!dialog?.showModal||!source||!window.ResizeObserver)return;
  const trigger=$('monthExpand'),view=$('mvWindow'),sheet=$('mvSheet');
  const mobile=matchMedia('(max-width: 900px), (pointer: coarse)');
  const phone=matchMedia('(max-width: 767px)');
  const locked=()=>document.documentElement.classList.contains('edu-locked');
  const points=new Map();
  let detail=false,scale=1, moved=false, stale=false;
  function tag(name,cls,value){
    const el=document.createElement(name);el.className=cls;el.textContent=value;return el;
  }
  function draw(root){
    const cells=source.querySelectorAll('.cal-cell');
    const content=document.createDocumentFragment();
    root.style.setProperty('--weeks',cells.length/7);
    for(const h of source.querySelectorAll('.cal-day-header'))content.append(tag('span','mv-week',h.textContent));
    for(const cell of cells){
      const original=cell.querySelector('.cal-date');
      const day=tag('button','mv-day','');day.type='button';
      for(const cls of ['is-today','is-other-month','is-sunday','is-holiday','has-event'])
        if(cell.classList.contains(cls))day.classList.add(cls);
      const holiday=cell.querySelector('.cal-holiday-label')?.textContent||'';
      const label=original.getAttribute('aria-label');
      day.setAttribute('aria-label',label+' '+holiday);
      if(day.classList.contains('is-today'))day.setAttribute('aria-current','date');
      const top=tag('span','mv-top',original.textContent);
      if(holiday)top.append(tag('small','mv-holiday',holiday));
      day.append(top);
      const events=cell.querySelectorAll('.cal-event');
      if(events.length){
        const count=events.length+Number(cell.querySelector('.cal-more')?.textContent.match(/\d+/)?.[0]||0);
        day.append(tag('span','mv-count',count+'건'));
        if(root===sheet){
        const lines=tag('span','mv-lines','');
        for(const e of events){
          const line=tag('span','mv-line','');
          const parts=e.textContent.match(/^(\d{1,2}:\d{2})\s*(?:·\s*)?(.+)$/);
          if(parts)line.append(tag('span','mv-hour',parts[1]),' ',tag('span','mv-name',parts[2]));
          else line.textContent=e.textContent;
          for(const cls of ['completed','cancelled','iris-event'])if(e.classList.contains(cls))line.classList.add(cls);
          const batch=e.style.getPropertyValue('--batch-color');
          if(batch)line.style.setProperty('--stripe',batch);
          lines.append(line);
        }
        day.append(lines);
        }
      }
      day.onclick=()=>{
        if(locked()||stale||!source.contains(original))return;
        if(dialog.open)dialog.close();
        original.click();
      };
      content.append(day);
    }
    root.replaceChildren(content);
  }
  // 상세 달력: on a phone the seven days share the screen width instead of being swiped sideways.
  // Each event is cut to its time and the part that tells it apart; its label and the day list stay complete.
  function shortTitle(text){
    const parts=text.match(/^(\d{1,2}:\d{2})\s*(?:·\s*)?(.+)$/),name=parts?parts[2]:text;
    return [parts?parts[1]:'',name.replace(/^홍채일정\s*\((.+)\)$/,'$1').replace(/(오전|오후)\s+/,'').replace(/(?:특별|정기)교육\s*\(([^)]+)\)/,'$1').replace(/\s*\/\s*/g,'/')];
  }
  function fitDetail(on){
    const card=source.closest('.calendar-card');
    card.classList.toggle('cal-fit',!!on);
    if(!on){source.style.minHeight='';return;}
    for(const e of source.querySelectorAll('.cal-event')){[e.dataset.time,e.dataset.short]=shortTitle(e.textContent);}
    const top=source.getBoundingClientRect().top-card.getBoundingClientRect().top;
    source.style.minHeight=Math.max(0,innerHeight-top-8)+'px';
  }
  function refresh(){
    const active=mobile.matches&&!locked()&&!stale&&source.querySelector('.cal-cell');
    trigger.hidden=!active;
    $('monthShortcut').hidden=!active||!source.closest('.calendar-card').getClientRects().length;
    $('monthMode').hidden=!active;
    compact.hidden=!active||detail;
    fitDetail(active&&detail&&phone.matches);
    if(!active){
      if(dialog.open)dialog.close();
      compact.replaceChildren();sheet.replaceChildren();return;
    }
    draw(compact);
    if(dialog.open){
      $('viewerMonth').textContent=$('monthLabel').textContent;
      draw(sheet);
    }
  }
  function fit(){
    scale=1;points.clear();
    resize(1);
    view.scrollTo(0,0);
  }
  function resize(next,x=view.clientWidth/2,y=view.clientHeight/2,dx=0,dy=0){
    next=Math.max(1,Math.min(5,next));
    const ratio=next/scale;
    const left=(view.scrollLeft+x-dx)*ratio-x,top=(view.scrollTop+y-dy)*ratio-y;
    scale=next;
    sheet.style.width=sheet.style.height=(scale*100)+'%';
    view.scrollTo(left,top);
    $('mvScale').value=Math.round(scale*100)+'%';
    $('mvMinus').disabled=scale<=1;
    $('mvPlus').disabled=scale>=5;
  }
  function pose(){
    const [a,b=a]=points.values(),r=view.getBoundingClientRect();
    return {x:(a.x+b.x)/2-r.left,y:(a.y+b.y)/2-r.top,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  view.addEventListener('pointerdown',e=>{
    if(e.button!==0||points.size>=2)return;
    moved=points.size>0;
    points.set(e.pointerId,{x:e.clientX,y:e.clientY});
    e.target.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove',e=>{
    const point=points.get(e.pointerId);if(!point)return;
    if(!moved&&Math.hypot(point.x-e.clientX,point.y-e.clientY)<6)return;
    moved=true;
    const a=pose();point.x=e.clientX;point.y=e.clientY;
    const b=pose();
    if(points.size===1)view.scrollBy(a.x-b.x,a.y-b.y);
    else resize(scale*b.d/a.d,b.x,b.y,b.x-a.x,b.y-a.y);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])
    view.addEventListener(name,e=>points.delete(e.pointerId));
  view.addEventListener('click',e=>{if(moved&&e.detail){e.preventDefault();e.stopPropagation();}},true);
  $('monthMode').onclick=()=>{detail=!detail;$('monthMode').textContent=detail?'간편 달력 보기':'상세 달력 보기';refresh();if(detail&&phone.matches)source.closest('.calendar-card').scrollIntoView({block:'start'});};
  $('monthShortcut').onclick=trigger.onclick=()=>{
    if(locked()||stale)return;
    dialog.showModal();refresh();fit();
  };
  $('mvClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open){points.clear();sheet.replaceChildren();}};
  $('mvPlus').onclick=()=>resize(scale*1.5);
  $('mvMinus').onclick=()=>resize(scale/1.5);
  $('mvFit').onclick=fit;
  for(const b of dialog.querySelectorAll('[data-move]'))b.onclick=()=>{
    if(!locked()&&!stale){$(b.dataset.move+'MonthBtn').click();fit();}
  };
  new ResizeObserver(()=>{if(dialog.open)fit();}).observe(view);
  new MutationObserver(()=>{refresh();}).observe(source,{childList:true});
  new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  document.addEventListener('she:session-reset',()=>{stale=true;refresh();});
  window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();});
  mobile.addEventListener('change',refresh);phone.addEventListener('change',refresh);
  addEventListener('resize',()=>{if(detail)refresh();},{passive:true});
  refresh();
})();

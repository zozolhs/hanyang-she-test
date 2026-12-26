(()=>{"use strict";
const split=()=>typeof pagedRoster==='function'?pagedRoster():null;
let popup=null,serial=0,activeUid=null,owner=null,priorFocus=null,recordSignature=null;
const element=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const value=v=>String(v??'').trim()||'—';
const section=(title)=>{const el=element('section','roster-popup-section');el.append(element('h3','',title));return el;};
const note=(text)=>element('p','roster-popup-note',text);
const line=(container,title,text,cls='')=>{const row=element('div','roster-popup-history-line');row.append(element('strong',cls,title),element('p','',value(text)));container.append(row);};
function close(){
 serial++;if(activeUid)split()?.pin(activeUid,false);activeUid=null;owner=null;recordSignature=null;
 if(popup){const old=popup;popup=null;if(old.open)old.close();old.replaceChildren();old.remove();}
 if(priorFocus?.isConnected&&rosterState.authorized)priorFocus.focus({preventScroll:true});priorFocus=null;
}
window.closeRosterPersonPopup=close;
document.addEventListener('she:session-reset',close);
document.addEventListener('she:permission-hint',close);
const allowed=()=>rosterState.authorized&&rosterState.ready&&rosterState.user?.id===owner&&window.SHESEC?.profile?.id===owner;
const current=(token,uid)=>token===serial&&activeUid===uid&&popup?.open&&allowed()&&rosterView.byId.has(uid);
const permit=k=>window.SHESEC?.permit(rosterState.user,k)===true&&window.SHESEC?.permit(window.SHESEC.profile,k)===true;
function cells(parent,items,cls){const grid=element('dl',cls);for(const [label,v,style] of items){const cell=element('div');cell.append(element('dt','',label),element('dd',style||'',value(v)));grid.append(cell);}parent.append(grid);}
function historyTable(rec,parent){
 const rows=rosterEmploymentTimeline(rec);
 if(!rows.length){parent.append(note('등록된 퇴사·재입사 이력이 없습니다.'));return;}
 const wrap=element('div','roster-popup-history-wrap'),table=element('table'),head=element('thead'),tr=element('tr');
 for(const label of ['구분','일자','업체명','공종','직종','정정 내용'])tr.append(element('th','',label));head.append(tr);table.append(head);
 const body=element('tbody');for(const r of rows){const row=element('tr');for(const v of [r.kind,r.date,r.company,r.process,r.job,r.detail])row.append(element('td','',value(v)));body.append(row);}table.append(body);wrap.append(table);parent.append(wrap);
 parent.append(note('누적 저장된 기록과 현재 등록된 날짜를 표시합니다. 이전에 저장되지 않은 이력은 복원하지 않습니다.'));
}
const statuses={hold:'입사 보류',retest:'재검진·재측정',results:'결과 대기',cleared:'입사 가능 확인',entered:'입사 완료',closed:'기타 종결'};
const reasons={bp:'혈압 측정 입사 보류',retest:'건강검진 재검진',doctor:'의사 소견서 제출',treatment:'치료 및 경과 확인',result:'검진 결과 대기',other:'기타'};
async function loadHealth(rec,token,container){
 if(!permit('health_followup')){container.replaceChildren(note(rosterHealthAvailable()?'현재 보건관리 상태: '+(rosterHealthLabel(rec)||'해당 없음')+' · 상세 이력 열람 권한 없음':'보건관리 상세 이력 열람 권한 없음'));return;}
 const api=window.SHESEC.healthFollowup;
 const search=String(rec.workerNo||rec.name||'').trim().slice(0,100);
 if(!search||!api){container.replaceChildren(note('조회할 식별정보 또는 연결 모듈 없음'));return;}
 try{
  const cases=[];let offset=0;
  for(;;){const res=await api.list(offset,false,search,'');if(!current(token,rec.uid)||!permit('health_followup'))return;
   const page=Array.isArray(res.cases)?res.cases:[];cases.push(...page.filter(c=>c.worker_uid===rec.uid));
   offset+=200;if(offset>=Number(res.total||0)||page.length<200)break;if(offset>=10000)throw Error('조회 범위 초과');
  }
  if(!current(token,rec.uid)||!permit('health_followup'))return;
  container.replaceChildren();if(!cases.length){container.append(note('조회된 보건관리 이력 없음'));return;}
  for(const c of cases){
   if(!current(token,rec.uid)||!permit('health_followup'))return;
   const group=element('div','roster-popup-history-line');group.append(element('strong','',value(c.opened_on)+' · '+(reasons[c.reason]||'기타')+' · '+(statuses[c.status]||'확인 필요')));container.append(group);
   for(let off=0;;off+=200){const res=await api.history(c.id,off);if(!current(token,rec.uid)||!permit('health_followup'))return;
    const actions=Array.isArray(res.actions)?res.actions:[];for(const a of actions)line(group,value(a.action_on)+' · '+(statuses[a.status]||'조치'),a.note);
    if(off+200>=Number(res.total||0)||actions.length<200)break;if(off>=10000)throw Error('조회 범위 초과');
   }
  }
 }catch(e){if(current(token,rec.uid)&&permit('health_followup'))container.append(note('보건 이력 조회 실패 또는 일부 미확인'));}
}
async function loadPerformance(rec,token,accident,penalty){
 const acc=permit('accident'),pen=permit('penalty');
 if(!acc)accident.replaceChildren(note('사고 이력 열람 권한 없음'));
 if(!pen)penalty.replaceChildren(note('패널티 이력 열람 권한 없음'));
 if(!acc&&!pen)return;
 const no=String(rec.workerNo||'').trim();
 const paged=split();let duplicate;
 try{duplicate=no?paged?await paged.sameIdentity(rec,true):rosterView.records.some(r=>r.uid!==rec.uid&&normalizedRosterNumber(r.workerNo)===normalizedRosterNumber(no)):false;}
 catch(e){if(current(token,rec.uid)){if(acc)accident.replaceChildren(note('사고 이력 조회 실패'));if(pen)penalty.replaceChildren(note('패널티 이력 조회 실패'));}return;}
 if(!current(token,rec.uid))return;
 if(duplicate){
  if(acc)accident.replaceChildren(note('근로번호 중복 · 이력 연결 보류'));if(pen)penalty.replaceChildren(note('근로번호 중복 · 이력 연결 보류'));return;
 }
 try{
  const data=await window.SHESEC.performance('worker_history',{worker_key:no?'worker:'+no:'uid:'+rec.uid});
  if(!current(token,rec.uid))return;
  if(acc&&permit('accident')&&data.accident_allowed){accident.replaceChildren();for(const a of data.accidents||[])line(accident,value(a.occurred_on),a.circumstance);if(!(data.accidents||[]).length)accident.append(note('사고 이력 없음'));}
  else if(acc)accident.replaceChildren(note('사고 이력 열람 권한 없음'));
  if(pen&&permit('penalty')&&data.penalty_allowed){penalty.replaceChildren();if(data.held)penalty.append(element('strong','roster-popup-danger','지속관리 대상'));
   for(const p of data.penalties||[])line(penalty,value(p.level)+' · '+value(p.issued_on),(p.source_cancelled?'원본 취소 · ':'')+value(p.reason)+(p.expired?' · 기간 경과':''),p.expired||p.source_cancelled?'':p.level==='1OUT'||p.held?'roster-popup-danger':'roster-popup-warning');
   if(!(data.penalties||[]).length)penalty.append(note('패널티 이력 없음'));
  }else if(pen)penalty.replaceChildren(note('패널티 이력 열람 권한 없음'));
 }catch(e){if(current(token,rec.uid)){if(acc&&permit('accident'))accident.replaceChildren(note('사고 이력 조회 실패'));if(pen&&permit('penalty'))penalty.replaceChildren(note('패널티 이력 조회 실패'));}}
}
window.openRosterPersonPopup=async uid=>{
 if(!rosterState.authorized||!rosterState.ready||!rosterView.byId.has(uid))return;
 close();const token=++serial,account=rosterState.user?.id;
 if(!await verifyRosterAccess(false)||serial!==token||rosterState.user?.id!==account||window.SHESEC?.profile?.id!==account||!rosterView.byId.has(uid))return;
 owner=account;activeUid=uid;split()?.pin(uid,true);priorFocus=document.activeElement;const rec=rosterView.byId.get(uid);recordSignature=JSON.stringify(rec);
 popup=element('dialog');popup.id='rosterPersonPopup';popup.setAttribute('aria-labelledby','rosterPersonPopupTitle');
 const head=element('header','roster-popup-head'),title=element('div');
 title.append(element('p','','HANYANG EHS · 근로자 통합 상세정보'));
 const name=element('h2','',value(rec.name));name.id='rosterPersonPopupTitle';title.append(name,element('p','',[value(rec.workerNo),value(rec.company),value(rec.process),rosterCurrentlyResigned(rec)?'퇴사':'재직'].join(' · ')));
 const btn=element('button','roster-popup-close','닫기');btn.type='button';btn.addEventListener('click',close);head.append(title,btn);
 const body=element('div','roster-popup-body'),basic=section('기본 인적사항');
 const items=FIELD_DEFS.filter(f=>!ROSTER_DISPLAY_EDU_KEYS.includes(f.key)&&f.key!=='eduRegular').map(f=>[f.label,f.key==='phone'?formatRosterPhone(rec.phone):rec[f.key]]);
 cells(basic,items,'roster-popup-basic');body.append(basic);
 const edu=section('교육별 이수현황'),eduItems=ROSTER_DISPLAY_EDU_KEYS.map(key=>{
  const raw=String(rec[key]||'').trim(),e=parseEducation(raw,key),label=FIELD_DEFS.find(f=>f.key===key)?.label||key;
  return [label,key==='eduCrane'&&isWelderJob(rec.job)?'해당 없음':raw?(raw+(e.expired?' · 만료':e.soon?' · 도래 예정':'')):'미등록',raw?(e.expired?'roster-popup-danger':e.completed?'roster-popup-good':'roster-popup-warning'):''];
 });eduItems.push(['정기안전교육',rec.eduRegular||'미등록','']);cells(edu,eduItems,'roster-popup-edu');body.append(edu);
 const history=section('입·퇴사 및 재입사 누적 이력');historyTable(rec,history);body.append(history);
 const health=section('보건관리 이력'),healthBody=element('div','roster-popup-history-wrap');healthBody.append(note('조회 중'));health.append(healthBody);body.append(health);
 const grid=element('div','roster-popup-history-grid'),acc=section('사고 이력'),pen=section('패널티 이력'),accBody=element('div','roster-popup-history-wrap'),penBody=element('div','roster-popup-history-wrap');
 accBody.append(note('조회 중'));penBody.append(note('조회 중'));acc.append(accBody);pen.append(penBody);grid.append(acc,pen);body.append(grid);
 popup.append(head,body);popup.addEventListener('cancel',e=>{e.preventDefault();close();});popup.addEventListener('close',()=>{if(popup&&!popup.open)close();});document.body.append(popup);popup.showModal();
 void loadHealth(rec,token,healthBody);void loadPerformance(rec,token,accBody,penBody);
};
document.addEventListener('she:roster-view-updated',()=>{if(popup&&(!allowed()||!rosterView.byId.has(activeUid)||JSON.stringify(rosterView.byId.get(activeUid))!==recordSignature))close();});
})();

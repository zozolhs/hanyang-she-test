/* HANYANG SHE - 교육일정 분할 조회
 * 화면에 필요한 사람과 일정만 서버에서 읽습니다. 통계·검색·정렬·자동선택은 서버가 전체 명단으로 계산합니다.
 * 불러오지 않은 사람이나 일정을 "없음"으로 처리하지 않도록, 불러오지 않은 자료를 바로 사용하면 오류가 됩니다.
 * 저장은 이 화면에서 바뀐 일정만 보냅니다. 서버가 지원하지 않으면 기존 전체 조회로 동작합니다.
 */
(()=>{
'use strict';
const KEYS_AT_ONCE=2000,EVENTS_AT_ONCE=500,WHOLE_BELOW=100000,KEEP=4000;
const HEAVY=['attendeeKeys','attendeeOutcomes','attendeeActualHours','attendeeDetails','confirmedKeys'];
const api=()=>window.SHESEC?.educationSplit;
const notLoaded=what=>Object.assign(new Error('아직 불러오지 않은 '+what+'입니다. 잠시 후 다시 시도하세요.'),{notLoaded:true});
let gen=null,unsupported=false,eventsUnsupported=false,renewing=null;
const slots=new Map();   // screen part -> {ticket, keys}: the newest request of that part, and the people it shows
const slot=name=>{let s=slots.get(name);if(!s)slots.set(name,s={ticket:0,keys:[]});return s;};

// Loaded people only. Asking for somebody who was not requested is an error, never "not in the roster".
class PeopleIndex{
  constructor(){this.rows=new Map();this.first=new Map();}
  known(key){return this.rows.has(key);}
  need(key){if(!this.rows.has(key))throw notLoaded('근로자');}
  has(key){this.need(key);return this.first.has(key);}
  get(key){if(key===undefined||key===null)return undefined;this.need(key);return this.first.get(key);}
  add(key,rows){ // every row of this person, in roster order
    this.rows.set(key,rows);this.first.delete(key);
    const row=rows.find(r=>r.worker.name&&!String(r.worker.resignDate||'').trim());
    if(!row)return;
    const w={...row.worker,__key:key};w.__fiveComplete=rosterComplete(w);this.first.set(key,w);
  }
  drop(key){this.rows.delete(key);this.first.delete(key);}
  get size(){throw notLoaded('명단 전체');}
  entries(){throw notLoaded('명단 전체');}keys(){throw notLoaded('명단 전체');}values(){throw notLoaded('명단 전체');}forEach(){throw notLoaded('명단 전체');}
  [Symbol.iterator](){throw notLoaded('명단 전체');}
}
const active=()=>gen!==null&&state.workerIndex===gen.index;
const day=()=>todayString();
const call=q=>api().people({today:day(),...q},scoped||undefined);

/* ---- counts of the whole roster ---- */
const shown={event:'eventModal',iris:'irisModal',confirm:'confirmModal',batch:'batchModal'};
// People the open screens use: they are loaded again before a new roster version replaces the old one.
function inUse(){
  const keys=new Set();
  for(const [name,s] of slots)if(!shown[name]||!$(shown[name]).hidden)for(const k of s.keys)keys.add(k);
  if(!$('eventModal').hidden)for(const k of state.draftAttendees||[])keys.add(k);
  if(!$('irisModal').hidden)for(const k of state.irisDraft)keys.add(k);
  if(!$('confirmModal').hidden)for(const k of state.confirmDraft.keys())keys.add(k);
  return keys;
}
function collect(index,keys,rows){
  const by=new Map(keys.map(k=>[k,[]]));
  for(const row of rows)by.get(attendeeKey(row.worker,row.ord))?.push(row);
  for(const [key,list] of by)index.add(key,list);
}
async function loadInto(target,keys){
  const missing=[...new Set(keys)].filter(k=>!target.index.known(k));
  for(let i=0;i<missing.length;i+=KEYS_AT_ONCE){
    const part=missing.slice(i,i+KEYS_AT_ONCE),res=await call({mode:'keys',keys:part});
    if(res.updated_at!==target.version||res.view!==target.view)return false;
    collect(target.index,part,res.rows);
  }
  return true;
}
// For fetchRoster(): null when the server cannot do this; otherwise the same answer shape plus apply().
async function load(){
  if(unsupported||!api()||state.rosterReady&&!active())return null;
  for(let attempt=0;attempt<5;attempt++){
    const cur=active()?gen:null;let res;
    try{res=await call({mode:'overview',...(cur?{if_view:cur.view,if_updated_at:cur.version,if_day:cur.day,if_schedule:cur.schedule}:{})});}
    catch(error){if(!cur&&error.status===400){unsupported=true;return null;}throw error;}
    if(res.status==='unchanged')return {not_modified:true,updated_at:res.updated_at,view:res.view};
    if(!res.facets||typeof res.updated_at!=='string')throw new Error('교육 명단 조회 형식 오류');
    const same=cur&&cur.version===res.updated_at&&cur.view===res.view;
    const next={version:res.updated_at,view:res.view,day:day(),schedule:res.schedule,facets:res.facets,companies:null,
      index:same?cur.index:new PeopleIndex(),windows:same?cur.windows:new Map(),pages:new Map()};
    if(!same&&cur&&!(await loadInto(next,inUse())))continue; // the roster changed again meanwhile
    return {updated_at:res.updated_at,view:res.view,not_modified:false,error:null,apply(){
      gen=next;state.workerIndex=next.index;state.workerSearch=Object.freeze({split:true});state.importIndexRef=null;state.importIndexes=null;
      state.roster=Object.freeze({split:true,get length(){return next.facets.total;}});
      if(!cur)setTimeout(prefetchWindow,1500);
      if(!same&&state.ready)setTimeout(()=>{if(active())renderScheduleList();},0); // iris counts of the list need the people
    }};
  }
  throw new Error('명단이 계속 변경되고 있습니다. 잠시 후 다시 시도하세요.');
}
// The roster changed while a screen was asking: take the new version and ask again.
function renew(){
  return renewing??=(async()=>{
    const res=await load();
    if(!res)throw new Error('교육 명단을 다시 불러오지 못했습니다.');
    if(!res.not_modified){res.apply();state.rosterVersion=res.updated_at;state.rosterView=res.view;state.rosterSnapshotKey=res.updated_at+'|'+res.view;renderStatistics();}
  })().finally(()=>{renewing=null;});
}
async function ask(q){
  for(let attempt=0;attempt<5;attempt++){
    const g=gen,owner=state.user?.id,res=await call(q);
    if(!state.authorized||state.user?.id!==owner)throw Object.assign(new Error('로그인 상태가 변경되었습니다.'),{status:401});
    if(g===gen&&res.updated_at===g.version&&res.view===g.view)return res;
    if(gen&&res.updated_at===gen.version&&res.view===gen.view)return res;
    await renew();
  }
  throw new Error('명단이 계속 변경되고 있습니다. 잠시 후 다시 시도하세요.');
}
async function ensure(keys){
  const want=[...new Set(keys)];
  for(let attempt=0;attempt<5;attempt++){
    const missing=want.filter(k=>!gen.index.known(k));
    if(!missing.length){prune(want);return;}
    const target=gen;
    if(!(await loadInto(target,missing))||target!==gen&&target.version!==gen.version)await renew();
  }
  throw new Error('명단이 계속 변경되고 있습니다. 잠시 후 다시 시도하세요.');
}
function prune(wanted){
  if(gen.index.rows.size<=KEEP)return;
  const keep=inUse();for(const k of wanted)keep.add(k);
  for(const w of gen.windows.values())for(const k of w.keys)keep.add(k);
  for(const k of [...gen.index.rows.keys()])if(!keep.has(k))gen.index.drop(k);
}
const failed=(what,error)=>{
  if(!state.authorized||error.status===401)return;
  console.warn(what+' 조회 실패',error.status||error.message||'');notify(what+' 정보를 불러오지 못했습니다. 다시 시도하세요. '+(error.status?'('+error.status+')':''));
};
/* need(): false when everybody is loaded. Otherwise loads them, then runs again() if this is still the newest
 * request of that screen part. The caller stops and is run again, so its own code stays synchronous. */
function need(name,keys,again){
  if(!active())return false;
  const list=[...keys],s=slot(name);s.keys=list;const ticket=++s.ticket;
  if(list.every(k=>gen.index.known(k)))return false;
  ensure(list).then(()=>{if(s.ticket===ticket&&state.authorized)again();},error=>{if(s.ticket===ticket)failed('근로자',error);});
  return true;
}
// Same rows and count as participantWindow() over the whole roster.
function list(kind,draft,search,again){
  const name='window-'+kind,s=slot(name),key=kind+'\u0001'+search;
  const w=gen.windows.get(key);
  if(!w){
    const ticket=++s.ticket;
    ask({mode:'window',kind,search}).then(res=>{
      const keys=res.rows.map(r=>attendeeKey(r.worker,r.ord));
      return ensure(keys).then(()=>{
        if(gen.version===res.updated_at){gen.windows.set(key,{count:res.count,keys});if(gen.windows.size>40)gen.windows.delete(gen.windows.keys().next().value);}
        if(s.ticket===ticket)again();
      });
    }).catch(error=>{if(s.ticket===ticket)failed('근로자',error);});
    return null;
  }
  s.ticket++;s.keys=w.keys;
  if(need('draft-'+kind,search?w.keys:[...w.keys,...draft],again))return null;
  if(search)return {count:w.count,visible:w.keys.map(k=>({worker:gen.index.get(k)}))};
  const ord=k=>gen.index.rows.get(k)[0].ord;
  const selected=[...draft].filter(k=>{const p=gen.index.get(k);return p&&(kind!=='iris'||workerEligible(p,'','iris'));}).sort((a,b)=>ord(a)-ord(b));
  const others=w.keys.filter(k=>!draft.has(k)).slice(0,Math.max(0,55-selected.length));
  return {count:w.count,visible:[...selected,...others].map(k=>({worker:gen.index.get(k)}))};
}
// The people of an unsearched schedule form, fetched once after the page is quiet so the form opens with them. Never
// touches the slot of a screen part: a form opened meanwhile asks for itself. A failure only means the form asks later.
async function prefetchWindow(){
  const key='education\u0001';
  if(!active()||!state.ready||document.hidden||gen.windows.has(key)||slot('window-education').ticket)return;
  try{
    const res=await ask({mode:'window',kind:'education',search:''}),keys=res.rows.map(r=>attendeeKey(r.worker,r.ord));
    await ensure(keys);
    if(gen.version===res.updated_at&&!gen.windows.has(key))gen.windows.set(key,{count:res.count,keys});
  }catch{}
}
// One page of a list the server filters and sorts. Requests of one list do not overlap; the newest one is shown.
function page(name,q,again){
  const s=slot(name),key=JSON.stringify([q,day()]),hit=gen.pages.get(name);
  if(hit&&hit.key===key)return hit.res;
  s.next={q,key,again};
  if(!s.running){
    s.running=true;
    void (async()=>{
      try{while(s.next){
        const now=s.next;s.next=null;
        try{const res=await ask(now.q);if(s.next)continue;gen.pages.set(name,{key:now.key,res});now.again();}
        catch(error){if(!s.next)failed('근로자',error);}
      }}finally{s.running=false;}
    })();
  }
  return null;
}
async function choose(q){const res=await ask(q);await ensure(res.keys);return res.keys;}
let importRows=null;
// Rows of an uploaded sheet are compared with every worker they can match; matchImportRow() then runs unchanged.
async function importCandidates(sources){
  const u=f=>[...new Set(sources.map(f).filter(Boolean))];
  const lists={numbers:u(x=>importWorkerNumber(x.workerNo)),names:u(x=>importClean(x.name)),births:u(x=>importBirth(x.birth)),companies:u(x=>importCompany(x.company))};
  // Two equal details can sit in different parts of the lists, so a long sheet is asked in groups of whole rows.
  const groups=Math.max(...Object.values(lists).map(l=>l.length))<=KEYS_AT_ONCE?[lists]:Array.from({length:Math.ceil(sources.length/KEYS_AT_ONCE)},(_,i)=>{
    const part=sources.slice(i*KEYS_AT_ONCE,(i+1)*KEYS_AT_ONCE),v=f=>[...new Set(part.map(f).filter(Boolean))];
    return {numbers:v(x=>importWorkerNumber(x.workerNo)),names:v(x=>importClean(x.name)),births:v(x=>importBirth(x.birth)),companies:v(x=>importCompany(x.company))};});
  for(let attempt=0;attempt<4;attempt++){
    const found=new Map();let version=null,again=false;
    for(const g of groups){const res=await ask({mode:'match',...g});if(version!==null&&res.updated_at!==version){again=true;break;}version=res.updated_at;for(const r of res.rows)found.set(r.worker.uid,r);}
    if(again)continue;
    importRows=[...found.values()].sort((a,b)=>a.ord-b.ord).map(r=>r.worker);
    state.importIndexRef=null;return;
  }
  throw new Error('명단이 계속 변경되고 있습니다. 잠시 후 다시 시도하세요.');
}
const statCompanies=()=>[...gen.companies].map(c=>({company:c.company,total:c.total,completed:c.completed,expired:c.expired}))
  .sort((a,b)=>b.total-a.total||a.company.localeCompare(b.company,'ko'));
function needCompanies(again){
  if(!active()||gen.companies)return false;
  const s=slot('companies'),ticket=++s.ticket;
  ask({mode:'overview',by_company:true}).then(res=>{gen.companies=res.facets.companies;if(s.ticket===ticket)again();}).catch(error=>{if(s.ticket===ticket)failed('업체별 통계',error);});
  return true;
}
function monthly(month){
  const total=gen.facets.active,complete=month==='all'?gen.facets.regular_all:gen.facets.months[month]||0;
  return {total,complete,pending:Math.max(0,total-complete),rate:total?complete/total*100:0};
}
// ROSTER permission was taken away: birth dates leave the page at once.
function withoutBirth(){
  for(const rows of gen.index.rows.values())for(const r of rows)delete r.worker.birth;
  for(const w of gen.index.first.values())delete w.birth;
  gen.pages.clear();importRows=null;state.importIndexRef=null;state.importIndexes=null;
}

/* ---- schedule ---- */
let base=new Map(),reports=null,stubs=new Map(),whole=false,known=new Map(); // id -> {stamp,json}; id -> {stamp,people}
const eventsActive=()=>!whole&&base!==null&&state.scheduleExists&&reports!==null;
function stub(light,stamp){
  const e=normalizeEvent(light);
  for(const k of HEAVY)Object.defineProperty(e,k,{enumerable:true,configurable:true,get(){throw notLoaded('일정 수강자');}});
  stubs.set(e.id,{stamp,people:Number(light.people)||0,event:e});return e;
}
const monthRange=()=>{const f=state.calendarMonth,d=n=>formatDate(new Date(f.getFullYear(),f.getMonth(),1+n));return {from:d(-7),to:d(42)};};
// For fetchSchedule(): the store row as before, whose long lists of people are left out for events not in view.
async function readSchedule(discard){
  if(eventsUnsupported||!api()||scoped)return null;
  let res;
  try{res=await api().schedule({today:day(),...monthRange(),whole_below:WHOLE_BELOW,...(state.ready&&!discard&&eventsActive()&&state.scheduleTimestamp?{if_updated_at:state.scheduleTimestamp}:{})});}
  catch(error){if(error.status===400){eventsUnsupported=true;return null;}throw error;}
  if(res.status==='unchanged')return {data:{updated_at:res.updated_at},error:null};
  if(res.status!=='ok'||!Array.isArray(res.events)){return null;} // an empty or old-format row: the whole read decides
  const cached=known;
  return {error:null,split:res,data:{id:CONFIG.scheduleRow,updated_at:res.updated_at,documents:res.documents,
    items:res.events.map(e=>e.item||(cached.get(e.light.id)?.stamp===e.stamp?cached.get(e.light.id).item:e.light))}};
}
// After extractEvents(): remember what was read, and mark the events whose people are not loaded.
function takeSchedule(response){
  stubs=new Map();
  if(!response.split){whole=true;reports=null;base=new Map();known=new Map();return;}
  whole=false;base=new Map();const next=new Map(),from=new Map(response.split.events.map((e,i)=>[String((e.item||e.light).id),{e,item:response.data.items[i]}]));
  state.events=state.events.map(ev=>{
    const src=from.get(ev.id);if(!src)return ev;
    if(src.item===src.e.light)return stub(src.e.light,src.e.stamp);
    base.set(ev.id,{stamp:src.e.stamp,json:JSON.stringify(ev)});next.set(ev.id,{stamp:src.e.stamp,item:src.item});return ev;
  });
  known=next;reports={stamp:response.split.reports_stamp,json:JSON.stringify(state.reports)};
  if(active()&&gen.schedule!==state.scheduleTimestamp)void renew().then(()=>document.dispatchEvent(new Event('she:edu-schedule-updated'))).catch(()=>{});
}
async function ensureEvents(ids){
  const missing=[...new Set(ids)].filter(id=>stubs.has(id));
  for(let i=0;i<missing.length;i+=EVENTS_AT_ONCE){
    const res=await api().schedule({today:day(),ids:missing.slice(i,i+EVENTS_AT_ONCE)});
    if(res.status!=='ok')throw new Error('교육 일정 조회 형식 오류');
    for(const {stamp,item} of res.events){
      const s=stubs.get(String(item.id));if(!s)continue;
      // Somebody saved this event since the list was read: its details are shown as they are now,
      // and a later save of it is checked against this same text.
      const e=normalizeEvent(item);stubs.delete(e.id);base.set(e.id,{stamp,json:JSON.stringify(e)});known.set(e.id,{stamp,item});
      for(const k of Object.keys(s.event))delete s.event[k];Object.assign(s.event,e); // same object: lists and drafts keep pointing at it
    }
  }
  if(missing.some(id=>stubs.has(id))){ // removed by somebody else
    scheduleEducationSync(['education_schedule'],0);throw new Error('일정이 변경되었습니다.');
  }
}
function needEvents(name,ids,again){
  if(!stubs.size)return false;
  const s=slot('events-'+name),ticket=++s.ticket,missing=[...ids].filter(id=>stubs.has(id));
  if(!missing.length)return false;
  ensureEvents(missing).then(()=>{if(s.ticket===ticket&&state.authorized)again();},error=>{if(s.ticket===ticket)failed('일정',error);});
  return true;
}
const attendeeCount=e=>stubs.has(e.id)?stubs.get(e.id).people:(e.attendeeKeys?.length||0);
// Only events this screen changed, each with the stored text it was based on.
async function saveSchedule(header){
  const ops=[],sent=new Map(),here=new Set();
  for(const e of state.events){
    here.add(e.id);if(stubs.has(e.id))continue;
    const json=JSON.stringify(e),b=base.get(e.id);
    if(b?.json===json)continue;
    sent.set(e.id,json);ops.push({id:e.id,item:JSON.parse(json),...(b?{stamp:b.stamp}:{})});
  }
  for(const [id,b] of [...base,...stubs])if(!here.has(id))ops.push({id,stamp:b.stamp});
  const {reports:mine,...meta}=header,json=JSON.stringify(mine);delete meta.itemCount;delete meta.__schema;
  const own={updatedBy:meta.updatedBy,updatedAt:meta.updatedAt,attendeeFormat:meta.attendeeFormat,...(json!==reports.json?{reports:mine,reports_stamp:reports.stamp}:{})};
  if(!ops.length&&!own.reports)return {updated_at:state.scheduleTimestamp,documents:state.scheduleDocuments,merged:false};
  const expected=state.scheduleTimestamp,res=await api().commit(ops,own);
  for(const op of ops){
    if(!op.item){base.delete(op.id);stubs.delete(op.id);known.delete(op.id);continue;}
    const stamp=res.stamps?.[op.id]||base.get(op.id)?.stamp;base.set(op.id,{stamp,json:sent.get(op.id)});known.set(op.id,{stamp,item:op.item});
  }
  if(own.reports)reports={stamp:res.reports_stamp||reports.stamp,json};
  return {updated_at:res.updated_at,documents:res.documents,merged:res.base!==expected};
}
function reset(){gen=null;slots.clear();importRows=null;base=new Map();known=new Map();stubs=new Map();reports=null;whole=false;
  if(state.roster?.split){state.roster=null;state.rosterReady=false;state.workerIndex=new Map();state.workerSearch=[];}}
document.addEventListener('she:session-reset',reset);

window.EHSEducationPaged=Object.freeze({
  get active(){return active();},get loaded(){return gen?.index.rows.size||0;},get stubs(){return stubs.size;},get eventsActive(){return eventsActive();},get importRows(){return importRows||[];},
  load,need,ensure,list,page,withoutBirth,importCandidates,needCompanies,monthly,
  importDone(){importRows=null;state.importIndexRef=null;state.importIndexes=null;},
  stats:()=>({total:gen.facets.total,active:gen.facets.active,completed:gen.facets.completed,expired:gen.facets.expired,companies:gen.companies?statCompanies():[]}),
  get people(){return {active:gen.facets.index,incomplete:gen.facets.incomplete};},
  select:(search,course)=>choose({mode:'select',search,course}),
  suggest:(course,month)=>choose({mode:'suggest',course,month}),
  rows:key=>{gen.index.need(key);return gen.index.rows.get(key).map(r=>r.worker);},
  readSchedule,takeSchedule,saveSchedule,ensureEvents,needEvents,attendeeCount,isStub:e=>stubs.has(e.id)
});
})();

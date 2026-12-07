/* Isolated beta core. Pure functions; no production access, no network. */
export const CAPACITY=Object.freeze({"홈푸드":180,"용접교육장":130,"어반그로브몰":50});
const DAY=86400000;
const iso=d=>new Date(d).toISOString().slice(0,10);
const trim=x=>String(x??"").normalize("NFC").trim().replace(/\s+/g," ");
const compact=x=>trim(x).replace(/\s/g,"");
const fail=(code,message,extra={})=>({ok:false,code,message,...extra});
function dateMs(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;const n=Date.parse(s+"T00:00:00Z");return Number.isFinite(n)&&iso(n)===s?n:NaN;}
function kst(now){const n=Date.parse(now);if(!Number.isFinite(n))throw Error("현재 시각 오류");return new Date(n+9*3600000);}
export function weekWindow(now,openHour=9){
 if(!Number.isInteger(openHour)||openHour<0||openHour>23)throw Error("개방 시각 오류");
 const d=kst(now),day=dateMs(iso(d)),monday=day-((d.getUTCDay()+6)%7)*DAY;
 const start=monday+(d.getUTCDay()===1&&d.getUTCHours()<openHour?0:7)*DAY;
 return {from:iso(start),to:iso(start+6*DAY)};
}
const datePattern=/^(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일\s*|^(\d{4}-\d{2}-\d{2})\s*/;
function birthValue(raw,now){
 const s=trim(raw),digits=s.replace(/[.\-/]/g,"");
 if(!/^(?:\d{6}|\d{8})$/.test(digits)||![6,8].includes(digits.length)||!/^[\d.\-/]+$/.test(s))return null;
 if(digits.length===6){const short=digits;const possible=["19","20"].map(p=>p+short).map(x=>x.slice(0,4)+"-"+x.slice(4,6)+"-"+x.slice(6)).filter(x=>Number.isFinite(dateMs(x))&&x<=iso(kst(now)));return possible.length?{short,possible}:null;}
 const full=digits.slice(0,4)+"-"+digits.slice(4,6)+"-"+digits.slice(6);
 return Number.isFinite(dateMs(full))&&full<=iso(kst(now))?{full,short:digits.slice(2),possible:[full]}:null;
}
const TYPES=[["신규교육","new"],["신규 채용자 교육","new"],["특별교육","special"],["특별 안전보건교육","special"],["정기교육","regular"],["정기 안전보건교육","regular"]];
export function parseMessage(message,now){
 if(typeof message!=="string"||message.length>16000)return fail("format","신청문 길이 오류");
 const lines=message.replace(/\r/g,"").split("\n").map(trim).filter(Boolean);
 if(lines.length<3)return fail("format","교육일·교육 종류·업체·성명·생년월일을 입력하세요.");
 const header=lines.shift().replace(/^@한양EHS\s*/,"");
 const m=header.match(datePattern);let date;
 if(m){const yr=m[1]||kst(now).getUTCFullYear();date=m[4]||String(yr)+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");}
 else if(header.startsWith("내일"))date=iso(dateMs(iso(kst(now)))+DAY);
 else return fail("date","교육일을 명시하세요.");
 if(!Number.isFinite(dateMs(date)))return fail("date","교육일이 올바르지 않습니다.");
 const rest=header.slice(m?m[0].length:2).trim();
 const types=TYPES.filter(([label])=>rest.includes(label));
 if(types.length!==1||!/신청/.test(rest)||/취소|변경|연기/.test(rest))return fail("type","신규 수강 신청 교육 종류를 명확히 입력하세요. 변경·취소는 관리자 확인 대상입니다.");
 const venues=Object.keys(CAPACITY).filter(x=>rest.includes(x));
 if(venues.length>1)return fail("venue","교육장을 하나만 지정하세요.");
 const cleaned=rest.replace(types[0][0],"").replace(venues[0]||"___","").replace(/신청(?:합니다|드립니다|해요)?[.!]?/,"").replace(/\d+\s*명/g,"").trim();
 if(cleaned)return fail("format","교육 신청 제목에 확인되지 않은 내용이 있습니다.");
 const declared=rest.match(/(\d+)\s*명/);const company=trim(lines.shift().replace(/^(?:업체명|업체|회사명|소속)\s*[:：]\s*/,""));
 if(!company||company.length>80||/^\d+$/.test(company))return fail("company","업체명이 필요합니다.");
 const people=[];
 for(const line of lines){
  const row=line.match(/^([가-힣A-Za-z][가-힣A-Za-z .'-]{0,59}?)\s*[,/|\t ]+\s*(\d{4}[.\-/]\d{2}[.\-/]\d{2}|\d{8}|\d{6})(?:\s+(?:근로번호|근로자번호)[:：]\s*([A-Za-z0-9-]{1,40}))?$/);
  if(!row)return fail("format","인원 정보 형식 오류: 성명 생년월일 [근로번호:번호] 형식을 사용하세요.");
  const birth=birthValue(row[2],now);if(!birth)return fail("birth","생년월일이 올바르지 않습니다.");
  people.push({name:trim(row[1]),birth,company,workerNo:row[3]||""});
 }
 if(!people.length||people.length>180||declared&&Number(declared[1])!==people.length)return fail("count","신청 인원 수를 확인하세요.");
 return {ok:true,date,category:types[0][1],location:venues[0]||"",company,people};
}
const workerKey=w=>trim(w.workerNo)?"worker:"+trim(w.workerNo):trim(w.uid||w._uid||w.id)?"uid:"+trim(w.uid||w._uid||w.id):"";
const active=w=>!trim(w.resignDate)||(Number.isFinite(dateMs(trim(w.resignDate)))&&Number.isFinite(dateMs(trim(w.rehireDate)))&&trim(w.rehireDate)>=trim(w.resignDate));
const matches=(w,p,now)=>compact(w.name)===compact(p.name)&&compact(w.company)===compact(p.company)&&birthValue(w.birth,now)?.possible.some(x=>p.birth.possible.includes(x));
export function identify(p,roster,now,uidFactory){
 const found=p.workerNo?roster.filter(w=>trim(w.workerNo)===p.workerNo):roster.filter(w=>matches(w,p,now));
 if(found.length>1)return fail("ambiguous","동일 정보 인원이 여러 명입니다. 관리자 확인이 필요합니다.");
 if(found.length===1){const w=found[0];if(!matches(w,p,now)||!active(w)||!workerKey(w))return fail("identity","기존 인원 정보 불일치·퇴사·식별키 누락: 관리자 확인 필요");return {ok:true,key:workerKey(w),worker:w,newWorker:false};}
 if(p.workerNo)return fail("identity","근로번호가 연명부에 없습니다. 관리자 확인 필요");
 if(roster.some(w=>compact(w.name)===compact(p.name)&&birthValue(w.birth,now)?.possible.some(x=>p.birth.possible.includes(x))))return fail("identity","타 업체 기존 인원: 재입사 신청 또는 관리자 확인 필요");
 if(p.birth.possible.length!==1)return fail("century","신규 인원의 생년월일은 8자리로 입력하세요.");
 const uid=uidFactory();if(!uid||roster.some(w=>workerKey(w)==="uid:"+uid))return fail("uid","임시 식별키 충돌");
 const w={uid,workerNo:"",name:p.name,birth:p.birth.possible[0],company:p.company,registrationStatus:"pending"};
 return {ok:true,key:workerKey(w),worker:w,newWorker:true};
}
export function seatCount(e){return new Set(e.attendeeKeys||[]).size+(e.guests||[]).length;}
export function capacity(e){const max=CAPACITY[e.location];return Number.isInteger(max)&&Number.isInteger(e.capacity)&&e.capacity>=1&&e.capacity<=max?e.capacity:Number.isInteger(max)&&e.capacity==null?max:0;}
export function gate(e,company,now,settings){
 if(!settings.enabled||e.kind!=="education"||e.status!=="scheduled"||e.forceClosed||e.auto===false)return false;
 const t=Date.parse(now),start=Date.parse(e.date+"T"+e.startTime+":00+09:00");if(!Number.isFinite(start)||t>=start||!capacity(e))return false;
 const ex=e.exception;if(ex&&Number.isFinite(Date.parse(ex.from))&&Number.isFinite(Date.parse(ex.until))&&Date.parse(ex.from)<=t&&t<Date.parse(ex.until)&&(!ex.company||compact(ex.company)===compact(company)))return true;
 const w=weekWindow(now,settings.openHour);return e.date>=w.from&&e.date<=w.to;
}
function sameCourse(a,b){return a.category===b.category&&String(a.courseKey||"")===String(b.courseKey||"");}
function overlap(a,b){return a.date===b.date&&a.startTime<b.endTime&&b.startTime<a.endTime;}
export function enroll(state,request,{now,uidFactory,messageId}){
 if(!request.ok)return request;
 if(!messageId||typeof messageId!=="string"||messageId.length>128)return fail("id","신청 식별번호 누락");
 if(state.receipts.includes(messageId))return fail("repeat","이미 처리된 신청입니다.");
 if(!state.settings.enabled)return fail("disabled","자동 접수가 중지되었습니다.");
 if(!state.approvedCompanies.some(c=>compact(c)===compact(request.company)))return fail("company","승인된 업체만 신청할 수 있습니다.");
 const candidates=state.events.filter(e=>e.kind==="education"&&e.date===request.date&&e.category===request.category&&(!request.location||e.location===request.location)&&gate(e,request.company,now,state.settings));
 if(candidates.length!==1)return fail(candidates.length?"ambiguous_event":"closed",candidates.length?"교육 일정이 여러 개입니다. 교육장을 명시하세요.":"해당 교육은 접수 중이 아닙니다.",{window:weekWindow(now,state.settings.openHour)});
 const e=candidates[0],roster=state.roster.slice(),keys=[],newWorkers=[];
 for(const p of request.people){
  const result=identify(p,roster,now,uidFactory);if(!result.ok)return result;
  if(keys.includes(result.key)||(e.attendeeKeys||[]).includes(result.key))return fail("duplicate","중복 인원이 있어 전체 신청을 보류했습니다.");
  if(state.events.some(other=>other.id!==e.id&&other.kind==="education"&&other.status!=="cancelled"&&other.date===e.date&&(sameCourse(other,e)||overlap(other,e))&&(other.attendeeKeys||[]).includes(result.key)))return fail("duplicate","동일일 교육 중복 또는 시간 충돌입니다.");
  keys.push(result.key);if(result.newWorker){roster.push(result.worker);newWorkers.push(result.worker);}
 }
 const remaining=capacity(e)-seatCount(e);
 if(keys.length>remaining){
  const alternatives=state.events.filter(x=>x.id!==e.id&&x.date===e.date&&sameCourse(x,e)&&gate(x,request.company,now,state.settings)&&capacity(x)-seatCount(x)>=keys.length).map(x=>({location:x.location,remaining:capacity(x)-seatCount(x)}));
  return fail("full","잔여 정원이 부족합니다. 업체 인원 전체 신청은 보류됩니다.",{remaining:Math.max(0,remaining),alternatives});
 }
 const next={...state,roster,events:state.events.map(x=>x.id===e.id?{...x,attendeeKeys:[...(x.attendeeKeys||[]),...keys]}:x),receipts:[...state.receipts,messageId]};
 return {ok:true,code:"accepted",state:next,eventId:e.id,registered:keys.length,newWorkers:newWorkers.length,remaining:remaining-keys.length,message:"베타 접수 완료 (운영 DB 미반영)"};
}
export function changeEvent(state,id,patch){
 const event=state.events.find(e=>e.id===id);if(!event||event.status!=="scheduled")return fail("locked","예정 일정만 수정할 수 있습니다.");
 const allowed=["instructor","capacity","forceClosed","auto","exception","location","date","startTime","endTime"];
 if(Object.keys(patch).some(k=>!allowed.includes(k)))return fail("patch","수정 불가 필드");
 const e={...event,...patch};
 if(!capacity(e)||seatCount(e)>capacity(e)||!Number.isFinite(dateMs(e.date))||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.startTime)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.endTime)||e.startTime>=e.endTime)return fail("capacity","일정 또는 정원 오류. 기존 인원은 삭제되지 않습니다.");
 if(e.exception&&(!Number.isFinite(Date.parse(e.exception.from))||!Number.isFinite(Date.parse(e.exception.until))||Date.parse(e.exception.from)>=Date.parse(e.exception.until)))return fail("exception","특별 개방 기간 오류");
 return {ok:true,state:{...state,events:state.events.map(x=>x.id===id?e:x)}};
}
export function demoState(){
 const events=Object.keys(CAPACITY).map((location,i)=>({id:"demo-"+i,kind:"education",status:"scheduled",category:"special",courseKey:"edu38ho",title:"특별교육",date:"2026-12-14",startTime:"08:00",endTime:"18:00",location,instructor:"",auto:true,forceClosed:false,attendeeKeys:[],guests:[]}));
 return {settings:{enabled:true,openHour:9},approvedCompanies:["가상업체"],events,roster:[{workerNo:"DEMO-001",name:"가상인원",birth:"1985-03-15",company:"가상업체"}],receipts:[]};
}

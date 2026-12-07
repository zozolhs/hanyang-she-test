// Synthetic beta only. No production access.
const clean=x=>String(x??"").normalize("NFC").trim(), compact=x=>clean(x).replace(/\s/g,"");
const fail=(code,message,row)=>({ok:false,code,message,row});
const alias={"성명":"name","이름":"name","생년월일":"birth","업체":"company","업체명":"company","근로번호":"workerNo","근로자번호":"workerNo","퇴사일":"resignDate","퇴사일자":"resignDate","퇴직일자":"resignDate","재입사":"rehireDate","재입사일":"rehireDate","재입사일자":"rehireDate","공종":"process","직종":"job"};
function date(x){
 const m=clean(x).match(/^(\d{4})[./-]?(\d{2})[./-]?(\d{2})$/);if(!m)return "";
 const s=m.slice(1).join("-"),d=new Date(s+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:"";
}
function births(x){const s=clean(x).replace(/[./-]/g,"");return (/^\d{6}$/.test(s)?["19"+s,"20"+s]:/^\d{8}$/.test(s)?[s]:[]).map(date).filter(Boolean);}
function validate(mode,rows,now){
 if(!rows.length||rows.length>50)return fail("count","1~50명씩 신청하세요.");
 const t=Date.parse(now);if(!Number.isFinite(t))return fail("clock","기준 시각 오류");
 const today=new Date(t+32400000).toISOString().slice(0,10),people=[];
 for(const [i,r] of rows.entries()){
  const p=Object.fromEntries(Object.entries(r).map(([k,v])=>[k,clean(v)])),row=i+1;
  const allowed=["name","birth","company","workerNo",mode==="rehire"?"rehireDate":"resignDate",...(mode==="rehire"?["process","job"]:[])];
  if(Object.keys(p).some(k=>!allowed.includes(k)))return fail("field","신청 유형에 맞지 않는 항목",row);
  p.births=births(p.birth).filter(b=>b<=today);p.day=date(mode==="rehire"?p.rehireDate:p.resignDate);
  if(!p.name||p.name.length>60||!p.company||p.company.length>80||!p.births.length)return fail("identity","성명·업체·생년월일 확인",row);
  if(p.workerNo&&!/^\d{8}$/.test(p.workerNo))return fail("number","근로번호는 8자리 숫자",row);
  if(!p.day||p.day>today)return fail("date","당일 또는 과거의 유효한 날짜만 허용",row);
  if((p.process||"").length>80||(p.job||"").length>80)return fail("length","공종·직종 확인",row);
  people.push(p);
 }
 return {ok:true,mode,people};
}
export function parseEmploymentText(raw,now){
 if(typeof raw!=="string"||raw.length>16000)return fail("format","신청문 길이 오류");
 const lines=raw.replace(/\r/g,"").split("\n").map(clean),m=(lines.shift()||"").match(/^(?:□\s*)?(?:@한양EHS\s*)?(?:근로자 )?(퇴사(?:자)?|재입사) (?:등록 )?신청(?:합니다)?[.!]?$/);
 if(!m)return fail("header","퇴사 신청 또는 재입사 신청 제목 사용");
 const rows=[];let r={};const push=()=>{if(Object.keys(r).length){rows.push(r);r={};}};
 for(const line of lines){if(!line)continue;if(/^---+$/.test(line)){push();continue;}
  const m=line.replace(/^[•·]\s*/,"").match(/^([^:：]+)[:：]\s*(.*)$/),key=m&&Object.hasOwn(alias,clean(m[1]))?alias[clean(m[1])]:null;
  if(!key||Object.hasOwn(r,key))return fail("field","미지원 또는 중복 항목");r[key]=m[2];
 }
 push();return validate(m[1]==="재입사"?"rehire":"resign",rows,now);
}
export function parseEmploymentMatrix(matrix,now){
 if(!Array.isArray(matrix)||matrix.length<2||matrix.length>100||matrix.some(r=>!Array.isArray(r)||r.length>20))return fail("matrix","엑셀 행·열 오류");
 const h=matrix[0].map(x=>typeof x==="string"&&Object.hasOwn(alias,clean(x))?alias[clean(x)]:null);
 if(h.some(x=>!x)||new Set(h).size!==h.length||h.includes("resignDate")===h.includes("rehireDate"))return fail("headers","퇴사일자 또는 재입사일자 중 하나만 사용");
 const rows=[];
 for(const [i,r] of matrix.slice(1).entries()){
  if(r.every(x=>x==null||x===""))continue;
  if(r.length>h.length||r.some(x=>x!=null&&typeof x!=="string"))return fail("cell","문자열 표시값 확인 필요",i+2);
  rows.push(Object.fromEntries(h.map((k,j)=>[k,r[j]??""])));
 }
 return validate(h.includes("rehireDate")?"rehire":"resign",rows,now);
}
export function applyEmployment(state,request,{messageId,verifiedCompany,adminApproved=false}){
 if(!request.ok)return request;
 if(!state.settings.enabled)return fail("disabled","자동 접수 중지");
 if(typeof messageId!=="string"||!messageId||messageId.length>128)return fail("id","메시지 식별번호 오류");
 if(state.receipts.includes(messageId))return fail("repeat","이미 처리된 메시지");
 if(!verifiedCompany||!state.approvedCompanies.some(c=>compact(c)===compact(verifiedCompany)))return fail("company","승인 업체 검증 필요");
 const roster=state.roster.slice(),seen=new Set(),results=[],history=[...(state.employmentHistory||[])];
 for(const [i,p] of request.people.entries()){
  const row=i+1,rehire=request.mode==="rehire";
  if(compact(p.company)!==compact(verifiedCompany))return fail("company","신청 업체 불일치",row);
  const match=w=>compact(w.name)===compact(p.name)&&births(w.birth).some(b=>p.births.includes(b));
  const found=roster.filter(w=>p.workerNo?clean(w.workerNo)===p.workerNo:match(w));
  if(found.length!==1||!match(found[0]))return fail("identity","기존 인원 없음·복수 일치·정보 불일치",row);
  const w=found[0],key=clean(w.workerNo)?"worker:"+clean(w.workerNo):clean(w.uid||w._uid||w.id)?"uid:"+clean(w.uid||w._uid||w.id):"";
  if(!key||seen.has(key))return fail("duplicate","식별키 누락 또는 신청 내 중복",row);seen.add(key);
  const old=date(w.resignDate),re=date(w.rehireDate),inactive=!!old&&(!re||re<old);
  if((w.resignDate&&!old)||(w.rehireDate&&!re))return fail("date","기존 입퇴사 날짜 오류",row);
  const transfer=compact(w.company)!==compact(p.company);
  if(rehire){
   if(!inactive)return fail("active","퇴사 상태인 기존 인원만 재입사 가능",row);
   if(p.day<=old)return fail("date","재입사일은 퇴사일 이후",row);
   if(transfer&&(!p.workerNo||!adminApproved))return fail("review","타 업체 재입사는 근로번호 확인 및 관리자 승인 필요",row);
   const next={...w,company:p.company,rehireDate:p.day};
   for(const k of ["process","job"])if(p[k])next[k]=p[k];else if(transfer)next[k]="";
   roster[roster.indexOf(w)]=next;
   history.push({key,action:"rehire",fromCompany:w.company,toCompany:p.company,previousResignDate:old,previousRehireDate:re,day:p.day,messageId});
   results.push({name:w.name,status:"재입사 반영",from:w.company,to:p.company});
  }else{
   if(transfer)return fail("company","현재 소속 업체만 퇴사 신청 가능",row);
   if(re&&p.day<=re)return fail("date","재입사일 이전·당일 퇴사 보류",row);
   if(inactive&&old!==p.day)return fail("conflict","기존 퇴사일 변경은 관리자 확인",row);
   if(date(w.samsungStartDate)&&p.day<date(w.samsungStartDate))return fail("date","입사일 이전 퇴사",row);
   roster[roster.indexOf(w)]={...w,resignDate:p.day};
   if(old!==p.day)history.push({key,action:"resign",company:w.company,previousResignDate:old,day:p.day,messageId});
   const upcoming=state.events.filter(e=>e.status==="scheduled"&&e.date>=p.day&&(e.attendeeKeys||[]).includes(key)).length;
   results.push({name:w.name,status:old===p.day?"기존 퇴사일 유지":"퇴사일 반영",upcoming});
  }
 }
 return {ok:true,state:{...state,roster,employmentHistory:history,receipts:[...state.receipts,messageId]},results,message:"가상 신청 처리 완료"};
}

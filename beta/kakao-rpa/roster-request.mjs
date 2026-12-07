/* Isolated beta; input only, no network or production write. */
const aliases=Object.freeze({"성명":"name","이름":"name","생년월일":"birth","업체":"company","업체명":"company","공종":"process","직종":"job","성별":"gender","혈액형":"blood","연락처":"phone","휴대폰":"phone","핸드폰 기종":"phoneModel","근로번호":"workerNo","근로자번호":"workerNo"});
const clean=x=>String(x??"").normalize("NFC").trim();
const compact=x=>clean(x).replace(/\s/g,"");
const fail=(code,message,extra={})=>({ok:false,code,message,...extra});
const fields=["process","job","gender","blood","phone","phoneModel"];
function validate(records,now){
 if(!records.length||records.length>50)return fail("count","1~50명씩 신청하세요.");
 const t=Date.parse(now);if(!Number.isFinite(t))return fail("clock","기준 시각 오류");
 const today=new Date(t+32400000).toISOString().slice(0,10);
 const people=[];
 for(const [i,record] of records.entries()){
  const r=Object.fromEntries(Object.entries(record).map(([k,v])=>[k,clean(v)])),bad=(code,msg)=>fail(code,msg,{row:i+1});
  if(!r.name||!r.birth||!r.company||r.name.length>60||r.company.length>80)return bad("required","성명·생년월일·업체 필수");
  if(!/^(?:\d{6}|\d{8}|\d{4}[./-]\d{2}[./-]\d{2})$/.test(r.birth))return bad("birth","생년월일 형식 오류. Excel 날짜는 YYYY-MM-DD로 추출하세요.");
  const d=r.birth.replace(/[./-]/g,""),possible=(d.length===6?["19"+d,"20"+d]:[d]).map(x=>x.slice(0,4)+"-"+x.slice(4,6)+"-"+x.slice(6)).filter(x=>{const dt=new Date(x+"T00:00:00Z");return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===x&&x<=today;});
  if(!possible.length)return bad("birth","유효하지 않은 생년월일");
  if(r.workerNo&&!/^\d{8}$/.test(r.workerNo))return bad("number","근로번호는 8자리 숫자");
  if(r.phone&&!/^(?:010\d{8}|010-\d{4}-\d{4})$/.test(r.phone))return bad("phone","연락처 형식 오류");
  if(r.phone)r.phone=r.phone.replace(/-/g,"");
  if(r.gender&&!["남","여"].includes(r.gender))return bad("gender","성별 확인 필요");
  if(r.blood&&!/^(A|B|AB|O)(형)?$/.test(r.blood))return bad("blood","혈액형 확인 필요");
  if(r.blood)r.blood=r.blood.replace(/형$/,"");
  if(fields.some(f=>(r[f]||"").length>80))return bad("length","입력 항목 길이 초과");
  people.push({...r,birth:{possible,short:d.slice(-6)},workerNo:r.workerNo||""});
 }
 return {ok:true,people};
}
export function parseRosterText(raw,now){
 if(typeof raw!=="string"||raw.length>16000)return fail("format","신청문 길이 오류");
 const lines=raw.replace(/\r/g,"").split("\n").map(clean);
 if(!/^(?:@한양EHS\s*)?(?:근로자 |신규 )?연명부 (?:신규 )?(?:등록 )?신청(?:합니다)?[.!]?$/.test(lines.shift()||""))return fail("header","연명부 등록 신청 제목을 사용하세요.");
 const records=[];let row={};
 const push=()=>{if(Object.keys(row).length){records.push(row);row={};}};
 for(const line of lines){
  if(!line)continue;if(/^---+$/.test(line)){push();continue;}
  const m=line.match(/^([^:：]+)[:：]\s*(.*)$/),key=m&&Object.hasOwn(aliases,clean(m[1]))?aliases[clean(m[1])]:null;
  if(!key||Object.hasOwn(row,key))return fail("field","미지원 또는 중복 항목. 교육이수·입퇴사일은 신청 불가");
  row[key]=m[2];
 }
 push();return validate(records,now);
}
/* Existing XLSX parser can supply formatted text matrix. Reject unknown columns and
 * non-text values (including raw serial dates/phone numbers) to prevent silent corruption. */
export function parseRosterMatrix(matrix,now){
 if(!Array.isArray(matrix)||matrix.length<2||matrix.length>100||matrix.some(r=>!Array.isArray(r)||r.length>30))return fail("matrix","엑셀 행·열 형식 오류");
 const headers=matrix[0].map(x=>typeof x==="string"&&Object.hasOwn(aliases,clean(x))?aliases[clean(x)]:null);
 if(headers.some(x=>!x)||new Set(headers).size!==headers.length||!["name","birth","company"].every(x=>headers.includes(x)))return fail("headers","필수 열 누락, 중복 또는 지원하지 않는 열");
 const records=[];
 for(const [i,row] of matrix.slice(1).entries()){
  if(row.every(x=>x==null||x===""))continue;
  if(row.length>headers.length||row.some(x=>x!=null&&typeof x!=="string"))return fail("cell","문자열로 추출된 값만 허용. 숫자·날짜 셀 표시값 확인 필요",{row:i+2});
  records.push(Object.fromEntries(headers.map((k,j)=>[k,row[j]??""])));
 }
 return validate(records,now);
}
export function applyRosterRequest(state,request,{now,messageId,uidFactory,identify,verifiedCompany}){
 if(!request.ok)return request;
 if(!state.settings.enabled)return fail("disabled","자동 접수 중지");
 if(typeof messageId!=="string"||!messageId||messageId.length>128)return fail("id","메시지 식별번호 오류");
 if(state.receipts.includes(messageId))return fail("repeat","이미 처리된 메시지");
 if(!verifiedCompany||!state.approvedCompanies.some(c=>compact(c)===compact(verifiedCompany)))return fail("company","승인 업체 담당자 검증 필요");
 const roster=state.roster.slice(),seen=new Set(),results=[];
 for(const [i,r] of request.people.entries()){
  if(compact(r.company)!==compact(verifiedCompany))return fail("company","신청 업체 불일치",{row:i+1});
  const found=identify(r,roster,now,uidFactory);if(!found.ok)return {...found,row:i+1};
  if(seen.has(found.key))return fail("duplicate","신청 내 중복 인원",{row:i+1});seen.add(found.key);
  const w=found.worker,extras=Object.fromEntries(fields.filter(f=>r[f]).map(f=>[f,r[f]]));
  if(found.newWorker){roster.push({...w,...extras});results.push({name:w.name,status:"신규 임시 등록"});continue;}
  const normalized=(f,x)=>f==="phone"?clean(x).replace(/-/g,""):f==="blood"?compact(x).replace(/형$/,""):compact(x);
  if(fields.some(f=>r[f]&&w[f]&&normalized(f,r[f])!==normalized(f,w[f])))return fail("conflict","기존 값 불일치: 전체 신청 보류",{row:i+1});
  const additions=Object.fromEntries(fields.filter(f=>r[f]&&!w[f]).map(f=>[f,r[f]]));
  if(Object.keys(additions).length&&w.registrationStatus!=="pending")return fail("review","정식 인원 정보 수정은 관리자 확인 필요",{row:i+1});
  if(Object.keys(additions).length)roster[roster.indexOf(w)]={...w,...additions};
  results.push({name:w.name,status:Object.keys(additions).length?"임시 인원 공란 보완":"기존 인원 유지"});
 }
 return {ok:true,state:{...state,roster,receipts:[...state.receipts,messageId]},results,message:"가상 연명부 반영 완료"};
}

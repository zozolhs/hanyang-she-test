/* Synthetic beta only. Never writes production records or edits Word templates. */
export function promoteTemporaryWorker(state,uid,workerNo){
 const fail=(code,message)=>({ok:false,code,message});
 const norm=x=>String(x??"").normalize("NFC").trim();
 const key=w=>norm(w.workerNo)?"worker:"+norm(w.workerNo):"uid:"+norm(w.uid||w._uid||w.id);
 const oldKey="uid:"+norm(uid),newKey="worker:"+norm(workerNo);
 if(!norm(uid)||!/^[A-Za-z0-9-]{1,40}$/.test(norm(workerNo)))return fail("invalid","임시 UID와 정식 근로번호를 확인하세요.");
 const sources=state.roster.filter(w=>key(w)===oldKey&&w.registrationStatus==="pending"&&!norm(w.resignDate));
 if(sources.length!==1)return fail("source","등록 대기 중인 임시 근로자를 한 명만 선택하세요.");
 const source=sources[0],targets=state.roster.filter(w=>key(w)===newKey);
 if(targets.length>1)return fail("collision","정식 근로번호가 중복되었습니다.");
 const target=targets[0];
 const identity=w=>[norm(w.name).replace(/\s/g,""),norm(w.birth),norm(w.company).replace(/\s/g,"")].join("|");
 if(target&&(norm(target.resignDate)||identity(target)!==identity(source)))return fail("collision","정식 근로번호의 인적사항이 일치하지 않습니다.");
 const related=state.events.filter(e=>(e.attendeeKeys||[]).includes(oldKey)||(e.attendeeKeys||[]).includes(newKey));
 for(const e of related){
  if(e.attendeeKeys.includes(oldKey)&&e.attendeeKeys.includes(newKey))return fail("duplicate","동일 일정에 두 식별키가 있어 관리자 확인이 필요합니다.");
 }
 if(target)for(const a of related)for(const b of related){
  if(a.id===b.id||a.status==="cancelled"||b.status==="cancelled"||a.date!==b.date)continue;
  if(a.attendeeKeys.includes(oldKey)&&b.attendeeKeys.includes(newKey)&&((a.category===b.category&&a.courseKey===b.courseKey)||(a.startTime<b.endTime&&b.startTime<a.endTime)))return fail("conflict","병합 시 교육 중복 또는 시간 충돌이 발생합니다.");
 }
 const replace=list=>list.map(k=>k===oldKey?newKey:k);
 const registered={...(target||source),workerNo:norm(workerNo),registrationStatus:"registered"};
 const roster=state.roster.filter(w=>w!==source&&w!==target).concat(registered);
 const events=state.events.map(e=>{
  const copy={...e};
  for(const f of ["attendeeKeys","confirmedKeys","cancelledKeys","absentKeys"])if(Array.isArray(e[f]))copy[f]=replace(e[f]);
  return copy;
 });
 return {ok:true,state:{...state,roster,events},worker:registered,affected:related.filter(e=>e.attendeeKeys.includes(oldKey)).length};
}
export function confirmationRows(state,eventId){
 const fail=(code,message)=>({ok:false,code,message});
 const event=state.events.find(e=>e.id===eventId);
 if(!event||event.kind!=="education")return fail("event","교육 일정을 확인하세요.");
 if(event.category==="regular")return {ok:true,mode:"blank",rows:[],message:"정기교육 원본 양식은 공란 유지"};
 if(event.category!=="special")return fail("category","특별교육만 자동 입력 대상입니다.");
 const keys=event.attendeeKeys||[],rows=[];
 if(new Set(keys).size!==keys.length)return fail("duplicate","수강자 키가 중복되었습니다.");
 for(const k of keys){
  const found=state.roster.filter(w=>(w.workerNo?"worker:"+w.workerNo:"uid:"+(w.uid||w._uid||w.id))===k);
  if(found.length!==1)return fail("identity","수강자 식별 정보가 누락되었거나 중복되었습니다.");
  const w=found[0];
  if(!String(w.name||"").trim()||!/^\d{4}-\d{2}-\d{2}$/.test(w.birth||""))return fail("identity","성명 또는 생년월일을 확인하세요.");
  const d=new Date(w.birth+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==w.birth)return fail("identity","생년월일이 올바르지 않습니다.");
  rows.push({name:w.name,birth:w.birth});
 }
 return {ok:true,mode:"special",rows,message:"특별교육 성명·생년월일 입력용 미리보기"};
}

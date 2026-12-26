// HANYANG SHE V24 TEST — integrated store gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("store");
const MAX_BODY_BYTES = 1_500_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";
function scopeOf(id:string):Scope|null {
  if (id === "main_v10_meta" || /^main_v10_chunk_(0|[1-9][0-9]{0,3})$/.test(id))return "safety";
  if (id === "main_v1_roster_master") return "roster";
  if (id === "main_v1_edu_schedule") return "education";
  if (/^main_v1_health(?:_[a-z0-9_-]{1,48})?$/.test(id)) return "health";
  if (id === "main_v12_users_master") return "users_admin";
  return null;
}
function canRead(a:Account,scope:Scope):boolean {
  if (a.role==="super_admin") return true;
  if (scope==="users_admin") return false;
  // Existing worker SAFETY search stays readable; admin/viewer SAFETY is selectable.
  if (scope==="safety" && a.role==="worker") return true;
  if (a.role!=="viewer_admin" && a.role!=="admin") return false;
  // Education schedules need a minimal redacted roster, not full ROSTER access.
  if (scope==="roster") return a.permissions?.roster===true || a.permissions?.education===true;
  return a.permissions?.[scope]===true;
}
function canWrite(a:Account,scope:Scope):boolean {
  if (scope==="users_admin") return false; // use she-v24-auth instead
  if (a.role==="super_admin")return true;
  return a.role==="admin" && EDIT_SCOPES.includes(scope as typeof EDIT_SCOPES[number]) &&
    a.permissions?.[scope]===true && a.permissions?.[scope+"_write"]===true;
}
function requireId(value:unknown):{id:string;scope:Scope} {
  if (typeof value!=="string" || value.length>80) throw new ApiError(400,"데이터 ID 형식 오류");
  const scope=scopeOf(value);
  if (!scope)throw new ApiError(403,"허용된 업무 데이터가 아닙니다.");
  return {id:value,scope};
}
function educationRosterView(row:Record<string,unknown>) {
  const safe = new Set(["uid","workerNo","name","company","job","process","educationType",
    "edu2ho","edu4ho","edu13ho","edu35ho","edu38ho","eduMsds","eduCrane",
    "eduClosed","eduCommon","eduRegular"]);
  const items=(row.items as Record<string,unknown>[]).map(item=>
    Object.fromEntries(Object.entries(item).filter(([key])=>safe.has(key))));
  return {
    id:row.id, updated_at:row.updated_at, documents:[],
    items, users:[], redacted_for_education:true
  };
}
// Whole roster as text built once by the database. Any other answer falls back to the store view.
// deno-lint-ignore no-explicit-any
async function readRosterRow(columns:string):Promise<{data:any,error:unknown}> {
  const {data,error}=await db.rpc("she_v24_roster_read_full");
  if(!error&&data?.id==="main_v1_roster_master"&&typeof data.updated_at==="string"&&Array.isArray(data.items)&&data.items.length===data.count)
    return {data:{id:data.id,documents:data.documents,items:data.items,users:data.users,updated_at:data.updated_at},error:null};
  return await db.from("hanyang_safety_store").select(columns).eq("id","main_v1_roster_master").maybeSingle();
}
async function educationRoster(a:Account,input:Record<string,unknown>={}) {
  if (!canRead(a,"education"))throw new ApiError(403,"교육 연명부 조회 권한이 없습니다.");
  // Explicit ROSTER access only: canRead(roster) also permits redacted education reads.
  const includeBirth=a.role==="super_admin" || ((a.role==="admin" || a.role==="viewer_admin") && a.permissions?.roster===true);
  // Only the operational eligibility decision is exposed, never medical reasons or case records.
  const held=new Set<string>();
  for(let offset=0;;offset+=500){
    const {data,error}=await db.from("she_v24_health_followup_cases").select("worker_uid")
      .is("closed_on",null).neq("status","cleared").order("worker_uid").range(offset,offset+499);
    if(error)throw new ApiError(503,"홍채 대상자 자격 확인 실패");
    for(const item of data||[])held.add(String(item.worker_uid));
    if(!data||data.length<500)break;
    if(offset>=99500)throw new ApiError(503,"홍채 대상자 확인 범위 초과");
  }
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([...held].sort())));
  const revisionKey=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  const view=(includeBirth?"education_birth_v2":"education_redacted_v2")+":"+revisionKey;
  // The permission view is part of cache validation so a permission change forces a new projection.
  const {data:revision,error:revisionError}=await db.from("hanyang_safety_store")
    .select("updated_at").eq("id","main_v1_roster_master").maybeSingle();
  if (revisionError)throw new ApiError(503,"교육 연명부 버전 확인 실패");
  if (!revision)throw new ApiError(503,"교육 연명부가 없습니다.");
  if (typeof input.if_updated_at==="string" && input.if_updated_at.length<=64 &&
      input.if_updated_at===revision.updated_at && input.if_view===view)
    return {not_modified:true,updated_at:revision.updated_at,view};
  const safe=new Set(["uid","workerNo","name","company","job","resignDate","samsungStartDate",
    "eduCommon","edu13ho","edu38ho","edu4ho","edu35ho","eduClosed",
    "eduMsds","edu2ho","eduCrane"]);
  if(includeBirth)safe.add("birth");
  const required=["eduCommon","edu13ho","edu38ho","edu4ho","edu35ho"];
  const projectWorker=(r:Record<string,unknown>)=>({
    ...Object.fromEntries(Object.entries(r).filter(([k])=>safe.has(k))),
    irisEligible:!String(r.resignDate||"").trim()&&!String(r.samsungStartDate||"").trim()&&
      !held.has(String(r.uid||""))&&required.every(k=>Number(/(?:^|\s)(\d+(?:\.\d+)?)\s*h\b/i.exec(String(r[k]||""))?.[1]||0)>=8)
  });
  // V2 covers insertion/removal/reordering as well as edits. Project every
  // changed item through the exact existing field allowlist and eligibility
  // function; never include original documents, users, notes or health reasons.
  if(input.delta_v2===true&&input.if_view===view&&typeof input.if_updated_at==="string"&&
     input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error:deltaError}=await db.rpc("she_v24_roster_read_delta_v2",{p_base:input.if_updated_at});
    if(!deltaError&&delta?.protocol===2&&delta.id==="main_v1_roster_master"&&Array.isArray(delta.ops)){
      const ops=delta.ops.map((op:{kind:string,uid:string,item?:Record<string,unknown>})=>
        op.kind==="delete"?{kind:"delete",uid:op.uid}:{kind:op.kind,uid:op.uid,item:projectWorker(op.item||{})});
      await observeRead(a.id,"education_roster",ops.length);
      return {delta:{protocol:2,id:"main_v1_roster_master",base_updated_at:input.if_updated_at,updated_at:delta.updated_at,
        base_count:delta.base_count,item_count:delta.item_count,ops,...(Array.isArray(delta.order)?{order:delta.order}:{})},view};
    }
  }
  // A changed eligibility/permission view cannot reuse an older projection.
  if(input.delta_v1===true&&input.if_view===view&&typeof input.if_updated_at==="string"&&
     input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error:deltaError}=await db.rpc("she_v24_read_store_delta",{p_id:"main_v1_roster_master",p_base:input.if_updated_at});
    if(!deltaError&&delta?.id==="main_v1_roster_master"&&Array.isArray(delta.changes)){
      await observeRead(a.id,"education_roster",delta.changes.length);
      return {delta:{id:"main_v1_roster_master",base_updated_at:input.if_updated_at,updated_at:delta.updated_at,
        item_count:delta.item_count,changes:delta.changes.map((ch:{index:number,key:string,item:Record<string,unknown>})=>({index:ch.index,key:ch.key,item:projectWorker(ch.item)}))},view};
    }
  }
  const {data:row,error}=await readRosterRow("items,updated_at");
  if(error)throw new ApiError(503,"교육 연명부 조회 실패");
  if(!row||!Array.isArray(row.items))throw new ApiError(503,"교육 연명부가 없습니다.");
  await observeRead(a.id,"education_roster",row.items.length);
  return {workers:row.items.map(projectWorker),updated_at:row.updated_at,view};
}
// Split education reads: counts, one page, or the asked people. The database applies the same field
// allowlist as educationRoster(); birth dates only with explicit ROSTER access.
const eduText=(v:unknown,len=400)=>v===undefined||(typeof v==="string"&&v.length<=len);
const eduList=(v:unknown)=>v===undefined||(Array.isArray(v)&&v.length<=2000&&v.every(x=>typeof x==="string"&&x.length<=300));
const eduDay=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v);
async function readEducationPeople(a:Account,q:Record<string,unknown>) {
  if(!q||typeof q!=="object"||Array.isArray(q)||!eduDay(q.today)||
    !["overview","keys","window","select","suggest","history","iris","scoped","month","match"].includes(String(q.mode))||
    ["search","course","kind","status","due","month","if_view","if_day"].some(k=>!eduText(q[k]))||
    ["if_updated_at","if_schedule"].some(k=>q[k]!==undefined&&q[k]!==null&&(typeof q[k]!=="string"||(q[k] as string).length>64||!Number.isFinite(Date.parse(q[k] as string))))||
    ["keys","numbers","names","births","companies"].some(k=>!eduList(q[k]))||
    ["page","limit"].some(k=>q[k]!==undefined&&(!Number.isInteger(q[k])||(q[k] as number)<0||(q[k] as number)>1000000)))
    throw new ApiError(400,"교육 명단 조회 조건 형식 오류");
  const includeBirth=a.role==="super_admin" || ((a.role==="admin" || a.role==="viewer_admin") && a.permissions?.roster===true);
  const {data,error}=await db.rpc("she_v24_education_people",{p:q,p_birth:includeBirth});
  if(error)throw new ApiError(503,"교육 연명부 조회 실패");
  if(data?.status==="not_found")throw new ApiError(503,"교육 연명부가 없습니다.");
  if(data?.status!=="ok"&&data?.status!=="unchanged")throw new ApiError(400,"교육 명단 조회 조건 형식 오류");
  if(Array.isArray(data.rows)&&data.rows.length)await observeRead(a.id,"education_roster",data.rows.length);
  return data as Record<string,unknown>;
}
async function educationPeople(a:Account,input:Record<string,unknown>) {
  if(!canRead(a,"education"))throw new ApiError(403,"교육 연명부 조회 권한이 없습니다.");
  return await readEducationPeople(a,input.q as Record<string,unknown>);
}
async function educationSchedule(a:Account,input:Record<string,unknown>) {
  if(!canRead(a,"education"))throw new ApiError(403,"업무 데이터 조회 권한이 없습니다.");
  const q=input.q as Record<string,unknown>;
  if(!q||typeof q!=="object"||Array.isArray(q)||!eduDay(q.today)||["from","to"].some(k=>q[k]!==undefined&&!eduDay(q[k]))||
    (q.ids!==undefined&&(!eduList(q.ids)||(q.ids as unknown[]).length>500))||(q.whole_below!==undefined&&(!Number.isInteger(q.whole_below)||(q.whole_below as number)<0))||
    (q.if_updated_at!==undefined&&(typeof q.if_updated_at!=="string"||q.if_updated_at.length>64||!Number.isFinite(Date.parse(q.if_updated_at)))))
    throw new ApiError(400,"교육 일정 조회 조건 형식 오류");
  const {data,error}=await db.rpc("she_v24_education_schedule",{p:q});
  if(error)throw new ApiError(503,"업무 데이터 조회 실패");
  if(!["ok","unchanged","whole","not_found"].includes(String(data?.status)))throw new ApiError(400,"교육 일정 조회 조건 형식 오류");
  return data as Record<string,unknown>;
}
// Only the events a screen changed. The database checks each one against the text it was read as.
async function educationCommitEvents(a:Account,input:Record<string,unknown>) {
  if(!canWrite(a,"education"))throw new ApiError(403,"업무 데이터 수정 권한이 없습니다.");
  const {data,error}=await db.rpc("she_v24_education_commit_events",{p_actor:a.id,p:{ops:input.ops,meta:input.meta}});
  if(error)throw new ApiError(409,"교육 일정 저장 실패: 확정된 이력과 최신 일정을 확인하세요.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 관리자가 같은 일정을 먼저 저장했습니다. 다시 불러온 뒤 저장하세요.");
  if(data?.status!=="ok")throw new ApiError(400,"교육 일정 변경분 형식 오류");
  if(data.unchanged!==true)console.info("SHE_V24_AUDIT",JSON.stringify({event:"sensitive_data_write",scope:"education",account_id:a.id}));
  return data as Record<string,unknown>;
}
async function confirmEducation(a:Account,input:Record<string,unknown>) {
  if (!canWrite(a,"education"))throw new ApiError(403,"교육 확정 권한이 없습니다.");
  const id=input.event_id,expected=input.expected_updated_at,attendance=input.attendance;
  if(typeof id!=="string"||id.length<1||id.length>150||
     typeof expected!=="string"||expected.length>60||!Number.isFinite(Date.parse(expected))||
     !attendance||typeof attendance!=="object"||Array.isArray(attendance)||
     Object.keys(attendance).length>1000)
    throw new ApiError(400,"교육 확정 요청 형식 오류");
  const {data,error}=await db.rpc("she_v24_confirm_education",{
    p_event_id:id,p_expected_updated_at:expected,
    p_actor:a.id,p_attendance:attendance
  });
  if(error)throw new ApiError(409,"교육 확정 실패: 일정 또는 대상자의 최신 상태를 확인하세요.");
  return data as Record<string,unknown>;
}
async function putSafetyBatch(a:Account,input:Record<string,unknown>) {
  if(!canWrite(a,"safety"))throw new ApiError(403,"안전 자료 수정 권한이 없습니다.");
  if(!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>20)
    throw new ApiError(400,"일괄 저장 건수 오류");
  const seen=new Set<string>();
  for(const row of input.rows){
    if(!row||typeof row!=="object"||Array.isArray(row))throw new ApiError(400,"저장 형식 오류");
    const r=row as Record<string,unknown>, {id,scope}=requireId(r.id);
    if(scope!=="safety"||seen.has(id)||typeof r.expected_updated_at!=="string"||
       !Number.isFinite(Date.parse(r.expected_updated_at))||
       !Array.isArray(r.documents)||!Array.isArray(r.items)||!Array.isArray(r.users)||
       r.documents.length>2000||r.items.length>5000||r.users.length>2000)
      throw new ApiError(400,"일괄 저장 항목이 유효하지 않습니다.");
    seen.add(id);
  }
  // Fail closed on a stale browser state or an accidental mass deletion.
  // Use the authoritative server metadata. The existing CAS RPC additionally
  // ensures no concurrent writer can overwrite a newer version.
  const incomingMeta = (input.rows as Record<string,unknown>[])
    .find(r=>r.id==="main_v10_meta");
  if(!incomingMeta)throw new ApiError(409,"안전 자료 메타정보가 빠져 저장을 차단했습니다.");
  const incomingDocs=incomingMeta.documents as Record<string,unknown>[];
  const incomingItems=incomingMeta.items as Record<string,unknown>[];
  const nextTotal=Number(incomingItems[0]?.totalItems);
  const nextChunks=Number(incomingItems[0]?.chunkCount);
  const chunkRows=(input.rows as Record<string,unknown>[])
    .filter(r=>typeof r.id==="string"&&/^main_v10_chunk_[0-9]+$/.test(r.id));
  const submittedTotal=chunkRows.reduce((n,r)=>n+(r.items as unknown[]).length,0);
  if(!Number.isSafeInteger(nextTotal)||nextTotal<0||
     !Number.isSafeInteger(nextChunks)||nextChunks<0||
     submittedTotal!==nextTotal||nextChunks>chunkRows.length)
    throw new ApiError(409,"일괄 저장 항목 수가 일치하지 않아 저장을 차단했습니다.");
  const {data:currentMeta,error:currentMetaError}=await db
    .from("hanyang_safety_store").select("documents,items")
    .eq("id","main_v10_meta").maybeSingle();
  if(currentMetaError||!currentMeta)
    throw new ApiError(503,"현재 위험성평가 자료를 확인하지 못해 저장을 차단했습니다.");
  const oldDocs=Array.isArray(currentMeta.documents)?currentMeta.documents:[];
  const oldTotal=Number(currentMeta.items?.[0]?.totalItems||0);
  const nextDocIds=new Set(incomingDocs.map(d=>String(d?.id||"")).filter(Boolean));
  const missingOldDocs=oldDocs.some((d:Record<string,unknown>)=>
    typeof d?.id==="string"&&!nextDocIds.has(d.id));
  if((oldDocs.length>0&&incomingDocs.length===0)||
     missingOldDocs||
     (oldTotal>=100&&nextTotal<oldTotal*0.8)){
    console.warn("SHE_V24_DATA_GUARD",JSON.stringify({
      event:"blocked_safety_mass_deletion",oldTotal,nextTotal,
      oldDocumentCount:oldDocs.length,newDocumentCount:incomingDocs.length
    }));
    throw new ApiError(409,"위험성평가 문서 또는 항목의 대량 감소가 감지되어 서버 저장을 차단했습니다.");
  }
  const {data,error}=await db.rpc("she_v24_cas_update_safety_batch",{
    p_rows:input.rows,p_actor:a.id
  });
  if(error)throw new ApiError(503,"안전 자료 일괄 저장에 실패했습니다.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자가 안전 자료를 먼저 수정했습니다. 다시 불러오세요.");
  if(data?.status==="not_found")throw new ApiError(404,"저장 대상 청크가 없습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"일괄 저장 요청 형식 오류");
  return {status:"ok",rows:data.rows};
}

async function safetyImportPart(a:Account,input:Record<string,unknown>){
  if(!canWrite(a,"safety"))throw new ApiError(403,"위험성평가 업로드 권한이 없습니다.");
  const uploadId=input.upload_id,partIndex=input.part_index,partCount=input.part_count;
  const expected=input.base_meta_updated_at,mode=input.import_mode,doc=input.document;
  const targetId=input.target_doc_id;
  const items=input.items;
  if(typeof uploadId!=="string" ||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uploadId) ||
     !Number.isInteger(partIndex)||Number(partIndex)<0||
     !Number.isInteger(partCount)||Number(partCount)<1||
     Number(partCount)>100||Number(partIndex)>=Number(partCount)||
     typeof expected!=="string"||!Number.isFinite(Date.parse(expected))||
     !["replace","append","new","snapshot"].includes(String(mode))||
     ((mode==="replace"||mode==="append")&&(typeof targetId!=="string"||targetId.length>120))||
     !doc||typeof doc!=="object"||Array.isArray(doc)||
     !Array.isArray(items)||items.length<1||items.length>350||
     items.some(v=>!v||typeof v!=="object"||Array.isArray(v)||
       typeof v.measureText!=="string"||v.measureText.length<1||
       v.measureText.length>10000)){
    throw new ApiError(400,"엑셀 분할 업로드 자료가 올바르지 않습니다.");
  }
  const {error}=await db.from("she_v24_safety_import_parts").upsert({
    actor_id:a.id,upload_id:uploadId,part_index:partIndex,part_count:partCount,
    base_meta_updated_at:expected,import_mode:mode,
    target_doc_id:(mode==="replace"||mode==="append")?targetId:null,
    document:doc,items:items
  },{onConflict:"actor_id,upload_id,part_index"});
  if(error){
    if(String(error.message||"").includes("she_v24_import_quota"))
      throw new ApiError(429,"끝나지 않은 엑셀 업로드가 3건 있습니다. 진행 중인 업로드를 마치거나 하루 뒤 다시 시도하세요.");
    throw new ApiError(503,"위험성평가 분할 업로드를 저장하지 못했습니다.");
  }
  return {status:"ok",part_index:partIndex,part_count:partCount};
}
async function safetyImportCommit(a:Account,input:Record<string,unknown>){
  if(!canWrite(a,"safety"))throw new ApiError(403,"위험성평가 업로드 권한이 없습니다.");
  const id=input.upload_id;
  if(typeof id!=="string"||! /^[0-9a-f-]{36}$/i.test(id))
    throw new ApiError(400,"업로드 요청 번호 형식 오류");
  const {data,error}=await db.rpc("she_v24_commit_safety_import",{
    p_actor:a.id,p_upload_id:id
  });
  if(error)throw new ApiError(503,"위험성평가 최종 저장에 실패했습니다.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자의 변경이 먼저 저장됐습니다. 자료를 새로고침한 후 다시 업로드하세요.");
  if(data?.status==="incomplete")throw new ApiError(409,"엑셀의 일부 분할 자료가 누락됐습니다. 기존 파일은 변경되지 않았습니다.");
  if(data?.status==="integrity")throw new ApiError(409,"서버의 기존 데이터 개수가 일치하지 않습니다. 안전 확인이 필요합니다.");
  if(data?.status==="mass_loss"||data?.status==="large_replacement")throw new ApiError(409,"기존 평가 항목의 대량 감소가 감지되어 덮어쓰기를 차단했습니다.");
  if(data?.status==="not_found")throw new ApiError(404,"선택한 문서를 찾지 못했습니다. 새로고침 후 다시 확인하세요.");
  if(data?.status==="duplicate")throw new ApiError(409,"기존 문서의 같은 작업명·기인물·위험요인·감소대책 항목이 이미 등록되어 있습니다. 개정파일은 누적 추가가 아닌 기존 문서 덮어쓰기를 선택하세요.");
  if(data?.status!=="ok")throw new ApiError(400,"위험성평가 업로드 자료를 검증하지 못했습니다.");
  return data;
}

async function safetySnapshotCommit(a:Account,input:Record<string,unknown>){
  if(!canWrite(a,"safety"))throw new ApiError(403,"위험성평가 저장 권한이 없습니다.");
  const id=input.upload_id;
  if(typeof id!=="string"||!/^[0-9a-f-]{36}$/i.test(id))
    throw new ApiError(400,"저장 요청 번호 형식 오류");
  const {data,error}=await db.rpc("she_v24_commit_safety_snapshot",{
    p_actor:a.id,p_upload_id:id
  });
  if(error)throw new ApiError(503,"위험성평가 서버 저장에 실패했습니다.");
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자가 먼저 수정했습니다. 변경 사항이 저장되지 않았습니다.");
  if(data?.status==="incomplete")throw new ApiError(409,"서버 저장 항목 중 일부가 누락돼 기존 자료를 유지했습니다.");
  if(data?.status==="integrity")throw new ApiError(409,"기존 평가 자료 무결성에 문제가 있어 저장을 차단했습니다.");
  if(data?.status==="doc_loss"||data?.status==="mass_loss")
    throw new ApiError(409,"기존 문서 또는 평가 항목의 대량 삭제가 감지돼 저장을 차단했습니다.");
  if(data?.status==="duplicate")
    throw new ApiError(409,"같은 문서·작업명·위험요인·감소대책에 동일한 항목이 있습니다. 중복 항목을 정리한 후 저장하세요.");
  if(data?.status!=="ok")throw new ApiError(400,"위험성평가 저장값을 검증할 수 없습니다.");
  return data;
}


async function safetyDeleteDocument(a:Account,input:Record<string,unknown>) {
  if(!canWrite(a,"safety"))throw new ApiError(403,"위험성평가 문서 삭제 권한이 없습니다.");
  const id=input.document_id,title=input.expected_title,version=input.expected_updated_at;
  if(typeof id!=="string"||!/^doc-[A-Za-z0-9_-]{1,110}$/.test(id)||
     typeof title!=="string"||title.length<1||title.length>220||
     typeof version!=="string"||version.length>60||
     !Number.isFinite(Date.parse(version))||
     input.confirm_delete!==true)
    throw new ApiError(400,"삭제 대상 문서와 확인 정보가 올바르지 않습니다.");
  const {data,error}=await db.rpc("she_v24_delete_safety_document",{
    p_actor:a.id,
    p_document_id:id,
    p_expected_title:title,
    p_expected_at:version
  });
  if(error)throw new ApiError(503,"서버에서 문서를 삭제하지 못했습니다.");
  if(data?.status==="conflict")
    throw new ApiError(409,"자료가 다른 작업에서 변경되었습니다. 새로고침 후 삭제 대상을 다시 확인하세요.");
  if(data?.status==="not_found")throw new ApiError(404,"선택한 문서가 없습니다.");
  if(data?.status==="integrity")
    throw new ApiError(409,"서버 평가 자료 무결성 확인에 실패하여 삭제를 차단했습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"문서 삭제 요청을 검증하지 못했습니다.");
  console.info("SHE_V24_AUDIT",JSON.stringify({
    event:"confirmed_safety_document_delete",account_id:a.id,
    document_id:id,deleted_items:data.deleted_items
  }));
  return data;
}

// ONE-PAGE: isolated V24 SAFETY data; never writes the existing risk-document chunks.
function onepageRead(a:Account){if(!canRead(a,"safety"))throw new ApiError(403,"ONE-PAGE 조회 권한이 없습니다.");}
function onepageWrite(a:Account){if(!canWrite(a,"safety"))throw new ApiError(403,"ONE-PAGE 수정 권한이 없습니다.");}
function safeText(v:unknown,max:number,label:string):string{
  if(typeof v!=="string"||v.length>max)throw new ApiError(400,label+" 형식 오류");
  return v;
}
async function onepageGet(a:Account) {
  onepageRead(a);
  const {data,error}=await db.from("she_v24_onepage_state")
    .select("payload,updated_at").eq("id","main").maybeSingle();
  if(error)throw new ApiError(503,"ONE-PAGE 조회 실패");
  if(!data||!Array.isArray(data.payload?.rows))throw new ApiError(503,"ONE-PAGE 자료가 없습니다.");
  return {data:data.payload,updated_at:data.updated_at};
}
async function onepagePut(a:Account,input:Record<string,unknown>) {
  onepageWrite(a);
  const expected=safeText(input.expected_updated_at,64,"수정 기준 시각");
  if(!Number.isFinite(Date.parse(expected)))throw new ApiError(400,"수정 기준 시각 오류");
  const payload=input.data;
  if(!payload||typeof payload!=="object"||Array.isArray(payload)||
    !Array.isArray((payload as Record<string,unknown>).rows)||
    JSON.stringify(payload).length>1_100_000)throw new ApiError(400,"ONE-PAGE 저장 형식 또는 크기 오류");
  const {data,error}=await db.rpc("she_v24_onepage_cas",{
    p_actor:a.id,p_expected_at:expected,p_payload:payload
  });
  if(error)throw new ApiError(503,"ONE-PAGE 저장 실패");
  if(data?.status==="conflict")throw new ApiError(409,"다른 관리자가 먼저 수정했습니다. 변경사항을 별도로 보관하고 새로고침하세요.");
  if(data?.status!=="ok")throw new ApiError(400,"ONE-PAGE 저장 대상 오류");
  return {updated_at:data.updated_at,status:"ok"};
}
function photoInput(v:unknown, label:string, maxLen:number, required=true):string {
  if(!required&&typeof v==="undefined")return "";
  return safeText(v,maxLen,label);
}
function validateDataUrl(v:string,maxLength:number):string {
  if(v.length>maxLength||
    !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v))
    throw new ApiError(413,"허용하지 않는 사진 형식 또는 크기입니다.");
  return v;
}
async function onepagePhotoList(a:Account){
  onepageRead(a);
  const {data,error}=await db.from("she_v24_onepage_photos")
    .select("id,row_id,taken_at,caption,filename,width,height,thumbnail_data_url")
    .order("taken_at",{ascending:true}).limit(1000);
  if(error)throw new ApiError(503,"ONE-PAGE 사진 목록 조회 실패");
  return {photos:data||[]};
}
async function onepagePhotoGet(a:Account,input:Record<string,unknown>){
  onepageRead(a);
  const id=photoInput(input.id,"사진 ID",100);
  const {data,error}=await db.from("she_v24_onepage_photos")
    .select("id,row_id,taken_at,caption,filename,width,height,photo_data_url")
    .eq("id",id).maybeSingle();
  if(error)throw new ApiError(503,"ONE-PAGE 사진 조회 실패");
  if(!data)throw new ApiError(404,"사진을 찾을 수 없습니다.");
  return {photo:data};
}
async function onepagePhotoPut(a:Account,input:Record<string,unknown>){
  onepageWrite(a);
  const id=photoInput(input.id,"사진 ID",100);
  const rowId=photoInput(input.row_id,"평가 항목 ID",100);
  const filename=photoInput(input.filename||"","사진 파일명",200);
  const caption=photoInput(input.caption||"","사진 설명",1000);
  const dataUrl=validateDataUrl(photoInput(input.photo_data_url,"사진 파일",1150000),1150000);
  const thumbnail=validateDataUrl(photoInput(input.thumbnail_data_url,"사진 미리보기",65000),65000);
  const takenAt=input.taken_at;
  const width=input.width, height=input.height;
  if(!Number.isSafeInteger(takenAt)||Number(takenAt)<0||
     !Number.isInteger(width)||Number(width)<0||Number(width)>1600||
     !Number.isInteger(height)||Number(height)<0||Number(height)>1600)
    throw new ApiError(400,"사진 메타데이터 오류");
  const {data:state,error:stateError}=await db.from("she_v24_onepage_state")
    .select("payload").eq("id","main").maybeSingle();
  if(stateError)throw new ApiError(503,"ONE-PAGE 평가 항목 확인 실패");
  if(!state?.payload?.rows?.some((r:Record<string,unknown>)=>r.id===rowId))
    throw new ApiError(409,"평가 항목이 먼저 저장되어야 사진을 등록할 수 있습니다.");
  const ext=/^data:image\/(jpeg|png|webp)/.exec(dataUrl)?.[1];
  const {error}=await db.from("she_v24_onepage_photos").upsert({
    id,row_id:rowId,caption,filename,taken_at:takenAt,
    width,height,mime_type:"image/"+ext,
    photo_data_url:dataUrl,thumbnail_data_url:thumbnail,
    updated_at:new Date().toISOString()
  },{onConflict:"id"});
  if(error)throw new ApiError(503,"ONE-PAGE 사진 저장 실패");
  return {status:"ok",id};
}
async function onepagePhotoDelete(a:Account,input:Record<string,unknown>){
  onepageWrite(a);
  const id=photoInput(input.id,"사진 ID",100);
  const {error}=await db.from("she_v24_onepage_photos").delete().eq("id",id);
  if(error)throw new ApiError(503,"ONE-PAGE 사진 삭제 실패");
  return {status:"ok",id};
}
// A single authenticated read replaces repeated per-chunk API calls.
// Missing recovery chunks remain omitted, exactly as with individual 404s.
async function getBatch(a:Account,input:Record<string,unknown>) {
  const ids=input.ids;
  if(!Array.isArray(ids)||ids.length<1||ids.length>30 ||
     ids.some(id=>typeof id!=="string") || new Set(ids).size!==ids.length)
    throw new ApiError(400,"일괄 조회 자료 ID 오류");
  const checks=ids.map(id=>requireId(id));
  if(checks.some(({scope})=>!canRead(a,scope)))
    throw new ApiError(403,"일괄 조회 권한이 없습니다.");
  if(input.if_versions && typeof input.if_versions==="object" && !Array.isArray(input.if_versions) &&
      checks.every(({id,scope})=>scope==="safety"&&/^main_v10_(meta|chunk_[0-9]+)$/.test(id))){
    const versions=input.if_versions as Record<string,unknown>;
    const clean=Object.fromEntries(ids.filter(id=>typeof versions[id]==="string"&&String(versions[id]).length<=64).map(id=>[id,versions[id]]));
    const {data,error}=await db.rpc("she_v24_risk_batch_conditional",{p_ids:ids,p_versions:clean});
    if(error||!data||!Array.isArray(data.rows)||!Array.isArray(data.not_modified))throw new ApiError(503,"일괄 자료 조회 실패");
    if(data.rows.some((row:Record<string,unknown>)=>!ids.includes(row.id)||![row.documents,row.items,row.users].every(Array.isArray))||
       data.not_modified.some((row:Record<string,unknown>)=>!ids.includes(row.id)||row.updated_at!==clean[String(row.id)]))
      throw new ApiError(503,"저장 자료 형식 오류");
    return {rows:data.rows,not_modified:data.not_modified};
  }
  const {data,error}=await db.from("hanyang_safety_store")
    .select("id,documents,items,users,updated_at").in("id",ids);
  if(error)throw new ApiError(503,"일괄 자료 조회 실패");
  const rows=(data||[]).map(row=>{
    if(![row.documents,row.items,row.users].every(Array.isArray))
      throw new ApiError(503,"저장 자료 형식 오류");
    const scope=scopeOf(row.id);
    return scope==="roster" && a.role!=="super_admin" &&
      a.permissions?.roster!==true ? educationRosterView(row) : row;
  });
  for(const row of rows){const scope=scopeOf(row.id);if(scope==="roster"||scope==="health")await observeRead(a.id,scope,row.items.length);}
  // Do not include any privileged data unless every requested ID was authorized.
  return {rows};
}
async function listRows(a:Account) {
  const {data,error}=await db.from("hanyang_safety_store").select("id,updated_at").order("id");
  if (error)throw new ApiError(503,"업무 목록 조회 실패");
  return {rows:(data||[]).filter(row=>{
    const scope=scopeOf(row.id);
    return scope!==null && canRead(a,scope);
  }).map(row=>({...row,scope:scopeOf(row.id)}))};
}
async function getRow(a:Account,input:Record<string,unknown>,counts=false) {
  const {id,scope}=requireId(input.id);
  if (!canRead(a,scope))throw new ApiError(403,"해당 데이터 조회 권한이 없습니다.");
  // A cached row may be reused ONLY after checking its current server revision
  // AND its data representation. Prevent a downgraded roster viewer from
  // reusing an older, unredacted roster cache.
  const view=scope==="roster" && a.role!=="super_admin" &&
    a.permissions?.roster!==true ? "education_redacted" : "full";
  if(!counts && typeof input.if_updated_at==="string" &&
     input.if_updated_at.length<=64 && input.if_view===view){
    const {data:revision,error:versionError}=await db.from("hanyang_safety_store")
      .select("updated_at").eq("id",id).maybeSingle();
    if(versionError)throw new ApiError(503,"업무 버전 확인 실패");
    if(revision && revision.updated_at===input.if_updated_at)
      return {not_modified:true,id,updated_at:revision.updated_at,view,...(scope==="roster"&&view==="full"?{roster_delta_v2:true}:{})};
  }
  if(!counts&&id==="main_v1_roster_master"&&view==="full"&&input.if_view==="full"&&input.delta_v2===true&&
     typeof input.if_updated_at==="string"&&input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error}=await db.rpc("she_v24_roster_read_delta_v2",{p_base:input.if_updated_at});
    if(!error&&delta?.protocol===2&&delta.id===id&&Array.isArray(delta.ops)){
      await observeRead(a.id,scope,delta.ops.length);
      return {delta:{...delta,base_updated_at:input.if_updated_at},view,roster_delta_v2:true};
    }
  }
  if(!counts&&view==="full"&&input.delta_v1===true&&input.if_view==="full"&&
     (id==="main_v1_roster_master"||id==="main_v1_edu_schedule")&&
     typeof input.if_updated_at==="string"&&input.if_updated_at.length<=64&&Number.isFinite(Date.parse(input.if_updated_at))){
    const {data:delta,error:deltaError}=await db.rpc("she_v24_read_store_delta",{p_id:id,p_base:input.if_updated_at});
    if(!deltaError&&delta&&delta.id===id&&Array.isArray(delta.changes)){
      if(scope==="roster")await observeRead(a.id,scope,delta.changes.length);
      return {delta:{...delta,base_updated_at:input.if_updated_at},view,...(scope==="roster"?{roster_delta_v2:true}:{})};
    }
  }
  const {data:row,error}=id==="main_v1_roster_master"?await readRosterRow("id,documents,items,users,updated_at"):
    await db.from("hanyang_safety_store").select("id,documents,items,users,updated_at").eq("id",id).maybeSingle();
  if (error)throw new ApiError(503,"업무 데이터 조회 실패");
  if (!row)throw new ApiError(404,"해당 업무 데이터가 없습니다.");
  if (![row.documents,row.items,row.users].every(Array.isArray))
    throw new ApiError(503,"저장 데이터 형식 오류");
  // The education permission alone can read the roster, but must not get
  // its birth dates, phone numbers, blood type, employee IDs or notes.
  const scoped=scope==="roster" && a.role!=="super_admin" &&
    a.permissions?.roster!==true ? educationRosterView(row) : row;
  if(!counts&&(scope==="roster"||scope==="health"))await observeRead(a.id,scope,scoped.items.length);
  if (counts)return {
    id:scoped.id, scope, updated_at:scoped.updated_at,
    documents_count:scoped.documents.length,
    items_count:scoped.items.length,
    users_count:scoped.users.length,
    redacted_for_education:scoped.redacted_for_education===true
  };
  return {row:scoped,...(scope==="roster"&&view==="full"?{roster_delta_v2:true}:{})};
}
async function putRow(a:Account,input:Record<string,unknown>) {
  const {id,scope}=requireId(input.id);
  if (!canWrite(a,scope))throw new ApiError(403,"해당 데이터의 수정 권한이 없습니다.");
  // Safety metadata and chunks must be written together via validated CAS batch.
  if(scope==="safety")throw new ApiError(409,"안전 자료는 전체 검증된 일괄 저장만 허용됩니다.");
  const expected=input.expected_updated_at;
  const docs=input.documents, items=input.items, users=input.users;
  if (typeof expected!=="string" || expected.length>60 ||
      !Number.isFinite(Date.parse(expected)) ||
      !Array.isArray(docs) || !Array.isArray(items) || !Array.isArray(users) ||
      docs.length>2000 || items.length>20000 || users.length>2000)
    throw new ApiError(400,"저장 데이터 형식 오류");
  // Atomic compare-and-swap and old-row rollback history are enforced by the
  // service-only PostgreSQL function installed for the V24 TEST project.
  const {data,error}=await db.rpc("she_v24_cas_update_store",{
    p_id:id, p_expected_updated_at:expected,
    p_documents:docs, p_items:items, p_users:users, p_actor:a.id
  });
  if(error)throw new ApiError(503,"데이터 저장 실패");
  if (data?.status==="conflict")throw new ApiError(409,"다른 사용자가 먼저 수정했습니다. 다시 불러온 뒤 저장하세요.");
  if (data?.status==="not_found")throw new ApiError(404,"저장할 데이터가 없습니다.");
  if (data?.status!=="ok")throw new ApiError(400,"데이터 저장 요청이 유효하지 않습니다.");
  if(scope==="roster"||scope==="health")console.info("SHE_V24_AUDIT",JSON.stringify({
    event:"sensitive_data_write",scope,account_id:a.id
  }));
  return {status:"ok",id,updated_at:data.updated_at,unchanged:data.unchanged===true};
}
async function patchRow(a:Account,input:Record<string,unknown>) {
  const {id,scope}=requireId(input.id);
  if (!canWrite(a,scope))throw new ApiError(403,"해당 데이터의 수정 권한이 없습니다.");
  if(id!=="main_v1_roster_master"&&id!=="main_v1_edu_schedule")
    throw new ApiError(400,"변경분 저장 대상이 아닙니다.");
  const expected=input.expected_updated_at,docs=input.documents,users=input.users,changes=input.changes,count=input.item_count;
  if(typeof expected!=="string"||expected.length>60||!Number.isFinite(Date.parse(expected))||
     !Array.isArray(docs)||docs.length>2000||!Array.isArray(users)||users.length>2000||
     !Array.isArray(changes)||changes.length>100||typeof count!=="number"||!Number.isInteger(count)||count<0||count>20000||
     (input.merge!==undefined&&typeof input.merge!=="boolean"))
    throw new ApiError(400,"변경분 저장 데이터 형식 오류");
  // Opt-in event merge (education schedule): only an explicit merge:true selects the
  // 8-argument overload. Without it the original 7-argument call is sent unchanged.
  const {data,error}=await db.rpc("she_v24_cas_patch_store",{
    p_id:id,p_expected_updated_at:expected,p_documents:docs,p_users:users,
    p_changes:changes,p_item_count:count,p_actor:a.id,...(input.merge===true&&id==="main_v1_edu_schedule"?{p_merge:true}:{})
  });
  if(error)throw new ApiError(503,"데이터 저장 실패");
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자가 먼저 수정했습니다. 다시 불러온 뒤 저장하세요.");
  if(data?.status==="not_found")throw new ApiError(404,"저장할 데이터가 없습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"변경분 저장 요청이 유효하지 않습니다.");
  if(scope==="roster"&&data.unchanged!==true)console.info("SHE_V24_AUDIT",JSON.stringify({event:"sensitive_data_write",scope,account_id:a.id}));
  return {status:"ok",id,updated_at:data.updated_at,unchanged:data.unchanged===true,...(data.merged===true?{merged:true}:{})};
}

// V2 is roster-only; permission checks are live on every chunk and final commit.
const rosterBatchId=(id:unknown)=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const rosterVersion=(v:unknown)=>typeof v==="string"&&v.length<=60&&Number.isFinite(Date.parse(v));
function rosterDeltaStatus(data:Record<string,unknown>|null){
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자가 먼저 수정했습니다. 다시 불러온 뒤 저장하세요.");
  if(data?.status==="incomplete")throw new ApiError(409,"분할 자료가 누락되었거나 만료되었습니다. 기존 자료는 변경되지 않았습니다.");
  if(data?.status==="not_found")throw new ApiError(404,"저장할 연명부가 없습니다.");
  if(data?.status!=="ok")throw new ApiError(400,"연명부 변경분 검증에 실패했습니다.");
  return data;
}
async function rosterDeltaPart(a:Account,input:Record<string,unknown>,req:Request){
  if(!canWrite(a,"roster"))throw new ApiError(403,"연명부 수정 권한이 없습니다.");
  const index=input.part_index,total=input.part_count;
  if(!rosterBatchId(input.batch_id)||!rosterVersion(input.expected_updated_at)||
    typeof index!=="number"||!Number.isInteger(index)||typeof total!=="number"||!Number.isInteger(total)||
    total<1||total>64||index<0||index>=total||!Array.isArray(input.ops)||input.ops.length<1||input.ops.length>2000)
    throw new ApiError(400,"연명부 분할 자료 형식 오류");
  const {data,error}=await db.rpc("she_v24_roster_stage_v2",{p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),
    p_batch:input.batch_id,p_expected:input.expected_updated_at,p_index:index,p_total:total,p_ops:input.ops});
  if(error)throw new ApiError(503,"연명부 분할 자료 저장 실패");
  return rosterDeltaStatus(data);
}
async function rosterDeltaAbort(a:Account,input:Record<string,unknown>,req:Request){
  if(!canWrite(a,"roster"))throw new ApiError(403,"연명부 수정 권한이 없습니다.");
  if(!rosterBatchId(input.batch_id))throw new ApiError(400,"연명부 분할 번호 오류");
  const {data,error}=await db.rpc("she_v24_roster_abort_v2",{p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),p_batch:input.batch_id});
  if(error)throw new ApiError(503,"연명부 임시 자료 정리 실패");
  return rosterDeltaStatus(data);
}
// Saves of the single roster row queue on its row lock. A save that waited past the database
// statement/lock timeout (or lost a deadlock/serialization check) was rolled back in full, so the same
// request is sent again after a short randomized pause. A stale base is then merged onto the latest
// roster by the merge overload (merge:true) or answered as a conflict, exactly as on a first attempt.
// Any other error, including a lost connection where the outcome is unknown, is never retried.
const ROSTER_RETRY_CODES=new Set(["57014","55P03","40P01","40001"]);
const ROSTER_RETRY_DELAYS=[400,800,1600];
const ROSTER_RETRY_BUDGET_MS=30000;
async function rosterCommitWithRetry(args:Record<string,unknown>,name="she_v24_roster_commit_v2"){
  const started=Date.now();
  for(let attempt=0;;attempt++){
    const {data,error}=await db.rpc(name,args);
    const code=String((error as {code?:unknown}|null)?.code??"");
    if(!error||!ROSTER_RETRY_CODES.has(code)||attempt>=ROSTER_RETRY_DELAYS.length||Date.now()-started>ROSTER_RETRY_BUDGET_MS)return {data,error};
    console.info("SHE_V24_ROSTER_RETRY",JSON.stringify({attempt:attempt+1,code}));
    await new Promise(resolve=>setTimeout(resolve,Math.round(ROSTER_RETRY_DELAYS[attempt]*(0.5+Math.random()))));
  }
}
async function rosterDeltaCommit(a:Account,input:Record<string,unknown>,req:Request){
  if(!canWrite(a,"roster"))throw new ApiError(403,"연명부 수정 권한이 없습니다.");
  const count=input.item_count,batch=input.batch_id;
  if(input.id!=="main_v1_roster_master"||!rosterVersion(input.expected_updated_at)||
    !Array.isArray(input.documents)||input.documents.length>2000||!Array.isArray(input.users)||input.users.length>2000||
    typeof count!=="number"||!Number.isInteger(count)||count<0||count>20000||
    (Object.hasOwn(input,"order")&&(!Array.isArray(input.order)||input.order.length!==count))||
    (batch===undefined?(!Array.isArray(input.ops)||input.ops.length>40000):(!rosterBatchId(batch)||Object.hasOwn(input,"ops")))||
    (input.merge!==undefined&&typeof input.merge!=="boolean"))
    throw new ApiError(400,"연명부 변경분 형식 오류");
  // Opt-in item merge: only an explicit merge:true selects the 10-argument overload.
  // Without it the original 9-argument call is sent unchanged.
  const args={p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),
    p_expected:input.expected_updated_at,p_documents:input.documents,p_users:input.users,p_ops:input.ops??null,p_order:input.order??null,
    p_count:count,p_batch:batch??null,...(input.merge===true?{p_merge:true}:{})};
  const {data,error}=await rosterCommitWithRetry(args);
  if(error)throw new ApiError(503,"연명부 변경분 저장 실패");
  const result=rosterDeltaStatus(data);
  if(result.unchanged!==true)console.info("SHE_V24_AUDIT",JSON.stringify({event:"sensitive_data_write",scope:"roster",account_id:a.id}));
  return result;
}

// Split roster reads: one screenful, the rows of a selection, or the rows that match an uploaded sheet.
// Only accounts that may read the full roster; education-only accounts keep their own redacted reads.
function requireFullRoster(a:Account){
  if(!canRead(a,"roster")||(a.role!=="super_admin"&&a.permissions?.roster!==true))throw new ApiError(403,"연명부 조회 권한이 없습니다.");
}
const listOf=(v:unknown,max:number,len=100)=>v===undefined||(Array.isArray(v)&&v.length<=max&&v.every(x=>typeof x==="string"&&x.length<=len));
async function rosterQuery(a:Account,input:Record<string,unknown>){
  requireFullRoster(a);
  const q=input.q as Record<string,unknown>;
  if(!q||typeof q!=="object"||Array.isArray(q)||typeof q.today!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(q.today)||
    ["search","company","job","process","batch","resign","due","sort","dir","quick","view","facets_for","if_updated_at"].some(k=>q[k]!==undefined&&(typeof q[k]!=="string"||(q[k] as string).length>400))||
    ["offset","limit"].some(k=>q[k]!==undefined&&(!Number.isInteger(q[k])||(q[k] as number)<0||(q[k] as number)>1000000))||
    (q.hours!==undefined&&(typeof q.hours!=="number"||!Number.isFinite(q.hours)))||(q.if_updated_at!==undefined&&!rosterVersion(q.if_updated_at))||
    !listOf(q.edu,20)||!listOf(q.deleted,50000)||!listOf(q.selected,50000)||!listOf(q.health_uids,50000)||
    (q.edits!==undefined&&(!Array.isArray(q.edits)||q.edits.length>2000||q.edits.some(e=>!e||typeof e!=="object"||typeof (e as Record<string,unknown>).uid!=="string"))))
    throw new ApiError(400,"연명부 조회 조건 형식 오류");
  const {data,error}=await db.rpc("she_v24_roster_query",{p:q});
  if(error)throw new ApiError(503,"연명부 조회 실패");
  if(data?.status==="not_found")throw new ApiError(404,"해당 업무 데이터가 없습니다.");
  if(data?.status!=="ok"&&data?.status!=="unchanged")throw new ApiError(400,"연명부 조회 조건 형식 오류");
  if(Array.isArray(data.rows)&&data.rows.length)await observeRead(a.id,"roster",data.rows.length);
  return data;
}
async function rosterRows(a:Account,input:Record<string,unknown>){
  requireFullRoster(a);
  if(!listOf(input.uids,2000)||(input.after!==undefined&&!Number.isInteger(input.after))||(input.limit!==undefined&&!Number.isInteger(input.limit)))throw new ApiError(400,"연명부 조회 조건 형식 오류");
  const {data,error}=await db.rpc("she_v24_roster_rows",{p:{uids:input.uids,after:input.after,limit:input.limit}});
  if(error||data?.status!=="ok"||!Array.isArray(data.items))throw new ApiError(503,"연명부 조회 실패");
  await observeRead(a.id,"roster",data.items.length);
  return data;
}
async function rosterMatch(a:Account,input:Record<string,unknown>){
  requireFullRoster(a);
  if(!listOf(input.number_keys,2000,300)||!listOf(input.person_keys,2000,300))throw new ApiError(400,"연명부 조회 조건 형식 오류");
  const {data,error}=await db.rpc("she_v24_roster_match",{p:{number_keys:input.number_keys,person_keys:input.person_keys,duplicates:input.duplicates===true}});
  if(error||data?.status!=="ok"||!Array.isArray(data.rows))throw new ApiError(503,"연명부 조회 실패");
  if(data.rows.length)await observeRead(a.id,"roster",data.rows.length);
  return data;
}
// Saves of changed workers only. Each row carries the version it was read at; the database checks every one.
function rosterRowsStatus(data:Record<string,unknown>|null){
  if(data?.status==="conflict")throw new ApiError(409,"다른 사용자가 먼저 수정했습니다. 다시 불러온 뒤 저장하세요.");
  if(data?.status==="bad_row")throw new ApiError(400,`${data.no}번째 행${data.reason}`);
  if(data?.status==="limit")throw new ApiError(400,`연명부 저장 한도 ${data.limit}명을 넘습니다. 기존 자료는 변경되지 않았습니다.`);
  return rosterDeltaStatus(data);
}
async function rosterStageRows(a:Account,input:Record<string,unknown>,req:Request){
  if(!canWrite(a,"roster"))throw new ApiError(403,"연명부 수정 권한이 없습니다.");
  const index=input.part_index,total=input.part_count;
  if(!rosterBatchId(input.batch_id)||typeof index!=="number"||!Number.isInteger(index)||typeof total!=="number"||!Number.isInteger(total)||
    total<1||total>64||index<0||index>=total||!Array.isArray(input.ops)||input.ops.length<1||input.ops.length>2000)throw new ApiError(400,"연명부 분할 자료 형식 오류");
  const {data,error}=await db.rpc("she_v24_roster_stage_rows",{p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),
    p_batch:input.batch_id,p_index:index,p_total:total,p_ops:input.ops});
  if(error)throw new ApiError(503,"연명부 분할 자료 저장 실패");
  return rosterRowsStatus(data);
}
async function rosterCommitRows(a:Account,input:Record<string,unknown>,req:Request){
  if(!canWrite(a,"roster"))throw new ApiError(403,"연명부 수정 권한이 없습니다.");
  const batch=input.batch_id,meta=input.meta as Record<string,unknown>;
  if(!meta||typeof meta!=="object"||Array.isArray(meta)||(batch===undefined?(!Array.isArray(input.ops)||input.ops.length<1):(!rosterBatchId(batch)||Object.hasOwn(input,"ops"))))
    throw new ApiError(400,"연명부 변경분 형식 오류");
  const {data,error}=await rosterCommitWithRetry({p_actor:a.id,p_session:await hashToken((req.headers.get("Authorization")||"").slice(7)),
    p_batch:batch??null,p_ops:input.ops??null,p_meta:meta},"she_v24_roster_commit_rows");
  if(error)throw new ApiError(503,"연명부 변경분 저장 실패");
  const result=rosterRowsStatus(data);
  if(result.unchanged!==true)console.info("SHE_V24_AUDIT",JSON.stringify({event:"sensitive_data_write",scope:"roster",account_id:a.id}));
  return result;
}

// One consolidated invalidation per committed action, not per record or upload part.
// No worker identities, values, or medical information in Realtime payloads.
async function notifyCommitted(areas:string[],result:Record<string,unknown>){
  if(!result||result.unchanged===true||!areas.length||result.status==="already_completed")return result;
  // These wrappers run only after the existing mutation handler has validated success.
  // Education completion and health workflows return domain statuses rather than "ok".
  const dispatch=async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),1600);
  try{
    const {data,error}=await db.rpc("she_v24_sync_targets",{p_areas:areas,p_account:null}).abortSignal(controller.signal);
    if(error||!Array.isArray(data))return result;
    const messages=data.filter(t=>typeof t.topic==="string"&&/^ehs-session-v1:[a-f0-9]{64}:(safety|roster|education|health_followup)$/.test(t.topic)&&Array.isArray(t.keys)&&t.keys.length)
      .map(t=>({topic:t.topic,event:"data_committed",payload:{keys:t.keys},private:true}));
    for(let i=0;i<messages.length;i+=100){
      const response=await fetch(URL+"/realtime/v1/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json",apikey:SECRET,Authorization:"Bearer "+SECRET},body:JSON.stringify({messages:messages.slice(i,i+100)}),signal:controller.signal});
      if(!response.ok)break;
    }
  }catch{/* No notification error may change the successful save result. */}
  finally{clearTimeout(timer);}
  };
  const task=dispatch();
  // Supabase's runtime keeps the best-effort notification task alive after the
  // authoritative save response. A notification failure must not block saving.
  const runtime=(globalThis as unknown as {EdgeRuntime?:{waitUntil:(p:Promise<unknown>)=>void}}).EdgeRuntime;
  try{if(typeof runtime?.waitUntil==="function"){runtime.waitUntil(task);return result;}}catch{}
  await task;
  return result;
}

Deno.serve(async (req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{
    status:req.headers.get("Origin")===ORIGIN?204:403,headers:headers(req)});
  if(req.method!=="POST")return send(req,405,{error:"POST 요청만 허용됩니다."});
  const origin=req.headers.get("Origin");
  if(origin && origin!==ORIGIN)return send(req,403,{error:"허용되지 않은 출처입니다."});
  try {
    const lengthHeader=req.headers.get("Content-Length");
    if(lengthHeader && /^\d+$/.test(lengthHeader) && Number(lengthHeader)>MAX_BODY_BYTES)
      throw new ApiError(413,"요청 크기를 초과했습니다.");
    // Validate the session BEFORE parsing potentially large workbook-save JSON.
    // Authorized requests retain the original 1.5 MB body allowance.
    // Reject impossible empty requests before database access.
    if(req.body===null){
      if(!/^Bearer ([A-Za-z0-9_-]{43})$/.test(req.headers.get("Authorization")||""))
        throw new ApiError(401,"로그인이 필요합니다.");
      throw new ApiError(400,"JSON 형식 오류");
    }
    const a=await authenticate(req);
    const raw=await readBounded(req,MAX_BODY_BYTES);
    let input:Record<string,unknown>;
    try {input=JSON.parse(raw);} catch{throw new ApiError(400,"JSON 형식 오류");}
    if (!input || typeof input!=="object" || Array.isArray(input))
      throw new ApiError(400,"요청 형식 오류");
    switch(input.action){
      case "store_list":return send(req,200,await listRows(a));
      case "store_get":return send(req,200,await getRow(a,input,false));
      case "store_get_batch":return send(req,200,await getBatch(a,input));
      case "store_counts":return send(req,200,await getRow(a,input,true));
      case "store_put":return send(req,200,await notifyCommitted(scopeOf(String(input.id))==="roster"?["roster"]:scopeOf(String(input.id))==="education"?["education"]:["health"],await putRow(a,input)));
      case "roster_delta_part":return send(req,200,await rosterDeltaPart(a,input,req));
      case "roster_delta_abort":return send(req,200,await rosterDeltaAbort(a,input,req));
      case "roster_delta_commit":return send(req,200,await notifyCommitted(["roster"],await rosterDeltaCommit(a,input,req)));
      case "roster_query":return send(req,200,await rosterQuery(a,input));
      case "roster_rows":return send(req,200,await rosterRows(a,input));
      case "roster_match":return send(req,200,await rosterMatch(a,input));
      case "roster_stage_rows":return send(req,200,await rosterStageRows(a,input,req));
      case "roster_commit_rows":return send(req,200,await notifyCommitted(["roster"],await rosterCommitRows(a,input,req)));
      case "store_patch":return send(req,200,await notifyCommitted(input.id==="main_v1_roster_master"?["roster"]:["education"],await patchRow(a,input)));
      case "store_put_batch":return send(req,200,await notifyCommitted(["safety"],await putSafetyBatch(a,input)));
      case "safety_import_part":return send(req,200,await safetyImportPart(a,input));
      case "safety_import_commit":return send(req,200,await notifyCommitted(["safety"],await safetyImportCommit(a,input)));
      case "safety_snapshot_commit":return send(req,200,await notifyCommitted(["safety"],await safetySnapshotCommit(a,input)));
      case "safety_document_delete":return send(req,200,await notifyCommitted(["safety"],await safetyDeleteDocument(a,input)));
      case "store_education_roster":return send(req,200,await educationRoster(a,input));
      case "education_people":return send(req,200,await educationPeople(a,input));
      case "education_schedule":return send(req,200,await educationSchedule(a,input));
      case "education_commit_events":return send(req,200,await notifyCommitted(["education"],await educationCommitEvents(a,input)));
      case "store_confirm_education":return send(req,200,await notifyCommitted(["roster","education"],await confirmEducation(a,input)));
      case "onepage_get":return send(req,200,await onepageGet(a));
      case "onepage_put":return send(req,200,await onepagePut(a,input));
      case "onepage_photo_list":return send(req,200,await onepagePhotoList(a));
      case "onepage_photo_get":return send(req,200,await onepagePhotoGet(a,input));
      case "onepage_photo_put":return send(req,200,await onepagePhotoPut(a,input));
      case "onepage_photo_delete":return send(req,200,await onepagePhotoDelete(a,input));
      default:throw new ApiError(400,"지원하지 않는 요청입니다.");
    }
  }catch(error){
    if (error instanceof ApiError)return send(req,error.status,{error:error.message});
    console.error("V24 store internal failure",error instanceof Error ? error.name:"unknown");
    return send(req,500,{error:"업무 데이터 서버 오류"});
  }
});

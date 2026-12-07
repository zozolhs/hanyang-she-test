/* Adapter for verified messages only. No Kakao network connection or production storage.
 * Sender identity, channel membership and durable replay protection must be established
 * by the server before this adapter is called. Never trust claims in message text. */
import {parseMessage,enroll,identify} from "./core.mjs";
import {parseRosterText,parseRosterMatrix,applyRosterRequest} from "./roster-request.mjs";
import {parseEmploymentText,parseEmploymentMatrix,applyEmployment} from "./employment.mjs";
const compact=x=>String(x??"").normalize("NFC").replace(/\s/g,"");
const fail=(code,message)=>({ok:false,code,message});
export function dispatchVerifiedRequest(state,envelope,context){
 const {now,uidFactory,verifiedCompany,authorizedRoom,authorizedSender,adminApproved=false}=context||{};
 if(!authorizedRoom||!authorizedSender||!verifiedCompany)return fail("auth","지정 채팅방·업체 담당자 검증 필요");
 if(!state.approvedCompanies.some(c=>compact(c)===compact(verifiedCompany)))return fail("company","미승인 업체");
 if(!envelope||typeof envelope.messageId!=="string"||!envelope.messageId||envelope.messageId.length>128)return fail("id","원본 메시지 식별번호 필요");
 if(state.receipts.includes(envelope.messageId))return fail("repeat","이미 처리한 메시지");
 const opts={now,uidFactory,messageId:envelope.messageId,verifiedCompany,adminApproved,identify};
 if(envelope.kind==="matrix"){
  if(!Array.isArray(envelope.matrix)||!Array.isArray(envelope.matrix[0]))return fail("matrix","추출 데이터 확인 필요");
  const cols=envelope.matrix[0].map(compact);
  const lifecycle=cols.some(x=>/^(퇴사일자?|퇴직일자|재입사(?:일자?)?)$/.test(x));
  return lifecycle?applyEmployment(state,parseEmploymentMatrix(envelope.matrix,now),opts):applyRosterRequest(state,parseRosterMatrix(envelope.matrix,now),opts);
 }
 if(envelope.kind!=="text"||typeof envelope.text!=="string"||envelope.text.length>16000)return fail("format","지원하지 않는 메시지");
 const lines=envelope.text.replace(/\r/g,"").trim().split("\n"),header=lines[0].replace(/^□\s*/,"").replace(/^@한양EHS\s*/,"").trim();
 const normalized=[header,...lines.slice(1).map(x=>x.replace(/^\s*[•·]\s*/,""))].join("\n");
 if(/^(?:근로자 )?(?:퇴사(?:자)?|재입사) (?:등록 )?신청/.test(header))return applyEmployment(state,parseEmploymentText(normalized,now),opts);
 if(/^(?:근로자 |신규 )?연명부 (?:신규 )?(?:등록 )?신청/.test(header))return applyRosterRequest(state,parseRosterText(normalized,now),opts);
 const req=parseMessage(normalized,now);
 if(!req.ok)return fail("unclassified","자동 처리 대상 신청이 아님 또는 형식 확인 필요");
 if(compact(req.company)!==compact(verifiedCompany))return fail("company","신청 업체와 검증된 발신 업체 불일치");
 return enroll(state,req,opts);
}

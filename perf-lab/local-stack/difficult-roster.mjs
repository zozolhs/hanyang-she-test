// Difficult roster data shared by the rule comparisons: odd spaces, full-width text, broken dates, missing and null fields.
export function difficultRoster(seed){
const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},pick=a=>a[Math.floor(rnd()*a.length)];
const dates=['2026-12-27','2026-12-28','2026-10-27','2026-10-28','2026-11-03','2026-11-04','2026-11-27','2026-11-26','2026-12-31','2026-10-31','2024-02-29','2026-02-30','2026-13-01','0050-01-01','2026-1-5','','2025-08-31','2026-12-01','2026-10-26','2027-01-15'];
const hrs=['8h','4h','8 h','8H','0h','2.5h','10h','7.9h','16h','','h','8hh','8h!','08h','8.0h'];
const eduVal=()=>{const r=rnd();if(r<.3)return '';if(r<.75)return pick(dates)+' '+pick(hrs);if(r<.8)return pick(hrs)+' ('+pick(dates)+')';if(r<.84)return '이수'+pick(dates)+' '+pick(hrs);if(r<.87)return ' '+pick(dates)+'\u00a0'+pick(hrs)+' ';if(r<.9)return pick(dates)+'  '+pick(hrs);if(r<.93)return 'x'+pick(dates)+'_ 8h';if(r<.96)return pick(dates);return pick(hrs);};
const jobs=['배관공','용접공',' 용 접공','용접공\u200b','ＷＥＬＤＥＲ','관리감독자(협력사)','관리감독자（협력사）','공사관리자(협력사)','공사관리자 (협력사)','신호수','','밀폐작업감시자'];
const comps=['한양건설',' 한양건설','㈜대림','(주)대림','ABC Eng','abc eng','ＡＢＣ Eng','','  ','삼원 전기','한빛도장'];
const names=['김민준','이서연','김민준','박 지호','Kim','KIM','İbrahim','ß','ﬁn','홍\u3000길동','','\t'];
const nos=()=>pick(['','12345678','1234-5678',' 0001 ','ab-1','AB1','１２３',String(Math.floor(rnd()*300)).padStart(8,'0'),String(Math.floor(rnd()*99999999))]);
const phones=['01012345678','010-1234-5678','010-12345678','01012345678 ','02-123-4567','','0161234567','016-1234-5678','010 1234 5678','１２３'];
const item=i=>{const o={uid:'u'+i+'-'+Math.floor(rnd()*1e9).toString(36)};
 for(const k of ['workerNo','name','birth','gender','blood','educationType','process','company','job','educationBatch','educationStartDate','samsungStartDate','phone','phoneModel','eduCommonSupervisor','eduCommonOther','edu13ho','edu38ho','eduMsds','edu4ho','edu35ho','edu2ho','eduCrane','eduClosed','eduRegular','rehireDate','resignDate','experienceUnder1','qualificationStatus','notes','employeeId','eduCommon']){
  if(rnd()<.03)continue;let v;
  if(k.startsWith('edu')&&!['educationType','educationBatch','educationStartDate','eduRegular'].includes(k))v=eduVal();
  else v={workerNo:nos,name:()=>pick(names),birth:()=>pick(['900101','19900101','1990-01-01','','90.1.1','900102','19900102']),gender:()=>pick(['남','여','']),blood:()=>pick(['A+','B+','']),educationType:()=>pick(['입문','수료','보수','']),process:()=>pick(['배관','전기','','배관 ']),company:()=>pick(comps),job:()=>pick(jobs),
   educationBatch:()=>pick(['','8차','8','12차','8 차수','８차','0차','abc','9차수','10000','3차 ','3\u00a0차']),educationStartDate:()=>pick(dates),samsungStartDate:()=>pick(['','',' ',...dates]),phone:()=>pick(phones),phoneModel:()=>pick(['갤럭시','아이폰','']),
   eduRegular:()=>pick(dates),rehireDate:()=>rnd()<.6?'':pick(dates),resignDate:()=>rnd()<.6?'':pick([...dates,'퇴사','2026-05-01','2026-06-01 ']),experienceUnder1:()=>pick(['','Y']),qualificationStatus:()=>pick(['','용접기능사']),notes:()=>pick(['','a\\_%b','비고 100%','"따옴표"',"'"]),employeeId:()=>pick(['','E1'])}[k]();
  if(rnd()<.01)v=null;else if(rnd()<.01&&k==='birth')v=900101;o[k]=v;}
 if(rnd()<.05)o.employmentHistory=[{next:{},type:'rehire',previous:{}}];return o;};
const terms=['','','','김','김민준','KIM','kim','010-1234','01012345678','2026','용접','abc','ａｂｃ','%','_','\\','8h','ß','ss','fin','i̇','한양 ',' 전기','900101','"',"'",'zzz없음','차','19900101'];
return {rnd,pick,item,dates,hrs,jobs,comps,names,nos,phones,terms};
}

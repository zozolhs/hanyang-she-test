/* Word forms generated locally; only the exact blank original is shared via the private gateway. */
(()=>{
"use strict";
const SHA="95d329e4e5f26692989de7c6636c8b2ebe04e04542d5da7797a30ab4683984cc",DB="ehs-blank-word-template-v1",KEY="special-attendance-261014";
const enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
const bytes=v=>v instanceof Uint8Array?v:new Uint8Array(v);
const view=v=>new DataView(v.buffer,v.byteOffset,v.byteLength);
const u16=(v,i)=>view(v).getUint16(i,true),u32=(v,i)=>view(v).getUint32(i,true);
function put16(v,i,n){view(v).setUint16(i,n,true);}
function put32(v,i,n){view(v).setUint32(i,n,true);}
function crc32(v){let c=0xffffffff;for(const b of v){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
async function hash(v){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",v))].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function verify(v){if(v.length!==34984||await hash(v)!==SHA)throw Error("등록된 특별교육 원본 양식과 동일한 Word 파일만 사용할 수 있습니다.");return v;}
function zipEntries(raw){
 const b=bytes(raw);let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(b,i)===0x06054b50&&i+22+u16(b,i+20)===b.length){end=i;break;}
 if(end<0||u16(b,end+4)||u16(b,end+6))throw Error("Word ZIP 형식 오류");
 const count=u16(b,end+10),out=[];let pos=u32(b,end+16);
 if(count<1||count>200||pos>end)throw Error("Word ZIP 범위 오류");
 for(let i=0;i<count;i++){
  if(pos+46>end||u32(b,pos)!==0x02014b50)throw Error("Word ZIP 목록 오류");
  const flags=u16(b,pos+8),method=u16(b,pos+10),crc=u32(b,pos+16),size=u32(b,pos+20),plain=u32(b,pos+24),nl=u16(b,pos+28),xl=u16(b,pos+30),cl=u16(b,pos+32),loc=u32(b,pos+42);
  if(flags&1||![0,8].includes(method)||loc+30>b.length||u32(b,loc)!==0x04034b50)throw Error("Word ZIP 항목 오류");
  const name=b.slice(pos+46,pos+46+nl),start=loc+30+u16(b,loc+26)+u16(b,loc+28);
  if(start+size>b.length||pos+46+nl+xl+cl>end||plain>20000000)throw Error("Word ZIP 크기 오류");
  out.push({name,method,crc,plain,data:b.slice(start,start+size),time:u16(b,pos+12),date:u16(b,pos+14)});
  pos+=46+nl+xl+cl;
 }
 if(new Set(out.map(x=>dec.decode(x.name))).size!==out.length)throw Error("Word ZIP 중복 항목");
 return out;
}
async function unzipEntry(e){
 if(e.method===0)return e.data;
 if(typeof DecompressionStream!=="function")throw Error("최신 Chrome 또는 Edge에서 다운로드하세요.");
 const b=new Uint8Array(await new Response(new Blob([e.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
 if(b.length!==e.plain||crc32(b)!==e.crc)throw Error("Word 원본 손상");
 return b;
}
function stored(name,data){data=bytes(data);return {name:enc.encode(name),method:0,crc:crc32(data),plain:data.length,data,time:0,date:33};}
function zipWrite(entries){
 const local=[],central=[];let off=0,centralSize=0;
 for(const e of entries){
  const h=new Uint8Array(30+e.name.length),c=new Uint8Array(46+e.name.length);
  put32(h,0,0x04034b50);put16(h,4,20);put16(h,6,0x800);put16(h,8,e.method);put16(h,10,e.time);put16(h,12,e.date);put32(h,14,e.crc);put32(h,18,e.data.length);put32(h,22,e.plain);put16(h,26,e.name.length);h.set(e.name,30);
  put32(c,0,0x02014b50);put16(c,4,20);put16(c,6,20);put16(c,8,0x800);put16(c,10,e.method);put16(c,12,e.time);put16(c,14,e.date);put32(c,16,e.crc);put32(c,20,e.data.length);put32(c,24,e.plain);put16(c,28,e.name.length);put32(c,42,off);c.set(e.name,46);
  local.push(h,e.data);central.push(c);off+=h.length+e.data.length;centralSize+=c.length;
 }
 const end=new Uint8Array(22);put32(end,0,0x06054b50);put16(end,8,entries.length);put16(end,10,entries.length);put32(end,12,centralSize);put32(end,16,off);
 return new Blob([...local,...central,end]);
}
const xmlEscape=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
function attendanceDate(value){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value??""));
 if(!m)throw Error("교육일자 확인이 필요합니다.");
 const y=Number(m[1]),mon=Number(m[2]),day=Number(m[3]);
 const leap=y%4===0&&(y%100!==0||y%400===0);
 if(y<1||mon<1||mon>12||day<1||day>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][mon-1])throw Error("교육일자 확인이 필요합니다.");
 return {iso:m[0],display:m.slice(1).join(". ")};
}
function attendanceFileBase(event){
 const date=attendanceDate(event?.date).iso;
 const batch=String(event?.educationBatch??"").normalize("NFKC").trim().match(/^([1-9]\d{0,3})\s*차?$/);
 const label=batch?batch[1]+"차":"";
 let title=String(event?.title??"").replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").trim();
 if(label&&title.startsWith(label)&&(title.length===label.length||/^[\s_·-]/.test(title.slice(label.length))))title=title.slice(label.length).replace(/^[\s_·-]+/,"");
 title=Array.from(title||"특별교육").slice(0,100).join("");
 return [date,label,title,"수강확인서"].filter(Boolean).join("_");
}
function fillXml(xml,rows,dateText=""){
 if(rows.length>50)throw Error("양식당 50명까지 입력할 수 있습니다.");
 const rowPattern=/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
 let index=0,slots=0,dateSlots=0;
 const result=xml.replace(rowPattern,row=>{
  const i=index++,n=i>=4&&i<=28?i-4:i>=33&&i<=57?i-8:-1;
  if((i===2||i===31)&&dateText){
   let col=0,label=false,filled=false;
   const result=row.replace(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g,cell=>{
    const j=col++;
    if(j===1){label=Array.from(cell.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g),m=>m[1]).join("").trim()==="일시";return cell;}
    if(j!==2)return cell;
    if(!label||/<w:r(?:\s|>)/.test(cell)||!cell.includes("</w:p>")||!/<w:jc w:val="center"\/>/.test(cell)||!/<w:vAlign w:val="center"\/>/.test(cell))throw Error("원본 일시 입력란 검증 실패");
    const props=cell.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
    if(!props)throw Error("원본 일시 글꼴 검증 실패");
    filled=true;
    return cell.replace("</w:p>",()=>"<w:r>"+props[0]+'<w:t xml:space="preserve">'+xmlEscape(dateText)+"</w:t></w:r></w:p>");
   });
   if(!filled||col!==3)throw Error("원본 일시 입력란 검증 실패");
   dateSlots++;return result;
  }
  if(n<0)return row;
  slots++;
  let cellIndex=0;
  return row.replace(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g,cell=>{
   const j=cellIndex++;
   // Word splits a visible number across runs (original page 1: 24, 25).
   if(j===0){
    const number=Array.from(cell.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g),m=>m[1]).join("").trim();
    if(number!==String(n%25+1))throw Error("원본 양식 번호 검증 실패");
   }
   if(j!==1&&j!==2)return cell;
   if(/<w:r(?:\s|>)/.test(cell)||!cell.includes("</w:p>"))throw Error("원본 입력란 검증 실패");
   const value=rows[n]?.[j===1?"name":"birth"]??"";
   if(!value)return cell;
   if(/[\x00-\x1f\x7f]/.test(value)||Array.from(value).length>24)throw Error("성명 또는 생년월일 길이 확인이 필요합니다.");
   // All target cells have vertical centering in the exact original template.
   // Three original paragraphs lack explicit horizontal centering; normalize
   // only the populated name/birth cells, preserving all other properties.
   if(!/<w:tcPr>[\s\S]*?<w:vAlign w:val="center"\/>[\s\S]*?<\/w:tcPr>/.test(cell))throw Error("원본 세로 정렬 확인 실패");
   if(!/<w:pPr>[\s\S]*?<\/w:pPr>/.test(cell))throw Error("원본 문단 정보 확인 실패");
   cell=cell.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/,p=>{
    if(/<w:jc\b[^>]*\/>/.test(p))return p.replace(/<w:jc\b[^>]*\/>/,'<w:jc w:val="center"/>');
    return p.replace("<w:rPr>",'<w:jc w:val="center"/><w:rPr>');
   });
   // The original blank cells use mixed 11/12pt sizes and some only szCs.
   // Word sizes are half-points: set both normal and complex-script runs to 10pt.
   // Leave the source paragraph mark, font family, color and cell layout intact.
   const props=cell.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
   if(!props)throw Error("원본 글꼴 정보 확인 실패");
   const runProps=props[0].replace(/<w:sz(?:Cs)?\b[^>]*\/>/g,"")
     .replace("</w:rPr>",'<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>');
   return cell.replace("</w:p>",()=>"<w:r>"+runProps+'<w:t xml:space="preserve">'+xmlEscape(value)+"</w:t></w:r></w:p>");
  });
 });
 if(index!==58||slots!==50||(dateText&&dateSlots!==2))throw Error("원본 2페이지 50칸 구조 확인 실패");
 return result;
}
async function make(template,rows,dateText=""){
 const entries=zipEntries(template),doc=entries.find(e=>dec.decode(e.name)==="word/document.xml");
 if(!doc)throw Error("Word 문서 본문이 없습니다.");
 const xml=dec.decode(await unzipEntry(doc)),updated=enc.encode(fillXml(xml,rows,dateText));
 return zipWrite(entries.map(e=>e===doc?{...e,method:0,crc:crc32(updated),plain:updated.length,data:updated}:e));
}
async function build(template,rows,event){
 await verify(template);
 const dateText=attendanceDate(event?.date).display,base=attendanceFileBase(event);
 if(!rows.length)throw Error("다운로드할 수강자가 없습니다.");
 if(rows.length>10000)throw Error("명단이 너무 큽니다.");
 if(rows.length<=50)return {blob:await make(template,rows,dateText),name:base+".docx",type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"};
 const parts=[];
 for(let i=0;i<rows.length;i+=50){const b=await make(template,rows.slice(i,i+50),dateText);parts.push(stored(base+"_"+String(i/50+1).padStart(2,"0")+".docx",new Uint8Array(await b.arrayBuffer())));}
 return {blob:zipWrite(parts),name:base+".zip",type:"application/zip"};
}
function dbOpen(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore("templates");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error("양식 저장소 사용 불가"));});}
async function cacheGet(){let db;try{db=await dbOpen();return await new Promise((resolve,reject)=>{const r=db.transaction("templates","readonly").objectStore("templates").get(KEY);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}catch{return null;}finally{db?.close();}}
async function cachePut(v){let db;try{db=await dbOpen();await new Promise((resolve,reject)=>{const tx=db.transaction("templates","readwrite");tx.objectStore("templates").put(v,KEY);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});return true;}catch{return false;}finally{db?.close();}}
async function getTemplate(){const c=await cacheGet();if(!c)return null;try{return await verify(bytes(c));}catch{return null;}}
async function saveTemplate(file){const v=await verify(new Uint8Array(await file.arrayBuffer()));return {template:v,persisted:await cachePut(v)};}
// Shared private original: seed the server from the already-verified local blank
// template on the first request. No worker data is ever included in this request.
const TEMPLATE_URL="https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-special-form";
let sharedTemplate=null,sharedPending=null;
async function requestSharedTemplate(local){
 const token=sessionStorage.getItem("she_v24_opaque_session_test");
 if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error("로그인이 필요합니다.");
 const payload=local?{template:btoa(String.fromCharCode(...local))}:{};
 const response=await fetch(TEMPLATE_URL,{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},body:JSON.stringify(payload)});
 let data;try{data=await response.json();}catch{throw Error("원본 양식 서버 연결 실패");}
 if(!response.ok)throw Error(data.error||"공용 양식 조회 실패");
 if(data.template==null)return null;
 if(typeof data.template!=="string"||data.template.length!==46648)throw Error("공용 원본 양식 검증 실패");
 return verify(Uint8Array.from(atob(data.template),c=>c.charCodeAt(0)));
}
async function getSharedTemplate(file=null){
 if(sharedTemplate&&!file)return sharedTemplate;
 if(sharedPending&&!file)return sharedPending;
 const work=(async()=>{
  const local=file?(await saveTemplate(file)).template:await getTemplate();
  const server=await requestSharedTemplate(local);
  if(server){sharedTemplate=server;return server;}
  return null;
 })();
 sharedPending=work;
 try{return await work;}finally{if(sharedPending===work)sharedPending=null;}
}
window.SHEAttendanceWord=Object.freeze({getTemplate,saveTemplate,build,getSharedTemplate});
})();

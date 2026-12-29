/* 구글 드라이브 백업 파일을 열고 확인하는 부분. 설정 화면(drive-backup.js)과 복원 도구(scripts/restore-drive-backup.mjs)가 함께 쓴다. */
(function(root){"use strict";
 const utf8=new TextEncoder(),text=new TextDecoder();
 const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
 const base64=b=>{let s="";for(const x of new Uint8Array(b))s+=String.fromCharCode(x);return btoa(s);};
 const unzipStream=async(b,kind)=>new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream(kind))).arrayBuffer());
 async function createKeys(){
  const k=await crypto.subtle.generateKey({name:"RSA-OAEP",modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["encrypt","decrypt"]);
  return {publicKey:base64(await crypto.subtle.exportKey("spki",k.publicKey)),privateKey:base64(await crypto.subtle.exportKey("pkcs8",k.privateKey))};
 }
 /** 복구 열쇠 파일: 사람이 읽는 설명과 열쇠. 설명을 고쳐도 열쇠 부분만 그대로면 열린다. */
 function keyFile(privateKey,day){
  return ["한양 EHS 백업 복구 열쇠 ("+day+")","","이 파일이 있어야 구글 드라이브에 저장된 EHS 백업을 열 수 있습니다.","잃어버리면 누구도 백업을 열 수 없습니다. PC와 USB 등 두 곳 이상에 보관하세요.","백업과 같은 드라이브에만 두지 말고, 다른 사람에게 보내지 마세요.","","-----BEGIN PRIVATE KEY-----",...privateKey.match(/.{1,64}/g),"-----END PRIVATE KEY-----",""].join("\r\n");
 }
 async function readKey(file){
  const m=/-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(file);
  if(!m)throw Error("복구 열쇠 파일이 아닙니다.");
  try{return await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(m[1].replace(/\s/g,"")),c=>c.charCodeAt(0)),{name:"RSA-OAEP",hash:"SHA-256"},false,["decrypt"]);}
  catch{throw Error("복구 열쇠 파일이 손상되었습니다.");}
 }
 async function open(data,key,label){
  const b=new Uint8Array(data);
  if(text.decode(b.subarray(0,6))!=="EHSB1\n")throw Error("EHS 백업 파일이 아닙니다.");
  const n=b[6]*256+b[7];let raw;
  try{raw=await crypto.subtle.decrypt({name:"RSA-OAEP"},key,b.subarray(8,8+n));}catch{throw Error("이 백업과 맞는 복구 열쇠가 아닙니다.");}
  const aes=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
  try{return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:b.subarray(8+n,20+n),additionalData:utf8.encode(label)},aes,b.subarray(20+n)));}
  catch{throw Error("백업 파일이 손상되었습니다.");}
 }
 /** 압축 파일의 목차를 읽어 {이름: 내용}으로 푼다. */
 async function unzip(data){
  const b=new Uint8Array(data),v=new DataView(b.buffer,b.byteOffset,b.byteLength),out=new Map();
  let e=b.length-22;while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error("백업 압축 파일이 아니거나 받다가 끊겼습니다.");
  let p=v.getUint32(e+16,true);
  for(let i=v.getUint16(e+10,true);i>0;i--){
   if(v.getUint32(p,true)!==0x02014b50)throw Error("압축 파일이 손상되었습니다.");
   const method=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),at=v.getUint32(p+42,true);
   const start=at+30+v.getUint16(at+26,true)+v.getUint16(at+28,true),body=b.subarray(start,start+size);
   out.set(text.decode(b.subarray(p+46,p+46+nl)),method===8?await unzipStream(body,"deflate-raw"):body);
   p+=46+nl+v.getUint16(p+30,true)+v.getUint16(p+32,true);
  }
  return out;
 }
 /**
  * 하루치 백업(압축 파일 1개 이상)을 열어 모든 조각의 지문과 표별 행 수를 확인한다.
  * onPart(글)를 주면 조각마다 불러 준다(복원 도구용). 하나라도 다르면 오류를 낸다.
  */
 async function verify(zips,key,onPart){
  const parts=new Map();
  for(const z of zips)for(const [name,body] of await unzip(z)){const m=/^part-(\d+)\.ehsb$/.exec(name);if(m)parts.set(Number(m[1]),body);}
  if(!parts.has(0))throw Error("백업 목록이 들어 있지 않습니다. 같은 시각의 압축 파일을 모두 선택하세요.");
  // 목록(0번)에 적힌 실행 번호로 나머지 조각이 같은 백업의 것인지 확인한다.
  const m=JSON.parse(text.decode(await unzipStream(await open(parts.get(0),key,"manifest"),"gzip"))),count={};
  for(let i=1;i<=m.parts;i++){
   if(!parts.has(i))throw Error("백업 조각 "+m.parts+"개 중 "+i+"번이 없습니다. 같은 시각의 압축 파일을 모두 선택하세요.");
   const plain=await unzipStream(await open(parts.get(i),key,m.run+"/"+i),"gzip");
   if(hex(await crypto.subtle.digest("SHA-256",plain))!==m.sha256[i-1])throw Error("백업 조각 "+i+"번의 내용이 저장할 때와 다릅니다.");
   const s=text.decode(plain);
   for(const line of s.split("\n")){const t=/^\{"t":"([^"]+)"/.exec(line)?.[1];count[t]=(count[t]||0)+1;}
   if(onPart)await onPart(s);
  }
  for(const t of new Set([...Object.keys(m.tables),...Object.keys(count)]))if(m.tables[t]!==count[t])throw Error(t+" 행 수가 다릅니다.");
  return m;
 }
 root.EHSDriveBackup=Object.freeze({createKeys,keyFile,readKey,open,unzip,verify});
})(globalThis);

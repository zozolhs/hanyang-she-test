// Dedicated blank-template gateway; same opaque-session validation as the existing EHS gateway.
import { createClient } from "npm:@supabase/supabase-js@2";
const origin=Deno.env.get("SHE_V24_ALLOWED_ORIGIN")||"https://zozolhs.github.io";
const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if(!url||!secret)throw Error("Missing server credentials");
const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const max=48000;
function send(req:Request,status:number,body:unknown=null){
 const h:Record<string,string>={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'","Vary":"Origin","Access-Control-Allow-Headers":"authorization,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
 if(req.headers.get("Origin")===origin)h["Access-Control-Allow-Origin"]=origin;
 if(status===204)h["Access-Control-Max-Age"]="7200";
 return new Response(status===204?null:JSON.stringify(body),{status,headers:h});
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return send(req,req.headers.get("Origin")===origin?204:403);
 if(req.method!=="POST")return send(req,405,{error:"POST 요청만 허용됩니다."});
 if(req.headers.get("Origin")!==origin)return send(req,403,{error:"허용되지 않은 출처입니다."});
 const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("Authorization")||"");
 if(!token)return send(req,401,{error:"로그인이 필요합니다."});
 if(/Android|iPhone|iPad|iPod|Mobile|Tablet|Windows Phone/i.test(req.headers.get("User-Agent")||""))return send(req,403,{error:"PC에서 다운로드하세요."});
 if(Number(req.headers.get("Content-Length")||0)>max)return send(req,413,{error:"양식 크기 초과"});
 try{
  const reader=req.body?.getReader();if(!reader)return send(req,400,{error:"요청 형식 오류"});
  const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();return send(req,413,{error:"양식 크기 초과"});}chunks.push(value);}
  const body=new Uint8Array(size);let off=0;for(const chunk of chunks){body.set(chunk,off);off+=chunk.length;}
  let input;try{input=JSON.parse(new TextDecoder().decode(body));}catch{return send(req,400,{error:"요청 형식 오류"});}
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>k!=="template")||(input.template!=null&&typeof input.template!=="string"))return send(req,400,{error:"요청 형식 오류"});
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token[1]))),b=>b.toString(16).padStart(2,"0")).join("");
  const {data,error}=await db.rpc("she_v24_special_form_v1",{p_hash:digest,p_template:input.template??null});
  if(error||!data)return send(req,503,{error:"원본 양식 조회 실패"});
  if(data.code!==200)return send(req,[400,401,403,503].includes(data.code)?data.code:503,{error:data.code===400?"원본 양식 검증 실패":data.code===401?"세션 만료":data.code===403?"교육 및 연명부 권한 필요":"서버 점검 중"});
  return send(req,200,{template:data.template??null});
 }catch{return send(req,503,{error:"원본 양식 서버 연결 실패"});}
});

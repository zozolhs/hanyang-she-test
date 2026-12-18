// HANYANG SHE V24 TEST — isolated education/health extension gateway.
// Every operation checks a freshly resolved opaque V24 session and an exact record scope.
// Server-only Supabase service credential. Never expose it to the browser.
// All existing V23 RLS policies remain intact and are not bypassed by browser clients.
import {
  ORIGIN, URL, SECRET, db, enc, type Account, ApiError, headers, trafficWindow, trafficAccounts, trafficRotate, trafficWarn, trafficObserveStatus, trafficObserveAccount, send, hashToken, invalidHashes, knownInvalid, rememberInvalid, readWindows, observeRead, readBounded, authenticate, setTrafficService
} from "../_shared/gateway.ts";
setTrafficService("national_law");
const MAX_BODY_BYTES = 64_000;
const EDIT_SCOPES = ["safety","roster","education","health"] as const;
type Scope = "safety" | "roster" | "education" | "health" | "users_admin";





const list=(v:any):any[]=>v==null?[]:Array.isArray(v)?v:[v];
const str=(v:any):string=>typeof v==="string"||typeof v==="number"?String(v):Array.isArray(v)?v.map(str).join("\n"):"";
function parseSearch(raw:any){
 const root=raw?.LawSearch;if(!root||!/^\d+$/.test(str(root.totalCnt)))throw new ApiError(502,"법령 검색 응답 형식 오류");
 const rows=list(root.law).map(x=>({mst:str(x.법령일련번호),id:str(x.법령ID),name:str(x.법령명한글||x.법령명_한글),effective:str(x.시행일자),promulgated:str(x.공포일자),kind:str(x.법령구분명),agency:str(x.소관부처명),status:str(x.현행연혁코드)})).filter(x=>/^\d{1,12}$/.test(x.mst)&&x.name);
 return {total:Number(root.totalCnt),rows};
}
function collectContent(x:any,depth=0):string[]{
 if(depth>12||x==null)return [];if(Array.isArray(x))return x.flatMap(v=>collectContent(v,depth+1));if(typeof x!=="object")return [];
 let out:string[]=[];for(const [k,v] of Object.entries(x)){
 if(["조문내용","항내용","호내용","목내용","부칙내용","별표내용"].includes(k)){const t=str(v);if(t)out.push(t);}
 else if(["조문단위","항","호","목","부칙단위","별표단위"].includes(k))out.push(...collectContent(v,depth+1));
 }return out;
}
function parseDetail(raw:any){
 const r=raw?.법령,b=r?.기본정보;if(!r||!b)throw new ApiError(502,"법령 본문 응답 형식 오류");
 const name=str(b.법령명_한글||b.법령명한글);
 const articles=list(r.조문?.조문단위).map(a=>({number:str(a.조문번호),branch:str(a.조문가지번호),title:str(a.조문제목),effective:str(a.조문시행일자),text:collectContent(a).join("\n") })).filter(a=>a.text);
 if(!name||!articles.length)throw new ApiError(502,"법령 조문을 확인할 수 없습니다.");
 return {name,effective:str(b.시행일자),promulgated:str(b.공포일자),articles,appendices:collectContent(r.부칙).join("\n")};
}
const memo=new Map<string,{until:number,data:any,bytes:number}>();let memoBytes=0;const requests=new Map<string,{until:number,count:number}>();
function limit(id:string){const now=Date.now();let r=requests.get(id);if(!r||r.until<=now){if(requests.size>=256&&!requests.has(id))requests.delete(requests.keys().next().value!);r={until:now+60000,count:0};requests.set(id,r);}if(++r.count>30)throw new ApiError(429,"조회가 많습니다. 잠시 후 다시 검색하세요.");}
async function lookup(action:string,x:any){
 const oc=Deno.env.get("LAW_API_OC");if(!oc)throw new ApiError(503,"국가법령정보 API 인증값 등록이 필요합니다.");
 const search=action==="search",u=new globalThis.URL("https://www.law.go.kr/DRF/"+(search?"lawSearch.do":"lawService.do"));
 u.searchParams.set("OC",oc);u.searchParams.set("target","law");u.searchParams.set("type","JSON");
 let key:string;
 if(search){const q=typeof x.query==="string"?x.query.trim():"",page=Number(x.page||1),scope=x.scope==="body"?"2":"1";if(!q||q.length>100||!Number.isInteger(page)||page<1||page>100)throw new ApiError(400,"검색 조건을 확인하세요.");u.searchParams.set("query",q);u.searchParams.set("search",scope);u.searchParams.set("display","20");u.searchParams.set("page",String(page));key=JSON.stringify([action,q,page,scope]);}
 else {const mst=typeof x.mst==="string"?x.mst:"";if(!/^\d{1,12}$/.test(mst))throw new ApiError(400,"법령 번호 오류");u.searchParams.set("MST",mst);key=JSON.stringify([action,mst]);}
 const old=memo.get(key);if(old&&old.until>Date.now())return old.data;if(old){memo.delete(key);memoBytes-=old.bytes;}
 let res:Response;try{res=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});}catch{throw new ApiError(502,"국가법령정보센터 연결 실패");}
 if(!res.ok)throw new ApiError(502,"국가법령정보센터 응답 오류");
 let raw:any;try{raw=JSON.parse(await readBounded(res as unknown as Request,8*1024*1024));}catch{throw new ApiError(502,"법령 응답을 읽을 수 없습니다. API 인증 상태를 확인하세요.");}
 const data={...(search?parseSearch(raw):parseDetail(raw)),fetchedAt:new Date().toISOString()};
 const bytes=enc.encode(JSON.stringify(data)).length;
 if(bytes<=2*1024*1024){while(memo.size>=32||memoBytes+bytes>8*1024*1024){const k=memo.keys().next().value;if(k===undefined)break;memoBytes-=memo.get(k)!.bytes;memo.delete(k);}memo.set(key,{until:Date.now()+300000,data,bytes});memoBytes+=bytes;}
 return data;
}
Deno.serve(async(req:Request)=>{
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return send(req,403,{error:"접속 제한"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return send(req,405,{error:"요청 방식 오류"});
 try{const a=await authenticate(req);if(a.status!=="approved")throw new ApiError(403,"승인 계정만 이용할 수 있습니다.");
 let x:any;try{x=JSON.parse(await readBounded(req,4096));}catch{throw new ApiError(400,"요청 형식 오류");}
 if(!x||!["search","detail"].includes(x.action))throw new ApiError(400,"지원하지 않는 요청");
 limit(a.id);const data=await lookup(x.action,x);return send(req,200,data);
 }catch(e){if(e instanceof ApiError)return send(req,e.status,{error:e.message});return send(req,500,{error:"법령 조회 실패"});}
});

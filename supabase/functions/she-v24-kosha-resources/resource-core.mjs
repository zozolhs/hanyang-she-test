const BASE = 'https://apis.data.go.kr/B552468/';
const MAX_RESPONSE = 2 * 1024 * 1024;
const PAGE_SIZE = 10;
export const SECTIONS = Object.freeze([
  'getChemProduct','getChemHazard','getChemComposition','getChemFirstAid',
  'getChemFireFighting','getChemRelease','getChemHandlingStg','getChemExposure',
  'getChemProperty','getChemStability','getChemToxicology','getChemEcology',
  'getChemDisposal','getChemTransport','getChemRegulation','getChemOther',
]);
const CATEGORIES = new Set(['0','1','2','3','4','5','6','7','8','9','11']);
const LAW_NAMES = new Set(['산업안전보건법','산업안전보건법 시행령','산업안전보건법 시행규칙','산업안전보건기준에 관한 규칙','중대재해 처벌 등에 관한 법률','중대재해 처벌 등에 관한 법률 시행령']);
const enc = new TextEncoder();
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
function text(v) { return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; }
function array(v) { return v == null || v === '' ? [] : Array.isArray(v) ? v : [v]; }
function record(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function plain(v) { return text(v).replace(/<br\s*\/?\s*>/gi,'\n').replace(/<\/?(?:p|div|li|ul|ol|span|strong|b|em|i|table|tr|td|th|font|a|h[1-6])\b[^>]*>/gi,' ').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').trim(); }
function fields(v, depth=0, prefix='') {
  if (depth>8 || v==null) return [];
  if (typeof v==='string' || typeof v==='number' || typeof v==='boolean') return [{key:prefix||'정보',value:typeof v==='boolean'?String(v):plain(v)}];
  if (Array.isArray(v)) return v.flatMap((e,i)=>fields(e,depth+1,prefix+(v.length===1?'':` [${i+1}]`)));
  if (record(v)) return Object.entries(v).filter(([k])=>! /^(?:servicekey|apikey|authorization|oc|token|secret)$/i.test(k)).flatMap(([k,e])=>fields(e,depth+1,prefix?`${prefix} / ${k}`:k));
  return [];
}
async function readBounded(source, limit) {
  if (!source.body) return '';
  const reader=source.body.getReader(), decoder=new TextDecoder(); let size=0,out='';
  try { while(true) { const {done,value}=await reader.read(); if(done) break; size+=value.byteLength;
    if(size>limit) { await reader.cancel().catch(()=>{}); throw new ApiError(413,'요청 또는 응답 크기 제한을 초과했습니다.'); }
    out+=decoder.decode(value,{stream:true}); } return out+decoder.decode();
  } finally {reader.releaseLock();}
}
function upstreamError(code) {
  if (['20','30','31','32','33'].includes(code)) return new ApiError(503,'공공데이터포털의 해당 서비스 이용 승인 또는 인증키 등록 상태를 확인해 주세요.');
  if (['22','23'].includes(code)) return new ApiError(429,'공공 API 호출 한도에 도달했습니다. 잠시 후 다시 조회해 주세요.');
  return new ApiError(502,'공공데이터 응답 오류입니다. 공식 원문 사이트를 확인해 주세요.');
}
export function parsePublic(raw, detail=false) {
  const res=raw?.response??raw;
  if (!record(res)) throw new ApiError(502,'공공 API 응답 형식을 확인할 수 없습니다.');
  const header=res.header??raw?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (!record(header)) throw new ApiError(502,'공공 API 인증 및 응답 형식을 확인해 주세요.');
  const code=text(header.resultCode??header.returnReasonCode);
  if (!['00','0000','0'].includes(code)) throw upstreamError(code);
  const body=res.body;
  if (!record(body)) throw new ApiError(502,'공공 API 응답 본문을 확인할 수 없습니다.');
  const totalText=text(body.totalCount??body.totalCnt);
  const total=/^\d+$/.test(totalText)?Number(totalText):null;
  let items;
  if (Array.isArray(body.items)) items=body.items;
  else if (record(body.items) && Object.hasOwn(body.items,'item')) items=array(body.items.item);
  else if (record(body.items) && Object.keys(body.items).length) items=detail?[body.items]:null;
  else if (Object.hasOwn(body,'item')) items=array(body.item);
  else if (total===0 || body.items==='' || body.items===null || (record(body.items)&&Object.keys(body.items).length===0)) items=[];
  else if (detail) { const direct=Object.fromEntries(Object.entries(body).filter(([k])=>!['totalCount','totalCnt','pageNo','numOfRows'].includes(k)));items=Object.keys(direct).length?[direct]:[]; }
  else throw new ApiError(502,'목록 응답 구조를 확인할 수 없습니다.');
  if(!Array.isArray(items)||items.some(x=>!record(x)))throw new ApiError(502,'목록 응답의 항목 형식을 확인할 수 없습니다.');
  if(!detail&&total===null&&items.length>PAGE_SIZE)throw new ApiError(502,'목록 페이지 응답이 예상 범위를 초과했습니다.');
  return {total, items};
}
function dateValue(s) { if(!/^\d{8}$/.test(s))return false;const d=new Date(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}T00:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10).replaceAll('-','')===s; }
export function prepare(payload) {
  if (!record(payload)) throw new ApiError(400,'요청 형식 오류');
  const action=payload.action;
  if (action==='law_changes') {
    const law=text(payload.law),from=text(payload.from),to=text(payload.to),page=Number(payload.page??1);
    const d=s=>Date.parse(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}T00:00:00Z`);
    if(!LAW_NAMES.has(law)||!dateValue(from)||!dateValue(to)||d(to)<d(from)||d(to)-d(from)>31*86400000||!Number.isInteger(page)||page<1||page>100)throw new ApiError(400,'법령과 31일 이내의 조회 기간을 확인해 주세요.');
    return {action,law,from,to,page};
  }
  if (action==='msds_detail') {
    const cas=text(payload.cas).trim(),section=Number(payload.section);
    if(!/^\d{2,7}-\d{2}-\d$/.test(cas)||!Number.isInteger(section)||section<1||section>16)throw new ApiError(400,'CAS 번호 또는 상세 항목이 올바르지 않습니다.');
    return {action,cas,section,path:'msdsopen_chemDtl/'+SECTIONS[section-1],params:{type:'JSON',casNo:cas}};
  }
  const query=text(payload.query).trim(),page=Number(payload.page??1);
  if(!query||query.length>100||!Number.isInteger(page)||page<1||page>100)throw new ApiError(400,'검색어와 페이지를 확인해 주세요.');
  if(action==='smart_search') {
    const category=text(payload.category??'0');if(!CATEGORIES.has(category))throw new ApiError(400,'검색 분류가 올바르지 않습니다.');
    return {action,query,page,category,path:'srch/smartSearch',params:{searchValue:query,category,pageNo:String(page),numOfRows:String(PAGE_SIZE)}};
  }
  if(action==='msds_list') {
    const mode=text(payload.mode??'name');if(!['name','cas'].includes(mode)||(mode==='cas'&&!/^\d{2,7}-\d{2}-\d$/.test(query)))throw new ApiError(400,'화학물질 검색 조건을 확인해 주세요.');
    return {action,query,page,mode,path:'msdsopen_chemList/getChemList',params:{type:'JSON',pageNo:String(page),numOfRows:String(PAGE_SIZE),[mode==='cas'?'casNo':'chemSbstnNm']:query}};
  }
  throw new ApiError(400,'지원하지 않는 요청입니다.');
}
function safeLink(v) { try{const u=new URL(text(v));if(u.protocol==='https:'&&!u.username&&!u.password&& ![...u.searchParams.keys()].some(k=>/^(?:servicekey|apikey|authorization|oc|token|secret)$/i.test(k))&&['kosha.or.kr','law.go.kr','data.go.kr'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))return u.href;}catch{}return ''; }
function normalize(parsed, req) {
  const {items,total}=parsed;
  if(req.action==='smart_search')return {total,rows:items.map(item=>({title:plain(item.title??item.subject??item.name??item.lawNm),content:plain(item.content??item.contents??item.description??item.cn),link:safeLink(item.link??item.url??item.href),fields:fields(item)}))};
  if(req.action==='msds_list')return {total,rows:items.map(item=>({name:plain(item.chemSbstnNm??item.chemNm??item.chemName),cas:text(item.casNo??item.CAS_NO),un:text(item.unNo),ke:text(item.keNo),en:text(item.eunNo??item.enNo),revised:text(item.revisionDt??item.revDt??item.amndDt),fields:fields(item)}))};
  return {rows:items.map(item=>({fields:fields(item)}))};
}
export function createHandler({authenticate,origin,getKey,getLawKey,fetcher=fetch,now=Date.now}) {
  const cache=new Map(), inFlight=new Map(), windows=new Map();let cacheBytes=0, globalStart=0,globalCount=0;
  function headers(req) {return {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Vary':'Origin',...(req.headers.get('Origin')===origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Max-Age':'7200'}:{})};}
  const send=(req,status,data)=>new Response(JSON.stringify(data),{status,headers:headers(req)});
  function rate(id) {const t=now();if(!windows.has(id)&&windows.size>=256)windows.delete(windows.keys().next().value);let w=windows.get(id);if(!w||t-w.start>=60000||t<w.start)windows.set(id,w={start:t,count:0});if(++w.count>30)throw new ApiError(429,'조회 요청이 많습니다. 잠시 후 다시 시도해 주세요.');}
  async function upstream(u) {const t=now();if(t-globalStart>=60000||t<globalStart){globalStart=t;globalCount=0;}if(++globalCount>90)throw new ApiError(429,'서버 조회량이 많습니다. 잠시 후 다시 시도해 주세요.');let response;try{response=await fetcher(u,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}});}catch{throw new ApiError(502,'외부 정보 서비스 연결에 실패했습니다.');}if(!response.ok)throw upstreamError(response.status===429?'22':response.status===401||response.status===403?'20':'01');let raw;try{raw=JSON.parse(await readBounded(response,MAX_RESPONSE));}catch{throw new ApiError(502,'외부 데이터 응답을 읽을 수 없습니다. 인증 상태를 확인하세요.');}return raw;}
  async function lawChanges(r) {
    const key=getLawKey?.();if(!key)throw new ApiError(503,'국가법령정보 API 인증 상태를 확인해 주세요.');
    const base='https://www.law.go.kr/DRF/lawSearch.do';
    const u=new URL(base);u.searchParams.set('OC',key);u.searchParams.set('target','law');u.searchParams.set('type','JSON');u.searchParams.set('query',r.law);u.searchParams.set('display','30');u.searchParams.set('search','1');
    const a=await upstream(u),rs=array(a?.LawSearch?.law),law=rs.find(x=>text(x.법령명한글??x.법령명_한글)===r.law&&/^\d{1,12}$/.test(text(x.법령ID)));
    if(!law)throw new ApiError(502,'공식 법령 ID를 확인할 수 없습니다.');
    const v=new URL(base);for(const [k,val] of Object.entries({OC:key,target:'lsJoHstInf',type:'JSON',ID:text(law.법령ID),fromRegDt:r.from,toRegDt:r.to,page:String(r.page)}))v.searchParams.set(k,val);
    const b=await upstream(v),root=b?.LawSearch??Object.values(b).find(x=>record(x)&&Object.hasOwn(x,'totalCnt'));
    if(!record(root)||!/^\d+$/.test(text(root.totalCnt)))throw new ApiError(502,'법령 개정이력 응답 형식이 확인되지 않습니다.');
    const total=Number(root.totalCnt),rows=array(root.law);if(total>0&&!rows.length)throw new ApiError(502,'개정이력 목록을 확인할 수 없습니다.');
    return {total,rows:rows.map(x=>({title:plain(x.법령명한글??r.law),fields:fields(x)}))};
  }
  async function lookup(r) {
    const k=JSON.stringify(r),old=cache.get(k),t=now();if(old&&old.until>t)return old.value;if(old){cache.delete(k);cacheBytes-=old.bytes;}if(inFlight.has(k))return inFlight.get(k);if(inFlight.size>=12)throw new ApiError(429,'현재 조회가 많습니다. 잠시 후 다시 시도해 주세요.');
    const job=(async()=>{let data;if(r.action==='law_changes')data=await lawChanges(r);else{const key=getKey();if(!key)throw new ApiError(503,'KOSHA API 인증값 등록이 필요합니다.');const u=new URL(BASE+r.path);u.searchParams.set('serviceKey',key);for(const [k,v] of Object.entries(r.params))u.searchParams.set(k,v);data=normalize(parsePublic(await upstream(u),r.action==='msds_detail'),r);}
      const scrub=(v,secrets)=>typeof v==='string'?secrets.reduce((a,k)=>a.split(k).join('[인증정보 제거]'),v):Array.isArray(v)?v.map(x=>scrub(x,secrets)):record(v)?Object.fromEntries(Object.entries(v).map(([k,x])=>[scrub(k,secrets),scrub(x,secrets)])):v;
      data=scrub(data,[getKey(),getLawKey?.()].filter(k=>typeof k==='string'&&k.length>=8));
      const value={...data,source:r.action==='law_changes'?'법제처 국가법령정보센터':'한국산업안전보건공단 · 공공데이터포털',fetchedAt:new Date(now()).toISOString(),pageSize:r.action==='law_changes'?(data.rows.length||PAGE_SIZE):PAGE_SIZE};const bytes=enc.encode(JSON.stringify(value)).length;
      if(bytes>MAX_RESPONSE)throw new ApiError(502,'응답 크기가 너무 큽니다. 공식 원문을 확인해 주세요.');
      while(cache.size>=48||cacheBytes+bytes>4*1024*1024){const first=cache.keys().next().value;if(first===undefined)break;cacheBytes-=cache.get(first).bytes;cache.delete(first);}
      cache.set(k,{value,bytes,until:now()+(r.action.startsWith('msds')?1800000:300000)});cacheBytes+=bytes;return value;})();inFlight.set(k,job);try{return await job;}finally{inFlight.delete(k);}
  }
  return async req=>{
    const requestOrigin=req.headers.get('Origin');if(requestOrigin&&requestOrigin!==origin)return send(req,403,{error:'접속 제한'});if(req.method==='OPTIONS')return new Response(null,{status:204,headers:headers(req)});if(req.method!=='POST')return send(req,405,{error:'요청 방식 오류'});
    try{const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get('Authorization')??'');if(!token)throw new ApiError(401,'로그인이 필요합니다.');let a;try{a=await authenticate(token[1]);}catch{throw new ApiError(503,'세션 검증에 실패했습니다.');}if(a?.code===401)throw new ApiError(401,'로그인 세션이 만료되었습니다.');if(a?.code===403||a?.account?.status&&a.account.status!=='approved')throw new ApiError(403,'승인된 계정만 이용할 수 있습니다.');if(a?.code!==200||a?.account?.status!=='approved'||!a.account.id)throw new ApiError(503,'계정을 확인할 수 없습니다.');rate(String(a.account.id));let payload;try{payload=JSON.parse(await readBounded(req,4096));}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,'요청 형식 오류');}return send(req,200,await lookup(prepare(payload)));}
    catch(e){return send(req,e instanceof ApiError?e.status:500,{error:e instanceof ApiError?e.message:'자료 조회에 실패했습니다.'});}
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,prepare,parsePublic,SECTIONS} from '../supabase/functions/she-v24-kosha-resources/resource-core.mjs';
const ORIGIN='https://zozolhs.github.io',token='A'.repeat(43),secret='TEST_SECRET_NOT_REAL';
const approved={code:200,account:{id:'test',status:'approved'}};
const envelope=(items,total=items.length)=>({response:{header:{resultCode:'00'},body:{items:{item:items},totalCount:total}}});
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const payload={action:'msds_list',query:'아세톤',mode:'name',page:1};
const handler=(opts={})=>createHandler({authenticate:async()=>approved,origin:ORIGIN,getKey:()=>secret,getLawKey:()=>secret,fetcher:async()=>json(envelope([{chemSbstnNm:'아세톤',casNo:'67-64-1'}])),...opts});
const call=(h,x=payload,headers={Origin:ORIGIN,Authorization:'Bearer '+token})=>h(new Request('https://example.com',{method:'POST',headers,body:JSON.stringify(x)}));
test('approved search passes exact query to allowlisted URL and normalizes result',async()=>{let u;const h=handler({fetcher:async x=>{u=x;return json(envelope([{chemSbstnNm:'아세톤',casNo:'67-64-1',serviceKey:secret,text:secret}]))}});const r=await call(h);assert.equal(r.status,200);const d=await r.json();assert.equal(d.rows[0].cas,'67-64-1');assert.equal(u.pathname,'/B552468/msdsopen_chemList/getChemList');assert.equal(u.searchParams.get('chemSbstnNm'),'아세톤');assert.ok(!JSON.stringify(d).includes(secret));});
test('smart search category and 16 detail paths exact',()=>{assert.equal(prepare({action:'smart_search',query:'사다리',category:'7',page:1}).params.category,'7');for(let i=1;i<=16;i++)assert.equal(prepare({action:'msds_detail',cas:'67-64-1',section:i}).path,'msdsopen_chemDtl/'+SECTIONS[i-1]);});
test('all 16 detail paths return fields, no preload',async()=>{const paths=[];const h=handler({fetcher:async x=>{paths.push(x.pathname);return json(envelope([{casNo:'67-64-1',prdctNm:'test',note:'<script>alert(1)</script>'}]))}});for(let i=1;i<=16;i++){const r=await call(h,{action:'msds_detail',cas:'67-64-1',section:i});assert.equal(r.status,200);assert.ok((await r.json()).rows[0].fields.length);}assert.equal(new Set(paths).size,16);});
test('missing, rejected and revoked authorization never reaches upstream',async()=>{let hits=0;const f=async()=>{hits++;return json(envelope([]))};assert.equal((await call(handler({fetcher:f}),payload,{})).status,401);assert.equal((await call(handler({authenticate:async()=>({code:403}),fetcher:f}))).status,403);assert.equal((await call(handler({authenticate:async()=>({code:200,account:{id:'x',status:'pending'}}),fetcher:f}))).status,403);assert.equal(hits,0);});
test('cache requires fresh authentication, deduplicates simultaneous requests',async()=>{let n=0,auth=0;const h=handler({authenticate:async()=>{auth++;return approved},fetcher:async()=>{n++;return json(envelope([]))}});const rs=await Promise.all([call(h),call(h),call(h)]);assert.deepEqual(rs.map(x=>x.status),[200,200,200]);assert.equal(n,1);assert.equal(auth,3);});
test('invalid action, CAS, page and cross-origin are rejected',async()=>{const h=handler();for(const bad of [{...payload,action:'url'},{...payload,query:'1',mode:'cas'},{...payload,page:101},{action:'msds_detail',cas:'67-64-1',section:17}])assert.equal((await call(h,bad)).status,400);assert.equal((await call(h,payload,{Origin:'https://example.com',Authorization:'Bearer '+token})).status,403);});
test('upstream errors and empty data safely distinguished',async()=>{assert.deepEqual(parsePublic(envelope([])),{total:0,items:[]});const h=handler({fetcher:async()=>json({response:{header:{resultCode:'30'},body:{}}})});assert.equal((await call(h)).status,503);assert.equal((await call(handler({fetcher:async()=>new Response('<xml/>')}))).status,502);});
test('rate limiting applies even on cache hits',async()=>{const h=handler();for(let i=0;i<30;i++)assert.equal((await call(h)).status,200);assert.equal((await call(h)).status,429);});
test('law revision lookup uses official ID and bounded dates',async()=>{const urls=[];const h=handler({fetcher:async u=>{urls.push(u);return urls.length===1?json({LawSearch:{law:[{법령명한글:'산업안전보건법',법령ID:'12345'}]}}):json({LawSearch:{totalCnt:'1',law:[{법령명한글:'산업안전보건법',조문정보:'제1조'}]}})}});const p={action:'law_changes',law:'산업안전보건법',from:'20261101',to:'20261130',page:1};assert.equal((await call(h,p)).status,200);assert.equal(urls[1].searchParams.get('ID'),'12345');assert.equal(urls[1].searchParams.get('target'),'lsJoHstInf');assert.equal((await call(h,{...p,from:'20260101'})).status,400);});
test('missing credential fails safely without external call',async()=>{const h=handler({getKey:()=>undefined,fetcher:async()=>{throw Error('not reached')}});assert.equal((await call(h)).status,503);});

// Calls the live server, so it runs only where the deployed state is checked (security-regression.yml on main).
test('deployed gateway rejects unauthenticated and cross-origin requests', {skip:process.env.EHS_LIVE_SMOKE!=='1'}, async()=>{
  const endpoint='https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-kosha-resources';
  const unauth=await fetch(endpoint,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  assert.equal(unauth.status,401);assert.equal((await unauth.json()).error,'로그인이 필요합니다.');
  const wrong=await fetch(endpoint,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  assert.equal(wrong.status,403);assert.equal((await wrong.json()).error,'접속 제한');
});

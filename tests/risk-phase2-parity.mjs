import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {reconstructPhase1} from './risk-phase2-reconstruct.mjs';
const read=p=>fs.readFileSync(p,'utf8');
const baseline=p=>execFileSync('git',['show','ade5ef406f05fca34ab1d854512fedd11ead2317:'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
const reconstructed=reconstructPhase1();
for(const [p,s] of Object.entries(reconstructed))assert.equal(s,baseline(p),p);
for(const p of ['risk-core.js','risk-excel.js','risk-excel-parser.js','risk-import.js','risk-search.js','risk-v24-ui.js'])new vm.Script(read(p),{filename:p});
const XLSX=createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json')('xlsx');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const oldCore=baseline('risk-core.js'),oldUi=baseline('risk-v24-ui.js');
const oldParser=part(oldCore,'    // [개선 1]','    async function handleExcelFileUpload(')+part(oldCore,'    // [핵심 해결 로직]','    function getCurrentMapperExtractedItems(');
const oldSearch="const safeStr=s=>String(s==null?'':s);\n"+part(oldUi,'  function numberFrom(','  function createRiskCard(')+part(oldUi,'  function riskResultIdentity(','  function fastRenderItemCards(')+"function select({riskItemsData,currentSearchQuery,safetyDetailQuery,currentCategory,selectedDocumentId,currentItemSortField,currentItemSortOrder}){"+part(oldUi,'    const all = Array.isArray(riskItemsData)',"    const countEl = $('sheSafetyDetailCount');")+"return {query,detailQuery,list,duplicatesHidden,primaryMatchCount};}";
const ctx=(parser,search,old)=>{const c=vm.createContext({XLSX,window:{},document:{getElementById:()=>({checked:true})}});vm.runInContext(parser+'\n'+search+(old?'\nwindow.EHSRiskSearch={select};':''),c);return c;};
const a=ctx(oldParser,oldSearch,true),b=ctx(read('risk-excel.js')+'\n'+read('risk-excel-parser.js'),read('risk-search.js'),false);
const aoa=[['순서','작업명','기인물','위험요인','위험성감소대책','잔여위험성','조치자','확인자'],[1,'배관 설치','배관','낙하','안전고리를 체결하고 작업한다','★','조치1','확인1'],[2,'','','','안전고리를 체결하고 작업한다','★','조치2','확인2'],['순서','작업명','기인물','위험요인','위험성감소대책','잔여위험성','조치자','확인자'],[3,'덕트 설치','덕트','충돌','작업 구획을 설정한다','★','조치3','확인3']];
const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!merges']=[{s:{r:1,c:1},e:{r:2,c:1}},{s:{r:1,c:2},e:{r:2,c:2}},{s:{r:1,c:3},e:{r:2,c:3}}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'검증');const bytes=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});const sheet=XLSX.read(bytes,{type:'buffer'}).Sheets['검증'];
function extract(c){const rows=c.extract2DRowsWithUnmergedCells(sheet);const meta={evalType:'최초 평가',areaTag:'QA',fileName:'qa.xlsx',revNo:'Rev.1',revDate:'2026-12-10'};return JSON.parse(JSON.stringify(c.extractItemsFromSheet2D(rows,'검증',0,{taskCol:1,causeCol:2,hazardCol:3,measureCol:4},meta)));}
const aa=extract(a),bb=extract(b);assert.deepEqual(bb,aa);assert.equal(bb.length,3);assert.deepEqual(bb.map(x=>x.sourceSerialNo),[1,2,3]);assert.equal(bb[0].excelSourceParts?.actionBy,'조치1');assert.equal(bb[2].excelSourceParts?.checkedBy,'확인3');
const items=Array.from({length:12000},(_,i)=>({...bb[i%3],id:'id-'+i,docId:'doc-'+(i%7),docName:'문서 '+i%7,rowNo:(i+1)+'행',sourceSerialNo:i+1}));items.push({...items[0],id:'dup'});
for(const category of ['전체','최초 평가','정기 평가'])for(const q of ['','배관','덕트','없는검색'])for(const detail of ['','조치1','낙하','12'])for(const sort of ['itemNo','rowNo','taskTitle'])for(const order of ['asc','desc'])for(const doc of ['ALL_SEARCH','doc-1']){
 const arg={riskItemsData:items,currentSearchQuery:q,safetyDetailQuery:detail,currentCategory:category,selectedDocumentId:doc,currentItemSortField:sort,currentItemSortOrder:order};const x=a.window.EHSRiskSearch.select(arg),y=b.window.EHSRiskSearch.select(arg);
 assert.deepEqual(JSON.stringify(y),JSON.stringify(x));
}
assert.equal(items.length,12001);console.log('RISK_PHASE2_PARITY exact reconstruction, actual XLSX merged cells, serials, source roles and 576 search/filter/sort scenarios on 12001 records PASS');

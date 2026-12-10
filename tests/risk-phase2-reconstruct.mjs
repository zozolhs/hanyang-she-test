import assert from 'node:assert/strict';
import fs from 'node:fs';
const c={"markerVars":"    // Excel mapper state: risk-import.js\n","markerUpload":"    // File import and export: risk-import.js / risk-excel.js\n\n","markerParser":"    // Excel parsing helpers: risk-excel.js\n\n","markerExtract":"    // Sheet extraction: risk-excel.js\n\n","helperReplacement":"  const {numberFrom,fieldsOf,select:selectRiskItems}=window.EHSRiskSearch;\n","identityReplacement":"  // Search result identity is owned by risk-search.js.\n","calcReplacement":"    const {query,detailQuery,list,duplicatesHidden,primaryMatchCount}=selectRiskItems({\n      riskItemsData,currentSearchQuery,safetyDetailQuery,currentCategory,selectedDocumentId,currentItemSortField,currentItemSortOrder\n    });\n","oldCore":"<script src=\"./risk-core.js?v=20261210-risk-split1\"></script>","newCore":"<script src=\"./risk-core.js?v=20261210-risk-split2\"></script>\n  <script src=\"./risk-excel.js?v=20261210-risk-split2\"></script>\n  <script src=\"./risk-import.js?v=20261210-risk-split2\"></script>","oldUi":"<script id=\"sheIndexMasterScript\" data-version=\"20261123-safety-search-fix1\" src=\"./risk-v24-ui.js?v=20261210-risk-split1\"></script>","newUi":"<script src=\"./risk-search.js?v=20261210-risk-split2\"></script>\n<script id=\"sheIndexMasterScript\" data-version=\"20261123-safety-search-fix1\" src=\"./risk-v24-ui.js?v=20261210-risk-split2\"></script>"};
import {readPhase2} from './risk-phase3-reconstruct.mjs';
const read=readPhase2;
function once(s,a,b){assert.equal(s.split(a).length,2,a.slice(0,100));return s.replace(a,()=>b);}
function part(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
export function reconstructPhase1(){
 const [parser,extract]=read('risk-excel.js').split('// EHS sheet extraction boundary\n');
 const [vars,imp]=read('risk-import.js').split('// EHS import workflow boundary\n');
 const upload=once(once(imp,c.markerParser,parser),c.markerExtract,extract);
 const core=once(once(read('risk-core.js'),c.markerVars,vars),c.markerUpload,upload);
 const search=read('risk-search.js');
 const helpers=part(search,'  function numberFrom(','  function riskResultIdentity(');
 const identity=part(search,'  function riskResultIdentity(','  function select(');
 const calc=part(search,'    const all = Array.isArray(riskItemsData)','    return {query,detailQuery,list,duplicatesHidden,primaryMatchCount};');
 const ui=once(once(once(read('risk-v24-ui.js'),c.helperReplacement,helpers),c.identityReplacement,identity),c.calcReplacement,calc);
 const html=once(once(read('risk.html'),c.newCore,c.oldCore),c.newUi,c.oldUi);
 return {'risk.html':html,'risk-core.js':core,'risk-v24-ui.js':ui};
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
const baseline=execFileSync('git',['show','1fbadab982ac6ed9ef8e0116bd1343a8c87ef292:risk.html'],{encoding:'utf8',maxBuffer:2*1024*1024});
import {reconstructPhase1} from './risk-phase2-reconstruct.mjs';
import {readPhase2} from './risk-phase3-reconstruct.mjs';
const phase1=reconstructPhase1();
const html=phase1['risk.html'];
const manifest=[
  {
    "path": "risk-core.js",
    "tag": "<script src=\"./risk-core.js?v=20261210-risk-split1\"></script>",
    "originalOpen": "<script>",
    "originalClose": "</script>"
  },
  {
    "path": "risk-server-compat.js",
    "tag": "<script src=\"./risk-server-compat.js?v=20261210-risk-split1\"></script>",
    "originalOpen": "<script>",
    "originalClose": "</script>"
  },
  {
    "path": "risk-v24-ui.js",
    "tag": "<script id=\"sheIndexMasterScript\" data-version=\"20261123-safety-search-fix1\" src=\"./risk-v24-ui.js?v=20261210-risk-split1\"></script>",
    "originalOpen": "<script id=\"sheIndexMasterScript\" data-version=\"20261123-safety-search-fix1\">",
    "originalClose": "</script>"
  },
  {
    "path": "risk-base.css",
    "tag": "<link rel=\"stylesheet\" href=\"./risk-base.css?v=20261210-risk-split1\">",
    "styles": [
      {
        "open": "<style>",
        "length": 683,
        "close": "</style>"
      },
      {
        "open": "<style id=\"sheUnifiedPortalStyles\">",
        "length": 7400,
        "close": "</style>"
      }
    ],
    "separators": [
      "\n"
    ]
  },
  {
    "path": "risk-admin.css",
    "tag": "<link rel=\"stylesheet\" href=\"./risk-admin.css?v=20261210-risk-split1\">",
    "styles": [
      {
        "open": "<style id=\"sheAdminMatrixStyles\">",
        "length": 9480,
        "close": "</style>"
      },
      {
        "open": "<style id=\"shePortalDesign20261130\">",
        "length": 5287,
        "close": "</style>"
      }
    ],
    "separators": [
      "\n"
    ]
  },
  {
    "path": "risk-responsive.css",
    "tag": "<link rel=\"stylesheet\" href=\"./risk-responsive.css?v=20261210-risk-split1\">",
    "styles": [
      {
        "open": "<style>",
        "length": 9556,
        "close": "</style>"
      }
    ],
    "separators": []
  }
];
let rebuilt=html;
let assetBytes=0;
for(const item of manifest){
 const code=phase1[item.path]??readPhase2(item.path);
 assetBytes+=Buffer.byteLength(code);
 assert.equal(rebuilt.split(item.tag).length,2,item.path);
 if(item.styles){
  let offset=0;const blocks=item.styles.map((s,i)=>{const part=code.slice(offset,offset+s.length);offset+=s.length;if(i<item.styles.length-1){assert.equal(code[offset],'\n');offset++;}return s.open+part+s.close;});
  assert.equal(offset,code.length);const old=blocks.map((b,i)=>b+(item.separators[i]||'')).join('');
  rebuilt=rebuilt.replace(item.tag,()=>old);
 }else{
  new vm.Script(code,{filename:item.path});
  rebuilt=rebuilt.replace(item.tag,()=>item.originalOpen+code+item.originalClose);
 }
}
assert.equal(rebuilt,baseline,'Full byte-for-byte reconstruction must equal pre-refactor HTML');
assert.ok(Buffer.byteLength(html)<Buffer.byteLength(baseline)*.25);
console.log('RISK_SPLIT_PARITY',JSON.stringify({before:Buffer.byteLength(baseline),after:Buffer.byteLength(html),assets:assetBytes,total:Buffer.byteLength(html)+assetBytes,linesBefore:baseline.split('\n').length,linesAfter:html.split('\n').length,exactReconstruction:true}));

import {expandCssBundles} from './css-bundle-source.mjs';
import {readPhase3,currentPptxSource} from './education-refactor-phase4-verify.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
// Expand only explicitly extracted local education assets, at their actual HTML positions.
// Existing source-contract tests inspect current code, never a frozen baseline.
export const educationManifest=[
  {
    "path": "education-dashboard-core.js",
    "tag": "<script src=\"./education-dashboard-core.js?v=20261210-edu-split1\"></script>",
    "open": "<script>",
    "close": "</script>"
  },
  {
    "path": "education-dashboard-base.css",
    "tag": "<link rel=\"stylesheet\" href=\"./education-dashboard-base.css?v=20261210-edu-split1\">",
    "open": "<style>",
    "close": "</style>"
  },
  {
    "path": "education-dashboard-header.css",
    "tag": "<link rel=\"stylesheet\" id=\"eduDashboardHeaderDesign20261130\" href=\"./education-dashboard-header.css?v=20261210-edu-split1\">",
    "open": "<style id=\"eduDashboardHeaderDesign20261130\">",
    "close": "</style>"
  },
  {
    "path": "education-dashboard-workspace.css",
    "tag": "<link rel=\"stylesheet\" id=\"eduWorkspace20261201\" href=\"./education-dashboard-workspace.css?v=20261210-edu-split1\">",
    "open": "<style id=\"eduWorkspace20261201\">",
    "close": "</style>"
  }
];
export function readEducationSource(historical=false){
 const read=p=>historical?readPhase3(p):fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 let html=expandCssBundles('dashboard.html',read('dashboard.html').replaceAll('<script defer ','<script '));
 const pptx=historical?readPhase3('education-dashboard-pptx.js'):currentPptxSource();
 const tag="<script src=\"./education-dashboard-pptx.js?v=20261210-edu-split2\"></script>\\n  <script src=\"./education-dashboard-core.js?v=20261210-edu-split3\"></script>".replace('\\n','\n');
 const liveTag=historical?tag:tag.replace('split2','split4').replace('20261210-edu-split3','20261227-split1');assert.equal(html.split(liveTag).length,2);html=html.replace(liveTag,"<script src=\"./education-dashboard-core.js?v=20261210-edu-split1\"></script>");
 for(const item of educationManifest){assert.equal(html.split(item.tag).length,2,item.path);let src=read(item.path);if(item.path==='education-dashboard-core.js'){const marker="    // PPTX model and rendering live in education-dashboard-pptx.js.\n";assert.ok(pptx.startsWith("'use strict';\n"));assert.equal(src.split(marker).length,2);src=src.replace(marker,()=>pptx.slice(14));}html=html.replace(item.tag,()=>item.open+src+item.close);}
 return html;
}

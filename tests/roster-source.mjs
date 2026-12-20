import {expandCssBundles} from './css-bundle-source.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {verifyPhase3} from './roster-refactor-phase3-verify.mjs';
import {tag4,readCurrentCore} from './roster-refactor-phase4-verify.mjs';
export const rosterManifest=[
  {
    "path": "roster-dashboard-base.css",
    "open": "<style>",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" href=\"./roster-dashboard-base.css?v=20261210-roster-split1\">"
  },
  {
    "path": "roster-dashboard-header.css",
    "open": "<style id=\"rosterPortalHeader20261201\">",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" id=\"rosterPortalHeader20261201\" href=\"./roster-dashboard-header.css?v=20261210-roster-split1\">"
  },
  {
    "path": "roster-dashboard-workspace.css",
    "open": "<style id=\"rosterWorkspace20261201\">",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" id=\"rosterWorkspace20261201\" href=\"./roster-dashboard-workspace.css?v=20261210-roster-split1\">"
  }
];
export const rosterCore={path:'roster-dashboard-core.js',open:'<script>',close:'</script>',tag:tag4};
export function readRosterSource(historical=false){
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 let html=expandCssBundles('roster.html',read('roster.html').replaceAll('<script defer ','<script '));
 for(const item of rosterManifest){assert.equal(html.split(item.tag).length,2,item.path);html=html.replace(item.tag,()=>item.open+read(item.path)+item.close);}
 assert.equal(html.split(rosterCore.tag).length,2,rosterCore.path);
 if(historical){const {base}=verifyPhase3();return html.replace(rosterCore.tag,()=>rosterCore.open+base+rosterCore.close);}
 return html.replace(rosterCore.tag,()=>rosterCore.open+readCurrentCore()+rosterCore.close);
}

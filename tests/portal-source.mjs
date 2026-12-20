import {expandCssBundles} from './css-bundle-source.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {verifyPhase3} from './portal-refactor-phase3-verify.mjs';
import {readCurrentCore} from './portal-refactor-phase4-verify.mjs';
export const portalManifest=[
  {
    "path": "portal-unified.css",
    "open": "<style id=\"sheUnifiedPortalStyles\">",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" id=\"sheUnifiedPortalStyles\" href=\"./portal-unified.css?v=20261211-main-split1\">"
  },
  {
    "path": "portal-admin-matrix.css",
    "open": "<style id=\"sheAdminMatrixStyles\">",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" id=\"sheAdminMatrixStyles\" href=\"./portal-admin-matrix.css?v=20261211-main-split1\">"
  },
  {
    "path": "portal-design.css",
    "open": "<style id=\"shePortalDesign20261130\">",
    "close": "</style>",
    "tag": "<link rel=\"stylesheet\" id=\"shePortalDesign20261130\" href=\"./portal-design.css?v=20261211-main-split1\">"
  }
];
export const portalCore={"path":"portal-master.js","open":"<script id=\"sheIndexMasterScript\" data-version=\"20261202-structure1\">","close":"</script>","tag":"<script id=\"sheIndexMasterScript\" data-version=\"20261202-structure1\" src=\"./portal-master.js?v=20261211-main-split4\"></script>"};
export function readPortalSource(historical=false){const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');let html=expandCssBundles('index.html',read('index.html').replaceAll('<script defer ','<script '));for(const m of portalManifest){assert.equal(html.split(m.tag).length,2,m.path);html=html.replace(m.tag,()=>m.open+read(m.path)+m.close);}assert.equal(html.split(portalCore.tag).length,2);return html.replace(portalCore.tag,()=>portalCore.open+(historical?verifyPhase3().old:readCurrentCore())+portalCore.close);}

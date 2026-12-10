import fs from 'node:fs';
import assert from 'node:assert/strict';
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
export function readPortalSource(){const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');let html=read('index.html');for(const m of portalManifest){assert.equal(html.split(m.tag).length,2,m.path);html=html.replace(m.tag,()=>m.open+read(m.path)+m.close);}return html;}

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
export function readEducationSource(){
 let html=fs.readFileSync(new URL('../dashboard.html',import.meta.url),'utf8');
 for(const item of educationManifest){assert.equal(html.split(item.tag).length,2,item.path);const src=fs.readFileSync(new URL('../'+item.path,import.meta.url),'utf8');html=html.replace(item.tag,()=>item.open+src+item.close);}
 return html;
}

import fs from "node:fs";import assert from "node:assert/strict";
const read=p=>fs.readFileSync(p,"utf8"),ws=read("ehs-workspace.js"),preview=read("ehs-preview.js");new Function(ws);new Function(preview);
assert.match(ws,/b\.disabled=!ok;/);assert.doesNotMatch(ws,/b\.disabled=!ok\|\|k===current/);assert.match(ws,/if\(b\.disabled\|\|busy\)return/);assert.match(ws,/!allowed\(verified,m\)/);
const a=preview.indexOf("const modules="),b=preview.indexOf("const svg=",a);const code=preview.slice(a,b);const icons={standards:"doc",law:"law"};const out=new Function("icons","location",code+";return {modules,route,entry,libraryEntry};")(icons,{search:"?module=law"});assert.deepEqual(out.entry.children,["law_pdf","national_law"]);assert.equal(out.libraryEntry,true);assert.match(out.route("law"),/^ehs-preview.html\?module=law/);assert.match(out.route("law_pdf"),/^law.html/);assert.match(out.route("national_law"),/^national-law.html/);
for(const p of ["law.html","national-law.html"]){const h=read(p);assert.match(h,/data-ehs-workspace="library"/);assert.match(h,/<small>LIBRARY<\/small>/);assert.doesNotMatch(h,/<nav class="nl-tabs/);assert.match(h,/module=law&amp;v=20261207-lawhub/);}
assert.match(preview,/\["suggestions","communication","weather","standards","law_pdf","national_law"\].includes\(key\)/);
console.log("PASS library workspace, permitted active navigation, two law cards, and separate guarded readers");

assert.deepEqual(out.modules.library.children,["standards","weather","law"]);
assert.equal(Object.hasOwn(out.modules,"notices"),false);
assert.match(out.route("weather"),/^weather\.html(?:\?|$)/);

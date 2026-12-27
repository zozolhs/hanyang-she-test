import {tightFile} from "./tight-source.mjs";import fs from "node:fs";import assert from "node:assert/strict";
const read=p=>fs.readFileSync(p,"utf8"),ws=read("ehs-workspace.js"),preview=read("ehs-preview.js");new Function(ws);new Function(preview);
assert.match(ws,/b\.disabled=!ok;/);assert.doesNotMatch(ws,/b\.disabled=!ok\|\|k===current/);assert.match(ws,/if\(b\.disabled\|\|busy\)return/);assert.match(ws,/!allowed\(verified,m\)/);
const a=preview.indexOf("const modules="),b=preview.indexOf("const svg=",a);const code=preview.slice(a,b);const icons={standards:"doc",law:"law"};const out=new Function("icons","location",code+";return {modules,route,entry,libraryEntry};")(icons,{search:"?module=law"});assert.deepEqual(out.entry.children,["law_pdf","national_law","smart_search","law_changes"]);assert.equal(out.libraryEntry,true);assert.match(out.route("law"),/^ehs-preview.html\?module=law/);assert.match(out.route("law_pdf"),/^law.html/);assert.match(out.route("national_law"),/^national-law.html/);
for(const p of ["law.html","national-law.html"]){const h=read(p);assert.match(h,/data-ehs-workspace="library"/);assert.match(h,/<small>LIBRARY<\/small>/);assert.doesNotMatch(h,/<nav class="nl-tabs/);assert.match(h,/module=law&amp;v=20261207-lawhub/);}
assert.match(preview,/\["weather","ops","safety_library","law_pdf","national_law","msds","smart_search","law_changes"\].includes\(key\)/);
console.log("PASS library workspace, permitted active navigation, four law cards, and separate guarded readers");

assert.deepEqual(out.modules.library.children,["standards","weather","law","msds"]);
assert.equal(Object.hasOwn(out.modules,"notices"),false);
assert.match(out.route("weather"),/^weather\.html(?:\?|$)/);

for (const [key, mode] of [["msds","msds"],["smart_search","smart"],["law_changes","changes"]]) {
  assert.equal(out.route(key),"kosha-resources.html?mode="+mode);
  const direct=new Function("icons","location",code+";return {entry,libraryEntry};")(icons,{search:"?module="+key});
  assert.equal(direct.libraryEntry,true);assert.ok(direct.entry);
}
const kr=read("kosha-resources.html"), client=tightFile("kosha-resources.js");
assert.match(kr,/data-ehs-workspace="library"/);assert.match(client,/SHESEC\.guard\("safety_view",true\)/);assert.match(client,/profile\?\.status!=="approved"/);new Function(client);
console.log("PASS independent MSDS and law search routes with approved-account guard");

await import('./kosha-resources.test.mjs');

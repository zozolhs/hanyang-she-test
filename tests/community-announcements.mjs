import {tightFile} from "./tight-source.mjs";import fs from "node:fs";import assert from "node:assert/strict";
const read=p=>fs.readFileSync(p,"utf8"),edge=read("supabase/functions/she-v24-community/index.ts"),client=tightFile("community.js"),shared=read("she-v24-index.js"),page=read("community.html"),preview=read("ehs-preview.js"),sql=read("supabase/migrations/20261207044047_community_announcements.sql");
const role=new Function(edge.slice(edge.indexOf("function canWriteAnnouncement("),edge.indexOf("async function notifyAnnouncement(")).replace("role:string","role")+";return canWriteAnnouncement;")();
for(const x of ["super_admin","admin"])assert.equal(role(x),true);for(const x of ["viewer_admin","worker","unknown"])assert.equal(role(x),false);
assert.match(edge,/announcement&&op!=="list"&&op!=="detail"&&!canWriteAnnouncement\(a.role\)/);
assert.match(edge,/announcement&&x.notify===true\?await notifyAnnouncement/);
assert.match(edge,/private:true/);assert.match(edge,/announcement&&\(op==="comment"\|\|op==="delete_comment"\)/);
assert.match(client,/\["admin","super_admin"\].includes\(r.profile.role\)/);assert.match(client,/d.notify=\$\("notifyNotice"\).checked/);assert.match(page,/id="notifyNotice"[^>]*>/);
assert.match(preview,/children:\["announcements"\]/);assert.match(preview,/children:\["standards","weather","law","msds"\]/);assert.match(preview,/weather:\{title:"기상안전관리"/);assert.match(read("notices.html"),/url=ehs-preview.html\?module=library/);
assert.match(shared,/event==="community_announcement"&&rtProof/);assert.match(shared,/function stopPresence\(\)\{\s*clearAnnouncement\(\)/);assert.match(sql,/a.id<>p_actor/);assert.match(sql,/from public,anon,authenticated/);
// 건의(suggestions)와 소통(communication) 게시판은 2026-12-26에 화면에서 제거했다. 저장된 글은 서버에 남아 있다.
for(const x of [client,page,preview,read("index.html"),read("risk.html")])assert.doesNotMatch(x,/suggestions|"communication"|건의|소통/);
for(const x of [read("community.js"),shared,preview])new Function(x);
console.log("PASS announcement role boundaries, optional broadcast, current sessions only, no new subscription, board separation");

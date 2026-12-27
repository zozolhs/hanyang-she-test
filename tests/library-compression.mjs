// 자료실 공지 서버: 올리기는 관리자만, 파일 경로는 서버가 정한다.
import fs from "node:fs";
import assert from "node:assert/strict";
const server=fs.readFileSync("supabase/functions/she-v24-notices/index.ts","utf8");
assert.match(server,/requireAdmin\(a\);return send\(req,200,await upload/);
assert.match(server,/pathFor\(d.id,d.file_name\)/);
console.log("PASS notice upload permission and path");

import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const base='106e8d1cca00b7a9509efe62554b2cee5f421776',path='supabase/functions/she-v24-store/index.ts';
const old=execFileSync('git',['show',base+':'+path],{encoding:'utf8'});
const changed=fs.readFileSync(path,'utf8');
const guard="  if(scope===\"roster\")throw new ApiError(426,\"연명부 저장 방식이 변경되었습니다. 작성 중인 자료를 보존하고 최신 화면에서 다시 확인하세요.\");";
let expected=old;
for(const name of ['putRow','patchRow']){
 const start=expected.indexOf('async function '+name+'(');
 assert.ok(start>=0);
 const anchor='  if (!canWrite(a,scope))throw new ApiError(403,"해당 데이터의 수정 권한이 없습니다.");\n';
 const idx=expected.indexOf(anchor,start);
 assert.ok(idx>start&&idx-start<300);
 expected=expected.slice(0,idx+anchor.length)+guard+'\n'+expected.slice(idx+anchor.length);
}
assert.equal(changed,expected);
assert.equal(execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim(),path);
const diff=execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n');
assert.ok(diff.every(x=>['.github/workflows/roster-storage-a7.yml','qa/roster-storage-a7.patch','qa/roster-storage-a7-edge.mjs','qa/roster-storage-a7-scope.mjs','docs/ROSTER_STORAGE_A7.md'].includes(x)),JSON.stringify(diff));
console.log('A7_SCOPE_PASS 2 guards only; frontend, auth, SQL, other routes byte-identical; release source unmodified in committed branch');

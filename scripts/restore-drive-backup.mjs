#!/usr/bin/env node
// 구글 드라이브 백업을 복원용 SQL과 첨부 파일로 푼다. DB에 접속하지 않는다.
//   node scripts/restore-drive-backup.mjs --key 복구열쇠.txt --out 폴더 [--tables a,b] [--files 첨부폴더] 업무기록.zip...
// 결과: 폴더/restore.sql (psql로 실행), 폴더/other.jsonl (Supabase가 관리하는 표: 참고용), 폴더/files/<버킷>/<경로>
// 폴더에는 풀린 개인정보가 들어 있으므로 복원이 끝나면 지운다. 저장소 안에는 만들지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import '../drive-backup-core.js';
const {values: o, positionals: zips} = parseArgs({allowPositionals: true, options: {key: {type: 'string'}, out: {type: 'string'}, tables: {type: 'string'}, files: {type: 'string'}}});
if (!o.key || !o.out || !zips.length) { console.error('사용법: --key 복구열쇠.txt --out 폴더 [--tables public.표,...] [--files 첨부폴더] 업무기록.zip...'); process.exit(2); }
const repo = path.resolve(import.meta.dirname, '..'), out = path.resolve(o.out), only = o.tables?.split(',').map(t => t.includes('.') ? t : 'public.' + t);
if (out === repo || out.startsWith(repo + path.sep)) { console.error('저장소 밖의 폴더를 지정하세요.'); process.exit(2); }
fs.mkdirSync(out, {recursive: true, mode: 0o700});
const B = globalThis.EHSDriveBackup, key = await B.readKey(fs.readFileSync(o.key, 'utf8'));
const sql = fs.openSync(path.join(out, 'restore.sql'), 'w', 0o600), other = fs.openSync(path.join(out, 'other.jsonl'), 'w', 0o600);
const app = t => /^(public|she_[a-z0-9_]+)\./.test(t), copy = s => s.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r/g, '\\r');
fs.writeSync(sql, `\\set ON_ERROR_STOP on
begin;
set local session_replication_role=replica;
create temp table ehs_restore(t text not null,r jsonb not null) on commit drop;
copy ehs_restore from stdin;
`);
const m = await B.verify(zips.map(z => fs.readFileSync(z)), key, s => {
  for (const line of s.split('\n')) {
    const t = /^\{"t":"([^"]+)","r":/.exec(line);
    if (!app(t[1])) fs.writeSync(other, line + '\n');
    else if (!only || only.includes(t[1])) fs.writeSync(sql, t[1] + '\t' + copy(line.slice(t[0].length, -1)) + '\n');
  }
});
const tables = Object.keys(m.tables).filter(t => app(t) && (!only || only.includes(t)));
if (only && tables.length !== only.length) { console.error('백업에 없는 표: ' + only.filter(t => !tables.includes(t)).join(', ')); process.exit(1); }
// 백업에 있는 표만 비우고 다시 채운다. 구조가 다르면(없는 표나 칸) 멈추고 아무것도 바꾸지 않는다.
fs.writeSync(sql, `\\.
do $ehs$
declare x record;cols text;extra text;n bigint;s record;
begin
 for x in select t,split_part(t,'.',1) sch,split_part(t,'.',2) tab,count(*) c from ehs_restore group by t order by t loop
  if to_regclass(format('%I.%I',x.sch,x.tab)) is null then raise exception '표가 없습니다: % (저장소의 migrations를 먼저 적용하세요)',x.t;end if;
  select string_agg(quote_ident(attname),',' order by attnum) into cols from pg_attribute where attrelid=format('%I.%I',x.sch,x.tab)::regclass and attnum>0 and not attisdropped and attgenerated='';
  select string_agg(distinct k,', ') into extra from ehs_restore b,jsonb_object_keys(b.r) k where b.t=x.t and not exists(select 1 from pg_attribute a where a.attrelid=format('%I.%I',x.sch,x.tab)::regclass and a.attname=k and a.attnum>0 and not a.attisdropped);
  if extra is not null then raise exception '% 표에 없는 칸이 백업에 있습니다: %',x.t,extra;end if;
  execute format('delete from %I.%I where true',x.sch,x.tab);
  execute format('insert into %I.%I(%s) overriding system value select %s from ehs_restore b,jsonb_populate_record(null::%I.%I,b.r) p where b.t=%L',x.sch,x.tab,cols,(select string_agg('p.'||c,',') from unnest(string_to_array(cols,',')) c),x.sch,x.tab,x.t);
  get diagnostics n=row_count;
  if n<>x.c then raise exception '% 표: %행 중 %행만 복원됨',x.t,x.c,n;end if;
  for s in select a.attname,pg_get_serial_sequence(format('%I.%I',x.sch,x.tab),a.attname) q from pg_attribute a where a.attrelid=format('%I.%I',x.sch,x.tab)::regclass and a.attnum>0 and not a.attisdropped loop
   if s.q is not null then execute format('select setval(%L,greatest((select max(%I) from %I.%I),1))',s.q,s.attname,x.sch,x.tab);end if;
  end loop;
  raise notice '% %행',x.t,n;
 end loop;
end$ehs$;
commit;
`);
let files = 0; const gone = [];
if (o.files) for (const f of m.files) {
  const from = path.join(o.files, f.key + '.ehsb'), to = path.resolve(out, 'files', f.bucket, f.name);
  if (!to.startsWith(path.join(out, 'files') + path.sep)) throw Error('첨부 경로 오류');
  if (!fs.existsSync(from)) { gone.push(f.bucket + '/' + f.name); continue; }
  fs.mkdirSync(path.dirname(to), {recursive: true});
  const data = await B.open(fs.readFileSync(from), key, 'file/' + f.id);
  if (data.length !== f.size) throw Error('첨부 크기가 다릅니다: ' + f.name);
  fs.writeFileSync(to, data, {mode: 0o600}); files++;
}
console.log(`확인 완료: ${m.at} 백업, 표 ${tables.length}개` + (o.files ? `, 첨부 ${files}/${m.files.length}개` : ''));
if (gone.length) { console.error('드라이브에 없는 첨부:\n' + gone.join('\n')); process.exitCode = 1; }

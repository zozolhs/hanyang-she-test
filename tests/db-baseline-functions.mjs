// The baseline and the prod-sync migrations must keep every function byte-identical to what was
// recorded from production (md5 of pg_get_functiondef). An edit by hand or a line-ending
// conversion fails here.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
const files = {
  'supabase/migrations/20261218120000_baseline_functions_not_in_repo.sql': 47,
  'supabase/migrations/20261221_sync_functions_with_prod.sql': 55,
};
const seen = new Set();
for (const [file, expected] of Object.entries(files)) {
  const text = fs.readFileSync(file, 'utf8');
  const begin = /^-- BEGIN (.+) md5=([0-9a-f]{32})\n/gm;
  let n = 0, m;
  while ((m = begin.exec(text))) {
    const end = text.indexOf(`-- END ${m[1]}\n`, begin.lastIndex);
    assert.ok(end > 0, 'END marker ' + m[1]);
    const body = text.slice(begin.lastIndex, end), cut = body.lastIndexOf('\n;\n');
    assert.ok(cut > 0, 'terminating ; ' + m[1]);
    assert.equal(crypto.createHash('md5').update(body.slice(0, cut + 1), 'utf8').digest('hex'), m[2], m[1]);
    assert.match(body.slice(cut), /revoke all on function|proacl is NULL/, 'privileges ' + m[1]);
    assert.ok(!seen.has(m[1]), 'recorded once across files ' + m[1]);
    seen.add(m[1]);
    n++;
  }
  assert.equal(n, expected, file);
  assert.ok(text.includes('\r\n'), 'CRLF bodies kept (.gitattributes -text) ' + file);
  console.log(`${file}: ${n} function definitions match their recorded production md5`);
}

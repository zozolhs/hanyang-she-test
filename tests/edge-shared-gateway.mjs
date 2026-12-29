// The 14 Edge Functions use one copy of the gateway core (supabase/functions/_shared/gateway.ts).
// Guards against a function growing its own diverging copy again, and keeps the traffic service names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const shared = fs.readFileSync('supabase/functions/_shared/gateway.ts', 'utf8');
for (const name of ['headers', 'send', 'hashToken', 'knownInvalid', 'rememberInvalid', 'observeRead', 'readBounded', 'authenticate', 'trafficObserveStatus', 'trafficObserveAccount'])
  assert.match(shared, new RegExp(`^export (async )?function ${name}\\(`, 'm'), name);
// 2026-12-21: authentication also applies the IP/country policy (she_v24_gateway_auth_net).
assert.match(shared, /db\.rpc\("she_v24_gateway_auth_net",\{p_hash:digest,p_ip:net\.ip,p_country:net\.country\}\)/);
assert.match(shared, /data\.code===403&&data\.network===true/);
const services = {
  community: 'community', 'extension-v2': 'extension', law: 'library_law', 'national-law': 'national_law',
  'nonconformity-v2': 'nonconformity_v2', notices: 'library_notices', performance: 'performance',
  'permission-v2': 'permission_v2_staging', 'recurrence-v2': 'recurrence_v2', 'site-standards': 'site_standards', 'safety-library': 'safety_library',
  statistics: 'statistics', store: 'store', theme: 'theme', newcomer: 'newcomer', 'theme-sync': 'theme_sync', backup: 'backup',
};
for (const [fn, svc] of Object.entries(services)) {
  const src = fs.readFileSync(`supabase/functions/she-v24-${fn}/index.ts`, 'utf8');
  assert.match(src, /\} from "\.\.\/_shared\/gateway\.ts";\n/, fn + ' imports the shared gateway');
  assert.ok(src.includes(`setTrafficService("${svc}");`), fn + ' traffic name');
  assert.doesNotMatch(src, /^(async )?function (authenticate|headers|send|readBounded|observeRead|hashToken)\(/m, fn + ' has no private copy');
  assert.doesNotMatch(src, /createClient\(/, fn + ' uses the shared service client');
}
console.log(`EDGE_SHARED_GATEWAY ${Object.keys(services).length} functions on one gateway core`);

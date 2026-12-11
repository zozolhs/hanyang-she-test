import {readPortalSource} from './portal-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const page=readPortalSource(),client=fs.readFileSync('she-v24-index.js','utf8'),edge=fs.readFileSync('supabase/functions/she-v24-auth/index.ts','utf8'),sql=fs.readFileSync('supabase/migrations/20261206232307_admin_access_snapshot.sql','utf8');
const branch=edge.slice(edge.indexOf('case "presence_users"'),edge.indexOf('case "logout"'));
assert.ok(branch.indexOf('await requireAccount(req,true)')<branch.indexOf('she_v24_admin_access_snapshot'));
assert.match(branch,/body\.include_last_access===true/);
assert.match(branch,/she_v24_connected_accounts/);
assert.match(sql,/security invoker/);assert.match(sql,/from public,anon,authenticated/);assert.match(sql,/where a\.status='approved'/);
assert.match(client,/adminAccessSnapshot\(\)/);assert.match(client,/include_last_access:true/);
assert.match(page,/function adminAccessVisible\(\)\{return canControlUsers\(\)/);
assert.match(page,/serial!==settingsSerial\|\|!adminAccessVisible\(\)/);
assert.match(page,/sheAdminMaintenanceButton'\)\.addEventListener\('click',toggleMaintenance\)/);
const start=page.indexOf('function formatAdminLastAccess('),end=page.indexOf('function paintAdminAccess()',start);
const format=new Function(page.slice(start,end)+';return formatAdminLastAccess;')();
assert.equal(format('2026-12-06T23:05:00Z'),'2026-12-07 08:05');assert.equal(format(null),'기록 없음');
console.log('PASS admin access snapshot role gates, legacy compatibility, KST, and maintenance control');

const bridgeVersion=fs.readFileSync('roster.html','utf8').match(/she-v24-index\.js\?v=([A-Za-z0-9-]+)/)?.[1];
assert.ok(bridgeVersion,'roster shared bridge must be versioned');
assert.ok(page.includes('she-v24-index.js?v='+bridgeVersion),'portal and roster must share the same bridge version');
assert.equal(bridgeVersion,'20261211-roster-a6');
const nodes={sheAdminAccessRows:{rows:[],replaceChildren(){this.rows=[]},insertRow(){const cells=[];this.rows.push(cells);return {insertCell(){const c={style:{},textContent:''};cells.push(c);return c}}}},sheAdminOfflineOnly:{checked:false},sheAdminAccessStatus:{textContent:''}};
const fake=[{display_name:'QA offline',department:'QA',online:false,last_access_at:'2026-12-05T10:00:00Z'},{display_name:'QA new',department:'QA',online:false,last_access_at:null},{display_name:'QA online',department:'QA',online:true,last_access_at:'2026-12-06T23:00:00Z'}];
const paint=page.slice(page.indexOf('function formatAdminLastAccess('),page.indexOf('async function refreshAdminAccess()'));
const fn=new Function('$','adminAccessRows','adminAccessVisible',paint+';return paintAdminAccess;')(id=>nodes[id],fake,()=>true);
fn();assert.equal(nodes.sheAdminAccessRows.rows[0][3].textContent,'2026-12-05 19:00');assert.equal(nodes.sheAdminAccessRows.rows[1][3].textContent,'기록 없음');assert.equal(nodes.sheAdminAccessRows.rows[2][3].textContent,'—');nodes.sheAdminOfflineOnly.checked=true;fn();assert.equal(nodes.sheAdminAccessRows.rows.length,2);
console.log('PASS previous offline timestamps render and cache version is current');

// No additional periodic requests or realtime subscriptions for recent-access display.
assert.equal((page.match(/\brefreshAdminAccess\(\)/g)||[]).length,3);
console.log('PASS online timestamp hidden; on-demand refresh only');

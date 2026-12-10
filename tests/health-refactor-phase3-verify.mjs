import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
export const phase2='30ac5f9b3d41180b6954197ec87681246a5990fa',tag2='20261211-health-split2',tag3='20261211-health-split3';
export const names=["SHE_URL","SHE_KEY","SHE_MASTER_ID","SHE_SUPER_SESSION","SHE_ADMIN_SESSION"],cuts=["    const SHE_URL = \"https://ahmqthuympannqrszvv.supabase.co\";\n","    const SHE_KEY = \"sb_publishable_K7UKB4Kn2wiijlqPBXZL0Q_NOt3frvV\";\n","    const SHE_MASTER_ID = \"main_v12_users_master\";\n","    const SHE_SUPER_SESSION = \"hy_super_admin_verified_v15\";\n","    const SHE_ADMIN_SESSION = \"hy_admin_verified_session_v15\";\n"];
export const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
export const read2=p=>execFileSync('git',['show',phase2+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
export function verifyPhase3(){const old=read2('health-check-core.js'),actual=read('health-check-core.js');let expected=old;for(const c of cuts){assert.equal(expected.split(c).length,2);expected=expected.replace(c,'');}assert.equal(actual,expected);assert.equal(read('health_check.html'),read2('health_check.html').replace(tag2,tag3));return {old,actual};}

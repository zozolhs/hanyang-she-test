import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
export const phase2='d171ad89733299ad7f6edf98772b74fe80ce222f';
export const rules=[["let permissionDialog=null, riskRefreshBusy=false, lastRiskRefreshAt=0;","let permissionDialog=null;"],["let indexNavReady=false, indexNavRestoring=false, indexNavLastRoute='';","let indexNavReady=false;"]];
export const names=['riskRefreshBusy','lastRiskRefreshAt','indexNavRestoring','indexNavLastRoute'];
export const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
export const read2=p=>execFileSync('git',['show',phase2+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
export function verifyPhase3(){const old=read2('portal-master.js'),actual=read('portal-master.js');let expected=old;for(const [a,b] of rules){assert.equal(expected.split(a).length,2);expected=expected.replace(a,()=>b);}assert.equal(actual,expected);assert.equal(read('index.html'),read2('index.html').replace('20261211-main-split2','20261211-main-split3'));return {old,actual};}

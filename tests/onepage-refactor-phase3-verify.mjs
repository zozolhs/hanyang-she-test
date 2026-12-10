import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
export const phase2='871f31a96e419233073370585dd84b5eb8f7065b',tag2='20261211-onepage-split2',tag3='20261211-onepage-split3';
export const names=["SEED","F","TH"],cuts=["const SEED=[];\n","const F=['cls','date','trade','content','tl','tech','mgr','ssc','sss','extra','proposal','orig','plan','photoNote','photoOK','photoNA','note','mail','mailDate','submit','subOK','propOK','apply'];\n","const TH=['번호','분류','실시일','공종','위험성평가 실시 내용','팀리더','기술인','공사관리자','물산공사','물산안전','추가 참여자','위험성평가 제안','원본 사무실 제출','작업 예정일','현장이행 사진공유','비고','메일송부','제출일','위험성평가 적용','사진'];\n"];
export const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
export const read2=p=>execFileSync('git',['show',phase2+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
export function verifyPhase3(){const old=read2('onepage-dashboard-core.js'),actual=read('onepage-dashboard-core.js');let expected=old;for(const c of cuts){assert.equal(expected.split(c).length,2);expected=expected.replace(c,'');}assert.equal(actual,expected);assert.equal(read('onepage-integrated.html'),read2('onepage-integrated.html').replace(tag2,tag3));return {old,actual};}

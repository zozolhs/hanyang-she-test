import assert from 'node:assert/strict';
import fs from 'node:fs';import vm from 'node:vm';import {execFileSync} from 'node:child_process';import {readEducationSource} from './education-source.mjs';
const base=execFileSync('git',['show','45dfc6a3bc6f9aac4e24562994d0d515164944d8:education-dashboard-core.js'],{encoding:'utf8'}),core=fs.readFileSync('education-dashboard-core.js','utf8'),pptx=fs.readFileSync('education-dashboard-pptx.js','utf8');
import {verifyPhase3} from './education-refactor-phase3-verify.mjs';
assert.equal(verifyPhase3().base.replace("    // PPTX model and rendering live in education-dashboard-pptx.js.\n",()=>pptx.slice(14)),base);new vm.Script(core);new vm.Script(pptx);assert.ok(pptx.startsWith("'use strict';\n"));
const x=vm.createContext({});vm.runInContext(pptx,x);assert.equal(typeof x.batchPptxModel,'function');assert.equal(typeof x.batchPptxBuild,'function');
const html=fs.readFileSync('dashboard.html','utf8');assert.ok(html.indexOf("<script src=\"./education-dashboard-pptx.js?v=20261210-edu-split2\"></script>")<html.indexOf("<script src=\"./education-dashboard-core.js?v=20261210-edu-split3\"></script>"));assert.ok(!/async|defer/.test("<script src=\"./education-dashboard-pptx.js?v=20261210-edu-split2\"></script>"));
console.log('EDU_PHASE2_PARITY',JSON.stringify({coreBefore:Buffer.byteLength(base),coreAfter:Buffer.byteLength(core),pptxBytes:Buffer.byteLength(pptx),exact:true}));

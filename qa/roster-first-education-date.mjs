import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('roster.html','utf8'),css=fs.readFileSync('mobile-roster.css','utf8');
const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);if(i<0||j<i)throw Error(a);return html.slice(i,j);};
const ctx=vm.createContext({});
vm.runInContext(slice('function strictDate(s) {','function addCalendarMonths')+slice('function firstEducationDate(','function createRow(')+';globalThis.api={firstEducationDate,patchFirstEducationDate}',ctx);
function verify(first,patch){
 let n=0;const check=(a,b)=>{if(a!==b)throw Error(JSON.stringify([a,b]));n++;};
 for(const [input,expected] of [["2026-12-07 8h","2026-12-07"],["2026-12-07 2h","2026-12-07"],["2026-12-07","2026-12-07"],["",""],[null,""],["2026-02-30 8h",""],["2024-02-29 1h","2024-02-29"],["8h",""]])check(first(input),expected);
 const record={uid:"a",eduCommon:"2026-11-03 8h"},row={_firstEducationDateCell:{textContent:""}};
 patch(row,record);check(row._firstEducationDateCell.textContent,"2026-11-03");check(record.eduCommon,"2026-11-03 8h");
 patch(row,{uid:"b",eduCommon:""});check(row._firstEducationDateCell.textContent,"");
 patch(row,{uid:"c",eduCommon:"2026-12-07 1h"});check(row._firstEducationDateCell.textContent,"2026-12-07");
 patch(row,{uid:"c",eduCommon:"2026-12-07 8h"});check(row._firstEducationDateCell.textContent,"2026-12-07");
 return n;
}
console.log('First education date PASS',verify(ctx.api.firstEducationDate,ctx.api.patchFirstEducationDate));
for(const marker of ['row._firstEducationDateCell = row.insertCell()','patchFirstEducationDate(row,data)','patchFirstEducationDate(row,record)','patchFirstEducationDate(target.closest(\'tr\'),rec)','row._rosterInputs.name.closest(\'td\').appendChild(mobileToggle)'])if(!html.includes(marker))throw Error(marker);
if(!/NO<\/th>\s*<th[^>]*>\s*<button[^>]*id="sortFirstEducation"[^>]*>최초교육일자 [\s\S]*?<\/button><\/th>\s*<th[^>]*>근로번호/.test(html))throw Error('header placement');
if(!css.includes('td:nth-child(5)::before')||!css.includes('td.roster-first-education-date'))throw Error('mobile layout');

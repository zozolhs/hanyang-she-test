import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('roster.html','utf8');
const get=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);if(i<0||j<i)throw Error(a);return html.slice(i,j);};
const context=vm.createContext({});
vm.runInContext(get('function strictDate(s) {','function addCalendarMonths')+get('function rosterDateSort(','function toggleRosterDateSort')+';globalThis.sort=rosterDateSort',context);
function verifySort(sort){
 const rows=[{uid:"a",samsungStartDate:"2026-12-03",eduCommon:"2026-11-02 8h"},{uid:"b",samsungStartDate:"",eduCommon:""},{uid:"c",samsungStartDate:"2026-11-01",eduCommon:"2026-12-01 2h"},{uid:"d",samsungStartDate:"2026-12-03",eduCommon:"2026-11-02 1h"},{uid:"e",samsungStartDate:"2026-02-30",eduCommon:"잘못된 날짜"}];
 const byIndex=new Map(rows.map((x,i)=>[x.uid,i]));let n=0;
 const check=(a,b)=>{if(a!==b)throw Error(a+" != "+b);n++;};
 const ids=x=>x.map(r=>r.uid).join("");
 check(ids(sort(rows,"samsungStartDate",1,byIndex)),"cadbe");
 check(ids(sort(rows,"samsungStartDate",-1,byIndex)),"adcbe");
 check(ids(sort(rows,"eduCommon",1,byIndex)),"adcbe");
 check(ids(sort(rows,"eduCommon",-1,byIndex)),"cadbe");
 check(ids(sort([rows[3],rows[0]],"eduCommon",1,byIndex)),"ad");
 check(ids(sort(rows,"firstEducationDate",1,byIndex)),"adcbe");
 check(ids(sort(rows,"firstEducationDate",-1,byIndex)),"cadbe");
 check(ids(sort([rows[3],rows[0]],"firstEducationDate",1,byIndex)),"ad");
 check(ids(rows),"abcde");
 const many=Array.from({length:6000},(_,i)=>({uid:String(i),samsungStartDate:"2026-12-"+String(28-i%28).padStart(2,"0")}));
 const map=new Map(many.map((r,i)=>[r.uid,i]));const sorted=sort(many,"samsungStartDate",1,map);
 check(sorted.length,6000);check(sorted[0].samsungStartDate,"2026-12-01");check(sorted[5999].samsungStartDate,"2026-12-28");
 return n;
}
console.log('Roster date sort PASS',verifySort(context.sort));
for(const marker of ['sortFirstEducation','sortEduCommon','sortSamsungStart','aria-sort','rosterView.filtered = rosterView.dateSortKey ? rosterDateSort','target.dataset.field===rosterView.dateSortKey'])if(!html.includes(marker))throw Error(marker);

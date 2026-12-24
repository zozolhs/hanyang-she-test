/* 일일테마점검: reads the 실적 · 불합리 sheets of an Excel file and computes the monthly figures.
   Screen and PPTX share report(), so both always show the same numbers. No DOM, no network.
   she-v24-theme-sync carries an identical copy (tests/theme-sync.mjs compares them). */
(()=>{"use strict";
const ORDER=["mon","tue","wed","thu","fri"],DOW=["일","월","화","수","목","금","토"],STATUS=["접수","조치중","종결"];
const flat=v=>String(v??"").replace(/[\u0000-\u001f\u007f\u00a0\s]+/g," ").trim(),key=v=>flat(v).replace(/\(팀\)/g,"").replace(/\s/g,"");
const weekday=d=>new Date(d+"T00:00:00Z").getUTCDay();
// Week of the month, weeks starting on Monday (12-21 of 2026 is week 4, as in the sheet).
const week=d=>{const first=(weekday(d.slice(0,8)+"01")+6)%7;return Math.floor((Number(d.slice(8))+first-1)/7)+1;};
const strip=t=>flat(t).replace(/^\(\s*|\s*\)$/g,""),shortName=t=>strip(t).split(/\s+[—–-]\s+/)[0].trim();
function day(v,XLSX){
 let y,m,d;if(typeof v==="number"){if(!XLSX)return "";const p=XLSX.SSF.parse_date_code(v);if(!p)return "";({y,m,d}=p);}
 else{const t=/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(flat(v));if(!t)return "";[y,m,d]=t.slice(1).map(Number);}
 const s=y+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0"),t=new Date(s+"T00:00:00Z");return !isNaN(t)&&t.toISOString().startsWith(s)?s:"";
}
// ---- which check item does a finding belong to? Rare letter pairs weigh more than common ones.
const pairs=t=>{const s=flat(t).replace(/[^0-9A-Za-z가-힣]/g,"").toUpperCase(),o=new Set();for(let i=0;i<s.length-1;i++)o.add(s.slice(i,i+2));return o;};
function bestItem(form,content){
 const items=form.items.map(x=>pairs(x.text)),want=pairs(content);let best=-1,top=0;
 const weight=g=>1/items.filter(s=>s.has(g)).length;
 items.forEach((s,i)=>{let n=0;for(const g of s)if(want.has(g))n+=weight(g);n/=Math.sqrt(Math.max(4,s.size));if(n>top){top=n;best=i;}});
 return top>=.45?best:-1;
}
// 불량팀: names split by commas. "가팀", "가 팀" and "가" are one team.
const crews=t=>{const o=new Map();for(const x of flat(t).split(/[,，、/]+/)){const s=flat(x),k=s.replace(/\s/g,"").replace(/팀$/,"");if(k&&!o.has(k))o.set(k,s);}return [...o.values()];};
const addCrew=(v,f)=>{const w=crews([v.w,f.bad_team].filter(Boolean).join(",")).join(", ").slice(0,200);if(w)v.w=w;};
// ---- weekly forms: keys w1, w2 … in any registered file. The newest file wins for a title; other titles stay.
function weekly(list){const o=new Map();for(const f of [...(list||[])].sort((a,b)=>a.version-b.version))for(const k of Object.keys(f.forms).filter(k=>/^w\d+$/.test(k)).sort((a,b)=>a.slice(1)-b.slice(1)))o.set(key(shortName(f.forms[k].title)),{id:f.id,theme:k,form:f.forms[k]});return [...o.values()];}
/** The weekly form a sheet's theme name means: the same name, or the one that is clearly closest ("… 전수점검"). */
function weeklyOf(list,name){
 const exact=list.find(w=>key(shortName(w.form.title))===key(name));if(exact||!flat(name))return exact||null;
 const want=pairs(name),near=list.map(w=>{const s=pairs(shortName(w.form.title));let n=0;for(const g of s)if(want.has(g))n++;return {w,n:2*n/(s.size+want.size)};}).sort((a,b)=>b.n-a.n);
 return near[0]?.n>=.6&&!(near[1]?.n>=near[0].n-.1)?near[0].w:null;
}
const addNote=(v,f)=>{addCrew(v,f);v.n=(v.n?v.n+" / ":"")+f.content+(f.measure?" → "+f.measure:"");if(v.n.length>200)v.n=v.n.slice(0,199)+"…";};
function fillItems(form,found){
 const items=form.items.map(()=>({t:null,g:null,b:null,n:""}));let missed=0;
 for(const f of found){const i=bestItem(form,f.content);if(i<0){missed++;continue;}const v=items[i];v.b=(v.b||0)+1;addNote(v,f);}
 return {items,missed};
}
// 항목결과: one sign per check item (○ 양호, × 불량, - 해당없음), written by the survey. Counts are teams.
// Findings belong to the × items in the order they were written; extra ones go to the last × item.
const MARKS=/^[○×-]+$/;
function markItems(form,marks,found,c){
 const teams=c.teams||1,bad=Math.min(teams,c.bad||1),items=[...marks].map(m=>m==="-"?{t:null,g:null,b:null,n:""}:m==="○"?{t:teams,g:teams,b:0,n:""}:{t:teams,g:teams-bad,b:bad,n:""}),at=[...marks].flatMap((m,i)=>m==="×"?[i]:[]);let missed=0;
 const named=new Map();
 found.forEach((f,k)=>{const i=at.length?at[Math.min(k,at.length-1)]:bestItem(form,f.content);if(i<0){missed++;return;}const v=items[i];if(!v.b)Object.assign(v,{t:teams,g:teams-bad,b:bad});addNote(v,f);named.set(v,named.get(v)!==false&&!!crews(f.bad_team).length);});
 // Every finding of the item names its teams: the item counts just those, not all failed teams of the check.
 for(const [v,all] of named)if(all){v.b=Math.min(teams,crews(v.w).length);v.g=teams-v.b;}
 return {items,missed};
}
const CHECK={no:"관리번호",date:"일자",kind:"구분",theme_name:"테마명",trade:"공종",zone:"점검구간",team:"점검팀",inspector:"점검자",teams:"점검수",good:"양호",bad:"불량",summary:"불합리요약",remark:"비고",marks:"항목결과",sample:"예시구분"};
const ISSUE={no:"관리번호",date:"일시",kind:"구분",theme_name:"테마명",trade:"공종",place:"위치",finder:"적발자",org:"적발소속",content:"내용",measure:"조치사항",status:"조치상태",manager:"조치담당자",bad_team:"불량팀",photo:"사진",remark:"비고",sample:"예시구분"};
const LIMIT={no:60,theme_name:100,trade:60,zone:200,place:200,team:200,inspector:60,finder:60,org:60,manager:60,bad_team:200,summary:1000,content:1000,measure:1000,remark:1000,photo:10,marks:60};
function table(tables,spec,mark){
 for(const {name,rows} of tables){
  for(let h=0;h<Math.min(rows.length,20);h++){const names=(rows[h]||[]).map(key);if(!names.includes("관리번호")||!names.includes(mark))continue;
   const at={};for(const [k,label] of Object.entries(spec)){const i=names.findIndex(n=>n===label||(k==="date"&&(n==="일자"||n==="일시")));if(i>=0)at[k]=i;}
   const missing=Object.keys(spec).filter(k=>at[k]===undefined&&!["sample","photo","remark","marks","team","bad_team"].includes(k));if(missing.length)throw Error("'"+name+"' 시트에 "+missing.map(k=>spec[k]).join(" · ")+" 열이 없습니다.");
   return {name,first:h+1,rows:rows.slice(h+1).map(r=>Object.fromEntries(Object.keys(at).map(k=>[k,r[at[k]]])))};}
 }
 return null;
}
const sheetTables=(XLSX,data)=>{let book;try{book=XLSX.read(data,{type:"array",cellFormula:false,cellHTML:false});}catch{throw Error("엑셀 파일을 열 수 없습니다.");}
 return book.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,raw:true,defval:"",blankrows:true})}));};
/** The same for a file: every wrong row is named and nothing is taken. */
const readSheets=(XLSX,data,form,today)=>readTables(sheetTables(XLSX,data),form,today,true,XLSX);
/** tables: [{name,rows:[[cell]]}]. strict: any wrong row throws. Otherwise wrong rows are left out and
    returned in problems (the Google Sheet sends while someone may still be typing a row).
    {checks,issues,skipped,missed,problems} ready for the server, or throws with every wrong row named. */
function readTables(tables,form,today,strict,XLSX){
 const a=table(tables,CHECK,"점검수"),b=table(tables,ISSUE,"조치상태");
 if(!a&&!b)throw Error("실적(점검수) 또는 불합리(조치상태) 시트를 찾을 수 없습니다.");
 const bad=[],checks=[],issues=[];let skipped=0;
 const each=(t,spec,out,build)=>{if(!t)return;const seen=new Set();t.rows.forEach((r,i)=>{
  const wrong=bad.length,line="'"+t.name+"' "+(t.first+i+1)+"행",no=flat(r.no),filled=Object.keys(spec).some(k=>!["kind"].includes(k)&&flat(r[k])!==""&&k!=="no");
  if(!no){if(flat(r.date)&&filled)bad.push(line+": 관리번호가 없습니다.");return;}
  if(/^예시/.test(no)||/^예시/.test(flat(r.sample))){skipped++;return;}
  const o={};for(const k of Object.keys(LIMIT))if(k in spec){o[k]=flat(r[k]);if(o[k].length>LIMIT[k])bad.push(line+": "+spec[k]+"이(가) 너무 깁니다.");}
  if(seen.has(no))bad.push(line+": 관리번호 "+no+"가 두 번 있습니다.");seen.add(no);
  const d=day(r.date,XLSX);if(!d||d<"2020-01-01")bad.push(line+": 날짜를 확인하세요.");else if(d>today)bad.push(line+": 오늘 이후 날짜입니다.");
  // An empty cell (or a sheet without the column) keeps the name typed on screen.
  if(!o.bad_team)delete o.bad_team;
  o.kind=flat(r.kind)||"일일";if(!["일일","주간"].includes(o.kind))bad.push(line+": 구분은 일일 또는 주간이어야 합니다.");build(o,r,d,line);if(bad.length===wrong)out.push(o);});};
 each(a,CHECK,checks,(o,r,d,line)=>{o.check_from=d;for(const k of ["teams","good","bad"]){const t=flat(r[k]);if(t==="")o[k]=null;else if(/^\d{1,4}$/.test(t))o[k]=Number(t);else{o[k]=null;bad.push(line+": "+CHECK[k]+"는 숫자여야 합니다.");}}
  if(o.teams!==null&&o.teams!==(o.good||0)+(o.bad||0))bad.push(line+": 양호 + 불량이 점검수와 다릅니다.");});
 each(b,ISSUE,issues,(o,r,d,line)=>{o.issue_date=d;o.status=flat(r.status)||"접수";if(!STATUS.includes(o.status))bad.push(line+": 조치상태는 접수 · 조치중 · 종결 중 하나여야 합니다.");if(!o.content)bad.push(line+": 내용이 없습니다.");});
 if(strict&&bad.length)throw Error("가져오지 않았습니다. 시트에서 아래를 고친 뒤 다시 시도하세요.\n"+bad.slice(0,12).join("\n")+(bad.length>12?"\n외 "+(bad.length-12)+"건":""));
 if(strict&&!checks.length&&!issues.length)throw Error("가져올 내용이 없습니다.");
 // The form's spelling wins ("A·B" and "A · B" are one theme), so totals never split.
 if(form?.forms)for(const x of [...checks,...issues]){const t=x.kind==="일일"&&ORDER.find(k=>key(shortName(form.forms[k].title))===key(x.theme_name));if(t)x.theme_name=shortName(form.forms[t].title);}
 const weeks=form?.weekly||[];for(const x of [...checks,...issues])if(x.kind==="주간"){const w=weeklyOf(weeks,x.theme_name);if(w)x.theme_name=shortName(w.form.title);}
 let missed=0;
 for(const c of checks){const w=weekday(c.check_from),named=form?.forms&&ORDER.find(t=>key(shortName(form.forms[t].title))===key(c.theme_name)),theme=c.kind==="일일"&&form?.forms?named||(c.theme_name?null:ORDER[w-1]||null):null,week=c.kind==="주간"&&weeks.find(x=>key(shortName(x.form.title))===key(c.theme_name))||null;
  const marks=c.marks||"";delete c.marks;c.theme=week?week.theme:theme;c.form_id=week?week.id:theme?form.id:null;c.items=[];
  if(c.theme){const own=issues.filter(i=>linked(i.remark).includes(c.no)),found=own.length?own:c.bad>0&&c.summary?[{content:c.summary}]:[],f=week?week.form:form.forms[theme],usable=MARKS.test(marks)&&marks.length===f.items.length;
   if(marks&&!usable)bad.push("'"+a.name+"' "+c.no+": 항목결과가 양식의 점검 항목 수와 맞지 않아 항목별 칸은 채우지 않았습니다.");
   const r=usable?markItems(f,marks,own,c):fillItems(f,found);c.items=r.items;missed+=r.missed;}}
 return {checks,issues,skipped,missed,problems:bad};
}
// "실적 테마-202612-001" in the remark of a finding names the check it came from.
const linked=t=>(flat(t).match(/[^\s,/]+-\d{6}-\d+(?:-\d+)*/g)||[]);
const rate=(bad,teams)=>teams?(bad/teams*100).toFixed(1)+"%":"";
/** Every figure of the dashboard for one month. "누적" runs up to the end of that month. */
function report(month,rows,issues,stats,form){
 const year=month.slice(0,4),upto=stats.checks.filter(s=>s.m<=month),here=stats.checks.filter(s=>s.m===month);
 const add=(list,f)=>list.filter(f).reduce((o,s)=>({n:o.n+Number(s.n),teams:o.teams+Number(s.teams),bad:o.bad+Number(s.bad)}),{n:0,teams:0,bad:0});
 const line=f=>{const a=add(here,f),b=add(upto,f);return {n:a.n,teams:a.teams,bad:a.bad,rate:rate(a.bad,a.teams),allTeams:b.teams,allBad:b.bad};};
 const themes=[],push=(kind,name)=>{if(!themes.some(t=>t.kind===kind&&t.name===name))themes.push({kind,name});};
 if(form?.forms)for(const t of ORDER)push("일일",shortName(form.forms[t].title));
 for(const w of form?.weekly||[])push("주간",shortName(w.form.title));
 for(const s of [...upto].sort((a,b)=>a.kind===b.kind?0:a.kind==="일일"?-1:1))push(s.kind,s.theme);
 const trades=[...new Set(upto.map(s=>s.trade))].sort((a,b)=>!a-!b||add(upto,s=>s.trade===b).teams-add(upto,s=>s.trade===a).teams||a.localeCompare(b,"ko"));
 const count=(st,all)=>stats.issues.filter(s=>s.status===st&&(all?s.m<=month:s.m===month)).reduce((n,s)=>n+Number(s.n),0);
 const statuses=STATUS.map(name=>({name,n:count(name,false),all:count(name,true)})),weeks=[];
 const last=new Date(Date.UTC(Number(year),Number(month.slice(5)),0)).toISOString().slice(0,10);
 for(let w=1;w<=Math.max(5,week(last));w++){const list=rows.filter(r=>week(r.check_from)===w),t=list.reduce((n,r)=>n+(r.teams||0),0),b=list.reduce((n,r)=>n+(r.bad||0),0);weeks.push({name:w+"주차",n:list.length,teams:t,bad:b,rate:rate(b,t)});}
 const months=Array.from({length:12},(_,i)=>{const m=year+"-"+String(i+1).padStart(2,"0"),a=add(stats.checks,s=>s.m===m);return {name:i+1+"월",...a,rate:rate(a.bad,a.teams)};});
 const y=add(stats.checks,s=>s.m.startsWith(year)),total=line(()=>true),done=statuses[2].all,all=statuses.reduce((n,s)=>n+s.all,0);
 return {month,total,open:all-done,closed:all?(done/all*100).toFixed(1)+"%":"",
  themes:themes.map(t=>({...t,...line(s=>s.kind===t.kind&&s.theme===t.name)})),trades:trades.map(t=>({name:t||"미입력",...line(s=>s.trade===t)})),
  statuses,weeks,months,year:{...y,rate:rate(y.bad,y.teams)},rows,issues};
}
globalThis.EHSThemeData=Object.freeze({ORDER,DOW,STATUS,weekday,week,shortName,rate,readSheets,readTables,report,linked,weekly});
})();

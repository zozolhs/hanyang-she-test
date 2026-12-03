(()=>{"use strict";
const modules=Object.freeze([{id:"safety",label:"안전 · 위험성평가",children:[],reserved:[]},{id:"nonconformity",label:"안전 · 부적합관리",children:[],reserved:[]},{id:"recurrence",label:"안전 · 재발방지",children:[],reserved:[]},{id:"health",label:"보건 · 건강검진 변환기",children:[],reserved:[]},{id:"health_followup",label:"보건 · 유소견자 관리",children:[],reserved:[]},{id:"roster",label:"근로자 연명부",children:["근로자 정보","교육이력 조회"],reserved:[]},{id:"education",label:"교육관리 및 일정",children:["교육일정","교육이력","정기안전교육","교육 보고서"],reserved:[]}]);
const roles={admin:"관리자",viewer_admin:"조회관리자",worker:"일반 사용자",super_admin:"최고관리자"};
const label=["제한","열람","수정"];
function level(p,m,role){if(role==="super_admin")return 2;if(m==="health_followup"&&!Object.hasOwn(p||{},m))return role==="admin"&&p?.health===true&&p?.health_write===true?2:0;return p?.[m]===true?(role==="admin"&&p?.[m+"_write"]===true?2:1):0;}
function normalize(draft,role){return Object.fromEntries(modules.flatMap(({id:m})=>[[m,draft[m]>0&&!(role==="worker"&&["nonconformity","recurrence","health_followup"].includes(m))],[m+"_write",role==="admin"&&draft[m]===2]]));}
function copyFrom(p,role){return Object.fromEntries(modules.map(({id:m})=>[m,level(p,m,role)]));}
function preset(name,role){return Object.fromEntries(modules.map(({id:m})=>[m,name==="none"?0:m==="health_followup"?(name==="health"&&role==="admin"?2:0):name==="read"||role!=="admin"?1:name==="all"?2:({safety:"safety",health:"health",education:"education",roster:"roster"}[name]===m?2:1)]));}
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function button(text,fn,cls){const b=el("button",text,cls);b.type="button";b.onclick=fn;return b;}
function summary(m,checks,role){const n=role==="super_admin"?2:checks[m].view.checked?(role==="admin"&&checks[m].write.checked?2:1):0;return label[n];}
function bindSummary(m,checks,role,cell){const t=el("span",undefined,"perm-v2-level");const keys=m==="safety"?["safety","nonconformity","recurrence"]:m==="health"?["health","health_followup"]:[m];const update=()=>{const levels=keys.map(k=>summary(k,checks,role.value));t.textContent=levels.every(x=>x===levels[0])?levels[0]:"혼합";t.dataset.level=t.textContent;};cell.append(t);for(const k of keys){checks[k].view.addEventListener("change",update);checks[k].write.addEventListener("change",update);}role.addEventListener("change",update);update();return update;}
function openEditor({user,users,checks,role,onApply,allowed}){
 if(!allowed()||user.role==="super_admin")return;
 const d=el("dialog",undefined,"perm-v2-dialog");const draft=Object.fromEntries(modules.map(({id:m})=>[m,checks[m].view.checked?(checks[m].write.checked&&role.value==="admin"?2:1):0]));const heading=el("h3",user.name+" · "+roles[role.value]);const description=el("p","대분류별 권한을 빠르게 설정합니다. 현재 공동 데이터 경로를 사용하는 하위 기능은 연동 검증 전까지 묶어서 표시합니다.","perm-v2-note");
 const toolbar=el("div",undefined,"perm-v2-tools");const body=el("div",undefined,"perm-v2-groups");
 function render(){body.replaceChildren();for(const g of modules){const section=el("details",undefined,"perm-v2-group");section.open=true;section.append(el("summary",g.label+" · "+label[draft[g.id]]));const buttons=el("div",undefined,"perm-v2-tools");for(let v=0;v<3;v++){const b=button(label[v],()=>{draft[g.id]=v;render();});b.disabled=v===2&&role.value!=="admin"||v>0&&role.value==="worker"&&["nonconformity","recurrence","health_followup"].includes(g.id);b.setAttribute("aria-pressed",String(draft[g.id]===v));buttons.append(b);}section.append(buttons);for(const c of g.children)section.append(el("p",c+" · "+label[draft[g.id]],"perm-v2-child"));for(const c of g.reserved)section.append(el("p",c+" · 최고관리자 전용 (세부 권한 검증 대기)","perm-v2-note"));body.append(section);}for(const [group,desc] of [["자료실","현장기준·공지사항 열람: 승인 계정 공통 / 공지 관리: 최고관리자"],["커뮤니티","기존 승인 계정 게시판 정책 유지"],["실적 · 통계","개발중 / 최고관리자 전용"]]){const section=el("section",undefined,"perm-v2-group");section.append(el("strong",group),el("p",desc,"perm-v2-note"));body.append(section);}}
 const applyPreset=name=>{Object.assign(draft,preset(name,role.value));render();};
 toolbar.append(button("전체 제한",()=>applyPreset("none")),button("전체 열람",()=>applyPreset("read")));
 const all=button("전체 수정",()=>applyPreset("all"));all.disabled=role.value!=="admin";toolbar.append(all);
 const select=el("select");select.setAttribute("aria-label","업무 권한 프리셋");select.add(new Option("업무별 프리셋",""));for(const [id,title] of [["safety","안전 담당"],["health","보건 담당"],["roster","연명부 담당"],["education","교육 담당"],["read","모바일 조회"]])select.add(new Option(title,id));select.onchange=()=>{if(select.value)applyPreset(select.value);select.value="";};
 const copy=el("select");copy.setAttribute("aria-label","권한 복사할 계정");copy.add(new Option("다른 계정 권한 복사",""));for(const u of users.filter(x=>x.id!==user.id&&x.role!=="super_admin"&&x.status==="approved"))copy.add(new Option(u.name+" · "+roles[u.role],u.id));copy.onchange=()=>{const u=users.find(x=>x.id===copy.value);if(u){const levels=copyFrom(u.permissions,u.role);for(const m of modules)draft[m.id]=Math.min(levels[m.id],role.value==="admin"?2:1);render();}copy.value="";};
 toolbar.append(select,copy);const actions=el("div",undefined,"perm-v2-tools");const close=()=>{d.close();d.remove();};actions.append(button("취소",close),button("선택 적용 (저장 전)",()=>{if(!allowed())return close();const p=normalize(draft,role.value);for(const {id:m} of modules){checks[m].view.checked=p[m];checks[m].write.checked=p[m+"_write"];checks[m].view.dispatchEvent(new Event("change"));checks[m].write.dispatchEvent(new Event("change"));}onApply();close();},"perm-v2-primary"));
 d.addEventListener("cancel",e=>{e.preventDefault();close();});const reset=()=>close();document.addEventListener("she:session-reset",reset,{once:true});d.addEventListener("close",()=>{document.removeEventListener("she:session-reset",reset);d.remove();},{once:true});d.append(heading,description,toolbar,body,actions);document.body.append(d);render();d.showModal();
}
async function request(action,data={}){
 const verified=await window.SHESEC.guard("admin",true);
 if(!verified?.ok||verified.profile?.role!=="super_admin")throw Error("최고관리자 권한이 필요합니다.");
 const key="she_v24_opaque_session_test",token=sessionStorage.getItem(key);
 if(!token)throw Error("로그인이 필요합니다.");
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
 try{
 const res=await fetch("https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-permission-v2",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action,...data}),credentials:"omit",cache:"no-store",signal:ctl.signal});
 const result=await res.json();
 if(sessionStorage.getItem(key)!==token)throw Error("로그인 세션이 변경되었습니다.");
 if(!res.ok)throw Error(result.error||"서버 요청 실패");
 return result;
 }finally{clearTimeout(timer);}
}
async function list(){const r=await request("list");return (r.users||[]).map(u=>({...u,server_now:r.server_now}));}
async function save(user,role,status,permissions){return request("save",{account_id:user.id,expected_updated_at:user.updated_at,role,status,permissions});}
window.SHEPermissionV2=Object.freeze({modules,level,normalize,copyFrom,preset,bindSummary,openEditor,list,save});
})();
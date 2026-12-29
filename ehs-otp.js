/* 구글 OTP 화면: 로그인 2단계, 내 OTP 설정, 최고관리자 OTP 관리.
 * 로그인에 OTP가 필요하거나 설정을 열 때만 불러온다. 판단과 확인은 모두 서버(she-v24-auth)가 하고,
 * 이 파일은 서버가 준 단계를 보여 주고 입력값을 돌려주기만 한다. */
(()=>{
"use strict";
if(window.EHSOtp)return;
const css=document.createElement("link");css.rel="stylesheet";css.href="./ehs-otp.css?v=20261230-otp1";document.head.append(css);
const cssReady=new Promise(done=>{css.onload=css.onerror=done;setTimeout(done,3000);});
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const button=(text,cls,onclick)=>{const b=make("button",cls,text);b.type="button";if(onclick)b.onclick=onclick;return b;};
const day=v=>{const d=new Date(v||"");return Number.isFinite(d.getTime())?d.toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"}):"—";};
const onPhone=()=>window.matchMedia("(pointer:coarse) and (max-width:900px)").matches;

function dialog(label){
  const back=make("div","ehs-otp-back"),box=make("section","ehs-otp-box");
  back.setAttribute("role","dialog");back.setAttribute("aria-modal","true");back.setAttribute("aria-label",label);
  back.append(box);document.body.append(back);
  const before=document.activeElement,others=[...document.body.children].filter(n=>n!==back&&!n.inert);
  others.forEach(n=>{n.inert=true;});
  return {box,close(){back.remove();others.forEach(n=>{n.inert=false;});before?.focus?.();},
    show(title,lead,...nodes){
      const h=make("h2","",title);h.tabIndex=-1;
      box.replaceChildren(h,...(lead?[make("p","ehs-otp-lead",lead)]:[]),...nodes);box.scrollTop=0;
      // On a phone the keyboard would cover the registration steps.
      ((onPhone()&&box.querySelector(".ehs-otp-steps")?null:box.querySelector("input:not([type=checkbox])"))||h).focus({preventScroll:true});
    }};
}
function message(){const m=make("p","ehs-otp-msg");m.setAttribute("role","alert");return m;}
function codeField(text="OTP 번호 6자리"){
  const label=make("label","ehs-otp-field",text),input=make("input","ehs-otp-code");
  input.inputMode="numeric";input.autocomplete="one-time-code";input.maxLength=7;input.name="otp";
  input.oninput=()=>{const v=input.value.replace(/\D/g,"").slice(0,6);if(v!==input.value)input.value=v;};
  label.append(input);return {label,input};
}
function passwordField(){
  const label=make("label","ehs-otp-field","현재 비밀번호"),input=make("input");
  input.type="password";input.autocomplete="current-password";input.maxLength=128;label.append(input);return {label,input};
}
function check(text,checked=false){
  const label=make("label","ehs-otp-check"),input=make("input");input.type="checkbox";input.checked=checked;
  label.append(input,make("span","",text));return {label,input};
}
// 앱 번호와 비상 코드를 한 칸에서 바꿔 가며 받는다. value()는 서버로 보낼 값이다.
function proofField(){
  const wrap=make("div"),{label,input}=codeField();let backup=false;
  const swap=button("휴대폰이 없어요. 비상 코드 쓰기","ehs-otp-link",()=>{
    backup=!backup;input.value="";
    label.firstChild.textContent=backup?"비상 코드 10자리":"OTP 번호 6자리";
    input.className=backup?"":"ehs-otp-code";input.inputMode=backup?"text":"numeric";input.maxLength=backup?14:7;
    input.autocomplete=backup?"off":"one-time-code";input.placeholder=backup?"예: ABCDE-23456":"";
    input.oninput=backup?null:()=>{const v=input.value.replace(/\D/g,"").slice(0,6);if(v!==input.value)input.value=v;};
    swap.textContent=backup?"OTP 번호로 확인하기":"휴대폰이 없어요. 비상 코드 쓰기";input.focus();
  });
  wrap.append(label);
  return {wrap,swap,input,value:()=>backup?{otp_backup:input.value.trim()}:{otp_code:input.value.trim()}};
}
function form(nodes,submitText,onsubmit,{cancel,cancelText="취소"}={}){
  const f=make("form"),msg=message(),row=make("div","ehs-otp-row"),ok=make("button","ehs-otp-main",submitText);ok.type="submit";
  row.append(ok);if(cancel)row.append(button(cancelText,"",cancel));
  f.noValidate=true;f.append(...nodes,msg,row);
  f.onsubmit=async e=>{
    e.preventDefault();if(ok.disabled)return;ok.disabled=true;msg.textContent="";const text=ok.textContent;ok.textContent="확인 중";
    try{await onsubmit();}
    catch(err){msg.textContent=err?.message||"확인하지 못했습니다. 다시 시도하세요.";const i=f.querySelector("input:not([type=checkbox]):not([type=password])");if(i){i.value="";i.focus();}}
    finally{ok.disabled=false;ok.textContent=text;}
  };
  return f;
}
let qrPending=null;
function qrLibrary(){
  if(window.qrcode)return Promise.resolve(window.qrcode);
  return qrPending||=new Promise((resolve,reject)=>{
    const s=document.createElement("script");s.src="./vendor/qrcode-generator-1.4.4.js";
    s.onload=()=>window.qrcode?resolve(window.qrcode):reject(Error("QR"));s.onerror=()=>{s.remove();reject(Error("QR"));};document.head.append(s);
  }).finally(()=>{qrPending=null;});
}
// QR은 이 브라우저 안에서만 그린다. 비밀값을 바깥 QR 서비스로 보내지 않는다.
async function drawQr(host,uri){
  try{
    const make2=await qrLibrary(),qr=make2(0,"L");qr.addData(uri);qr.make();
    const n=qr.getModuleCount(),NS="http://www.w3.org/2000/svg",svg=document.createElementNS(NS,"svg"),path=document.createElementNS(NS,"path");
    let d="";for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))d+="M"+(c+4)+" "+(r+4)+"h1v1h-1z";
    svg.setAttribute("viewBox","0 0 "+(n+8)+" "+(n+8));svg.setAttribute("class","ehs-otp-qr");svg.setAttribute("role","img");svg.setAttribute("aria-label","OTP 등록 QR 코드");svg.setAttribute("shape-rendering","crispEdges");
    path.setAttribute("d",d);path.setAttribute("fill","#0f172a");svg.append(path);host.replaceChildren(svg);
  }catch{host.textContent="QR을 그리지 못했습니다. 아래 등록 키를 앱에 직접 입력하세요.";}
}
async function copy(text,b){
  const label=b.textContent;
  try{await navigator.clipboard.writeText(text);b.textContent="복사됨";}
  catch{b.textContent="복사 안 됨. 직접 적어 주세요";}
  setTimeout(()=>{b.textContent=label;},2000);
}
function setupSteps(data){
  const list=make("ol","ehs-otp-steps");
  const step=(n,title)=>{const li=make("li"),body=make("div");li.append(make("span","ehs-otp-num",String(n)),body);body.append(make("strong","",title));list.append(li);return body;};
  const link=(text,href)=>{const a=make("a","",text);a.href=href;a.target="_blank";a.rel="noopener noreferrer";return a;};
  step(1,"휴대폰에 Google OTP 앱을 설치하세요. (무료)").append(
    link("안드로이드","https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2"),
    link("아이폰","https://apps.apple.com/app/google-authenticator/id388497605"));
  const phone=onPhone(),add=step(2,phone?"아래 버튼으로 앱에 등록하세요.":"앱에서 + 를 누르고 QR 코드를 스캔하세요.");
  const qr=make("div"),key=make("div","ehs-otp-key"),spaced=data.secret.replace(/(.{4})(?=.)/g,"$1 ");
  key.append(make("code","",spaced),button("키 복사","",e=>void copy(data.secret,e.currentTarget)));
  const more=make("details");
  if(phone){
    const open=make("a","ehs-otp-add","Google OTP 앱에 등록");open.href=data.uri;add.append(open);
    more.append(make("summary","","버튼이 안 되면"),make("p","","앱에서 + → 설정 키 입력을 누르고 아래 키를 붙여 넣으세요. 다른 기기 화면에서 하는 중이면 QR을 스캔해도 됩니다."),key,qr);
  }else{
    add.append(qr);more.append(make("summary","","QR 스캔이 안 되면"),make("p","","앱에서 + → 설정 키 입력을 누르고 아래 키를 넣으세요."),key);
  }
  add.append(more);void drawQr(qr,data.uri);
  step(3,"앱에 나온 ‘한양EHS’ 번호를 입력하세요.");
  return list;
}
function showCodes(d,codes,submitText,done){
  const list=make("ul","ehs-otp-codes");for(const c of codes)list.append(make("li","",c));
  const saved=check("비상 코드를 따로 보관했습니다."),row=make("div","ehs-otp-row");row.style.marginBottom="14px";
  row.append(button("코드 복사","",e=>void copy(codes.join("\n"),e.currentTarget)));
  if(!onPhone())row.append(button("파일로 저장","",()=>{
    const a=make("a"),url=URL.createObjectURL(new Blob(["한양EHS 비상 코드 (각각 한 번만 사용)\r\n\r\n"+codes.join("\r\n")+"\r\n"],{type:"text/plain;charset=utf-8"}));
    a.href=url;a.download="한양EHS_비상코드.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }));
  const f=form([list,row,saved.label],submitText,async()=>{if(!saved.input.checked)throw Error("비상 코드를 보관한 뒤 확인란을 눌러 주세요.");await done();});
  d.show("비상 코드를 보관하세요","휴대폰을 잃어버리거나 바꿨을 때 OTP 번호 대신 씁니다. 코드마다 한 번만 쓸 수 있고, 이 화면을 닫으면 다시 볼 수 없습니다.",f);
}

// 로그인 2단계. first: 서버가 준 첫 단계, send(값): 같은 아이디·비밀번호로 다시 로그인 요청.
async function login(first,send){
  await cssReady;
  const d=dialog("OTP 확인");
  return new Promise((resolve,reject)=>{
    let remember=false;
    const finish=r=>{d.close();resolve({result:r,remember});};
    const cancel=()=>{d.close();reject(Error("로그인을 취소했습니다."));};
    const extra=()=>remember?{otp_remember:true}:{};
    const next=r=>{if(r.otp)render(r);else finish(r);};
    const rememberBox=r=>r.trust_days>0?check("이 기기에서는 "+r.trust_days+"일 동안 묻지 않기 (공용 PC에서는 선택하지 마세요)"):null;
    function render(r){
      if(r.otp==="code"){
        const p=proofField(),keep=rememberBox(r);
        const f=form([p.wrap,...(keep?[keep.label]:[])],"로그인",async()=>{remember=!!keep?.input.checked;next(await send({...p.value(),...extra()}));},{cancel});
        f.append(p.swap);d.show("OTP 번호 확인","휴대폰의 Google OTP 앱에 나온 ‘한양EHS’ 번호를 입력하세요.",f);
      }else if(r.otp==="setup"){
        const c=codeField(),keep=rememberBox(r);
        d.show("Google OTP 등록","이 계정은 비밀번호와 OTP 번호를 함께 써야 합니다. 등록은 처음 한 번만 합니다.",setupSteps(r),
          form([c.label,...(keep?[keep.label]:[])],"등록하고 계속",async()=>{remember=!!keep?.input.checked;next(await send({otp_code:c.input.value.trim(),...extra()}));},{cancel}));
      }else if(r.otp==="codes")showCodes(d,r.backup_codes,"로그인",async()=>next(await send({otp_pass:r.otp_pass,...extra()})));
      else{d.close();reject(Error("지원하지 않는 로그인 단계입니다. 화면을 새로고침하세요."));}
    }
    render(first);
  });
}

// 내 OTP 설정. api(action,data): 로그인된 세션으로 서버 호출.
async function settings(api){
  await cssReady;
  const d=dialog("내 OTP 설정"),close=()=>d.close();
  const confirmForm=(st,text,action)=>{
    const pw=passwordField(),p=st.enrolled?proofField():null;
    const f=form([pw.label,...(p?[p.wrap]:[])],text,async()=>action({password:pw.input.value,...(p?p.value():{})}),{cancel:()=>void home(),cancelText:"뒤로"});
    if(p)f.append(p.swap);return f;
  };
  const register=st=>d.show(st.enrolled?"새 휴대폰에 다시 등록":"OTP 등록","본인 확인을 위해 "+(st.enrolled?"비밀번호와 지금 쓰는 OTP 번호를":"비밀번호를")+" 입력하세요.",confirmForm(st,"다음",async proof=>{
    const s=await api("otp_begin",proof),c=codeField();
    d.show("Google OTP 등록",st.enrolled?"새 번호를 확인하면 예전 휴대폰의 번호와 비상 코드는 더 이상 쓸 수 없습니다.":"",setupSteps(s),
      form([c.label],"등록",async()=>{const r=await api("otp_confirm",{otp_code:c.input.value.trim()});showCodes(d,r.backup_codes,"완료",async()=>home("OTP를 등록했습니다. 다음 로그인부터 번호를 묻습니다."));},{cancel:()=>void home(),cancelText:"취소"}));
  }));
  async function home(done){
    d.show("내 OTP","불러오는 중입니다.",button("닫기","",close));
    let st;try{st=await api("otp_status");}catch(e){d.show("내 OTP",e.message||"불러오지 못했습니다.",button("닫기","",close));return;}
    const facts=make("dl","ehs-otp-facts"),fact=(k,v)=>{const r=make("div");r.append(make("dt","",k),make("dd","",v));facts.append(r);};
    fact("상태",st.enrolled?"사용 중 ("+day(st.enrolled_at)+" 등록)":"등록 안 함");
    if(st.enrolled){fact("남은 비상 코드",st.backup_left+"개");if(st.trust_days)fact("번호를 묻지 않는 기기",st.devices+"대");}
    const list=make("div","ehs-otp-list"),msg=message();msg.classList.add("is-ok");msg.textContent=done||"";
    if(!st.enabled)facts.append(make("p","","최고관리자가 OTP 사용을 켜면 등록할 수 있습니다."));
    else if(!st.enrolled)list.append(button("OTP 등록하기","ehs-otp-main",()=>register(st)));
    else{
      list.append(button("새 휴대폰에 다시 등록","",()=>register(st)),
        button("비상 코드 새로 만들기","",()=>d.show("비상 코드 새로 만들기","새로 만들면 예전 비상 코드는 쓸 수 없습니다.",confirmForm(st,"새로 만들기",async p=>{const r=await api("otp_codes",p);showCodes(d,r.backup_codes,"완료",async()=>home());}))));
      if(st.devices)list.append(button("기억된 기기 모두 지우기","",async()=>{try{await api("otp_forget_devices");await home("모든 기기에서 다시 번호를 묻습니다.");}catch(e){msg.classList.remove("is-ok");msg.textContent=e.message;}}));
      if(!st.required)list.append(button("OTP 끄기","ehs-otp-danger",()=>d.show("OTP 끄기","끄면 비밀번호만으로 로그인합니다.",confirmForm(st,"끄기",async p=>{await api("otp_disable",p);await home("OTP를 껐습니다.");}))));
    }
    list.append(button("닫기","",close));d.show("내 OTP","",facts,msg,list);
  }
  return home();
}

// 최고관리자 화면. host: 빈 section, api: 위와 같음.
function admin(host,api,{onPolicy}={}){
  host.className="ehs-otp-panel";
  const head=make("div","ehs-otp-head"),status=make("p","ehs-otp-status"),set=make("fieldset"),wrap=make("div","ehs-otp-tablewrap");
  status.setAttribute("role","status");let data=null,me=false;
  const select=(text,items)=>{const l=make("label","",text),s=make("select");for(const [v,t] of items)s.add(new Option(t,v));l.append(s);set.append(l);return s;};
  const on=select("OTP 로그인",[["false","사용 안 함"],["true","사용"]]);
  const scope=select("꼭 써야 하는 사람",[["editors","최고관리자와 연명부 수정 권한자"],["all","모든 계정"],["optional","없음 (원하는 사람만)"]]);
  const days=select("같은 기기에서 다시 묻기",[["30","30일마다"],["7","7일마다"],["0","로그인할 때마다"]]);
  const save=button("저장","ehs-otp-main",()=>void savePolicy());set.append(save);
  head.append(make("strong","","OTP 관리"),button("새로고침","",()=>void load()),button("닫기","",()=>{host.hidden=true;}));
  host.replaceChildren(head,set,status,wrap);
  // 본인이 OTP를 쓰고 있으면 정책 변경과 초기화에 본인 번호를 한 번 더 확인한다.
  async function proven(title,lead,run){
    await cssReady;const d=dialog(title),p=me?proofField():null;
    const f=form(p?[p.wrap]:[],"확인",async()=>{const r=await run(p?p.value():{});d.close();paint(r);},{cancel:()=>d.close()});
    if(p)f.append(p.swap);d.show(title,lead,f);
  }
  function savePolicy(){
    const next={enabled:on.value==="true",scope:scope.value,trust_days:Number(days.value)};
    const lead=!next.enabled?"모든 계정이 비밀번호만으로 로그인하게 됩니다. 등록된 OTP는 지우지 않습니다."
      :next.scope==="optional"?"원하는 사람만 등록해서 씁니다.":"대상자는 다음 로그인 때 OTP 등록 화면이 나옵니다. 지금 접속 중인 사람은 끊기지 않습니다.";
    return proven("OTP 설정을 저장할까요?",lead,async proof=>{const r=await api("otp_set_policy",{...next,...proof});onPolicy?.(r.enabled===true);return r;});
  }
  function paint(r){
    data=r;on.value=String(r.enabled===true);scope.value=r.scope;days.value=String(r.trust_days);
    const list=r.accounts||[],mine=window.SHESEC?.profile?.id;me=!!list.find(a=>a.id===mine)?.enrolled_at;
    const need=a=>r.scope==="all"||r.scope==="editors"&&a.editor;
    const target=list.filter(need);
    status.textContent=!r.key_ready?"서버에 암호화 키가 없어 아직 켤 수 없습니다."
      :(r.enabled?"사용 중":"사용 안 함")+" · 꼭 써야 하는 "+target.length+"명 중 "+target.filter(a=>a.enrolled_at).length+"명 등록 · 전체 "+list.length+"명 중 "+list.filter(a=>a.enrolled_at).length+"명 등록";
    const table=make("table"),tr=table.createTHead().insertRow();for(const t of ["성명","부서","대상","OTP","비상 코드","기억된 기기","휴대폰 분실 · 변경"])tr.append(make("th","",t));
    const body=table.createTBody();
    for(const a of list){
      const row=body.insertRow(),cell=(t,c)=>{const td=row.insertCell();td.textContent=t;if(c)td.className=c;return td;};
      cell(a.name+" ("+a.login_id+")");cell(a.department||"—");cell(need(a)?"필수":"선택");
      cell(a.enrolled_at?day(a.enrolled_at)+" 등록":"등록 안 함",a.enrolled_at?"ehs-otp-yes":need(a)?"ehs-otp-no":"");
      cell(a.enrolled_at?a.backup_left+"개":"—");cell(a.enrolled_at?a.devices+"대":"—");
      const last=cell("");
      if(!a.enrolled_at)last.textContent="—";
      else if(a.id===mine)last.textContent="본인은 ‘내 OTP’에서 변경";
      else last.append(button("OTP 초기화","ehs-otp-danger",()=>void proven(a.name+" OTP를 초기화할까요?","등록을 지우고 접속을 끊습니다. "+(need(a)?"다음 로그인 때 새 휴대폰으로 다시 등록합니다. ":"")+"본인이 요청한 것이 맞는지 먼저 확인하세요.",proof=>api("otp_reset",{account_id:a.id,...proof}))));
    }
    wrap.replaceChildren(table);
  }
  async function load(){
    status.textContent="불러오는 중입니다.";
    try{paint(await api("otp_overview"));}catch(e){status.textContent="불러오지 못했습니다. "+(e.message||"");}
  }
  return {load,clear(){data=null;me=false;wrap.replaceChildren();status.textContent="";host.hidden=true;}};
}
window.EHSOtp=Object.freeze({login,settings,admin});
})();

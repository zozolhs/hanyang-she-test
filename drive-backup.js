/* 설정 > 구글 드라이브 백업 (최고관리자). 연결 만들기, 상태 확인, 받은 백업 파일 확인. */
(function(){"use strict";
 const make=(tag,text,css)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(css)n.style.cssText=css;return n;};
 const BUTTON="padding:8px 14px;border:1px solid #cbd5e1;border-radius:7px;background:white;color:#16286e;font-weight:700",MAIN=BUTTON+";background:#16286e;border-color:#16286e;color:white";
 const button=(text,fn,main)=>{const b=make("button",text,main?MAIN:BUTTON);b.type="button";b.onclick=fn;return b;};
 const time=v=>new Date(v).toLocaleString("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"});
 const size=n=>n>=1048576?(n/1048576).toFixed(1)+"MB":Math.ceil((n||0)/1024)+"KB";
 const phone=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
 const DAY=86400000;
 window.EHSDriveBackupPanel=function(anchor,allowed){
  const Core=window.EHSDriveBackup,api=(action,data)=>window.SHESEC.edge("she-v24-backup",{json:{action,...data},timeoutMs:30000,failMessage:"백업 서버에 연결하지 못했습니다."});
  const panel=make("section","","border:1px solid #bfdbfe;border-radius:12px;background:#fff;padding:16px;margin:12px 0;font-size:14px;line-height:1.6");
  panel.id="sheDriveBackup";panel.hidden=true;
  const head=make("div","","display:flex;align-items:center;gap:8px"),title=make("strong","구글 드라이브 백업","flex:1;font-size:16px");
  const body=make("div"),note=make("p","","margin:8px 0 0;font-weight:700");note.setAttribute("role","status");
  head.append(title,button("닫기",()=>close()));panel.append(head,body,note);anchor.after(panel);
  let serial=0,busy=false;
  const say=(t,bad)=>{note.textContent=t||"";note.style.color=bad?"#b42318":"#166534";};
  const row=(...n)=>{const d=make("div","","display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px");d.append(...n);return d;};
  async function run(fn){if(busy)return;busy=true;say("");const n=serial;try{await fn();}catch(e){if(n===serial)say(e.message||"다시 시도하세요.",true);}finally{busy=false;}}

  function paint(link){
   body.replaceChildren();
   if(!link)body.append(make("p","아직 연결되지 않았습니다. 연결하면 매일 새벽 업무 기록과 첨부 파일 사본을 구글 드라이브에 잠가서 저장합니다."));
   else{
    const r=link.last_result||{},late=!link.last_at?Date.now()-new Date(link.created_at)>2*DAY:Date.now()-new Date(link.last_at)>2*DAY;
    body.append(make("p",link.last_at?"마지막 백업: "+time(link.last_at)+(late?" — 이틀 넘게 백업이 없습니다. 구글 시트 'EHS 백업 현황'을 확인하세요.":""):"연결을 만들었습니다. 구글 시트에서 자동 백업을 시작하면 여기에 결과가 나옵니다.","margin:8px 0 0;font-weight:700;color:"+(late?"#b42318":"#1c2740")));
    if(link.last_at)body.append(make("p","업무 기록 "+(r.rows||0).toLocaleString("ko-KR")+"행("+size(r.bytes)+"), 첨부 "+(r.files||0)+"개"+(r.files_left?" 중 "+r.files_left+"개는 이어서 저장 중":"")+", 보관 중인 백업 "+(r.kept||0)+"일치","margin:4px 0 0"));
    if(link.error_at)body.append(make("p","최근 실패: "+time(link.error_at)+" — "+(link.error||""),"margin:4px 0 0;color:#b42318"));
   }
   if(phone()){body.append(make("p","연결 만들기와 백업 파일 확인은 PC에서 할 수 있습니다.","margin:8px 0 0"));return;}
   const tools=row(button(link?"새로 연결하기":"연결 만들기",()=>begin(!!link),!link));
   if(link)tools.append(button("백업 파일 확인",check),button("백업 중지",()=>{if(confirm("드라이브 백업을 중지할까요? 이미 저장한 파일은 드라이브에 그대로 남습니다."))void run(async()=>{paint((await api("revoke")).link);say("백업을 중지했습니다.");});}));
   body.append(tools);
  }
  // 1단계 복구 열쇠 저장, 2단계 연결 키 만들기. 열쇠를 저장했다고 확인해야 연결 키가 나온다.
  function begin(replace){
   if(replace&&!confirm("새로 연결하면 지금 연결은 바로 끊기고, 앞으로의 백업은 새 복구 열쇠로만 열립니다. 지금까지의 백업을 열려면 예전 열쇠도 계속 보관해야 합니다. 계속할까요?"))return;
   void run(async()=>{
    const n=serial,keys=await Core.createKeys();if(n!==serial)return;
    const day=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"}),url=URL.createObjectURL(new Blob(["\ufeff"+Core.keyFile(keys.privateKey,day)],{type:"text/plain;charset=utf-8"}));
    const save=()=>{const a=make("a");a.href=url;a.download="EHS_백업_복구열쇠_"+day+".txt";a.click();};
    const ok=make("input");ok.type="checkbox";const label=make("label");label.append(ok," 복구 열쇠 파일을 저장했고, 잃어버리면 백업을 열 수 없다는 것을 확인했습니다.");
    const next=button("연결 키 만들기",()=>void run(async()=>{const r=await api("create",{public_key:keys.publicKey});URL.revokeObjectURL(url);if(n===serial)showKey(r);}),true);const gate=()=>{next.disabled=!ok.checked;next.style.opacity=ok.checked?"":".45";};gate();ok.onchange=gate;
    body.replaceChildren(make("p","1. 방금 내려받은 복구 열쇠 파일을 PC와 USB 등 두 곳에 보관하세요. 백업을 여는 유일한 열쇠이며, 서버와 드라이브에는 없습니다."),row(button("다시 내려받기",save)),row(label),row(next,button("취소",()=>{URL.revokeObjectURL(url);void load();})));
    save();
   });
  }
  function showKey(r){
   const box=make("input","","width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:7px;font-family:monospace");box.readOnly=true;box.value=r.key;box.setAttribute("aria-label","연결 키");
   body.replaceChildren(make("p","2. 아래 연결 키를 복사해 구글 시트 'EHS 백업 현황'의 EHS 백업 > 자동 백업 시작에 붙여 넣으세요. 이 화면을 닫으면 다시 볼 수 없습니다."),box,row(button("키 복사",()=>void run(async()=>{box.select();await navigator.clipboard.writeText(r.key);say("복사했습니다.");}),true),button("완료",()=>{paint(r.link);say("");})));
  }
  function check(){
   const zip=make("input"),key=make("input");zip.type=key.type="file";zip.multiple=true;zip.accept=".zip";key.accept=".txt";
   const a=make("label","백업 파일(zip) "),b=make("label","복구 열쇠 파일 ");a.append(zip);b.append(key);
   body.replaceChildren(make("p","드라이브의 업무 기록 파일을 내려받아 고르면, 열리는지와 내용이 저장할 때와 같은지 이 PC 안에서만 확인합니다. 어디로도 보내지 않습니다."),row(a),row(b),row(button("확인하기",()=>void run(async()=>{
    if(!zip.files.length||!key.files.length)throw Error("백업 파일과 복구 열쇠를 모두 고르세요.");
    say("확인 중…");const n=serial,m=await Core.verify(await Promise.all([...zip.files].map(f=>f.arrayBuffer())),await Core.readKey(await key.files[0].text()));if(n!==serial)return;
    const t=m.tables;say("정상입니다. "+time(m.at)+" 백업, 표 "+Object.keys(t).length+"개 "+Object.values(t).reduce((x,y)=>x+y,0).toLocaleString("ko-KR")+"행(명단 "+(t["public.she_v24_roster_workers"]||0).toLocaleString("ko-KR")+"명)이 저장할 때와 같습니다.");
   }),true),button("돌아가기",()=>void load())));
  }
  async function load(){const n=++serial;body.replaceChildren(make("p","조회 중…"));say("");try{const r=await api("status");if(n===serial&&allowed())paint(r.link);}catch(e){if(n===serial){body.replaceChildren(row(button("다시 조회",()=>void load())));say(e.message,true);}}}
  function close(){serial++;panel.hidden=true;body.replaceChildren();say("");}
  return {close,toggle(){if(panel.hidden){panel.hidden=false;void load();}else close();}};
 };
})();

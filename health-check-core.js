function sheKstToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}


    let parsedRecords = [];
    let currentFilter = "ALL";
    let currentSearch = "";
    let hcPage = 0;
    let hcPageSize = 50;
    let hcSearchTimer = null;
    let hcStatsMemo = null;
    let hcFilterMemo = null;
    const hcSearchMemo = new WeakMap();
    // Source PDF of each converted record (a File reference, not its bytes); released with the record.
    const hcSourceFiles = new WeakMap();
    // Separate in-memory lists and view state. No shared PDF or persistent storage.
    let hcMode = "legacy", hcExportBusy = false;
    const hcModes = {legacy:null,v2:null};
    function hcClearModeData(){
      hcAccessEpoch++;clearTimeout(hcSearchTimer);hcSearchTimer=null;currentSearch='';
      const search=document.getElementById('hcSearchInput');if(search)search.value='';
      const progress=document.getElementById('hcProgressLabel');if(progress)progress.textContent='변환 준비 중';
      const fill=document.getElementById('hcProgressFill');if(fill)fill.style.width='0%';
      parsedRecords=[];hcModes.legacy=hcModes.v2=null;hcStatsMemo=hcFilterMemo=null;hcPage=0;
      hcV21Render();
      const detail=document.getElementById("hcV2Detail");
      if(detail){detail.textContent="";detail.hidden=true;}
      for(const id of ["hcTableBody","hcErrorBox"]){const e=document.getElementById(id);if(e)e.textContent="";}
      for(const id of ["hcStatsGrid","hcResultCard","hcProgressWrap","hcErrorBox"]){const e=document.getElementById(id);if(e)e.style.display="none";}
    }
    function hcSwitchMode(next){
      // V2 temporarily unavailable; keep the implementation for future development.
      if(next==="v2")return;
      if(!hcRequireAccess()||hcBatchBusy||hcExportBusy||next===hcMode)return;
      if(next==="v2"&&!window.HCHealthV2){alert("신규 분석 도구를 불러오지 못했습니다.");return;}
      const progress=document.getElementById("hcProgressWrap"),error=document.getElementById("hcErrorBox");
      hcModes[hcMode]={records:parsedRecords,filter:currentFilter,search:currentSearch,page:hcPage,
        progress:progress.style.display,label:document.getElementById("hcProgressLabel").textContent,fill:document.getElementById("hcProgressFill").style.width,
        errorDisplay:error.style.display,error:error.textContent};
      hcMode=next;
      const state=hcModes[next]||{records:[],filter:"ALL",search:"",page:0,progress:"none",label:"변환 준비 중",fill:"0%",errorDisplay:"none",error:""};
      parsedRecords=state.records;currentFilter=state.filter;currentSearch=state.search;hcPage=state.page;
      hcStatsMemo=hcFilterMemo=null;clearTimeout(hcSearchTimer);
      document.getElementById("hcSearchInput").value=currentSearch;
      document.querySelectorAll(".hc-filter-btn").forEach(b=>b.classList.toggle("active",b.dataset.filter===currentFilter));
      progress.style.display=state.progress;document.getElementById("hcProgressLabel").textContent=state.label;document.getElementById("hcProgressFill").style.width=state.fill;
      error.style.display=state.errorDisplay;error.textContent=state.error;
      document.getElementById("hcModeLegacy").setAttribute("aria-selected",String(next==="legacy"));
      document.getElementById("hcModeV2").setAttribute("aria-selected",String(next==="v2"));
      document.getElementById("hcV2Notice").hidden=next!=="v2";
      const detail=document.getElementById("hcV2Detail");detail.hidden=true;detail.textContent="";
      updateStatsAndTable();
    }
    document.getElementById("hcModeLegacy").addEventListener("click",()=>hcSwitchMode("legacy"));
    document.getElementById("hcModeV2").addEventListener("click",()=>hcSwitchMode("v2"));
    // V2.1: source verdict and independent numeric analysis are separate evidence.
    const hcV21Rank={A:1,B:2,C1:3,C:4,C2:4,D1:5,D2:6,R:7};
    const hcV21Labels={A:"정상A",B:"정상B",C:"정상C2",C1:"정상C1",C2:"정상C2",D1:"질환D1",D2:"질환D2",R:"2차검진대상"};
    const hcV21Fields=["질병소견자여부","고혈압","당뇨","고지혈증","이상지질","간장질환","심전도","흉부질환","신장질환","기타","소견서여부"];
    const hcV21Patterns={"혈압":/혈\s*압/,"공복혈당":/공복혈당|혈당\s*\(식전\)/,"총콜레스테롤":/총\s*콜레스테롤/,"중성지방":/중성\s*지방/,"HDL":/HDL\s*콜레스테롤/i,"LDL":/LDL\s*콜레스테롤/i,"AST":/혈청\s*GOT|AST/i,"ALT":/혈청\s*GPT|ALT/i,"r-GTP":/감마\s*GTP|r-GTP/i,"혈색소":/혈색소량|혈색소/,"크레아티닌":/크레아티닌/,"eGFR":/신사구체여과율|eGFR/i,"요단백":/요\s*단\s*백/};
    function hcV21Highest(codes){return codes.filter(x=>hcV21Rank[x]).reduce((a,b)=>!a||hcV21Rank[b]>hcV21Rank[a]?b:a,"");}
    function hcV21Analyze(pagesText){
      const v=window.HCHealthV2.analyze(pagesText);
      const first=String(pagesText[0]||"").normalize("NFKC");
      const lines=first.split("\n");
      const issues=[],skipped=[],known=[];
      const notDone=/(?:미\s*실\s*시|미\s*검\s*사|검사\s*안\s*함|해당\s*없음|미\s*측\s*정)\s*$|(?:^|\s)(?:[-–—/]+|N\/A)\s*$/i;
      v.rows=v.rows.map(row=>{
        const x={...row};
        if(x.value==="미추출"||x.value==null||/\?/.test(String(x.value))){
          const matching=hcV21Patterns[x.name]?lines.filter(l=>hcV21Patterns[x.name].test(l)):[];
          if(matching.length&&matching.every(l=>notDone.test(l))){
            x.value="";x.grade="";x.state="미실시";skipped.push(x.name);return x;
          }
          x.value="";x.grade="";x.state="추출 실패";issues.push({name:x.name,reason:matching.length?"수치 또는 결과 추출 실패":"검사항목 또는 수치 확인 불가"});return x;
        }
        if(x.grade==="보류"){x.state="기준 확인 필요";issues.push({name:x.name,reason:"수치·판독 기준 또는 추가 정보 확인 필요"});return x;}
        const code=String(x.grade).replace(/\s*검토$/,"");
        if(hcV21Rank[code]){known.push(code);x.state="분석 완료";}
        else{x.state="기준 확인 필요";issues.push({name:x.name,reason:"지원되지 않는 판정"});}
        return x;
      });
      if(!v.rows.length)issues.push({name:"검진자료",reason:"지원되는 수치 항목을 찾지 못함"});
      // No grade is inferred from an empty or unreadable grade region.
      let sourceCodes=[],sourceEntries=[],sourceCode="",sourceStatus=v.sourceStatus;
      if(v.kind==="일반"&&sourceStatus==="기재"){
        sourceEntries=(v.sourceGrades||[]).map(s=>{const m=String(s).match(/^(D2|D1|C2|C1|C|B|A|R)\s+(.+)$/);return m?{code:m[1],desc:m[2]}:null;}).filter(Boolean);
        sourceCodes=sourceEntries.map(x=>x.code);
        sourceCode=hcV21Highest(sourceCodes);
        if(!sourceCode)sourceStatus="확인필요";
      }else if(v.kind==="특수"||v.kind==="배치전"){
        // Only an explicit personal overall verdict is used as a final verdict.
        // Item/ear-specific codes and different exam stages must not be collapsed.
        const sections=[];
        for(const p of pagesText){const t=String(p||"").normalize("NFKC");const m=t.match(/(?:특수|배치(?:전)?)\s*건\s*강\s*진\s*단\s*개\s*인\s*표\s*\(([12])차\)/);if(m||!sections.length)sections.push({stage:m?Number(m[1]):0,text:t});else sections[sections.length-1].text+="\n"+t;}
        const stage=Math.max(0,...sections.map(s=>s.stage));
        v.stage=stage||null;
        const target=sections.filter(s=>s.stage===stage).map(s=>s.text).join("\n");
        sourceEntries=[...target.matchAll(/^\s*(?:종합\s*판정(?:결과)?|최종\s*판정(?:결과)?|건강관리구분|건강\s*관리\s*구분)\s*[:：]?\s*(D2|D1|C2|C1|A|R|CN|DN)(?=\s|$)[ \t]*([^\n]*)$/gm)].map(m=>({code:m[1],desc:m[2].trim()}));
        sourceCodes=[...new Set(sourceEntries.map(x=>x.code))];
        if(sourceCodes.length===1&&hcV21Rank[sourceCodes[0]]){sourceCode=sourceCodes[0];sourceStatus="기재";}
        else if(!sourceCodes.length&&/^\s*(?:종합\s*판정(?:결과)?|최종\s*판정(?:결과)?|건강\s*관리\s*구분)[ \t]*[:：]?[ \t]*(?:미기재|미판정|[-–—])?[ \t]*$/m.test(target)&&!(v.sourceGrades||[]).length){sourceStatus="미기재";}
        else sourceStatus="확인필요";
      }
      const latestKnown=v.kind==="일반"?known:v.stage?v.rows.filter(x=>x.state==="분석 완료"&&x.name.startsWith(String(v.stage)+"차")).map(x=>String(x.grade).replace(/\s*검토$/,"")):[];
      const candidate=hcV21Highest(latestKnown);
      // A partial numeric result remains visible, but is not a verified complete result.
      const complete=Boolean(candidate)&&issues.length===0&&v.kind==="일반"&&v.hospital!=="확인필요";
      const comparable=Boolean(sourceCode&&complete);
      const comparison=sourceCode?(comparable?(candidate===sourceCode?"일치":"병원 우선"):"병원 우선(비교 불가)"):sourceStatus==="미기재"&&candidate?"자체 분석":"확인 필요";
      const finalCode=sourceCode||(sourceStatus==="미기재"?candidate:"");
      return {...v,sourceStatus,sourceEntries,sourceCodes,sourceCode,candidate,complete,comparable,comparison,finalCode,issues,skipped};
    }
    function hcMakeV2Record(pagesText,fileName){
      const v=hcV21Analyze(pagesText);
      const record=parseHealthDataFromPages(pagesText,fileName);
      const first=pagesText[0]||"";
      if(!record.근로자명&&v.kind!=="일반")record.근로자명=first.match(/이\s*름\s*([가-힣]{2,5})(?=\s|$)/)?.[1]||"";
      record.__v2=v;record.__v2Export=false;record.__v2Confirm=false;
      for(const key of hcV21Fields)record[key]="";
      record.검진결과=hcV21Labels[v.finalCode]||"판정확인필요";
      record.__gradeUncertain=!v.finalCode||(!v.sourceCode&&!v.complete);
      if(record.__gradeUncertain&&v.finalCode&&!v.sourceCode)record.검진결과="자체 "+v.finalCode+" 후보(확인 필요)";
      if(v.sourceCode){
        const disease=v.sourceEntries.filter(x=>x.code==="D1"||x.code==="D2").map(x=>x.desc).join(" ");
        if(["D1","D2"].includes(v.sourceCode)||disease){
          record.질병소견자여부="Y";
          const t=pagesText.join("\n");
          record.소견서여부=t.includes("소견서")&&t.includes("발급")?"Y":"N";
          const fieldPatterns={"고혈압":/고혈압|혈압/,"당뇨":/당뇨|혈당/,"고지혈증":/고지혈/,"이상지질":/이상지질|콜레스테롤|중성지방/,"간장질환":/간장|간기능|간질환/,"심전도":/심전도|부정맥/,"흉부질환":/폐결핵|흉부|결핵/,"신장질환":/신장|단백뇨/};
          for(const [key,pattern] of Object.entries(fieldPatterns))if(pattern.test(disease))record[key]="Y";
        }
      }
      const meta=Boolean(record.근로자명&&record.생년월일&&record.건강검진일자&&v.hospital!=="확인필요");
      const isGeneral=v.kind==="일반";
      record.__v2Export=isGeneral&&meta&&Boolean(v.sourceCode);
      // Internal calculated codes are not hospital diagnoses. Explicit reviewer confirmation
      // is required before using a complete, source-blank general result in the existing sheet.
      record.__v2Confirm=isGeneral&&meta&&v.sourceStatus==="미기재"&&v.complete&&Boolean(v.finalCode);
      if(record.__v2Confirm)record.__v2Export=true;
      // Calculated D2 is a review candidate, not a clinical disease determination.
      // It must not be sent as a confirmed disease code using this general upload template.
      if(record.__v2Confirm&&["D1","D2","R"].includes(v.finalCode)){
        record.__v2Confirm=false;record.__v2Export=false;record.__gradeUncertain=true;
        record.검진결과="자체 "+v.finalCode+" 후보(의료진 확인 필요)";
        v.issues.push({name:"최종 판정",reason:"의료진 판정 확인 필요"});
      }
      const tag=v.sourceCode?"병원 원본 판정":v.finalCode?"자체 수치 분석(병원 판정 미기재; 공식 판정 아님)":"판정 확인 필요";
      record.비고사항=[tag+" · "+v.kind, v.sourceEntries.map(x=>x.code+" "+x.desc).join(", "),v.candidate?"자체 분석 "+v.candidate:"",v.issues.length?"확인 항목: "+v.issues.map(x=>x.name).join(", "):"",!isGeneral?"분석 전용(사내 양식 미확인)":"",parseEcgStatus(pagesText.join("\n"),first,record.생년월일,record.건강검진일자)].filter(Boolean).join(" | ");
      if(!meta)v.issues.push({name:"기본정보",reason:"성명·생년월일·검진일자·병원 확인 필요"});
      return record;
    }
    function hcShowV2Detail(record){
      if(hcMode!=="v2"||!hcRequireAccess()||!record?.__v2)return;
      const d=document.getElementById("hcV2Detail"),v=record.__v2;
      d.textContent=[record.근로자명+" · "+v.hospital+" · "+v.kind+(v.stage?" "+v.stage+"차":""),"자체 분석: "+(v.candidate||"—")+" / 병원 원본: "+(v.sourceCode||v.sourceStatus)+" / 최종 반영: "+(v.finalCode||"확인 필요"),"검증: "+v.comparison+" / 출력: "+(record.__v2Confirm?"담당자 확인 후":record.__v2Export?"가능":"제외"),
        ...(v.sourceGrades?.length?["원본 항목 판정 추출: "+v.sourceGrades.join(", ")]:[]),...v.rows.map(x=>x.name+": "+(x.value||"")+" | "+(x.grade||"")+" | "+x.state+" | "+x.rule),...v.issues.map(x=>"확인: "+x.name+" — "+x.reason),...v.notes].join("\n");
      d.hidden=false;d.scrollIntoView({block:"nearest"});
    }
    function hcV21Stats(records){
      const s={total:records.length,match:0,compare:0,hospital:0,self:0,review:0,fail:0,done:0,exportable:0,byHospital:{},byGrade:{}};
      for(const r of records){const v=r.__v2;if(!v)continue;
        if(v.comparable){s.compare++;if(v.comparison==="일치")s.match++;for(const [table,key] of [[s.byHospital,v.hospital],[s.byGrade,v.sourceCode]]){const t=table[key]||(table[key]={match:0,total:0});t.total++;if(v.comparison==="일치")t.match++;}}
        if(v.sourceCode&&v.comparison!=="일치")s.hospital++;
        if(!v.sourceCode&&v.finalCode)s.self++;
        if(r.__gradeUncertain)s.review++;
        if(v.issues.some(x=>x.reason.includes("추출")||x.reason.includes("확인 불가")))s.fail++;
        if(v.finalCode&&!r.__gradeUncertain)s.done++;
        if(r.__v2Export)s.exportable++;
      }return s;
    }
    function hcV21Render(){
      const panel=document.getElementById("hcV21Summary"),detail=document.getElementById("hcV21Issues");
      if(hcMode!=="v2"||!parsedRecords.length){panel.hidden=true;detail.textContent="";document.getElementById("hcV21Counts").textContent="";return;}
      const s=hcV21Stats(parsedRecords),pct=(a,b)=>b?(100*a/b).toFixed(1)+"%":"—";
      document.getElementById("hcV21Counts").textContent="자체·병원 일치 "+s.match+"건  |  병원 우선 "+s.hospital+"건  |  자체 분석 "+s.self+"건  |  확인 필요 "+s.review+"건  |  추출 실패 "+s.fail+"건\n자체 일치율 "+pct(s.match,s.compare)+" ("+s.match+"/"+s.compare+" 비교 가능 자료)  |  판정 처리율 "+pct(s.done,s.total)+"  |  일반 엑셀 출력 가능 "+s.exportable+"건";
      const rows=parsedRecords.flatMap(r=>(r.__v2?.issues||[]).map(x=>r.근로자명+" · "+r.병원명+" · "+x.name+" — "+x.reason));
      const sub=[...Object.entries(s.byHospital),...Object.entries(s.byGrade)].map(([k,t])=>k+": "+pct(t.match,t.total)+" ("+t.match+"/"+t.total+")");
      detail.textContent=[...sub,...rows.slice(0,300),...(rows.length>300?["외 "+(rows.length-300)+"개 항목 — 대상자명 클릭 시 개별 확인"]:[])].join("\n")||"확인 항목 없음";
      panel.hidden=false;
    }

    /*
     * 접속 결정은 반드시 서버 master 행의 승인 상태·역할·permissions.health를 기준으로 함.
     * sessionStorage 값은 브라우저 내비게이션 상태이며 신뢰 가능한 서버 인증 토큰이 아님.
     * 운영 배포 시 Supabase Auth + RLS/서버 측 검증을 추가로 반드시 적용할 것.
     */
    const SHE_USER_SESSION = "hy_logged_user_session_v15";
    const SHE_HEALTH_SESSION = "hy_health_manager_verified";
    const hcAccess = { allowed: false, writable: false, super: false, checking: false, lastChecked: 0 };
    let hcAccessEpoch=0,hcVerifiedToken=null,hcVerifiedAccount=null;
    function hcToken(){try{return sessionStorage.getItem('she_v24_opaque_session_test');}catch{return null;}}
    function hcWorkCurrent(epoch,write=false){return epoch===hcAccessEpoch&&hcAccess.allowed&&!!hcVerifiedToken&&hcVerifiedToken===hcToken()&&(!write||hcAccess.writable);}
    function hcAssertWorkCurrent(epoch,write=false){if(!hcWorkCurrent(epoch,write))throw Error('보건 접근 권한 또는 로그인 세션이 변경되었습니다.');}
    const hcSupabase = window.SHESEC.client;

    function hcSessionUser() {
      try {
        const raw = sessionStorage.getItem(SHE_USER_SESSION);
        return raw ? JSON.parse(raw) : null;
      } catch (_) { return null; }
    }

    function hcBirth6(value) {
      const digits = String(value || "").replace(/\D/g, "");
      if (digits.length >= 8 && /^(19|20)/.test(digits)) return digits.slice(2, 8);
      return digits.slice(0, 6);
    }

    function hcIsApproved(user) {
      return Boolean(user && user.status === "approved" &&
        user.blocked !== true && user.isBlocked !== true && user.allowed !== false);
    }

    function hcMatchServerUser(users, sessionUser) {
      if (!sessionUser || !sessionUser.name) return null;
      const name = String(sessionUser.name).replace(/\s/g, "");
      const sessionId = String(sessionUser.id ?? "").trim();
      const birth = hcBirth6(sessionUser.birth || sessionUser.dob || sessionUser.birthDate);
      return users.find((u) => {
        if (!u || String(u.name || "").replace(/\s/g, "") !== name) return false;
        const serverId = String(u.id ?? "").trim();
        const serverBirth = hcBirth6(u.birth || u.dob || u.birthDate);
        if (sessionId && serverId && sessionId !== serverId) return false;
        if (birth && serverBirth && birth !== serverBirth) return false;
        return (sessionId && serverId && sessionId === serverId) ||
               (birth && serverBirth && birth === serverBirth);
      }) || null;
    }

    function hcShowBlock(title, message, isMaintenance = false) {
      hcAccess.allowed = false;
      hcAccess.writable = false;hcAccess.super=false;hcVerifiedToken=null;hcVerifiedAccount=null;
      hcClearModeData();
      window.SHEWorkspace?.clear();
      document.documentElement.classList.add("hc-locked");
      const box = document.getElementById("hcAccessOverlay");
      document.getElementById("hcLockTitle").textContent = title;
      document.getElementById("hcLockMessage").textContent = message;
      box.hidden = false;
      sessionStorage.removeItem(SHE_HEALTH_SESSION);
      if (!isMaintenance) console.warn("HEALTH 접속 차단:", title);
    }

    async function hcVerifyAccess(silent = false) {
      if (hcAccess.checking) return hcWorkCurrent(hcAccessEpoch);
      const token=hcToken();
      if(!token){hcShowBlock('HEALTH 접속 제한','메인 포털에서 로그인하세요.');return false;}
      if(hcVerifiedToken&&hcVerifiedToken!==token)hcShowBlock('HEALTH 세션 변경','다시 확인 중입니다.');
      const epoch=hcAccessEpoch;
      hcAccess.checking = true;
      try {
        const result = await window.SHESEC.guard('health', true);
        if(epoch!==hcAccessEpoch)return false;
        if(token!==hcToken()){hcShowBlock('HEALTH 세션 변경','다시 로그인해 주세요.');return false;}
        if (!result.ok) {
          hcShowBlock(result.reason === 'maintenance' ? '서버 점검 중' : 'HEALTH 접속 제한',
            result.reason === 'maintenance' ? '현재 서버 점검 중입니다.' :
            'Supabase Auth 로그인 및 HEALTH 승인 권한을 확인해 주세요. 메인 포털에서 로그인하세요.');
          return false;
        }
        const p = result.profile;
        const writable=window.SHESEC.canWrite(p,'health');
        if(hcVerifiedAccount!==null&&hcVerifiedAccount!==p.id)hcClearModeData();
        if(hcAccess.writable&&!writable)hcAccessEpoch++;
        hcVerifiedToken=token;hcVerifiedAccount=p.id;
        hcAccess.allowed = true;
        hcAccess.writable = writable;
        hcAccess.super = p.role === 'super_admin';
        window.SHEWorkspace?.apply(p);
        ['hcSelectPdfBtn','hcDownloadExcelBtn','hcMergePdfBtn','hcResetBtn'].forEach(id=>{
          const element=document.getElementById(id);
          if(element){element.disabled=!hcAccess.writable;element.title=hcAccess.writable?(id==='hcMergePdfBtn'?'등록한 PDF를 엑셀과 같은 순서로 한 파일로 합칩니다.':''):'HEALTH 열람 전용: PDF 변환·출력 권한 없음';}
        });
        document.getElementById('hcDropzone')?.setAttribute('aria-disabled',String(!hcAccess.writable));
        hcAccess.lastChecked = Date.now();
        document.getElementById('hcAdminRoleText').textContent = hcAccess.super ?
          `최고관리자(${p.name}) 접속 중` : `${hcAccess.writable?'열람·수정':'열람 전용'} (${p.name})`;
        document.getElementById('hcAccessOverlay').hidden = true;
        document.documentElement.classList.remove('hc-locked');
        return true;
      } catch (err) {
        if(epoch!==hcAccessEpoch)return false;
        if (!silent) console.error('HEALTH 서버 검증 실패', err);
        hcShowBlock('인증 실패','로그인 정보를 확인한 뒤 다시 시도해 주세요.');
        return false;
      } finally { hcAccess.checking = false; }
    }

    function hcRequireAccess() {
      if (!hcWorkCurrent(hcAccessEpoch)) {
        if(hcAccess.allowed)hcShowBlock('HEALTH 세션 변경','다시 로그인해 주세요.');
        alert("HEALTH 모듈 접속 권한을 확인할 수 없습니다.");
        return false;
      }
      return true;
    }
    function hcRequireWrite() {
      if(!hcRequireAccess())return false;
      if(!hcAccess.writable){alert('HEALTH 열람 전용입니다. PDF 등록·변환·엑셀 출력 권한이 없습니다.');return false;}
      return true;
    }

    // 점검 모드·권한 회수에 대응. 비활성 탭에서는 불필요한 폴링을 하지 않음.
    hcVerifyAccess();
    // Spread routine checks across concurrent viewers. Access to actual data
    // is still authorized by the server on every request.
    setTimeout(() => setInterval(() => {
      if (!document.hidden && !hcAccess.checking && window.SHESEC?.routineCheckDue?.() !== false) hcVerifyAccess(true);
    }, 45000), Math.floor(Math.random() * 12000));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - hcAccess.lastChecked > 12000) hcVerifyAccess(true);
    });
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) hcVerifyAccess(true);
    });

    async function extractPagesTextFromPdf(arrayBuffer, onProgress, epoch=hcAccessEpoch) {
      let pdf = null;
      let loadingTask = null;
      const pagesText = [];
      try {
        // PDF는 브라우저 내에서만 처리하며 서버에 업로드하지 않는다.
        const pdfjsLib = await window.EHSLibs.ensure("pdfjs");
        hcAssertWorkCurrent(epoch,true);
        pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker-3.11.174.min.js";
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
        pdf = await loadingTask.promise;
        hcAssertWorkCurrent(epoch,true);
        for (let pNum = 1; pNum <= pdf.numPages; pNum++) {
          hcAssertWorkCurrent(epoch,true);
          const page = await pdf.getPage(pNum);
          try {
            hcAssertWorkCurrent(epoch,true);
            const textContent = await page.getTextContent();
            hcAssertWorkCurrent(epoch,true);
            const items = textContent.items || [];
            const lines = [];
            for (const item of items) {
              const str = item.str;
              if (!str || !str.trim()) continue;
              const x = item.transform[4];
              const y = item.transform[5];
              let matchedLine = lines.find(ln => Math.abs(ln.y - y) < 4.5);
              if (!matchedLine) {
                matchedLine = { y, chunks: [] };
                lines.push(matchedLine);
              }
              matchedLine.chunks.push({ x, str });
            }
            lines.sort((a, b) => b.y - a.y);
            const pageStr = lines.map(ln => {
              ln.chunks.sort((a, b) => a.x - b.x);
              return ln.chunks.map(c => c.str).join(" ");
            }).join("\n");
            pagesText.push(pageStr);
          } finally {
            // 각 페이지 변환 직후 PDF.js 페이지 리소스 반환
            page.cleanup();
          }
          hcAssertWorkCurrent(epoch,true);
          if (onProgress) onProgress(pNum, pdf.numPages);
          // UI 업데이트 기회 제공. 대용량 다중 PDF 처리시 화면 멈춤 최소화
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        hcAssertWorkCurrent(epoch,true);
        return pagesText;
      } finally {
        // 성공·파싱 실패와 무관하게 PDF 문서/워커 메모리를 매 파일 반환
        if (pdf) await pdf.destroy();
        else if (loadingTask) await loadingTask.destroy();
      }
    }

    function extractBirthDate(rrnStr) {
      const cleanRrn = String(rrnStr || "").replace(/[^0-9]/g, "");
      if (cleanRrn.length < 7) return "";
      const yy = cleanRrn.slice(0, 2);
      const mm = cleanRrn.slice(2, 4);
      const dd = cleanRrn.slice(4, 6);
      const genderDigit = cleanRrn[6];

      let yyyy = "19" + yy;
      if (["3", "4", "7", "8"].includes(genderDigit)) {
        yyyy = "20" + yy;
      }
      return `${yyyy}-${mm}-${dd}`;
    }

    function parseHealthGrades(page1Text) {
      const mSec = page1Text.match(/(?:심\s*전\s*도|기\s*타\s*검\s*사)([\s\S]*?)(?=소견\s*및\s*조치|검\s*진\s*기\s*관|$)/);
      let targetText = mSec ? mSec[1] : page1Text;
      targetText = targetText.replace(/건\s*강\s*구\s*분/g, "");

      const regex = /(?<![A-Za-z0-9])(D2|D1|C2|C1|C|B|A)[ \t]+([가-힣]+(?:[ \t]+[가-힣]+)*)/g;
      const matches = [];
      let m;
      while ((m = regex.exec(targetText)) !== null) {
        matches.push([m[1], m[2].trim()]);
      }
      return matches;
    }

    // Internal ECG target rule: age 45 by birth year, based on exam year.
    // If exam date is missing, use the current calendar year in Korea.
    function hcIsEcgTarget(birthDate, examDate, currentYear) {
      const b=String(birthDate||"").match(/^(\d{4})-\d{2}-\d{2}$/);
      if(!b)return false;
      const exam=String(examDate||"").match(/^(\d{4})-\d{2}-\d{2}$/);
      const year=exam?Number(exam[1]):(Number.isInteger(currentYear)?currentYear:Number(new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Seoul",year:"numeric"}).format(new Date())));
      const born=Number(b[1]);
      return born>=1900&&year>=1900&&born<=year-45;
    }
    function parseEcgStatus(fullText, page1Text, birthDate, examDate) {
      let ecgVal = "";
      const noResult=v=>!v||/^(?:[/\-–—]+|미\s*실\s*시|미\s*검\s*사|미\s*측\s*정|해당\s*없음|검사\s*대상(?:자)?|대상(?:자)?|심전도\s*검사\s*대상(?:자)?|검사\s*결과|검사\s*항목)$/i.test(v.trim());
      const mP2 = fullText.match(/심\s*전\s*도\s*검\s*사[ \t]*([^\n]*)/);
      if (mP2) {
        let cand = mP2[1].trim();
        cand = cand.replace(/^(?:선택|임상|검사|안저검사|\/|\s)+/, "").trim();
        if(!noResult(cand))ecgVal = cand;
      }
      if (!ecgVal) {
        const mP1 = page1Text.match(/(?<!\S)심\s*전\s*도(?!\s*검\s*사)[ \t]*([^\n]*)/);
        if (mP1) {
          const cand = mP1[1].trim();
          if (!noResult(cand)) ecgVal = cand;
        }
      }
      if (/^정\s*상$/.test(ecgVal)) {
        return ""; // Normal ECG does not need a remark; performed exam is not a pending target.
      } else if (noResult(ecgVal)) {
        return hcIsEcgTarget(birthDate,examDate) ? "심전도 검사 대상" : "";
      } else {
        return ecgVal;
      }
    }

    function parseHealthDataFromPages(pagesText, fileName) {
      const fullText = pagesText.join("\n");
      const page1Text = pagesText.length > 0 ? pagesText[0] : fullText;
      const data = { fileName: fileName };

      const nameM = fullText.match(/수검자성명\s*([가-힣]+)/) || fullText.match(/성\s*명\s*([가-힣]+)/);
      data.근로자명 = nameM ? nameM[1].trim() : "";

      const rrnM = fullText.match(/주민등록번호\s*(\d{6}-\d[*\d]*)/) || fullText.match(/주민번호\s*(\d{6}-\d[*\d]*)/);
      if (rrnM) {
        data.생년월일 = extractBirthDate(rrnM[1]);
      } else {
        const rrnSimple = fullText.match(/(\d{6})-\s*(\d)/);
        data.생년월일 = rrnSimple ? extractBirthDate(rrnSimple[1] + "-" + rrnSimple[2]) : "";
      }

      const dateM1 = fullText.match(/검진일(?:자)?\s*(\d{4}[\.\-\/]\d{2}[\.\-\/]\d{2})/);
      const dateM2 = fullText.match(/검\s*진\s*일\s*자\s*(\d{4})년\s*(\d{2})월\s*(\d{2})일/);
      if (dateM2) {
        data.건강검진일자 = `${dateM2[1]}-${dateM2[2]}-${dateM2[3]}`;
      } else if (dateM1) {
        data.건강검진일자 = dateM1[1].replace(/\./g, "-").replace(/\//g, "-");
      } else {
        data.건강검진일자 = "";
      }

      if (fullText.includes("성모병원")) {
        data.병원명 = "평택성모병원";
      } else if (fullText.includes("굿모닝병원")) {
        data.병원명 = "굿모닝병원";
      } else {
        const hospM = fullText.match(/평가기관:\s*([^\n]+)/);
        data.병원명 = hospM ? hospM[1].trim() : "확인필요";
      }

      const bpM = fullText.match(/(\d{2,3})\s*\/\s*(\d{2,3})\s*mmHg/) ||
                  fullText.match(/혈\s*압\(수축기\/이완기\)\s*(\d{2,3})\s*\/\s*(\d{2,3})/);
      if (bpM) {
        data.최고혈압수치 = parseInt(bpM[1], 10);
        data.최저혈압수치 = parseInt(bpM[2], 10);
      } else {
        data.최고혈압수치 = "";
        data.최저혈압수치 = "";
      }

      const fbgM = fullText.match(/공복혈당(?:\(mg\/dL\))?\s*(\d{2,3})/) ||
                   fullText.match(/혈당\(식전\)\s*\d+\s*(?:미만|이하)\s*(\d{2,3})/);
      data.혈당수치 = fbgM ? parseInt(fbgM[1], 10) : "";

      // 위험도는 검진결과 A/C/D 등급과 별개입니다. PDF에 명시된 위험군만 인식하고
      // 미기재·서로 다른 위험군이 혼재한 경우 임의 추정하지 않습니다.
      data.위험도 = extractExplicitRiskLevel(pagesText);

      const grades = parseHealthGrades(page1Text);
      const priority = { D2: 6, D1: 5, C2: 4, C: 4, C1: 3, B: 2, A: 1 };
      let maxP = 0;
      let lowestGradeCode = "A";

      for (const [g] of grades) {
        const gUpper = g.toUpperCase();
        if ((priority[gUpper] || 0) > maxP) {
          maxP = priority[gUpper];
          lowestGradeCode = gUpper;
        }
      }

      const gradeMap = {
        A: "정상A",
        B: "정상B",
        C1: "정상C1",
        C: "정상C2",
        C2: "정상C2",
        D1: "질환D1",
        D2: "질환D2",
        R: "2차검진대상"
      };
      data.__gradeUncertain = grades.length === 0;
      data.검진결과 = data.__gradeUncertain ? "판정확인필요" : (gradeMap[lowestGradeCode] || "판정확인필요");

      const isDiseaseGroup = ["D1", "D2"].includes(lowestGradeCode);
      data.질병소견자여부 = isDiseaseGroup ? "Y" : "";

      if (isDiseaseGroup) {
        const hasOpinionSheet = fullText.includes("소견서") && fullText.includes("발급");
        data.소견서여부 = hasOpinionSheet ? "Y" : "N";
      } else {
        data.소견서여부 = "";
      }

      const dGradeItems = grades.filter(([g]) => ["D1", "D2"].includes(g.toUpperCase())).map(([, desc]) => desc);
      const dDiseaseStr = dGradeItems.join(" ");

      data.고혈압 = (dDiseaseStr.includes("고혈압") || dDiseaseStr.includes("혈압")) ? "Y" : "";
      data.당뇨 = (dDiseaseStr.includes("당뇨") || dDiseaseStr.includes("혈당")) ? "Y" : "";
      data.고지혈증 = dDiseaseStr.includes("고지혈") ? "Y" : "";
      data.이상지질 = (dDiseaseStr.includes("이상지질") || dDiseaseStr.includes("콜레스테롤") || dDiseaseStr.includes("중성지방")) ? "Y" : "";
      data.간장질환 = (dDiseaseStr.includes("간장") || dDiseaseStr.includes("간기능") || dDiseaseStr.includes("간질환")) ? "Y" : "";
      data.심전도 = (dDiseaseStr.includes("심전도") || dDiseaseStr.includes("부정맥")) ? "Y" : "";
      data.흉부질환 = (dDiseaseStr.includes("폐결핵") || dDiseaseStr.includes("흉부") || dDiseaseStr.includes("결핵")) ? "Y" : "";
      data.신장질환 = (dDiseaseStr.includes("신장") || dDiseaseStr.includes("단백뇨")) ? "Y" : "";
      data.기타 = "";

      const ecgStatus = parseEcgStatus(fullText, page1Text, data.생년월일, data.건강검진일자);
      const healthDivStr = grades.map(([g, desc]) => `${g} ${desc}`).join(", ");
      data.비고사항 = [ecgStatus, healthDivStr].filter(Boolean).join(", ");

      return data;
    }

    // V22: PDF 2페이지 개인별 최종 판정 문장만 위험도로 인정합니다.
    // 아래의 KOSHA 위험도 분류표나 주석에 등장하는 고위험·최고위험은 개인 결과가 아닙니다.
    // 문장이 없거나 상충하는 판정이 있으면 위험도를 추정하지 않고 확인필요로 남깁니다.
    function extractExplicitRiskLevel(pagesText) {
      const pages = Array.isArray(pagesText) ? pagesText : [pagesText];
      const judgmentPages = pages.length > 1 ? pages.slice(1) : pages;
      const found = new Set();
      const sentence = /발\s*병\s*위\s*험\s*수\s*준\s*은\s*(최\s*고\s*위\s*험\s*군|중\s*등\s*도\s*위\s*험\s*군|고\s*위\s*험\s*군|중\s*위\s*험\s*군|저\s*위\s*험\s*군)\s*(?:으\s*로\s*)?(?:평\s*가\s*되\s*었\s*습\s*니\s*다|판\s*정\s*되\s*었\s*습\s*니\s*다|입\s*니\s*다)/g;
      const levels = {
        '저위험군':'저위험', '중위험군':'중위험', '중등도위험군':'중위험',
        '고위험군':'고위험', '최고위험군':'최고위험'
      };
      for (const page of judgmentPages) {
        const text = String(page || '').normalize('NFKC')
          .replace(/[\u200B-\u200D\uFEFF]/g, ' ')
          .replace(/\s+/g, ' ');
        sentence.lastIndex = 0;
        let match;
        while ((match = sentence.exec(text)) !== null) {
          const level = levels[match[1].replace(/\s/g, '')];
          if (level) found.add(level);
        }
      }
      return found.size === 1 ? [...found][0] : '확인필요';
    }
    let hcBatchBusy = false;
    function hcSetProgress(label, percent) {
      const wrap = document.getElementById("hcProgressWrap");
      wrap.style.display = "block";
      document.getElementById("hcProgressLabel").textContent = label;
      document.getElementById("hcProgressFill").style.width = `${Math.max(0, Math.min(100, percent))}%`;
      document.getElementById("hcSelectPdfBtn").textContent = `${label}`;
    }

    async function handlePdfFiles(fileList) {
      if (!hcRequireWrite()) return;
      if (hcBatchBusy || hcExportBusy) return;
      const epoch=hcAccessEpoch;
      const files = Array.from(fileList).filter(f => /\.pdf$/i.test(f.name));
      if (files.length === 0) {
        alert("PDF 파일(.pdf)만 업로드할 수 있습니다.");
        return;
      }
      files.sort((a, b) => a.name.localeCompare(b.name, "ko"));
      hcBatchBusy = true;
      const selectBtn = document.getElementById("hcSelectPdfBtn");
      const errorBox = document.getElementById("hcErrorBox");
      errorBox.style.display = "none";
      errorBox.textContent = "";
      selectBtn.disabled = true;
      const failed = [];
      let success = 0;
      try {
        for (let i = 0; i < files.length; i++) {
          hcAssertWorkCurrent(epoch,true);
          const file = files[i];
          hcSetProgress(`[${i + 1}/${files.length}] ${file.name} · 읽는 중`, (i / files.length) * 100);
          try {
            const buffer = await file.arrayBuffer();
            hcAssertWorkCurrent(epoch,true);
            const pagesText = await extractPagesTextFromPdf(buffer, (done, total) => {
              hcAssertWorkCurrent(epoch,true);
              const pct = Math.round((done / total) * 100);
              hcSetProgress(`[${i + 1}/${files.length}] ${file.name} · ${done}/${total}페이지 (${pct}%)`,
                ((i + done / total) / files.length) * 100);
            },epoch);
            hcAssertWorkCurrent(epoch,true);
            if (!pagesText.some(txt => txt.trim())) {
              throw new Error("텍스트가 없는 이미지형 PDF입니다. OCR 처리가 필요합니다.");
            }
            if(hcMode==="v2"&&(!hcAccess.allowed||!hcAccess.writable))throw new Error("보건 수정 권한 확인 필요");
            const record = hcMode==="v2" ? hcMakeV2Record(pagesText,file.name) : parseHealthDataFromPages(pagesText, file.name);
            // 검사 결과를 무조건 정상으로 가정하지 않음: 추출 실패 시 확인 대상 처리
            if (!record.근로자명) throw new Error("근로자 성명을 추출하지 못했습니다.");
            if (record.__gradeUncertain) record.비고사항 =
              `[결과 판정 확인 필요] ${record.비고사항 || ""}`;
            hcAssertWorkCurrent(epoch,true);
            hcSourceFiles.set(record,file);
            parsedRecords.push(record);
            success++;
          } catch (err) {
            if(!hcWorkCurrent(epoch,true))throw err;
            failed.push(`${file.name}: ${err.message || String(err)}`);
            console.error("PDF 처리 실패:", file.name, err);
          }
          updateStatsAndTable();
        }
        hcSetProgress(`완료 · 성공 ${success}개 / 실패 ${failed.length}개`, 100);
      } catch (err) {
        failed.push(`일괄 작업 중지: ${err.message || String(err)}`);
      } finally {
        selectBtn.disabled = !hcWorkCurrent(hcAccessEpoch,true);
        selectBtn.textContent = "검진 PDF 파일 선택하기";
        hcBatchBusy = false;
        if (hcWorkCurrent(epoch,true)&&failed.length) {
          errorBox.style.display = "block";
          errorBox.textContent = `변환 실패 ${failed.length}건\n${failed.join("\n")}`;
        }
        if (!hcWorkCurrent(hcAccessEpoch)) hcClearModeData();
        if(hcWorkCurrent(hcAccessEpoch))updateStatsAndTable();
      }
    }

    function hcEscapeHtml(v) {
      return String(v ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      })[ch]);
    }

    function updateStatsAndTable() {
      hcV21Render();
      const statsGrid = document.getElementById("hcStatsGrid");
      const resultCard = document.getElementById("hcResultCard");
      if (!parsedRecords.length) {
        statsGrid.style.display = "none";
        resultCard.style.display = "none";
        hcPage=0;hcStatsMemo=null;hcFilterMemo=null;
        return;
      }
      statsGrid.style.display = "grid";
      resultCard.style.display = "flex";

      // 검색/페이지 이동 시 1,000명의 전체 집계를 다시 생성하지 않습니다.
      if (!hcStatsMemo || hcStatsMemo.source !== parsedRecords || hcStatsMemo.length !== parsedRecords.length) {
        let disease=0,observe=0,normal=0,review=0;
        for(const r of parsedRecords) {
          if(r.검진결과==='질환D1'||r.검진결과==='질환D2')disease++;
          else if(r.검진결과==='정상C1'||r.검진결과==='정상C2')observe++;
          else if(r.검진결과==='정상A'||r.검진결과==='정상B')normal++;
          if(r.__gradeUncertain)review++;
        }
        hcStatsMemo={source:parsedRecords,length:parsedRecords.length,disease,observe,normal,review};
        hcFilterMemo=null;
      }
      document.getElementById('statTotal').textContent=`${parsedRecords.length}명`;
      document.getElementById('statDisease').textContent=`${hcStatsMemo.disease}명`;
      document.getElementById('statObserve').textContent=`${hcStatsMemo.observe}명`;
      document.getElementById('statNormal').textContent=`${hcStatsMemo.normal}명`;
      document.getElementById('hcReviewCount').textContent=hcStatsMemo.review?` · 판정 확인 필요 ${hcStatsMemo.review}건`:'';

      const kw=currentSearch.trim().normalize('NFKC').toLocaleLowerCase('ko');
      let filtered;
      if(hcFilterMemo && hcFilterMemo.source===parsedRecords && hcFilterMemo.length===parsedRecords.length &&
         hcFilterMemo.filter===currentFilter && hcFilterMemo.query===kw)filtered=hcFilterMemo.result;
      else {
        filtered=parsedRecords.filter(r=>{
          if(currentFilter==='DISEASE' && r.검진결과!=='질환D1' && r.검진결과!=='질환D2')return false;
          if(currentFilter==='OBSERVE' && r.검진결과!=='정상C1' && r.검진결과!=='정상C2')return false;
          if(currentFilter==='NORMAL' && r.검진결과!=='정상A' && r.검진결과!=='정상B')return false;
          if(kw) {
            let text=hcSearchMemo.get(r);
            if(text===undefined){text=[r.근로자명,r.생년월일,r.검진결과,r.병원명,r.비고사항].join(' ').normalize('NFKC').toLocaleLowerCase('ko');hcSearchMemo.set(r,text);}
            if(!text.includes(kw))return false;
          }
          return true;
        });
        hcFilterMemo={source:parsedRecords,length:parsedRecords.length,filter:currentFilter,query:kw,result:filtered};
      }
      const pages=Math.max(1,Math.ceil(filtered.length/hcPageSize));
      hcPage=Math.max(0,Math.min(pages-1,hcPage));
      const pageStart=hcPage*hcPageSize;
      const pageRows=filtered.slice(pageStart,pageStart+hcPageSize);
      document.getElementById('hcPageInfo').textContent=filtered.length
        ? `조회 ${filtered.length}명 / 전체 ${parsedRecords.length}명 · ${hcPage+1}/${pages} 페이지 · ${pageStart+1}~${pageStart+pageRows.length}명 표시`
        : `검색 결과 0명 / 전체 ${parsedRecords.length}명`;
      document.getElementById('hcPagePrev').disabled=hcPage===0;
      document.getElementById('hcPageNext').disabled=hcPage>=pages-1;
      const tbody=document.getElementById('hcTableBody');
      tbody.innerHTML = pageRows
        .map((r, idx) => {
          const isD = ["질환D1", "질환D2"].includes(r.검진결과);
          const isC = ["정상C1", "정상C2"].includes(r.검진결과);
          const rowClass = isD ? "row-disease" : isC ? "row-observe" : "";
          const badgeClass = isD ? "badge-d" : isC ? "badge-c" : "badge-a";
          const yBadge = (val) => (val === "Y" ? `<span class="badge badge-y">Y</span>` : "");

          return `
            <tr class="${rowClass}">
              <td>${pageStart + idx + 1}</td>
              <td>${hcMode==="v2"?`<button class="hc-v2-open" type="button" data-v2-row="${idx}">${hcEscapeHtml(r.근로자명 || "-")}</button>`:`<b>${hcEscapeHtml(r.근로자명 || "-")}</b>`}</td>
              <td>${hcEscapeHtml(r.생년월일 || "-")}</td>
              <td>${hcEscapeHtml(r.건강검진일자 || "-")}</td>
              <td><span class="badge ${badgeClass}">${hcEscapeHtml(r.검진결과)}</span></td>
              <td>${hcEscapeHtml(r.위험도)}</td>
              <td>${yBadge(r.질병소견자여부)}</td>
              <td>${yBadge(r.고혈압)}</td>
              <td>${yBadge(r.당뇨)}</td>
              <td>${yBadge(r.고지혈증)}</td>
              <td>${yBadge(r.이상지질)}</td>
              <td>${yBadge(r.간장질환)}</td>
              <td>${yBadge(r.심전도)}</td>
              <td>${yBadge(r.흉부질환)}</td>
              <td>${yBadge(r.신장질환)}</td>
              <td><b>${hcEscapeHtml(r.소견서여부)}</b></td>
              <td>${hcEscapeHtml(r.최고혈압수치 !== "" && r.최고혈압수치 != null && r.최저혈압수치 != null ? `${r.최고혈압수치}/${r.최저혈압수치}` : "-")}</td>
              <td>${hcEscapeHtml(r.혈당수치 !== "" ? r.혈당수치 : "-")}</td>
              <td>${hcEscapeHtml(r.병원명)}</td>
              <td class="col-note">${hcEscapeHtml(r.비고사항)}</td>
            </tr>
          `;
        })
        .join("");
      if(hcMode==="v2")tbody.querySelectorAll("[data-v2-row]").forEach(b=>b.addEventListener("click",()=>hcShowV2Detail(pageRows[Number(b.dataset.v2Row)])));
    }

    let healthExcelRendererPending=null;
    function ensureHealthExcelRenderer(){
      const ready=()=>window.EHSHealthExcelRenderer?.version==='20261211-health-split4'&&typeof window.EHSHealthExcelRenderer.build==='function';
      if(ready())return Promise.resolve(window.EHSHealthExcelRenderer);
      if(healthExcelRendererPending)return healthExcelRendererPending;
      healthExcelRendererPending=new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='./health-check-excel-renderer.js?v=20261211-health-split4';script.async=true;
        let done=false,timer=null;
        const finish=error=>{if(done)return;done=true;clearTimeout(timer);script.onload=script.onerror=null;if(error){script.remove();reject(error);}else resolve(window.EHSHealthExcelRenderer);};
        script.onload=()=>finish(ready()?null:new Error('건강검진 엑셀 양식 초기화 실패'));
        script.onerror=()=>finish(new Error('건강검진 엑셀 양식 로딩 실패'));
        timer=setTimeout(()=>finish(new Error('건강검진 엑셀 양식 로딩 시간 초과')),20000);
        try{document.head.appendChild(script);}catch(error){finish(error);}
      }).finally(()=>{healthExcelRendererPending=null;});
      return healthExcelRendererPending;
    }

    async function downloadCompletedExcel() { if (window.SHEMobileExportGuard?.block("health_excel")) return;
      if (!hcRequireWrite()) return;
      if (hcBatchBusy) {
        alert("PDF 변환 완료 후 엑셀을 다운로드해 주세요.");
        return;
      }
      if(hcMode==="v2"&&!parsedRecords.some(r=>r.__v2Export)){alert("출력 가능한 일반검진 자료가 없습니다. 확인 필요 및 배치전·특수검진은 제외됩니다.");return;}
      const epoch=hcAccessEpoch;
      const mode=hcMode;
      if (parsedRecords.length === 0) {
        alert("변환된 데이터가 없습니다. 먼저 PDF 파일을 업로드해 주세요.");
        return;
      }

      let renderer;
      try {
        await window.EHSLibs.ensure('exceljs');
        if(!hcWorkCurrent(epoch,true)||hcMode!==mode||window.SHEMobileExportGuard?.block("health_excel"))return;
        renderer=await ensureHealthExcelRenderer();
      } catch (error) {
        alert('엑셀 생성 도구를 불러오지 못했습니다. '+(error.message||String(error)));
        return;
      }
      if(!hcWorkCurrent(epoch,true)||hcMode!==mode||window.SHEMobileExportGuard?.block("health_excel"))return;
      const exportRows=hcMode==="v2"?parsedRecords.filter(r=>r.__v2Export):parsedRecords.slice();
      if(hcMode==="v2"){
        if(!exportRows.length)return;
        const self=exportRows.filter(r=>r.__v2Confirm).length,excluded=parsedRecords.length-exportRows.length;
        if((self||excluded)&&!confirm("일반검진 "+exportRows.length+"건 출력 / 제외 "+excluded+"건 / 자체 분석 "+self+"건. 자체 분석은 병원 공식 판정이 아닙니다. 해당 결과를 담당자가 원본 및 의료진 확인 후 사내 입력용으로 사용하겠습니까?"))return;
      }
      const wb = renderer.build(ExcelJS,exportRows);
      const outBuffer = await wb.xlsx.writeBuffer();
      if(!hcWorkCurrent(epoch,true)||hcMode!==mode||exportRows.some(r=>!parsedRecords.includes(r))||window.SHEMobileExportGuard?.block("health_excel"))return;
      const blob = new Blob([outBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const todayStr = sheKstToday().replace(/-/g, "");
      a.href = url;
      a.download = `건강진단_업로드_완료_${todayStr}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // 엑셀과 같은 행 순서로 원본 PDF를 한 파일로 합친다. 서버로 보내지 않고 브라우저 안에서만 처리한다.
    async function downloadMergedPdf() { if (window.SHEMobileExportGuard?.block("health_pdf")) return;
      if (!hcRequireWrite()) return;
      if (hcBatchBusy) {
        alert("PDF 변환 완료 후 합친 PDF를 다운로드해 주세요.");
        return;
      }
      const epoch=hcAccessEpoch,mode=hcMode;
      const rows=mode==="v2"?parsedRecords.filter(r=>r.__v2Export):parsedRecords.slice();
      if (!rows.length) {
        alert("합칠 PDF가 없습니다. 먼저 PDF 파일을 업로드해 주세요.");
        return;
      }
      const current=()=>hcWorkCurrent(epoch,true)&&hcMode===mode;
      const btn=document.getElementById("hcMergePdfBtn"),label=btn.textContent;
      try {
        btn.textContent="PDF 합치는 중";
        const {PDFDocument}=await window.EHSLibs.ensure("pdflib");
        if(!current())return;
        const merged=await PDFDocument.create(),failed=[];
        for (let i=0;i<rows.length;i++) {
          btn.textContent=`PDF 합치는 중 ${i+1}/${rows.length}`;
          const file=hcSourceFiles.get(rows[i]);
          try {
            const bytes=await file.arrayBuffer();
            if(!current())return;
            // 열람 암호 없이 편집만 제한된 병원 PDF도 빈 암호로 열어 합친다.
            const source=await PDFDocument.load(bytes,{password:"",updateMetadata:false});
            for(const page of await merged.copyPages(source,source.getPageIndices()))merged.addPage(page);
          } catch (err) {
            failed.push(file?.name||rows[i].근로자명);
            console.error("PDF 합치기 실패:", err);
          }
          if(!current())return;
        }
        // 빠진 사람이 있는 합본은 만들지 않는다.
        if (failed.length) {
          alert(`다음 PDF를 읽지 못해 합치지 않았습니다. 등록한 뒤 파일을 옮기거나 지웠다면 다시 등록해 주세요.\n\n${failed.join("\n")}`);
          return;
        }
        const out=await merged.save();
        if(!current())return;
        const url=URL.createObjectURL(new Blob([out],{type:"application/pdf"}));
        const a=document.createElement("a");
        a.href=url;
        a.download=`건강검진_결과지_합본_${sheKstToday().replace(/-/g,"")}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      } catch (error) {
        alert("PDF를 합치지 못했습니다. "+(error.message||String(error)));
      } finally {
        btn.textContent=label;
      }
    }

    const dropzone = document.getElementById("hcDropzone");
    const selectBtn = document.getElementById("hcSelectPdfBtn");
    const pdfInput = document.getElementById("hcPdfInput");

    dropzone.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      if (hcRequireWrite() && !hcBatchBusy) pdfInput.click();
    });
    selectBtn.addEventListener("click", event => {
      event.stopPropagation();
      if (hcRequireWrite() && !hcBatchBusy) pdfInput.click();
    });
    pdfInput.addEventListener("change", event => {
      const files = Array.from(event.target.files || []);
      pdfInput.value = "";
      handlePdfFiles(files);
    });
    dropzone.addEventListener("dragover", event => {
      event.preventDefault();
      if (!hcBatchBusy && hcAccess.writable) dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", event => {
      event.preventDefault();
      dropzone.classList.remove("dragover");
      if (event.dataTransfer && !hcBatchBusy) handlePdfFiles(event.dataTransfer.files);
    });

    document.querySelectorAll(".hc-filter-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!hcRequireAccess()) return;
        document.querySelectorAll(".hc-filter-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentFilter = btn.getAttribute("data-filter");
        hcPage=0;
        updateStatsAndTable();
      });
    });

    document.getElementById("hcSearchInput").addEventListener("input", event => {
      if (!hcAccess.allowed) return;
      currentSearch = event.target.value || "";
      hcPage=0;
      clearTimeout(hcSearchTimer);
      hcSearchTimer=setTimeout(updateStatsAndTable,150);
    });
    document.getElementById('hcPagePrev').addEventListener('click',()=>{if(hcPage>0){hcPage--;updateStatsAndTable();}});
    document.getElementById('hcPageNext').addEventListener('click',()=>{hcPage++;updateStatsAndTable();});
    document.getElementById('hcPageSize').addEventListener('change',e=>{
      const size=Number(e.target.value);
      if(![50,100,200].includes(size))return;
      hcPageSize=size;hcPage=0;updateStatsAndTable();
    });

    document.getElementById("hcResetBtn").addEventListener("click", () => {
      if (!hcRequireWrite() || hcBatchBusy || hcExportBusy) return;
      if (confirm("현재 변환된 목록을 모두 비우시겠습니까?")) {
        parsedRecords = [];hcPage=0;hcStatsMemo=null;hcFilterMemo=null;
        const detail=document.getElementById("hcV2Detail");detail.hidden=true;detail.textContent="";
        document.getElementById("hcProgressWrap").style.display = "none";
        document.getElementById("hcErrorBox").style.display = "none";
        updateStatsAndTable();
      }
    });
    document.getElementById("hcDownloadExcelBtn").addEventListener("click",async()=>{
      if(hcExportBusy)return;
      hcExportBusy=true;
      try{await downloadCompletedExcel();}finally{hcExportBusy=false;}
    });
    document.getElementById("hcMergePdfBtn").addEventListener("click",async()=>{
      if(hcExportBusy)return;
      hcExportBusy=true;
      try{await downloadMergedPdf();}finally{hcExportBusy=false;}
    });

    document.addEventListener("she:permission-hint",()=>void hcVerifyAccess(true));
document.addEventListener("she:session-reset",()=>hcShowBlock("HEALTH 세션 변경","다시 로그인해 주세요."));
    window.addEventListener("pagehide", () => {
      hcShowBlock('HEALTH 화면 종료','다시 확인 중입니다.');
    });
  
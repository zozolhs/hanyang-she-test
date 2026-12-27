(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const mode = new URLSearchParams(location.search).get("mode");
  const modes = {
    msds: {
      title: "MSDS",
      desc: "화학물질명 또는 CAS 번호로 공단의 화학물질 안전정보를 검색합니다.",
      notice: "참고용 화학물질 안전정보입니다. 실제 취급·교육·비치에는 해당 제품의 제조·수입자가 제공한 최신 MSDS를 확인하세요.",
      url: "https://msds.kosha.or.kr/MSDSInfo/"
    },
    smart: {
      title: "안전보건 스마트검색",
      desc: "한국산업안전보건공단의 안전보건 자료를 검색합니다.",
      notice: "법적 적용 여부와 시행일은 국가법령정보센터의 공식 원문을 확인하세요.",
      url: "https://smartsearch.kosha.or.kr/"
    },
    changes: {
      title: "법령 개정이력",
      desc: "법제처 공식 API로 선택 기간의 조문 개정이력을 조회합니다.",
      notice: "전일 기준 제공 자료입니다. 현재 시행 여부와 개정 원문은 국가법령정보센터에서 확인하세요. 조회 기간은 최대 31일입니다.",
      url: "https://www.law.go.kr/"
    }
  };
  const sections = [
    "화학제품과 회사에 관한 정보",
    "유해성 및 위험성",
    "구성성분의 명칭 및 함유량",
    "응급조치요령",
    "폭발 및 화재시 대처방법",
    "누출사고시 대처방법",
    "취급 및 저장방법",
    "노출방지 및 개인보호구",
    "물리화학적 특성",
    "안정성 및 반응성",
    "독성에 관한 정보",
    "환경에 미치는 영향",
    "폐기시 주의사항",
    "운송에 필요한 정보",
    "법적 규제현황",
    "그 밖의 참고사항"
  ];
  const laws = [
    "산업안전보건법",
    "산업안전보건법 시행령",
    "산업안전보건법 시행규칙",
    "산업안전보건기준에 관한 규칙",
    "중대재해 처벌 등에 관한 법률",
    "중대재해 처벌 등에 관한 법률 시행령"
  ];
  const labels = {
    casNo: "CAS 번호",
    chemSbstnNm: "화학물질명",
    unNo: "UN 번호",
    keNo: "KE 번호",
    eunNo: "EN 번호",
    prdctNm: "제품명",
    nxsRiskClsfCn: "유해·위험성 분류",
    sbstnNm: "화학물질명",
    eyeCntcEmgcActnCn: "눈 접촉 응급조치",
    fextCn: "소화제",
    hmnbdPrtcActnCn: "인체 보호조치",
    sftyHndlGuidCn: "안전 취급요령"
  };
  let auth = false,
    generation = 0,
    pending = null,
    controller = null,
    pageRequest = null,
    selected = null,
    busy = false;
  const el = (tag, txt) => {
    const e = document.createElement(tag);
    if (txt != null) e.textContent = txt;
    return e;
  };
  function option(select, value, label) {
    const o = el("option", label);
    o.value = value;
    select.append(o);
  }
  function cancel() {
    controller?.abort();
    controller = null;
    busy = false;
  }
  function reset() {
    cancel();
    selected = null;
    pageRequest = null;
    $("krList").hidden = true;
    $("krDetail").hidden = true;
    $("krRows").replaceChildren();
    $("krFields").replaceChildren();
    $("krSections").replaceChildren();
    $("krSearch").disabled = false;
  }
  function lock(message) {
    generation++;
    auth = false;
    reset();
    window.SHEWorkspace?.clear();
    $("app").hidden = true;
    $("accessMessage").textContent = message;
    $("access").hidden = false;
  }
  async function verify() {
    if (pending) return pending;
    const g = generation;
    const task = (async () => {
      try {
        if (!Object.hasOwn(modes, mode)) {
          lock("존재하지 않는 자료실 모듈입니다.");
          return false;
        }
        const r = await window.SHESEC.guard("safety_view", true);
        if (g !== generation) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock(r?.reason === "maintenance" ? "현재 서버 점검 중입니다." : "승인된 계정만 접속할 수 있습니다.");
          return false;
        }
        window.SHEWorkspace?.apply(r.profile);
        $("communityWorkspace").hidden = false;
        auth = true;
        $("access").hidden = true;
        $("app").hidden = false;
        return true;
      } catch {
        if (g === generation) lock("인증에 실패했습니다. EHS 메인에서 다시 접속해 주세요.");
        return false;
      }
    })();
    pending = task;
    try {
      return await task;
    } finally {
      if (pending === task) pending = null;
    }
  }
  function token() {
    return sessionStorage.getItem("she_v24_opaque_session_test") || "";
  }
  async function request(payload, c) {
    const t = token();
    if (!/^[A-Za-z0-9_-]{43}$/.test(t)) {
      lock("로그인 세션이 종료되었습니다.");
      throw Error("로그인이 필요합니다.");
    }
    const timeout = setTimeout(() => c.abort(), 19000);
    try {
      const res = await fetch("https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-kosha-resources", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
        body: JSON.stringify(payload),
        signal: c.signal,
        credentials: "omit"
      });
      if (t !== token() || !auth || controller !== c) throw Error("접속 종료");
      let d;
      try {
        d = await res.json();
      } catch {
        throw Error("서버 응답을 확인할 수 없습니다.");
      }
      if (res.status === 401 || res.status === 403) {
        lock("세션이 만료되었거나 접속 권한이 없습니다.");
        throw Error("접속 제한");
      }
      if (!res.ok) throw Error(typeof d.error === "string" ? d.error : "자료 조회에 실패했습니다.");
      if (!Array.isArray(d.rows)) throw Error("조회 응답 형식 오류");
      return d;
    } finally {
      clearTimeout(timeout);
    }
  }
  function displayFields(container, fields) {
    const dl = el("dl");
    dl.className = "kr-fields";
    for (const f of fields || []) {
      if (typeof f.key !== "string" || typeof f.value !== "string" || !f.value.trim()) continue;
      dl.append(el("dt", labels[f.key] || f.key), el("dd", f.value));
    }
    if (dl.children.length) container.append(dl);
    else container.append(el("p", "제공된 정보가 없습니다. 공식 원문을 확인해 주세요."));
  }
  function source(d) {
    const date = new Date(d.fetchedAt);
    return (
      (d.source || "공공 API") +
      " · 조회 시각 " +
      (Number.isFinite(date.getTime()) ? date.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "확인 불가")
    );
  }
  function renderList(d, p) {
    const rows = $("krRows");
    rows.replaceChildren();
    $("krSource").textContent = source(d);
    for (const [i, r] of d.rows.entries()) {
      const a = el("article");
      a.className = "kr-result";
      a.append(el("h3", r.name || r.title || "조회 항목 " + (i + 1)));
      if (mode === "msds") {
        a.append(
          el(
            "p",
            [
              "CAS " + (r.cas || "미제공"),
              r.un && "UN " + r.un,
              r.ke && "KE " + r.ke,
              r.en && "EN " + r.en,
              r.revised && "개정 " + r.revised
            ]
              .filter(Boolean)
              .join(" · ")
          )
        );
        const b = el("button", "16개 상세 항목 조회");
        b.type = "button";
        b.disabled = !/^\d{2,7}-\d{2}-\d$/.test(r.cas || "");
        b.onclick = () => openDetail(r);
        a.append(b);
      } else {
        if (r.content) a.append(el("p", r.content));
        if (r.link) {
          try {
            const u = new URL(r.link);
            if (
              u.protocol === "https:" &&
              ["kosha.or.kr", "law.go.kr", "data.go.kr"].some(h => u.hostname === h || u.hostname.endsWith("." + h))
            ) {
              const link = el("a", "공식 자료 열기");
              link.href = u.href;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              a.append(link);
            }
          } catch {}
        }
      }
      const details = el("details");
      details.append(el("summary", "제공 원문 항목"));
      displayFields(details, r.fields);
      a.append(details);
      rows.append(a);
    }
    $("krList").hidden = false;
    $("krPage").textContent = p.page + "페이지" + (Number.isSafeInteger(d.total) ? " · 총 " + d.total + "건" : "");
    $("krPrev").disabled = p.page <= 1;
    $("krNext").disabled = p.page >= 100 || !d.rows.length || (Number.isSafeInteger(d.total) && p.page * (d.pageSize || 10) >= d.total);
    $("krStatus").textContent = d.rows.length ? d.rows.length + "건 조회되었습니다." : "조회 결과가 없습니다.";
  }
  async function search(p) {
    if (!auth || busy) return;
    reset();
    const c = new AbortController();
    controller = c;
    busy = true;
    $("krSearch").disabled = true;
    $("krStatus").textContent = "공식 API 조회 중…";
    try {
      const d = await request(p, c);
      if (!auth || controller !== c) return;
      pageRequest = p;
      renderList(d, p);
    } catch (e) {
      if (auth && controller === c)
        $("krStatus").textContent = c.signal.aborted ? "조회 시간이 초과되었습니다. 다시 시도해 주세요." : e.message;
    } finally {
      if (controller === c) {
        controller = null;
        busy = false;
        $("krSearch").disabled = false;
      }
    }
  }
  function openDetail(r) {
    if (!auth || busy) return;
    selected = r;
    $("krList").hidden = true;
    $("krDetail").hidden = false;
    $("krChemical").textContent = (r.name || "화학물질") + " · CAS " + r.cas;
    $("krSectionTitle").textContent = "";
    $("krDetailStatus").textContent = "항목을 선택해 주세요.";
    $("krFields").replaceChildren();
    const box = $("krSections");
    box.replaceChildren();
    sections.forEach((s, i) => {
      const b = el("button", i + 1 + ". " + s);
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.onclick = () => detail(i + 1, b);
      box.append(b);
    });
    $("krDetail").scrollIntoView({ block: "start" });
  }
  async function detail(n, b) {
    if (!auth || !selected) return;
    cancel();
    const c = new AbortController();
    controller = c;
    busy = true;
    for (const btn of $("krSections").children) btn.setAttribute("aria-pressed", String(btn === b));
    $("krSectionTitle").textContent = n + ". " + sections[n - 1];
    $("krDetailStatus").textContent = "공식 API 조회 중…";
    $("krFields").replaceChildren();
    try {
      const d = await request({ action: "msds_detail", section: n, cas: selected.cas }, c);
      if (!auth || controller !== c) return;
      $("krDetailStatus").textContent = source(d);
      if (!d.rows.length) $("krFields").append(el("p", "제공된 정보가 없습니다. 제조·수입자 MSDS를 확인해 주세요."));
      for (const r of d.rows) displayFields($("krFields"), r.fields);
    } catch (e) {
      if (auth && controller === c)
        $("krDetailStatus").textContent = c.signal.aborted ? "조회 시간이 초과되었습니다. 다시 시도해 주세요." : e.message;
    } finally {
      if (controller === c) {
        controller = null;
        busy = false;
      }
    }
  }
  if (Object.hasOwn(modes, mode)) {
    const m = modes[mode];
    document.title = "한양EHS | " + m.title;
    $("krTitle").textContent = m.title;
    $("crumbTitle").textContent = m.title;
    $("krDescription").textContent = m.desc;
    $("krNotice").textContent = m.notice;
    $("krOfficial").href = m.url;
    $("lawCrumb").hidden = mode === "msds";
    if (mode === "changes") {
      $("searchControls").hidden = true;
      $("dateControls").hidden = false;
      laws.forEach(s => option($("krLaw"), s, s));
      const kst = new Date(Date.now() + 9 * 3600000),
        y = kst.toISOString().slice(0, 10),
        prev = new Date(Date.parse(y + "T00:00:00Z") - 86400000),
        start = new Date(prev.getTime() - 29 * 86400000);
      $("krFrom").value = start.toISOString().slice(0, 10);
      $("krTo").value = prev.toISOString().slice(0, 10);
      $("krFrom").max = $("krTo").max = prev.toISOString().slice(0, 10);
    } else {
      if (mode === "msds") {
        option($("krMode"), "name", "화학물질명");
        option($("krMode"), "cas", "CAS 번호");
        $("krQuery").placeholder = "예: 아세톤 또는 CAS 번호";
        $("krMode").onchange = () => {
          $("krQuery").placeholder = $("krMode").value === "cas" ? "예: 67-64-1" : "예: 아세톤";
        };
      } else {
        [
          ["0", "전체 자료"],
          ["1", "산업안전보건법"],
          ["2", "산업안전보건법 시행령"],
          ["3", "산업안전보건법 시행규칙"],
          ["4", "산업안전보건기준에 관한 규칙"],
          ["5", "고시·훈령·예규"],
          ["6", "미디어"],
          ["7", "KOSHA GUIDE"],
          ["8", "중대재해처벌법"],
          ["9", "중대재해처벌법 시행령"],
          ["11", "유해·위험작업의 취업 제한 규칙"]
        ].forEach(([v, l]) => option($("krMode"), v, l));
        $("krQuery").placeholder = "예: 위험성평가";
      }
    }
  }
  $("krForm").onsubmit = e => {
    e.preventDefault();
    let p;
    if (mode === "changes")
      p = {
        action: "law_changes",
        law: $("krLaw").value,
        from: $("krFrom").value.replaceAll("-", ""),
        to: $("krTo").value.replaceAll("-", ""),
        page: 1
      };
    else {
      const query = $("krQuery").value.trim();
      if (!query) {
        $("krStatus").textContent = "검색어를 입력해 주세요.";
        return;
      }
      p =
        mode === "msds"
          ? { action: "msds_list", query, mode: $("krMode").value, page: 1 }
          : { action: "smart_search", query, category: $("krMode").value, page: 1 };
    }
    void search(p);
  };
  $("krPrev").onclick = () => {
    if (pageRequest) void search({ ...pageRequest, page: pageRequest.page - 1 });
  };
  $("krNext").onclick = () => {
    if (pageRequest) void search({ ...pageRequest, page: pageRequest.page + 1 });
  };
  $("krBack").onclick = () => {
    cancel();
    selected = null;
    $("krDetail").hidden = true;
    $("krFields").replaceChildren();
    $("krList").hidden = false;
  };
  document.addEventListener("she:session-reset", () => {
    pending = null;
    lock("로그인 세션이 종료되었습니다. 다시 로그인해 주세요.");
  });
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      generation++;
      pending = null;
      auth = false;
      reset();
      $("app").hidden = true;
      void verify();
    }
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

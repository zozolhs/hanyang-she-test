(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    endpoint = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-national-law",
    key = "she_v24_opaque_session_test";
  let auth = false,
    epoch = 0,
    checking = null,
    controller = null,
    busy = false,
    query = "",
    scope = "name",
    page = 1,
    total = 0,
    detail = null;
  const status = s => ($("nlStatus").textContent = s);
  const fmt = x => (/^\d{8}$/.test(x) ? x.slice(0, 4) + "-" + x.slice(4, 6) + "-" + x.slice(6) : x || "미표시");
  const todayKst = () =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date())
      .replaceAll("-", "");
  function effectiveLabel(value, today = todayKst()) {
    const v = String(value || "");
    return !/^\d{8}$/.test(v) ? "시행일 확인 필요" : v > today ? "시행 예정 · " + fmt(v) : "시행일 · " + fmt(v);
  }
  function controls() {
    for (const b of document.querySelectorAll(".nl-panel button:not(#nlClear)")) b.disabled = busy;
    $("nlPrev").disabled = busy || page <= 1;
    $("nlNext").disabled = busy || page * 20 >= total;
  }
  function lock(s) {
    epoch++;
    auth = false;
    checking = null;
    controller?.abort();
    controller = null;
    busy = false;
    detail = null;
    query = "";
    $("nlQuery").value = "";
    $("nlFilter").value = "";
    $("nlRows").replaceChildren();
    $("nlArticles").replaceChildren();
    $("nlAppendixText").textContent = "";
    $("nlTitle").textContent = "";
    $("nlMeta").textContent = "";
    $("nlOfficial").removeAttribute("href");
    $("nlList").hidden = $("nlDetail").hidden = $("app").hidden = true;
    $("accessMessage").textContent = s;
    $("access").hidden = false;
    window.SHEWorkspace?.clear();
  }
  async function verify() {
    if (checking) return checking;
    const stamp = epoch;
    const job = (async () => {
      try {
        const r = await window.SHESEC.guard("safety_view", true);
        if (stamp !== epoch) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock("승인 계정만 이용할 수 있습니다.");
          return false;
        }
        auth = true;
        window.SHEWorkspace?.apply(r.profile);
        $("access").hidden = true;
        $("app").hidden = false;
        $("communityWorkspace").hidden = false;
        return true;
      } catch {
        if (stamp === epoch) lock("인증 실패. 다시 로그인하세요.");
        return false;
      }
    })();
    checking = job;
    try {
      return await job;
    } finally {
      if (checking === job) checking = null;
    }
  }
  async function api(payload) {
    const stamp = epoch;
    if (!auth) throw Error("로그인이 필요합니다.");
    const c = new AbortController();
    controller = c;
    try {
      return await window.SHESEC.edge("she-v24-national-law", {
        json: payload,
        signal: c.signal,
        timeoutMs: 20000,
        staleMessage: "접속 종료",
        failMessage: "조회 실패",
        isCurrent: () => stamp === epoch && auth,
        onDenied: () => void verify()
      });
    } finally {
      if (controller === c) controller = null;
    }
  }
  async function run(fn) {
    if (!auth || busy) return;
    const stamp = epoch;
    busy = true;
    controls();
    status("법령정보 조회 중…");
    try {
      await fn(stamp);
    } catch (e) {
      if (stamp === epoch) status(e.message || "조회 실패");
    } finally {
      if (stamp === epoch) {
        busy = false;
        controls();
      }
    }
  }
  async function search(n = 1, change = true) {
    await run(async stamp => {
      const q = change ? $("nlQuery").value.trim() : query,
        s = change ? $("nlScope").value : scope;
      if (!q) throw Error("검색어를 입력하세요.");
      const d = await api({ action: "search", query: q, scope: s, page: n });
      if (stamp !== epoch) return;
      query = q;
      scope = s;
      page = n;
      total = d.total;
      detail = null;
      $("nlDetail").hidden = true;
      $("nlList").hidden = false;
      $("nlRows").replaceChildren();
      for (const x of d.rows) {
        const b = document.createElement("button");
        b.className = "nl-row";
        if (/^\d{8}$/.test(x.effective) && x.effective > todayKst()) b.classList.add("nl-future");
        b.textContent = x.name;
        const m = document.createElement("span");
        m.textContent = [x.kind, x.agency, effectiveLabel(x.effective), "공포 " + fmt(x.promulgated), x.status].filter(Boolean).join(" · ");
        b.append(m);
        b.onclick = () => void open(x.mst);
        $("nlRows").append(b);
      }
      $("nlPage").textContent = page + " / " + Math.max(1, Math.ceil(total / 20));
      status("검색 " + total + "건 · 출처 법제처 · 조회 " + new Date(d.fetchedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }));
    });
  }
  function paint() {
    if (!detail) return;
    const q = $("nlFilter").value.trim().replace(/\s/g, "").toLowerCase(),
      f = document.createDocumentFragment();
    let count = 0;
    for (const a of detail.articles) {
      const heading = "제" + a.number + "조" + (a.branch && a.branch !== "0" ? "의" + a.branch : "") + " " + a.title;
      if (q && !(heading + a.text).replace(/\s/g, "").toLowerCase().includes(q)) continue;
      const section = document.createElement("section");
      section.className = "nl-article";
      const h = document.createElement("h3");
      h.textContent = heading;
      if (a.effective && /^\d{8}$/.test(a.effective) && a.effective > todayKst()) h.textContent += " [시행 예정 " + fmt(a.effective) + "]";
      const t = document.createElement("div");
      t.textContent = a.text;
      section.append(h, t);
      f.append(section);
      count++;
    }
    $("nlArticles").replaceChildren(f);
    if (!count) $("nlArticles").textContent = "일치하는 조문이 없습니다.";
  }
  async function open(mst) {
    await run(async stamp => {
      const d = await api({ action: "detail", mst });
      if (stamp !== epoch) return;
      detail = d;
      $("nlTitle").textContent = d.name;
      $("nlMeta").classList.toggle("nl-future-text", /^\d{8}$/.test(d.effective) && d.effective > todayKst());
      $("nlMeta").textContent = effectiveLabel(d.effective) + " · 공포 " + fmt(d.promulgated) + " · 법제처 제공";
      $("nlOfficial").href = "https://www.law.go.kr/법령/" + encodeURIComponent(d.name);
      $("nlFilter").value = "";
      $("nlAppendixText").textContent = d.appendices || "공식 원문에서 확인하세요.";
      $("nlList").hidden = true;
      $("nlDetail").hidden = false;
      paint();
      status(
        "법령 본문 조회 · " +
          new Date(d.fetchedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) +
          " · 시행일 및 개정 여부를 확인하세요."
      );
    });
  }
  $("nlSearch").onclick = () => void search();
  $("nlQuery").onkeydown = e => {
    if (e.key === "Enter") void search();
  };
  for (const b of document.querySelectorAll("[data-query]"))
    b.onclick = () => {
      $("nlQuery").value = b.dataset.query;
      $("nlScope").value = "name";
      void search();
    };
  $("nlPrev").onclick = () => void search(page - 1, false);
  $("nlNext").onclick = () => void search(page + 1, false);
  $("nlBack").onclick = () => {
    $("nlDetail").hidden = true;
    $("nlList").hidden = false;
  };
  $("nlFilter").oninput = paint;
  $("nlClear").onclick = () => {
    $("nlFilter").value = "";
    paint();
  };
  document.addEventListener("she:session-reset", () => lock("세션 종료"));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pagehide", () => lock("세션 재확인 필요"));
  window.addEventListener("pageshow", e => {
    if (e.persisted) void verify();
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

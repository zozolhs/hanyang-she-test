(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  let seq = 0,
    pending = null,
    allowed = false,
    writable = false,
    converterAllowed = false;
  function locked(message) {
    window.SHEWorkspace?.clear();
    allowed = writable = converterAllowed = false;
    $("converter").disabled = $("followup").disabled = true;
    showSummary(null);
    $("menu").hidden = true;
    $("gate").hidden = false;
    $("gateText").textContent = message;
    $("retry").hidden = false;
  }
  function apply(result) {
    if (!result?.ok) {
      locked(
        result?.reason === "maintenance"
          ? "현재 서버 점검 중입니다."
          : "승인된 보건 권한이 필요합니다. EHS 메인에서 로그인 또는 권한을 확인해 주세요."
      );
      return false;
    }
    allowed = true;
    writable = window.SHESEC.permit(result.profile, "health_followup");
    converterAllowed = window.SHESEC.permit(result.profile, "health");
    window.SHEWorkspace?.apply(result.profile);
    $("converter").disabled = !converterAllowed;
    $("followup").disabled = !writable;
    $("followupLabel").textContent = writable ? "보건관리 대상 열기" : "보건관리 대상 권한 필요";
    $("accessNote").textContent = "부여된 세부 보건 권한에 따라 이용할 수 있습니다.";
    $("gate").hidden = true;
    $("menu").hidden = false;
    void loadSummary();
    return true;
  }
  // Counts only; people are read after opening the page itself.
  const TILES = { sumActive: "active", sumRetest: "retest", sumOverdue: "overdue" };
  let summarySeq = 0,
    summaryAt = 0;
  function showSummary(data, state = "") {
    if (!data) {
      summarySeq++;
      summaryAt = 0;
    }
    for (const [id, key] of Object.entries(TILES))
      $(id).textContent = Number.isFinite(data?.[key]) ? data[key].toLocaleString("ko-KR") : "—";
    $("overviewState").textContent = state;
  }
  async function loadSummary() {
    if (!writable) {
      showSummary(null, "보건관리 대상 권한이 있으면 표시됩니다");
      return;
    }
    if (Date.now() - summaryAt < 60000) return;
    summaryAt = Date.now();
    const n = ++summarySeq;
    try {
      const data = await window.SHESEC.healthFollowup.summary();
      if (n === summarySeq && writable)
        showSummary(
          data,
          new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }).format(new Date()) + " 기준"
        );
    } catch (e) {
      if (n === summarySeq) showSummary(null, "집계를 불러오지 못했습니다");
    }
  }
  async function verify() {
    if (pending) return pending;
    const n = ++seq;
    const task = (async () => {
      try {
        if (!window.SHESEC) throw Error("auth");
        const r = await window.SHESEC.guard("health_menu", true);
        return n === seq && apply(r);
      } catch (e) {
        if (n === seq) locked("권한 확인에 실패했습니다. 다시 확인해 주세요.");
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
  function open(kind) {
    const path = { followup: "health_followup.html", converter: "health_check.html" }[kind];
    if (!allowed || (kind === "converter" ? !converterAllowed : !writable)) return;
    try {
      sessionStorage.setItem("she_nav_from_portal", path);
    } catch (e) {}
    location.href = path;
  }
  $("converter").addEventListener("click", () => open("converter"));
  $("followup").addEventListener("click", () => open("followup"));
  $("retry").addEventListener("click", verify);
  document.addEventListener("she:session-reset", () => {
    seq++;
    pending = null;
    locked("로그인 세션이 변경되었습니다. 다시 로그인해 주세요.");
  });
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      locked("");
      $("gate").hidden = true;
      verify();
    }
  });
  setInterval(() => {
    if (!document.hidden && allowed && window.SHESEC?.routineCheckDue?.() !== false) verify();
  }, 45000);
  verify();
})();

(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    scopes = ["accident", "penalty"];
  let seq = 0,
    pending = null,
    profile = null;
  const can = m => !!profile && window.SHESEC?.permit(profile, m) === true;
  function lock(message) {
    profile = null;
    window.SHEWorkspace?.clear();
    for (const m of [...scopes, "theme"]) $(m + "Open").disabled = true;
    $("menu").hidden = true;
    $("gate").hidden = false;
    $("gateText").textContent = message;
    $("retry").hidden = false;
  }
  function open(m, replace = false) {
    if (!scopes.includes(m) || !can(m)) return;
    try {
      sessionStorage.setItem("she_nav_from_portal", "performance-detail.html");
    } catch (_) {}
    const url = "performance-detail.html?tab=" + m;
    if (replace) location.replace(url);
    else location.href = url;
  }
  function apply(r) {
    if (!r?.ok) {
      lock(
        r?.reason === "maintenance"
          ? "현재 서버 점검 중입니다."
          : "승인된 실적관리 권한이 필요합니다. EHS 메인에서 로그인 또는 권한을 확인해 주세요."
      );
      return false;
    }
    profile = r.profile;
    window.SHEWorkspace?.apply(profile);
    for (const m of scopes) {
      const ok = can(m);
      $(m + "Open").disabled = !ok;
      $(m + "Label").textContent = ok ? (m === "accident" ? "사고관리 열기" : "패널티관리 열기") : "접속 권한 필요";
    }
    $("themeOpen").disabled = false;
    $("gate").hidden = true;
    $("menu").hidden = false;
    const requested = new URLSearchParams(location.search).get("tab");
    if (scopes.includes(requested) && can(requested)) open(requested, true);
    return true;
  }
  async function verify() {
    if (pending) return pending;
    const n = ++seq;
    const task = (async () => {
      try {
        return n === seq && apply(await window.SHESEC.guard("performance", true));
      } catch (_) {
        if (n === seq) lock("권한 확인에 실패했습니다. 다시 확인해 주세요.");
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
  for (const m of scopes) $(m + "Open").onclick = () => open(m);
  $("themeOpen").onclick = () => {
    if (!can("performance")) return;
    try {
      sessionStorage.setItem("she_nav_from_portal", "theme-check.html");
    } catch (_) {}
    location.href = "theme-check.html";
  };
  $("retry").onclick = verify;
  document.addEventListener("she:session-reset", () => {
    seq++;
    pending = null;
    lock("로그인 세션이 종료되었습니다.");
  });
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      seq++;
      pending = null;
      lock("");
      $("gate").hidden = true;
      void verify();
    }
  });
  setInterval(() => {
    if (profile && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

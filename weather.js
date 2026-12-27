(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    url = "https://endearing-cendol-87a590.netlify.app/weather";
  let generation = 0,
    pending = null,
    authorized = false;
  const host = $("weatherFrame"),
    viewport = $("weatherViewport"),
    stage = viewport.parentElement;
  const wideButton = $("weatherWide"),
    viewButton = $("weatherView"),
    layersButton = $("weatherLayers");
  let wide = false,
    entry = 0,
    lockedOrientation = false;
  let mapResizeTimer;
  function updateInfoScale() {
    if (!wide) return;
    const scale = Math.min(0.62, Math.max(0.3, (viewport.clientWidth * 0.43) / 620));
    stage.style.setProperty("--weather-info-scale", String(scale));
  }
  const viewportObserver = window.ResizeObserver ? new ResizeObserver(updateInfoScale) : null;
  if (!viewportObserver) window.addEventListener("resize", updateInfoScale);

  function setInfoView(open) {
    host.classList.toggle("weather-info", open);
    host.classList.remove("weather-layer-view");
    const label = open ? "지도만 보기" : "기상정보";
    viewButton.firstElementChild.textContent = label;
    viewButton.title = label;
    viewButton.setAttribute("aria-label", label);
    viewButton.setAttribute("aria-expanded", String(open));
    layersButton.textContent = "위험 레이어";
    layersButton.hidden = !open;
    const frame = viewport.querySelector("iframe");
    if (wide && !open) frame?.setAttribute("tabindex", "-1");
    else frame?.removeAttribute("tabindex");
  }
  function prepareMap(previousWidth) {
    if (previousWidth <= 0 || previousWidth >= 1024) return;
    // Let the provider move its mobile map to the desktop layout before the final resize.
    const mobilePadding = previousWidth <= 380 ? 26 : 34;
    const mobileMapSize = Math.min(718, Math.max(0, previousWidth - mobilePadding));
    viewport.style.setProperty("--provider-mobile-map", mobileMapSize + "px");
    host.classList.add("map-sizing");
    mapResizeTimer = setTimeout(() => host.classList.remove("map-sizing"), 150);
  }
  function releaseOrientation() {
    if (lockedOrientation) {
      lockedOrientation = false;
      try {
        screen.orientation.unlock();
      } catch {}
    }
  }
  function leaveWide(restore = true) {
    if (!wide) return;
    wide = false;
    entry++;
    releaseOrientation();
    clearTimeout(mapResizeTimer);
    viewportObserver?.disconnect();
    setInfoView(false);
    host.classList.remove("wide", "map-sizing");
    viewport.style.removeProperty("--provider-mobile-map");
    stage.style.removeProperty("--weather-info-scale");
    document.documentElement.classList.remove("weather-wide");
    wideButton.setAttribute("aria-expanded", "false");
    if (document.fullscreenElement === host) document.exitFullscreen().catch(() => {});
    if (restore && authorized) wideButton.focus({ preventScroll: true });
  }
  async function enterWide() {
    const frame = viewport.querySelector("iframe");
    if (wide || !authorized || !frame) return;
    const id = ++entry;
    wide = true;
    prepareMap(frame.clientWidth);
    setInfoView(false);
    host.classList.add("wide");
    document.documentElement.classList.add("weather-wide");
    updateInfoScale();
    viewportObserver?.observe(viewport);
    wideButton.setAttribute("aria-expanded", "true");
    $("weatherExit").focus({ preventScroll: true });
    // Preserve the live iframe. CSS rotates the stage if the browser cannot lock orientation.
    if (!host.requestFullscreen || !document.fullscreenEnabled) return;
    try {
      await host.requestFullscreen();
      if (id !== entry || !wide) {
        if (!wide && document.fullscreenElement === host) await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement === host && screen.orientation?.lock) {
        await screen.orientation.lock("landscape");
        lockedOrientation = true;
        if (!wide || document.fullscreenElement !== host) releaseOrientation();
      }
    } catch {
      /* Browser chrome may remain visible in the CSS view. */
    }
  }
  wideButton.addEventListener("click", enterWide);
  viewButton.addEventListener("click", () => {
    if (wide) setInfoView(!host.classList.contains("weather-info"));
  });
  layersButton.addEventListener("click", () => {
    if (!wide || !host.classList.contains("weather-info")) return;
    const layers = host.classList.toggle("weather-layer-view");
    layersButton.textContent = layers ? "기상정보" : "위험 레이어";
  });
  $("weatherExit").addEventListener("click", () => leaveWide());
  document.addEventListener("fullscreenchange", () => {
    if (wide && !document.fullscreenElement) leaveWide();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && wide) leaveWide();
  });
  function lock(message) {
    generation++;
    authorized = false;
    leaveWide(false);
    viewport.querySelector("iframe")?.remove();
    $("weatherFallback").hidden = true;
    $("weatherFallback").removeAttribute("href");
    $("app").hidden = true;
    $("accessMessage").textContent = message;
    $("access").hidden = false;
    window.SHEWorkspace?.clear();
  }
  function mount(profile) {
    document.querySelector("[data-ehs-workspace]").dataset.ehsWorkspace = "library";
    document.querySelector(".sidebar-footer small").textContent = "LIBRARY";
    $("communityWorkspace").setAttribute("aria-label", "자료실 업무 메뉴");
    window.SHEWorkspace?.apply(profile);
    $("previewEyebrow").textContent = "HANYANG EHS · 자료실";
    $("title").textContent = $("location").textContent = "기상안전관리";
    $("description").textContent = "현장 기상정보 및 기상안전관리";
    $("parent").textContent = "자료실";
    $("parent").href = "ehs-preview.html?module=library";
    $("parent").hidden = $("separator").hidden = false;
    $("previewNote").textContent = "승인된 계정은 모두 열람할 수 있습니다.";
    $("communityWorkspace").hidden = $("access").hidden = false;
    $("access").hidden = true;
    $("app").hidden = false;
    if (!authorized) {
      authorized = true;
      const frame = document.createElement("iframe");
      frame.title = "기상안전관리 원본 서비스";
      frame.referrerPolicy = "no-referrer";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads allow-popups");
      frame.setAttribute("allow", "geolocation");
      frame.loading = "lazy";
      frame.src = url;
      viewport.prepend(frame);
      $("weatherFallback").href = url;
      $("weatherFallback").hidden = false;
    }
  }
  async function verify() {
    if (pending) return pending;
    const n = generation;
    const task = (async () => {
      try {
        const r = await window.SHESEC.guard("safety_view", true);
        if (n !== generation) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock(r?.reason === "maintenance" ? "현재 서버 점검 중입니다." : "승인된 계정만 이용할 수 있습니다.");
          return false;
        }
        mount(r.profile);
        return true;
      } catch {
        if (n === generation) lock("인증에 실패했습니다. 다시 로그인하세요.");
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
  document.addEventListener("she:session-reset", () => {
    pending = null;
    lock("로그인 세션이 종료되었습니다.");
  });
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pagehide", () => {
    pending = null;
    lock("접속 확인 중");
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) void verify();
  });
  setInterval(() => {
    if (authorized && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

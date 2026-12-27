(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    ENDPOINT = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-law",
    KEY = "she_v24_opaque_session_test",
    CHUNK = 5242880,
    ORIGINAL_SIZE = 82497952,
    OPT_SIZE = 33363690,
    OPT_COUNT = 7;
  let SIZE = ORIGINAL_SIZE,
    activeEdition = "original";
  const TOC = [
    ["표지", 1],
    ["개정 주요내용", 3],
    ["전체 목차", 4],
    ["제1편 총칙", 9],
    ["작업장", 12],
    ["통로", 20],
    ["보호구", 25],
    ["관리감독자", 28],
    ["추락·붕괴", 32],
    ["비계", 38],
    ["환기장치", 49],
    ["휴게시설", 53],
    ["제2편 안전기준", 57],
    ["기계·기구 및 설비", 59],
    ["양중기", 78],
    ["차량계 하역운반기계", 93],
    ["고소작업대", 99],
    ["폭발·화재·위험물", 114],
    ["전기", 146],
    ["건설작업", 161],
    ["중량물", 184],
    ["하역작업", 186],
    ["제3편 보건기준", 201],
    ["관리대상 유해물질", 203],
    ["석면", 216],
    ["소음·진동", 240],
    ["온도·습도", 257],
    ["밀폐공간", 285],
    ["근골격계", 303],
    ["제4편 특수형태근로종사자", 312],
    ["부칙", 315],
    ["별표·별지", 322]
  ];
  for (const [label, page] of TOC) $("lawToc").add(new Option(label, String(page)));
  let auth = false,
    admin = false,
    epoch = 0,
    checking = null,
    doc = null,
    loading = null,
    transport = null,
    render = null,
    searchEpoch = 0,
    renderEpoch = 0,
    page = 1,
    zoom = false,
    busy = false,
    canView = false;
  const controllers = new Set(),
    cache = new Map(),
    pending = new Map();
  const slots = new Map(),
    resident = new Map();
  let scrollFrame = 0,
    renderLoop = null,
    desired = [],
    readerGeneration = 0;
  const status = t => ($("lawStatus").textContent = t);
  function rangeParts(begin, end) {
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end > SIZE || end <= begin) throw Error("PDF 구간 오류");
    const out = [];
    for (let i = Math.floor(begin / CHUNK); i <= Math.floor((end - 1) / CHUNK); i++)
      out.push({ i, start: Math.max(0, begin - i * CHUNK), end: Math.min(CHUNK, end - i * CHUNK) });
    return out;
  }
  function resetDocument() {
    searchEpoch++;
    renderEpoch++;
    if (render) {
      try {
        render.cancel();
      } catch {}
      render = null;
    }
    for (const c of controllers) c.abort();
    controllers.clear();
    pending.clear();
    cache.clear();
    const prev = doc || loading;
    doc = null;
    loading = null;
    transport = null;
    if (prev) Promise.resolve(prev.destroy()).catch(() => {});
    clearReader();
    $("lawResults").replaceChildren();
    $("lawSearchStatus").textContent = "";
    $("lawStop").hidden = true;
    $("lawFind").disabled = false;
  }
  function lock(msg) {
    epoch++;
    auth = admin = canView = busy = false;
    checking = null;
    resetDocument();
    $("lawFile").value = "";
    $("lawUpload").hidden = true;
    $("lawViewer").hidden = true;
    $("app").hidden = true;
    $("accessMessage").textContent = msg;
    $("access").hidden = false;
    window.SHEWorkspace?.clear();
  }
  async function api(action, i = null, body = null, binary = false, edition = activeEdition) {
    if (!auth) throw Error("접속 권한이 없습니다.");
    const stamp = epoch;
    const c = new AbortController();
    controllers.add(c);
    try {
      const query = { action, edition };
      if (i !== null) query.part = String(i);
      return await window.SHESEC.edge("she-v24-law", {
        query,
        body,
        ...(body ? { contentType: "application/octet-stream" } : {}),
        binary,
        signal: c.signal,
        timeoutMs: 60000,
        staleMessage: "접속이 종료되었습니다.",
        isCurrent: () => stamp === epoch && auth,
        onDenied: () => void verify()
      });
    } finally {
      controllers.delete(c);
    }
  }
  async function part(i) {
    if (cache.has(i)) {
      const v = cache.get(i);
      cache.delete(i);
      cache.set(i, v);
      return v;
    }
    if (pending.has(i)) return pending.get(i);
    const stamp = epoch;
    const promise = api("read", i, null, true).then(v => {
      if (stamp !== epoch || !auth) throw Error("접속 종료");
      if (v.length !== Math.min(CHUNK, SIZE - i * CHUNK)) throw Error("원문 구간 크기 오류");
      cache.set(i, v);
      while (cache.size > 4) cache.delete(cache.keys().next().value);
      return v;
    });
    pending.set(i, promise);
    try {
      return await promise;
    } finally {
      if (pending.get(i) === promise) pending.delete(i);
    }
  }
  async function fetchRange(begin, end) {
    const out = new Uint8Array(end - begin);
    let offset = 0;
    for (const r of rangeParts(begin, end)) {
      const v = await part(r.i);
      const sub = v.subarray(r.start, r.end);
      out.set(sub, offset);
      offset += sub.length;
    }
    return out;
  }
  function controls() {
    const disabled = !doc || busy;
    $("lawGo").disabled = disabled;
    $("lawToc").disabled = disabled;
    $("lawFind").disabled = disabled || !$("lawStop").hidden;
    $("lawZoom").disabled = disabled;
  }
  async function openPDF() {
    if (!auth || !canView || loading || doc) return;
    const stamp = epoch;
    status("원문 첫 페이지 불러오는 중…");
    $("lawViewer").hidden = false;
    controls();
    try {
      const lib = await window.EHSLibs.ensure("pdfjs");
      if (stamp !== epoch || !auth) return;
      lib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker-3.11.174.min.js";
      const t = new lib.PDFDataRangeTransport(SIZE, new Uint8Array(0));
      transport = t;
      t.requestDataRange = (begin, end) => {
        void fetchRange(begin, end)
          .then(bytes => {
            if (stamp === epoch && auth && transport === t) t.onDataRange(begin, bytes);
          })
          .catch(e => {
            if (stamp === epoch && auth && transport === t) {
              resetDocument();
              status("원문 조회 실패: " + e.message + " · 화면을 다시 열어 주세요.");
              controls();
            }
          });
      };
      t.abort = () => {
        if (transport === t) {
          for (const c of controllers) c.abort();
          cache.clear();
          pending.clear();
        }
      };
      loading = lib.getDocument({
        range: t,
        length: SIZE,
        rangeChunkSize: CHUNK,
        disableAutoFetch: true,
        disableStream: true,
        isEvalSupported: false,
        enableXfa: false
      });
      const d = await loading.promise;
      if (stamp !== epoch || !auth || transport !== t) {
        await d.destroy();
        return;
      }
      if (d.numPages !== 350) throw Error("원문 페이지 수가 일치하지 않습니다.");
      doc = d;
      status((activeEdition === "optimized" ? "경량화 PDF · 31.8 MiB" : "기존 원문 PDF") + " · 연속 열람 · 350페이지");
      buildReader();
      controls();
    } catch (e) {
      if (stamp === epoch && auth) {
        resetDocument();
        status("원문 열람 실패: " + (e.message || "다시 접속하세요."));
        controls();
      }
    }
  }
  function readerWindow(center, total = 350) {
    const result = [center];
    for (const n of [center + 1, center - 1, center + 2, center - 2]) if (n >= 1 && n <= total) result.push(n);
    return result;
  }
  function clearReader() {
    readerGeneration++;
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    desired = [];
    renderLoop = null;
    for (const c of resident.values()) {
      c.width = 1;
      c.height = 1;
      c.remove();
    }
    resident.clear();
    slots.clear();
    $("lawPages").replaceChildren();
  }
  function buildReader() {
    clearReader();
    page = 1;
    $("lawPage").value = "1";
    const list = $("lawPages"),
      frag = document.createDocumentFragment();
    for (let n = 1; n <= doc.numPages; n++) {
      const section = document.createElement("section"),
        label = document.createElement("div"),
        surface = document.createElement("div");
      section.className = "law-sheet";
      section.setAttribute("aria-label", n + "쪽");
      label.className = "law-sheet-label";
      label.textContent = n + " / " + doc.numPages;
      surface.className = "law-sheet-surface";
      surface.textContent = "스크롤하여 페이지 열람";
      section.append(label, surface);
      frag.append(section);
      slots.set(n, { section, surface });
    }
    list.append(frag);
    $("lawViewport").scrollTop = 0;
    scheduleReader();
  }
  function nearestPage() {
    const root = $("lawViewport"),
      target = root.getBoundingClientRect().top + Math.min(root.clientHeight * 0.35, 160);
    let lo = 1,
      hi = slots.size;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (slots.get(mid).section.getBoundingClientRect().bottom < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function scheduleReader() {
    if (!auth || !doc || !slots.size || scrollFrame || document.hidden) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (!auth || !doc || !slots.size || document.hidden) return;
      page = nearestPage();
      if (document.activeElement !== $("lawPage")) $("lawPage").value = String(page);
      desired = readerWindow(page, doc.numPages);
      const keep = new Set(desired);
      for (const [n, c] of resident)
        if (!keep.has(n)) {
          c.width = 1;
          c.height = 1;
          c.remove();
          resident.delete(n);
          const slot = slots.get(n);
          if (slot) slot.surface.textContent = "스크롤하여 페이지 열람";
        }
      if (render && render.pageNumber && !keep.has(render.pageNumber)) {
        try {
          render.task.cancel();
        } catch {}
      }
      pumpReader();
    });
  }
  function pumpReader() {
    if (renderLoop || !auth || !doc || document.hidden) return;
    const d = doc,
      g = readerGeneration,
      stamp = epoch;
    const job = (async () => {
      while (auth && d === doc && g === readerGeneration && stamp === epoch && !document.hidden) {
        const n = desired.find(x => !resident.has(x));
        if (!n) return;
        let canvas = null;
        try {
          const p = await d.getPage(n);
          if (!auth || d !== doc || g !== readerGeneration || stamp !== epoch) return;
          if (!desired.includes(n)) continue;
          const base = p.getViewport({ scale: 1 }),
            vp = p.getViewport({ scale: Math.min(2.7, 2400 / Math.max(base.width, base.height)) });
          canvas = document.createElement("canvas");
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          canvas.setAttribute("aria-label", n + "쪽 원문");
          const task = p.render({ canvasContext: canvas.getContext("2d"), viewport: vp });
          render = { task, pageNumber: n, cancel: () => task.cancel() };
          try {
            await task.promise;
          } finally {
            if (render?.task === task) render = null;
          }
          if (!auth || d !== doc || g !== readerGeneration || stamp !== epoch || !desired.includes(n)) {
            canvas.width = canvas.height = 1;
            continue;
          }
          const slot = slots.get(n);
          if (!slot) {
            canvas.width = canvas.height = 1;
            return;
          }
          slot.surface.replaceChildren(canvas);
          resident.set(n, canvas);
        } catch (e) {
          if (canvas) {
            canvas.width = 1;
            canvas.height = 1;
          }
          if (g !== readerGeneration || stamp !== epoch || d !== doc) return;
          if (e.name === "RenderingCancelledException") continue;
          status("페이지 조회 실패: " + e.message + " · 다시 스크롤하여 재시도하세요.");
          return;
        }
      }
    })();
    renderLoop = job;
    void job.finally(() => {
      if (renderLoop === job) renderLoop = null;
    });
  }
  function draw(n) {
    if (!doc || !auth || !slots.size) return;
    page = Math.max(1, Math.min(doc.numPages, Math.trunc(Number(n) || 1)));
    $("lawPage").value = String(page);
    const root = $("lawViewport"),
      slot = slots.get(page);
    if (!slot) return;
    root.scrollTop += slot.section.getBoundingClientRect().top - root.getBoundingClientRect().top;
    scheduleReader();
  }
  async function loadStatus() {
    const stamp = epoch;
    const data = await api("status");
    if (stamp !== epoch) return;
    admin = data.canUpload === true;
    const optimized = data.optimizedReady === true;
    canView = optimized || data.ready === true;
    activeEdition = optimized ? "optimized" : "original";
    SIZE = optimized ? OPT_SIZE : ORIGINAL_SIZE;
    $("lawUpload").hidden = optimized || !admin;
    $("lawViewer").hidden = !canView;
    $("lawProgress").value = OPT_COUNT - (data.optimizedMissing?.length ?? OPT_COUNT);
    if (canView) await openPDF();
    else status(admin ? "경량화 PDF를 등록해 주세요." : "원문 자료 등록 준비 중입니다.");
    return data;
  }
  async function upload() {
    if (!auth || !admin || busy) return;
    const file = $("lawFile").files[0];
    if (!file || file.size !== OPT_SIZE || !/\.pdf$/i.test(file.name)) {
      status("제공된 2차 경량화 PDF(33,363,690바이트)를 선택해 주세요.");
      return;
    }
    busy = true;
    $("lawUploadButton").disabled = true;
    controls();
    const stamp = epoch;
    try {
      const data = await api("status");
      if (!Array.isArray(data.optimizedMissing)) throw Error("경량화 등록 기능을 확인할 수 없습니다.");
      $("lawProgress").value = OPT_COUNT - data.optimizedMissing.length;
      for (const i of data.optimizedMissing) {
        if (stamp !== epoch || !auth || !admin) throw Error("접속 종료");
        status("경량화 PDF 등록 중 · " + ($("lawProgress").value + 1) + "/" + OPT_COUNT);
        await api("upload", i, file.slice(i * CHUNK, Math.min(OPT_SIZE, (i + 1) * CHUNK), "application/octet-stream"), false, "optimized");
        $("lawProgress").value++;
      }
      const done = await api("status");
      if (stamp === epoch) {
        if (done.optimizedReady !== true) throw Error("경량화본 등록 검증 실패");
        status("등록 완료 · 경량화 PDF로 전환");
        location.reload();
      }
    } catch (e) {
      if (stamp === epoch) status("등록 실패: " + e.message + " · 같은 PDF를 다시 선택하면 남은 구간부터 등록합니다.");
    } finally {
      if (stamp === epoch) {
        busy = false;
        $("lawUploadButton").disabled = false;
        controls();
      }
    }
  }
  async function verify() {
    if (checking) return checking;
    const stamp = epoch;
    const job = (async () => {
      try {
        const r = await window.SHESEC.guard("safety_view", true);
        if (stamp !== epoch) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock(r?.reason === "maintenance" ? "서버 점검 중입니다." : "승인된 계정만 이용할 수 있습니다.");
          return false;
        }
        const first = !auth;
        auth = true;
        admin = r.profile.role === "super_admin";
        if (!admin) $("lawUpload").hidden = true;
        window.SHEWorkspace?.apply(r.profile);
        $("access").hidden = true;
        $("app").hidden = false;
        $("communityWorkspace").hidden = false;
        if (first) {
          try {
            await loadStatus();
          } catch (e) {
            if (stamp === epoch) status("자료 상태 조회 실패: " + e.message);
          }
        }
        return true;
      } catch {
        if (stamp === epoch) lock("인증에 실패했습니다. 다시 접속해 주세요.");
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
  const normalize = s => String(s).normalize("NFKC").replace(/\s+/g, "").toLocaleLowerCase("ko");
  async function find() {
    if (!doc || !auth) return;
    const term = normalize($("lawQuery").value);
    if (!term) {
      $("lawSearchStatus").textContent = "검색어를 입력해 주세요.";
      return;
    }
    const stamp = ++searchEpoch,
      d = doc;
    $("lawResults").replaceChildren();
    $("lawStop").hidden = false;
    controls();
    let hits = 0;
    try {
      for (let n = 1; n <= d.numPages; n++) {
        if (stamp !== searchEpoch || !auth || doc !== d) return;
        const p = await d.getPage(n),
          c = await p.getTextContent();
        if (stamp !== searchEpoch || !auth || doc !== d) return;
        if (normalize(c.items.map(i => i.str || "").join("")).includes(term)) {
          hits++;
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = n + "쪽";
          b.onclick = () => void draw(n);
          $("lawResults").append(b);
        }
        $("lawSearchStatus").textContent = n + "/350쪽 검색 · " + hits + "개 페이지";
      }
      if (stamp === searchEpoch) $("lawSearchStatus").textContent = "검색 완료 · " + hits + "개 페이지";
    } catch (e) {
      if (stamp === searchEpoch) $("lawSearchStatus").textContent = "검색 실패: " + e.message;
    } finally {
      if (stamp === searchEpoch) {
        $("lawStop").hidden = true;
        controls();
      }
    }
  }
  $("lawUploadButton").onclick = () => void upload();
  $("lawViewport").addEventListener("scroll", scheduleReader, { passive: true });
  window.addEventListener("resize", scheduleReader, { passive: true });
  $("lawGo").onclick = () => void draw($("lawPage").value);
  $("lawPage").onkeydown = e => {
    if (e.key === "Enter") void draw($("lawPage").value);
  };
  $("lawToc").onchange = () => {
    if ($("lawToc").value) void draw($("lawToc").value);
  };
  $("lawZoom").onclick = () => {
    zoom = !zoom;
    $("lawViewport").classList.toggle("law-zoom", zoom);
    $("lawZoom").setAttribute("aria-pressed", String(zoom));
    $("lawZoom").textContent = zoom ? "원래 크기" : "확대";
    draw(page);
  };
  $("lawFind").onclick = () => void find();
  $("lawQuery").onkeydown = e => {
    if (e.key === "Enter" && $("lawStop").hidden) void find();
  };
  $("lawStop").onclick = () => {
    searchEpoch++;
    $("lawStop").hidden = true;
    $("lawSearchStatus").textContent += " · 검색 중단";
    controls();
  };
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void verify();
      scheduleReader();
    }
  });
  window.addEventListener("pagehide", () => {
    epoch++;
    auth = false;
    checking = null;
    resetDocument();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) void verify();
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

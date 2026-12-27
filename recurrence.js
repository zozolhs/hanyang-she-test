(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    form = $("rpForm"),
    endpoint = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-recurrence-v2",
    sessionKey = "she_v24_opaque_session_test";
  let auth = false,
    writable = false,
    superAccess = false,
    epoch = 0,
    verifying = null,
    busy = false,
    view = "rpList",
    rows = [],
    current = null,
    editing = null,
    uploadId = null,
    pdf = null,
    loadingTask = null,
    renderTask = null,
    imageURL = null,
    page = 1,
    dirty = false;
  const mobile = () =>
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    matchMedia("(max-width:700px)").matches;
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };
  const size = n => (n >= 1048576 ? (n / 1048576).toFixed(2) + " MB" : Math.ceil(n / 1024) + " KB");
  const kst = () =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  function msg(t, error = false) {
    const n = $("rpMessage");
    n.textContent = t;
    n.hidden = !t;
    n.classList.toggle("error", error);
  }
  function screen(id) {
    view = id;
    for (const k of ["rpList", "rpEditor", "rpDetail"]) $(k).hidden = k !== id;
    controls();
  }
  function controls() {
    for (const e of document.querySelectorAll(".community-content button,.community-content input,.community-content select"))
      e.disabled = busy;
    $("rpOriginalDownload").hidden = mobile() || !superAccess;
    $("rpNew").hidden = !writable;
    $("rpEdit").hidden = !writable;
    $("rpDelete").hidden = !superAccess;
    $("rpPrev").disabled = busy || page <= 1;
    $("rpNext").disabled = busy || !pdf || page >= pdf.numPages;
    $("rpZoom").disabled = busy;
  }
  function clearPreview() {
    if (renderTask) {
      try {
        renderTask.cancel();
      } catch {}
      renderTask = null;
    }
    const old = pdf || loadingTask;
    pdf = null;
    loadingTask = null;
    if (old) Promise.resolve(old.destroy()).catch(() => {});
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = null;
    $("rpImage").removeAttribute("src");
    $("rpImage").hidden = true;
    $("rpCanvas").hidden = true;
    $("rpCanvas").width = 1;
    $("rpCanvas").height = 1;
    $("rpPrev").hidden = true;
    $("rpNext").hidden = true;
    $("rpPage").textContent = "";
    $("rpViewport").classList.remove("rp-zoom");
    $("rpZoom").textContent = "확대";
    $("rpViewStatus").hidden = false;
    page = 1;
  }
  function lock(text) {
    epoch++;
    auth = false;
    writable = superAccess = false;
    busy = false;
    verifying = null;
    rows = [];
    current = editing = null;
    dirty = false;
    uploadId = null;
    clearPreview();
    form.reset();
    $("rpRows").replaceChildren();
    $("rpTitle").textContent = "";
    $("rpMeta").textContent = "";
    for (const id of ["rpCount", "rpMonthCount", "rpBytes"]) $(id).textContent = "–";
    window.SHEWorkspace?.clear();
    $("app").hidden = true;
    $("communityWorkspace").hidden = true;
    $("denial").textContent = text;
    $("denied").hidden = false;
    msg("");
  }
  async function verify() {
    if (verifying) return verifying;
    const n = epoch;
    const task = (async () => {
      try {
        const r = await window.SHESEC.guard("recurrence", true);
        if (n !== epoch) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock("최고관리자만 이용할 수 있습니다.");
          return false;
        }
        const oldWrite = writable;
        writable = window.SHESEC.canWrite(r.profile, "recurrence");
        superAccess = r.profile.role === "super_admin";
        window.SHEWorkspace?.apply(r.profile);
        if (oldWrite && !writable && view === "rpEditor") {
          editing = null;
          uploadId = null;
          dirty = false;
          form.reset();
          screen("rpList");
          msg("수정 권한이 변경되었습니다.");
        }
        if (!superAccess) rows = rows.filter(x => x.status === "ready");
        controls();
        if (!auth) {
          auth = true;
          $("denied").hidden = true;
          $("app").hidden = false;
          $("communityWorkspace").hidden = false;
          screen("rpList");
          void run(load);
        }
        return true;
      } catch {
        if (n === epoch) lock("인증에 실패했습니다. 다시 로그인하세요.");
        return false;
      }
    })();
    verifying = task;
    try {
      return await task;
    } finally {
      if (verifying === task) verifying = null;
    }
  }
  async function api(action, data = {}, binary = false) {
    if (!auth || (["delete", "original"].includes(action) ? !superAccess : !["list", "view"].includes(action) && !writable))
      throw Error("접속 권한이 없습니다.");
    const n = epoch;
    const upload = data instanceof FormData;
    return window.SHESEC.edge("she-v24-recurrence-v2", {
      ...(upload ? { body: data } : { json: { action, ...data } }),
      binary: binary ? "blob" : false,
      isCurrent: () => n === epoch && auth,
      onDenied: () => void verify()
    });
  }
  async function run(fn) {
    if (!auth || busy) return;
    const n = epoch;
    busy = true;
    controls();
    msg("");
    try {
      await fn();
    } catch (e) {
      if (n === epoch) msg(e?.message || "작업 실패", true);
    } finally {
      if (n === epoch) {
        busy = false;
        controls();
      }
    }
  }
  // One temporary formatter and one scan per render, no persistent data index.
  function recurrenceListData(rows, year, term, month) {
    const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
    let ready = 0,
      monthCount = 0,
      bytes = 0;
    const filtered = [];
    for (const r of rows) {
      if (r.status === "ready") {
        ready++;
        const d = new Date(r.created_at);
        if (Number.isFinite(d.getTime()) && formatter.format(d).slice(0, 7) === month) monthCount++;
        bytes = bytes + Number(r.original_size) + (r.has_separate_preview ? Number(r.preview_size) : 0);
      }
      if ((!year || r.incident_date.startsWith(year)) && (!term || (r.title + " " + r.category).toLowerCase().includes(term)))
        filtered.push(r);
    }
    return { ready, monthCount, bytes, filtered };
  }
  function renderList() {
    const year = $("rpYear").value,
      term = $("rpSearch").value.trim().toLowerCase();
    const { ready, monthCount, bytes, filtered } = recurrenceListData(rows, year, term, kst().slice(0, 7));
    $("rpCount").textContent = ready + "건";
    $("rpMonthCount").textContent = monthCount + "건";
    $("rpBytes").textContent = size(bytes);
    const body = $("rpRows");
    body.replaceChildren();
    for (const r of filtered) {
      const tr = el("tr"),
        title = el("td"),
        button = el("button", r.title, "post-link");
      button.type = "button";
      button.disabled = busy;
      button.onclick = () => void run(() => open(r));
      title.append(button);
      const actions = el("td"),
        act = el("button", r.status === "ready" ? "열람" : "정리");
      act.type = "button";
      act.onclick = () => (r.status === "ready" ? void run(() => open(r)) : void run(() => remove(r)));
      actions.append(act);
      tr.append(
        el("td", r.incident_date),
        title,
        el("td", r.category),
        el("td", size(Number(r.original_size) + (r.has_separate_preview ? Number(r.preview_size) : 0))),
        actions
      );
      if (r.status !== "ready") button.disabled = true;
      body.append(tr);
    }
    if (!filtered.length) {
      const tr = el("tr"),
        td = el("td", "등록된 자료가 없습니다.");
      td.colSpan = 5;
      tr.append(td);
      body.append(tr);
    }
  }
  async function load() {
    const result = await api("list");
    rows = result.rows || [];
    const old = $("rpYear").value;
    $("rpYear").replaceChildren(new Option("전체 연도", ""));
    for (const year of [...new Set(rows.map(r => r.incident_date.slice(0, 4)))].sort().reverse())
      $("rpYear").append(new Option(year, year));
    $("rpYear").value = Array.from($("rpYear").options).some(o => o.value === old) ? old : "";
    renderList();
  }
  async function draw(n) {
    if (!pdf) return;
    const doc = pdf,
      stamp = epoch,
      p = await doc.getPage(n);
    if (doc !== pdf || stamp !== epoch || !auth) return;
    const base = p.getViewport({ scale: 1 }),
      scale = Math.min(2, 2200 / Math.max(base.width, base.height)),
      viewport = p.getViewport({ scale });
    const c = $("rpCanvas");
    c.width = Math.ceil(viewport.width);
    c.height = Math.ceil(viewport.height);
    renderTask = p.render({ canvasContext: c.getContext("2d"), viewport });
    try {
      await renderTask.promise;
    } finally {
      renderTask = null;
    }
    if (doc !== pdf || stamp !== epoch || !auth) return;
    page = n;
    c.hidden = false;
    $("rpViewStatus").hidden = true;
    $("rpPage").textContent = page + " / " + doc.numPages;
    $("rpPrev").hidden = doc.numPages === 1;
    $("rpNext").hidden = doc.numPages === 1;
    controls();
  }
  async function open(r) {
    if (r.status !== "ready") return;
    clearPreview();
    current = r;
    screen("rpDetail");
    $("rpTitle").textContent = r.title;
    $("rpMeta").textContent =
      r.incident_date +
      " · " +
      (r.company || "업체 미지정") +
      " · " +
      r.category +
      " · " +
      r.original_name +
      " (" +
      size(r.original_size) +
      ")";
    $("rpViewStatus").textContent = "자료 불러오는 중…";
    const n = epoch;
    try {
      const blob = await api("view", { id: r.id }, true);
      if (n !== epoch || current !== r) return;
      if (blob.type.startsWith("image/")) {
        imageURL = URL.createObjectURL(blob);
        $("rpImage").src = imageURL;
        $("rpImage").hidden = false;
        $("rpViewStatus").hidden = true;
        return;
      }
      if (blob.type !== "application/pdf") throw Error("지원하지 않는 열람 형식입니다.");
      const lib = await window.EHSLibs.ensure("pdfjs");
      if (n !== epoch || current !== r) return;
      lib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker-3.11.174.min.js";
      loadingTask = lib.getDocument({
        data: new Uint8Array(await blob.arrayBuffer()),
        isEvalSupported: false,
        disableFontFace: true,
        useSystemFonts: true
      });
      const doc = await loadingTask.promise;
      if (n !== epoch || current !== r) {
        await doc.destroy();
        return;
      }
      pdf = doc;
      await draw(1);
    } catch (e) {
      if (n === epoch && current === r) {
        $("rpViewStatus").hidden = false;
        $("rpViewStatus").textContent = "열람 실패 · " + (e?.message || "새로고침 후 다시 시도하세요.");
      }
      throw e;
    }
  }
  function editor(r = null) {
    if (!writable) return;
    editing = r;
    uploadId = null;
    dirty = false;
    form.reset();
    $("rpEditTitle").textContent = r ? "재발방지 정보 수정" : "재발방지 등록";
    $("rpFiles").hidden = !!r;
    $("rpOriginal").required = !r;
    $("rpPreview").required = false;
    $("rpPreviewWrap").hidden = true;
    $("rpSave").textContent = r ? "수정 저장" : "등록";
    if (r) {
      for (const k of ["title", "incident_date", "category", "company"]) form.elements.namedItem(k).value = r[k] ?? "";
    } else form.elements.namedItem("incident_date").value = kst();
    screen("rpEditor");
  }
  async function remove(r) {
    if (!superAccess) return;
    if (!confirm(r.title + " 자료를 삭제하시겠습니까? 원본과 열람용 파일이 함께 삭제됩니다.")) return;
    await api("delete", { id: r.id });
    clearPreview();
    current = null;
    screen("rpList");
    await load();
    msg("삭제 완료");
  }
  $("rpRefresh").onclick = () => void run(load);
  $("rpYear").onchange = renderList;
  $("rpSearch").oninput = renderList;
  $("rpNew").onclick = () => {
    if (auth && !busy) editor();
  };
  $("rpOriginal").onchange = () => {
    const p = /\.pptx$/i.test($("rpOriginal").files[0]?.name || "");
    $("rpPreviewWrap").hidden = !p;
    $("rpPreview").required = p;
    if (!p) $("rpPreview").value = "";
  };
  $("rpCancel").onclick = () => {
    if (dirty && !confirm("작성한 내용을 취소하시겠습니까?")) return;
    dirty = false;
    uploadId = null;
    editing = null;
    form.reset();
    clearPreview();
    current = null;
    screen("rpList");
  };
  form.addEventListener("input", () => {
    dirty = true;
  });
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (!writable || !form.reportValidity() || busy || !auth) return;
    const payload = Object.fromEntries(
      ["title", "incident_date", "category", "company"].map(k => [k, form.elements.namedItem(k).value.trim()])
    );
    if (!payload.title) return msg("제목을 입력하세요.", true);
    const original = $("rpOriginal").files[0],
      preview = $("rpPreview").files[0];
    if (
      !editing &&
      (!original || original.size > 20 * 1048576 || preview?.size > 20 * 1048576 || original.size + (preview?.size || 0) > 24 * 1048576)
    )
      return msg("파일당 20MB, 전체 24MB 제한을 확인하세요.", true);
    void run(async () => {
      if (editing) {
        await api("update", { id: editing.id, ...payload });
      } else {
        uploadId = uploadId || crypto.randomUUID();
        const data = new FormData();
        for (const [k, v] of Object.entries({ ...payload, id: uploadId })) data.append(k, v);
        data.append("original", original);
        if (/\.pptx$/i.test(original.name)) {
          if (!preview) throw Error("PPTX 열람용 PDF 또는 이미지를 추가하세요.");
          data.append("preview", preview);
        }
        msg("파일을 서버에 저장하고 있습니다.");
        await api("upload", data);
      }
      dirty = false;
      uploadId = null;
      editing = null;
      form.reset();
      clearPreview();
      current = null;
      screen("rpList");
      await load();
      msg("저장 완료");
    });
  });
  $("rpBack").onclick = () => {
    clearPreview();
    current = null;
    screen("rpList");
    msg("");
  };
  $("rpPrev").onclick = () => void run(() => draw(page - 1));
  $("rpNext").onclick = () => void run(() => draw(page + 1));
  $("rpZoom").onclick = () => {
    const expanded = $("rpViewport").classList.toggle("rp-zoom");
    $("rpZoom").textContent = expanded ? "화면 맞춤" : "확대";
  };
  $("rpEdit").onclick = () => {
    if (current && !busy) {
      clearPreview();
      editor(current);
    }
  };
  $("rpDelete").onclick = () => {
    if (current) void run(() => remove(current));
  };
  $("rpOriginalDownload").onclick = () => {
    if (!superAccess || mobile() || !current) return;
    void run(async () => {
      const r = current,
        blob = await api("original", { id: r.id }, true),
        url = URL.createObjectURL(blob);
      const a = el("a");
      a.href = url;
      a.download = r.original_name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  };
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 확인이 필요합니다.");
      void verify();
    }
  });
  window.addEventListener("resize", controls);
  window.addEventListener("beforeunload", e => {
    if (dirty || (busy && view === "rpEditor")) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

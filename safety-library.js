// 현장기준 > 안전자료실. Pictures are compressed on this device (safety-image-worker.mjs) before upload.
(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    FN = "she-v24-safety-library",
    MAX_FILES = 20,
    MAX_SOURCE = 50 * 1048576;
  let auth = false,
    admin = false,
    epoch = 0,
    verifying = null,
    busy = false,
    view = "slList",
    listScroll = 0;
  let rows = [],
    total = 0,
    offset = 0,
    pageSize = 24,
    search = "",
    current = null,
    imageURL = null,
    picks = [],
    worker = null,
    jobs = new Map(),
    jobId = 0;
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };
  const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  const size = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB");
  const saved = (from, to) => (from > to ? ((1 - to / from) * 100).toFixed(1).replace(/\.0$/, "") + "% 감소" : "원본 유지");
  function msg(text, error = false) {
    const n = $("slMessage");
    n.textContent = text;
    n.hidden = !text;
    n.classList.toggle("error", error);
  }
  function controls() {
    for (const e of document.querySelectorAll(".community-content button,.community-content input")) e.disabled = busy;
    for (const id of ["slNew", "slEdit", "slDelete"]) $(id).hidden = !admin;
    $("slPrev").disabled = busy || offset <= 0;
    $("slNext").disabled = busy || offset + pageSize >= total;
    $("slZoom").disabled = busy || !imageURL;
    // Compressing goes on in the background, so 취소 stays usable; 등록 waits for every picture.
    $("slSave").disabled = busy || !picks.some(p => p.done) || picks.some(p => !p.done && !p.error);
  }
  function screen(id) {
    view = id;
    for (const k of ["slList", "slEditor", "slDetail"]) $(k).hidden = k !== id;
    controls();
  }
  function clearImage() {
    const img = $("slImage");
    img.removeAttribute("src");
    img.hidden = true;
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = null;
    $("slViewport").classList.remove("sl-zoom");
    $("slZoom").textContent = "확대";
  }
  function stopWorker() {
    worker?.terminate();
    worker = null;
    for (const j of jobs.values()) j.reject(Error("취소"));
    jobs.clear();
  }
  function clearPicks() {
    stopWorker();
    for (const p of picks) if (p.url) URL.revokeObjectURL(p.url);
    picks = [];
    $("slPicks").replaceChildren();
    $("slForm").reset();
  }
  function lock(text) {
    epoch++;
    auth = admin = busy = false;
    verifying = null;
    rows = [];
    total = offset = listScroll = 0;
    search = "";
    current = null;
    clearImage();
    clearPicks();
    $("slGrid").replaceChildren();
    $("slSearch").value = "";
    for (const k of ["slTitle", "slDate", "slInfo", "slCount", "slPage"]) $(k).textContent = "";
    $("slEditForm").hidden = true;
    $("slEditForm").reset();
    window.SHEWorkspace?.clear();
    $("app").hidden = true;
    $("communityWorkspace").hidden = true;
    $("accessMessage").textContent = text;
    $("access").hidden = false;
    msg("");
  }
  async function verify() {
    if (verifying) return verifying;
    const n = epoch;
    const task = (async () => {
      try {
        const r = await window.SHESEC.guard("safety_view", true);
        if (n !== epoch) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock(r?.reason === "maintenance" ? "현재 서버 점검 중입니다." : "승인된 계정만 이용할 수 있습니다.");
          return false;
        }
        admin = r.profile.role === "super_admin";
        window.SHEWorkspace?.apply(r.profile);
        if (!admin) {
          $("slEditForm").hidden = true;
          if (view === "slEditor") {
            clearPicks();
            screen("slList");
          }
        }
        controls();
        if (!auth) {
          auth = true;
          $("access").hidden = true;
          $("app").hidden = false;
          $("communityWorkspace").hidden = false;
          screen("slList");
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
  function call(options) {
    if (!auth) throw Error("접속 권한이 없습니다.");
    const n = epoch;
    return window.SHESEC.edge(FN, { timeoutMs: 60000, ...options, isCurrent: () => n === epoch && auth, onDenied: () => void verify() });
  }
  const api = (action, data = {}, binary) => call({ json: { action, ...data }, binary });
  async function run(fn) {
    if (!auth || busy) return;
    const n = epoch;
    busy = true;
    controls();
    msg("");
    try {
      await fn();
    } catch (e) {
      if (n === epoch) msg(e?.name === "AbortError" ? "서버 응답이 늦습니다. 다시 시도하세요." : e?.message || "작업 실패", true);
    } finally {
      if (n === epoch) {
        busy = false;
        controls();
      }
    }
  }

  // 목록
  async function load() {
    let r = await api("list", { offset, search });
    if (!r.rows.length && offset > 0) {
      offset = 0;
      r = await api("list", { offset, search });
    }
    rows = r.rows;
    total = r.total;
    pageSize = r.page || 24;
    render();
  }
  function render() {
    $("slCount").textContent = (search ? "검색 결과 " : "전체 ") + total + "건";
    const pages = Math.max(1, Math.ceil(total / pageSize));
    $("slPage").textContent = offset / pageSize + 1 + " / " + pages;
    $("slPager").hidden = pages < 2;
    const grid = $("slGrid");
    grid.replaceChildren();
    for (const r of rows) {
      const b = el("button", undefined, "sl-card"),
        img = el("img");
      b.type = "button";
      img.src = r.thumb;
      img.alt = "";
      img.loading = "lazy";
      b.append(img, el("strong", r.title), el("span", r.doc_date + " · " + size(r.file_size)));
      b.onclick = () => void run(() => open(r));
      grid.append(b);
    }
    $("slEmpty").hidden = rows.length > 0;
    $("slEmpty").textContent = search ? "검색 결과가 없습니다." : "등록된 안전자료가 없습니다.";
  }

  // 보기
  function heading() {
    $("slTitle").textContent = current.title;
    $("slDate").textContent = current.doc_date;
    $("slInfo").textContent =
      size(current.file_size) + " (원본 " + size(current.source_size) + ", " + saved(current.source_size, current.file_size) + ")";
  }
  async function open(r) {
    if (view === "slList") listScroll = scrollY;
    const n = epoch,
      blob = await api("view", { id: r.id }, "blob");
    if (n !== epoch) return;
    clearImage();
    const url = URL.createObjectURL(blob),
      img = $("slImage");
    img.src = url;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      img.removeAttribute("src");
      throw Error("이 브라우저가 이미지 형식을 지원하지 않습니다. 브라우저를 최신 버전으로 업데이트하세요.");
    }
    if (n !== epoch) {
      URL.revokeObjectURL(url);
      img.removeAttribute("src");
      return;
    }
    imageURL = url;
    img.alt = r.title;
    img.hidden = false;
    current = r;
    $("slEditForm").hidden = true;
    heading();
    screen("slDetail");
    $("slDetail").scrollIntoView({ block: "start" });
  }
  function toList() {
    clearImage();
    current = null;
    screen("slList");
    scrollTo(0, listScroll);
  }
  $("slBack").onclick = () => {
    msg("");
    toList();
  };
  $("slZoom").onclick = () => {
    $("slZoom").textContent = $("slViewport").classList.toggle("sl-zoom") ? "화면 맞춤" : "확대";
  };
  $("slEdit").onclick = () => {
    const f = $("slEditForm");
    f.hidden = !f.hidden;
    if (!f.hidden) {
      f.elements.namedItem("title").value = current.title;
      f.elements.namedItem("doc_date").value = current.doc_date;
      f.elements.namedItem("title").focus();
    }
  };
  $("slEditCancel").onclick = () => {
    $("slEditForm").hidden = true;
  };
  $("slEditForm").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.currentTarget,
      title = f.elements.namedItem("title").value.trim(),
      doc_date = f.elements.namedItem("doc_date").value;
    if (!title) return msg("제목을 입력하세요.", true);
    void run(async () => {
      const r = await api("update", { id: current.id, revision: current.revision, title, doc_date });
      current = { ...current, ...r.row };
      f.hidden = true;
      heading();
      await load();
      msg("수정했습니다.");
    });
  });
  $("slDelete").onclick = () => {
    if (!current || !confirm("'" + current.title + "' 자료를 삭제하시겠습니까? 이미지도 함께 삭제되며 되돌릴 수 없습니다.")) return;
    void run(async () => {
      await api("delete", { id: current.id, revision: current.revision });
      toList();
      await load();
      msg("삭제했습니다.");
    });
  };

  // 등록: 고르면 바로 압축하고, 줄어든 이미지를 확인한 뒤 등록한다.
  function compress(file, step) {
    if (!worker) {
      worker = new Worker("./safety-image-worker.mjs?v=20261226-1", { type: "module" });
      worker.onmessage = e => {
        const { id, result, error, step: n } = e.data,
          j = jobs.get(id);
        if (!j) return;
        if (n !== undefined) return j.step(n);
        jobs.delete(id);
        if (error) j.reject(Error(error));
        else j.resolve(result);
      };
      worker.onerror = () => {
        for (const j of jobs.values())
          j.reject(Error("압축 기능을 불러오지 못했습니다. 브라우저를 최신 버전으로 업데이트하거나 새로고침하세요."));
        jobs.clear();
        worker?.terminate();
        worker = null;
      };
    }
    const id = ++jobId;
    return new Promise((resolve, reject) => {
      jobs.set(id, { resolve, reject, step });
      worker.postMessage({ id, file });
    });
  }
  const dataURL = blob =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(Error("이미지를 읽을 수 없습니다."));
      r.readAsDataURL(blob);
    });
  function pickRow(p) {
    const li = el("li", undefined, "sl-pick"),
      link = el("a", undefined, "sl-pick-image"),
      body = el("div", undefined, "sl-pick-body"),
      label = el("label", "제목"),
      input = el("input"),
      state = el("p", "압축 대기 중", "sl-pick-state"),
      remove = el("button", "빼기");
    input.maxLength = 200;
    input.required = true;
    input.value = p.file.name
      .replace(/\.[^.]+$/, "")
      .trim()
      .slice(0, 200);
    label.append(input);
    state.setAttribute("aria-live", "polite");
    remove.type = "button";
    remove.onclick = () => {
      if (p.url) URL.revokeObjectURL(p.url);
      p.removed = true;
      picks = picks.filter(x => x !== p);
      li.remove();
      controls();
    };
    body.append(label, state);
    li.append(link, body, remove);
    $("slPicks").append(li);
    Object.assign(p, { li, link, input, state });
  }
  async function process(list) {
    for (const p of list) {
      if (p.removed || !picks.includes(p)) continue;
      try {
        if (p.file.size > MAX_SOURCE) throw Error("50MB 이하 이미지만 등록할 수 있습니다.");
        if (/gif$/i.test(p.file.type)) throw Error("움직이는 GIF는 등록할 수 없습니다.");
        p.state.textContent = "압축 준비 중…";
        const r = await compress(p.file, n => {
          p.state.textContent = n ? "압축 한계를 찾는 중… (" + n + "번째 비교)" : "마지막으로 더 줄이는 중…";
        });
        if (r.blob.size > 5 * 1048576) throw Error("압축 후에도 5MB를 넘어 등록할 수 없습니다.");
        p.thumb = await dataURL(r.thumb);
        if (p.removed || !picks.includes(p)) continue;
        p.result = r;
        p.url = URL.createObjectURL(r.blob);
        p.done = true;
        const img = el("img");
        img.src = p.thumb;
        img.alt = "압축된 이미지 크게 보기";
        p.link.href = p.url;
        p.link.target = "_blank";
        p.link.rel = "noopener";
        p.link.append(img);
        p.state.replaceChildren(el("strong", size(p.file.size) + " → " + size(r.blob.size)), el("span", saved(p.file.size, r.blob.size)));
      } catch (e) {
        if (p.removed || !picks.includes(p)) continue;
        p.error = true;
        p.state.textContent = e?.message || "압축 실패";
        p.state.classList.add("error");
      }
      controls();
    }
  }
  let chain = Promise.resolve();
  function add(files) {
    if (!admin || busy || !files.length) return;
    msg("");
    const list = [...files].slice(0, Math.max(0, MAX_FILES - picks.length)).map(file => ({ id: crypto.randomUUID(), file }));
    if (list.length < files.length) msg("한 번에 " + MAX_FILES + "장까지 등록할 수 있어 앞의 " + list.length + "장만 추가했습니다.", true);
    for (const p of list) {
      picks.push(p);
      pickRow(p);
    }
    controls();
    chain = chain.then(() => process(list));
  }
  $("slNew").onclick = () => {
    if (!admin || busy) return;
    listScroll = scrollY;
    clearPicks();
    $("slForm").elements.namedItem("doc_date").value = today();
    msg("");
    screen("slEditor");
  };
  $("slFile").addEventListener("change", e => {
    add(e.target.files);
    e.target.value = "";
  });
  const drop = $("slDrop");
  for (const t of ["dragenter", "dragover"])
    drop.addEventListener(t, e => {
      e.preventDefault();
      drop.classList.add("over");
    });
  for (const t of ["dragleave", "drop"])
    drop.addEventListener(t, e => {
      e.preventDefault();
      drop.classList.remove("over");
    });
  drop.addEventListener("drop", e => add(e.dataTransfer?.files || []));
  $("slCancel").onclick = () => {
    if (picks.length && !confirm("등록하지 않은 이미지가 있습니다. 취소하시겠습니까?")) return;
    clearPicks();
    msg("");
    screen("slList");
    scrollTo(0, listScroll);
  };
  $("slForm").addEventListener("submit", e => {
    e.preventDefault();
    const ready = picks.filter(p => p.done),
      doc_date = e.currentTarget.elements.namedItem("doc_date").value;
    if (!admin || !ready.length || !doc_date) return;
    const blank = ready.find(p => !p.input.value.trim());
    if (blank) {
      blank.input.focus();
      return msg("제목을 입력하세요.", true);
    }
    void run(async () => {
      let n = 0,
        from = 0,
        to = 0;
      const count = ready.length;
      // The first picked file ends up first in the list (newest first), so send them in reverse.
      for (const p of [...ready].reverse()) {
        msg("등록 중… (" + ++n + " / " + count + ")");
        const d = new FormData();
        d.append("id", p.id);
        d.append("title", p.input.value.trim());
        d.append("doc_date", doc_date);
        d.append("width", p.result.width);
        d.append("height", p.result.height);
        d.append("source_size", p.file.size);
        d.append("thumb", p.thumb);
        d.append("file", p.result.blob, "image");
        await call({ body: d });
        from += p.file.size;
        to += p.result.blob.size;
        // Registered ones leave the screen at once: a retry after an error sends only the rest.
        URL.revokeObjectURL(p.url);
        p.removed = true;
        p.li.remove();
        picks = picks.filter(x => x !== p);
      }
      const left = picks.length;
      if (!left) {
        clearPicks();
        screen("slList");
      }
      offset = 0;
      search = "";
      $("slSearch").value = "";
      await load();
      msg(
        count +
          "건을 등록했습니다. " +
          size(from) +
          " → " +
          size(to) +
          " (" +
          saved(from, to) +
          ")" +
          (left ? " · 압축하지 못한 " + left + "장은 남아 있습니다." : "")
      );
    });
  });
  $("slSearchForm").addEventListener("submit", e => {
    e.preventDefault();
    void run(async () => {
      search = $("slSearch").value.trim();
      offset = 0;
      await load();
    });
  });
  $("slReset").onclick = () =>
    void run(async () => {
      search = "";
      offset = 0;
      $("slSearch").value = "";
      await load();
    });
  $("slPrev").onclick = () =>
    void run(async () => {
      offset = Math.max(0, offset - pageSize);
      await load();
      scrollTo(0, 0);
    });
  $("slNext").onclick = () =>
    void run(async () => {
      offset += pageSize;
      await load();
      scrollTo(0, 0);
    });
  addEventListener("beforeunload", e => {
    if (picks.length) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  const side = document.querySelector("#communityWorkspace details");
  if (matchMedia("(max-width:900px)").matches && side) side.open = false;
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 확인이 필요합니다.");
      void verify();
    }
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

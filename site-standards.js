(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    endpoint = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-site-standards",
    sessionKey = "she_v24_opaque_session_test";
  let auth = false,
    epoch = 0,
    verifying = null,
    busy = false,
    all = [],
    rows = [],
    category = "",
    search = "",
    current = null,
    view = "stList",
    listScroll = 0,
    fontIndex = 1;
  const fontSizes = ["small", "normal", "large"],
    mobile = window.matchMedia("(max-width:900px)");
  const workspace = document.querySelector("#communityWorkspace details");
  if (mobile.matches && workspace) workspace.open = false;
  mobile.addEventListener?.("change", e => {
    if (workspace) workspace.open = !e.matches;
    measureTables();
  });
  const tableObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => measureTables()) : null;
  function measureTables() {
    for (const w of $("stBody").querySelectorAll(".st-table-wrap")) {
      const wide = w.scrollWidth > w.clientWidth + 2;
      const val = String(wide);
      if (w.dataset.overflow !== val) w.dataset.overflow = val;
    }
  }
  function observeTables() {
    tableObserver?.disconnect();
    for (const w of $("stBody").querySelectorAll(".st-table-wrap")) {
      tableObserver?.observe(w);
      if (w.firstElementChild) tableObserver?.observe(w.firstElementChild);
    }
    measureTables();
  }
  window.addEventListener("resize", measureTables, { passive: true });
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };
  function tableText(t) {
    return (t.cells || []).map(c => String(c[4] || "") + (c[5] ? tableText(c[5]) : "")).join("");
  }
  function normalizedChars(s) {
    return [...String(s).replace(/\s+/gu, "")].sort().join("");
  }
  function validTable(t, depth = 0) {
    if (
      !t ||
      depth > 2 ||
      !Number.isInteger(t.rows) ||
      !Number.isInteger(t.cols) ||
      t.rows < 1 ||
      t.rows > 100 ||
      t.cols < 1 ||
      t.cols > 40 ||
      !Array.isArray(t.cells)
    )
      return false;
    const occupied = new Set();
    for (const cell of t.cells) {
      if (!Array.isArray(cell) || cell.length < 5) return false;
      const [r, c, rs, cs, v, nested] = cell;
      if (
        ![r, c, rs, cs].every(Number.isInteger) ||
        r < 0 ||
        c < 0 ||
        rs < 1 ||
        cs < 1 ||
        r + rs > t.rows ||
        c + cs > t.cols ||
        typeof v !== "string" ||
        (nested && !validTable(nested, depth + 1))
      )
        return false;
      for (let y = r; y < r + rs; y++)
        for (let x = c; x < c + cs; x++) {
          const k = y * t.cols + x;
          if (occupied.has(k)) return false;
          occupied.add(k);
        }
    }
    return occupied.size === t.rows * t.cols;
  }
  function isProcedureTable(t, cellsByRow) {
    if (t.cols !== 3 || t.rows < 2) return false;
    const first = cellsByRow[0];
    if (
      first.length !== 2 ||
      first[0][1] !== 0 ||
      first[0][2] !== 1 ||
      first[0][3] !== 2 ||
      first[1][1] !== 2 ||
      first[1][2] !== 1 ||
      first[1][3] !== 1
    )
      return false;
    for (let i = 1; i < t.rows; i++) {
      const row = cellsByRow[i].sort((a, b) => a[1] - b[1]);
      if (row.length !== 3 || !row.every((c, j) => c[1] === j && c[2] === 1 && c[3] === 1) || !/^[①-⑳]|^\d+[.)]?$/.test(row[0][4].trim()))
        return false;
    }
    return true;
  }
  function buildTable(t, nested = false) {
    const wrap = el("div", undefined, "st-table-wrap" + (nested ? " st-nested" : ""));
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "현장기준 표 (가로 스크롤 가능)");
    const cellsByRow = Array.from({ length: t.rows }, () => []);
    for (const c of t.cells) cellsByRow[c[0]].push(c);
    const table = el(
      "table",
      undefined,
      "st-data-table st-cols-" +
        t.cols +
        (t.cols >= 5 ? " st-wide-table" : "") +
        (t.cols >= 7 ? " st-extra-wide" : "") +
        (isProcedureTable(t, cellsByRow) ? " st-procedure-table" : "")
    );
    const tbody = el("tbody");
    for (let i = 0; i < t.rows; i++) {
      const tr = el("tr"),
        cells = cellsByRow[i].sort((a, b) => a[1] - b[1]);
      for (const [r, c, rs, cs, value, inner] of cells) {
        const td = el(i === 0 && t.rows > 1 ? "th" : "td");
        td.rowSpan = rs;
        td.colSpan = cs;
        td.dataset.col = String(c);
        if (inner) td.classList.add("st-has-nested");
        if (i === 0 && t.rows > 1) td.scope = cs > 1 ? "colgroup" : "col";
        if (value) td.append(el("div", value, "st-cell-text"));
        if (inner) td.append(buildTable(inner, true));
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(tbody);
    wrap.append(table);
    return wrap;
  }
  /** Text that only named the original photos. It is left out while the redrawn pictures say the same. */
  function pictureEdits(record) {
    const e = record?.picture_edits,
      ok = o => !!o && typeof o === "object" && !Array.isArray(o) && Object.values(o).every(v => typeof v === "string");
    // Line numbers belong to one exact text: after a revision the whole text is shown again.
    return e && ok(e.lines) && e.length === String(record.body || "").length ? { lines: e.lines, tables: ok(e.tables) ? e.tables : {} } : null;
  }
  function renderRecord(record, edits = null) {
    const target = $("stBody");
    tableObserver?.disconnect();
    target.replaceChildren();
    const body = String(record?.body || ""),
      lines = body.split("\n"),
      text = (from, to) => {
        const out = [];
        for (let i = from; i < to; i++) if (!edits || edits.lines[i] !== "") out.push(edits?.lines[i] ?? lines[i]);
        return out.join("\n");
      };
    const addText = text => {
      if (!text.trim()) return;
      const block = el("div", undefined, "st-text-block");
      let blanks = 0;
      for (const ln of text.split("\n")) {
        const s = ln.trim();
        if (!s) {
          if (blanks++ === 0) block.append(el("div", undefined, "st-text-space"));
          continue;
        }
        blanks = 0;
        const item = el(/^□/.test(s) ? "h3" : "div", s, /^□/.test(s) ? "st-subhead" : "st-text-line");
        block.append(item);
      }
      target.append(block);
    };
    const tables = (Array.isArray(record?.extracted_tables) ? record.extracted_tables : []).filter(
      t =>
        validTable(t) &&
        !(edits && t.start in edits.lines) &&
        Number.isInteger(t.start) &&
        Number.isInteger(t.end) &&
        t.start >= 0 &&
        t.end > t.start &&
        t.end <= lines.length &&
        normalizedChars(lines.slice(t.start, t.end).join("\n")) ===
          normalizedChars(String(t.before || "") + tableText(t) + String(t.after || ""))
    );
    tables.sort((a, b) => a.start - b.start || a.end - b.end);
    let cursor = 0;
    for (const t of tables) {
      if (t.start < cursor) continue;
      const note = edits?.tables[t.start];
      addText(text(cursor, t.start));
      addText(note === undefined ? String(t.before || "") : "");
      target.append(buildTable(t));
      addText(note === undefined ? String(t.after || "") : note);
      cursor = t.end;
    }
    addText(text(cursor, lines.length));
  }
  const SVG = "http://www.w3.org/2000/svg",
    TAGS = ["pt", "ok", "no", "r", "y", "g", "ring", "hit"];
  const svg = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent?.append(e);
    return e;
  };
  function validPicture(p) {
    const num = v => Number.isFinite(v);
    return (
      !!p &&
      typeof p.caption === "string" &&
      /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(p.image) &&
      Array.isArray(p.tags) &&
      p.tags.every(t => t && typeof t.t === "string" && TAGS.includes(t.c) && [t.x, t.y, t.dx || 0, t.dy || 0, t.r || 0].every(num))
    );
  }
  /** Labels, leader lines and marks are drawn by the page: they stay sharp and readable at any size. */
  function drawPicture(p) {
    const box = el("div", undefined, "st-pic"),
      image = new Image(),
      art = svg("svg", { viewBox: "0 0 400 300", "aria-hidden": "true" });
    image.alt = p.caption;
    image.src = p.image;
    box.append(image, art);
    for (const t of p.tags) {
      const x = t.x * 4,
        y = t.y * 3,
        r = (t.r || 9) * 4,
        dx = t.dx || 0,
        dy = t.dy || 0;
      if (!t.t && t.c === "no") {
        const d = r * 0.707;
        svg("path", { class: "st-mark-no", d: `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0M${x - d} ${y - d}L${x + d} ${y + d}` }, art);
        continue;
      }
      if (t.c === "ring" || t.c === "hit") {
        const points = Array.from({ length: 20 }, (_, i) => {
          const a = (i * Math.PI) / 10,
            q = (i % 2 ? 0.66 : 1) * r;
          return (x + q * Math.cos(a)).toFixed(1) + " " + (y + q * Math.sin(a)).toFixed(1);
        });
        const d = t.c === "hit" ? "M" + points.join("L") + "Z" : `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
        svg("path", { class: "st-mark-back", d }, art);
        svg("path", { class: "st-mark-" + t.c, d }, art);
        continue;
      }
      if (dx || dy) {
        const d = `M${x} ${y}L${(t.x + dx) * 4} ${(t.y + dy) * 3}`;
        svg("path", { class: "st-lead-back", d }, art);
        svg("path", { class: "st-lead st-c-" + t.c, d }, art);
        svg("circle", { class: "st-dot st-c-" + t.c, cx: x, cy: y, r: 3.6 }, art);
      }
      const label = el("span", t.t, "st-tag st-c-" + t.c);
      label.style.left = t.x + dx + "%";
      label.style.top = t.y + dy + "%";
      box.append(label);
    }
    return box;
  }
  /** 정리한 글 ↔ 원문 글. Without pictures the original text is always whole. */
  function renderText(record, tidy) {
    const edits = document.querySelector(".st-pictures") ? pictureEdits(record) : null,
      button = $("stOriginal");
    renderRecord(record, tidy ? edits : null);
    observeTables();
    button.hidden = !edits;
    button.textContent = tidy ? "원문 글 모두 보기" : "그림과 겹치는 글 숨기기";
    button.onclick = () => renderText(record, !tidy);
  }
  function renderPictures(pictures) {
    const target = $("stPictures"),
      jump = $("stPictureJump"),
      list = Array.isArray(pictures) ? pictures.filter(validPicture) : [];
    target.replaceChildren();
    jump.hidden = !list.length;
    $("stOriginal").hidden = true;
    jump.textContent = "그림 " + list.length + "개 보기";
    // null: the text arrived but the pictures did not.
    target.hidden = !list.length && pictures !== null;
    if (target.hidden) return;
    target.append(el("h3", "그림으로 보기", "st-subhead"));
    if (!list.length) {
      target.append(el("p", "그림을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.", "note"));
      return;
    }
    target.append(el("p", "이해를 돕기 위해 새로 그린 참고 그림입니다. 치수와 기준은 본문을 따르세요. 누르면 크게 볼 수 있습니다.", "note"));
    const grid = el("div", undefined, "st-pictures");
    for (const p of list) {
      const card = el("button", undefined, "st-picture");
      card.type = "button";
      card.append(drawPicture(p), el("span", p.caption, "st-caption"));
      card.onclick = () => zoomPicture(p);
      grid.append(card);
    }
    target.append(grid);
  }
  function zoomPicture(p) {
    $("stZoomBody").replaceChildren(drawPicture(p), el("p", p.caption, "st-caption"));
    $("stZoom").showModal();
  }
  function clearPictures() {
    $("stZoom").close();
    $("stZoomBody").replaceChildren();
    renderPictures([]);
  }
  function msg(text, error = false) {
    const n = $("stMessage");
    n.textContent = text;
    n.hidden = !text;
    n.classList.toggle("error", error);
  }
  function controls() {
    for (const e of document.querySelectorAll(".community-content button,.community-content input,.community-content select"))
      e.disabled = busy;
    const i = rows.findIndex(x => x.document_no === current?.document_no);
    $("stPrev").disabled = busy || i <= 0;
    $("stNext").disabled = busy || i < 0 || i >= rows.length - 1;
    $("stPosition").textContent = i >= 0 ? i + 1 + "/" + rows.length : "";
    $("stFontDown").disabled = busy || fontIndex === 0;
    $("stFontUp").disabled = busy || fontIndex === fontSizes.length - 1;
  }
  function screen(id) {
    view = id;
    $("stList").hidden = id !== "stList";
    $("stDetail").hidden = id !== "stDetail";
    controls();
  }
  function lock(text) {
    epoch++;
    auth = false;
    busy = false;
    verifying = null;
    all = [];
    rows = [];
    current = null;
    category = search = "";
    listScroll = 0;
    tableObserver?.disconnect();
    $("stCategorySelect").replaceChildren(new Option("전체", ""));
    $("stRows").replaceChildren();
    $("stCategories").replaceChildren();
    $("stBody").textContent = "";
    clearPictures();
    for (const k of ["stTitle", "stDoc", "stRev", "stDate", "stPage", "stSource", "stResultCount"]) $(k).textContent = "";
    for (const k of ["stCount", "stGroups", "stRevision"]) $(k).textContent = "–";
    $("stSearch").value = "";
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
        window.SHEWorkspace?.apply(r.profile);
        if (!auth) {
          auth = true;
          $("access").hidden = true;
          $("app").hidden = false;
          $("communityWorkspace").hidden = false;
          screen("stList");
          void run(init);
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
  async function api(action, data = {}) {
    if (!auth) throw Error("접속 권한이 없습니다.");
    const n = epoch;
    return window.SHESEC.edge("she-v24-site-standards", {
      json: { action, ...data },
      timeoutMs: 15000,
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
  function categories() {
    const counts = new Map();
    for (const r of all) counts.set(r.category, (counts.get(r.category) || 0) + 1);
    $("stGroups").textContent = counts.size + "종";
    $("stCount").textContent = all.length + "건";
    $("stRevision").textContent = all[0]?.revision || "–";
    const nav = $("stCategories");
    nav.replaceChildren();
    const select = $("stCategorySelect");
    select.replaceChildren();
    for (const [name, count] of [["", all.length], ...counts]) {
      select.append(new Option((name || "전체") + " (" + count + "건)", name));
      const b = el("button", undefined, name === category ? "active" : "");
      b.type = "button";
      b.append(el("span", name || "전체"), el("span", count));
      b.setAttribute("aria-pressed", String(name === category));
      b.onclick = () =>
        void run(async () => {
          category = name;
          await load();
        });
      nav.append(b);
    }
    select.value = category;
  }
  function render() {
    categories();
    $("stResultCount").textContent = "검색 결과 " + rows.length + "건";
    const body = $("stRows");
    body.replaceChildren();
    for (const r of rows) {
      const tr = el("tr"),
        title = el("td"),
        b = el("button", r.title, "post-link");
      b.type = "button";
      b.onclick = () => void run(() => open(r.document_no));
      title.append(b);
      tr.append(el("td", r.document_no), title, el("td", String(r.printed_page).padStart(2, "0")));
      body.append(tr);
    }
    if (!rows.length) {
      const tr = el("tr"),
        td = el("td", "검색 결과가 없습니다.");
      td.colSpan = 3;
      tr.append(td);
      body.append(tr);
    }
  }
  async function init() {
    const r = await api("list");
    all = r.rows || [];
    rows = all;
    render();
  }
  async function load() {
    if (!search) rows = all.filter(r => !category || r.category === category);
    else rows = (await api("list", { category, search })).rows || [];
    render();
  }
  async function open(id) {
    const fromList = view === "stList",
      savedY = window.scrollY;
    const result = await api("detail", { document_no: id }),
      r = result.record;
    if (!r) throw Error("기준 자료가 없습니다.");
    if (fromList) listScroll = savedY;
    current = r;
    $("stTitle").textContent = r.title;
    $("stDoc").textContent = r.document_no;
    $("stRev").textContent = r.revision;
    $("stDate").textContent = r.revision_date;
    $("stPage").textContent = "기준 " + String(r.printed_page).padStart(2, "0") + " / PDF " + r.pdf_page + "페이지";
    renderPictures(result.pictures === null ? null : result.pictures || []);
    renderText(r, true);
    $("stSource").textContent = "출처: " + r.source_name + " · " + r.revision;
    $("stBody").scrollTop = 0;
    $("stBody").scrollLeft = 0;
    screen("stDetail");
    measureTables();
    $("stDetail").scrollIntoView({ block: "start" });
  }
  $("stSearchForm").addEventListener("submit", e => {
    e.preventDefault();
    void run(async () => {
      search = $("stSearch").value.trim();
      await load();
    });
  });
  $("stReset").onclick = () =>
    void run(async () => {
      search = category = "";
      $("stSearch").value = "";
      await load();
    });
  function backToList() {
    if (busy) return;
    const y = listScroll;
    current = null;
    tableObserver?.disconnect();
    $("stBody").textContent = "";
    clearPictures();
    screen("stList");
    msg("");
    window.scrollTo(0, y);
  }
  $("stPictureJump").onclick = () => $("stPictures").scrollIntoView({ block: "start" });
  $("stZoomClose").onclick = () => $("stZoom").close();
  $("stZoom").onclick = e => {
    if (e.target === $("stZoom")) $("stZoom").close();
  };
  $("stZoom").addEventListener("close", () => $("stZoomBody").replaceChildren());
  $("stBack").onclick = backToList;
  $("stMobileBack").onclick = backToList;
  $("stCategorySelect").addEventListener(
    "change",
    () =>
      void run(async () => {
        category = $("stCategorySelect").value;
        await load();
      })
  );
  function changeFont(delta) {
    if (busy) return;
    fontIndex = Math.max(0, Math.min(fontSizes.length - 1, fontIndex + delta));
    $("stBody").dataset.font = fontSizes[fontIndex];
    controls();
    measureTables();
  }
  $("stFontDown").onclick = () => changeFont(-1);
  $("stFontUp").onclick = () => changeFont(1);

  $("stPrev").onclick = () => {
    const i = rows.findIndex(r => r.document_no === current?.document_no);
    if (i > 0) void run(() => open(rows[i - 1].document_no));
  };
  $("stNext").onclick = () => {
    const i = rows.findIndex(r => r.document_no === current?.document_no);
    if (i >= 0 && i + 1 < rows.length) void run(() => open(rows[i + 1].document_no));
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
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

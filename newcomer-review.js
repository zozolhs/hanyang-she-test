/* 신규자 신청과 퇴사 요청 확인 (담당자용). 권한과 등록 규칙은 서버(she-v24-newcomer)가 최종 확인한다. */
(() => {
  "use strict";
  const FN = "she-v24-newcomer", $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  let profile = null, epoch = 0, busy = false, loaded = false, writable = false, verification = null, kind = "join";
  const empty = () => ({ pending: [], done: [], waiting: {} });
  let data = empty();
  const picked = new Set();
  // [표시, 종류]. stop은 반영할 수 없고, warn은 확인한 뒤 반영할 수 있다. 서버의 state와 같은 이름을 쓴다.
  const STATES = {
    join: { ok: ["새 사람", ""], here: ["명단에 있음", "stop"], twice: ["중복 신청", "stop"] },
    leave: { ok: ["명단과 일치", ""], number: ["근로번호 다름", "warn"], company: ["업체 다름", "warn"], none: ["명단에 없음", "stop"], name: ["이름·생년월일 다름", "stop"], many: ["같은 사람 여러 줄", "stop"],
      resigned: ["이미 퇴사", "stop"], early: ["퇴사일 전", "stop"], before: ["재입사일보다 빠름", "stop"], twice: ["중복 요청", "stop"] }
  };
  const state = p => STATES[kind][p.match?.state] || ["확인 필요", "stop"];
  const free = p => state(p)[1] !== "stop";
  const when = v => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(v));
  const phone = v => String(v || "").replace(/^(0\d{2})(\d{3,4})(\d{4})$/, "$1-$2-$3");
  const COLUMNS = { join: [["이름", p => p.data.name], ["생년월일", p => p.data.birth], ["성별", p => p.data.gender], ["혈액형", p => p.data.blood], ["업체명", p => p.data.company], ["직종", p => p.data.job],
    ["교육", p => p.data.educationType + " " + p.data.educationBatch + "\n" + p.data.educationStartDate], ["홍채등록일", p => p.data.samsungStartDate],
    ["연락처", p => [phone(p.data.phone), p.data.phoneModel].filter(Boolean).join("\n")], ["재입사", p => p.data.rehire], ["경력 1년미만", p => p.data.experienceUnder1],
    ["안전용품", p => [["안전모", p.data.helmet], ["조끼", p.data.vest], ["안전화", p.data.shoes]].filter(x => x[1]).map(x => x.join(" ")).join("\n")], ["자격인증", p => p.data.qualificationStatus], ["비고", p => p.data.notes]],
    leave: [["이름", p => p.data.name], ["생년월일", p => p.data.birth], ["퇴사일", p => p.data.leaveDate], ["근로번호", p => p.data.workerNo], ["핸드폰번호", p => phone(p.data.phone)],
      ["연명부 내용", p => { const m = p.match; return !m ? "" : m.state === "none" ? "찾지 못함" : [[m.company, m.job].filter(Boolean).join(" · "), m.workerNo && "근로번호 " + m.workerNo, m.resignDate && "퇴사 " + m.resignDate, m.rehireDate && "재입사 " + m.rehireDate].filter(Boolean).join("\n"); }]] };

  function msg(text, error) { $("message").textContent = text || ""; $("message").hidden = !text; $("message").classList.toggle("error", !!error); }
  function lock(text) {
    epoch++; profile = null; busy = loaded = writable = false; data = empty(); picked.clear();
    for (const id of ["pending", "done", "linkBody"]) $(id).replaceChildren();
    if ($("ask").open) $("ask").close("");
    $("linkPanel").hidden = $("app").hidden = true; $("gateText").textContent = text; $("gate").hidden = false; msg("");
    window.SHEWorkspace?.clear();
  }
  const api = (action, body = {}) => { const n = epoch; return window.SHESEC.edge(FN, { json: { action, ...body }, isCurrent: () => n === epoch && !!profile, onDenied: () => void verify() }); };

  function table(rows, first) {
    const columns = COLUMNS[kind].filter(c => first.pick !== undefined || c[0] !== "연명부 내용");
    const head = el("tr", {}, ...(first.pick ? [el("th", { scope: "col", textContent: "선택" })] : []), el("th", { scope: "col", textContent: "상태" }), ...columns.map(c => el("th", { scope: "col", textContent: c[0] })));
    const body = el("tbody");
    for (const p of rows) {
      const tr = el("tr"), cell = (label, ...kids) => { const td = el("td", {}, ...kids); td.dataset.label = label; return td; };
      if (first.pick) {
        const box = el("input", { type: "checkbox", checked: picked.has(p.id) });
        box.setAttribute("aria-label", p.data.name + " 선택");
        box.onchange = () => { if (box.checked) picked.add(p.id); else picked.delete(p.id); controls(); };
        box.dataset.id = p.id;
        tr.append(cell("선택", box));
      }
      tr.append(cell("상태", ...first.state(p)), ...columns.map(([label, get]) => { const td = cell(label, get(p) || "-"); if (/자격인증|비고/.test(label)) td.className = "long"; return td; }));
      body.append(tr);
    }
    return el("div", { className: "tablewrap" }, el("table", {}, el("thead", {}, head), body));
  }
  function drawPending() {
    const groups = new Map();
    for (const p of data.pending) { if (!groups.has(p.batch)) groups.set(p.batch, []); groups.get(p.batch).push(p); }
    $("pending").replaceChildren(...[...groups.values()].map(rows => {
      const b = rows[0], head = el("header", {}, el("h3", { textContent: `${b.company} ${rows.length}명` }),
        el("span", { textContent: `담당 ${b.manager} ${phone(b.phone)}` }), el("span", { textContent: when(b.created_at) + " 접수" }), el("span", { textContent: "접수번호 " + b.batch.slice(0, 8).toUpperCase() }));
      if (writable) {
        const all = el("input", { type: "checkbox" });
        all.dataset.batch = b.batch;
        all.onchange = () => { for (const p of rows) if (all.checked) picked.add(p.id); else picked.delete(p.id); controls(); };
        head.append(el("label", {}, all, "모두 선택"));
      }
      return el("article", { className: "new-batch" }, head, table(rows, {
        pick: writable,
        state: p => [el("span", { className: ("new-tag " + state(p)[1]).trim(), textContent: state(p)[0] })] }));
    }));
    $("pendingEmpty").hidden = data.pending.length > 0;
    const total = data.waiting[kind] || 0;
    $("pendingTitle").textContent = `${kind === "join" ? "등록" : "승인"} 대기 ${total}명` + (total > data.pending.length ? ` (먼저 온 ${data.pending.length}명 표시)` : "");
  }
  function drawDone() {
    $("doneEmpty").hidden = data.done.length > 0;
    $("done").replaceChildren(...(data.done.length ? [el("article", { className: "new-batch" }, table(data.done, {
      state: p => [el("span", { className: "new-tag" + (p.status === "approved" ? "" : " off"), textContent: p.status === "approved" ? (kind === "join" ? "등록함" : "퇴사 처리") : "반려" }), el("br"),
        [p.reason, when(p.decided_at), p.decided_by].filter(Boolean).join("\n")] }))] : []));
  }
  let qrScript = null;
  const qrLibrary = () => qrScript ||= new Promise((ok, no) => {
    const s = el("script", { src: "./vendor/qrcode-generator-1.4.4.js" });
    s.onload = () => ok(window.qrcode); s.onerror = () => { qrScript = null; s.remove(); no(new Error("QR을 만들지 못했습니다. 주소는 그대로 쓸 수 있습니다.")); };
    document.head.append(s);
  });
  async function qrImage(address) {
    const make = await qrLibrary(), qr = make(0, "M");
    qr.addData(address); qr.make();
    const n = qr.getModuleCount(), size = 12, edge = 4, canvas = el("canvas", { width: (n + edge * 2) * size, height: (n + edge * 2) * size }), c = canvas.getContext("2d");
    c.fillStyle = "#fff"; c.fillRect(0, 0, canvas.width, canvas.height); c.fillStyle = "#000";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect((x + edge) * size, (y + edge) * size, size, size);
    return canvas.toDataURL("image/png");
  }
  function drawLink() {
    const box = $("linkBody"), run = (text, className, fn) => { const b = el("button", { type: "button", textContent: text, className }); b.onclick = fn; return b; };
    if (!data.link) {
      box.replaceChildren(el("p", { textContent: "지금은 신청을 받지 않습니다. 주소를 만들면 그 주소를 받은 업체가 로그인 없이 신청할 수 있습니다." }),
        run("신청 주소 만들기", "primary", () => void work(async () => { await api("link_create"); await load(); msg("신청 주소를 만들었습니다."); })));
      return;
    }
    const address = new URL("newcomer-apply.html#k=" + data.link.key, location.href.split(/[?#]/)[0]).href;
    const input = el("input", { readOnly: true, value: address }), img = el("img", { alt: "신청 주소 QR", hidden: true });
    input.setAttribute("aria-label", "신청 주소"); input.onfocus = () => input.select();
    const save = el("a", { textContent: "QR 그림 내려받기", download: "신규자신청_퇴사요청_QR.png", hidden: true });
    box.replaceChildren(el("div", { className: "new-link" }, img, el("div", {}, el("p", { textContent: "이 주소나 QR을 업체에 보내세요. 신규자 신청과 퇴사 요청을 모두 이 주소로 받습니다. 신청을 넣을 수만 있고, 연명부나 다른 업체의 신청은 볼 수 없습니다." }), input,
      el("div", { className: "new-actions" }, run("주소 복사", "primary", async () => { try { await navigator.clipboard.writeText(address); msg("주소를 복사했습니다."); } catch { input.focus();
          msg("주소를 길게 누르거나 Ctrl+C로 복사해 주세요."); } }), save,
        run("새 주소로 바꾸기", "", () => void confirmThen("새 주소로 바꿀까요?", "지금 주소와 QR은 바로 쓸 수 없게 됩니다.", "바꾸기", async () => { await api("link_create"); await load(); msg("새 주소로 바꿨습니다. 업체에 다시 보내 주세요."); })),
        run("신청 그만 받기", "perf-danger", () => void confirmThen("신청을 그만 받을까요?", "주소가 바로 닫힙니다. 이미 들어온 신청은 그대로 남습니다.", "그만 받기", async () => { await api("link_revoke"); await load(); msg("신청을 닫았습니다."); }))))));
    qrImage(address).then(src => { img.src = save.href = src; img.hidden = save.hidden = false; }, e => msg(e.message, true));
  }
  function controls() {
    const chosen = data.pending.filter(p => picked.has(p.id)), stop = chosen.filter(p => !free(p)).length;
    $("approve").hidden = $("reject").hidden = $("pickNew").hidden = !writable || !data.pending.length;
    $("approve").textContent = (chosen.length ? chosen.length + "명 " : "") + (kind === "join" ? "연명부에 등록" : "퇴사 승인");
    $("reject").textContent = chosen.length ? `${chosen.length}명 반려` : "반려";
    $("approve").disabled = busy || !chosen.length || stop > 0;
    $("approve").title = stop ? "빨간 표시가 있는 사람을 빼면 처리할 수 있습니다" : "";
    $("reject").disabled = busy || !chosen.length;
    $("pickNew").disabled = $("refresh").disabled = busy;
    for (const b of $("kinds").children) { b.disabled = busy; b.setAttribute("aria-pressed", String(b.dataset.kind === kind)); b.textContent = (b.dataset.kind === "join" ? "신규자 신청 " : "퇴사 요청 ") + (data.waiting[b.dataset.kind] || 0); }
    $("linkOpen").hidden = !writable;
    for (const b of document.querySelectorAll("#pending input[data-id]")) b.checked = picked.has(b.dataset.id);
    for (const b of document.querySelectorAll("#pending input[data-batch]")) { const rows = data.pending.filter(p => p.batch === b.dataset.batch), n = rows.filter(p => picked.has(p.id)).length; b.checked = n === rows.length; b.indeterminate = n > 0 && n < rows.length; }
    if (stop) msg(`선택한 사람 중 ${stop}명은 빨간 표시 때문에 처리할 수 없습니다. 선택에서 빼거나 반려해 주세요.`, true);
    else if ($("message").classList.contains("error") && /처리할 수 없습니다/.test($("message").textContent)) msg("");
  }
  async function load() {
    const n = epoch, r = await api("list", { kind });
    if (n !== epoch) return;
    data = r; writable = r.writable === true && window.SHESEC.canWrite(profile, "roster") === true; loaded = true;
    const ids = new Set(data.pending.map(p => p.id));
    for (const id of picked) if (!ids.has(id)) picked.delete(id);
    drawPending(); drawDone(); if (!$("linkPanel").hidden) drawLink();
    controls();
  }
  async function work(fn) {
    if (busy) return;
    const n = epoch; busy = true; controls(); msg("처리 중입니다.");
    try { await fn(); if (n === epoch && $("message").textContent === "처리 중입니다.") msg(""); } catch (e) { if (n === epoch) msg(e.message, true); }
    finally { if (n === epoch) { busy = false; controls(); } }
  }
  function ask(title, text, yes, reason) {
    $("askTitle").textContent = title; $("askText").textContent = text; $("askYes").textContent = yes; $("askReason").value = "";
    $("askReasonBox").hidden = !reason; $("askReason").required = !!reason; $("ask").returnValue = "";
    // 취소 단추는 사유가 비어 있어도 닫히게 한다.
    $("ask").querySelector('button[value=""]').formNoValidate = true;
    $("ask").showModal();
    return new Promise(done => $("ask").addEventListener("close", () => done($("ask").returnValue === "yes" ? { reason: $("askReason").value.trim() } : null), { once: true }));
  }
  async function confirmThen(title, text, yes, fn) { if (!busy && await ask(title, text, yes)) await work(fn); }
  async function decide(action) {
    const ids = data.pending.filter(p => picked.has(p.id)).map(p => p.id), ok = action === "approve";
    if (!ids.length || busy) return;
    if (ids.length > 200) return msg("한 번에 200명까지 처리할 수 있습니다.", true);
    const chosen = data.pending.filter(p => picked.has(p.id)), warn = chosen.filter(p => state(p)[1] === "warn").length;
    const names = chosen.slice(0, 5).map(p => p.data.name + (kind === "leave" ? " " + p.data.leaveDate : "")).join(", ") + (ids.length > 5 ? ` 외 ${ids.length - 5}명` : "");
    const answer = await ask(!ok ? `${ids.length}명을 반려할까요?` : kind === "join" ? `${ids.length}명을 연명부에 등록할까요?` : `${ids.length}명을 퇴사 처리할까요?`,
      names + (!ok ? "" : kind === "join" ? "\n안전용품과 재입사여부는 연명부에 칸이 없어 이 화면의 처리한 신청에만 남습니다."
        : "\n연명부에 퇴사일자와 이력이 들어갑니다." + (warn ? ` 노란 표시가 있는 ${warn}명은 같은 사람이 맞는지 확인해 주세요.` : "")), !ok ? "반려" : kind === "join" ? "등록" : "퇴사 승인", !ok);
    if (!answer) return;
    await work(async () => {
      try { const r = await api(action, { kind, ids, ...(ok ? {} : { reason: answer.reason }) }); picked.clear(); await load(); msg(ok ? (kind === "join" ? `${r.count}명을 연명부에 등록했습니다. 근로번호와 공종은 연명부에서 채워 주세요.` : `${r.count}명을 퇴사 처리했습니다.`) : `${r.count}명을 반려했습니다.`); }
      catch (e) { await load().catch(() => {}); throw e; }
    });
  }
  function tab(done) {
    for (const [t, v, on] of [["tabPending", "viewPending", !done], ["tabDone", "viewDone", done]]) { $(t).setAttribute("aria-selected", String(on)); $(t).tabIndex = on ? 0 : -1; $(v).hidden = !on; }
  }
  function verify() {
    if (verification) return verification;
    const n = epoch;
    verification = (async () => {
      try {
        const r = await window.SHESEC.guard("roster", true);
        if (n !== epoch) return;
        if (!r.ok) return lock("승인된 연명부 권한이 필요합니다.");
        const same = profile && profile.id === r.profile.id && JSON.stringify([profile.role, profile.permissions]) === JSON.stringify([r.profile.role, r.profile.permissions]);
        profile = r.profile;
        window.SHEWorkspace?.apply(profile);
        $("gate").hidden = true; $("app").hidden = false;
        if (!same) loaded = false;
        if (!loaded && !busy) void work(load);
      } catch { if (n === epoch) lock("접속 권한 확인 실패"); }
    })().finally(() => { verification = null; });
    return verification;
  }
  $("refresh").onclick = () => void work(load);
  for (const b of $("kinds").children) b.onclick = () => {
    if (busy || b.dataset.kind === kind) return;
    kind = b.dataset.kind; picked.clear(); data = { ...empty(), waiting: data.waiting, link: data.link }; drawPending(); drawDone(); void work(load);
  };
  $("linkOpen").onclick = () => { const open = $("linkPanel").hidden; $("linkPanel").hidden = !open; $("linkOpen").setAttribute("aria-expanded", String(open)); if (open) drawLink(); };
  $("pickNew").onclick = () => { picked.clear(); for (const p of data.pending.filter(p => !state(p)[1]).slice(0, 200)) picked.add(p.id); controls(); };
  $("approve").onclick = () => void decide("approve");
  $("reject").onclick = () => void decide("reject");
  $("tabPending").onclick = () => tab(false);
  $("tabDone").onclick = () => tab(true);
  document.querySelector(".new-tabs").onkeydown = e => { if (/^Arrow(Left|Right)$/.test(e.key)) { const done = $("viewDone").hidden; tab(done); $(done ? "tabDone" : "tabPending").focus(); } };
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  window.addEventListener("pageshow", e => { if (e.persisted) { lock("접속 확인 중"); void verify(); } });
  document.addEventListener("visibilitychange", () => { if (profile && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify(); });
  setInterval(() => { if (profile && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify(); }, 45000);
  tab(false);
  void verify();
})();

/* 신규자 교육 신청 (업체용). 엑셀은 브라우저에서만 읽고, 확인한 명단만 보낸다. */
(() => {
  "use strict";
  const API = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-newcomer";
  const { FIELDS, MAX_PEOPLE, text, check, checkAll, shownSheets, sheetRows, readSheets } = globalThis.EHSNewcomer;
  const $ = id => document.getElementById(id);
  const key = new URLSearchParams(location.hash.slice(1)).get("k") || "";
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const WIDE = { qualificationStatus: "w-l", notes: "w-l", company: "w-m", job: "w-m", phone: "w-m", educationStartDate: "w-m", samsungStartDate: "w-m", gender: "w-s", educationBatch: "w-s", rehire: "w-s", helmet: "w-s", vest: "w-s", shoes: "w-s" };
  let people = [], busy = false, requestId = crypto.randomUUID(), serial = 0;

  async function call(action, data = {}) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
    let r, body;
    try {
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: stop.signal, body: JSON.stringify({ action, key, ...data }) });
      body = await r.json();
    } catch { throw new Error("인터넷 연결이 고르지 않아요. 적은 내용은 그대로 있으니 잠시 뒤 다시 눌러 주세요."); }
    finally { clearTimeout(timer); }
    if (!r.ok) throw new Error(body?.error || "잠시 뒤 다시 해 주세요.");
    return body;
  }
  function fail(message, target) {
    $("error").textContent = message || "";
    $("error").hidden = !message;
    if (target) { target.scrollIntoView({ block: "center" }); target.focus({ preventScroll: true }); }
  }
  /** 칸 하나의 입력 요소. 목록 칸은 고르기, 날짜 칸은 달력. */
  function control(f, value) {
    if (f.options) {
      const s = el("select", {}, el("option", { value: "", textContent: "선택" }), ...f.options.map(o => el("option", { value: o, textContent: o })));
      s.value = f.options.includes(value) ? value : "";
      return s;
    }
    const n = el("input", { type: f.date ? "date" : "text", placeholder: f.date ? "" : (f.hint || ""), maxLength: f.max || 20 });
    if (f.suggest) n.setAttribute("list", "list-" + f.key);
    if (["birth", "phone"].includes(f.key)) n.inputMode = "numeric";
    n.value = value;
    return n;
  }
  function show(p, k) {
    p.fold(false); p.tr.hidden = false;
    const n = p.cells[k].input;
    n.scrollIntoView({ block: "center", inline: "center" }); n.focus({ preventScroll: true });
  }
  function changed(p, f, input) {
    p.raw[f.key] = input.value;
    const r = check(p.raw);
    if (!r.errors[f.key]) { p.raw[f.key] = r.value[f.key]; input.value = r.value[f.key]; }
    requestId = crypto.randomUUID();
    refresh();
  }
  function row(p) {
    const tr = el("tr"), n = ++serial;
    p.tr = tr; p.cells = {};
    p.no = el("span", { className: "no" }); p.state = el("button", { type: "button", className: "state" });
    p.state.onclick = () => { const k = Object.keys(p.result.errors)[0]; if (k) show(p, k); };
    const fold = el("button", { type: "button", className: "fold", textContent: "접기" });
    fold.onclick = () => { fold.textContent = tr.classList.toggle("folded") ? "펼치기" : "접기"; };
    p.fold = shut => { tr.classList.toggle("folded", shut); fold.textContent = shut ? "펼치기" : "접기"; };
    const drop = el("button", { type: "button", className: "drop", textContent: "빼기" });
    drop.onclick = () => { people = people.filter(x => x !== p); tr.remove(); requestId = crypto.randomUUID(); refresh(); $("add").focus({ preventScroll: true }); };
    p.drop = drop;
    tr.append(el("th", { scope: "row" }, el("div", { className: "who" }, p.no, p.state, fold, drop)));
    for (const f of FIELDS) {
      const input = control(f, p.raw[f.key] || ""), why = el("span", { className: "why", id: `why-${n}-${f.key}`, hidden: true });
      input.id = `in-${n}-${f.key}`;
      input.onchange = () => changed(p, f, input);
      const label = el("span", { textContent: f.label });
      if (f.need) label.append(" ", el("b", { textContent: "*" }));
      input.setAttribute("aria-label", f.label);
      tr.append(el("td", { className: WIDE[f.key] || "" }, el("label", { htmlFor: input.id }, label), input, why));
      p.cells[f.key] = { input, why };
    }
    return tr;
  }
  /** 모든 사람을 다시 확인해 틀린 칸만 표시한다. 입력 칸은 다시 만들지 않는다. */
  function refresh() {
    const results = checkAll(people.map(p => p.raw));
    let bad = 0;
    people.forEach((p, i) => {
      p.result = results[i];
      const wrong = Object.keys(p.result.errors).length;
      if (wrong) bad++;
      p.no.textContent = `${i + 1}. ${text(p.raw.name) || "이름 없음"}`;
      const first = FIELDS.find(f => p.result.errors[f.key])?.label.replace(/\(.*/, "");
      p.state.textContent = wrong ? first + (wrong > 1 ? ` 외 ${wrong - 1}칸` : "") + " 고치기" : "확인됨";
      p.state.disabled = !wrong;
      p.drop.setAttribute("aria-label", `${i + 1}번 빼기`);
      p.tr.classList.toggle("bad", wrong > 0);
      for (const f of FIELDS) {
        const { input, why } = p.cells[f.key], e = p.result.errors[f.key];
        input.parentElement.classList.toggle("bad-cell", !!e);
        input.setAttribute("aria-invalid", String(!!e));
        if (e) input.setAttribute("aria-describedby", why.id); else input.removeAttribute("aria-describedby");
        why.textContent = e || ""; why.hidden = !e;
      }
    });
    const any = people.length > 0;
    $("tools").hidden = $("scroll").hidden = $("more").hidden = !any;
    $("count").replaceChildren(`모두 ${people.length}명`, ...(bad ? [" · ", el("em", { textContent: `고칠 사람 ${bad}명` })] : [" · 모두 확인됨"]));
    $("send").textContent = any ? `${people.length}명 신청하기` : "신청하기";
    if (!bad && $("onlyBad").checked) { $("onlyBad").checked = false; filter(); }
    return bad;
  }
  function filter() {
    for (const p of people) p.tr.hidden = $("onlyBad").checked && !Object.keys(p.result.errors).length;
  }
  function add(list, folded) {
    if (people.length + list.length > MAX_PEOPLE) throw new Error(`한 번에 ${MAX_PEOPLE}명까지 신청할 수 있어요. 나눠서 신청해 주세요.`);
    const made = list.map(values => {
      const raw = { ...values };
      if (!text(raw.company)) raw.company = $("company").value;
      const r = check(raw);
      for (const f of FIELDS) if (!r.errors[f.key]) raw[f.key] = r.value[f.key];
      const p = { raw };
      $("people").append(row(p));
      p.fold(folded && !Object.keys(r.errors).length);
      return p;
    });
    people.push(...made);
    requestId = crypto.randomUUID();
    refresh();
    return made;
  }
  async function readFile(file) {
    if (!file || busy) return;
    busy = true; fail("");
    const note = (m, bad) => { $("read").textContent = m; $("read").hidden = !m; $("read").classList.toggle("error", !!bad); };
    note("엑셀을 읽는 중입니다.");
    try {
      if (file.size > 10485760) throw new Error("10MB보다 큰 파일은 읽을 수 없어요. 명단만 있는 파일로 올려 주세요.");
      const XLSX = await window.EHSLibs.ensure("xlsx");
      let book;
      try { book = XLSX.read(await file.arrayBuffer(), { cellNF: true, cellText: true, sheetRows: 2000 }); }
      catch (e) { throw new Error(/password|encrypt/i.test(e?.message) ? "암호가 걸린 파일이에요. 암호를 풀고 다시 올려 주세요." : "엑셀 파일을 열 수 없어요. 파일을 확인해 주세요."); }
      const { people: found, examples, missing } = readSheets(shownSheets(book).map(n => ({ rows: sheetRows(XLSX, book.Sheets[n]) })));
      if (!text($("company").value)) $("company").value = text(found.find(p => p.company)?.company).slice(0, 60);
      add(found, true);
      note([`${file.name}에서 ${found.length}명을 읽었어요.`, examples && "양식의 홍길동 예시 줄은 뺐어요.", missing.length && `파일에 없는 칸: ${missing.join(", ")}`].filter(Boolean).join(" "));
    } catch (e) { note(e.message, true); }
    finally { busy = false; $("file").value = ""; }
  }
  async function submit() {
    if (busy) return;
    const phone = $("managerPhone").value.replace(/[\s.()-]/g, "");
    if (!text($("company").value)) return fail("업체명을 적어 주세요.", $("company"));
    if (!text($("manager").value)) return fail("신청 담당자 이름을 적어 주세요.", $("manager"));
    if (!/^0\d{8,10}$/.test(phone)) return fail("담당자 연락처를 확인해 주세요.", $("managerPhone"));
    if (!people.length) return fail("엑셀을 올리거나 한 명씩 적어 주세요.", $("pick"));
    const bad = refresh();
    if (bad) {
      const p = people.find(x => Object.keys(x.result.errors).length);
      fail(`고칠 사람이 ${bad}명 있어요. 빨간 칸을 고친 뒤 다시 눌러 주세요.`);
      return show(p, Object.keys(p.result.errors)[0]);
    }
    if (!$("agree").checked) return fail("개인정보 안내에 표시해 주세요.", $("agree"));
    busy = true; fail(""); $("send").disabled = true; $("send").textContent = "보내는 중입니다";
    const id = requestId;
    try {
      const r = await call("submit", { request_id: id, company: $("company").value, manager: $("manager").value, phone, agreed: true, people: people.map(p => p.result.value) });
      $("doneText").textContent = `${text($("company").value)} ${r.people}명 · 접수번호 ${id.slice(0, 8).toUpperCase()}`;
      people = []; $("people").replaceChildren(); $("read").hidden = true; $("agree").checked = false;
      requestId = crypto.randomUUID();
      $("form").hidden = true; $("done").hidden = false; $("lead").textContent = "신청이 끝났습니다"; $("done").focus(); scrollTo(0, 0);
    } catch (e) { fail(e.message, $("send")); }
    finally { busy = false; $("send").disabled = false; refresh(); }
  }

  $("heads").append(el("th", { scope: "col", textContent: "이름" }), ...FIELDS.map(f => el("th", { scope: "col", textContent: f.label + (f.need ? " *" : "") })));
  $("heads").firstChild.textContent = "신청자";
  for (const f of FIELDS.filter(x => x.suggest)) document.body.append(el("datalist", { id: "list-" + f.key }, ...f.suggest.map(v => el("option", { value: v }))));
  const FILL = ["educationStartDate", "educationBatch", "educationType", "company", "job", "rehire", "experienceUnder1"].map(k => FIELDS.find(f => f.key === k));
  $("fillKey").append(...FILL.map(f => el("option", { value: f.key, textContent: f.label })));
  const fillField = () => FILL.find(f => f.key === $("fillKey").value);
  const drawFill = () => { const c = control(fillField(), ""); c.id = "fillValue"; c.setAttribute("aria-label", "넣을 값"); $("fillBox").replaceChildren(c); };
  drawFill();
  $("fillKey").onchange = drawFill;
  $("fill").onclick = () => {
    const f = fillField(), v = $("fillValue").value;
    if (!v) return $("fillValue").focus();
    for (const p of people) {
      p.raw[f.key] = v;
      const r = check(p.raw);
      p.cells[f.key].input.value = p.raw[f.key] = r.errors[f.key] ? v : r.value[f.key];
    }
    requestId = crypto.randomUUID();
    refresh();
  };
  $("onlyBad").onchange = filter;
  $("pick").onclick = () => $("file").click();
  $("file").onchange = () => void readFile($("file").files[0]);
  $("add").onclick = $("more").onclick = () => {
    try { fail(""); const [p] = add([{}], false); p.cells.name.input.scrollIntoView({ block: "center" }); p.cells.name.input.focus({ preventScroll: true }); } catch (e) { fail(e.message); }
  };
  for (const type of ["dragover", "dragleave", "drop"]) $("drop").addEventListener(type, e => {
    e.preventDefault();
    $("drop").classList.toggle("over", type === "dragover");
    if (type === "drop") void readFile(e.dataTransfer.files[0]);
  });
  $("form").onsubmit = e => { e.preventDefault(); void submit(); };
  // 글자 칸에서 Enter를 눌러 실수로 신청이 나가지 않게 한다.
  $("form").onkeydown = e => { if (e.key === "Enter" && e.target.matches("input")) e.preventDefault(); };
  $("again").onclick = () => { $("done").hidden = true; $("form").hidden = false; $("lead").textContent = "업체 정보와 신청 명단을 적어 주세요"; $("pick").focus(); };
  window.addEventListener("beforeunload", e => { if (people.length) e.preventDefault(); });
  call("open").then(() => { $("notice").hidden = true; $("form").hidden = false; }, e => { $("notice").textContent = e.message; });
})();

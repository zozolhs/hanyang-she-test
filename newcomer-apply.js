/* 신규자 신청과 퇴사 요청 (업체용). 엑셀은 브라우저에서만 읽고, 확인한 명단만 보낸다. */
(() => {
  "use strict";
  const API = "https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-newcomer";
  const { KINDS, MAX_PEOPLE, text, check, checkAll, shownSheets, sheetRows, readSheets } = globalThis.EHSNewcomer;
  const $ = id => document.getElementById(id);
  // 업체 로그인 값. EHS 로그인과는 다른 것이고, 신청 넣기와 자기 업체 신청 결과 보기에만 쓰인다.
  const SAVED = "ehs_newcomer_vendor";
  let session = "", company = "";
  try { session = localStorage.getItem(SAVED) || ""; } catch { /* 저장을 막은 브라우저에서는 창을 닫을 때까지만 */ }
  function keep(value) { session = value; try { if (value) localStorage.setItem(SAVED, value); else localStorage.removeItem(SAVED); } catch { /* 위와 같음 */ } }
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const WIDE = { qualificationStatus: "w-l", notes: "w-l", company: "w-m", job: "w-m", phone: "w-m", educationStartDate: "w-m", samsungStartDate: "w-m", leaveDate: "w-m", workerNo: "w-m", gender: "w-s", educationBatch: "w-s", rehire: "w-s", helmet: "w-s", vest: "w-s", shoes: "w-s" };
  const WORDS = {
    join: { lead: "신청 담당자와 명단을 적어 주세요", list: "신청 명단", drop: "쓰시던 신규자 신청 엑셀을 그대로 올리면 명단이 채워져요.", send: "신청하기", none: "신청할 사람을 엑셀로 올리거나 한 명씩 적어 주세요.",
      privacy: "신규자 교육과 출입 등록을 위해 위 명단의 이름, 생년월일, 연락처 등을 모읍니다. 등록된 정보는 근로자 연명부에서 관리하고, 신청 기록은 처리한 날부터 90일 뒤 지웁니다. 동의하지 않을 수 있으며, 이 경우 교육 신청을 받을 수 없습니다.",
      agree: "명단에 있는 사람에게 이 내용을 알리고 동의를 받았습니다.", done: "신청을 보냈어요", after: "담당자가 확인한 뒤 등록합니다.",
      fill: ["educationStartDate", "educationBatch", "educationType", "company", "job", "rehire", "experienceUnder1"] },
    leave: { lead: "신청 담당자와 퇴사할 사람을 적어 주세요", list: "퇴사 명단", drop: "쓰시던 퇴사 요청서 엑셀을 그대로 올리면 명단이 채워져요.", send: "퇴사 요청하기", none: "퇴사할 사람을 엑셀로 올리거나 한 명씩 적어 주세요.",
      privacy: "퇴사 처리를 위해 위 명단의 이름, 생년월일, 근로번호, 핸드폰번호, 퇴사일을 모읍니다. 퇴사일은 근로자 연명부에 기록하고, 요청 기록은 처리한 날부터 90일 뒤 지웁니다.",
      agree: "명단에 있는 사람의 이름과 퇴사일이 맞는지 확인했습니다.", done: "퇴사 요청을 보냈어요", after: "담당자가 확인한 뒤 연명부에 반영합니다.", fill: ["leaveDate"] }
  };
  // 탭마다 적던 명단을 따로 들고 있어 오가도 지워지지 않는다.
  const fresh = () => ({ people: [], requestId: crypto.randomUUID(), note: "", bad: false, agreed: false });
  const kept = { join: fresh(), leave: fresh() };
  let kind = "join", view = "join", FIELDS = KINDS.join.fields, people = [], busy = false, requestId = kept.join.requestId, serial = 0;

  async function call(action, data = {}) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
    let r, body;
    try {
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: stop.signal, body: JSON.stringify({ action, session, ...data }) });
      body = await r.json();
    } catch { throw new Error("인터넷 연결이 고르지 않아요. 적은 내용은 그대로 있으니 잠시 뒤 다시 눌러 주세요."); }
    finally { clearTimeout(timer); }
    if (!r.ok) throw Object.assign(new Error(body?.error || "잠시 뒤 다시 해 주세요."), { status: r.status });
    return body;
  }
  /** 로그인한 뒤의 요청. 로그인이 끝났으면 적던 명단을 그대로 두고 로그인 화면을 보인다. */
  async function ask(action, data) {
    try { return await call(action, data); }
    catch (e) {
      if (e.status === 401) { keep(""); signIn("로그인이 끝났어요. 다른 기기에서 로그인했거나 비밀번호가 바뀌었을 수 있어요." + (unsent() ? " 적던 명단은 그대로 있으니 다시 로그인해 주세요." : "")); }
      throw e;
    }
  }
  const unsent = () => people.length > 0 || Object.keys(kept).some(k => k !== kind && kept[k].people.length);
  function signIn(message) {
    for (const id of ["notice", "who", "kinds", "form", "done", "mine"]) $(id).hidden = true;
    $("mineList").replaceChildren();
    $("lead").textContent = "업체 계정으로 로그인해 주세요"; $("title").textContent = "신규자 신청 · 퇴사 요청";
    $("loginNote").textContent = message || ""; $("loginNote").hidden = !message; twice(false); loginFail("");
    $("login").hidden = false; $("loginPassword").value = "";
    ($("loginCompany").value ? $("loginPassword") : $("loginCompany")).focus({ preventScroll: true }); scrollTo(0, 0);
  }
  function signedIn(name) {
    // 다른 업체로 들어오면 앞 업체가 적던 명단은 지운다.
    if (company && company !== name) clear();
    company = name; $("whoName").textContent = name; $("whoNote").textContent = ""; $("loginPassword").value = ""; $("loginCompany").value = name;
    $("notice").hidden = $("login").hidden = true; $("who").hidden = $("kinds").hidden = false;
    open(view);
  }
  function clear() {
    for (const k of Object.keys(kept)) kept[k] = fresh();
    people = []; requestId = kept[kind].requestId; $("people").replaceChildren(); $("agree").checked = false; $("manager").value = $("managerPhone").value = ""; note("");
  }
  const twice = on => { $("loginTwice").hidden = !on; $("loginSend").hidden = on; };
  function loginFail(message) { $("loginError").textContent = message; $("loginError").hidden = !message; }
  async function login(replace) {
    if (busy) return;
    const name = $("loginCompany").value, password = $("loginPassword").value;
    if (!text(name)) { loginFail("업체명을 적어 주세요."); return $("loginCompany").focus(); }
    if (!password) { loginFail("비밀번호를 적어 주세요."); return $("loginPassword").focus(); }
    busy = true; loginFail(""); twice(false); $("loginSend").disabled = true; $("loginSend").textContent = "로그인하는 중입니다";
    let r;
    try { r = await call("login", { company: name, password, ...(replace ? { replace } : {}) }); }
    catch (e) { loginFail(e.status ? e.message : "인터넷 연결이 고르지 않아요. 잠시 뒤 다시 눌러 주세요."); }
    finally { busy = false; $("loginSend").disabled = false; $("loginSend").textContent = "로그인"; }
    if (r?.duplicate) { $("loginReplace").onclick = () => void login(r.duplicate); twice(true); $("loginReplace").focus(); }
    else if (r) { keep(r.session); signedIn(r.company); }
  }
  let sure = false;
  async function logout() {
    if (busy) return;
    if (unsent() && !sure) { sure = true; $("whoNote").textContent = "보내지 않은 명단이 지워져요. 한 번 더 누르면 로그아웃해요."; return; }
    sure = false;
    call("logout").catch(() => {});
    keep(""); clear(); company = ""; $("loginCompany").value = ""; view = "join"; signIn("");
  }
  const DONE = { pending: "확인 중", rejected: "반려" };
  async function loadMine() {
    $("mineNote").textContent = "불러오는 중입니다."; $("mineList").replaceChildren();
    let r;
    try { r = await ask("mine"); } catch (e) { $("mineNote").textContent = e.message; return; }
    const day = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    $("mineNote").textContent = r.batches.length ? "처리한 신청은 90일 뒤 지워져요." : "아직 보낸 신청이 없어요.";
    $("mineList").replaceChildren(...r.batches.map(b => {
      const n = s => b.people.filter(p => p.status === s).length, sum = [["확인 중", n("pending")], [b.kind === "join" ? "등록됨" : "퇴사 처리됨", n("approved")], ["반려", n("rejected")]].filter(x => x[1]).map(x => `${x[0]} ${x[1]}명`).join(" · ");
      return el("section", { className: "sent" }, el("h3", {}, `${KINDS[b.kind].tab} ${b.people.length}명`, el("small", { textContent: `${day.format(new Date(b.created_at))} · 접수번호 ${b.no} · ${sum}` })),
        el("ul", {}, ...b.people.map(p => el("li", {}, el("b", { textContent: p.name }), el("span", { className: "tag " + p.status, textContent: DONE[p.status] || (b.kind === "join" ? "등록됨" : "퇴사 처리됨") }), ...(p.reason ? [el("p", { textContent: "사유: " + p.reason })] : [])))));
    }));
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
    const r = check(p.raw, kind);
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
    const results = checkAll(people.map(p => p.raw), kind);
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
    $("send").textContent = (any ? `${people.length}명 ` : "") + WORDS[kind].send;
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
      if (kind === "join" && !text(raw.company)) raw.company = company;
      const r = check(raw, kind);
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
  function note(m, bad) { $("read").textContent = m; $("read").hidden = !m; $("read").classList.toggle("error", !!bad); }
  async function readFile(file) {
    if (!file || busy) return;
    busy = true; fail("");
    note("엑셀을 읽는 중입니다.");
    try {
      if (file.size > 10485760) throw new Error("10MB보다 큰 파일은 읽을 수 없어요. 명단만 있는 파일로 올려 주세요.");
      const XLSX = await window.EHSLibs.ensure("xlsx");
      let book;
      try { book = XLSX.read(await file.arrayBuffer(), { cellNF: true, cellText: true, sheetRows: 2000 }); }
      catch (e) { throw new Error(/password|encrypt/i.test(e?.message) ? "암호가 걸린 파일이에요. 암호를 풀고 다시 올려 주세요." : "엑셀 파일을 열 수 없어요. 파일을 확인해 주세요."); }
      const { people: found, examples, missing } = readSheets(shownSheets(book).map(n => ({ rows: sheetRows(XLSX, book.Sheets[n]) })), kind);
      add(found, true);
      note([`${file.name}에서 ${found.length}명을 읽었어요.`, examples && "양식의 홍길동 예시 줄은 뺐어요.", missing.length && `파일에 없는 칸: ${missing.join(", ")}`].filter(Boolean).join(" "));
    } catch (e) { note(e.message, true); }
    finally { busy = false; $("file").value = ""; }
  }
  async function submit() {
    if (busy) return;
    const phone = $("managerPhone").value.replace(/[\s.()-]/g, "");
    if (!text($("manager").value)) return fail("신청 담당자 이름을 적어 주세요.", $("manager"));
    if (!/^0\d{8,10}$/.test(phone)) return fail("담당자 연락처를 확인해 주세요.", $("managerPhone"));
    if (!people.length) return fail(WORDS[kind].none, $("pick"));
    const bad = refresh();
    if (bad) {
      const p = people.find(x => Object.keys(x.result.errors).length);
      fail(`고칠 사람이 ${bad}명 있어요. 빨간 칸을 고친 뒤 다시 눌러 주세요.`);
      return show(p, Object.keys(p.result.errors)[0]);
    }
    if (!$("agree").checked) return fail("개인정보 안내의 확인란에 표시해 주세요.", $("agree"));
    busy = true; fail(""); $("send").disabled = true; $("send").textContent = "보내는 중입니다";
    const id = requestId;
    try {
      const r = await ask("submit", { kind, request_id: id, manager: $("manager").value, phone, agreed: true, people: people.map(p => p.result.value) });
      $("doneText").textContent = `${company} ${r.people}명 · 접수번호 ${id.slice(0, 8).toUpperCase()}`;
      people = []; $("people").replaceChildren(); note(""); $("agree").checked = false;
      requestId = crypto.randomUUID();
      $("form").hidden = true; $("done").hidden = false; $("doneTitle").textContent = WORDS[kind].done; $("doneNote").textContent = WORDS[kind].after; $("lead").textContent = "보내기가 끝났습니다"; $("done").focus(); scrollTo(0, 0);
    } catch (e) { fail(e.message, $("send")); }
    finally { busy = false; $("send").disabled = false; refresh(); }
  }

  for (const f of KINDS.join.fields.filter(x => x.suggest)) document.body.append(el("datalist", { id: "list-" + f.key }, ...f.suggest.map(v => el("option", { value: v }))));
  const fillField = () => FIELDS.find(f => f.key === $("fillKey").value);
  const drawFill = () => { const c = control(fillField(), ""); c.id = "fillValue"; c.setAttribute("aria-label", "넣을 값"); $("fillBox").replaceChildren(c); };
  $("fillKey").onchange = drawFill;
  function open(next) {
    if (busy) return;
    view = next; sure = false; $("whoNote").textContent = "";
    for (const b of $("kinds").children) b.setAttribute("aria-pressed", String(b.dataset.kind === next));
    $("done").hidden = true; $("form").hidden = next === "mine"; $("mine").hidden = next !== "mine";
    if (next === "mine") { $("title").textContent = "신청 결과"; $("lead").textContent = "보낸 신청의 처리 결과를 볼 수 있어요"; return void loadMine(); }
    Object.assign(kept[kind], { people, requestId, note: $("read").textContent, bad: $("read").classList.contains("error"), agreed: $("agree").checked });
    const k = kept[next], w = WORDS[next];
    kind = next; FIELDS = KINDS[next].fields; people = k.people; requestId = k.requestId;
    for (const [id, words] of Object.entries({ title: KINDS[next].tab, lead: w.lead, h2: w.list, dropText: w.drop, privacy: w.privacy, agreeText: w.agree })) $(id).textContent = words;
    $("agree").checked = k.agreed; $("onlyBad").checked = false;
    $("heads").replaceChildren(el("th", { scope: "col", textContent: next === "join" ? "신청자" : "퇴사자" }), ...FIELDS.map(f => el("th", { scope: "col", textContent: f.label + (f.need ? " *" : "") })));
    $("fillKey").replaceChildren(...w.fill.map(x => el("option", { value: x, textContent: FIELDS.find(f => f.key === x).label })));
    $("people").replaceChildren(...people.map(p => p.tr));
    drawFill(); note(k.note, k.bad); fail(""); refresh(); filter();
  }
  for (const b of $("kinds").children) b.onclick = () => open(b.dataset.kind);
  $("fill").onclick = () => {
    const f = fillField(), v = $("fillValue").value;
    if (!v) return $("fillValue").focus();
    for (const p of people) {
      p.raw[f.key] = v;
      const r = check(p.raw, kind);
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
  $("again").onclick = () => { open(kind); $("pick").focus(); };
  $("toMine").onclick = () => open("mine");
  $("mineAgain").onclick = () => void loadMine();
  $("login").onsubmit = e => { e.preventDefault(); void login(); };
  $("loginCompany").oninput = $("loginPassword").oninput = () => twice(false);
  $("loginShow").onchange = () => { $("loginPassword").type = $("loginShow").checked ? "text" : "password"; };
  $("logout").onclick = () => void logout();
  window.addEventListener("beforeunload", e => { if (unsent()) e.preventDefault(); });
  if (!session) signIn("");
  else call("open").then(r => signedIn(r.company), e => { if (e.status === 401) { keep(""); signIn("로그인이 끝났어요. 다시 로그인해 주세요."); } else $("notice").textContent = e.message; });
})();

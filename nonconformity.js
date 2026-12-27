(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    form = $("recordForm");
  let detailRecord = null,
    editRecord = null,
    linkedWorkers = new Map(),
    workerSearchSerial = 0;
  const labels = {
    registered_date: "등록일",
    trade: "공종",
    company: "업체명",
    location: "위치",
    work_name: "작업명",
    team_leader: "팀장",
    violator: "위반자",
    detector: "적발자",
    detector_org: "소속",
    category: "유형",
    content: "내용",
    corrective_action: "조치사항",
    work_stopped: "작업중지",
    penalty: "패널티"
  };
  const el = (tag, t, cls) => {
    const n = document.createElement(tag);
    if (t !== undefined) n.textContent = String(t);
    if (cls) n.className = cls;
    return n;
  };
  let auth = false,
    writable = false,
    superAccess = false,
    epoch = 0,
    verification = null,
    busy = false,
    dirty = false,
    offset = 0,
    total = 0,
    month = "",
    search = "",
    requestId = null,
    pendingRecord = null,
    view = "listing",
    listSerial = 0,
    listLoading = false;
  function koreaToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(
      new Date()
    );
  }
  const DATE_MIN = "2020-01-01";
  function syncRegisteredDate() {
    const input = $("ncRegisteredDate"),
      out = $("ncEditorDate");
    if (!input) return;
    input.readOnly = false;
    input.max = koreaToday();
    input.min = DATE_MIN;
    if (editRecord) {
      const old = editRecord.registered_date || "",
        v = input.value.trim(),
        changed = !!v && v !== old;
      $("ncRegisteredHint").textContent = changed
        ? v.slice(0, 7) === old.slice(0, 7)
          ? "저장하면 관리번호의 날짜도 함께 바뀝니다."
          : "다른 달로 옮기면 그 달의 마지막 관리번호가 되고, 원래 달의 뒤 번호가 하나씩 당겨집니다."
        : "날짜를 바꾸면 관리번호의 날짜도 함께 바뀝니다.";
      if (out) out.textContent = changed ? old + " → " + v : old || "—";
      return;
    }
    $("ncRegisteredHint").textContent = "선택하지 않으면 오늘 날짜로 등록됩니다.";
    if (out) out.textContent = input.value ? input.value + " (직접 지정)" : "오늘 (저장 시 자동 입력)";
  }
  function koreaMonth() {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).formatToParts(new Date());
    return p.find(x => x.type === "year").value + "-" + p.find(x => x.type === "month").value;
  }
  function message(t, err = false) {
    for (const id of ["message", "editorMessage"]) {
      const box = $(id);
      box.textContent = t;
      box.className = err ? "error" : "";
      box.hidden = !t || (id === "editorMessage" ? view !== "editor" : view === "editor");
    }
  }
  function screen(id) {
    view = id;
    for (const k of ["listing", "editor", "detail"]) $(k).hidden = k !== id;
  }
  function resetForm() {
    workerSearchSerial++;
    linkedWorkers.clear();
    $("ncWorkerSearch").value = "";
    $("ncWorkerKey").replaceChildren(new Option("대상자 선택", ""));
    const category = form.elements.namedItem("category");
    for (const option of category.querySelectorAll("[data-legacy]")) option.remove();
    HTMLFormElement.prototype.reset.call(form);
    syncPenaltyLink();
    dirty = false;
    requestId = null;
    pendingRecord = null;
    editRecord = null;
    syncRegisteredDate();
    $("editor").querySelector("h2").textContent = "부적합 등록";
    $("editor").querySelector(".nc-number strong").textContent = "등록 완료 시 자동 부여";
    $("editor").querySelector(".nc-number p").hidden = false;
  }
  function fillEdit(x) {
    editRecord = x;
    const category = form.elements.namedItem("category");
    if (x.category && !Array.from(category.options).some(o => o.value === x.category)) {
      const opt = el("option", x.category + " (기존 유형)");
      opt.value = x.category;
      opt.dataset.legacy = "1";
      category.append(opt);
    }
    $("ncRegisteredDate").value = x.registered_date || "";
    syncRegisteredDate();
    for (const k of Object.keys(labels)) {
      if (k === "registered_date") continue;
      const f = form.elements.namedItem(k);
      if (f) f.value = k === "work_stopped" ? String(x[k] === true) : String(x[k] ?? "");
    }
    if (x.worker_key) {
      $("ncWorkerKey").add(new Option(x.violator + " · " + x.company + " · 기존 연동", x.worker_key));
      $("ncWorkerKey").value = x.worker_key;
    }
    syncPenaltyLink();
    dirty = false;
    requestId = null;
    pendingRecord = null;
    $("editor").querySelector("h2").textContent = "부적합 수정";
    $("editor").querySelector(".nc-number strong").textContent = x.management_no;
    $("editor").querySelector(".nc-number p").hidden = true;
  }
  function lock(t) {
    epoch++;
    listSerial++;
    listLoading = false;
    auth = false;
    writable = superAccess = false;
    verification = null;
    busy = false;
    window.SHEWorkspace?.clear();
    $("app").hidden = true;
    $("communityWorkspace").hidden = true;
    $("rows").replaceChildren();
    $("detailFields").replaceChildren();
    $("detailTitle").textContent = "";
    detailRecord = null;
    resetForm();
    for (const id of ["allCount", "actionCount", "missingCount", "stopCount"]) $(id).textContent = "–";
    message("");
    $("denial").textContent = t;
    $("denied").hidden = false;
  }
  function controls() {
    $("write").hidden = !writable;
    editBtn.hidden = !writable;
    deleteBtn.hidden = !superAccess;
    for (const n of $("app").querySelectorAll(
      ".community-content button,.community-content input,.community-content select,.community-content textarea"
    ))
      n.disabled = busy;
    $("prev").disabled = busy || listLoading || offset === 0;
    $("next").disabled = busy || listLoading || offset + 30 >= total;
    $("refresh").disabled = busy || listLoading;
    $("save").textContent =
      busy && view === "editor" ? "저장 중…" : pendingRecord ? "동일 요청 재시도" : editRecord ? "수정 저장" : "부적합 저장";
    if (pendingRecord && !busy) {
      for (const n of form.querySelectorAll("input,select,textarea")) n.disabled = true;
      $("resetRecord").disabled = true;
    }
  }
  async function call(action, data = {}) {
    const n = epoch;
    if (!auth || (action === "delete" ? !superAccess : !["list", "detail"].includes(action) && !writable))
      throw Error("접속 권한이 없습니다.");
    const r = await window.SHESEC.nonconformity(action, data);
    if (n !== epoch || !auth) throw Error("접속 권한이 변경되었습니다.");
    return r;
  }
  async function run(fn) {
    if (busy || !auth) return;
    const n = epoch;
    busy = true;
    controls();
    message("");
    try {
      await fn();
    } catch (e) {
      if (n === epoch) {
        message(e?.message || "서버 요청 실패", true);
        if (e?.status === 401 || e?.status === 403) void verify();
      }
    } finally {
      if (n === epoch) {
        busy = false;
        controls();
      }
    }
  }
  const penalty = v => (v === "none" ? "해당 없음" : v);
  async function list() {
    const serial = ++listSerial;
    const r = await call("list", { month: month.replace("-", ""), search, offset });
    if (serial !== listSerial || view !== "listing") return;
    total = r.total || 0;
    if (offset >= total && offset > 0) {
      offset = Math.max(0, Math.floor(Math.max(0, total - 1) / 30) * 30);
      return list();
    }
    const c = r.counts || {};
    for (const [id, k] of [
      ["allCount", "all"],
      ["actionCount", "action_entered"],
      ["missingCount", "action_missing"],
      ["stopCount", "stopped"]
    ])
      $(id).textContent = (c[k] || 0) + "건";
    $("rows").replaceChildren();
    for (const x of r.rows || []) {
      const row = el("tr"),
        td = el("td"),
        b = el("button", x.management_no, "post-link");
      b.type = "button";
      b.addEventListener("click", () => run(() => detail(x.id)));
      td.append(b);
      row.append(
        td,
        ...[
          x.trade,
          x.company,
          x.violator,
          x.category,
          x.action_entered ? "입력" : "미입력",
          x.work_stopped ? "실시" : "미실시",
          penalty(x.penalty)
        ].map(v => el("td", v))
      );
      $("rows").append(row);
    }
    if (!r.rows?.length) {
      const row = el("tr"),
        td = el("td", "등록된 부적합이 없습니다.");
      td.colSpan = 8;
      row.append(td);
      $("rows").append(row);
    }
    $("page").textContent = total ? Math.floor(offset / 30) + 1 + " / " + Math.ceil(total / 30) : "0 / 0";
  }
  async function loadList() {
    if (!auth || view !== "listing") return;
    const n = epoch;
    listLoading = true;
    controls();
    $("page").textContent = "목록 조회 중…";
    try {
      await list();
    } catch (e) {
      if (n === epoch && view === "listing") {
        message(e?.message || "목록 조회 실패", true);
        $("page").textContent = "조회 실패";
      }
    } finally {
      if (n === epoch) {
        listLoading = false;
        controls();
      }
    }
  }
  async function detail(id) {
    const r = await call("detail", { id }),
      x = r.record;
    detailRecord = x;
    $("detailTitle").textContent = x.management_no;
    $("detailFields").replaceChildren();
    for (const k of [
      "registered_date",
      "trade",
      "company",
      "work_name",
      "location",
      "team_leader",
      "violator",
      "detector",
      "detector_org",
      "category",
      "content",
      "corrective_action",
      "work_stopped",
      "penalty"
    ]) {
      const dt = el("dt", labels[k]),
        dd = el("dd", k === "work_stopped" ? (x[k] ? "실시" : "미실시") : k === "penalty" ? penalty(x[k]) : x[k] || "—");
      if (["registered_date", "category", "content", "corrective_action"].includes(k)) dd.classList.add("nc-full");
      if (k === "content" || k === "corrective_action") {
        dt.classList.add("nc-long");
        dd.classList.add("nc-long");
      }
      if (k === "category") dd.classList.add("nc-category-value");
      $("detailFields").append(dt, dd);
    }
    screen("detail");
  }
  function discard() {
    return (
      !dirty ||
      confirm(
        pendingRecord
          ? "저장 응답을 확인하지 못했습니다. 실제 등록되었을 수 있습니다. 이동 전에 같은 요청으로 재시도하는 것을 권장합니다. 취소하시겠습니까?"
          : "작성 중인 내용을 저장하지 않고 이동하시겠습니까?"
      )
    );
  }
  $("searchForm").addEventListener("submit", e => {
    e.preventDefault();
    if (!$("month").value) return;
    month = $("month").value;
    search = $("search").value.trim();
    offset = 0;
    message("");
    void loadList();
  });
  $("refresh").onclick = () => {
    if (!$("month").value) return;
    month = $("month").value;
    search = $("search").value.trim();
    offset = 0;
    message("");
    void loadList();
  };
  $("prev").onclick = () => {
    if (!listLoading && offset >= 30) {
      offset -= 30;
      void loadList();
    }
  };
  $("next").onclick = () => {
    if (!listLoading && offset + 30 < total) {
      offset += 30;
      void loadList();
    }
  };
  $("write").onclick = () => {
    if (!auth || !writable || busy) return;
    listSerial++;
    resetForm();
    screen("editor");
    message("");
    controls();
    $("editor").scrollIntoView({ block: "start" });
    form.elements.namedItem("trade").focus({ preventScroll: true });
  };
  $("cancel").onclick = () => {
    if (!busy && discard()) {
      resetForm();
      screen("listing");
      message("");
      controls();
      void loadList();
    }
  };
  $("resetRecord").onclick = () => {
    if (!busy && !pendingRecord && discard()) {
      if (editRecord) fillEdit(editRecord);
      else resetForm();
      controls();
    }
  };
  $("back").onclick = () => {
    detailRecord = null;
    screen("listing");
    message("");
    void loadList();
  };
  const editBtn = el("button", "수정", "primary"),
    deleteBtn = el("button", "삭제", "nc-delete");
  editBtn.type = deleteBtn.type = "button";
  const detailActions = el("div", undefined, "nc-detail-actions");
  detailActions.append(deleteBtn, editBtn);
  $("detail").append(detailActions);
  editBtn.onclick = () => {
    if (!auth || !writable || busy || !detailRecord) return;
    resetForm();
    fillEdit(detailRecord);
    screen("editor");
    message("");
    controls();
    $("editor").scrollIntoView({ block: "start" });
  };
  deleteBtn.onclick = () => {
    if (!auth || !superAccess || busy || !detailRecord) return;
    const x = detailRecord;
    if (!Number.isSafeInteger(x.revision)) {
      message("상세 내용을 다시 조회하세요.", true);
      return;
    }
    if (
      !confirm(
        x.management_no +
          " 부적합을 삭제하시겠습니까? 삭제하면 같은 월의 후속 관리번호가 자동으로 당겨집니다. 삭제된 내용은 복구할 수 없습니다."
      )
    )
      return;
    void run(async () => {
      const result = await call("delete", { id: x.id, revision: x.revision });
      if (result.id !== x.id) throw Error("삭제 결과 확인 필요. 목록을 새로고침하세요.");
      detailRecord = null;
      screen("listing");
      message(x.management_no + " 삭제 완료 · 후속 번호 " + (result.renumbered || 0) + "건 재정렬");
      void loadList();
    });
  };
  function syncPenaltyLink() {
    const active = form.elements.namedItem("penalty").value !== "none";
    $("ncPenaltyLink").hidden = !active;
    $("ncWorkerKey").required = active;
  }
  form.addEventListener("change", e => {
    if (e.target.name === "penalty") syncPenaltyLink();
    if (e.target.name === "registered_date") syncRegisteredDate();
  });
  $("ncWorkerFind").onclick = async () => {
    if (!auth || !writable || busy) return;
    const q = $("ncWorkerSearch").value.trim();
    if (q.length < 2) {
      $("ncWorkerHint").textContent = "검색어를 2글자 이상 입력하세요.";
      return;
    }
    const seq = ++workerSearchSerial,
      n = epoch;
    try {
      const r = await window.SHESEC.performance("candidates", { search: q });
      if (seq !== workerSearchSerial || n !== epoch || view !== "editor") return;
      linkedWorkers = new Map((r.workers || []).map(w => [w.key, w]));
      const current = $("ncWorkerKey").value,
        old = $("ncWorkerKey").selectedOptions[0];
      $("ncWorkerKey").replaceChildren(new Option("대상자 선택", ""));
      if (current && !linkedWorkers.has(current)) $("ncWorkerKey").add(new Option(old?.textContent || current, current));
      for (const w of linkedWorkers.values())
        $("ncWorkerKey").add(
          new Option(w.name + " · " + (w.worker_no || "번호 없음") + " · " + w.company + (w.resigned ? " · 퇴사" : ""), w.key)
        );
      $("ncWorkerKey").value = current;
      $("ncWorkerHint").textContent = linkedWorkers.size + "명 검색 · 근로번호를 확인하세요.";
    } catch (e) {
      if (seq === workerSearchSerial) $("ncWorkerHint").textContent = e.message || "검색 실패";
    }
  };
  $("ncWorkerSearch").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (e.isComposing) return;
    setTimeout(() => $("ncWorkerFind").click(), 0);
  });
  $("ncWorkerKey").onchange = () => {
    const w = linkedWorkers.get($("ncWorkerKey").value);
    if (w) {
      form.elements.namedItem("violator").value = w.name;
      form.elements.namedItem("company").value = w.company;
      if (w.trade) form.elements.namedItem("trade").value = w.trade;
    }
    dirty = true;
  };
  form.addEventListener("input", () => {
    if (!pendingRecord) dirty = true;
  });
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (busy || !auth || !writable) return;
    if (!pendingRecord) {
      {
        const v = $("ncRegisteredDate").value.trim(),
          today = koreaToday();
        if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < DATE_MIN || v > today)) {
          message("등록일은 " + DATE_MIN + "부터 오늘(" + today + ")까지 선택할 수 있습니다.", true);
          $("ncRegisteredDate").focus();
          return;
        }
      }
      if (!form.reportValidity()) {
        message("별표(*) 표시된 필수 항목을 입력하세요.", true);
        return;
      }
      const data = Object.fromEntries(new FormData(form));
      for (const k of ["trade", "company", "violator", "detector", "content"]) {
        if (!String(data[k] || "").trim()) {
          message(labels[k] + " 항목을 입력하세요.", true);
          return;
        }
      }
      data.work_stopped = data.work_stopped === "true";
      data.registered_date = String(data.registered_date || "").trim();
      if (editRecord && (!data.registered_date || data.registered_date === editRecord.registered_date)) delete data.registered_date;
      if (data.penalty !== "none" && !data.worker_key) {
        message("패널티 대상자를 연명부에서 선택하세요.", true);
        return;
      }
      if (editRecord) {
        const x = editRecord;
        if (!Number.isSafeInteger(x.revision)) {
          message("상세 내용을 다시 조회하세요.", true);
          return;
        }
        if (
          data.registered_date &&
          data.registered_date.slice(0, 7) !== String(x.registered_date || "").slice(0, 7) &&
          !confirm(
            "등록일을 " +
              data.registered_date.slice(0, 7) +
              "월로 옮기면 관리번호가 그 달의 마지막 번호로 바뀌고, " +
              x.management_no +
              " 뒤의 같은 달 관리번호는 하나씩 당겨집니다. 저장하시겠습니까?"
          )
        )
          return;
        void run(async () => {
          const result = await call("update", { ...data, id: x.id, revision: x.revision });
          if (result.id !== x.id) throw Error("수정 결과 확인 필요. 상세 내용을 다시 조회하세요.");
          const number = String(result.management_no || x.management_no),
            before = String(result.old_management_no || x.management_no);
          resetForm();
          detailRecord = null;
          if (number.slice(0, 6) !== month.replace("-", "")) {
            month = number.slice(0, 4) + "-" + number.slice(4, 6);
            $("month").value = month;
            offset = 0;
          }
          screen("listing");
          message((before !== number ? before + " → " : "") + number + " 수정 완료");
          void loadList();
        });
        return;
      }
      requestId = crypto.randomUUID();
      pendingRecord = { ...data, request_id: requestId };
      dirty = true;
    }
    void run(async () => {
      message("서버에 부적합 내역을 저장하고 있습니다.");
      const result = await call("create", pendingRecord);
      if (!result.management_no) throw Error("저장 결과 확인 필요. 같은 요청을 다시 시도하세요.");
      const number = result.management_no;
      resetForm();
      month = number.slice(0, 4) + "-" + number.slice(4, 6);
      $("month").value = month;
      search = "";
      $("search").value = "";
      offset = 0;
      screen("listing");
      message(number + " 등록 완료");
      void loadList();
    });
  });
  async function verify() {
    if (verification) return verification;
    const n = epoch;
    const task = (async () => {
      try {
        const r = await window.SHESEC.guard("nonconformity", true);
        if (n !== epoch) return false;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock(r?.reason === "maintenance" ? "현재 서버 점검 중입니다." : "최고관리자만 이용할 수 있습니다.");
          return false;
        }
        const oldWrite = writable;
        writable = window.SHESEC.canWrite(r.profile, "nonconformity");
        superAccess = r.profile.role === "super_admin";
        window.SHEWorkspace?.apply(r.profile);
        if (oldWrite && !writable && view === "editor") {
          resetForm();
          screen("listing");
          message("수정 권한이 변경되었습니다.");
          void loadList();
        }
        controls();
        if (!auth) {
          auth = true;
          $("denied").hidden = true;
          $("app").hidden = false;
          $("communityWorkspace").hidden = false;
          month = koreaMonth();
          $("month").value = month;
          search = "";
          $("search").value = "";
          offset = 0;
          screen("listing");
          controls();
          void loadList();
        }
        return true;
      } catch (e) {
        if (n === epoch) lock("인증에 실패했습니다. 다시 로그인해 주세요.");
        return false;
      }
    })();
    verification = task;
    try {
      return await task;
    } finally {
      if (verification === task) verification = null;
    }
  }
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
  window.addEventListener("beforeunload", e => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  setInterval(() => {
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

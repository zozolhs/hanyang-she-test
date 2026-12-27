(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    api = (action, data = {}) => window.SHESEC.performance(action, data);
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  };
  const btn = (text, fn, cls) => {
    const b = el("button", text, cls);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  };
  const fmt = v => v || "—",
    today = () =>
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const status = { registered: "사고 등록", action: "조치 진행", tracking: "추적관리", closed: "종결", corrected: "정정", deleted: "삭제" };
  const audit = {
    hold: "지속관리 지정",
    release: "관리자 조치 완료",
    archive: "기간 경과 삭제",
    correction: "이력 정정",
    source_cancelled: "원본 취소"
  };
  const tab = new URLSearchParams(location.search).get("tab");
  let profile = null,
    epoch = 0,
    serial = 0,
    detailSerial = 0,
    offset = 0,
    hasNext = false,
    loading = false,
    busy = false,
    dirty = false,
    selected = null,
    verification = null;
  const can = m => window.SHESEC?.permit(profile, m) === true,
    write = m => window.SHESEC?.canWrite(profile, m) === true;
  function msg(text = "", error = false) {
    $("message").textContent = text;
    $("message").className = "msg" + (error ? " error" : " success");
    $("message").hidden = !text;
  }
  function lock(text) {
    epoch++;
    serial++;
    detailSerial++;
    profile = null;
    selected = null;
    loading = busy = dirty = false;
    $("app").hidden = true;
    $("rows").replaceChildren();
    $("detail").replaceChildren();
    $("gateText").textContent = text;
    $("gate").hidden = false;
    window.SHEWorkspace?.clear();
  }
  function closeDetail(force = false) {
    if (!force && (busy || (dirty && !confirm("입력 중인 내용을 저장하지 않고 이동하시겠습니까?")))) return false;
    detailSerial++;
    dirty = false;
    selected = null;
    $("detail").replaceChildren();
    $("detail").hidden = true;
    $("empty").hidden = false;
    $("close").hidden = true;
    $("detailTitle").textContent = "개인별 관리 이력";
    return true;
  }
  function showDetail(title) {
    $("detailTitle").textContent = title;
    $("empty").hidden = true;
    $("detail").hidden = false;
    $("close").hidden = false;
    $("detail").replaceChildren();
    if (matchMedia("(max-width:1000px), (pointer:coarse)").matches)
      requestAnimationFrame(() => $("detailPanel").scrollIntoView({ block: "start", behavior: "instant" }));
    return $("detail");
  }
  function controls() {
    $("create").hidden = !write(tab);
    $("create").disabled = busy || loading;
    $("refresh").disabled = busy || loading;
    $("prev").disabled = busy || loading || offset === 0;
    $("next").disabled = busy || loading || !hasNext;
    for (const b of $("detail").querySelectorAll("button,input,select,textarea")) {
      if (b.dataset.perfBusy !== "ignore") b.disabled = busy;
    }
  }
  async function verify() {
    if (verification) return verification;
    const n = epoch;
    verification = (async () => {
      try {
        const r = await window.SHESEC.guard("performance", true);
        if (n !== epoch) return false;
        if (!r.ok) {
          lock("승인된 실적관리 권한이 필요합니다.");
          return false;
        }
        const prior = profile;
        profile = r.profile;
        if (!can(tab)) {
          lock("선택한 업무의 접속 권한이 필요합니다.");
          return false;
        }
        window.SHEWorkspace?.apply(profile);
        $("gate").hidden = true;
        $("app").hidden = false;
        if (
          prior &&
          (prior.id !== profile.id ||
            JSON.stringify(prior.permissions) !== JSON.stringify(profile.permissions) ||
            prior.role !== profile.role)
        ) {
          closeDetail(true);
          offset = 0;
          $("rows").replaceChildren();
          configure();
          void list();
        }
        controls();
        return true;
      } catch (e) {
        if (n === epoch) lock("접속 권한 확인 실패");
        return false;
      }
    })();
    try {
      return await verification;
    } finally {
      verification = null;
    }
  }
  const labelsA = ["근로자 / 업체", "사고 발생일", "사고 유형", "다음 조치", "상태", "이력"],
    labelsP = ["근로자 / 업체", "1OUT", "2OUT", "상태", "이력"];
  function configure() {
    const isA = tab === "accident";
    $("pageTitle").textContent = isA ? "사고관리" : "패널티관리";
    $("perfCrumb").textContent = isA ? "사고관리" : "패널티관리";
    $("pageSub").textContent = isA ? "사고 발생 · 조치사항 · 추적관리 · 종결" : "부적합관리 연동 · 1OUT · 2OUT · 지속관리";
    $("listTitle").textContent = isA ? "사고관리 대상자" : "패널티관리 대상자";
    $("create").textContent = isA ? "사고 등록" : "패널티 등록";
    const options = isA
      ? [
          ["active", "관리 중"],
          ["all", "전체 및 종결"],
          ["overdue", "조치일 경과"],
          ["tracking", "추적관리"],
          ["closed", "종결"]
        ]
      : [
          ["all", "전체"],
          ["1OUT", "1OUT"],
          ["2OUT", "2OUT"],
          ["hold", "지속관리"],
          ["expired", "60일 경과"]
        ];
    $("filter").replaceChildren(...options.map(([v, t]) => new Option(t, v)));
    $("columns").replaceChildren(...(isA ? labelsA : labelsP).map(t => el("th", t)));
    controls();
  }
  function td(row, label, content) {
    const c = el("td");
    c.dataset.label = label;
    if (typeof content === "string") c.textContent = content;
    else c.append(content);
    row.append(c);
    return c;
  }
  function person(w) {
    const d = el("div");
    d.append(el("strong", w.worker_name + " · " + fmt(w.worker_no)), el("div", fmt(w.company), "hint"));
    return d;
  }
  function renderRows(rows) {
    const root = $("rows"),
      isA = tab === "accident";
    root.replaceChildren();
    for (const r of rows) {
      const tr = el("tr");
      td(tr, (isA ? labelsA : labelsP)[0], person(r));
      if (isA) {
        td(tr, "사고 발생일", fmt(r.occurred_on));
        td(tr, "사고 유형", fmt(r.accident_type));
        const due = td(tr, "다음 조치", fmt(r.next_action));
        if (r.next_action && r.next_action < today() && r.status !== "closed") due.classList.add("overdue");
        td(tr, "상태", status[r.status] || r.status);
        td(
          tr,
          "이력",
          btn("이력 보기", () => openAccident(r.id))
        );
      } else {
        tr.dataset.held = String(r.held === true);
        tr.dataset.expired = String(!r.held && !r.has1 && !r.has2 && r.has_expired === true);
        const one = td(tr, "1OUT", fmt(r.last1)),
          two = td(tr, "2OUT", fmt(r.last2));
        if (r.has1) one.classList.add("perf-red");
        else if (r.last1) one.classList.add("perf-gray");
        if (r.held && r.last2) two.classList.add("perf-red");
        else if (r.has2) two.classList.add("perf-orange");
        else if (r.last2) two.classList.add("perf-gray");
        td(tr, "상태", r.held ? "지속관리" : r.has1 || r.has2 ? "유효" : r.has_expired ? "60일 경과" : "원본 취소");
        td(
          tr,
          "이력",
          btn("이력 보기", () => openPenalty(r))
        );
      }
      root.append(tr);
    }
    if (!rows.length) {
      const tr = el("tr"),
        cell = el("td", "등록된 이력이 없습니다.", "empty");
      cell.colSpan = isA ? 6 : 5;
      tr.append(cell);
      root.append(tr);
    }
  }
  async function list() {
    if (!profile) return;
    const n = epoch,
      s = ++serial,
      m = tab;
    loading = true;
    controls();
    $("page").textContent = "조회 중";
    try {
      const r = await api(m + "_list", { search: $("search").value.trim(), filter: $("filter").value, offset });
      if (n !== epoch || s !== serial || m !== tab) return;
      const rows = r.rows || [];
      hasNext = rows.length > 30;
      renderRows(rows.slice(0, 30));
      $("page").textContent = Math.floor(offset / 30) + 1 + " 페이지";
    } catch (e) {
      if (n === epoch && s === serial) {
        $("rows").replaceChildren();
        msg(e.message || "목록 조회 실패", true);
        if ([401, 403].includes(e.status)) void verify();
      }
    } finally {
      if (n === epoch && s === serial) {
        loading = false;
        controls();
      }
    }
  }
  function field(parent, label, name, type = "text", value = "", options = null, required = true) {
    const wrap = el("label", undefined, "field");
    wrap.append(el("span", label));
    let input;
    if (options) {
      input = el("select");
      for (const [v, t] of options) input.add(new Option(t, v));
    } else if (type === "textarea") {
      input = el("textarea");
      input.rows = 4;
      input.maxLength = 5000;
    } else {
      input = el("input");
      input.type = type;
      if (type === "text") input.maxLength = 200;
    }
    input.name = name;
    input.value = value ?? "";
    input.required = required;
    if (type === "textarea") wrap.classList.add("full");
    wrap.append(input);
    parent.append(wrap);
    return input;
  }
  function form(root, action, base, after) {
    const f = el("form"),
      fields = el("div", undefined, "fields");
    f.append(fields);
    const actions = el("div", undefined, "actions"),
      save = el("button", "저장 및 이력 추가", "primary");
    save.type = "submit";
    actions.append(
      btn("취소", () => closeDetail()),
      save
    );
    f.append(actions);
    root.append(f);
    let requestId = null,
      pendingPayload = null;
    f.addEventListener("input", () => {
      dirty = true;
      if (!pendingPayload) requestId = null;
    });
    f.onsubmit = async e => {
      e.preventDefault();
      if (busy || !write(tab) || !f.reportValidity()) return;
      const data = pendingPayload || Object.fromEntries(new FormData(f));
      if (!requestId) requestId = crypto.randomUUID();
      pendingPayload = data;
      const n = epoch;
      busy = true;
      controls();
      msg("저장 중");
      try {
        const r = await api(action, { ...data, ...base, request_id: requestId });
        if (n !== epoch) return;
        dirty = false;
        msg("저장 완료");
        busy = false;
        await after(r);
        void list();
      } catch (e) {
        if (n === epoch) {
          if ([400, 403, 404, 409].includes(e.status)) {
            pendingPayload = null;
            requestId = null;
          } else {
            dirty = true;
          }
          msg((e.message || "저장 결과 확인 필요") + (pendingPayload ? " · 동일 요청으로 재시도하세요." : ""), true);
        }
      } finally {
        if (n === epoch) {
          busy = false;
          controls();
          if (pendingPayload && dirty) {
            for (const input of fields.querySelectorAll("input,select,textarea,button")) input.disabled = true;
            save.textContent = "동일 요청 재시도";
          }
        }
      }
    };
    return { fields, f, save };
  }
  function picker(fields) {
    const box = el("div", undefined, "perf-worker-picker");
    box.append(el("strong", "연명부 대상자 선택"));
    const bar = el("div", undefined, "controls"),
      search = el("input");
    search.type = "search";
    search.placeholder = "성명 · 근로번호 · 업체";
    search.maxLength = 100;
    const hint = el("p", "근로번호를 확인하여 선택하세요.", "hint"),
      select = el("select");
    select.name = "worker_key";
    select.required = true;
    select.add(new Option("대상자 선택", ""));
    let seq = 0;
    const find = btn("검색", async () => {
      if (search.value.trim().length < 2) {
        hint.textContent = "검색어 2글자 이상 입력";
        return;
      }
      const n = epoch,
        s = ++seq;
      try {
        const r = await api("candidates", { search: search.value.trim() });
        if (n !== epoch || s !== seq || !box.isConnected) return;
        select.replaceChildren(
          new Option("대상자 선택", ""),
          ...(r.workers || []).map(
            w => new Option(w.name + " · " + fmt(w.worker_no) + " · " + fmt(w.company) + (w.resigned ? " · 퇴사" : ""), w.key)
          )
        );
        hint.textContent = (r.workers || []).length + "명 검색";
      } catch (e) {
        hint.textContent = e.message || "조회 실패";
      }
    });
    search.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        find.click();
      }
    });
    bar.append(search, find);
    box.append(bar, select, hint);
    fields.append(box);
    return select;
  }
  function newCase() {
    if (!write(tab) || !closeDetail()) return;
    const root = showDetail(tab === "accident" ? "사고 신규 등록" : "패널티 신규 등록");
    dirty = false;
    if (tab === "accident") {
      const { fields } = form(root, "accident_create", {}, r => openAccident(r.id, true));
      picker(fields);
      field(fields, "사고 발생일 *", "occurred_on", "date", today()).max = today();
      field(fields, "사고 유형 *", "accident_type", "text").maxLength = 80;
      field(fields, "발생 장소", "location", "text", "", null, false);
      field(fields, "사고 경위 *", "circumstance", "textarea");
      field(fields, "다음 조치 예정일 *", "next_action", "date", today());
      field(fields, "최초 조치사항", "note", "textarea", "", null, false);
    } else {
      const { fields } = form(root, "penalty_create", {}, async () => {
        closeDetail(true);
      });
      picker(fields);
      field(fields, "패널티 구분 *", "level", "text", "1OUT", [
        ["1OUT", "1OUT"],
        ["2OUT", "2OUT"]
      ]);
      field(fields, "부여일 *", "issued_on", "date", today()).max = today();
      field(fields, "위반 내용 *", "reason", "textarea");
    }
  }
  async function mutate(action, data, after) {
    if (busy || !write(tab)) return;
    const n = epoch;
    busy = true;
    controls();
    try {
      await api(action, data);
      if (n !== epoch) return;
      dirty = false;
      busy = false;
      msg("처리 완료");
      await after();
      void list();
    } catch (e) {
      if (n === epoch) msg(e.message || "처리 실패", true);
    } finally {
      if (n === epoch) {
        busy = false;
        controls();
      }
    }
  }
  async function openAccident(id, force = false, histOff = 0) {
    if (!force && !closeDetail()) return;
    const n = epoch,
      s = ++detailSerial,
      root = showDetail("개인별 사고 이력");
    root.append(el("p", "조회 중", "hint"));
    try {
      const r = await api("accident_detail", { id, offset: histOff });
      if (n !== epoch || s !== detailSerial || tab !== "accident") return;
      const c = r.record;
      selected = c;
      $("detailTitle").textContent = c.worker_name + " · 개인별 사고 이력";
      root.replaceChildren();
      const summary = el("div", undefined, "summary");
      summary.append(
        person(c),
        el("p", "사고 발생일 " + c.occurred_on + " · " + c.accident_type + " · " + fmt(c.location)),
        el("p", c.circumstance)
      );
      summary.lastElementChild.style.whiteSpace = "pre-wrap";
      root.append(summary);
      if (write(tab) && r.writable) {
        const buttons = el("div", undefined, "perf-buttons");
        buttons.append(
          btn("사고 정보 정정", () => editAccident(c)),
          btn(
            "이력 삭제",
            () => {
              if (!confirm("이 사고 이력을 목록에서 삭제하시겠습니까? 조치 이력은 서버에 보존됩니다.")) return;
              const note = prompt("삭제 사유를 입력하세요.");
              if (note?.trim())
                void mutate("accident_delete", { id: c.id, revision: c.revision, note: note.trim(), request_id: crypto.randomUUID() }, () =>
                  closeDetail(true)
                );
            },
            "perf-danger"
          )
        );
        root.append(buttons);
        if (c.status !== "closed") {
          const { fields } = form(root, "accident_action", { id: c.id, revision: c.revision }, () => openAccident(c.id, true));
          const st = field(fields, "관리 상태 *", "status", "text", c.status === "registered" ? "action" : c.status, [
            ["action", "조치 진행"],
            ["tracking", "추적관리"],
            ["closed", "종결"]
          ]);
          const dt = field(fields, "다음 조치 예정일", "next_action", "date", c.next_action >= today() ? c.next_action : today());
          dt.min = today();
          const toggle = () => {
            dt.disabled = st.value === "closed";
            dt.required = !dt.disabled;
          };
          st.onchange = toggle;
          toggle();
          field(fields, "조치사항 *", "note", "textarea");
        }
      }
      const h = el("h3", "누적 조치 이력");
      root.append(h);
      const history = el("div", undefined, "history");
      for (const a of (r.actions || []).slice(0, 30)) {
        const row = el("article");
        row.append(
          el("strong", a.action_on + " · " + (status[a.status] || a.status)),
          el("div", "담당: " + a.actor_name + (a.next_action ? " · 다음 조치 " + a.next_action : ""), "hint"),
          el("p", a.note)
        );
        history.append(row);
      }
      root.append(history);
      const pager = el("div", undefined, "pager");
      const prev = btn("이전", () => openAccident(id, false, Math.max(0, histOff - 30))),
        next = btn("다음", () => openAccident(id, false, histOff + 30));
      prev.disabled = !histOff;
      next.disabled = (r.actions || []).length <= 30;
      prev.dataset.perfBusy = next.dataset.perfBusy = "ignore";
      pager.append(prev, el("span", Math.floor(histOff / 30) + 1 + " 페이지", "hint"), next);
      root.append(pager);
    } catch (e) {
      if (n === epoch && s === detailSerial) {
        root.replaceChildren(el("p", e.message || "상세 조회 실패", "hint"));
      }
    }
  }
  function editAccident(c) {
    if (!write(tab) || !closeDetail()) return;
    const root = showDetail(c.worker_name + " · 사고 정보 정정");
    const { fields } = form(root, "accident_correct", { id: c.id, revision: c.revision }, () => openAccident(c.id, true));
    field(fields, "사고 발생일 *", "occurred_on", "date", c.occurred_on);
    field(fields, "사고 유형 *", "accident_type", "text", c.accident_type);
    field(fields, "발생 장소", "location", "text", c.location, null, false);
    field(fields, "사고 경위 *", "circumstance", "textarea", c.circumstance);
    field(fields, "정정 사유 *", "note", "textarea");
  }
  function color(p) {
    return p.held && p.level === "2OUT"
      ? "perf-red"
      : p.expired || p.source_cancelled
        ? "perf-gray"
        : p.level === "1OUT"
          ? "perf-red"
          : "perf-orange";
  }
  async function openPenalty(w, force = false) {
    if (!force && !closeDetail()) return;
    const n = epoch,
      s = ++detailSerial,
      root = showDetail("개인별 패널티 이력");
    root.append(el("p", "조회 중", "hint"));
    try {
      const r = await api("penalty_detail", { worker_key: w.worker_key });
      if (n !== epoch || s !== detailSerial || tab !== "penalty") return;
      selected = w;
      $("detailTitle").textContent = w.worker_name + " · 개인별 패널티 이력";
      root.replaceChildren();
      const summary = el("div", undefined, "summary");
      summary.append(person(w));
      if (r.hold?.active) summary.classList.add("perf-red");
      root.append(summary);
      if (r.hold?.active) {
        root.append(el("div", "지속관리 대상 · 관리자 조치 전까지 빨간색 유지 (퇴사·기간 경과 포함)", "perf-hold"));
        if (write(tab) && r.writable) {
          const { fields, save } = form(root, "penalty_release", { worker_key: w.worker_key }, () => openPenalty(w, true));
          save.textContent = "조치 완료 및 지속관리 해제";
          field(fields, "조치 내용 및 해제 사유 *", "note", "textarea");
        }
      }
      for (const p of r.penalties || []) {
        const row = el("article", undefined, "perf-history-card" + (p.expired ? " expired" : ""));
        const h = el("div", undefined, "heading");
        h.append(
          el("strong", p.level + " · " + p.issued_on, color(p)),
          el("span", p.source_cancelled ? "원본 취소" : p.source_id ? "부적합 연동" : "직접 등록", "perf-small")
        );
        row.append(
          h,
          el("p", p.reason),
          el(
            "div",
            p.held ? "지속관리 · 삭제 불가" : p.expired ? "60일 경과" : p.expired_on ? "60일 경과일 " + p.expired_on : "1OUT 단독 이력",
            "hint"
          )
        );
        const actions = el("div", undefined, "perf-buttons");
        if (p.can_archive && write(tab))
          actions.append(
            btn(
              "삭제",
              () => {
                if (confirm("60일 경과 이력을 목록에서 삭제하시겠습니까? 원본 부적합은 유지됩니다."))
                  void mutate("penalty_archive", { id: p.id }, () => openPenalty(w, true));
              },
              "perf-danger"
            )
          );
        if (!p.source_id && write(tab) && r.writable) actions.append(btn("정정", () => editPenalty(w, p)));
        if (actions.childElementCount) row.append(actions);
        root.append(row);
      }
      if (!(r.penalties || []).length) root.append(el("p", "표시할 패널티 이력이 없습니다.", "hint"));
      if ((r.audit || []).length) {
        root.append(el("h3", "관리 조치 이력"));
        for (const a of r.audit) {
          const card = el("article", undefined, "perf-history-card perf-audit");
          card.append(
            el("strong", (audit[a.event_type] || a.event_type) + " · " + String(a.created_at || "").slice(0, 10)),
            el("div", fmt(a.actor_name)),
            el("p", a.note)
          );
          root.append(card);
        }
      }
    } catch (e) {
      if (n === epoch && s === detailSerial) root.replaceChildren(el("p", e.message || "상세 조회 실패", "hint"));
    }
  }
  function editPenalty(w, p) {
    if (!write(tab) || !closeDetail()) return;
    const root = showDetail(w.worker_name + " · 패널티 정정");
    const { fields } = form(root, "penalty_correct", { id: p.id, revision: p.revision }, () => openPenalty(w, true));
    field(fields, "패널티 구분", "level", "text", p.level, [
      ["1OUT", "1OUT"],
      ["2OUT", "2OUT"]
    ]);
    field(fields, "부여일", "issued_on", "date", p.issued_on);
    field(fields, "위반 내용", "reason", "textarea", p.reason);
    field(fields, "정정 사유", "note", "textarea");
  }
  $("perfMenuLink").addEventListener("click", e => {
    if (!closeDetail()) {
      e.preventDefault();
      return;
    }
    try {
      sessionStorage.setItem("she_nav_from_portal", "performance.html");
    } catch (_) {}
  });
  $("create").onclick = newCase;
  $("close").onclick = () => closeDetail();
  $("refresh").onclick = () => {
    if (!busy) {
      offset = 0;
      void list();
      if (selected && !dirty) {
        if (tab === "accident") void openAccident(selected.id, true);
        else void openPenalty(selected, true);
      }
    }
  };
  $("searchForm").onsubmit = e => {
    e.preventDefault();
    offset = 0;
    void list();
  };
  $("filter").onchange = () => {
    offset = 0;
    void list();
  };
  $("prev").onclick = () => {
    if (offset >= 30) {
      offset -= 30;
      void list();
    }
  };
  $("next").onclick = () => {
    if (hasNext) {
      offset += 30;
      void list();
    }
  };
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && profile) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 확인 중");
      void start();
    }
  });
  window.addEventListener("beforeunload", e => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  setInterval(() => {
    if (profile && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  async function start() {
    if (!["accident", "penalty"].includes(tab)) {
      location.replace("performance.html");
      return;
    }
    if (await verify()) {
      configure();
      void list();
    }
  }
  void start();
})();

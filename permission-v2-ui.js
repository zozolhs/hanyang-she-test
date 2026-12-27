(() => {
  "use strict";
  const edu = ["education_schedule", "education_iris", "education_history", "education_regular", "education_reports"];
  const readonly = new Set(["education_history", "education_regular"]);
  const groups = Object.freeze([
    { id: "safety", label: "안전", keys: ["safety", "nonconformity", "recurrence"] },
    { id: "health", label: "보건", keys: ["health", "health_followup"] },
    { id: "roster", label: "근로자 연명부", keys: ["roster"] },
    { id: "education", label: "교육관리 및 일정", keys: edu },
    { id: "performance", label: "실적", keys: ["accident", "penalty"] }
  ]);
  const modules = Object.freeze(
    Object.entries({
      safety: "위험성평가",
      nonconformity: "부적합관리",
      recurrence: "재발방지",
      health: "건강검진 변환기",
      health_followup: "유소견자 관리",
      roster: "근로자 정보·교육이력",
      education_schedule: "교육일정",
      education_iris: "홍채등록",
      education_history: "교육이력",
      education_regular: "정기안전교육",
      education_reports: "교육 보고서",
      accident: "사고관리",
      penalty: "패널티관리"
    }).map(([id, label]) => ({ id, label }))
  );
  const roles = { admin: "관리자", viewer_admin: "조회관리자", worker: "일반 사용자", super_admin: "최고관리자" };
  const label = ["제한", "열람", "수정"];
  function level(p, m, role) {
    if (role === "super_admin") return readonly.has(m) ? 1 : 2;
    if (role === "worker") return m === "safety" ? 1 : 0;
    if (m === "health_followup" && !Object.hasOwn(p || {}, m))
      return role === "admin" && p?.health === true && p?.health_write === true ? 2 : 0;
    if (edu.includes(m) && !edu.some(k => Object.hasOwn(p || {}, k))) m = "education";
    return p?.[m] === true ? (role === "admin" && p?.[m + "_write"] === true ? 2 : 1) : 0;
  }
  function levels(draft, role) {
    return Object.fromEntries(
      modules.map(({ id: m }) => [
        m,
        role === "worker" ? (m === "safety" ? 1 : 0) : draft[m] > 0 ? (role === "admin" && !readonly.has(m) && draft[m] === 2 ? 2 : 1) : 0
      ])
    );
  }
  function normalize(draft, role) {
    const d = levels(draft, role);
    const p = Object.fromEntries(
      modules.flatMap(({ id: m }) => [
        [m, d[m] > 0],
        [m + "_write", d[m] === 2]
      ])
    );
    const allNone = edu.every(k => d[k] === 0),
      allRead = edu.every(k => d[k] === 1),
      allWrite = edu.every(k => d[k] === (readonly.has(k) ? 1 : 2));
    p.education = allRead || allWrite;
    p.education_write = allWrite;
    if (allNone || allRead || allWrite) {
      for (const k of edu) {
        delete p[k];
        delete p[k + "_write"];
      }
    }
    return p;
  }
  function copyFrom(p, role) {
    return Object.fromEntries(modules.map(({ id: m }) => [m, Math.min(level(p, m, role), readonly.has(m) ? 1 : 2)]));
  }
  function preset(name, role) {
    return levels(
      Object.fromEntries(
        modules.map(({ id: m }) => [
          m,
          name === "none"
            ? 0
            : m === "health_followup"
              ? name === "health" && role === "admin"
                ? 2
                : 0
              : name === "read" || role !== "admin"
                ? 1
                : name === "all"
                  ? 2
                  : groups.find(g => g.keys.includes(m))?.id === name
                    ? 2
                    : 1
        ])
      ),
      role
    );
  }
  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function button(text, fn, cls) {
    const b = el("button", text, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function summary(m, checks, role) {
    const n = role === "super_admin" ? 2 : checks[m].view.checked ? (role === "admin" && checks[m].write.checked ? 2 : 1) : 0;
    return label[n];
  }
  function bindSummary(m, checks, role, cell) {
    const t = el("span", undefined, "perm-v2-level"),
      keys = groups.find(g => g.id === m)?.keys || [m];
    const update = () => {
      const values = keys.map(k => summary(k, checks, role.value));
      t.textContent =
        role.value === "super_admin"
          ? "전체"
          : values.every(x => x === values[0])
            ? values[0]
            : m === "education" && keys.every(k => summary(k, checks, role.value) === (readonly.has(k) ? "열람" : "수정"))
              ? "수정"
              : "혼합";
      t.dataset.level = t.textContent;
    };
    cell.append(t);
    for (const k of keys) {
      checks[k].view.addEventListener("change", update);
      checks[k].write.addEventListener("change", update);
    }
    role.addEventListener("change", update);
    update();
    return update;
  }
  function openEditor({ user, users, checks, role, onApply, allowed }) {
    if (!allowed() || user.role === "super_admin") return;
    const d = el("dialog", undefined, "perm-v2-dialog");
    const draft = Object.fromEntries(
      modules.map(({ id: m }) => [m, checks[m].view.checked ? (checks[m].write.checked && role.value === "admin" ? 2 : 1) : 0])
    );
    const heading = el("h3", user.name + " · " + roles[role.value]);
    const description = el(
      "p",
      "대분류 일괄 설정 또는 내부 모듈별 권한을 선택하세요. 교육이력·정기안전교육은 조회 전용입니다. 유소견자 권한은 별도 지정합니다.",
      "perm-v2-note"
    );
    const toolbar = el("div", undefined, "perm-v2-tools");
    const body = el("div", undefined, "perm-v2-groups");
    function render() {
      body.replaceChildren();
      for (const group of groups) {
        const section = el("details", undefined, "perm-v2-group");
        section.open = true;
        section.append(el("summary", group.label));
        const bulk = el("div", undefined, "perm-v2-tools");
        for (let v = 0; v < 3; v++) {
          const b = button("전체 " + label[v], () => {
            for (const k of group.keys) draft[k] = readonly.has(k) ? Math.min(v, 1) : v;
            Object.assign(draft, levels(draft, role.value));
            render();
          });
          b.disabled = (v === 2 && role.value !== "admin") || role.value === "worker";
          bulk.append(b);
        }
        section.append(bulk);
        for (const k of group.keys) {
          section.append(el("p", modules.find(m => m.id === k).label, "perm-v2-child"));
          const buttons = el("div", undefined, "perm-v2-tools");
          for (let v = 0; v < 3; v++) {
            const b = button(label[v], () => {
              draft[k] = v;
              render();
            });
            b.disabled = role.value === "worker" || (v === 2 && (role.value !== "admin" || readonly.has(k)));
            b.setAttribute("aria-pressed", String(draft[k] === v));
            buttons.append(b);
          }
          section.append(buttons);
        }
        body.append(section);
      }
      for (const [group, desc] of [
        ["자료실", "현장기준·기상안전관리·산업안전보건법: 승인 계정 공통 열람"],
        ["커뮤니티", "기존 승인 계정 정책 유지"],
        ["통계", "월별 업무 집계 / 승인 계정 공통 열람 (읽기 전용)"]
      ]) {
        const section = el("section", undefined, "perm-v2-group");
        section.append(el("strong", group), el("p", desc, "perm-v2-note"));
        body.append(section);
      }
    }
    const applyPreset = name => {
      Object.assign(draft, preset(name, role.value));
      render();
    };
    toolbar.append(
      button("전체 제한", () => applyPreset("none")),
      button("전체 열람", () => applyPreset("read"))
    );
    const all = button("전체 수정", () => applyPreset("all"));
    all.disabled = role.value !== "admin";
    toolbar.append(all);
    const select = el("select");
    select.setAttribute("aria-label", "업무 권한 프리셋");
    select.add(new Option("업무별 프리셋", ""));
    for (const [id, title] of [
      ["safety", "안전 담당"],
      ["health", "보건 담당"],
      ["roster", "연명부 담당"],
      ["education", "교육 담당"],
      ["performance", "실적 담당"],
      ["read", "모바일 조회"]
    ])
      select.add(new Option(title, id));
    select.onchange = () => {
      if (select.value) applyPreset(select.value);
      select.value = "";
    };
    const copy = el("select");
    copy.setAttribute("aria-label", "권한 복사할 계정");
    copy.add(new Option("다른 계정 권한 복사", ""));
    for (const u of users.filter(x => x.id !== user.id && x.role !== "super_admin" && x.status === "approved"))
      copy.add(new Option(u.name + " · " + roles[u.role], u.id));
    copy.onchange = () => {
      const u = users.find(x => x.id === copy.value);
      if (u) {
        const levels = copyFrom(u.permissions, u.role);
        for (const m of modules) draft[m.id] = Math.min(levels[m.id], role.value === "admin" ? 2 : 1);
        render();
      }
      copy.value = "";
    };
    toolbar.append(select, copy);
    const actions = el("div", undefined, "perm-v2-tools");
    const close = () => {
      d.close();
      d.remove();
    };
    actions.append(
      button("취소", close),
      button(
        "선택 적용 (저장 전)",
        () => {
          if (!allowed()) return close();
          const p = levels(draft, role.value);
          for (const { id: m } of modules) {
            checks[m].view.checked = p[m] > 0;
            checks[m].write.checked = p[m] === 2;
            checks[m].view.dispatchEvent(new Event("change"));
            checks[m].write.dispatchEvent(new Event("change"));
          }
          onApply();
          close();
        },
        "perm-v2-primary"
      )
    );
    d.addEventListener("cancel", e => {
      e.preventDefault();
      close();
    });
    const reset = () => close();
    document.addEventListener("she:session-reset", reset, { once: true });
    d.addEventListener(
      "close",
      () => {
        document.removeEventListener("she:session-reset", reset);
        d.remove();
      },
      { once: true }
    );
    d.append(heading, description, toolbar, body, actions);
    document.body.append(d);
    render();
    d.showModal();
  }
  async function request(action, data = {}) {
    const verified = await window.SHESEC.guard("admin", true);
    if (!verified?.ok || verified.profile?.role !== "super_admin") throw Error("최고관리자 권한이 필요합니다.");
    const key = "she_v24_opaque_session_test",
      token = sessionStorage.getItem(key);
    if (!token) throw Error("로그인이 필요합니다.");
    const ctl = action === "list" ? new AbortController() : null,
      timer = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
    try {
      const res = await fetch("https://ahmqthuympannqsrszvv.supabase.co/functions/v1/she-v24-permission-v2", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...data }),
        credentials: "omit",
        ...(ctl ? { signal: ctl.signal } : {})
      });
      const result = await res.json();
      if (sessionStorage.getItem(key) !== token) throw Error("로그인 세션이 변경되었습니다.");
      if (!res.ok) throw Error(result.error || "서버 요청 실패");
      return result;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }
  async function list() {
    const r = await request("list");
    return (r.users || []).map(u => ({ ...u, server_now: r.server_now }));
  }
  async function save(user, role, status, permissions) {
    return request("save", {
      account_id: user.id,
      expected_updated_at: user.updated_at,
      role,
      status,
      permissions: normalize(permissions, role)
    });
  }
  window.SHEPermissionV2 = Object.freeze({
    modules,
    groups,
    edu,
    readonly,
    level,
    normalize,
    copyFrom,
    preset,
    bindSummary,
    openEditor,
    list,
    save
  });
})();

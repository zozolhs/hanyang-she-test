(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    fmt = n => (Number.isFinite(n) ? n.toLocaleString("ko-KR") : "—");
  let epoch = 0,
    seq = 0,
    profile = null,
    pending = null,
    companyData = null;
  const companyPainted = new Set();
  const nowMonth = () =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const valid = m => /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(m) && m <= nowMonth();
  function clear() {
    companyData = null;
    companyPainted.clear();
    seq++;
    $("results").hidden = true;
    for (const id of [
      "safetyRows",
      "healthRows",
      "rosterRows",
      "performanceRows",
      "fiveRows",
      "courseRows",
      "regularRows",
      "safetyCompanyRows",
      "eduCompanyRows"
    ])
      $(id).replaceChildren();
    $("asOf").textContent = "";
  }
  function lock(text) {
    epoch++;
    profile = null;
    clear();
    $("app").hidden = true;
    $("gateText").textContent = text;
    $("gate").hidden = false;
    window.SHEWorkspace?.clear();
  }
  function msg(s, error = false) {
    $("message").textContent = s;
    $("message").className = "msg" + (error ? " error" : "");
    $("message").hidden = !s;
  }
  async function verify() {
    if (pending) return pending;
    const e = epoch;
    const task = (async () => {
      try {
        const r = await window.SHESEC.guard("statistics", true);
        if (e !== epoch) return false;
        if (!r.ok || r.profile?.status !== "approved") {
          lock(r.reason === "maintenance" ? "서버 점검 중입니다." : "승인된 계정만 이용할 수 있습니다.");
          return false;
        }
        profile = r.profile;
        window.SHEWorkspace?.apply(profile);
        $("gate").hidden = true;
        $("app").hidden = false;
        return true;
      } catch (_) {
        if (e === epoch) lock("통계 접속 권한 확인 실패");
        return false;
      }
    })();
    pending = task;
    try {
      return await task;
    } finally {
      if (pending === task) pending = null;
    }
  }
  function rows(id, values) {
    const root = $(id);
    root.replaceChildren();
    for (const [label, value, unit] of values) {
      const div = document.createElement("div");
      div.className = "stats-line" + (typeof value === "string" ? " unavailable" : "");
      const l = document.createElement("span"),
        v = document.createElement("strong");
      l.textContent = label;
      v.textContent = typeof value === "string" ? value : fmt(value) + (Number.isFinite(value) ? unit || "" : "");
      div.append(l, v);
      root.append(div);
    }
  }
  const palette = {
    navy: "#16286e",
    blue: "#397dbd",
    light: "#89b5dc",
    gray: "#7c8da2",
    red: "#dc2626",
    orange: "#ea580c",
    soft: "#dce5ef"
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const validCount = n => Number.isFinite(n) && n >= 0;
  function bars(id, title, values, unit) {
    const root = $(id),
      fig = el("figure", "stats-figure");
    fig.append(el("figcaption", "stats-figure-title", title + " (" + unit + ")"));
    const available = values.filter(x => validCount(x[1]));
    if (!available.length) {
      fig.append(el("p", "stats-chart-empty", "집계 자료 없음"));
      root.prepend(fig);
      return;
    }
    const max = Math.max(...available.map(x => x[1]), 0),
      step = Math.max(1, Math.ceil(max / 4)),
      cap = step * 4;
    const shell = el("div", "stats-bar-shell"),
      axis = el("div", "stats-axis"),
      plot = el("div", "stats-plot"),
      grid = el("div", "stats-gridlines"),
      cols = el("div", "stats-bar-columns"),
      labels = el("div", "stats-bar-labels");
    for (let i = 4; i >= 0; i--) {
      axis.append(el("span", "", fmt(i * step)));
      grid.append(el("i"));
    }
    cols.style.gridTemplateColumns = labels.style.gridTemplateColumns = "repeat(" + values.length + ",minmax(0,1fr))";
    for (const [label, n, color] of values) {
      const known = validCount(n),
        col = el("div", "stats-bar-column"),
        stack = el("div", "stats-bar-stack"),
        fill = el("div", "stats-bar-fill");
      stack.style.height = (known ? (n / cap) * 100 : 0) + "%";
      fill.style.backgroundColor = palette[color] || palette.blue;
      stack.append(el("span", "stats-bar-value", known ? fmt(n) : "—"), fill);
      col.append(stack);
      cols.append(col);
      labels.append(el("span", "", label));
    }
    plot.append(grid, cols);
    shell.append(axis, plot, el("div"), labels);
    fig.append(shell);
    root.prepend(fig);
  }
  function pie(id, title, done, total) {
    const root = $(id),
      fig = el("figure", "stats-figure");
    fig.append(el("figcaption", "stats-figure-title", title));
    if (!validCount(done) || !validCount(total) || done > total || total === 0) {
      fig.append(el("p", "stats-chart-empty", total === 0 ? "집계 대상 0명" : "집계 자료 없음"));
      root.prepend(fig);
      return;
    }
    const share = (done / total) * 100,
      body = el("div", "stats-pie-body"),
      disk = el("div", "stats-pie"),
      center = el("div", "stats-pie-center");
    disk.style.background = "conic-gradient(" + palette.blue + " 0% " + share + "%, " + palette.soft + " " + share + "% 100%)";
    center.append(el("strong", "", pct(done, total)), el("span", "", "이수율"));
    disk.append(center);
    const legend = el("div", "stats-pie-legend");
    for (const [label, count, color] of [
      ["이수 완료", done, "blue"],
      ["미이수", total - done, "soft"]
    ]) {
      const row = el("div", "stats-legend-row"),
        swatch = el("i", "stats-legend-swatch");
      swatch.style.backgroundColor = palette[color];
      row.append(swatch, el("span", "", label), el("strong", "", fmt(count) + "명"));
      legend.append(row);
    }
    body.append(disk, legend);
    fig.append(body);
    root.prepend(fig);
  }
  function paintCharts(s, h, r, e, p, n) {
    bars(
      "safetyRows",
      "선택 월 안전관리 건수",
      [
        ["부적합", s.nonconformity, "navy"],
        ["작업중지", s.work_stopped, "orange"],
        ["재발방지", s.recurrence, "light"]
      ],
      "건"
    );
    bars(
      "healthRows",
      "선택 월 보건관리 건수",
      [
        ["신규 등록", h.new_cases, "blue"],
        ["종결", h.closed_cases, "light"]
      ],
      "건"
    );
    bars(
      "rosterRows",
      "선택 월 입·퇴사 인원",
      [
        ["입사", r.entries, "navy"],
        ["재입사", r.rehired, "light"],
        ["퇴사", r.resigned, "gray"]
      ],
      "명"
    );
    bars(
      "performanceRows",
      "선택 월 사고·패널티 인원",
      [
        ["사고", p.accident_workers, "navy"],
        ["패널티", p.penalty_workers, "blue"],
        ["1OUT", p.out1_workers, "red"],
        ["2OUT", p.out2_workers, "orange"]
      ],
      "명"
    );
    pie("fiveRows", "필수 5종 이수율 (한양이엔지 제외)", e.five_scope?.complete, e.five_scope?.target);
    pie("regularRows", "선택 월 정기교육 이수율", n, e.active);
    bars(
      "courseRows",
      "기타 교육",
      courses.slice(5).map(([k, label]) => [label, e.courses?.[k], "blue"]),
      "명"
    );
    bars(
      "courseRows",
      "필수 5종 교육 (한양이엔지 제외)",
      courses.slice(0, 5).map(([k, label]) => [label, e.five_course_counts?.[k], "blue"]),
      "명"
    );
  }

  const pct = (n, d) => (Number.isFinite(n) && Number.isFinite(d) && d > 0 ? ((n / d) * 100).toFixed(1) + "%" : "—");
  const courses = [
    ["eduCommon", "공통교육"],
    ["edu13ho", "13호(운반)"],
    ["edu38ho", "38호(화재)"],
    ["edu4ho", "4호"],
    ["edu35ho", "35호"],
    ["eduClosed", "밀폐"],
    ["edu2ho", "2호(용접)"],
    ["eduCrane", "크레인"]
  ];
  function table(id, headers, data) {
    const root = $(id),
      wrap = Object.assign(el("div", "stats-company-table-wrap"), { tabIndex: 0 }),
      table = el("table", "stats-company-table"),
      head = el("thead"),
      tr = el("tr");
    for (const h of headers) tr.append(el("th", "", h));
    head.append(tr);
    table.append(head);
    const body = el("tbody");
    for (const vals of data) {
      const row = el("tr");
      for (const v of vals) row.append(el("td", "", v));
      body.append(row);
    }
    table.append(body);
    wrap.append(table);
    root.append(wrap);
  }
  function companyChart(id, title, data, isRate) {
    const root = $(id),
      fig = el("figure", "stats-figure");
    fig.append(el("figcaption", "stats-figure-title", title));
    if (!data.length) {
      fig.append(el("p", "stats-chart-empty", "집계 대상 업체 없음"));
      root.append(fig);
      return;
    }
    const scroll = el("div", "stats-company-scroll"),
      shell = el("div", "stats-bar-shell stats-company-plot"),
      axis = el("div", "stats-axis"),
      plot = el("div", "stats-plot"),
      grid = el("div", "stats-gridlines"),
      cols = el("div", "stats-bar-columns"),
      labels = el("div", "stats-bar-labels");
    const max = isRate ? 100 : Math.max(0, ...data.flatMap(d => [d.nonconformity, d.recurrence])),
      step = isRate ? 25 : Math.max(1, Math.ceil(max / 4)),
      cap = step * 4;
    shell.style.minWidth = 50 + data.length * (isRate ? 94 : 110) + "px";
    cols.style.gridTemplateColumns = labels.style.gridTemplateColumns = "repeat(" + data.length + ",minmax(0,1fr))";
    for (let i = 4; i >= 0; i--) {
      axis.append(el("span", "", fmt(i * step) + (isRate ? "%" : "")));
      grid.append(el("i"));
    }
    for (const d of data) {
      const col = el("div", "stats-bar-column stats-company-column");
      if (isRate) {
        const rate = d.total > 0 ? (d.done / d.total) * 100 : 0,
          stack = el("div", "stats-company-rate"),
          fill = el("div", "stats-company-rate-fill");
        fill.style.height = rate + "%";
        stack.append(fill, el("span", "stats-bar-value", pct(d.done, d.total)));
        col.append(stack);
      } else {
        for (const [v, color] of [
          [d.nonconformity, "navy"],
          [d.recurrence, "light"]
        ]) {
          const stack = el("div", "stats-bar-stack"),
            fill = el("div", "stats-bar-fill");
          stack.style.height = (v / cap) * 100 + "%";
          fill.style.backgroundColor = palette[color];
          stack.append(el("span", "stats-bar-value", fmt(v)), fill);
          col.append(stack);
        }
      }
      cols.append(col);
      labels.append(el("span", "", d.company));
    }
    plot.append(grid, cols);
    shell.append(axis, plot, el("div"), labels);
    scroll.append(shell);
    fig.append(scroll);
    const legend = el("div", "stats-company-legend");
    for (const [label, color] of isRate
      ? [
          ["이수 완료", "blue"],
          ["미이수", "soft"]
        ]
      : [
          ["부적합", "navy"],
          ["재발방지", "light"]
        ]) {
      const sw = el("i", "stats-legend-swatch");
      sw.style.backgroundColor = palette[color];
      const item = el("span");
      item.append(sw, el("span", "", label));
      legend.append(item);
    }
    fig.append(legend);
    root.append(fig);
  }
  const companyOnly = data =>
    Array.isArray(data)
      ? data.filter(d => typeof d.company === "string" && d.company.trim() !== "" && d.company.trim() !== "한양이엔지")
      : [];
  function paintCompanies(s, e, prefix) {
    if (prefix === "safe") {
      const safe = companyOnly(s.companies),
        sr = $("safetyCompanyRows");
      sr.replaceChildren();
      if (!Array.isArray(s.companies)) sr.append(el("p", "hint", "업체별 집계 자료 없음"));
      else {
        companyChart("safetyCompanyRows", "업체별 부적합 및 재발방지 (건)", safe, false);
        table(
          "safetyCompanyRows",
          ["업체명", "부적합", "작업중지", "재발방지"],
          [
            ...safe.map(d => [d.company, fmt(d.nonconformity), fmt(d.work_stopped), fmt(d.recurrence)]),
            ["합계", ...["nonconformity", "work_stopped", "recurrence"].map(k => fmt(safe.reduce((n, d) => n + d[k], 0)))]
          ]
        );
        sr.append(
          el(
            "p",
            "hint",
            "한양이엔지 제외 · 업체 미지정 부적합 " +
              fmt(s.unassigned_nonconformity) +
              "건 / 재발방지 " +
              fmt(s.unassigned_recurrence) +
              "건 (업체별 합계 제외)"
          )
        );
      }
    } else if (prefix === "edu") {
      const edu = companyOnly(e.companies),
        er = $("eduCompanyRows");
      er.replaceChildren();
      if (!Array.isArray(e.companies)) er.append(el("p", "hint", "업체별 집계 자료 없음"));
      else {
        companyChart("eduCompanyRows", "업체별 필수 5종 이수율", edu, true);
        const total = edu.reduce((n, d) => n + d.total, 0),
          done = edu.reduce((n, d) => n + d.done, 0);
        table(
          "eduCompanyRows",
          ["업체명", "대상", "완료", "미완료", "이수율"],
          [
            ...edu.map(d => [d.company, fmt(d.total), fmt(d.done), fmt(d.total - d.done), pct(d.done, d.total)]),
            ["합계", fmt(total), fmt(done), fmt(total - done), pct(done, total)]
          ]
        );
        er.append(
          el("p", "hint", "한양이엔지 제외 · 현재 재직자 기준 · 업체 미지정 " + fmt(e.company_unassigned) + "명 (업체별 합계 제외)")
        );
      }
    }
  }
  function ensureCompanies(prefix) {
    if (!companyData || companyPainted.has(prefix)) return;
    paintCompanies(companyData.s, companyData.e, prefix);
    companyPainted.add(prefix);
  }
  function selectTab(prefix, company) {
    if (company) ensureCompanies(prefix);
    const safe = prefix === "safe";
    $(prefix + "All").setAttribute("aria-pressed", String(!company));
    $(prefix + "Company").setAttribute("aria-pressed", String(company));
    $(safe ? "safetyRows" : "fiveRows").hidden = company;
    $(safe ? "safetyCompanyRows" : "eduCompanyRows").hidden = !company;
    if (!safe) $("eduLayout").classList.toggle("stats-company-expanded", company);
  }

  function paint(v) {
    const s = v.safety || {},
      h = v.health || {},
      r = v.roster || {},
      e = v.education || {},
      p = v.performance || {};
    rows("safetyRows", [
      ["부적합 등록", s.nonconformity, "건"],
      ["작업중지", s.work_stopped, "건"],
      ["재발방지 자료", s.recurrence, "건"]
    ]);
    rows("healthRows", [
      ["보건관리대상 신규", h.new_workers, "명"],
      ["신규 관리 건수", h.new_cases, "건"],
      ["종결", h.closed_cases, "건"],
      ["현재 관리 중", h.active_cases, "건"],
      ["유소견자 관리", "연동 준비 중"]
    ]);
    rows("rosterRows", [
      ["해당 월 입사", r.entries, "명"],
      ["해당 월 재입사", r.rehired, "명"],
      ["해당 월 퇴사", r.resigned, "명"],
      ["현재 재직", r.active, "명"],
      ["현재 연명부 전체", r.total, "명"]
    ]);
    rows("performanceRows", []);
    table(
      "performanceRows",
      ["구분", "대상 인원", "발생 건수"],
      [
        ["사고", fmt(p.accident_workers) + "명", fmt(p.accident_cases) + "건"],
        ["패널티", fmt(p.penalty_workers) + "명", fmt(p.penalty_cases) + "건"],
        ["1OUT", fmt(p.out1_workers) + "명", fmt(p.out1_cases) + "건"],
        ["2OUT", fmt(p.out2_workers) + "명", fmt(p.out2_cases) + "건"]
      ]
    );
    rows("fiveRows", [
      ["재직 대상 (한양이엔지 제외)", e.five_scope?.target, "명"],
      ["필수 5종 완료", e.five_scope?.complete, "명"],
      ["미완료", e.five_scope?.incomplete, "명"],
      ["이수율", pct(e.five_scope?.complete, e.five_scope?.target)]
    ]);
    $("fiveRows").append(el("p", "hint", "업체 미지정 " + fmt(e.five_scope?.unassigned) + "명 포함 · 업체별 집계에서는 제외"));
    rows(
      "courseRows",
      courses.map(([k, l], i) => [l, i < 5 ? e.five_course_counts?.[k] : e.courses?.[k], "명"])
    );
    const n = e.regular_available ? e.regular_complete : null;
    rows("regularRows", [
      ["재직 대상", e.active, "명"],
      ["정기교육 이수", n, "명"],
      ["미이수", Number.isFinite(n) && Number.isFinite(e.active) ? e.active - n : null, "명"],
      ["이수율", pct(n, e.active)]
    ]);
    paintCharts(s, h, r, e, p, n);
    companyData = { s, e };
    for (const prefix of ["safe", "edu"]) if ($(prefix + "Company").getAttribute("aria-pressed") === "true") ensureCompanies(prefix);
    $("asOf").textContent = "조회 기준일 " + v.as_of + " · " + v.month;
    $("results").hidden = false;
  }
  async function load() {
    const m = $("month").value;
    if (!profile || !valid(m)) return;
    clear();
    const e = epoch,
      s = ++seq;
    msg("조회 중");
    try {
      const r = await window.SHESEC.statistics(m);
      if (e !== epoch || s !== seq || m !== $("month").value) return;
      paint(r);
      msg();
    } catch (err) {
      if (e === epoch && s === seq) {
        msg(err.message || "통계 조회 실패", true);
        if ([401, 403].includes(err.status)) void verify();
      }
    }
  }
  function setMonth(m) {
    if (!valid(m)) return;
    $("month").value = m;
    $("nextMonth").disabled = m >= nowMonth();
    void load();
  }
  function shift(n) {
    const [y, m] = $("month").value.split("-").map(Number),
      d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  }
  for (const p of ["safe", "edu"]) {
    $(p + "All").onclick = () => selectTab(p, false);
    $(p + "Company").onclick = () => selectTab(p, true);
  }
  $("query").onsubmit = e => {
    e.preventDefault();
    void load();
  };
  $("month").onchange = () => setMonth($("month").value);
  $("prevMonth").onclick = () => shift(-1);
  $("nextMonth").onclick = () => shift(1);
  $("thisMonth").onclick = () => setMonth(nowMonth());
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => {
    clear();
    void verify().then(ok => {
      if (ok) void load();
    });
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 권한 확인 중");
      void start();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && profile) void verify();
  });
  async function start() {
    if (await verify()) {
      $("month").max = nowMonth();
      setMonth(nowMonth());
    }
  }
  void start();
})();

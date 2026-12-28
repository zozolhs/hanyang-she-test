(() => {
  "use strict";
  const $ = id => document.getElementById(id),
    FN = "she-v24-theme";
  const Data = window.EHSThemeData,
    DAY = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금" },
    ORDER = Object.keys(DAY),
    KIND = { before: "점검 사진", after: "조치 사진" },
    MAX = { before: 8, after: 6 },
    TARGET = 54 * 1024;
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
  const kst = () =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const weekday = d => new Date(d + "T00:00:00Z").getUTCDay(),
    shift = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const mobile = () =>
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    matchMedia("(max-width:700px)").matches;
  let profile = null,
    epoch = 0,
    verification = null,
    busy = false,
    dirty = false,
    writable = false,
    formAdmin = false,
    rows = [],
    issues = [],
    stats = { checks: [], issues: [] },
    forms = [],
    loaded = false,
    current = null,
    issue = null,
    urls = new Map(),
    picked = new Set(),
    month = kst().slice(0, 7);
  const canWrite = () => ["accident", "penalty"].some(m => window.SHESEC?.canWrite(profile, m) === true);
  function msg(text = "", error = false) {
    $("message").textContent = text;
    $("message").className = "msg" + (error ? " error" : " success");
    $("message").hidden = !text;
  }
  function dropUrls() {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
  }
  function clearSheet() {
    current = issue = null;
    dirty = false;
    $("issueForm").replaceChildren();
    $("issuePanel").hidden = true;
    dropUrls();
    $("sheet").replaceChildren();
    $("sheet").hidden = true;
    $("empty").hidden = false;
    mark();
  }
  function lock(text) {
    epoch++;
    profile = null;
    busy = writable = formAdmin = loaded = false;
    rows = [];
    issues = [];
    stats = { checks: [], issues: [] };
    forms = [];
    clearSheet();
    for (const id of ["rows", "issueRows", "viewBoard", "linkPanel"]) $(id).replaceChildren();
    $("linkPanel").hidden = true;
    $("app").hidden = true;
    $("gateText").textContent = text;
    $("gate").hidden = false;
    msg("");
    window.SHEWorkspace?.clear();
  }
  function leave() {
    return !busy && (!dirty || confirm("입력 중인 내용을 저장하지 않고 이동하시겠습니까?"));
  }
  async function api(action, data = {}) {
    const n = epoch;
    return window.SHESEC.edge(FN, { json: { action, ...data }, isCurrent: () => n === epoch && !!profile, onDenied: () => void verify() });
  }
  async function file(action, id) {
    const n = epoch;
    return window.SHESEC.edge(FN, {
      json: { action, id },
      binary: "blob",
      isCurrent: () => n === epoch && !!profile,
      onDenied: () => void verify()
    });
  }
  async function send(fields) {
    const body = new FormData(),
      n = epoch;
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    return window.SHESEC.edge(FN, { body, isCurrent: () => n === epoch && !!profile, onDenied: () => void verify() });
  }
  function controls() {
    $("create").hidden = !writable;
    $("create").disabled = busy || !newest();
    $("month").disabled = $("refresh").disabled = busy;
    $("download").hidden = mobile();
    $("download").disabled = busy || !newest() || !(rows.length || issues.length);
    $("linkOpen").hidden = !formAdmin || mobile();
    $("linkOpen").disabled = busy;
    for (const n of $("linkPanel").querySelectorAll("button")) n.disabled = busy;
    if (!formAdmin) {
      $("linkPanel").hidden = true;
      $("linkPanel").replaceChildren();
      $("linkOpen").setAttribute("aria-expanded", "false");
    }
    $("importOpen").hidden = !writable;
    $("importOpen").disabled = busy;
    $("issueCreate").hidden = !writable;
    $("issueCreate").disabled = busy;
    for (const n of document.querySelectorAll(
      "#issueForm :is(button,input,select,textarea),#issueRows :is(button,input),.theme-tabs button"
    ))
      n.disabled = busy;
    $("formOpen").hidden = !formAdmin || mobile();
    $("formOpen").disabled = busy;
    $("formOpen").textContent = newest() ? "양식 추가 · 교체" : "양식 등록";
    for (const n of $("sheet").querySelectorAll("button,input,select,textarea")) n.disabled = busy || n.dataset.fixed === "1";
    for (const b of $("rows").querySelectorAll("button,input")) b.disabled = busy;
    picks();
  }
  // Rows ticked for deletion, in both lists. Only shown to accounts that may delete (the server checks again).
  const LISTS = [
    ["rows", "pickChecks", "dropChecks", () => rows],
    ["issueRows", "pickIssues", "dropIssues", () => issues]
  ];
  // 관리번호 정렬: 0 = 서버가 준 점검일 순서, 1 = 오름차순, -1 = 내림차순. 대시보드와 PPTX의 순서는 바꾸지 않습니다.
  const order = { rows: 0, issueRows: 0 };
  const sorted = (list, k) =>
    order[k] ? [...list].sort((a, b) => order[k] * String(a.no).localeCompare(String(b.no), "ko", { numeric: true })) : list;
  function arrows() {
    for (const b of document.querySelectorAll("button[data-sort]")) {
      const way = order[b.dataset.sort];
      b.textContent = "관리번호 " + (way > 0 ? "▲" : way < 0 ? "▼" : "↕");
      b.setAttribute("aria-label", "관리번호 정렬, 현재 " + (way > 0 ? "오름차순" : way < 0 ? "내림차순" : "점검일순"));
      b.closest("th")?.setAttribute("aria-sort", way > 0 ? "ascending" : way < 0 ? "descending" : "none");
    }
  }
  function picks() {
    for (const [root, all, drop, list] of LISTS) {
      const n = list().filter(x => picked.has(x.id)).length,
        a = $(all),
        d = $(drop);
      a.hidden = d.hidden = !writable;
      a.disabled = busy || !list().length;
      a.checked = n > 0 && n === list().length;
      a.indeterminate = n > 0 && n < list().length;
      d.disabled = busy || !n;
      d.textContent = "선택 삭제" + (n ? " (" + n + ")" : "");
      for (const c of $(root).querySelectorAll("input[data-pick]")) c.checked = picked.has(c.dataset.pick);
    }
  }
  function pick(s, link) {
    if (!writable) return link;
    const w = el("span", undefined, "theme-pick"),
      c = el("input");
    c.type = "checkbox";
    c.dataset.pick = s.id;
    c.setAttribute("aria-label", s.no + " 선택");
    c.onchange = () => {
      if (c.checked) picked.add(s.id);
      else picked.delete(s.id);
      picks();
    };
    w.append(c, link);
    return w;
  }
  function removePicked(isCheck) {
    const mine = (isCheck ? rows : issues).filter(x => picked.has(x.id));
    if (!writable || !mine.length || !leave()) return;
    // A finding written for a deleted check goes with it, otherwise it would point at nothing.
    const nos = new Set(mine.map(x => x.no)),
      tied = isCheck ? issues.filter(i => Data.linked(i.remark).some(n => nos.has(n))) : [],
      shots = isCheck ? mine.reduce((n, x) => n + x.photos.length, 0) : 0;
    if (
      !confirm(
        (isCheck ? "실적 " : "불합리 ") +
          mine.length +
          "건을 삭제하시겠습니까?\n" +
          mine
            .slice(0, 8)
            .map(x => x.no)
            .join("\n") +
          (mine.length > 8 ? "\n외 " + (mine.length - 8) + "건" : "") +
          (tied.length ? "\n\n연결된 불합리 " + tied.length + "건도 함께 삭제됩니다." : "") +
          (shots ? "\n등록된 사진 " + shots + "장도 화면에서 사라집니다." : "") +
          "\n\n구글시트의 행은 지워지지 않지만, 자동 연동으로 다시 들어오지는 않습니다."
      )
    )
      return;
    void run("삭제 중", async () => {
      const jobs = [...tied.map(x => ["issue_delete", x]), ...mine.map(x => [isCheck ? "delete" : "issue_delete", x])],
        bad = [],
        n = epoch;
      clearSheet();
      for (const [i, [action, x]] of jobs.entries()) {
        if (n !== epoch) return;
        msg("삭제 중 " + (i + 1) + "/" + jobs.length);
        try {
          await api(action, { id: x.id, revision: x.revision });
        } catch (e) {
          bad.push(x.no + ": " + (e?.message || "삭제 실패"));
        }
      }
      picked.clear();
      await load();
      msg(
        bad.length
          ? jobs.length - bad.length + "건 삭제, " + bad.length + "건은 삭제하지 못했습니다.\n" + bad.slice(0, 8).join("\n")
          : "삭제 완료 (" +
              (isCheck
                ? "실적 " + mine.length + "건" + (tied.length ? ", 불합리 " + tied.length + "건" : "")
                : "불합리 " + mine.length + "건") +
              ")",
        bad.length > 0
      );
    });
  }
  async function run(text, fn) {
    if (busy || !profile) return false;
    const n = epoch;
    busy = true;
    controls();
    msg(text);
    try {
      await fn();
      return n === epoch;
    } catch (e) {
      if (n === epoch) msg(e?.message || "작업 실패", true);
      return false;
    } finally {
      if (n === epoch) {
        busy = false;
        controls();
      }
    }
  }
  const newest = () => forms.find(f => f.forms.mon) || null,
    weekly = () => Data.weekly(forms),
    known = () => ({ ...(newest() || {}), weekly: weekly() }),
    formOf = s => forms.find(f => f.id === s.form_id)?.forms?.[s.theme] || null;
  const sum = (s, k) => s.items.reduce((n, x) => n + (Number(x[k]) || 0), 0),
    photos = (s, k) => s.photos.filter(p => p.kind === k).length;
  const strip = t => String(t || "").replace(/^\(\s*|\s*\)$/g, "");
  function mark() {
    for (const tr of $("rows").querySelectorAll("tr[data-id]")) tr.classList.toggle("theme-on", tr.dataset.id === current?.id);
  }
  function renderList() {
    const root = $("rows");
    root.replaceChildren();
    for (const s of sorted(rows, "rows")) {
      const tr = el("tr");
      tr.dataset.id = s.id;
      const add = (label, v, cls) => {
        const td = el("td", typeof v === "string" ? v : undefined, cls);
        td.dataset.label = label;
        if (typeof v !== "string") td.append(v);
        tr.append(td);
      };
      const link = btn(
        EHSThemePptx.period(s.check_from, s.check_to) + " (" + Data.DOW[Data.weekday(s.check_from)] + ")",
        () => {
          if (current?.id !== s.id && leave()) {
            msg("");
            openSheet(s);
            $("sheetPanel").scrollIntoView({ block: "nearest", behavior: "instant" });
          }
        },
        "theme-link"
      );
      add("점검일", pick(s, link));
      add("관리번호", s.no);
      add("테마", (s.kind === "주간" ? "[주간] " : "") + (s.theme_name || strip(formOf(s)?.title)));
      add("공종", s.trade || "-");
      add("점검자", s.inspector || "-");
      add("점검구간", s.zone || "-");
      add("점검수", String(s.teams ?? "-"));
      add("양호", String(s.good ?? "-"));
      add("불량", String(s.bad ?? "-"), s.bad ? "theme-bad" : "");
      add("사진", photos(s, "before") + " / " + photos(s, "after"));
      root.append(tr);
    }
    if (!rows.length) {
      const tr = el("tr"),
        td = el(
          "td",
          newest()
            ? "이 달에 등록된 실적이 없습니다."
            : formAdmin
              ? "먼저 '양식 등록'으로 월~금 PPTX 양식을 올려 주세요."
              : "등록된 양식이 없습니다. 최고관리자에게 양식 등록을 요청하세요.",
          "empty"
        );
      td.colSpan = 10;
      tr.append(td);
      root.append(tr);
    }
    {
      const live = new Set([...rows, ...issues].map(x => x.id));
      for (const id of picked) if (!live.has(id)) picked.delete(id);
    }
    $("count").textContent = rows.length + "건";
    mark();
    renderIssues();
    picks();
    renderBoard();
  }
  function renderIssues() {
    const root = $("issueRows");
    root.replaceChildren();
    for (const s of sorted(issues, "issueRows")) {
      const tr = el("tr");
      tr.classList.toggle("theme-on", issue?.id === s.id);
      const add = (label, v, cls) => {
        const td = el("td", typeof v === "string" ? v : undefined, cls);
        td.dataset.label = label;
        if (typeof v !== "string") td.append(v);
        tr.append(td);
      };
      add(
        "일시",
        pick(
          s,
          btn(
            EHSThemePptx.period(s.issue_date, s.issue_date),
            () => {
              if (issue?.id !== s.id && leave()) {
                msg("");
                openIssue(s);
              }
            },
            "theme-link"
          )
        )
      );
      add("관리번호", s.no);
      add("테마", s.theme_name || "-");
      add("공종", s.trade || "-");
      add("위치", s.place || "-");
      add("적발자", [s.finder, s.org && "(" + s.org + ")"].filter(Boolean).join(" ") || "-");
      add("불량팀", s.bad_team || "-");
      add("내용", s.content);
      add("조치사항", s.measure || "-");
      add("조치상태", s.status, s.status === "종결" ? "" : "theme-bad");
      add("조치담당자", s.manager || "-");
      root.append(tr);
    }
    if (!issues.length) {
      const tr = el("tr"),
        td = el("td", "이 달에 등록된 불합리가 없습니다.", "empty");
      td.colSpan = 11;
      tr.append(td);
      root.append(tr);
    }
    $("issueCount").textContent = issues.length + "건";
  }
  const figures = () => Data.report(month, rows, issues, stats, known());
  function renderBoard() {
    const root = $("viewBoard"),
      r = figures();
    root.replaceChildren(el("h2", month.replace("-", "년 ") + "월 대시보드"));
    const kpi = el("div", undefined, "theme-kpi");
    for (const [k, v] of [
      ["점검횟수", r.total.n],
      ["점검팀", r.total.teams],
      ["불량팀", r.total.bad],
      ["불량률", r.total.rate || "-"],
      ["누적 점검팀", r.total.allTeams],
      ["누적 불량팀", r.total.allBad],
      ["미종결 (접수+조치중)", r.open],
      ["누적 종결률", r.closed || "-"]
    ]) {
      const c = el("div");
      c.append(el("span", k), el("strong", v));
      kpi.append(c);
    }
    root.append(kpi);
    const grid = el("div", undefined, "theme-board"),
      table = (title, heads, list, foot) => {
        const box = el("section"),
          t = el("table"),
          h = el("tr"),
          b = el("tbody"),
          head = el("thead");
        for (const x of heads) h.append(el("th", x));
        head.append(h);
        for (const line of [...list, ...(foot ? [foot] : [])]) {
          const tr = el("tr");
          line.forEach((v, i) => {
            const td = el("td", v === "" ? "-" : v);
            td.dataset.label = heads[i];
            tr.append(td);
          });
          if (line === foot) tr.className = "theme-sum";
          b.append(tr);
        }
        t.append(head, b);
        const w = el("div", undefined, "tablewrap");
        w.append(t);
        box.append(el("h3", title), w);
        grid.append(box);
      };
    const cols = ["점검횟수", "점검팀", "불량팀", "불량률", "누적 점검팀", "누적 불량팀"],
      cells = x => [x.n, x.teams, x.bad, x.rate, x.allTeams, x.allBad],
      four = x => [x.n, x.teams, x.bad, x.rate];
    table(
      "테마별 점검 현황",
      ["테마명", ...cols],
      r.themes.map(x => ["[" + x.kind + "] " + x.name, ...cells(x)]),
      ["합계", ...cells(r.total)]
    );
    table(
      "공종별 현황",
      ["공종", ...cols],
      r.trades.map(x => [x.name, ...cells(x)]),
      ["합계", ...cells(r.total)]
    );
    table(
      "주차별 현황",
      ["주차", ...cols.slice(0, 4)],
      r.weeks.map(x => [x.name, ...four(x)]),
      ["합계", ...four(r.total)]
    );
    table(
      "불합리 조치상태 현황",
      ["조치상태", "선택월 건수", "누적 건수"],
      r.statuses.map(x => [x.name, x.n, x.all]),
      ["합계", r.statuses.reduce((n, x) => n + x.n, 0), r.statuses.reduce((n, x) => n + x.all, 0)]
    );
    table(
      "월별 추이 (" + month.slice(0, 4) + "년)",
      ["월", ...cols.slice(0, 4)],
      r.months.map(x => [x.name, ...four(x)]),
      ["합계", ...four(r.year)]
    );
    root.append(grid);
  }
  function showView(id) {
    for (const b of document.querySelectorAll(".theme-tabs button")) {
      const on = b.dataset.view === id;
      b.setAttribute("aria-selected", String(on));
      $(b.dataset.view).hidden = !on;
    }
    $("create").classList.toggle("theme-off", id !== "viewChecks");
  }
  const ISSUE = [
    ["issue_date", "일시", "date"],
    ["theme_name", "테마명", "text", 100],
    ["trade", "공종", "text", 60],
    ["place", "위치", "text", 200],
    ["finder", "적발자", "text", 60],
    ["org", "적발소속", "text", 60],
    ["bad_team", "불량팀 (여러 팀이면 쉼표)", "text", 200],
    ["content", "내용", "area", 1000],
    ["measure", "조치사항", "area", 1000],
    ["status", "조치상태", "pick"],
    ["manager", "조치담당자", "text", 60],
    ["remark", "비고 (실적 관리번호)", "text", 1000]
  ];
  function openIssue(source) {
    clearSheet();
    issue = structuredClone(source);
    dirty = false;
    const form = $("issueForm"),
      box = el("div", undefined, "fields");
    form.replaceChildren(el("h2", issue.id ? "불합리 " + issue.no : "새 불합리"), box);
    for (const [k, label, type, max] of ISSUE) {
      const w = el("label", undefined, "field"),
        i = el(type === "area" ? "textarea" : type === "pick" ? "select" : "input");
      w.append(el("span", label), i);
      if (type === "pick") for (const x of Data.STATUS) i.add(new Option(x, x));
      else if (type === "area") i.rows = 2;
      else i.type = type;
      if (max) i.maxLength = max;
      if (type === "date") i.max = kst();
      i.value = issue[k] || "";
      i.id = "issue_" + k;
      if (!writable) {
        if (type === "pick" || type === "date") i.dataset.fixed = "1";
        i.readOnly = true;
      }
      i.addEventListener("input", () => {
        issue[k] = i.value;
        dirty = true;
      });
      box.append(w);
    }
    const bar = el("div", undefined, "actions theme-actions");
    if (writable && issue.id)
      bar.append(
        btn(
          "삭제",
          () => {
            if (!confirm("불합리 " + issue.no + "을(를) 삭제하시겠습니까?")) return;
            void run("삭제 중", async () => {
              await api("issue_delete", { id: issue.id, revision: issue.revision });
              clearSheet();
              await load();
              msg("삭제 완료");
            });
          },
          "perf-danger"
        )
      );
    bar.append(
      btn("닫기", () => {
        if (leave()) {
          msg("");
          clearSheet();
          renderIssues();
        }
      })
    );
    if (writable) bar.append(btn("저장", () => void run("저장 중", saveIssue), "primary"));
    form.append(bar);
    $("issuePanel").hidden = false;
    renderIssues();
    controls();
    $("issuePanel").scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  async function saveIssue() {
    const s = issue;
    if (!s.issue_date) throw Error("일시를 입력하세요.");
    if (!s.content.trim()) {
      $("issue_content").focus();
      throw Error("내용을 입력하세요.");
    }
    const body = { kind: s.kind };
    for (const [k] of ISSUE)
      body[k] = String(s[k] || "")
        .replace(/\s+/g, " ")
        .trim();
    let r = await api("issue_save", s.id ? { ...body, id: s.id, revision: s.revision } : { ...body, request_id: s.request_id });
    if (r.repeated) r = await api("issue_save", { ...body, id: r.id, revision: r.revision });
    dirty = false;
    if (!s.issue_date.startsWith(month)) {
      month = s.issue_date.slice(0, 7);
      $("month").value = month;
    }
    clearSheet();
    await load();
    const saved = issues.find(x => x.id === r.id);
    if (saved) openIssue(saved);
    msg("저장 완료");
  }
  const stamp = t =>
    new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(t));
  // The key is shown once, right after it is made; the server keeps only its hash.
  function renderLink(link, key) {
    const root = $("linkPanel"),
      bar = el("div", undefined, "actions");
    root.replaceChildren(el("h2", "구글시트 자동 연동"));
    if (key) {
      const box = el("input");
      box.type = "text";
      box.readOnly = true;
      box.value = key;
      box.id = "linkKey";
      box.setAttribute("aria-label", "연동 키");
      const w = el("div", undefined, "theme-key");
      w.append(
        box,
        btn("복사", () => {
          box.select();
          navigator.clipboard?.writeText(key).then(
            () => msg("키를 복사했습니다."),
            () => msg("키를 선택했습니다. Ctrl+C로 복사하세요.")
          );
        })
      );
      root.append(
        el("p", "이 키는 지금 한 번만 보입니다. 구글시트의 'EHS 연동 > 자동 연동 시작'에 붙여 넣으세요. 다른 사람에게 보내지 마세요."),
        w
      );
    } else if (link) {
      const x = link.last_result,
        t = v => "추가 " + v.added + " · 변경 " + v.changed + " · 그대로 " + v.same;
      root.append(
        el("p", "연동 중입니다. 키 생성: " + stamp(link.created_at)),
        el(
          "p",
          link.last_at
            ? "마지막 수신: " + stamp(link.last_at) + (x ? " — 실적 (" + t(x.checks) + "), 불합리 (" + t(x.issues) + ")" : "")
            : "아직 시트에서 받은 내용이 없습니다."
        )
      );
      if (x?.problems?.length) {
        const ul = el("ul");
        for (const p of x.problems) ul.append(el("li", p));
        root.append(el("p", "받지 않은 행 (시트에서 고치면 다음 전송 때 들어옵니다)", "theme-bad"), ul);
      }
    } else
      root.append(
        el(
          "p",
          "구글시트의 실적 · 불합리 내용을 1시간마다 받습니다. 키를 만들어 시트에 넣으면 시작됩니다. 키로는 테마점검 자료를 넣는 것만 할 수 있습니다."
        )
      );
    root.append(
      el(
        "p",
        "시트에서 온 자료는 시트 값이 우선합니다. 사진과 화면에서 고친 점검표 항목은 유지되고, 화면에서 삭제한 자료는 다시 들어오지 않습니다.",
        "hint"
      )
    );
    bar.append(
      btn(
        link || key ? "새 키로 바꾸기" : "키 만들기",
        () => {
          if ((link || key) && !confirm("새 키를 만들면 지금 키는 바로 중지됩니다. 계속하시겠습니까?")) return;
          void run("키 만드는 중", async () => {
            const r = await api("link_create", {});
            renderLink(r.link, r.key);
            msg("");
          });
        },
        link || key ? "" : "primary"
      )
    );
    if (link || key)
      bar.append(
        btn(
          "연동 중지",
          () => {
            if (!confirm("시트에서 더 이상 받지 않습니다. 이미 받은 자료는 유지됩니다. 중지하시겠습니까?")) return;
            void run("중지 중", async () => {
              const r = await api("link_revoke", {});
              renderLink(r.link);
              msg("연동을 중지했습니다.");
            });
          },
          "perf-danger"
        )
      );
    bar.append(btn("닫기", () => toggleLink(false)));
    root.append(bar);
  }
  function toggleLink(on) {
    $("linkPanel").hidden = !on;
    $("linkOpen").setAttribute("aria-expanded", String(on));
    if (!on) {
      $("linkPanel").replaceChildren();
      return;
    }
    void run("조회 중", async () => {
      renderLink((await api("link_status", {})).link);
      msg("");
    });
  }
  function importSheets(f) {
    if (!f || !writable || !leave()) return;
    void run("시트 읽는 중", async () => {
      if (f.size > 15 * 1048576) throw Error("엑셀 파일은 15MB 이하여야 합니다.");
      const [XLSX, data] = await Promise.all([window.EHSLibs.ensure("xlsx"), f.arrayBuffer()]),
        form = newest(),
        d = Data.readSheets(XLSX, data, known(), kst());
      const days = [...d.checks.map(x => x.check_from), ...d.issues.map(x => x.issue_date)].sort();
      if (
        !confirm(
          "실적 " +
            d.checks.length +
            "건, 불합리 " +
            d.issues.length +
            "건을 가져옵니다. (" +
            EHSThemePptx.period(days[0], days.at(-1)) +
            ")\n" +
            (d.skipped ? "예시 " + d.skipped + "건은 제외합니다.\n" : "") +
            (form ? "" : "\n아직 월~금 양식이 없어 요일별 점검표는 만들어지지 않습니다. 양식을 먼저 등록하는 것을 권합니다.\n") +
            "\n같은 관리번호는 시트 값으로 바뀌고, 사진과 화면에서 고친 점검표 항목은 유지됩니다."
        )
      ) {
        msg("");
        return;
      }
      const r = await api("import", { checks: d.checks, issues: d.issues }),
        last = days.at(-1).slice(0, 7);
      clearSheet();
      month = last;
      $("month").value = last;
      await load();
      const t = x => "추가 " + x.added + " · 변경 " + x.changed + " · 그대로 " + x.same;
      msg(
        "가져오기 완료 — 실적 (" +
          t(r.checks) +
          "), 불합리 (" +
          t(r.issues) +
          ")" +
          (d.missed ? " · 점검표의 어느 항목인지 정하지 못한 불합리 " + d.missed + "건은 불합리 목록에만 있습니다." : "")
      );
    });
  }
  async function load(keep) {
    const n = epoch,
      want = month,
      r = await api("list", { month: want });
    if (n !== epoch || want !== month) return;
    rows = r.rows || [];
    issues = r.issues || [];
    stats = r.stats || { checks: [], issues: [] };
    forms = r.forms || [];
    writable = r.writable === true && canWrite();
    formAdmin = r.form_admin === true;
    loaded = true;
    renderList();
    if (keep) {
      const s = rows.find(x => x.id === keep);
      if (s) openSheet(s);
      else clearSheet();
    }
  }
  const reload = (text = "조회 중") =>
    run(text, async () => {
      await load(current?.id);
      msg("");
    });
  function draftFor(date) {
    let d = date;
    while ([0, 6].includes(weekday(d))) d = shift(d, -1);
    const theme = ORDER[weekday(d) - 1],
      form = newest();
    return {
      id: null,
      request_id: crypto.randomUUID(),
      form_id: form.id,
      theme,
      check_from: d,
      check_to: d,
      kind: "일일",
      theme_name: Data.shortName(form.forms[theme].title),
      trade: "",
      zone: "",
      team: "",
      inspector: "",
      teams: null,
      good: null,
      bad: null,
      summary: "",
      remark: "",
      items: blank(form.forms[theme]),
      photos: [],
      revision: 0
    };
  }
  const blank = form => form.items.map(() => ({ t: null, g: null, b: null, n: "" }));
  function create() {
    if (!writable || !newest() || !leave()) return;
    msg("");
    const today = kst(),
      last = shift(month + "-01", 31).slice(0, 8) + "01";
    openSheet(draftFor(today.startsWith(month) ? today : shift(last, -1) < today ? shift(last, -1) : today));
    $("sheetPanel").scrollIntoView({ block: "start", behavior: "instant" });
  }
  function openSheet(source) {
    clearSheet();
    current = structuredClone(source);
    dirty = false;
    $("empty").hidden = true;
    $("sheet").hidden = false;
    renderSheet();
    mark();
    controls();
  }
  function touch() {
    dirty = true;
    $("sheetState").textContent = "저장 전";
  }
  function field(label, input, cls) {
    const w = el("label", undefined, "theme-field" + (cls ? " " + cls : ""));
    w.append(el("span", label), input);
    return w;
  }
  function renderSheet() {
    const s = current,
      form = formOf(s),
      root = $("sheet"),
      edit = writable;
    root.replaceChildren();
    const paper = el("div", undefined, "theme-paper"),
      head = el("div", undefined, "theme-head");
    head.append(
      el(
        "strong",
        form
          ? s.kind === "주간"
            ? "주간테마점검 체크시트"
            : "(" + DAY[s.theme] + "요일)  일일테마점검 체크시트"
          : (s.kind === "주간" ? "주간" : "일일") + " 테마점검"
      )
    );
    const state = el("span", s.id ? s.no + " · 저장됨" : "새 점검표", "hint");
    state.id = "sheetState";
    head.append(state);
    paper.append(head);
    if (form?.basis) paper.append(el("p", form.basis, "theme-basis"));
    paper.append(el("div", form?.title || s.theme_name, "theme-title"));
    const info = el("div", undefined, "theme-info"),
      input = (type, value, change) => {
        const i = el("input");
        i.type = type;
        i.value = value;
        i.readOnly = !edit;
        if (type === "date") {
          if (!edit) i.dataset.fixed = "1";
        }
        i.addEventListener("input", () => {
          change(i.value);
          touch();
        });
        return i;
      };
    if (form)
      info.append(field("현장명", Object.assign(el("output", form.site || "—"))), field("현장소장", el("output", form.manager || "—")));
    const from = input("date", s.check_from, v => {
      const same = s.check_to === s.check_from || s.check_to < v;
      s.check_from = v;
      if (same && v) {
        s.check_to = v;
        to.value = v;
      }
      if (!s.id && s.kind !== "주간" && v && ![0, 6].includes(weekday(v))) setTheme(ORDER[weekday(v) - 1], true);
    });
    from.max = kst();
    const to = input("date", s.check_to, v => {
      s.check_to = v;
    });
    from.setAttribute("aria-label", "점검기간 시작");
    to.setAttribute("aria-label", "점검기간 끝");
    const range = el("span", undefined, "theme-range");
    range.append(from, el("span", "~"), to);
    const wrap = el("div", undefined, "theme-field theme-period theme-half");
    wrap.append(el("span", "점검기간"), range);
    info.append(wrap);
    // 점검팀 is no longer asked or shown (same people as 점검자, 2026-12-24); a saved value is sent back unchanged.
    const trade = input("text", s.trade || "", v => {
      s.trade = v;
    });
    trade.maxLength = 60;
    trade.id = "trade";
    info.append(field("공종", trade, "theme-half"));
    const who = input("text", s.inspector, v => {
      s.inspector = v;
    });
    who.maxLength = 60;
    who.id = "inspector";
    info.append(field("점검자", who, "theme-half"));
    const zone = input("text", s.zone || "", v => {
      s.zone = v;
    });
    zone.maxLength = 200;
    zone.id = "zone";
    info.append(field("점검구간", zone));
    for (const [k, label] of [
      ["teams", "점검수(팀)"],
      ["good", "양호(팀)"],
      ["bad", "불량(팀)"]
    ]) {
      const n = input("text", s[k] ?? "", () => {});
      n.inputMode = "numeric";
      n.maxLength = 4;
      n.id = "n_" + k;
      n.addEventListener("input", () => {
        const x = n.value.replace(/\D/g, "");
        if (x !== n.value) n.value = x;
        s[k] = x === "" ? null : Number(x);
      });
      info.append(field(label, n, k === "teams" ? "" : "theme-pair"));
    }
    // The sheet's 불합리 요약 is kept as it is but not shown: the form has no such box, the text is in its item rows.
    for (const [k, label] of [["remark", "비고"]]) {
      const n = input("text", s[k] || "", v => {
        s[k] = v;
      });
      n.maxLength = 1000;
      n.id = k;
      info.append(field(label, n, "theme-full"));
    }
    if (!s.id) {
      const pick = el("select");
      pick.id = "themePick";
      const now = () => (s.kind === "주간" ? s.form_id + ":" + s.theme : s.theme);
      for (const k of ORDER) pick.add(new Option(DAY[k] + "요일 양식", k));
      for (const w of weekly()) pick.add(new Option("주간 · " + Data.shortName(w.form.title), w.id + ":" + w.theme));
      pick.value = now();
      pick.onchange = () => {
        const [a, b] = pick.value.split(":");
        if (!setTheme(b || a, false, b ? a : newest().id)) pick.value = now();
      };
      info.append(field("양식 선택", pick, "theme-full"));
    }
    paper.append(info);
    const grid = el("div", undefined, "theme-grid");
    if (form)
      for (const t of ["No.", "점검 내용", "점검수", "양호", "불량", "불량팀", "불합리 내용 및 조치 결과"])
        grid.append(el("div", t, "theme-th"));
    // A row left empty on a counted sheet is 해당없음: a diagonal line in the count cells and gray in the others, gone once something is typed there.
    const na = EHSThemePptx.naRows(s.items);
    form?.items.forEach((it, i) => {
      const v = s.items[i],
        first = !!it.no,
        row = [],
        typed = () => row.forEach(c => (c.classList.remove("theme-na"), c.removeAttribute("title"))),
        cell = (node, cls) => {
          node.classList.add("theme-td", ...cls.split(" "));
          if (first) node.classList.add("theme-first");
          grid.append(node);
          return node;
        };
      cell(el("div", it.no), "theme-no");
      cell(el("div", (it.sub ? "- " : "") + it.text), it.sub ? "theme-text theme-sub" : "theme-text");
      for (const [k, label] of [
        ["t", "점검수"],
        ["g", "양호"],
        ["b", "불량"]
      ]) {
        const c = el("label"),
          n = el("input");
        c.dataset.label = label;
        n.type = "text";
        n.inputMode = "numeric";
        n.maxLength = 4;
        n.value = v[k] ?? "";
        n.readOnly = !edit;
        n.setAttribute("aria-label", i + 1 + "행 " + label);
        n.dataset.cell = i + k;
        n.addEventListener("input", () => {
          const x = n.value.replace(/\D/g, "");
          if (x !== n.value) n.value = x;
          v[k] = x === "" ? null : Number(x);
          typed();
          touch();
        });
        c.append(n);
        row.push(cell(c, "theme-num"));
      }
      for (const [k, label, cls] of [
        ["w", "불량팀", "theme-note theme-crew"],
        ["n", "불합리 내용 및 조치 결과", "theme-note"]
      ]) {
        const c = el("label"),
          n = el("textarea");
        c.dataset.label = label;
        n.rows = 1;
        n.maxLength = 200;
        n.value = v[k] || "";
        n.readOnly = !edit;
        n.setAttribute("aria-label", i + 1 + "행 " + label);
        const grow = () => {
          n.style.height = "auto";
          n.style.height = n.scrollHeight + "px";
        };
        n.addEventListener("input", () => {
          v[k] = n.value;
          typed();
          touch();
          grow();
        });
        if (v[k]) requestAnimationFrame(grow);
        c.append(n);
        row.push(cell(c, cls));
      }
      if (na[i])
        for (const c of row) {
          c.classList.add("theme-na");
          c.title = "해당없음";
        }
    });
    if (form) paper.append(grid);
    const pics = el("div", undefined, "theme-photos");
    for (const kind of ["before", "after"]) pics.append(photoBox(kind));
    paper.append(pics);
    root.append(paper);
    if (edit) {
      const bar = el("div", undefined, "actions theme-actions");
      if (s.id) bar.append(btn("삭제", remove, "perf-danger"));
      bar.append(
        btn("닫기", () => {
          if (leave()) {
            msg("");
            clearSheet();
          }
        }),
        btn(
          "저장",
          () =>
            void run("저장 중", async () => {
              await save();
              msg("저장 완료");
            }),
          "primary"
        )
      );
      root.append(bar);
    }
  }
  function setTheme(theme, quiet = false, id = newest().id) {
    const s = current;
    if (theme === s.theme && id === s.form_id) return true;
    const used = s.items.some(x => x.t !== null || x.g !== null || x.b !== null || x.n || x.w);
    if (used) {
      if (quiet) return false;
      if (!confirm("양식을 바꾸면 입력한 점검 결과가 지워집니다. 바꾸시겠습니까?")) return false;
    }
    s.theme = theme;
    s.form_id = id;
    s.kind = /^w/.test(theme) ? "주간" : "일일";
    s.theme_name = Data.shortName(formOf(s).title);
    s.items = blank(formOf(s));
    renderSheet();
    touch();
    controls();
    return true;
  }
  function photoBox(kind) {
    const s = current,
      box = el("section", undefined, "theme-photo"),
      list = el("div", undefined, "theme-shots"),
      mine = s.photos.filter(p => p.kind === kind);
    box.append(el("h3", KIND[kind]));
    box.dataset.kind = kind;
    // Same-size tiles; the picker takes the free tile of the last row, or a slim bar below full rows.
    list.dataset.count = mine.length;
    for (const p of mine) {
      const fig = el("figure"),
        img = el("img");
      img.alt = KIND[kind];
      img.width = p.width;
      img.height = p.height;
      const open = el("button", undefined, "theme-open");
      open.type = "button";
      open.setAttribute("aria-label", KIND[kind] + " 크게 보기");
      open.onclick = () => img.src && enlarge(img);
      open.append(img);
      fig.append(open);
      if (writable)
        fig.append(
          btn("삭제", () => {
            if (confirm("이 사진을 삭제하시겠습니까?"))
              void run("사진 삭제 중", async () => {
                await api("photo_delete", { id: p.id });
                await afterPhoto();
                msg("사진 삭제 완료");
              });
          })
        );
      list.append(fig);
      void show(p, img);
    }
    if (writable && mine.length < MAX[kind]) {
      const pick = el("label", undefined, "theme-drop"),
        input = el("input");
      input.type = "file";
      input.accept = "image/*";
      input.multiple = true;
      input.setAttribute("aria-label", KIND[kind] + " 추가");
      input.onchange = () => {
        const files = [...input.files];
        input.value = "";
        void addPhotos(kind, files);
      };
      pick.append(input, el("span", "사진을 끌어다 놓거나 눌러서 선택 (" + mine.length + "/" + MAX[kind] + ")"));
      list.append(pick);
      box.addEventListener("dragover", e => {
        e.preventDefault();
        box.classList.add("theme-over");
      });
      box.addEventListener("dragleave", () => box.classList.remove("theme-over"));
      box.addEventListener("drop", e => {
        e.preventDefault();
        box.classList.remove("theme-over");
        void addPhotos(kind, [...e.dataTransfer.files]);
      });
    } else if (!mine.length) list.append(el("p", "등록된 사진이 없습니다.", "hint"));
    box.append(list);
    return box;
  }
  /** The whole photo, since the tiles hide what does not fit. */
  function enlarge(img) {
    const d = el("dialog", undefined, "theme-zoom"),
      big = el("img");
    big.src = img.src;
    big.alt = img.alt;
    d.append(big, btn("닫기", () => d.close()));
    d.onclick = () => d.close();
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
  }
  async function show(p, img) {
    const owner = current;
    try {
      let u = urls.get(p.id);
      if (!u) {
        const blob = await file("photo_view", p.id);
        if (owner !== current) return;
        u = URL.createObjectURL(blob);
        urls.set(p.id, u);
      }
      img.src = u;
    } catch {
      if (owner === current) img.alt = "사진을 불러오지 못했습니다.";
    }
  }
  // 1280px JPEG first, then lower quality and size until about 50KB; only a very busy photo stays larger.
  async function compress(source) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
    } catch {
      throw Error(source.name + ": 열 수 없는 사진 형식입니다. JPG 또는 PNG로 바꿔 주세요.");
    }
    try {
      const canvas = document.createElement("canvas"),
        ctx = canvas.getContext("2d", { alpha: false });
      let best = null,
        from = bitmap;
      for (const [side, quality] of [
        [1280, 0.6],
        [1120, 0.56],
        [1024, 0.54],
        [1024, 0.46],
        [900, 0.46],
        [800, 0.44],
        [720, 0.4],
        [640, 0.36]
      ]) {
        // Far too large so far: the steps close to the last one cannot be enough.
        if (best && best.blob.size > 2.2 * TARGET && side > 900 - (best.blob.size > 4 * TARGET ? 180 : 0)) continue;
        const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * k));
        canvas.height = Math.max(1, Math.round(bitmap.height * k));
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(from, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", quality));
        if (!blob) throw Error("사진을 압축하지 못했습니다.");
        best = { blob, width: canvas.width, height: canvas.height };
        if (blob.size <= TARGET) break;
        // A phone photo is shrunk from its full size once; the smaller tries start from that copy.
        if (from === bitmap) {
          from = document.createElement("canvas");
          from.width = canvas.width;
          from.height = canvas.height;
          from.getContext("2d", { alpha: false }).drawImage(canvas, 0, 0);
        }
      }
      canvas.width = canvas.height = 1;
      if (from !== bitmap) from.width = from.height = 1;
      return best;
    } finally {
      bitmap.close();
    }
  }
  async function afterPhoto() {
    const id = current.id,
      r = await api("list", { month });
    rows = r.rows || [];
    issues = r.issues || [];
    stats = r.stats || stats;
    forms = r.forms || [];
    const s = rows.find(x => x.id === id);
    if (s && current?.id === id) {
      current.photos = s.photos;
      for (const kind of ["before", "after"])
        $("sheet")
          .querySelector('.theme-photo[data-kind="' + kind + '"]')
          .replaceWith(photoBox(kind));
    }
    renderList();
  }
  async function addPhotos(kind, files) {
    if (!writable || busy || !files.length) return;
    const room = MAX[kind] - photos(current, kind);
    if (files.length > room) {
      msg(KIND[kind] + "은 " + MAX[kind] + "장까지 넣을 수 있습니다. 지금은 " + room + "장 더 넣을 수 있습니다.", true);
      return;
    }
    await run("사진 압축 및 저장 중", async () => {
      if (!current.id || dirty) await save();
      const id = current.id;
      let bytes = 0,
        done = 0;
      try {
        for (const f of files) {
          msg("사진 압축 및 저장 중 " + (done + 1) + "/" + files.length);
          const c = await compress(f);
          await send({
            action: "photo_add",
            check_id: id,
            kind,
            width: c.width,
            height: c.height,
            file: new File([c.blob], "photo.jpg", { type: "image/jpeg" })
          });
          bytes += c.blob.size;
          done++;
        }
      } finally {
        if (done) await afterPhoto();
      }
      msg("사진 " + done + "장 저장 완료 (장당 약 " + Math.round(bytes / done / 1024) + "KB)");
    });
  }
  async function save() {
    const s = current;
    if (!s.check_from || !s.check_to) throw Error("점검기간을 입력하세요.");
    if (!s.inspector.trim()) {
      $("inspector")?.focus();
      throw Error("점검자를 입력하세요.");
    }
    const body = {
      check_from: s.check_from,
      check_to: s.check_to,
      trade: (s.trade || "").trim(),
      team: (s.team || "").trim(),
      inspector: s.inspector.trim(),
      zone: (s.zone || "").trim(),
      teams: s.teams,
      good: s.good,
      bad: s.bad,
      summary: (s.summary || "").trim(),
      remark: (s.remark || "").trim(),
      items: s.items
    };
    let r;
    if ((s.teams ?? null) !== null ? s.teams !== (s.good || 0) + (s.bad || 0) : s.good || s.bad) {
      $("n_teams")?.focus();
      throw Error("양호 + 불량이 점검수(팀)와 같아야 합니다.");
    }
    if (s.id) r = await api("save", { ...body, id: s.id, revision: s.revision });
    else {
      r = await api("save", { ...body, request_id: s.request_id, form_id: s.form_id, theme: s.theme, theme_name: s.theme_name });
      // The first attempt had been stored although its answer was lost: write the present input over it.
      if (r.repeated) r = await api("save", { ...body, id: r.id, revision: r.revision });
    }
    s.id = r.id;
    s.revision = r.revision;
    dirty = false;
    if (!s.check_from.startsWith(month)) {
      month = s.check_from.slice(0, 7);
      $("month").value = month;
    }
    await load(s.id);
  }
  function remove() {
    const s = current;
    if (!confirm(EHSThemePptx.period(s.check_from, s.check_to) + " 점검표를 삭제하시겠습니까?")) return;
    void run("삭제 중", async () => {
      await api("delete", { id: s.id, revision: s.revision });
      clearSheet();
      await load();
      msg("삭제 완료");
    });
  }
  let zipLib = null;
  function library() {
    if (window.JSZip) return Promise.resolve();
    return (zipLib ||= new Promise((ok, no) => {
      const s = document.createElement("script"),
        t = setTimeout(() => s.onerror(), 25000);
      s.src = "./vendor/pptxgen-4.0.0.bundle.js";
      s.onload = () => {
        clearTimeout(t);
        window.JSZip ? ok() : s.onerror();
      };
      s.onerror = () => {
        clearTimeout(t);
        zipLib = null;
        s.remove();
        no(Error("PPTX 처리 라이브러리를 불러오지 못했습니다. 다시 시도하세요."));
      };
      document.head.append(s);
    }));
  }
  async function pool(jobs, size, fn) {
    let i = 0;
    await Promise.all(
      Array.from({ length: Math.min(size, jobs.length) }, async () => {
        while (i < jobs.length) await fn(jobs[i++]);
      })
    );
  }
  function download() {
    if (mobile() || !newest() || !(rows.length || issues.length)) return;
    if (dirty) {
      msg("입력 중인 점검표를 먼저 저장하세요.", true);
      return;
    }
    void run("PPTX 만드는 중", async () => {
      const n = epoch;
      await library();
      await load(current?.id);
      const target = month,
        report = { ...figures(), form_id: newest().id },
        sheets = rows.filter(s => s.form_id).map(s => ({ ...s, pictures: [] })),
        templates = new Map();
      await pool([...new Set([report.form_id, ...sheets.map(s => s.form_id)])], 2, async id => {
        templates.set(id, await (await file("form_view", id)).arrayBuffer());
      });
      const jobs = sheets.flatMap(s => s.photos.map((p, i) => ({ s, p, i })));
      let done = 0;
      await pool(jobs, 4, async ({ s, p, i }) => {
        s.pictures[i] = { ...p, data: await (await file("photo_view", p.id)).arrayBuffer() };
        msg("사진 불러오는 중 " + ++done + "/" + jobs.length);
      });
      const blob = await EHSThemePptx.build(sheets, templates, report);
      if (n !== epoch) return;
      const url = URL.createObjectURL(blob),
        a = el("a");
      a.href = url;
      a.download = "일일테마점검_" + target + ".pptx";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      msg(
        target.replace("-", "년 ") +
          "월 대시보드 · 실적 " +
          rows.length +
          "건 · 불합리 " +
          issues.length +
          "건 · 점검표 " +
          sheets.length +
          "장을 PPTX로 내려받았습니다."
      );
    });
  }
  const rank = k => (ORDER.includes(k) ? ORDER.indexOf(k) : 10 + Number(k.slice(1)));
  async function registerForm(f) {
    if (!f || !formAdmin) return;
    await run("양식 확인 중", async () => {
      if (f.size > 4 * 1048576) throw Error("양식 파일은 4MB 이하여야 합니다.");
      await library();
      const parsed = await EHSThemePptx.readForm(await f.arrayBuffer());
      if (
        !confirm(
          "아래 양식을 등록하시겠습니까?\n\n" +
            Object.keys(parsed)
              .sort((a, b) => rank(a) - rank(b))
              .map(k => (DAY[k] || "주간") + ": " + strip(parsed[k].title) + " (" + parsed[k].items.length + "항목)")
              .join("\n") +
            (parsed.mon ? "" : "\n\n월~금 양식은 그대로 두고, 주간 양식만 추가합니다. 제목이 같은 주간 양식은 새것으로 바뀝니다.") +
            "\n\n새로 작성하는 점검표부터 적용되고, 기존 점검표는 작성 당시 양식을 유지합니다."
        )
      ) {
        msg("");
        return;
      }
      await send({ action: "form_add", forms: JSON.stringify(parsed), file: f });
      await load(current?.id);
      msg((parsed.mon ? "월~금 양식" : "주간 양식") + " 등록 완료");
    });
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
        window.SHEWorkspace?.apply(profile);
        $("gate").hidden = true;
        $("app").hidden = false;
        if (
          prior &&
          (prior.id !== profile.id ||
            prior.role !== profile.role ||
            JSON.stringify(prior.permissions) !== JSON.stringify(profile.permissions))
        ) {
          clearSheet();
          loaded = false;
        }
        if (!loaded && !busy) void reload();
        controls();
        return true;
      } catch {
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
  $("month").value = month;
  $("month").max = kst().slice(0, 7);
  $("month").onchange = () => {
    const v = $("month").value;
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(v) || !leave()) {
      $("month").value = month;
      return;
    }
    month = v;
    clearSheet();
    void reload();
  };
  $("refresh").onclick = () => {
    if (!leave()) return;
    if (issue) clearSheet();
    void reload();
  };
  $("create").onclick = create;
  $("download").onclick = download;
  for (const b of document.querySelectorAll(".theme-tabs button"))
    b.onclick = () => {
      if (b.getAttribute("aria-selected") === "true" || !leave()) return;
      clearSheet();
      msg("");
      showView(b.dataset.view);
    };
  $("issueForm").onsubmit = e => e.preventDefault();
  $("issueCreate").onclick = () => {
    if (!leave()) return;
    msg("");
    const t = kst(),
      last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10);
    openIssue({ id: null, request_id: crypto.randomUUID(), kind: "일일", issue_date: last < t ? last : t, content: "", status: "접수" });
  };
  for (const [, all, drop, list] of LISTS) {
    $(all).onchange = () => {
      for (const x of list())
        if ($(all).checked) picked.add(x.id);
        else picked.delete(x.id);
      picks();
    };
    $(drop).onclick = () => removePicked(drop === "dropChecks");
  }
  for (const b of document.querySelectorAll("button[data-sort]"))
    b.onclick = () => {
      const k = b.dataset.sort;
      order[k] = order[k] === 1 ? -1 : 1;
      arrows();
      if (k === "rows") renderList();
      else {
        renderIssues();
        picks();
      }
    };
  arrows();
  $("linkOpen").onclick = () => toggleLink($("linkPanel").hidden);
  $("importOpen").onclick = () => $("importFile").click();
  $("importFile").onchange = () => {
    const f = $("importFile").files[0];
    $("importFile").value = "";
    importSheets(f);
  };
  $("formOpen").onclick = () => $("formFile").click();
  $("formFile").onchange = () => {
    const f = $("formFile").files[0];
    $("formFile").value = "";
    void registerForm(f);
  };
  $("perfMenuLink").addEventListener("click", e => {
    if (!leave()) {
      e.preventDefault();
      return;
    }
    dirty = false;
    try {
      sessionStorage.setItem("she_nav_from_portal", "performance.html");
    } catch {}
  });
  // A photo dropped beside the boxes must not replace the page.
  for (const t of ["dragover", "drop"]) window.addEventListener(t, e => e.preventDefault());
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && profile) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 확인 중");
      void verify();
    }
  });
  window.addEventListener("beforeunload", e => {
    if (dirty || busy) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  setInterval(() => {
    if (profile && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

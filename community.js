(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const board = new URLSearchParams(location.search).get("board");
  const config = {
    announcements: { title: "공지사항", description: "관리자가 등록하는 EHS 업무 공지 · 승인된 계정 열람", categories: ["공지사항"] }
  };
  const cfg = Object.hasOwn(config, board) ? config[board] : null;
  let canWriteNotice = false;
  let auth = false,
    canManage = false,
    epoch = 0,
    verifying = null,
    busy = false,
    dirty = false,
    offset = 0,
    total = 0,
    query = "",
    current = null,
    editing = false,
    createId = null,
    view = "listing",
    listSerial = 0;
  const el = (tag, t, cls) => {
    const n = document.createElement(tag);
    if (t !== undefined) n.textContent = String(t);
    if (cls) n.className = cls;
    return n;
  };
  const date = s =>
    new Date(s).toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  function message(t, error = false) {
    $("message").textContent = t;
    $("message").className = error ? "error" : "";
    $("message").hidden = !t;
  }
  function screen(id) {
    view = id;
    for (const k of ["listing", "editor", "detail"]) $(k).hidden = k !== id;
  }
  function wipe() {
    current = null;
    dirty = false;
    editing = false;
    offset = 0;
    total = 0;
    query = "";
    $("rows").replaceChildren();
    $("postTitle").textContent = "";
    $("postBody").textContent = "";
    $("postMeta").textContent = "";
    $("search").value = "";
    $("postForm").reset();
    $("manageForm").reset();
    message("");
    screen("listing");
  }
  function lock(t) {
    window.SHEWorkspace?.clear();
    epoch++;
    listSerial++;
    busy = false;
    auth = false;
    canManage = false;
    canWriteNotice = false;
    verifying = null;
    $("app").hidden = true;
    wipe();
    $("denial").textContent = t;
    $("denied").hidden = false;
  }
  function controls(on) {
    for (const n of $("app").querySelectorAll(
      ".community-content button,.community-content input,.community-content select,.community-content textarea"
    ))
      n.disabled = on;
    if (!on) {
      $("prev").disabled = offset === 0;
      $("next").disabled = offset + 20 >= total;
    }
  }
  async function call(action, data = {}) {
    const n = epoch;
    if (!auth) throw Error("접속 권한이 없습니다.");
    const result = await window.SHESEC.community(action, { ...data, board });
    if (n !== epoch || !auth) throw Error("접속 상태가 변경됐습니다.");
    return result;
  }
  function err(e) {
    if (e?.status === 401) {
      lock("접속 권한이 만료되거나 변경되었습니다.");
      return;
    }
    if (auth) message(e?.message || "서버 요청 실패", true);
    if (e?.status === 403) void verify();
  }
  async function run(fn) {
    if (busy || !auth) return;
    const n = epoch;
    busy = true;
    controls(true);
    message("");
    try {
      await fn();
    } catch (e) {
      if (n === epoch) err(e);
    } finally {
      if (n === epoch) {
        busy = false;
        if (auth) controls(false);
      }
    }
  }
  function confirmDiscard() {
    return !dirty || confirm("작성 중인 내용을 저장하지 않고 이동하시겠습니까?");
  }
  async function list(background = false) {
    const serial = ++listSerial;
    const r = await call("list", { offset, search: query });
    if (serial !== listSerial || (background && view !== "listing")) return;
    total = r.total || 0;
    if (offset >= total && offset > 0) {
      offset = Math.max(0, Math.floor(Math.max(total - 1, 0) / 20) * 20);
      return list(background);
    }
    $("allCount").textContent = (r.counts?.received || 0) + "건";
    $("rows").replaceChildren();
    for (const p of r.posts || []) {
      const tr = el("tr");
      const cat = el("td", p.category);
      const title = el("td");
      const b = el("button", (p.pinned ? "[고정] " : "") + p.title, "post-link");
      b.type = "button";
      b.addEventListener("click", () =>
        run(async () => {
          await detail(p.id, true);
          screen("detail");
        })
      );
      title.append(b);
      tr.append(cat, title, el("td", p.author_name), el("td", date(p.created_at)), el("td", p.views));
      $("rows").append(tr);
    }
    if (!r.posts?.length) {
      const tr = el("tr"),
        td = el("td", "등록된 게시글이 없습니다.");
      td.colSpan = 5;
      tr.append(td);
      $("rows").append(tr);
    }
    $("page").textContent = total ? String(Math.floor(offset / 20) + 1) + " / " + Math.ceil(total / 20) : "0 / 0";
    if (!background) screen("listing");
    controls(busy);
  }
  async function detail(id, count = false) {
    const r = await call("detail", { id, count_view: count });
    current = r.post;
    const p = current;
    canManage = r.can_manage === true;
    $("edit").hidden = p.can_edit !== true;
    $("remove").hidden = p.can_delete !== true;
    $("manageForm").hidden = !canManage;
    $("postTitle").textContent = p.title;
    $("postMeta").textContent =
      p.category + " · " + p.author_name + " · " + date(p.created_at) + " · 조회 " + p.views + (p.pinned ? " · 상단 고정" : "");
    $("postBody").textContent = p.body;
    $("pinned").checked = p.pinned;
    dirty = false;
  }
  function openEditor(p = null) {
    if (!canWriteNotice) return;
    $("notifyNotice").checked = false;
    $("notifyNoticeWrap").hidden = !!p;
    listSerial++;
    editing = !!p;
    createId = null;
    dirty = false;
    $("editorTitle").textContent = p ? "게시글 수정" : "게시글 작성";
    $("author").value = p ? p.author_name : window.SHESEC.profile?.name || "";
    $("category").value = p ? p.category : cfg.categories[0];
    $("subject").value = p?.title || "";
    $("body").value = p?.body || "";
    screen("editor");
    $("subject").focus();
  }
  // Resending the same text after a lost answer reuses its id, so the server cannot store it twice.
  function create(d) {
    const text = JSON.stringify(d);
    if (createId?.text !== text) createId = { text, id: crypto.randomUUID() };
    return call("create", { ...d, request_id: createId.id });
  }
  function setup() {
    document.title = "한양EHS | " + cfg.title + " 게시판";
    $("crumb").textContent = cfg.title;
    $("heading").textContent = cfg.title + " 게시판";
    $("subtitle").textContent = cfg.description;
    for (const k of cfg.categories) {
      const o = el("option", k);
      o.value = k;
      $("category").append(o);
    }
  }
  async function verify() {
    if (verifying) return verifying;
    const n = epoch;
    const task = (async () => {
      try {
        if (!cfg) {
          lock("존재하지 않는 게시판입니다.");
          return;
        }
        const r = await window.SHESEC.guard("safety_view", true);
        if (n !== epoch) return;
        if (!r?.ok || r.profile?.status !== "approved") {
          lock("승인된 계정만 이용할 수 있습니다.");
          return;
        }
        window.SHEWorkspace?.apply(r.profile);
        canManage = r.profile.role === "super_admin";
        canWriteNotice = ["admin", "super_admin"].includes(r.profile.role);
        $("write").hidden = !canWriteNotice;
        $("manageForm").hidden = !canManage;
        if (!canWriteNotice) {
          $("edit").hidden = $("remove").hidden = true;
          if (view === "editor") {
            wipe();
          }
        }
        if (!auth) {
          auth = true;
          $("denied").hidden = true;
          $("communityWorkspace").hidden = false;
          $("app").hidden = false;
          controls(false);
          $("page").textContent = "목록 조회 중…";
          void list(true).catch(e => {
            if (n === epoch && view === "listing") err(e);
          });
        }
      } catch (e) {
        if (n === epoch) lock("인증 연결에 실패했습니다. 다시 접속해 주세요.");
      }
    })();
    verifying = task;
    try {
      await task;
    } finally {
      if (verifying === task) verifying = null;
    }
  }
  if (cfg) setup();
  $("searchForm").addEventListener("submit", e => {
    e.preventDefault();
    run(async () => {
      query = $("search").value.trim();
      offset = 0;
      await list();
    });
  });
  $("refresh").addEventListener("click", () => run(() => list()));
  $("prev").addEventListener("click", () =>
    run(async () => {
      offset = Math.max(0, offset - 20);
      await list();
    })
  );
  $("next").addEventListener("click", () =>
    run(async () => {
      offset += 20;
      await list();
    })
  );
  $("write").addEventListener("click", () => {
    if (auth && !busy && canWriteNotice) openEditor();
  });
  $("postForm").addEventListener("input", () => (dirty = true));
  $("cancelEdit").addEventListener("click", () => {
    if (!confirmDiscard()) return;
    dirty = false;
    screen(editing ? "detail" : "listing");
    if (!editing) void list(true).catch(err);
  });
  $("postForm").addEventListener("submit", e => {
    e.preventDefault();
    run(async () => {
      if (!canWriteNotice) throw Error("관리자 이상만 작성할 수 있습니다.");
      const d = { category: $("category").value, title: $("subject").value.trim(), body: $("body").value.trim() };
      if (!editing) d.notify = $("notifyNotice").checked;
      if (!d.title || !d.body) throw Error("제목과 내용을 입력하세요.");
      const r = editing ? await call("edit", { ...d, id: current.id, version: current.version }) : await create(d);
      createId = null;
      const id = editing ? current.id : r.id;
      dirty = false;
      await detail(id);
      screen("detail");
      message(
        "게시글을 저장했습니다." +
          (r.notification === "sent"
            ? " · 접속 중인 사용자에게 알림 발송 요청 완료"
            : r.notification === "no_online"
              ? " · 접속 중인 알림 대상 없음"
              : r.notification === "failed"
                ? " · 알림 발송 실패(게시글은 저장됨)"
                : "")
      );
    });
  });
  $("back").addEventListener("click", () => {
    if (confirmDiscard())
      run(async () => {
        dirty = false;
        await list();
      });
  });
  $("edit").addEventListener("click", () => {
    if (auth && current?.can_edit === true && !busy && confirmDiscard()) {
      $("pinned").checked = current.pinned;
      openEditor(current);
    }
  });
  $("remove").addEventListener("click", () => {
    if (current?.can_delete === true && confirmDiscard() && confirm("이 게시글을 삭제하시겠습니까?"))
      run(async () => {
        await call("delete", { id: current.id, version: current.version, confirm_delete: true });
        dirty = false;
        current = null;
        await list();
        message("게시글을 삭제했습니다.");
      });
  });
  $("manageForm").addEventListener("input", () => (dirty = true));
  $("manageForm").addEventListener("submit", e => {
    e.preventDefault();
    if (!canManage) return;
    run(async () => {
      await call("manage", { id: current.id, version: current.version, pinned: $("pinned").checked });
      await detail(current.id);
      message("관리 내용을 저장했습니다.");
    });
  });
  document.addEventListener("she:session-reset", () => lock("로그인 세션이 종료되었습니다."));
  document.addEventListener("she:permission-hint", () => void verify());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void verify();
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted) {
      lock("접속 권한을 다시 확인합니다.");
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
    if (auth && !document.hidden && window.SHESEC?.routineCheckDue?.() !== false) void verify();
  }, 45000);
  void verify();
})();

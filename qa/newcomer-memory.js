// 신규자 신청과 퇴사 요청의 시험용 저장소 (메모리). 화면 시험과 시안이 DB 대신 쓴다. 규칙의 원본은 20261229 마이그레이션.
globalThis.newcomerMemory = (roster = []) => {
  const key = p => p.name.replace(/\s/g, "").toLowerCase() + "|" + p.birth, now = () => new Date().toISOString();
  const s = { link: null, batches: [], people: [], roster };
  s.public = ({ p_key, p_action, p_data }) => {
    if (!s.link || s.link.key !== p_key) return { code: 404 };
    if (p_action === "open") return { code: 200 };
    const old = s.batches.find(b => b.id === p_data.request_id);
    if (old) return { code: 200, people: old.n, repeated: true };
    const b = { id: p_data.request_id, kind: p_data.kind, company: p_data.company, manager: p_data.manager, phone: p_data.phone, n: p_data.people.length, created_at: now() };
    s.batches.push(b);
    p_data.people.forEach((data, i) => s.people.push({ id: crypto.randomUUID(), batch: b.id, no: i + 1, data, status: "pending" }));
    return { code: 200, people: b.n };
  };
  s.api = ({ p_action, p_data }, writable = true) => {
    const kind = p_data?.kind, batch = p => s.batches.find(x => x.id === p.batch), all = s.people.filter(p => p.status === "pending"), waiting = all.filter(p => batch(p).kind === kind);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()), firm = v => (v || "").replace(/\(주\)|주식회사|\s/g, "");
    const twice = p => waiting.some(o => o !== p && key(o.data) === key(p.data));
    const match = p => {
      let rows = s.roster.filter(r => key(r) === key(p.data)); const d = p.data;
      if (kind === "join") return { state: rows.length ? "here" : twice(p) ? "twice" : "ok" };
      if (!rows.length) { const r = s.roster.find(x => d.workerNo && x.workerNo === d.workerNo); return r ? { state: "name", company: r.company, job: r.job, workerNo: r.workerNo } : { state: "none" }; }
      if (rows.length > 1) rows = rows.filter(r => d.workerNo && r.workerNo === d.workerNo);
      if (rows.length !== 1) return { state: "many" };
      const r = rows[0], back = r.rehireDate || "", state = r.resignDate && !(back > r.resignDate && back <= today) ? "resigned" : d.leaveDate > today ? "early" : back && d.leaveDate <= back ? "before" : twice(p) ? "twice"
        : d.workerNo && r.workerNo && d.workerNo !== r.workerNo ? "number" : firm(r.company) !== firm(batch(p).company) ? "company" : "ok";
      return { state, row: r, company: r.company, job: r.job, workerNo: r.workerNo, resignDate: r.resignDate || "", rehireDate: back };
    };
    const show = p => { const b = batch(p); return { ...p, company: b.company, manager: b.manager, phone: b.phone, created_at: b.created_at }; };
    if (p_action === "list") return { code: 200, writable, link: writable ? s.link : null, waiting: { join: all.filter(p => batch(p).kind === "join").length, leave: all.filter(p => batch(p).kind === "leave").length },
      pending: waiting.map(p => ({ ...show(p), match: { ...match(p), row: undefined } })), done: s.people.filter(p => p.status !== "pending" && batch(p).kind === kind).map(show).reverse() };
    if (!writable) return { code: 403 };
    if (p_action === "link_create") { s.link = { key: p_data.key, created_at: now() }; return { code: 200 }; }
    if (p_action === "link_revoke") { s.link = null; return { code: 200 }; }
    const chosen = waiting.filter(p => p_data.ids.includes(p.id));
    if (chosen.length !== p_data.ids.length) return { code: 409, error: "이미 처리된 신청이 있습니다. 새로고침한 뒤 다시 해 주세요." };
    if (p_action === "approve") {
      const found = chosen.map(match);
      if (kind === "join") {
        if (found.some(m => m.state === "here")) return { code: 409, error: "명단에 이미 있는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 등록해 주세요." };
        s.roster.push(...chosen.map(p => ({ ...p.data })));
      } else {
        if (found.some(m => !["ok", "number", "company"].includes(m.state))) return { code: 409, error: "지금은 퇴사 처리할 수 없는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 다시 해 주세요." };
        found.forEach((m, i) => { m.row.resignDate = chosen[i].data.leaveDate; });
      }
    }
    for (const p of chosen) Object.assign(p, { status: p_action === "approve" ? "approved" : "rejected", reason: p_action === "approve" ? "" : p_data.reason, decided_at: now(), decided_by: "담당자" });
    return { code: 200, count: chosen.length };
  };
  return s;
};

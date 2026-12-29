// 신규자 신청과 퇴사 요청의 시험용 저장소 (메모리). 화면 시험과 시안이 DB 대신 쓴다. 규칙의 원본은 20261229 마이그레이션.
globalThis.newcomerMemory = (roster = []) => {
  const key = p => p.name.replace(/\s/g, "").toLowerCase() + "|" + p.birth, now = () => new Date().toISOString();
  const s = { accepting: true, vendors: [], batches: [], people: [], roster };
  const firm = v => (v || "").normalize("NFKC").toLowerCase().replace(/\(주\)|주식회사|\s/g, "");
  s.public = ({ p_session, p_action, p_data }) => {
    if (!s.accepting) return { code: 404 };
    if (p_action === "login_start") { const v = s.vendors.find(x => x.firm === firm(p_data.company)); return { code: 200, vendor: v ? { id: v.id, ...v.pwd } : null }; }
    if (p_action === "login_finish") {
      const v = s.vendors.find(x => x.id === p_data.id && x.pwd.hash === p_data.hash);
      if (!v) return { code: 401 };
      if (!v.active) return { code: 409 };
      if (v.session && v.session_id !== p_data.replace) return { code: 200, duplicate: v.session_id };
      Object.assign(v, { session: p_session, session_id: crypto.randomUUID(), last_login_at: now() });
      return { code: 200, company: v.company };
    }
    const v = s.vendors.find(x => p_session && x.session === p_session);
    if (p_action === "logout") { if (v) v.session = null; return { code: 200 }; }
    if (!v) return { code: 401 };
    if (p_action === "open") return { code: 200, company: v.company };
    if (p_action === "mine") return { code: 200, batches: s.batches.filter(b => b.vendor === v.id).reverse().map(b => ({ no: b.id.slice(0, 8).toUpperCase(), kind: b.kind, created_at: b.created_at, people: s.people.filter(p => p.batch === b.id).map(p => ({ name: p.data.name, status: p.status, reason: p.reason || "" })) })) };
    const old = s.batches.find(b => b.id === p_data.request_id);
    if (old) return { code: 200, people: old.n, repeated: true };
    const b = { id: p_data.request_id, kind: p_data.kind, vendor: v.id, company: v.company, manager: p_data.manager, phone: p_data.phone, n: p_data.people.length, created_at: now() };
    s.batches.push(b);
    p_data.people.forEach((data, i) => s.people.push({ id: crypto.randomUUID(), batch: b.id, no: i + 1, data, status: "pending" }));
    return { code: 200, people: b.n };
  };
  s.api = ({ p_action, p_data }, writable = true) => {
    const kind = p_data?.kind, batch = p => s.batches.find(x => x.id === p.batch), all = s.people.filter(p => p.status === "pending"), waiting = all.filter(p => batch(p).kind === kind);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
    const twice = p => waiting.some(o => o !== p && key(o.data) === key(p.data));
    const match = p => {
      let rows = s.roster.filter(r => key(r) === key(p.data)); const d = p.data;
      if (kind === "join") return { state: rows.length ? "here" : twice(p) ? "twice" : firm(d.company) !== firm(batch(p).company) ? "company" : "ok" };
      if (!rows.length) { const r = s.roster.find(x => d.workerNo && x.workerNo === d.workerNo); return r ? { state: "name", company: r.company, job: r.job, workerNo: r.workerNo } : { state: "none" }; }
      if (rows.length > 1) rows = rows.filter(r => d.workerNo && r.workerNo === d.workerNo);
      if (rows.length !== 1) return { state: "many" };
      const r = rows[0], back = r.rehireDate || "", state = r.resignDate && !(back > r.resignDate && back <= today) ? "resigned" : d.leaveDate > today ? "early" : back && d.leaveDate <= back ? "before" : twice(p) ? "twice"
        : d.workerNo && r.workerNo && d.workerNo !== r.workerNo ? "number" : firm(r.company) !== firm(batch(p).company) ? "company" : "ok";
      return { state, row: r, company: r.company, job: r.job, workerNo: r.workerNo, resignDate: r.resignDate || "", rehireDate: back };
    };
    const show = p => { const b = batch(p); return { ...p, company: b.company, manager: b.manager, phone: b.phone, created_at: b.created_at }; };
    if (p_action === "list") return { code: 200, writable, waiting: { join: all.filter(p => batch(p).kind === "join").length, leave: all.filter(p => batch(p).kind === "leave").length },
      pending: waiting.map(p => ({ ...show(p), match: { ...match(p), row: undefined } })), done: s.people.filter(p => p.status !== "pending" && batch(p).kind === kind).map(show).reverse() };
    if (!writable) return { code: 403 };
    if (p_action === "vendors") {
      const missing = new Map();
      for (const r of s.roster) if (!r.resignDate && firm(r.company) && !s.vendors.some(v => v.firm === firm(r.company))) { const m = missing.get(firm(r.company)) || { company: r.company, people: 0 }; m.people++; missing.set(firm(r.company), m); }
      return { code: 200, accepting: s.accepting, missing: [...missing.values()], vendors: s.vendors.map(v => ({ id: v.id, company: v.company, active: v.active, last_login_at: v.last_login_at, signed_in: !!v.session })) };
    }
    const pwd = { salt: p_data?.salt, hash: p_data?.hash, iterations: p_data?.iterations };
    if (p_action === "vendor_create") {
      if (s.vendors.some(v => v.firm === firm(p_data.company))) return { code: 409, error: "이미 계정이 있는 업체입니다." };
      s.vendors.push({ id: crypto.randomUUID(), company: p_data.company, firm: firm(p_data.company), pwd, active: true, session: null, session_id: null, last_login_at: null });
      return { code: 200, company: p_data.company };
    }
    if (/^vendor_/.test(p_action)) {
      const v = s.vendors.find(x => x.id === p_data.id);
      if (!v) return { code: 409, error: "없는 업체 계정입니다. 새로고침해 주세요." };
      v.session = null; if (p_action === "vendor_reset") v.pwd = pwd; else v.active = p_action === "vendor_reopen";
      return { code: 200, company: v.company };
    }
    if (/^accept_/.test(p_action)) { s.accepting = p_action === "accept_on"; return { code: 200 }; }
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

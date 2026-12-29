// 신규자 교육 신청의 시험용 저장소 (메모리). 화면 시험과 시안이 DB 대신 쓴다. 규칙의 원본은 20261229 마이그레이션.
globalThis.newcomerMemory = (roster = []) => {
  const key = p => p.name.replace(/\s/g, "").toLowerCase() + "|" + p.birth, now = () => new Date().toISOString();
  const s = { link: null, batches: [], people: [], roster };
  s.public = ({ p_key, p_action, p_data }) => {
    if (!s.link || s.link.key !== p_key) return { code: 404 };
    if (p_action === "open") return { code: 200 };
    const old = s.batches.find(b => b.id === p_data.request_id);
    if (old) return { code: 200, people: old.n, repeated: true };
    const b = { id: p_data.request_id, company: p_data.company, manager: p_data.manager, phone: p_data.phone, n: p_data.people.length, created_at: now() };
    s.batches.push(b);
    p_data.people.forEach((data, i) => s.people.push({ id: crypto.randomUUID(), batch: b.id, no: i + 1, data, status: "pending" }));
    return { code: 200, people: b.n };
  };
  s.api = ({ p_action, p_data }, writable = true) => {
    const waiting = s.people.filter(p => p.status === "pending"), inRoster = p => s.roster.some(r => key(r) === key(p.data));
    const show = p => { const b = s.batches.find(x => x.id === p.batch); return { ...p, company: b.company, manager: b.manager, phone: b.phone, created_at: b.created_at }; };
    if (p_action === "list") return { code: 200, writable, link: writable ? s.link : null, pending_total: waiting.length,
      pending: waiting.map(p => ({ ...show(p), in_roster: inRoster(p), twice: waiting.some(o => o !== p && key(o.data) === key(p.data)) })), done: s.people.filter(p => p.status !== "pending").map(show).reverse() };
    if (!writable) return { code: 403 };
    if (p_action === "link_create") { s.link = { key: p_data.key, created_at: now() }; return { code: 200 }; }
    if (p_action === "link_revoke") { s.link = null; return { code: 200 }; }
    const chosen = waiting.filter(p => p_data.ids.includes(p.id));
    if (chosen.length !== p_data.ids.length) return { code: 409, error: "이미 처리된 신청이 있습니다. 새로고침한 뒤 다시 해 주세요." };
    if (p_action === "approve") {
      if (chosen.some(inRoster)) return { code: 409, error: "명단에 이미 있는 사람이 들어 있습니다. 새로고침한 뒤 그 사람을 빼고 등록해 주세요." };
      s.roster.push(...chosen.map(p => ({ ...p.data })));
    }
    for (const p of chosen) Object.assign(p, { status: p_action === "approve" ? "approved" : "rejected", reason: p_action === "approve" ? "" : p_data.reason, decided_at: now(), decided_by: "담당자" });
    return { code: 200, count: chosen.length };
  };
  return s;
};

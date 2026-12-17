// Data-integrity check under concurrent edits (preview branch only).
// Disjoint writers must never lose an acknowledged save; same-record writers must get a conflict,
// never two acknowledged saves from the same base; adds appear exactly once; no duplicate uids.
export async function integrity({ call, control, sessions, log, label, rounds = 12, writers = 10 }) {
  // Full reads can time out under load at 10k+ workers; retry so a slow read is not mistaken for data loss.
  const fresh = async (id, token) => { for (let i = 0; i < 5; i++) { const r = await call("she-v24-store", "store_get", { id }, token, "int:read"); if (r.value?.row) return r.value.row; await new Promise((ok) => setTimeout(ok, 2000 * (i + 1))); } throw Error("read failed: " + id); };
  const res = { label, roster: {}, education: {}, same_record: {} };
  // ---------- roster: disjoint writers with edits + adds ----------
  const r0 = await fresh("main_v1_roster_master", sessions[0].token);
  const startCount = r0.items.length; const pool = r0.items.map((w) => w.uid);
  const acked = new Map(); const ackedAdds = new Set(); const unknown = []; let conflicts = 0, retries = 0;
  await Promise.all(Array.from({ length: writers }, async (_, v) => {
    const s = sessions[v]; await new Promise((ok) => setTimeout(ok, v * 300)); let row = await fresh("main_v1_roster_master", s.token);
    for (let k = 0; k < rounds; k++) {
      const uid = pool[(v + k * writers * 7) % pool.length]; const marker = `int-${label}-${v}-${k}`;
      const addUid = k % 3 === 0 ? `int-add-${label}-${v}-${k}` : null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const cur = row.items.find((w) => w.uid === uid); if (!cur) break;
        const ops = [{ kind: "replace", uid, item: { ...cur, notes: marker } }];
        if (addUid) ops.push({ kind: "add", uid: addUid, item: { ...cur, uid: addUid, workerNo: "I" + v + "-" + k, name: "무결성" + v + "-" + k, notes: marker } });
        const r = await call("she-v24-store", "roster_delta_commit", { id: "main_v1_roster_master", expected_updated_at: row.updated_at, documents: row.documents, users: [], item_count: row.items.length + (addUid ? 1 : 0), ops, merge: true }, s.token, "int:roster_save");
        if (r.status === 200) { acked.set(uid, marker); if (addUid) ackedAdds.add(addUid); row = await fresh("main_v1_roster_master", s.token); break; }
        if (r.status === 409) { conflicts++; retries++; row = await fresh("main_v1_roster_master", s.token); continue; }
        unknown.push({ uid, marker, addUid, status: r.status }); row = await fresh("main_v1_roster_master", s.token); break;
      }
    }
  }));
  const r1 = await fresh("main_v1_roster_master", sessions[0].token); const byUid = new Map();
  let dup = 0; for (const w of r1.items) { if (byUid.has(w.uid)) dup++; byUid.set(w.uid, w); }
  const lost = [...acked].filter(([uid, m]) => byUid.get(uid)?.notes !== m && !unknown.some((u) => u.uid === uid));
  const missingAdds = [...ackedAdds].filter((u) => !byUid.has(u));
  const unknownAddsPresent = unknown.filter((u) => u.addUid && byUid.has(u.addUid)).length;
  res.roster = { writers, rounds, start_count: startCount, end_count: r1.items.length, acked_edits: acked.size, acked_adds: ackedAdds.size, conflicts_409: conflicts, retries,
    unacknowledged: unknown.length, unknown_adds_present: unknownAddsPresent, duplicate_uids: dup, lost_acknowledged_edits: lost.length, missing_acknowledged_adds: missingAdds.length,
    count_consistent: r1.items.length - startCount - ackedAdds.size - unknownAddsPresent === 0 };
  log("integrity roster", JSON.stringify(res.roster));
  // ---------- roster: same record from the same base ----------
  const base = await fresh("main_v1_roster_master", sessions[0].token); const target = base.items[5];
  let bothAcked = 0, oneAcked = 0, noneAcked = 0;
  for (let t = 0; t < 5; t++) {
    const b = await fresh("main_v1_roster_master", sessions[0].token); const w = b.items.find((x) => x.uid === target.uid);
    const rs = await Promise.all([0, 1].map((j) => call("she-v24-store", "roster_delta_commit", { id: "main_v1_roster_master", expected_updated_at: b.updated_at, documents: b.documents, users: [], item_count: b.items.length, ops: [{ kind: "replace", uid: w.uid, item: { ...w, notes: `same-${label}-${t}-${j}` } }], merge: true }, sessions[j + 1].token, "int:same_record")));
    const ok = rs.filter((r) => r.status === 200).length; if (ok === 2) bothAcked++; else if (ok === 1) oneAcked++; else noneAcked++;
    const after = (await fresh("main_v1_roster_master", sessions[0].token)).items.find((x) => x.uid === target.uid);
    if (ok === 1) { const j = rs.findIndex((r) => r.status === 200); if (after.notes !== `same-${label}-${t}-${j}`) bothAcked += 100; }
  }
  res.same_record = { trials: 5, exactly_one_acked: oneAcked, both_acked_lost_update: bothAcked, none_acked: noneAcked };
  log("integrity same-record", JSON.stringify(res.same_record));
  // ---------- education: disjoint writers on distinct events ----------
  const e0 = await fresh("main_v1_edu_schedule", sessions[0].token);
  const open = e0.items.map((e, i) => [e.id, i, e]).filter(([, , e]) => e.status !== "completed");
  const eAcked = new Map(); const eUnknown = []; let eConf = 0;
  await Promise.all(Array.from({ length: Math.min(writers, open.length) }, async (_, v) => {
    const s = sessions[v]; let row = await fresh("main_v1_edu_schedule", s.token);
    for (let k = 0; k < Math.min(rounds, 6); k++) {
      const [eid] = open[v]; const marker = `int-${label}-e${v}-${k}`; // one event per writer keeps writers disjoint const marker = `int-${label}-e${v}-${k}`;
      for (let attempt = 0; attempt < 4; attempt++) {
        const index = row.items.findIndex((e) => e.id === eid); if (index < 0) break; const e = row.items[index];
        const r = await call("she-v24-store", "store_patch", { id: "main_v1_edu_schedule", expected_updated_at: row.updated_at, documents: row.documents, users: [], changes: [{ index, key: eid, item: { ...e, notes: marker } }], item_count: row.items.length, merge: true }, s.token, "int:edu_save");
        if (r.status === 200) { eAcked.set(eid, marker); row = await fresh("main_v1_edu_schedule", s.token); break; }
        if (r.status === 409) { eConf++; row = await fresh("main_v1_edu_schedule", s.token); continue; }
        eUnknown.push({ eid, status: r.status }); row = await fresh("main_v1_edu_schedule", s.token); break;
      }
    }
  }));
  const e1 = await fresh("main_v1_edu_schedule", sessions[0].token); const ev = new Map(e1.items.map((e) => [e.id, e]));
  const eLost = [...eAcked].filter(([id, m]) => ev.get(id)?.notes !== m && !eUnknown.some((u) => u.eid === id));
  res.education = { start_count: e0.items.length, end_count: e1.items.length, acked: eAcked.size, conflicts_409: eConf, unacknowledged: eUnknown.length,
    lost_acknowledged_edits: eLost.length, duplicate_ids: e1.items.length - ev.size, completed_unchanged: e0.items.filter((e) => e.status === "completed").every((e) => JSON.stringify(ev.get(e.id)) === JSON.stringify(e)) };
  log("integrity education", JSON.stringify(res.education));
  return res;
}

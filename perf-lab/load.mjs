// perf-lab load driver. Targets ONLY the throwaway preview branch (LAB_BASE).
// Requests use the same functions, actions and payload shapes as she-v24-index.js.
import { readFileSync, writeFileSync } from "node:fs";
import { integrity } from "./integrity.mjs";

const BASE = process.env.LAB_BASE; // https://<branch-ref>.supabase.co/functions/v1/
const ORIGIN = "https://zozolhs.github.io";
const plan = JSON.parse(readFileSync(new URL("./plan.json", import.meta.url)));
if (!/^https:\/\/suwknpvjsolfkzvpaogw\.supabase\.co\/functions\/v1\/$/.test(BASE || "")) throw Error("lab base must be the preview branch");
const out = { started: new Date().toISOString(), plan, results: [] };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms) => ms * (0.5 + Math.random());

async function oidc() {
  const u = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL); u.searchParams.set("audience", "ehs-perf-lab");
  const r = await fetch(u, { headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
  return (await r.json()).value;
}
async function control(action, body = {}) {
  const r = await fetch(BASE + "lab-control", { method: "POST", headers: { Authorization: "Bearer " + await oidc(), "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(300000) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Error("control " + action + " " + r.status + " " + JSON.stringify(v));
  return v;
}
// ---- request recorder ----
let samples = [];
async function call(fn, action, data, token, tag) {
  const t = performance.now(); let status = 0, bytes = 0, value = null;
  try {
    const r = await fetch(BASE + fn, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "Accept-Encoding": "gzip, br", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(action === "session_check" ? 5000 : 60000) });
    status = r.status; const text = await r.text(); bytes = text.length; try { value = JSON.parse(text); } catch {}
  } catch { status = 0; }
  const ms = performance.now() - t;
  samples.push({ tag: tag || fn + ":" + action, status, ms, bytes, ...(status !== 200 && status !== 409 && value?.error ? { e: String(value.error).slice(0, 80) } : {}) });
  return { status, ms, value };
}
// ---- virtual user that keeps a client-like cache ----
class VU {
  constructor(s, id) { this.s = s; this.id = id; this.rows = new Map(); this.risk = new Map(); this.running = true; }
  async rosterRow() {
    const c = this.rows.get("roster");
    const r = await call("she-v24-store", "store_get", { id: "main_v1_roster_master", ...(c ? { if_updated_at: c.updated_at, if_view: "full", delta_v2: true } : {}) }, this.s.token, c ? "roster:reenter" : "roster:first");
    if (r.status !== 200) return null;
    if (r.value.row) this.rows.set("roster", r.value.row);
    else if (r.value.delta) { // apply protocol-2 delta like the browser does
      const base = this.rows.get("roster"), d = r.value.delta, map = new Map(base.items.map((x) => [x.uid, x]));
      for (const op of d.ops) op.kind === "delete" ? map.delete(op.uid) : map.set(op.uid, op.item);
      let items = [...map.values()]; if (Array.isArray(d.order)) items = d.order.map((u) => map.get(u));
      this.rows.set("roster", { ...base, items, documents: d.documents ?? base.documents, updated_at: d.updated_at });
    }
    return this.rows.get("roster");
  }
  async rosterEdit(n, tag) {
    let row = this.rows.get("roster") || await this.rosterRow(); if (!row) return;
    const ops = []; const used = new Set();
    for (let i = 0; i < n; i++) { const w = row.items[Math.floor(Math.random() * row.items.length)]; if (used.has(w.uid)) continue; used.add(w.uid); ops.push({ kind: "replace", uid: w.uid, item: { ...w, notes: "lab-" + Date.now() % 100000 } }); }
    const body = { id: "main_v1_roster_master", expected_updated_at: row.updated_at, documents: row.documents, users: [], item_count: row.items.length, ops, merge: true };
    const r = await call("she-v24-store", "roster_delta_commit", body, this.s.token, tag);
    if (r.status === 200) { this.rows.delete("roster"); await this.rosterRow(); } // merged save -> reread (browser behaviour)
    else if (r.status === 409) { this.rows.delete("roster"); }
  }
  async rosterAdd(n, tag) {
    let row = this.rows.get("roster") || await this.rosterRow(); if (!row) return;
    const t = row.items[0]; const ops = [];
    for (let i = 0; i < n; i++) { const uid = crypto.randomUUID(); ops.push({ kind: "add", uid, item: { ...t, uid, workerNo: "L" + Date.now() % 1e7 + i, name: "신규" + i } }); }
    const meta = { id: "main_v1_roster_master", expected_updated_at: row.updated_at, documents: row.documents, users: [], item_count: row.items.length + n };
    let r;
    if (JSON.stringify(ops).length < 850000) r = await call("she-v24-store", "roster_delta_commit", { ...meta, ops }, this.s.token, tag);
    else { // same chunking as rosterDeltaParts(): <=1000 ops and <=850KB per part
      const parts = []; let cur = [], bytes = 0;
      for (const op of ops) { const sz = JSON.stringify(op).length + 2; if (cur.length && (cur.length >= 1000 || bytes + sz > 850000)) { parts.push(cur); cur = []; bytes = 0; } cur.push(op); bytes += sz; }
      if (cur.length) parts.push(cur);
      const batch_id = crypto.randomUUID(); const t0 = performance.now(); let ok = true;
      for (let i = 0; i < parts.length && ok; i++) ok = (await call("she-v24-store", "roster_delta_part", { batch_id, expected_updated_at: row.updated_at, part_index: i, part_count: parts.length, ops: parts[i] }, this.s.token, tag + ":part")).status === 200;
      r = ok ? await call("she-v24-store", "roster_delta_commit", { ...meta, batch_id }, this.s.token, tag + ":commit") : { status: 0 };
      samples.push({ tag: tag + ":total", status: r.status, ms: performance.now() - t0, bytes: 0 });
    }
    this.rows.delete("roster"); if (r.status === 200) await this.rosterRow();
  }
  async eduRow() {
    const c = this.rows.get("edu");
    const r = await call("she-v24-store", "store_get", { id: "main_v1_edu_schedule", ...(c ? { if_updated_at: c.updated_at, if_view: "full" } : {}) }, this.s.token, c ? "edu:reenter" : "edu:first");
    if (r.status === 200 && r.value.row) this.rows.set("edu", r.value.row);
    const er = this.eduRoster;
    const r2 = await call("she-v24-store", "store_education_roster", er ? { if_updated_at: er.updated_at, if_view: er.view, delta_v2: true } : {}, this.s.token, er ? "edu_roster:reenter" : "edu_roster:first");
    if (r2.status === 200 && r2.value.workers) this.eduRoster = { updated_at: r2.value.updated_at, view: r2.value.view };
    else if (r2.status === 200 && r2.value.delta) this.eduRoster = { updated_at: r2.value.delta.updated_at, view: r2.value.view };
    return this.rows.get("edu");
  }
  async eduEdit(tag) {
    const row = this.rows.get("edu") || await this.eduRow(); if (!row) return;
    const cands = row.items.map((e, i) => [e, i]).filter(([e]) => e.status !== "completed");
    if (!cands.length) return;
    const [e, index] = cands[Math.floor(Math.random() * cands.length)];
    const keys = this.rows.get("roster")?.items || null;
    const item = { ...e, notes: "lab-" + Date.now() % 100000, attendeeKeys: keys ? [...e.attendeeKeys.slice(0, 30), "uid:" + keys[Math.floor(Math.random() * keys.length)].uid].filter((v, i, a) => a.indexOf(v) === i) : e.attendeeKeys };
    const r = await call("she-v24-store", "store_patch", { id: "main_v1_edu_schedule", expected_updated_at: row.updated_at, documents: row.documents, users: [], changes: [{ index, key: e.id, item }], item_count: row.items.length, merge: true }, this.s.token, tag);
    this.rows.delete("edu"); if (r.status === 200) await this.eduRow();
  }
  async riskSearch() {
    const meta = this.metaChunks ?? 30; const ids = [];
    for (let i = 0; i < meta; i++) ids.push("main_v10_chunk_" + i);
    const groups = [["main_v10_meta", ...ids.slice(0, 9)]]; for (let i = 9; i < ids.length; i += 10) groups.push(ids.slice(i, i + 10));
    const first = !this.risk.size;
    await Promise.all(groups.map(async (g) => {
      const if_versions = Object.fromEntries(g.filter((id) => this.risk.has(id)).map((id) => [id, this.risk.get(id)]));
      const r = await call("she-v24-store", "store_get_batch", { ids: g, ...(Object.keys(if_versions).length ? { if_versions } : {}) }, this.s.token, first ? "risk:first" : "risk:reenter");
      if (r.status === 200) for (const row of r.value.rows || []) { this.risk.set(row.id, row.updated_at); if (row.id === "main_v10_meta") this.metaChunks = row.items?.[0]?.chunkCount ?? meta; }
    }));
  }
  async task(name) {
    const t = this.s.token;
    switch (name) {
      case "roster": return this.rosterRow();
      case "roster_edit1": return this.rosterEdit(1, "roster:save1");
      case "roster_edit100": return this.rosterEdit(100, "roster:save100");
      case "roster_add1": return this.rosterAdd(1, "roster:add1");
      case "edu": return this.eduRow();
      case "edu_edit": return this.eduEdit("edu:save");
      case "risk": return this.riskSearch();
      case "nc": await call("she-v24-nonconformity-v2", "list", { month: "202612", search: "", offset: 0 }, t, "nc:list");
        if (this.s.role !== "viewer_admin") await call("she-v24-nonconformity-v2", "create", { trade: "배관", company: "한양건설", location: "FAB동", work_name: "배관 설치", team_leader: "반장", violator: "시험자" + this.id, detector: "감시자", detector_org: "한양", category: "추락/떨어짐", content: "안전대 미체결", corrective_action: "", work_stopped: false, penalty: "none", worker_key: "", request_id: crypto.randomUUID() }, t, "nc:create");
        return;
      case "health": await call("she-v24-extension-v2", "health_list", { offset: 0, active: true, search: "", filter: "" }, t, "health:list"); return;
      case "stats": await call("she-v24-statistics", "home", {}, t, "stats:home"); await call("she-v24-statistics", "monthly", { month: "2026-12" }, t, "stats:monthly"); return;
      case "home": await call("she-v24-auth", "me", {}, t, "auth:me"); await call("she-v24-statistics", "home", {}, t, "stats:home"); return;
    }
  }
}
const MIX = [["home", 10], ["roster", 20], ["roster_edit1", 8], ["roster_edit100", 1], ["roster_add1", 2], ["edu", 12], ["edu_edit", 5], ["risk", 12], ["nc", 8], ["health", 6], ["stats", 6]];
const pickTask = (mix) => { const tot = mix.reduce((a, [, w]) => a + w, 0); let x = Math.random() * tot; for (const [n, w] of mix) if ((x -= w) < 0) return n; return mix[0][0]; };
function summarize(rows) {
  const by = {};
  for (const r of rows) (by[r.tag] ||= []).push(r);
  const pct = (a, p) => a[Math.min(a.length - 1, Math.ceil(a.length * p) - 1)];
  return Object.fromEntries(Object.entries(by).map(([k, v]) => {
    const t = v.map((x) => x.ms).sort((a, b) => a - b);
    const err = v.filter((x) => x.status !== 200 && x.status !== 409).length;
    return [k, { n: v.length, err, conflict: v.filter((x) => x.status === 409).length, statuses: v.reduce((m, x) => (m[x.status] = (m[x.status] || 0) + 1, m), {}), ...(v.find((x) => x.e) ? { e: v.find((x) => x.e).e } : {}),
      p50: Math.round(pct(t, .5)), p95: Math.round(pct(t, .95)), p99: Math.round(pct(t, .99)), max: Math.round(t.at(-1)), kb: Math.round(v.reduce((a, x) => a + x.bytes, 0) / v.length / 1024) }];
  }));
}
async function runLevel(sessions, n, seconds, mix, opts = {}) {
  samples = [];
  const vus = sessions.slice(0, n).map((s, i) => new VU(s, i));
  const stop = Date.now() + seconds * 1000;
  const loops = vus.map(async (vu, i) => {
    await sleep(i * 120); // ramp
    const bg = (async () => { while (Date.now() < stop) { await sleep(jitter(opts.check_ms || 5000)); await call("she-v24-auth", "session_check", {}, vu.s.token, "auth:session_check"); } })();
    // first entry: home + the user's main module (cold cache)
    await vu.task("home");
    while (Date.now() < stop) { await vu.task(opts.fixed?.[i] || pickTask(mix)); await sleep(jitter(opts.think_ms ?? 3000)); }
    await bg;
  });
  const t0 = Date.now(); await Promise.all(loops);
  const all = samples.filter((x) => x.tag !== "auth:session_check");
  const tot = all.map((x) => x.ms).sort((a, b) => a - b);
  return { n, seconds: Math.round((Date.now() - t0) / 1000), requests: samples.length, rps: +(samples.length / ((Date.now() - t0) / 1000)).toFixed(1),
    overall: { p50: Math.round(tot[Math.floor(tot.length * .5)] || 0), p95: Math.round(tot[Math.ceil(tot.length * .95) - 1] || 0), p99: Math.round(tot[Math.ceil(tot.length * .99) - 1] || 0),
      errors: all.filter((x) => x.status !== 200 && x.status !== 409).length, conflicts: all.filter((x) => x.status === 409).length, mb_down: +(samples.reduce((a, x) => a + x.bytes, 0) / 1048576).toFixed(1) },
    tags: summarize(samples) };
}
function cpuFrom(m0, m1) { // node_cpu_seconds_total delta -> busy %
  const parse = (m) => { const o = {}; for (const l of m?.lines || []) { const mm = /^node_cpu_seconds_total\{.*mode="(\w+)".*\} ([\d.e+]+)/.exec(l); if (mm) o[mm[1]] = (o[mm[1]] || 0) + Number(mm[2]); } return o; };
  const a = parse(m0), b = parse(m1); const d = (k) => (b[k] || 0) - (a[k] || 0);
  const total = Object.keys(b).reduce((s, k) => s + d(k), 0); if (!total) return null;
  return { busy_pct: +(100 * (1 - (d("idle") + d("iowait")) / total)).toFixed(1), iowait_pct: +(100 * d("iowait") / total).toFixed(1) };
}
const gauge = (m, name) => { for (const l of m?.lines || []) if (l.startsWith(name)) return Number(l.split(" ").at(-1)); return null; };
const counter = (m, name) => (m?.lines || []).filter((l) => l.startsWith(name)).reduce((a, l) => a + Number(l.split(" ").at(-1)), 0);

async function measured(label, fn) {
  const r0 = await control("stats_reset"); const t0 = Date.now();
  const res = await fn();
  const s = await control("stats"); const secs = (Date.now() - t0) / 1000;
  const m0 = r0.metrics, m1 = s.metrics;
  const server = { cpu: cpuFrom(m0, m1), mem_avail_mb: Math.round((gauge(m1, "node_memory_MemAvailable_bytes") || 0) / 1048576), mem_total_mb: Math.round((gauge(m1, "node_memory_MemTotal_bytes") || 0) / 1048576),
    disk_read_mb: +((counter(m1, "node_disk_read_bytes_total") - counter(m0, "node_disk_read_bytes_total")) / 1048576).toFixed(1),
    disk_write_mb: +((counter(m1, "node_disk_written_bytes_total") - counter(m0, "node_disk_written_bytes_total")) / 1048576).toFixed(1),
    net_tx_mb: +((counter(m1, "node_network_transmit_bytes_total") - counter(m0, "node_network_transmit_bytes_total")) / 1048576).toFixed(1),
    net_rx_mb: +((counter(m1, "node_network_receive_bytes_total") - counter(m0, "node_network_receive_bytes_total")) / 1048576).toFixed(1),
    metrics_status: m1?.status, db: s.db, db_delta: Object.fromEntries(Object.keys(r0.db || {}).map((k) => [k, Number(s.db[k]) - Number(r0.db[k])])), top: s.top.slice(0, 8), secs };
  const row = { label, ...res, server };
  out.results.push(row); writeFileSync("perf-lab-result.json", JSON.stringify(out, null, 1));
  log(label, JSON.stringify({ n: res.n, rps: res.rps, overall: res.overall, cpu: server.cpu, mem: server.mem_avail_mb, wal_mb: +((Number(s.db?.wal_bytes) - Number(r0.db?.wal_bytes)) / 1048576).toFixed(1) }));
  return row;
}

// ---------------- main ----------------
const acc = await control("accounts", { admins: plan.admins ?? 40, viewers: plan.viewers ?? 20 });
log("accounts", acc.accounts.length);
// Real login (PBKDF2 310k) measured separately for 1/5/10/25 parallel users.
if (plan.login_levels) for (const n of plan.login_levels) {
  await measured("login x" + n, async () => {
    samples = [];
    await Promise.all(acc.accounts.slice(1, n + 1).map((a) => call("she-v24-auth", "login", { login_id: a.login_id, password: acc.password }, "", "auth:login")));
    return { n, tags: summarize(samples) };
  });
}
await control("cleanup_sessions");
const ses = (await control("sessions")).sessions.filter((s) => s.login_id !== "lab-super");
const order = [...ses.filter((s) => s.role === "admin"), ...ses.filter((s) => s.role !== "admin")];
for (const tier of plan.tiers) {
  const seeded = await control("seed", tier.data); log("seed", JSON.stringify(seeded));
  out.results.push({ label: "seed " + tier.name, seeded });
  for (const n of tier.levels) {
    const row = await measured(tier.name + " / " + n + " users", () => runLevel(order, n, tier.seconds ?? 60, MIX, tier.opts));
    // Correctness gate: on the first, lightly loaded level every save and summary call must succeed (409 conflicts allowed).
    if (tier === plan.tiers[0] && n === tier.levels[0]) {
      const bad = Object.entries(row.tags || {}).filter(([k, v]) => /save|add|create|stats|edit/.test(k) && Object.keys(v.statuses || {}).some((c) => c !== "200" && c !== "409"));
      if (bad.length) { log("GATE FAILED", JSON.stringify(bad.map(([k, v]) => [k, v.statuses, v.e]))); process.exit(3); }
      log("gate ok");
    }
  }
  if (tier.integrity) { const r = await integrity({ call, control, sessions: order, log, label: tier.name }); out.results.push({ label: tier.name + " / integrity", integrity: r }); writeFileSync("perf-lab-result.json", JSON.stringify(out, null, 1)); }
  for (const x of tier.extreme || []) {
    if (x === "upload_plus_24") await measured(tier.name + " / excel upload 2000 + 24 users", async () => {
      const uploader = new VU(order[0], 0); const up = (async () => { await sleep(5000); await uploader.rosterAdd(2000, "excel:upload2000"); })();
      const res = await runLevel(order.slice(1), 24, tier.seconds ?? 60, MIX); await up; res.tags = { ...res.tags, ...summarize(samples.filter((s) => s.tag.startsWith("excel"))) }; return res;
    });
    if (x === "edu_concurrent") await measured(tier.name + " / 10 admins edit education at once", () => runLevel(order, 10, 40, [["edu_edit", 1]], { think_ms: 500 }));
    if (x === "roster_concurrent") await measured(tier.name + " / 10 admins edit roster at once", () => runLevel(order, 10, 40, [["roster_edit1", 1]], { think_ms: 500 }));
    if (x === "stats_plus_save") await measured(tier.name + " / stats + roster save mixed", () => runLevel(order, 20, 40, [["stats", 1], ["roster_edit1", 1]], { think_ms: 500 }));
    if (x === "reconnect_burst") await measured(tier.name + " / 25 users reconnect burst", async () => {
      samples = []; const vus = order.slice(0, 25).map((s, i) => new VU(s, i));
      await Promise.all(vus.map((v) => Promise.all([v.task("home"), v.rosterRow(), v.eduRow(), v.riskSearch()])));
      const first = summarize(samples); samples = [];
      await Promise.all(vus.map((v) => Promise.all([v.task("home"), v.rosterRow(), v.eduRow(), v.riskSearch()])));
      return { n: 25, tags: { ...Object.fromEntries(Object.entries(first).map(([k, v]) => ["cold " + k, v])), ...Object.fromEntries(Object.entries(summarize(samples)).map(([k, v]) => ["warm " + k, v])) } };
    });
  }
}
await control("cleanup_sessions");
out.finished = new Date().toISOString();
writeFileSync("perf-lab-result.json", JSON.stringify(out, null, 1));
log("done");

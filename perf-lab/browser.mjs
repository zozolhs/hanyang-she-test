// perf-lab browser measurement. Serves a given checkout as https://zozolhs.github.io/hanyang-she-test/
// (so CORS/CSP behave as in production) with the API host swapped to the preview branch.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = process.argv[2] || ".";
const LABEL = process.argv[3] || "current";
const LONG_MINUTES = Number(process.argv[4] || 0);
const PROFILE = process.env.LAB_PROFILE === "true";
const SEED = process.argv[5] && process.argv[5] !== "null" ? JSON.parse(process.argv[5]) : null;
const BRANCH = "suwknpvjsolfkzvpaogw", PROD = "ahmqthuympannqsrszvv";
const SITE = "https://zozolhs.github.io/hanyang-she-test/";
const BASE = "https://" + BRANCH + ".supabase.co/functions/v1/";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon" };
const results = { label: LABEL, root: ROOT, runs: [] };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function oidc() { const u = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL); u.searchParams.set("audience", "ehs-perf-lab"); return (await (await fetch(u, { headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } })).json()).value; }
async function control(action, body = {}) { const r = await fetch(BASE + "lab-control", { method: "POST", headers: { Authorization: "Bearer " + await oidc(), "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }); return r.json(); }

const MODULES = [
  ["main", "index.html", "body.she-portal-active"],
  ["roster", "roster.html", "#dataTable"],
  ["education", "dashboard.html", "#calendarGrid"],
  ["risk", "risk.html?view=risk", "#searchInput"],
  ["health", "health_menu.html", "#menu"],
  ["health_check", "health_check.html", "#hcSearchInput"],
  ["nonconformity", "nonconformity.html", "#listing"],
  ["statistics", "statistics.html", "#app"],
  ["safety", "safety_menu.html", "#menu"],
];
async function newContext(browser, mobile) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1920, height: 1080 } });
  await ctx.route(SITE + "**", async (route) => {
    const url = new URL(route.request().url()); let p = decodeURIComponent(url.pathname.replace("/hanyang-she-test/", "")) || "index.html";
    const file = join(ROOT, p);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
    let body = readFileSync(file); const ext = extname(p);
    if ([".html", ".js", ".css"].includes(ext)) body = Buffer.from(body.toString("utf8").replaceAll(PROD, BRANCH));
    return route.fulfill({ status: 200, body, headers: { "Content-Type": types[ext] || "application/octet-stream", "Cache-Control": "max-age=600" } });
  });
  await ctx.route(/posthog|i\.posthog/, (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript(() => {
    window.__lt = { count: 0, total: 0, max: 0 };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { __lt.count++; __lt.total += e.duration; __lt.max = Math.max(__lt.max, e.duration); } }).observe({ type: "longtask", buffered: true }); } catch {}
  });
  return ctx;
}
async function sample(page) {
  return page.evaluate(() => ({ lt_count: __lt.count, lt_total: Math.round(__lt.total), lt_max: Math.round(__lt.max), heap_mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, dom: document.getElementsByTagName("*").length }));
}
async function visit(page, cdp, name, path, sel) {
  const reqs = []; const onReq = (r) => { if (r.url().includes(BRANCH)) reqs.push(r.url()); }; page.on("request", onReq);
  const t = performance.now(); let ok = true;
  try { await page.goto(SITE + path, { waitUntil: "domcontentloaded", timeout: 45000 }); await page.locator(sel).first().waitFor({ state: "attached", timeout: 45000 }); await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {}); } catch { ok = false; }
  const ms = Math.round(performance.now() - t); page.off("request", onReq);
  const m = await sample(page).catch(() => ({}));
  const perf = await cdp.send("Performance.getMetrics").then((x) => Object.fromEntries(x.metrics.map((k) => [k.name, k.value]))).catch(() => ({}));
  return { name, ok, ms, api_calls: reqs.length, ...m, script_ms: Math.round((perf.ScriptDuration || 0) * 1000), layout_ms: Math.round((perf.LayoutDuration || 0) * 1000), listeners: perf.JSEventListeners, nodes: perf.Nodes };
}
async function interact(page, name) {
  const out = {};
  try { return await interactInner(page, name, out); } catch (e) { out.interact_error = String(e).slice(0, 80); return out; }
}
async function interactInner(page, name, out) {
  if (name === "roster") {
    const box = page.locator("#searchInput:visible").first();
    if (await box.count()) { const t = performance.now(); await box.fill("김", { timeout: 5000 }); await page.waitForTimeout(50); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); out.search_ms = Math.round(performance.now() - t);
      const t2 = performance.now(); await box.fill(""); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); out.search_clear_ms = Math.round(performance.now() - t2); }
    const th = page.locator("#dataTable th").nth(2);
    if (await th.count()) { const t = performance.now(); await th.click({ timeout: 5000 }).catch(() => {}); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); out.sort_ms = Math.round(performance.now() - t); }
  }
  if (name === "risk") {
    const box = page.locator("#searchInput").first();
    if (await box.count()) { const t = performance.now(); await box.fill("추락", { timeout: 5000 }); await box.press("Enter").catch(() => {}); await page.waitForTimeout(100); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); out.search_ms = Math.round(performance.now() - t); }
  }
  return out;
}

// CPU profile of one module's first visit: self time aggregated by function and script.
async function profileVisit(page, cdp, name, path, sel) {
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start");
  const v = await visit(page, cdp, name, path, sel); Object.assign(v, await interact(page, name));
  const { profile } = await cdp.send("Profiler.stop");
  const self = new Map(); const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) || 0) + (profile.timeDeltas[i] || 0));
  for (const n of profile.nodes) { const us = dt.get(n.id) || 0; if (!us) continue; const f = n.callFrame; const key = (f.functionName || "(anon)") + " " + (f.url || "").split("/").pop().split("?")[0] + ":" + (f.lineNumber + 1); self.set(key, (self.get(key) || 0) + us); }
  v.top_self_ms = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, us]) => [k, Math.round(us / 1000)]);
  return v;
}
async function session(browser, acc, mobile, label) {
  const ctx = await newContext(browser, mobile); const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (mobile) { await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8 * 4, uploadThroughput: 750e3 / 8 * 4 }); }
  const run = { label, mobile, steps: [], console: [] };
  page.on("dialog", (d) => { run.console.push("dialog: " + d.message().slice(0, 120)); d.accept().catch(() => {}); });
  page.on("console", (m) => { if (run.console.length < 40 && ["error", "warning"].includes(m.type())) run.console.push(m.type() + ": " + m.text().slice(0, 200)); });
  page.on("pageerror", (e) => { if (run.console.length < 40) run.console.push("pageerror: " + String(e).slice(0, 200)); });
  page.on("response", (r) => { if (r.url().includes(BRANCH) && r.status() !== 200 && run.console.length < 40) run.console.push("http " + r.status() + " " + r.url().slice(-60)); });
  page.on("requestfailed", (r) => { if (run.console.length < 40) run.console.push("failed " + r.url().slice(0, 100) + " " + (r.failure()?.errorText || "")); });
  const t = performance.now();
  await page.goto(SITE + "index.html", { waitUntil: "domcontentloaded" });
  await page.locator("#sheGateName").fill(acc.login_id); await page.locator("#sheGateBirth").fill(acc.password);
  const t1 = performance.now(); await page.locator("#sheGateSubmit").click();
  let ok = true; try { await page.waitForFunction(() => document.body.classList.contains("she-portal-active"), {}, { timeout: 45000 }); } catch { ok = false; }
  if (!ok) { await page.screenshot({ path: "perf-lab-login-" + label + ".png" }).catch(() => {}); log("login failed", JSON.stringify(run.console), await page.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => "")); }
  run.steps.push({ name: "login", ok, ms: Math.round(performance.now() - t1), page_to_portal_ms: Math.round(performance.now() - t), ...(await sample(page)) });
  for (const pass of ["first", "reenter"]) for (const [name, path, sel] of MODULES) {
    const v = await visit(page, cdp, name, path, sel); v.pass = pass; Object.assign(v, await interact(page, name)); run.steps.push(v);
    log(label, pass, name, v.ok, v.ms + "ms", "calls", v.api_calls, "lt", v.lt_total, "heap", v.heap_mb);
  }
  results.runs.push(run); writeFileSync("perf-lab-browser-" + LABEL + ".json", JSON.stringify(results, null, 1));
  return { ctx, page, cdp };
}

const acc = await control("accounts", { admins: 40, viewers: 20 });
if (SEED) { results.seed = await control("seed", SEED); log("seed", JSON.stringify(results.seed)); }
const admin = { login_id: "lab-admin-39", password: acc.password };
const browser = await chromium.launch({ args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"] });
const REPEAT = Math.max(1, Number(process.env.LAB_REPEAT || 1));
for (let k = 0; k < REPEAT; k++) {
  const sfx = REPEAT > 1 ? "#" + (k + 1) : "";
  await (await session(browser, admin, false, "desktop" + sfx)).ctx.close();
  await (await session(browser, { login_id: "lab-admin-38", password: acc.password }, true, "mobile-4xcpu" + sfx)).ctx.close();
}
if (PROFILE) for (const mobile of [false, true]) {
  const ctx = await newContext(browser, mobile); const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page); await cdp.send("Performance.enable");
  page.on("dialog", (d) => d.accept().catch(() => {}));
  if (mobile) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto(SITE + "index.html", { waitUntil: "domcontentloaded" });
  await page.locator("#sheGateName").fill("lab-admin-34"); await page.locator("#sheGateBirth").fill(acc.password); await page.locator("#sheGateSubmit").click();
  await page.waitForFunction(() => document.body.classList.contains("she-portal-active"), {}, { timeout: 60000 }).catch(() => {});
  results.profiles = results.profiles || [];
  for (const [name, path, sel] of MODULES) { const v = await profileVisit(page, cdp, name, path, sel); v.mobile = mobile; results.profiles.push(v); log("profile", mobile ? "mobile" : "desktop", name, JSON.stringify(v.top_self_ms.slice(0, 8))); }
  writeFileSync("perf-lab-browser-" + LABEL + ".json", JSON.stringify(results, null, 1)); await ctx.close();
}
if (LONG_MINUTES > 0) { // long-run module cycling: memory growth / listener / DOM leak detection
  const { page, cdp } = await session(browser, { login_id: "lab-admin-37", password: acc.password }, false, "long-run");
  const stop = Date.now() + LONG_MINUTES * 60000; const trace = []; let cycle = 0;
  while (Date.now() < stop) {
    for (const [name, path, sel] of MODULES) { const v = await visit(page, cdp, name, path, sel); if (name === "main") { await cdp.send("HeapProfiler.collectGarbage").catch(() => {}); const m = await sample(page); trace.push({ cycle, min: Math.round((Date.now() - stop) / 60000 + LONG_MINUTES), heap_mb: m.heap_mb, dom: m.dom, listeners: v.listeners, nodes: v.nodes, ms: v.ms }); } }
    if (cycle % 10 === 0) log("long", JSON.stringify(trace.at(-1))); cycle++;
    results.long = trace; writeFileSync("perf-lab-browser-" + LABEL + ".json", JSON.stringify(results, null, 1));
  }
}
await browser.close();
log("browser done");

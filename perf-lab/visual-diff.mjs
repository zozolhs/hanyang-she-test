// perf-lab visual equivalence check: renders the same page from two checkouts (A = before, B = after)
// against the preview branch with the same account/data, then compares the computed style and box of
// every element plus a screenshot pixel count. Used to prove a CSS delivery change looks identical.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";

const [A, B] = [process.argv[2], process.argv[3]];
const PAGES = JSON.parse(process.argv[4] || '["risk.html?view=risk"]');
const SEED = process.argv[5] && process.argv[5] !== "null" ? JSON.parse(process.argv[5]) : null;
const BRANCH = "suwknpvjsolfkzvpaogw", PROD = "ahmqthuympannqsrszvv";
const SITE = "https://zozolhs.github.io/hanyang-she-test/";
const BASE = "https://" + BRANCH + ".supabase.co/functions/v1/";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon" };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
async function oidc() { const u = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL); u.searchParams.set("audience", "ehs-perf-lab"); return (await (await fetch(u, { headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } })).json()).value; }
async function control(action, body = {}) { const r = await fetch(BASE + "lab-control", { method: "POST", headers: { Authorization: "Bearer " + await oidc(), "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }); return r.json(); }

const PROPS = ["display", "position", "top", "left", "width", "height", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "color", "background-color", "background-image", "border-top-width", "border-top-color", "border-top-style", "border-radius", "box-shadow", "font-size", "font-weight", "font-family", "line-height", "letter-spacing",
  "text-align", "flex-direction", "justify-content", "align-items", "gap", "grid-template-columns", "opacity", "visibility", "z-index", "overflow-x", "overflow-y", "white-space", "transform", "cursor", "outline-style"];

async function render(root, page_, mobile, acc) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1600, height: 1000 } });
  await ctx.route(SITE + "**", async (route) => {
    const url = new URL(route.request().url()); const p = decodeURIComponent(url.pathname.replace("/hanyang-she-test/", "")) || "index.html";
    const file = join(root, p); if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
    let body = readFileSync(file); const ext = extname(p);
    if ([".html", ".js", ".css"].includes(ext)) body = Buffer.from(body.toString("utf8").replaceAll(PROD, BRANCH));
    return route.fulfill({ status: 200, body, headers: { "Content-Type": types[ext] || "application/octet-stream" } });
  });
  await ctx.route(/posthog/, (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage(); const diag = [];
  // Lab accounts already hold sessions from the load test; accept the "sign in here instead" confirm.
  page.on("dialog", (d) => { diag.push("dialog: " + d.message().slice(0, 120)); d.accept().catch(() => {}); });
  page.on("console", (m) => { if (diag.length < 30 && ["error", "warning"].includes(m.type())) diag.push(m.type() + ": " + m.text().slice(0, 200)); });
  page.on("pageerror", (e) => diag.push("pageerror: " + String(e).slice(0, 200)));
  page.on("response", (r) => { if (!r.ok() && diag.length < 30) diag.push("http " + r.status() + " " + r.url().slice(0, 120)); });
  page.on("requestfailed", (r) => diag.push("failed " + r.url().slice(0, 120) + " " + (r.failure()?.errorText || "")));
  await page.goto(SITE + "index.html", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  for (let attempt = 1; ; attempt++) {
    await page.locator("#sheGateName").fill(acc.login_id); await page.locator("#sheGateBirth").fill(acc.password); await page.locator("#sheGateSubmit").click();
    try { await page.waitForFunction(() => document.body.classList.contains("she-portal-active"), {}, { timeout: 60000 }); break; }
    catch (e) { log("login failed", attempt, root, JSON.stringify(diag), (await page.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => "")).replace(/\s+/g, " ")); await page.screenshot({ path: "perf-lab-visual-loginfail-" + attempt + ".png" }).catch(() => {}); if (attempt >= 3) throw e; await page.goto(SITE + "index.html", { waitUntil: "domcontentloaded" }); }
  }
  await page.goto(SITE + page_, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}" });
  await page.waitForTimeout(3000);
  const snap = async (tag) => ({ tag, styles: await page.evaluate((props) => {
    const out = []; const all = document.querySelectorAll("body *");
    all.forEach((el, i) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      out.push({ k: el.tagName + (el.id ? "#" + el.id : "") + "|" + i, cls: (el.getAttribute("class") || "").slice(0, 120), box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v)), s: props.map((p) => cs.getPropertyValue(p)) }); });
    return out; }, PROPS), shot: await page.screenshot({ fullPage: true }) });
  const snaps = [await snap("loaded")];
  const box = page.locator("#searchInput").first();
  if (await box.count()) { await box.fill("추락").catch(() => {}); await box.press("Enter").catch(() => {}); await page.waitForTimeout(2500); snaps.push(await snap("search")); }
  await browser.close();
  return snaps;
}
function compare(a, b) {
  const diffs = []; let elems = 0;
  const mb = new Map(b.styles.map((x) => [x.k, x]));
  for (const x of a.styles) { elems++; const y = mb.get(x.k); if (!y) { diffs.push({ k: x.k, missing: true }); continue; }
    const d = PROPS.map((p, i) => x.s[i] !== y.s[i] ? p + ": " + x.s[i] + " -> " + y.s[i] : null).filter(Boolean);
    if (x.box.join() !== y.box.join()) d.push("box " + x.box + " -> " + y.box);
    if (d.length) diffs.push({ k: x.k, cls: x.cls, d: d.slice(0, 6) }); }
  return { elements_a: a.styles.length, elements_b: b.styles.length, differing: diffs.length, sample: diffs.slice(0, 25), shot_bytes_equal: Buffer.compare(a.shot, b.shot) === 0, shot_sizes: [a.shot.length, b.shot.length] };
}

const acc = await control("accounts", { admins: 40, viewers: 20 });
if (SEED) log("seed", JSON.stringify(await control("seed", SEED)));
const report = [];
for (const p of PAGES) for (const mobile of [false, true]) {
  const user = { login_id: mobile ? "lab-admin-36" : "lab-admin-35", password: acc.password };
  const ra = await render(A, p, mobile, user); const rb = await render(B, p, mobile, user);
  for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
    const c = compare(ra[i], rb[i]); c.page = p; c.mobile = mobile; c.state = ra[i].tag; report.push(c);
    writeFileSync(`perf-lab-visual-${mobile ? "m" : "d"}-${ra[i].tag}-A.png`, ra[i].shot); writeFileSync(`perf-lab-visual-${mobile ? "m" : "d"}-${ra[i].tag}-B.png`, rb[i].shot);
    log(p, mobile ? "mobile" : "desktop", ra[i].tag, "elements", c.elements_a, "/", c.elements_b, "differing", c.differing, "pixels-identical", c.shot_bytes_equal);
  }
}
writeFileSync("perf-lab-visual.json", JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 60000));

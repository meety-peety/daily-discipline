import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SHOTS = process.env.SHOTS || "/opt/cursor/artifacts";
const PORT = 8783;

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end("no"); return; }
        const ext = path.extname(file);
        res.writeHead(200, { "Content-Type": ext === ".html" ? "text/html" : ext === ".json" ? "application/json" : "application/octet-stream", "Cache-Control": "no-store" });
        res.end(data);
      });
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

const env = (v) => ({ t: 1, v: JSON.stringify(v) });
function fixture() {
  const tick = Array(23).fill(true);
  return {
    _rev: 1,
    "nn-v1:sununit": { t: 1, v: '"in"' },
    "nn-v1:sun:2026-11-15": env({ t: tick, u: "in", v: { weight_kg: 73.5, waist_cm: 86.868, bicep_r_cm: 34.29, neck_cm: 36.0, avg_hrv_ms: 38, avg_rhr_bpm: 62 } }),
    "nn-v1:sun:2026-11-22": env({ t: tick, u: "in", v: { weight_kg: 73.4, waist_cm: 86.614, bicep_r_cm: 34.29, avg_steps: 8261, notes: "ok" } }),
    "nn-v1:sun:2026-11-29": env({ t: tick, u: "in", v: { weight_kg: 72.95, waist_cm: 86.36 } })
  };
}

/**
 * v43 Sunday grey hints. Every empty Sunday box shows the latest EARLIER Sunday that has that field as a placeholder
 * (tape converted cm -> in like the stored-value display), plus a small "last:" line. Placeholders are never saved.
 * Never calls the live sync host; no POSTs. Run: node test/sunday-hints.mjs  (SHOT=/path.png saves a screenshot)
 */
async function main() {
  const bin = process.env.STORE ? JSON.parse(fs.readFileSync(process.env.STORE, "utf8")) : fixture();
  const before = JSON.stringify(bin);
  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US" });
  let posts = 0;
  await context.route("https://api.npoint.io/**", async (route) => {
    if (route.request().method() !== "GET") { posts++; await route.abort(); return; }
    await route.fulfill({ status: 200, contentType: "application/json", body: before });
  });
  const seed = Object.entries(bin).filter(([k, v]) => k.startsWith("nn-v1:") && v && typeof v.v === "string").map(([k, v]) => [k, v.v]);
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem("nn-sh-seeded")) return;
    for (const [k, v] of entries) localStorage.setItem(k, v);
    sessionStorage.setItem("nn-sh-seeded", "1");
  }, seed);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  const dumpSun = () => page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^nn-v1:sun/.test(k)) o[k] = localStorage.getItem(k); } return o; });
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#sunday", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("p-sunday").classList.contains("on") && document.querySelector("#sList .sinl"));
  const ver = await page.evaluate(() => (document.getElementById("appVer") || {}).textContent || "");
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  if (!ver.includes(want)) throw new Error("version " + ver);
  const stored0 = await dumpSun();

  async function view(d) {
    await page.evaluate((d) => { const p = document.getElementById("sPick"); p.value = d; p.dispatchEvent(new Event("change")); }, d);
    await page.waitForFunction((d) => document.getElementById("sPick").value === d, d);
    return page.evaluate(() => {
      const o = {};
      document.querySelectorAll("#sList input[data-k]").forEach((x) => { o[x.dataset.k] = { v: x.value, ph: x.placeholder }; });
      o._last = [...document.querySelectorAll("#sList .slast")].map((x) => x.textContent);
      return o;
    });
  }
  const eq = (a, b, m) => { if (a !== b) throw new Error(m + ": got " + JSON.stringify(a) + " want " + JSON.stringify(b)); };

  // Nov 29: typed values win; empty fields hint from the latest earlier Sunday that HAS the field
  const n29 = await view("2026-11-29");
  eq(n29.weight_kg.v, "72.95", "Nov29 weight value"); eq(n29.weight_kg.ph, "73.4", "Nov29 weight hint");
  eq(n29.waist_cm.v, "34.0", "Nov29 waist value");
  eq(n29.bicep_r_cm.v, "", "Nov29 bicep empty"); eq(n29.bicep_r_cm.ph, "13.5", "Nov29 bicep hint (34.29 cm -> in)");
  eq(n29.neck_cm.ph, "14.2", "Nov29 neck hint skips Nov22 (no neck) to Nov15");
  eq(n29.avg_steps.ph, "8261", "Nov29 steps hint"); eq(n29.avg_hrv_ms.ph, "38", "HRV hint"); eq(n29.avg_rhr_bpm.ph, "62", "RHR hint");
  eq(n29.calf_l_cm.ph, "—", "no history -> dash");
  if (!n29._last.some((t) => /last: 13\.5 in/.test(t) && /Nov 22/.test(t))) throw new Error("last label " + n29._last);
  if (!n29._last.some((t) => /38 ms HRV · 62 bpm RHR/.test(t))) throw new Error("hrv last label " + n29._last);

  // Earliest Sunday: nothing earlier -> no hints. Later new Sunday: hints from Nov 29 (never from itself or later)
  const n15 = await view("2026-11-15");
  eq(n15.weight_kg.ph, "—", "Nov15 weight no earlier"); eq(n15._last.length, 0, "Nov15 no last labels");
  const d6 = await view("2026-12-06");
  eq(d6.weight_kg.v, "", "Dec6 empty"); eq(d6.weight_kg.ph, "72.95", "Dec6 weight hint"); eq(d6.waist_cm.ph, "34.0", "Dec6 waist hint");
  const n22 = await view("2026-11-22");
  eq(n22.weight_kg.ph, "73.5", "Nov22 hint ignores later Nov29");

  await view("2026-12-06");
  if (process.env.SHOT) { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: process.env.SHOT, fullPage: true }); }

  const stored1 = await dumpSun();
  if (JSON.stringify(stored0) !== JSON.stringify(stored1)) throw new Error("Sunday records changed in storage: " + JSON.stringify(Object.keys(stored1).filter((k) => stored0[k] !== stored1[k])));
  if (posts) throw new Error("sync POST attempted: " + posts);
  if (errors.length) throw new Error("page errors: " + errors.join(" | "));
  console.log(JSON.stringify({ ok: true, version: want, nov29: { bicep: n29.bicep_r_cm.ph, neck: n29.neck_cm.ph, weight: n29.weight_kg.ph }, dec6: d6.weight_kg.ph, posts }));
  await browser.close();
  server.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

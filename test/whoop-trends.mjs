/**
 * v41 WHOOP-style Trends. Every Sunday record plots (weight and WHOOP steps were stuck on Oct 31 before),
 * daily WHOOP steps from the Sunday notes become labelled W bars, tape shows in inches (stored cm untouched),
 * line charts carry a label on each point and a dashed AVG line. Never calls the live sync host; no POSTs.
 * Run: node test/whoop-trends.mjs            (built-in fixture shaped like the real store)
 *      STORE=/path/snapshot.json SHOTS=/dir node test/whoop-trends.mjs   (real snapshot, saves 390px screenshots)
 */
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SHOTS = process.env.SHOTS || "/opt/cursor/artifacts";
const PORT = 8781;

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
    "nn-v1:sun:2026-11-01": env({ t: tick, u: "in", v: { weight_kg: 72.65, waist_cm: 88.9, bicep_r_cm: 33.528, avg_steps: 5074, avg_calories_burned: 1944, notes: "Good." } }),
    "nn-v1:sun:2026-11-08": env({ t: tick, u: "in", v: { weight_kg: 72.5, waist_cm: 87.122, bicep_r_cm: 33.528, avg_steps: 6189, avg_calories_burned: 2079, notes: "WHOOP Nov 2–8" } }),
    "nn-v1:sun:2026-11-15": env({ t: tick, u: "in", v: { weight_kg: 73.5, waist_cm: 86.868, bicep_r_cm: 34.29, avg_steps: 5992, notes: "Daily steps Mon–Sat 4664, 7847, 6276, 7520, 6914, 2728. No calories." } }),
    "nn-v1:sun:2026-11-22": env({ t: tick, u: "in", v: { weight_kg: 73.4, waist_cm: 86.614, bicep_r_cm: 34.29, avg_steps: 8261, avg_calories_burned: 2187, notes: "Daily steps Sun–Sat 7589, 7355, 8124, 8535, 8497, 9466, 7787. Daily calories 1734, 2043, 2474, 2617, 2083, 2168, 2219." } })
  };
}

async function main() {
  const real = !!process.env.STORE;
  const bin = real ? JSON.parse(fs.readFileSync(process.env.STORE, "utf8")) : fixture();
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
    if (sessionStorage.getItem("nn-wt-seeded")) return;
    for (const [k, v] of entries) localStorage.setItem(k, v);
    sessionStorage.setItem("nn-wt-seeded", "1");
  }, seed);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  const stored0 = await (async () => {
    await page.goto("http://127.0.0.1:" + PORT + "/index.html#trends", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__nn && document.querySelector("#bodyArea .drow"));
    return page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^nn-v1:sun/.test(k)) o[k] = localStorage.getItem(k); } return o; });
  })();
  const ver = await page.evaluate(() => (document.getElementById("appVer") || {}).textContent || "");
  if (!ver.includes(JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v)) throw new Error("version " + ver);
  const tape = await page.evaluate(() => {
    const r = [...document.querySelectorAll("#bodyArea .drow")].find((b) => b.dataset.m === "waist");
    return { txt: r.innerText, hdr: [...document.querySelectorAll("#bodyArea .drg")].map((x) => x.textContent).join("|") };
  });
  if (!/34\.1/.test(tape.txt) || !/\bin\b/.test(tape.txt) || /cm/.test(tape.txt)) throw new Error("waist row not in inches: " + tape.txt);
  if (!/inches/.test(tape.hdr)) throw new Error("tape header " + tape.hdr);

  async function open(slug, range) {
    await page.evaluate((s) => { location.hash = "trends/" + s; }, slug);
    await page.waitForFunction((s) => document.getElementById("p-tview").classList.contains("on") && document.getElementById("tvSel").value === s, slug);
    if (range) await page.locator('#tvSeg button[data-r="' + range + '"]').click();
    return page.evaluate(() => ({
      avg: document.getElementById("tvAvg").innerText.replace(/\s+/g, " "),
      pill: document.getElementById("tvPill").innerText,
      range: document.getElementById("tvRange").innerText,
      seg: [...document.querySelectorAll("#tvSeg button")].map((b) => b.dataset.r + (b.classList.contains("on") ? "*" : "")).join(","),
      ins: document.getElementById("tvInsight").innerText,
      n: +document.querySelector("#tvChart svg").dataset.n,
      labels: [...document.querySelectorAll("#tvChart .tvlab")].map((t) => t.textContent),
      bars: document.querySelectorAll("#tvChart .tvbar").length,
      avgLine: !!document.querySelector("#tvChart .tvavgl"),
      band: /TYPICAL RANGE/.test(document.getElementById("tvChart").innerHTML),
      rows: document.getElementById("tvAll").querySelectorAll(".tvr").length
    }));
  }
  async function shot(name) { fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: path.join(SHOTS, name), fullPage: true }); }

  const wt = await open("weight");
  if (wt.seg !== "W,M*,6M") throw new Error("weight default range " + wt.seg);
  if (wt.n < 4) throw new Error("weight still plots too few points: " + JSON.stringify(wt));
  if (!wt.labels.includes("73.4") || !wt.labels.includes("72.5")) throw new Error("weight labels " + wt.labels);
  if (!wt.avgLine || wt.band) throw new Error("weight avg line/band");
  if (!/lbs/.test(wt.avg) || !/kg/.test(wt.avg)) throw new Error("weight avg " + wt.avg);
  if (!/^Your /.test(wt.ins)) throw new Error("weight insight " + wt.ins);
  await shot("trends-weight.png");

  const st = await open("steps");
  if (st.seg !== "W*,M,6M") throw new Error("steps default range " + st.seg);
  if (st.range !== "NOV 15 - NOV 21, 26") throw new Error("steps week " + st.range);
  if (st.bars !== 7 || st.labels.join(",") !== "7,589,7,355,8,124,8,535,8,497,9,466,7,787") throw new Error("steps daily bars " + JSON.stringify(st));
  if (!/▲/.test(st.pill) || !/prior week/.test(st.pill)) throw new Error("steps pill " + st.pill);
  if (!/above last week's average/.test(st.ins)) throw new Error("steps insight " + st.ins);
  await shot("trends-steps.png");
  const stM = await open("steps", "M");
  if (stM.bars < 4) throw new Error("steps month bars " + JSON.stringify(stM));

  const ws = await open("waist");
  if (ws.n < 4 || !ws.labels.includes("34.1") || !ws.labels.includes("35.0")) throw new Error("waist inches labels " + JSON.stringify(ws));
  if (!/in/.test(ws.avg) || /cm/.test(ws.avg)) throw new Error("waist avg " + ws.avg);
  if (!/▼/.test(ws.pill) || !/\bg\b/.test(await page.evaluate(() => document.querySelector("#tvPill .tvpill").className))) throw new Error("waist pill not green-down " + ws.pill);
  await shot("trends-waist.png");

  const cal = await open("calories");
  if (cal.bars !== 7) throw new Error("calorie daily bars " + JSON.stringify(cal));

  // Sunday screen + copy template in inches
  await page.evaluate(() => { location.hash = "sunday"; });
  await page.waitForFunction(() => document.getElementById("p-sunday").classList.contains("on"));
  const sun = await page.evaluate(() => [...document.querySelectorAll("#sList .sinl")].filter((l) => { const k = l.querySelector("input").dataset.k; return /_cm$/.test(k) && k !== "height_cm"; }).map((l) => l.querySelector("span").textContent));
  if (!sun.length || sun.some((u) => u !== "in")) throw new Error("sunday tape units " + sun);

  const stored1 = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^nn-v1:sun/.test(k)) o[k] = localStorage.getItem(k); } return o; });
  if (JSON.stringify(stored0) !== JSON.stringify(stored1)) throw new Error("Sunday records changed in storage");
  if (posts) throw new Error("sync POST attempted: " + posts);
  if (errors.length) throw new Error("page errors: " + errors.join(" | "));
  console.log(JSON.stringify({ ok: true, real, version: "2026.10.31-41", weight: { n: wt.n, labels: wt.labels, avg: wt.avg, pill: wt.pill }, steps: { range: st.range, pill: st.pill, ins: st.ins }, waist: { labels: ws.labels, avg: ws.avg, pill: ws.pill }, posts }));
  await browser.close();
  server.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

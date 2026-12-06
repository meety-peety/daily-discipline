import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const ART = "/opt/cursor/artifacts";
const PORT = 8785;

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end("no"); return; }
        const ext = path.extname(file);
        const type = ext === ".html" ? "text/html" : ext === ".json" ? "application/json" : "application/octet-stream";
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
        res.end(data);
      });
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

const ROSTER = {
  push: "incline-db-press,smith-flat-press,seated-db-shoulder-press,lateral-raises,rope-pushdown,overhead-triceps-extension,cable-reverse-fly,incline-walk",
  pull: "lat-pulldown,chest-supported-row,seated-cable-row,face-pulls,lateral-raises,cable-bar-curl,hammer-curl,lying-leg-raise,bodyweight-crunch,plank,bicycle-crunch",
  legs: "smith-squat,romanian-deadlift,heels-elevated-goblet-squat,cable-leg-curl,smith-calf-raise,incline-walk",
  upper: "smith-incline-press,lat-pulldown,lateral-raises,cable-reverse-fly,superset-cable-bar-curl,superset-rope-pushdown,incline-db-curl,overhead-triceps-extension,incline-walk,lying-leg-raise,bodyweight-crunch,plank,bicycle-crunch",
  lower: "bulgarian-split-squat,hip-thrust,cable-leg-extension,cable-leg-curl,lateral-raises,lying-leg-raise,bodyweight-crunch,plank,bicycle-crunch"
};
const NEW = { pull: [["cable-bar-curl", 4, "10-12", /Targets:\s*Biceps$/]],
  upper: [["superset-cable-bar-curl", 4, "12", /Targets:\s*Biceps$/], ["superset-rope-pushdown", 4, "12", /Triceps/], ["incline-db-curl", 2, "10-12", /Biceps \(long head\)/]] };
// Old logs keep their session label: inferred plans for these logs must not change with the added exercises.
const s = (w, r) => ({ s: [[String(w), String(r)]], d: true });
const LOGS = {
  "2026-11-24": { plan: "push", ex: { "incline-db-press": s(40, 8), "smith-flat-press": s(50, 8), "seated-db-shoulder-press": s(30, 8), "lateral-raises": s(20, 12), "rope-pushdown": s(60, 12), "overhead-triceps-extension": s(40, 12) } },
  "2026-11-27": { plan: "upper", ex: { "smith-incline-press": s(80, 6), "lat-pulldown": s(220, 10), "lateral-raises": s(25, 8), "cable-reverse-fly": s(20, 10), "superset-db-curl": s(25, 12), "superset-rope-pushdown": s(70, 12) } },
  "2026-11-16": { plan: "lower", ex: { "bulgarian-split-squat": s(25, 10), "hip-thrust": s(135, 10), "cable-leg-extension": s(30, 12), "cable-leg-curl": s(30, 12) } },
  "2026-11-25": { plan: "pull", ex: { "lat-pulldown": s(200, 8), "chest-supported-row": s(40, 8), "lateral-raises": s(20, 12), "db-curl": s(25, 10), "hammer-curl": s(25, 12) } }
};
const INFER = { "2026-11-24": "push", "2026-11-27": "upper", "2026-11-16": "lower", "2026-11-25": "pull" };

/**
 * v45 program change: swap Dumbbell curl to Cable bar curl.
 * Pull + Abs: db-curl 4x10-12 -> cable-bar-curl 4x10-12 (low pulley, straight or EZ bar).
 * Upper + Abs: superset-db-curl 4x12 -> superset-cable-bar-curl 4x12, still paired with rope pushdown.
 * Hammer curl, incline DB curl, and all triceps work stay. Retired db-curl and superset-db-curl
 * ids stay in EXINFO so old logs still render in Trends, and inferred sessions stay the same.
 * Never calls the live sync host.
 * Run: node test/program-v45.mjs     (SHOTS=/dir saves pull-v45.png and upper-v45.png)
 */
async function main() {
  const server = await serve();
  let bin = { _rev: 1 };
  for (const d in LOGS) bin["nn-v1:wo:" + d] = { t: 1, v: JSON.stringify(LOGS[d]) };
  const before = JSON.stringify(bin);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  let posts = 0;
  await context.route("https://api.npoint.io/**", async (route) => {
    if (route.request().method() !== "GET") { posts++; await route.abort(); return; }
    await route.fulfill({ status: 200, contentType: "application/json", body: before });
  });
  await context.addInitScript((logs) => {
    if (sessionStorage.getItem("nn-p45-seeded")) return;
    for (const d in logs) localStorage.setItem("nn-v1:wo:" + d, JSON.stringify(logs[d]));
    sessionStorage.setItem("nn-p45-seeded", "1");
  }, LOGS);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#workout", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("woSession"));
  const ver = await page.evaluate(() => document.getElementById("appVer").textContent);
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  if (!ver.includes(want)) throw new Error("version " + ver);

  const got = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exIds(p).join(","); return o; });
  for (const p in ROSTER) if (got[p] !== ROSTER[p]) throw new Error(p + " roster\n got  " + got[p] + "\n want " + ROSTER[p]);
  const sets = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exSets(p); return o; });
  for (const p in NEW) for (const [id, n, reps] of NEW[p]) {
    const e = sets[p].find((x) => x[0] === id);
    if (!e || e[1] !== n || e[2] !== reps) throw new Error(p + " " + id + " prescription " + JSON.stringify(e));
  }
  const inf = await page.evaluate((ds) => Object.fromEntries(ds.map((d) => [d, window.__nn.inferSession(window.__nn.loadWo(d))])), Object.keys(INFER));
  if (JSON.stringify(inf) !== JSON.stringify(INFER)) throw new Error("inferred sessions changed " + JSON.stringify(inf));
  const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  if (!src.includes('["db-curl","Dumbbell curl",4,"10-12","db"]') || !src.includes('["superset-db-curl","Dumbbell curl (superset)",4,"12","db"]'))
    throw new Error("retired dumbbell curl ids missing from index.html");
  const ret = src.slice(src.indexOf("retired:{n:\"Retired\""));
  if (ret.indexOf('["db-curl","Dumbbell curl",4,"10-12","db"]') < 0 || ret.indexOf('["superset-db-curl","Dumbbell curl (superset)",4,"12","db"]') < 0)
    throw new Error("dumbbell curl ids are not in the retired plan");
  const hist = await page.evaluate(() => ({
    pullHasDb: window.__nn.exIds("pull").includes("db-curl"),
    pullHasCable: window.__nn.exIds("pull").includes("cable-bar-curl"),
    upperHasDb: window.__nn.exIds("upper").includes("superset-db-curl"),
    upperHasCable: window.__nn.exIds("upper").includes("superset-cable-bar-curl"),
    hammer: window.__nn.exIds("pull").includes("hammer-curl"),
    incline: window.__nn.exIds("upper").includes("incline-db-curl"),
    rope: window.__nn.exIds("upper").includes("superset-rope-pushdown")
  }));
  if (hist.pullHasDb || hist.upperHasDb) throw new Error("retired curl still prescribed " + JSON.stringify(hist));
  if (!hist.pullHasCable || !hist.upperHasCable || !hist.hammer || !hist.incline || !hist.rope) throw new Error("v45 lineup missing " + JSON.stringify(hist));

  async function openPlan(p) {
    await page.locator('.pchip[data-p="' + p + '"]').click();
    await page.waitForFunction((q) => document.getElementById("dSub").dataset.preview === q || !document.getElementById("dSub").dataset.preview, p);
    await page.waitForFunction((q) => [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).join(",") === window.__nn.exIds(q).join(","), p);
  }
  for (const p in NEW) {
    await openPlan(p);
    for (const [id, n, reps, tgt] of NEW[p]) {
      const c = await page.evaluate((id) => ({
        how: document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "",
        tgt: document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "",
        text: document.querySelector("#woRoster .exc[data-id='" + id + "']")?.innerText || ""
      }), id);
      if (!tgt.test(c.tgt)) throw new Error(p + " " + id + " target " + c.tgt);
      if (c.how.trim().length < 20) throw new Error(p + " " + id + " cue " + c.how);
      if (!new RegExp(n + " x " + reps + "|" + n + " sets x " + reps).test(c.text)) throw new Error(p + " " + id + " card " + c.text);
    }
    if (process.env.SHOTS && (p === "pull" || p === "upper")) {
      fs.mkdirSync(process.env.SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.SHOTS, p + "-v45.png"), fullPage: true });
    }
  }
  // Every prescribed exercise in every session still shows a target and a how-to cue.
  const missing = [];
  for (const p of ["push", "pull", "legs", "upper", "lower"]) {
    await openPlan(p);
    const m = await page.evaluate(() => [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id)
      .filter((id) => id !== "incline-walk" && (!(document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "").trim() || !(document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "").trim())));
    m.forEach((id) => missing.push(p + ":" + id));
  }
  if (missing.length) throw new Error("missing cue/target: " + missing.join(","));
  const after = await page.evaluate((ds) => Object.fromEntries(ds.map((d) => [d, localStorage.getItem("nn-v1:wo:" + d)])), Object.keys(LOGS));
  for (const d in LOGS) if (after[d] !== JSON.stringify(LOGS[d])) throw new Error("log changed " + d + " " + after[d]);
  if (posts) throw new Error("sync POST attempted: " + posts);
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(JSON.stringify({ ok: true, version: want, push: got.push, lower: got.lower, upper: got.upper, posts }));
  await browser.close();
  server.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

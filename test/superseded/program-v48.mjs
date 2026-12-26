import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const ART = "/opt/cursor/artifacts";
const PORT = 8788;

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


// v46 rosters: [id, sets, reps]. Abs live only on Legs + Abs and Lower + Abs.
const ABS = "lying-leg-raise:4:10-15,cable-crunch:4:10-15,plank:2:45s,bicycle-crunch:2:15/side";
const WANT = {
  push: "incline-db-press:3:8-10,cable-lateral-raise:3:12-15,smith-flat-press:4:8-10,cable-pec-fly:3:12-15,seated-db-shoulder-press:3:8-10,lateral-raises:4:12-15,cable-reverse-fly:3:15,rope-pushdown:4:12,overhead-triceps-extension:3:12,incline-walk:1:15-20 min",
  pull: "lat-pulldown:4:8-10,chest-supported-row:3:8-10,lateral-raises:3:12-15,seated-cable-row:3:10-12,face-pulls:3:15,cable-lateral-raise:3:12-15,cable-bar-curl:4:10-12,hammer-curl:3:12",
  legs: "smith-squat:4:6-8,romanian-deadlift:3:8-10,heels-elevated-goblet-squat:2:10-12,cable-leg-curl:2:12,smith-calf-raise:3:15,incline-walk:1:15-20 min," + ABS,
  upper: "smith-incline-press:4:8-10,lat-pulldown:3:10,low-high-cable-fly:3:12-15,lateral-raises:4:12-15,cable-reverse-fly:3:15,superset-cable-bar-curl:4:12,superset-rope-pushdown:4:12,incline-db-curl:3:10-12,overhead-triceps-extension:3:12,incline-walk:1:15-20 min",
  lower: "bulgarian-split-squat:2:10/leg,db-rdl:3:10-12,cable-leg-extension:2:12,cable-leg-curl:3:12,lateral-raises:2:12-15," + ABS
};
// Required (non-optional) exercise count shown in the done bar.
const REQ = { push: 9, pull: 8, legs: 8, upper: 9, lower: 7 };
// Weekly direct sets per muscle (one pass through the rotation).
const MUSCLE = {
  chest: ["incline-db-press", "smith-flat-press", "cable-pec-fly", "smith-incline-press", "low-high-cable-fly"],
  side: ["lateral-raises", "cable-lateral-raise"],
  rear: ["cable-reverse-fly", "face-pulls"],
  biceps: ["cable-bar-curl", "hammer-curl", "superset-cable-bar-curl", "incline-db-curl"],
  triceps: ["rope-pushdown", "overhead-triceps-extension", "superset-rope-pushdown"],
  back: ["lat-pulldown", "chest-supported-row", "seated-cable-row"],
  abs: ["lying-leg-raise", "cable-crunch"]
};
const SETS = { chest: 17, side: 19, rear: 9, biceps: 14, triceps: 14, back: 13, abs: 16 };
// Inferred session for every live log (read-only snapshot), computed by next_session.py before v46.
const BEFORE = {"2026-10-31": ["upper", "upper"], "2026-11-01": ["lower", "lower"], "2026-11-02": ["active", "active"], "2026-11-03": ["push", "push"], "2026-11-04": ["active", "active"], "2026-11-05": ["pull", "pull"], "2026-11-06": ["upper", "upper"], "2026-11-07": ["upper", "upper"], "2026-11-08": ["lower", "lower"], "2026-11-10": ["push", "push"], "2026-11-11": ["pull", "pull"], "2026-11-12": ["legs", "legs"], "2026-11-13": ["upper", "upper"], "2026-11-15": [null, null], "2026-11-16": ["lower", "lower"], "2026-11-17": ["push", "push"], "2026-11-18": ["pull", "pull"], "2026-11-19": ["legs", "legs"], "2026-11-20": ["upper", "upper"], "2026-11-22": [null, "legs"], "2026-11-24": ["push", "push"], "2026-11-25": ["pull", "pull"], "2026-11-26": ["legs", "legs"], "2026-11-27": ["upper", "upper"], "2026-11-29": ["lower", "lower"], "2026-11-30": ["push", "push"], "2026-12-01": ["pull", "pull"], "2026-12-03": ["legs", "legs"], "2026-12-04": ["upper", "upper"]};
const SNAP = process.env.SNAP || "/tmp/npoint-2026-12-06.json";

/**
 * v48 program: Lower + Abs swaps cable pull-through for a dumbbell Romanian deadlift 3x10-12.
 * cable-pull-through and hip-thrust are retired so old logs still render in Trends and still infer as Lower.
 * Checks rosters, weekly sets, cues, retired ids, and that every live log keeps the session it had
 * before v46–v48. The snapshot is served read-only; any POST fails the test.
 * Run: node test/program-v48.mjs   (SNAP=/path/to/bin.json, SHOTS=/dir for screenshots)
 */
async function main() {
  const server = await serve();
  const before = fs.readFileSync(SNAP, "utf8");
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  let posts = 0;
  await context.route("https://api.npoint.io/**", async (route) => {
    if (route.request().method() !== "GET") { posts++; await route.abort(); return; }
    await route.fulfill({ status: 200, contentType: "application/json", body: before });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#workout", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("woSession"));
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  const ver = await page.evaluate(() => document.getElementById("appVer").textContent);
  if (!ver.includes(want) || want !== "2026.12.06-48") throw new Error("version " + ver + " / " + want);

  const got = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exSets(p).map((e) => e.slice(0, 3).join(":")).join(","); return o; });
  for (const p in WANT) if (got[p] !== WANT[p]) throw new Error(p + " roster\n got  " + got[p] + "\n want " + WANT[p]);
  const ids = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exSets(p); return o; });
  for (const m in MUSCLE) {
    let n = 0;
    for (const p in ids) for (const e of ids[p]) if (MUSCLE[m].includes(e[0])) n += e[1];
    if (n !== SETS[m]) throw new Error("weekly " + m + " sets " + n + " want " + SETS[m]);
  }
  for (const p of ["push", "pull", "upper"]) if (ids[p].some((e) => /crunch|leg-raise|plank/.test(e[0]))) throw new Error(p + " still has abs");

  // Wait for the live snapshot to land, then every logged day keeps its pre-v46 session.
  await page.waitForFunction(() => !!window.__nn.loadWo("2026-12-04").ex["lat-pulldown"], null, { timeout: 15000 });
  const inf = await page.evaluate((ds) => Object.fromEntries(ds.map((d) => [d, window.__nn.inferSession(window.__nn.loadWo(d))])), Object.keys(BEFORE));
  const diff = Object.keys(BEFORE).filter((d) => inf[d] !== BEFORE[d][0]);
  if (diff.length) throw new Error("inferred sessions changed: " + diff.map((d) => d + " " + BEFORE[d][0] + "->" + inf[d]).join(", "));
  const rot = await page.evaluate(() => ({ mon: window.__nn.rotInfo("2026-12-07").next, tue: window.__nn.rotInfo("2026-12-08").next }));

  const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const ret = src.slice(src.indexOf('retired:{n:"Retired"'));
  for (const r of ['["bodyweight-crunch"', '["hanging-leg-raises"', '["cable-woodchoppers"', '["db-curl"', '["superset-db-curl"', '["hip-thrust"', '["cable-pull-through"'])
    if (ret.indexOf(r) < 0 || ret.indexOf(r) > ret.indexOf("]}")) throw new Error("retired id missing " + r);
  if (ret.slice(0, ret.indexOf("]}")).includes('["cable-crunch"')) throw new Error("cable-crunch is both prescribed and retired");
  if (ret.slice(0, ret.indexOf("]}")).includes('["db-rdl"')) throw new Error("db-rdl is both prescribed and retired");
  if (src.slice(0, src.indexOf('retired:{n:"Retired"')).includes('["hip-thrust","Hip thrust"')) throw new Error("hip-thrust still prescribed");
  if (src.slice(0, src.indexOf('retired:{n:"Retired"')).includes('["cable-pull-through","Cable pull-through"')) throw new Error("cable-pull-through still prescribed");

  async function openPlan(p) {
    await page.locator('.pchip[data-p="' + p + '"]').click();
    await page.waitForFunction((q) => [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).join(",") === window.__nn.exIds(q).join(","), p);
  }
  const missing = [];
  for (const p of ["push", "pull", "legs", "upper", "lower"]) {
    await openPlan(p);
    const c = await page.evaluate(() => ({
      done: (document.getElementById("doneBar") || {}).innerText || "",
      note: (document.getElementById("woWorkNote") || {}).innerText || "",
      opt: [...document.querySelectorAll("#woRoster .exc")].filter((el) => el.querySelector(".optx")).map((el) => el.dataset.id),
      abs: [...document.querySelectorAll("#woRoster .sub")].map((el) => el.innerText).join("|"),
      miss: [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).filter((id) => id !== "incline-walk" && (!(document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "").trim() || !(document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "").trim()))
    }));
    c.miss.forEach((id) => missing.push(p + ":" + id));
    if (!c.done.includes("/" + REQ[p])) throw new Error(p + " done bar " + c.done);
    if (!/warm-up/.test(c.note) || !/working set/.test(c.note) || !/min/.test(c.note)) throw new Error(p + " working-set note " + c.note);
    const wantOpt = p === "legs" || p === "lower" ? ["plank", "bicycle-crunch"] : p === "pull" ? [] : ["incline-walk"];
    if (c.opt.join(",") !== wantOpt.join(",")) throw new Error(p + " optional " + c.opt.join(","));
    if ((p === "legs" || p === "lower") !== /Abs/i.test(c.abs)) throw new Error(p + " abs header " + c.abs);
    if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, p + "-v46.png"), fullPage: true }); }
  }
  if (missing.length) throw new Error("missing cue/target: " + missing.join(","));
  const names = await page.evaluate(() => ["push", "pull", "legs", "upper", "lower"].map((p) => window.__nn.planName(p)).join(","));
  if (names !== "Push,Pull,Legs + Abs,Upper,Lower + Abs") throw new Error("names " + names);
  // hip thrust cue/target still exist for Trends history; pull-through has its own.
  await openPlan("lower");
  const pt = await page.evaluate(() => ({
    ids: window.__nn.exIds("lower"),
    how: document.querySelector('#woRoster .how[data-cue="db-rdl"]')?.textContent || "",
    tgt: document.querySelector('#woRoster .tgt[data-tgt="db-rdl"]')?.textContent || "",
    text: document.querySelector('#woRoster .exc[data-id="db-rdl"]')?.innerText || "",
    wlog: document.querySelector('#woRoster .exc[data-id="db-rdl"] .wlog')?.textContent || "",
    hipOn: !!document.querySelector('#woRoster .exc[data-id="hip-thrust"]'),
    ptOn: !!document.querySelector('#woRoster .exc[data-id="cable-pull-through"]')
  }));
  if (pt.ids.includes("hip-thrust") || pt.ids.includes("cable-pull-through") || !pt.ids.includes("db-rdl") || pt.hipOn || pt.ptOn) throw new Error("lower roster " + pt.ids.join(","));
  if (!/3 x 10-12|3 sets x 10-12/.test(pt.text)) throw new Error("db-rdl prescription " + pt.text);
  if (!/mid-shin/.test(pt.how) || !/3 seconds/.test(pt.how) || !/lighter than the barbell RDL/.test(pt.how)) throw new Error("db-rdl cue " + pt.how);
  if (pt.tgt !== "Targets: Hamstrings, glutes") throw new Error("db-rdl targets " + pt.tgt);
  if (!/ONE dumbbell/i.test(pt.wlog)) throw new Error("db-rdl weight log " + pt.wlog);
  const oldLower = await page.evaluate(() => window.__nn.inferSession({ ex: {
    "bulgarian-split-squat": { s: [["20", "10"]], d: true },
    "hip-thrust": { s: [["45", "10"]], d: true },
    "cable-leg-extension": { s: [["50", "12"]], d: true },
    "cable-leg-curl": { s: [["50", "12"]], d: true }
  }}));
  if (oldLower !== "lower") throw new Error("old hip-thrust log no longer infers lower: " + oldLower);
  const oldPt = await page.evaluate(() => window.__nn.inferSession({ ex: {
    "bulgarian-split-squat": { s: [["20", "10"]], d: true },
    "cable-pull-through": { s: [["40", "12"]], d: true },
    "cable-leg-extension": { s: [["50", "12"]], d: true },
    "cable-leg-curl": { s: [["50", "12"]], d: true }
  }}));
  if (oldPt !== "lower") throw new Error("old cable-pull-through log no longer infers lower: " + oldPt);
  const after = await page.evaluate((ds) => Object.fromEntries(ds.map((d) => [d, JSON.stringify(window.__nn.loadWo(d).ex)])), Object.keys(BEFORE));
  const snap = JSON.parse(before);
  for (const d in BEFORE) {
    let v = snap["nn-v1:wo:" + d]; if (v && typeof v === "object" && "v" in v && "t" in v) v = v.v; const w = typeof v === "string" ? JSON.parse(v) : v;
    for (const id in w.ex) if (JSON.stringify(JSON.parse(after[d])[id]) !== JSON.stringify(w.ex[id])) throw new Error("log changed " + d + " " + id);
  }
  if (posts) throw new Error("sync POST attempted: " + posts);
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(JSON.stringify({ ok: true, version: want, names, rot, days: Object.keys(BEFORE).length, posts }));
  await browser.close();
  server.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

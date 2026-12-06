/**
 * iPhone 13: v40 Legs volume. Chest ~12, side delts 11, biceps 11, triceps 11 hard sets a week stay;
 * Legs Smith squat 4x6-8 and RDL 3x8-10 (v39 was 3 and 2); goblet 2, leg curl 2, calf 3 and Lower + Abs unchanged.
 * Logged sets beyond the prescribed count still show and are never rewritten.
 * Never calls the live sync host.
 * Run: node test/upper-volume.mjs
 */
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const ART = "/opt/cursor/artifacts";
const PORT = 8779;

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

const WANT = {
  push: "incline-db-press:4:8-10,smith-flat-press:4:8-10,seated-db-shoulder-press:3:8-10,lateral-raises:4:12-15,rope-pushdown:4:12,overhead-triceps-extension:3:12,cable-reverse-fly:3:15,incline-walk:1:15-20 min",
  pull: "lat-pulldown:4:8-10,chest-supported-row:4:8-10,seated-cable-row:3:10-12,face-pulls:3:15,lateral-raises:3:12-15,cable-bar-curl:4:10-12,hammer-curl:3:12,lying-leg-raise:3:12-20,bodyweight-crunch:3:12-20,plank:3:45s,bicycle-crunch:3:15/side",
  legs: "smith-squat:4:6-8,romanian-deadlift:3:8-10,heels-elevated-goblet-squat:2:10-12,cable-leg-curl:2:12,smith-calf-raise:3:15,incline-walk:1:15-20 min",
  upper: "smith-incline-press:4:8-12,lat-pulldown:3:10,lateral-raises:4:12-15,cable-reverse-fly:3:15,superset-cable-bar-curl:4:12,superset-rope-pushdown:4:12,incline-db-curl:2:10-12,overhead-triceps-extension:2:12,incline-walk:1:15-20 min,lying-leg-raise:3:12-20,bodyweight-crunch:3:12-20,plank:3:45s,bicycle-crunch:3:15/side",
  lower: "bulgarian-split-squat:2:10/leg,hip-thrust:2:10,cable-leg-extension:2:12,cable-leg-curl:2:12,lateral-raises:2:12-15,lying-leg-raise:3:12-20,bodyweight-crunch:3:12-20,plank:3:45s,bicycle-crunch:3:15/side"
};
const rdl = { s: [["60", "10"], ["60", "10"], ["65", "8"], ["65", "6"]], d: true };
const seedWo = JSON.stringify({ plan: "legs", perf: "legs", perfFix: true, perfAt: 1, done: false, ex: { "romanian-deadlift": rdl } });

async function main() {
  const server = await serve();
  let bin = { _rev: 1, "nn-v1:wo:2026-11-19": { t: 1, v: seedWo } };
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  let posts = 0;
  await context.route("https://api.npoint.io/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") { posts++; bin = JSON.parse(req.postData()); await route.fulfill({ status: 200, contentType: "application/json", body: req.postData() }); }
    else await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bin) });
  });
  await context.addInitScript((raw) => {
    if (sessionStorage.getItem("nn-vol-seeded")) return;
    localStorage.setItem("nn-v1:wo:2026-11-19", raw);
    sessionStorage.setItem("nn-vol-seeded", "1");
  }, seedWo);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#workout", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("woSession"));

  const got = await page.evaluate(() => {
    const o = {};
    for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exSets(p).map((e) => e.join(":")).join(",");
    return o;
  });
  for (const p in WANT) if (got[p] !== WANT[p]) throw new Error(p + " roster\n got  " + got[p] + "\n want " + WANT[p]);

  const sets = await page.evaluate(() => {
    const n = (p, ids) => window.__nn.exSets(p).filter((e) => ids.includes(e[0])).reduce((a, e) => a + e[1], 0);
    const wk = (ids) => ["push", "pull", "legs", "upper", "lower"].reduce((a, p) => a + n(p, ids), 0);
    return {
      chest: wk(["incline-db-press", "smith-flat-press", "smith-incline-press"]),
      side: wk(["lateral-raises"]),
      biceps: wk(["cable-bar-curl", "hammer-curl", "superset-cable-bar-curl", "incline-db-curl"]),
      triceps: wk(["rope-pushdown", "overhead-triceps-extension", "superset-rope-pushdown"]),
      legs: wk(["smith-squat", "romanian-deadlift", "heels-elevated-goblet-squat", "cable-leg-curl", "smith-calf-raise", "bulgarian-split-squat", "hip-thrust", "cable-leg-extension"])
    };
  });
  if (sets.chest !== 12 || sets.side !== 13 || sets.biceps !== 13 || sets.triceps !== 13 || sets.legs !== 22) throw new Error("weekly sets " + JSON.stringify(sets));

  // Legs day with 4 logged RDL sets: all 4 still show even though Legs now prescribes 3.
  await page.evaluate(() => window.__nn.setW("2026-11-19"));
  await page.waitForSelector("#woRoster .exc[data-id='romanian-deadlift']");
  const legs = await page.evaluate(() => {
    const card = document.querySelector("#woRoster .exc[data-id='romanian-deadlift']");
    return {
      roster: [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).join(","),
      want: window.__nn.exIds("legs").join(","),
      vals: [...card.querySelectorAll("input[data-f='0']")].map((i) => i.value),
      stored: window.__nn.loadWo("2026-11-19").ex["romanian-deadlift"].s
    };
  });
  if (legs.roster !== legs.want) throw new Error("legs roster drifted " + legs.roster);
  if (legs.vals.join(",") !== "60,60,65,65") throw new Error("logged 4th RDL set hidden or changed: " + legs.vals.join(","));
  if (JSON.stringify(legs.stored) !== JSON.stringify(rdl.s)) throw new Error("RDL log rewritten");

  await page.locator('.pchip[data-p="pull"]').click();
  await page.waitForFunction(() => document.getElementById("dSub").dataset.preview === "pull");
  const pull = await page.evaluate(() => ({
    roster: [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).join(","),
    want: window.__nn.exIds("pull").join(","),
    recorded: document.getElementById("woSession").innerText,
    how: document.querySelector('#woRoster .how[data-cue="lateral-raises"]')?.textContent || "",
    tgt: document.querySelector('#woRoster .tgt[data-tgt="lateral-raises"]')?.textContent || "",
    text: document.querySelector("#woRoster .exc[data-id='lateral-raises']")?.innerText || "",
    stored: window.__nn.loadWo("2026-11-19").ex
  }));
  if (pull.roster !== pull.want || !pull.roster.includes("lateral-raises")) throw new Error("pull roster " + pull.roster);
  if (!/Recorded session:\s*Legs/.test(pull.recorded)) throw new Error("preview relabeled " + pull.recorded);
  if (pull.tgt !== "Targets: Side delts (shoulder width)") throw new Error("tgt " + pull.tgt);
  if (!/slight elbow bend/.test(pull.how) || !/3 seconds/.test(pull.how)) throw new Error("cue " + pull.how);
  if (!/3 x 12-15|3 sets x 12-15/.test(pull.text)) throw new Error("lateral prescription " + pull.text);
  if (Object.keys(pull.stored).join(",") !== "romanian-deadlift") throw new Error("preview wrote exercises " + Object.keys(pull.stored));
  await page.screenshot({ path: "/tmp/upper-volume-pull.png" });

  // Every prescribed exercise in every session shows a target line and a how-to cue.
  const missing = [];
  for (const p of ["push", "legs", "upper", "lower", "pull"]) {
    await page.locator('.pchip[data-p="' + p + '"]').click();
    await page.waitForFunction((q) => document.getElementById("dSub").dataset.preview === q || (q === "legs" && !document.getElementById("dSub").dataset.preview), p);
    const m = await page.evaluate(() => [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id)
      .filter((id) => id !== "incline-walk" && (!(document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "").trim() || !(document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "").trim())));
    m.forEach((id) => missing.push(p + ":" + id));
  }
  if (missing.length) throw new Error("missing cue/target: " + missing.join(","));
  const RDL = rdl;
  const stored = await page.evaluate(() => JSON.stringify(window.__nn.loadWo("2026-11-19").ex));
  if (stored !== JSON.stringify({ "romanian-deadlift": RDL })) throw new Error("browsing changed the log " + stored);

  if (errors.length) throw new Error(errors.join("\n"));
  console.log(JSON.stringify({ ok: true, version: "2026.10.31-41", weekly: sets, posts }));
  await browser.close();
  server.close();
}

main().catch((err) => { console.error(err); process.exit(1); });

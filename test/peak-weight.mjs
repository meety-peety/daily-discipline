/**
 * Weight boxes hint the heaviest lift for that exercise, not the latest session.
 * A recovery day still saves the lighter weight that was actually entered.
 * Clock fixed to Tue Dec 22 2026. Uses an in-memory sync bin. Never calls the live npoint host.
 * Run: node test/peak-weight.mjs
 */
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ART = process.env.ART || "/opt/cursor/artifacts";
const PORT = +(process.env.PORT || 8791);
const TODAY = "2026-12-22";

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end("no"); return; }
        res.writeHead(200, { "Content-Type": path.extname(file) === ".html" ? "text/html" : "application/json", "Cache-Control": "no-store" });
        res.end(data);
      });
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

const S = (...p) => ({ s: p.map((row) => row.map((x) => (x == null ? "" : String(x)))), d: true });

function seedDays() {
  return {
    "2026-12-08": {
      plan: "pull", perf: "pull", perfFix: true, perfAt: 1, done: true,
      ex: {
        "lat-pulldown": S([50, 8], [50, 8], [45, 8], ["", ""]),
        "chest-supported-row": S([40, 10]),
        "hammer-curl": S(["n/a", 12], ["", 10], [25, 12])
      }
    },
    "2026-12-15": {
      plan: "pull", perf: "pull", perfFix: true, perfAt: 2, done: true,
      ex: {
        "lat-pulldown": S([30, 8], [30, 8], [30, 6]),
        "chest-supported-row": S(["", ""], ["abc", 10]),
        "lying-leg-raise": { s: [["", "12"], ["", "10"]], d: true }
      }
    }
  };
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const days = seedDays();
  let bin = { _rev: 1 };
  const seed = {};
  for (const [day, value] of Object.entries(days)) {
    const raw = JSON.stringify(value);
    bin["nn-v1:wo:" + day] = { t: 1, v: raw };
    seed["nn-v1:wo:" + day] = raw;
  }
  const beforeHist = JSON.stringify({
    d8: seed["nn-v1:wo:2026-12-08"],
    d15: seed["nn-v1:wo:2026-12-15"]
  });

  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const ctx = await browser.newContext({ ...devices["iPhone 13"], timezoneId: "America/Toronto" });
  let posts = 0;
  await ctx.route("https://api.npoint.io/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") { posts++; bin = JSON.parse(req.postData()); await route.fulfill({ status: 200, contentType: "application/json", body: req.postData() }); }
    else await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bin) });
  });
  await ctx.addInitScript((entries) => {
    if (sessionStorage.getItem("nn-peak-seeded")) return;
    for (const [k, v] of entries) localStorage.setItem(k, v);
    sessionStorage.setItem("nn-peak-seeded", "1");
  }, Object.entries(seed));

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-22T09:30:00-05:00") });
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#workout", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("woSession"));

  const ver = await page.evaluate(() => (document.getElementById("appVer") || {}).textContent || "");
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  if (!ver.includes(want)) throw new Error("version " + ver);

  async function viewPull() {
    if ((await page.evaluate(() => document.getElementById("dSub").dataset.viewing)) !== "pull") {
      await page.locator('.pchip[data-p="pull"]').click();
      await page.waitForFunction(() => document.getElementById("dSub").dataset.viewing === "pull");
    }
  }

  function boxes(id) {
    return page.evaluate((id) => {
      const card = document.querySelector('#woRoster .exc[data-id="' + id + '"]');
      if (!card) return null;
      const weights = [...card.querySelectorAll('input[data-f="0"]')].map((el) => ({ v: el.value, ph: el.placeholder }));
      const reps = [...card.querySelectorAll('input[data-f="1"]')].map((el) => ({ v: el.value, ph: el.placeholder }));
      return {
        last: (card.querySelector(".last") || {}).textContent || "",
        best: [...card.querySelectorAll(".best")].map((el) => el.textContent),
        weights, reps
      };
    }, id);
  }

  await viewPull();
  await page.screenshot({ path: path.join(ART, "peak-weight-pull-hints.png") });

  // 1) Higher earlier weight + lower recent weight -> grey weight hints stay at the heaviest lift.
  const pull = await boxes("lat-pulldown");
  if (!pull) throw new Error("lat-pulldown card missing");
  if (pull.weights.some((x) => x.v !== "")) throw new Error("today copied a historical pulldown into the box: " + JSON.stringify(pull.weights));
  if (pull.weights.length < 4) throw new Error("expected 4 pulldown sets: " + pull.weights.length);
  if (pull.weights.some((x) => x.ph !== "50")) throw new Error("pulldown weight hint was not the heaviest 50: " + JSON.stringify(pull.weights));
  if (pull.reps[0].ph !== "8") throw new Error("reps hint should still come from the last session: " + JSON.stringify(pull.reps));
  if (!/Last \(Dec 15\): 30 lbs/.test(pull.last)) throw new Error("last line lost the recovery session: " + pull.last);
  if (!pull.best.some((t) => /Heaviest: 50/.test(t))) throw new Error("heaviest line missing: " + JSON.stringify(pull.best));

  // Blank / skipped / non-numeric weights are ignored. Hammer curl peak is 25, not the blank or n/a rows.
  const hammer = await boxes("hammer-curl");
  if (!hammer || hammer.weights.some((x) => x.ph !== "25")) throw new Error("hammer curl peak " + JSON.stringify(hammer));

  // Chest-supported row: later session had only blank/non-numeric weights, so the earlier 40 remains.
  const row = await boxes("chest-supported-row");
  if (!row || row.weights.some((x) => x.ph !== "40")) throw new Error("row peak " + JSON.stringify(row));

  // No prior weight history: empty placeholder, no crash.
  const face = await boxes("face-pulls");
  if (!face) throw new Error("face-pulls card missing");
  if (face.weights.some((x) => x.ph !== "" || x.v !== "")) throw new Error("no-history face pulls should have empty weight hints: " + JSON.stringify(face.weights));
  if (face.best.some((t) => /Heaviest:/.test(t))) throw new Error("heaviest line shown with no history: " + JSON.stringify(face.best));

  // Bodyweight: no weight boxes; reps hint from last log of that exercise when viewing Legs.
  await page.locator('.pchip[data-p="legs"]').click();
  await page.waitForFunction(() => document.getElementById("dSub").dataset.viewing === "legs");
  const bw = await page.evaluate(() => {
    const card = document.querySelector('#woRoster .exc[data-id="lying-leg-raise"]');
    if (!card) return null;
    return {
      weightInputs: card.querySelectorAll('input[data-f="0"]').length,
      reps: [...card.querySelectorAll("input")].map((el) => ({ v: el.value, ph: el.placeholder, f: el.dataset.f })),
      heaviest: /Heaviest:/.test(card.innerText)
    };
  });
  if (!bw) throw new Error("lying-leg-raise card missing");
  if (bw.weightInputs) throw new Error("bodyweight exercise grew a weight box");
  if (bw.heaviest) throw new Error("bodyweight exercise showed a heaviest weight line");
  if (!bw.reps.length || bw.reps[0].ph !== "12") throw new Error("bodyweight reps hint " + JSON.stringify(bw));

  // 3) Recovery day still saves the actual lighter weight for that date.
  await viewPull();
  await page.evaluate(() => {
    const w = document.querySelector('#woRoster input[data-id="lat-pulldown"][data-s="0"][data-f="0"]');
    const r = document.querySelector('#woRoster input[data-id="lat-pulldown"][data-s="0"][data-f="1"]');
    w.value = "30"; w.dispatchEvent(new Event("input", { bubbles: true }));
    r.value = "8"; r.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nn-v1:wo:2026-12-22")));
  if (!saved || !saved.ex || !saved.ex["lat-pulldown"] || saved.ex["lat-pulldown"].s[0][0] !== "30") {
    throw new Error("recovery day did not save 30: " + JSON.stringify(saved));
  }
  const hist = await page.evaluate(() => JSON.stringify({
    d8: localStorage.getItem("nn-v1:wo:2026-12-08"),
    d15: localStorage.getItem("nn-v1:wo:2026-12-15")
  }));
  if (hist !== beforeHist) throw new Error("historical workout records were rewritten");
  const todayBoxes = await boxes("lat-pulldown");
  if (todayBoxes.weights[0].v !== "30") throw new Error("today's box lost the entered 30: " + JSON.stringify(todayBoxes.weights[0]));
  if (todayBoxes.weights[1].ph !== "50") throw new Error("empty later sets should still hint 50: " + JSON.stringify(todayBoxes.weights));

  // Next week still sees 50, not today's 30.
  await page.evaluate(() => window.__nn.setW("2026-12-29"));
  await page.waitForFunction(() => document.getElementById("dSub").dataset.date === "2026-12-29");
  await viewPull();
  const next = await boxes("lat-pulldown");
  if (next.weights.some((x) => x.v !== "")) throw new Error("next week filled in a saved recovery weight: " + JSON.stringify(next.weights));
  if (next.weights.some((x) => x.ph !== "50")) throw new Error("next week dropped the heaviest lift: " + JSON.stringify(next.weights));

  // 2) New PR updates the hint to the new peak.
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("nn-v1:wo:2026-12-22"));
    raw.ex["lat-pulldown"] = { s: [["55", "6"], ["55", "5"]], d: true };
    localStorage.setItem("nn-v1:wo:2026-12-22", JSON.stringify(raw));
    window.__nn.setW("2026-12-29");
  });
  await viewPull();
  const pr = await boxes("lat-pulldown");
  if (pr.weights.some((x) => x.ph !== "55")) throw new Error("new PR did not become the weight hint: " + JSON.stringify(pr.weights));
  if (!pr.best.some((t) => /Heaviest: 55/.test(t))) throw new Error("heaviest line did not follow the PR: " + JSON.stringify(pr.best));

  const stillHist = await page.evaluate(() => JSON.stringify({
    d8: localStorage.getItem("nn-v1:wo:2026-12-08"),
    d15: localStorage.getItem("nn-v1:wo:2026-12-15")
  }));
  if (stillHist !== beforeHist) throw new Error("PR check rewrote older workout records");
  if (errors.length) throw new Error(errors.join("\n"));

  console.log(JSON.stringify({ ok: true, version: want, posts, today: TODAY }));
  await browser.close();
  server.close();
}

main().catch((err) => { console.error(err); process.exit(1); });

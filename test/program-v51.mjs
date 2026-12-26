/**
 * v51 program: Legs + Abs and Lower + Abs add weighted Russian twist, cable woodchoppers
 * and Pallof press. Plank is retired so old plank logs keep their id and label.
 * Bicycle crunch stays an optional extra. cable-woodchoppers reuses the old id so prior
 * woodchopper logs carry over, including heaviest-weight hints.
 * Uses an in-memory sync bin. Never calls the live npoint host.
 * Run: node test/program-v51.mjs
 */
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ART = process.env.ART || "/opt/cursor/artifacts";
const PORT = +(process.env.PORT || 8789);
const TODAY = "2026-12-26";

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

const S = (...p) => ({ s: p.map((row) => row.map((x) => (x == null ? "" : String(x)))), d: true });

const ABS = "lying-leg-raise:4:10-15,cable-crunch:4:10-15,russian-twist:3:12/side,cable-woodchoppers:3:12/side,pallof-press:3:12/side,bicycle-crunch:2:15/side";
const WANT = {
  push: "incline-db-press:3:8-10,cable-lateral-raise:3:12-15,smith-flat-press:4:8-10,cable-pec-fly:3:12-15,seated-db-shoulder-press:3:8-10,lateral-raises:4:12-15,cable-reverse-fly:3:15,rope-pushdown:4:12,overhead-triceps-extension:3:12,incline-walk:1:15-20 min",
  pull: "lat-pulldown:4:8-10,chest-supported-row:3:8-10,lateral-raises:3:12-15,seated-cable-row:3:10-12,face-pulls:3:15,cable-lateral-raise:3:12-15,cable-bar-curl:4:10-12,hammer-curl:3:12",
  legs: "smith-squat:4:6-8,romanian-deadlift:3:8-10,heels-elevated-goblet-squat:2:10-12,cable-leg-curl:2:12,smith-calf-raise:3:15,incline-walk:1:15-20 min," + ABS,
  upper: "smith-incline-press:4:8-10,lat-pulldown:3:10,low-high-cable-fly:3:12-15,lateral-raises:4:12-15,cable-reverse-fly:3:15,superset-cable-bar-curl:4:12,superset-rope-pushdown:4:12,incline-db-curl:3:10-12,overhead-triceps-extension:3:12,incline-walk:1:15-20 min",
  lower: "bulgarian-split-squat:2:10/leg,db-rdl:3:10-12,cable-leg-extension:2:12,cable-leg-curl:3:12,lateral-raises:2:12-15," + ABS
};
const REQ = { push: 9, pull: 8, legs: 11, upper: 9, lower: 10 };
const NEW_ABS = ["russian-twist", "cable-woodchoppers", "pallof-press"];

function seedDays() {
  return {
    "2026-12-20": {
      plan: "legs", perf: "legs", perfFix: true, perfAt: 1, done: true,
      ex: {
        "smith-squat": S([100, 8], [100, 8]),
        "romanian-deadlift": S([80, 8], [80, 8]),
        "heels-elevated-goblet-squat": S([40, 10], [40, 10]),
        "cable-leg-curl": S([30, 12], [30, 12]),
        "smith-calf-raise": S([70, 15], [70, 15]),
        "lying-leg-raise": { s: [["", "12"], ["", "12"]], d: true },
        "cable-crunch": S([40, 12], [40, 12]),
        "plank": { s: [["45"], ["45"]], d: true },
        "bicycle-crunch": { s: [["", "15"], ["", "15"]], d: true },
        "cable-woodchoppers": S([50, 12], [45, 12], [40, 12])
      }
    },
    "2026-12-24": {
      plan: "lower", perf: "lower", perfFix: true, perfAt: 2, done: true,
      ex: {
        "bulgarian-split-squat": S([25, 10]),
        "lying-leg-raise": { s: [["", "12"]], d: true },
        "cable-crunch": S([35, 12]),
        "bicycle-crunch": { s: [["", "15"], ["", "15"]], d: true },
        "cable-woodchoppers": S([40, 12], [40, 10])
      }
    }
  };
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  if (want !== "2026.12.26-51") throw new Error("version.json " + want);
  if (!html.includes('var APP_VERSION="' + want + '"')) throw new Error("APP_VERSION mismatch");
  if (!html.includes('db1:{tag:"Dumbbell",unit:"lbs",rule:"log the dumbbell lbs"')) throw new Error("db1 rule missing");
  if (!html.includes('cableside:{tag:"Cable",unit:"stack lbs",rule:"log the stack weight, reps per side"')) throw new Error("cableside rule missing");
  if (!html.includes('["russian-twist","Weighted Russian twist",3,"12/side","db1"')) throw new Error("russian-twist prescription missing");
  if (!html.includes('["cable-woodchoppers","Cable woodchoppers",3,"12/side","cableside"')) throw new Error("cable-woodchoppers prescription missing");
  if (!html.includes('["pallof-press","Pallof press",3,"12/side","cableside"')) throw new Error("pallof-press prescription missing");
  if (!html.includes('["bicycle-crunch","Bicycle crunch",2,"15/side","bw","optional extra · 15 reps per side",null,1]')) throw new Error("bicycle crunch is no longer optional");
  const absLine = html.slice(html.indexOf("var ABS="), html.indexOf("var WALK="));
  if (absLine.includes('["plank"')) throw new Error("plank still in active ABS");
  if (absLine.includes(",null,1]") && absLine.split(",null,1]").length - 1 !== 1) throw new Error("unexpected optional abs: " + absLine);
  const absAll = html.slice(html.indexOf("var ABS_ALL="), html.indexOf(",ABS_HIST="));
  for (const id of ["lying-leg-raise", "cable-crunch", "plank", "bicycle-crunch", "cable-woodchoppers", "russian-twist", "pallof-press"]) {
    if (!absAll.includes('"' + id + '"')) throw new Error("ABS_ALL missing " + id);
  }
  const ret = html.slice(html.indexOf('retired:{n:"Retired"'));
  const retBlock = ret.slice(0, ret.indexOf("]}"));
  if (!retBlock.includes('["plank","Plank"')) throw new Error("plank missing from retired");
  if (retBlock.includes('["cable-woodchoppers"')) throw new Error("cable-woodchoppers still retired");
  if (html.slice(0, html.indexOf('retired:{n:"Retired"')).includes('["plank","Plank"')) throw new Error("plank still prescribed");

  const days = seedDays();
  let bin = { _rev: 1 };
  const seed = {};
  for (const [day, value] of Object.entries(days)) {
    const raw = JSON.stringify(value);
    bin["nn-v1:wo:" + day] = { t: 1, v: raw };
    seed["nn-v1:wo:" + day] = raw;
  }
  const beforeHist = JSON.stringify({
    d20: seed["nn-v1:wo:2026-12-20"],
    d24: seed["nn-v1:wo:2026-12-24"]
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
    if (sessionStorage.getItem("nn-v51-seeded")) return;
    for (const [k, v] of entries) localStorage.setItem(k, v);
    sessionStorage.setItem("nn-v51-seeded", "1");
  }, Object.entries(seed));

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.clock.install({ time: new Date("2026-12-26T09:30:00-05:00") });
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#workout", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("woSession"));

  const ver = await page.evaluate(() => (document.getElementById("appVer") || {}).textContent || "");
  if (!ver.includes(want)) throw new Error("version " + ver);

  const got = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exSets(p).map((e) => e.slice(0, 3).join(":")).join(","); return o; });
  for (const p in WANT) if (got[p] !== WANT[p]) throw new Error(p + " roster\n got  " + got[p] + "\n want " + WANT[p]);
  const ids = await page.evaluate(() => { const o = {}; for (const p of ["push", "pull", "legs", "upper", "lower"]) o[p] = window.__nn.exIds(p); return o; });
  for (const p of ["push", "pull", "upper"]) if (ids[p].some((id) => /crunch|leg-raise|plank|twist|woodchop|pallof/.test(id))) throw new Error(p + " still has abs");
  for (const p of ["legs", "lower"]) {
    if (ids[p].includes("plank")) throw new Error(p + " still prescribes plank");
    for (const id of NEW_ABS) if (!ids[p].includes(id)) throw new Error(p + " missing " + id);
    if (!ids[p].includes("bicycle-crunch") || !ids[p].includes("lying-leg-raise") || !ids[p].includes("cable-crunch")) throw new Error(p + " lost a kept abs id");
  }

  async function openPlan(p) {
    await page.locator('.pchip[data-p="' + p + '"]').click();
    await page.waitForFunction((q) => [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).join(",") === window.__nn.exIds(q).join(","), p);
  }

  const missing = [];
  for (const p of ["push", "pull", "legs", "upper", "lower"]) {
    await openPlan(p);
    const c = await page.evaluate(() => ({
      done: (document.getElementById("doneBar") || {}).innerText || "",
      opt: [...document.querySelectorAll("#woRoster .exc")].filter((el) => el.querySelector(".optx")).map((el) => el.dataset.id),
      abs: [...document.querySelectorAll("#woRoster .sub")].map((el) => el.innerText).join("|"),
      miss: [...document.querySelectorAll("#woRoster .exc")].map((el) => el.dataset.id).filter((id) => id !== "incline-walk" && (!(document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "").trim() || !(document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "").trim())),
      plankOn: !!document.querySelector('#woRoster .exc[data-id="plank"]')
    }));
    c.miss.forEach((id) => missing.push(p + ":" + id));
    if (!c.done.includes("/" + REQ[p])) throw new Error(p + " done bar " + c.done);
    const wantOpt = p === "legs" || p === "lower" ? ["bicycle-crunch"] : p === "pull" ? [] : ["incline-walk"];
    if (c.opt.join(",") !== wantOpt.join(",")) throw new Error(p + " optional " + c.opt.join(","));
    if ((p === "legs" || p === "lower") !== /Abs/i.test(c.abs)) throw new Error(p + " abs header " + c.abs);
    if (c.plankOn) throw new Error(p + " still shows plank on the roster");
  }
  if (missing.length) throw new Error("missing cue/target: " + missing.join(","));

  await openPlan("legs");
  await page.screenshot({ path: path.join(ART, "v51-legs-abs-iphone13.png"), fullPage: true });
  const cards = await page.evaluate((wantIds) => wantIds.map((id) => {
    const card = document.querySelector('#woRoster .exc[data-id="' + id + '"]');
    if (!card) return { id, missing: true };
    return {
      id,
      name: (card.querySelector(".n") || {}).innerText || "",
      opt: !!card.querySelector(".optx"),
      how: document.querySelector('#woRoster .how[data-cue="' + id + '"]')?.textContent || "",
      tgt: document.querySelector('#woRoster .tgt[data-tgt="' + id + '"]')?.textContent || "",
      wlog: (card.querySelector(".wlog") || {}).textContent || "",
      weights: [...card.querySelectorAll('input[data-f="0"]')].map((el) => ({ v: el.value, ph: el.placeholder })),
      heaviest: /Heaviest:/.test(card.innerText),
      sets: card.querySelectorAll(".set").length
    };
  }), NEW_ABS.concat(["bicycle-crunch", "lying-leg-raise", "cable-crunch"]));

  const twist = cards.find((c) => c.id === "russian-twist");
  if (!twist || twist.missing) throw new Error("russian-twist card missing");
  if (twist.opt) throw new Error("russian-twist is optional");
  if (!/Weighted Russian twist/.test(twist.name) || !/Dumbbell/.test(twist.name)) throw new Error("russian-twist label " + twist.name);
  if (!/45/.test(twist.how) || !/swing/i.test(twist.how)) throw new Error("russian-twist cue " + twist.how);
  if (twist.tgt !== "Targets: Obliques, core") throw new Error("russian-twist targets " + twist.tgt);
  if (!/ONE dumbbell/i.test(twist.wlog)) throw new Error("russian-twist weight log " + twist.wlog);
  if (twist.sets !== 3 || twist.weights.length !== 3) throw new Error("russian-twist sets " + JSON.stringify(twist));
  if (twist.weights.some((x) => x.ph !== "" || x.v !== "")) throw new Error("new russian-twist should have empty weight hints: " + JSON.stringify(twist.weights));

  const wood = cards.find((c) => c.id === "cable-woodchoppers");
  if (!wood || wood.missing) throw new Error("cable-woodchoppers card missing");
  if (wood.opt) throw new Error("cable-woodchoppers is optional");
  if (!/Cable woodchoppers/.test(wood.name) || !/Cable/.test(wood.name)) throw new Error("woodchopper label " + wood.name);
  if (!/hips/i.test(wood.how)) throw new Error("woodchopper cue " + wood.how);
  if (!/reps per side/i.test(wood.wlog)) throw new Error("woodchopper weight log " + wood.wlog);
  if (wood.sets !== 3) throw new Error("woodchopper sets " + wood.sets);
  if (wood.weights.some((x) => x.v !== "")) throw new Error("today copied a historical woodchopper into the box: " + JSON.stringify(wood.weights));
  if (wood.weights.some((x) => x.ph !== "50")) throw new Error("woodchopper weight hint was not the heaviest 50: " + JSON.stringify(wood.weights));
  if (!wood.heaviest) throw new Error("woodchopper heaviest line missing");

  const pallof = cards.find((c) => c.id === "pallof-press");
  if (!pallof || pallof.missing) throw new Error("pallof-press card missing");
  if (pallof.opt) throw new Error("pallof-press is optional");
  if (!/Pallof press/.test(pallof.name) || !/Cable/.test(pallof.name)) throw new Error("pallof label " + pallof.name);
  if (!/chest height/i.test(pallof.how) || !/rotation/i.test(pallof.how)) throw new Error("pallof cue " + pallof.how);
  if (pallof.tgt !== "Targets: Obliques, core") throw new Error("pallof targets " + pallof.tgt);
  if (!/reps per side/i.test(pallof.wlog)) throw new Error("pallof weight log " + pallof.wlog);
  if (pallof.sets !== 3 || pallof.weights.some((x) => x.ph !== "" || x.v !== "")) throw new Error("pallof boxes " + JSON.stringify(pallof));

  const bike = cards.find((c) => c.id === "bicycle-crunch");
  if (!bike || bike.missing || !bike.opt) throw new Error("bicycle crunch missing or not optional");

  await openPlan("lower");
  await page.screenshot({ path: path.join(ART, "v51-lower-abs-iphone13.png"), fullPage: true });
  const lowerWood = await page.evaluate(() => {
    const card = document.querySelector('#woRoster .exc[data-id="cable-woodchoppers"]');
    return card ? [...card.querySelectorAll('input[data-f="0"]')].map((el) => el.placeholder) : null;
  });
  if (!lowerWood || lowerWood.some((ph) => ph !== "50")) throw new Error("lower woodchopper hint " + JSON.stringify(lowerWood));

  // Logging the new weighted abs saves on today and leaves older records untouched.
  await openPlan("legs");
  await page.evaluate(() => {
    const fill = (id, w, r) => {
      const wt = document.querySelector('#woRoster input[data-id="' + id + '"][data-s="0"][data-f="0"]');
      const rp = document.querySelector('#woRoster input[data-id="' + id + '"][data-s="0"][data-f="1"]');
      wt.value = w; wt.dispatchEvent(new Event("input", { bubbles: true }));
      rp.value = r; rp.dispatchEvent(new Event("input", { bubbles: true }));
    };
    fill("russian-twist", "20", "12");
    fill("pallof-press", "25", "12");
    fill("cable-woodchoppers", "45", "12");
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nn-v1:wo:2026-12-26")));
  if (!saved || saved.ex["russian-twist"].s[0][0] !== "20" || saved.ex["pallof-press"].s[0][0] !== "25" || saved.ex["cable-woodchoppers"].s[0][0] !== "45") {
    throw new Error("today did not save the new abs: " + JSON.stringify(saved && saved.ex));
  }
  const hist = await page.evaluate(() => JSON.stringify({
    d20: localStorage.getItem("nn-v1:wo:2026-12-20"),
    d24: localStorage.getItem("nn-v1:wo:2026-12-24")
  }));
  if (hist !== beforeHist) throw new Error("historical workout records were rewritten");
  const kept = await page.evaluate(() => ({
    plank: window.__nn.loadWo("2026-12-20").ex.plank,
    wood: window.__nn.loadWo("2026-12-20").ex["cable-woodchoppers"],
    bike: window.__nn.loadWo("2026-12-24").ex["bicycle-crunch"]
  }));
  if (!kept.plank || kept.plank.s[0][0] !== "45") throw new Error("historical plank log lost: " + JSON.stringify(kept.plank));
  if (!kept.wood || kept.wood.s[0][0] !== "50") throw new Error("historical woodchopper log lost: " + JSON.stringify(kept.wood));
  if (!kept.bike || kept.bike.s[0][1] !== "15") throw new Error("Dec 24 bicycle log lost: " + JSON.stringify(kept.bike));

  const oldLower = await page.evaluate(() => window.__nn.inferSession({ ex: {
    "bulgarian-split-squat": { s: [["20", "10"]], d: true },
    "hip-thrust": { s: [["45", "10"]], d: true },
    "cable-leg-extension": { s: [["50", "12"]], d: true },
    "cable-leg-curl": { s: [["50", "12"]], d: true },
    plank: { s: [["45"]], d: true }
  }}));
  if (oldLower !== "lower") throw new Error("old plank/hip-thrust log no longer infers lower: " + oldLower);
  const oldWood = await page.evaluate(() => window.__nn.inferSession(window.__nn.loadWo("2026-12-20")));
  if (oldWood !== "legs") throw new Error("Dec 20 woodchopper/plank day no longer infers legs: " + oldWood);

  if (errors.length) throw new Error(errors.join("\n"));
  console.log(JSON.stringify({ ok: true, version: want, posts, today: TODAY }));
  await browser.close();
  server.close();
}

main().catch((err) => { console.error(err); process.exit(1); });

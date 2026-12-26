/**
 * iPhone 13 checks: Pizza base and Tofu are selectable on the Meals tab,
 * macros scale correctly, and existing meal logging still works.
 * Uses an in-memory copy of a seeded day. Never calls the live npoint host.
 * Run: node test/meals-foods-v50.mjs
 */
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";

const require = createRequire("/tmp/pw/node_modules/playwright/package.json");
const { chromium, devices } = require("playwright");
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ART = process.env.ART || "/opt/cursor/artifacts";
const PORT = +(process.env.PORT || 8770);
const DAY = "2026-12-25";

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

function near(a, b) { return Math.abs(a - b) < 1e-6; }

const pizzaMeal = {
  v: 2,
  meals: [
    {
      id: "keep-breakfast",
      slot: "Meal 1",
      name: "",
      t: "",
      items: [{ fid: "egg", n: "Whole egg, boiled", a: 1, b: 1, s: "egg", pl: "eggs", st: 1, k: 72, p: 6.3, c: 0.4, f: 4.8, sn: "Egg", cnt: 1 }],
      u: 1
    },
    {
      id: "homemade-pizza",
      slot: "Meal 5",
      name: "Homemade Pizza",
      t: "",
      items: [
        { fid: "pizza_base", n: "Pizza crust & sauce (Compliments, 1/4 crust)", a: 2, b: 1, s: "quarter", pl: "quarters", st: 1, k: 180, p: 7, c: 37, f: 1.5, sn: "Pizza base (1/4)", cnt: 2 },
        { fid: "paneer_g", n: "Paneer, regular", a: 75, b: 100, s: "g", pl: "g", st: 50, k: 265, p: 18.3, c: 1.2, f: 20.8, sn: "Paneer", am: 1, sz: "75 g" }
      ],
      u: 2
    }
  ]
};

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).v;
  if (want !== "2026.12.25-50") throw new Error("version.json " + want);
  if (!html.includes('var APP_VERSION="' + want + '"')) throw new Error("APP_VERSION mismatch");
  if (!html.includes('["pizza_base","Pizza crust & sauce (Compliments, 1/4 crust)",1,"quarter","quarters",1,180,7,37,1.5,2]')) throw new Error("pizza_base FOODS row missing");
  if (!html.includes('["tofu_g","Tofu, firm",100,"g","g",50,144,17.3,2.8,8.7,0]')) throw new Error("existing tofu_g FOODS row changed");
  if (!html.includes('["pizza","Pizza (regular slice)",1,"slice","slices",1,285,12,36,10,2]')) throw new Error("existing pizza slice changed");
  if (!html.includes('["paneer_g","Paneer, regular",100,"g","g",50,265,18.3,1.2,20.8,0]')) throw new Error("existing paneer_g changed");

  const mealsJson = JSON.stringify(pizzaMeal);
  let bin = { _rev: 1, ["nn-v1:meals:" + DAY]: { t: 1, v: mealsJson } };
  const seed = { ["nn-v1:meals:" + DAY]: mealsJson };
  let posts = 0;
  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const ctx = await browser.newContext({ ...devices["iPhone 13"], timezoneId: "America/Toronto" });
  await ctx.route("https://api.npoint.io/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") { posts++; bin = JSON.parse(req.postData()); await route.fulfill({ status: 200, contentType: "application/json", body: req.postData() }); }
    else await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bin) });
  });
  await ctx.addInitScript((entries) => {
    if (sessionStorage.getItem("nn-test-seeded")) return;
    for (const [k, v] of entries) localStorage.setItem(k, v);
    sessionStorage.setItem("nn-test-seeded", "1");
  }, Object.entries(seed));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-25T19:30:00-05:00") });
  await page.goto("http://127.0.0.1:" + PORT + "/index.html#meals", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__nn && document.getElementById("mList"));
  const ver = await page.evaluate(() => document.getElementById("appVer").textContent);
  if (!ver.includes(want)) throw new Error("version text " + ver);

  const listed = await page.locator("#mList").innerText();
  if (!/Pizza base/.test(listed) || !/Egg/.test(listed) || !/Meal 5/.test(listed)) throw new Error("seeded meals missing: " + listed);
  const pizzaCard = await page.locator('.lm[data-mid="homemade-pizza"] .lmm').innerText();
  // 2 quarters pizza base 360 + 75 g paneer 198.75 = 558.75 → 559 kcal
  if (!/559/.test(pizzaCard)) throw new Error("seeded pizza meal kcal " + pizzaCard);

  await page.click("#mLogBtn");
  await page.waitForSelector("#lList .lrow");

  async function visibleNames() {
    return page.evaluate(() => [...document.querySelectorAll("#lList .lrow")].filter((r) => !r.hidden).map((r) => (r.querySelector(".lname b") || {}).textContent || ""));
  }
  async function search(q) {
    await page.fill("#lQ", q);
    await page.waitForTimeout(50);
    return visibleNames();
  }

  const pizzaHits = await search("pizza");
  if (!pizzaHits.includes("Pizza") || !pizzaHits.includes("Pizza base (1/4)")) throw new Error("pizza search " + JSON.stringify(pizzaHits));
  const crustHits = await search("crust");
  if (!crustHits.includes("Pizza base (1/4)")) throw new Error("crust search " + JSON.stringify(crustHits));
  const tofuHits = await search("tofu");
  if (!tofuHits.includes("Tofu")) throw new Error("tofu search " + JSON.stringify(tofuHits));
  const extraHits = await search("extra-firm");
  if (!extraHits.includes("Tofu")) throw new Error("extra-firm search " + JSON.stringify(extraHits));
  await page.click("#lQx");

  const pizzaRow = page.locator('.lrow[data-f="pizzabase"]');
  await pizzaRow.scrollIntoViewIfNeeded();
  const pizzaMeta = await pizzaRow.locator(".lname").innerText();
  if (!/Pizza base \(1\/4\)/.test(pizzaMeta) || !/180 kcal/.test(pizzaMeta) || !/P 7/.test(pizzaMeta)) throw new Error("pizza base row " + pizzaMeta);
  await pizzaRow.locator('button[data-d="1"]').click();
  await pizzaRow.locator('button[data-d="1"]').click();
  const pizzaCount = await page.locator('.lrow[data-f="pizzabase"] .ln').innerText();
  if (pizzaCount !== "2") throw new Error("pizza count " + pizzaCount);
  let bar = await page.locator("#lGo").innerText();
  if (!/360/.test(bar) || !/14/.test(bar)) throw new Error("2 quarters bar " + bar);
  await pizzaRow.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(ART, "meals_picker_pizza_base_two_quarters.png") });

  const tofuRow = page.locator('.lrow[data-f="tofu"]');
  await tofuRow.scrollIntoViewIfNeeded();
  await tofuRow.locator('button[data-z="1"]').click();
  const tofuAmt = await page.locator('.lrow[data-f="tofu"] input[data-amt]').inputValue();
  if (tofuAmt !== "100") throw new Error("tofu amount " + tofuAmt);
  const tofuMeta = await page.locator('.lrow[data-f="tofu"] .lname').innerText();
  if (!/144 kcal/.test(tofuMeta) || !/P 17.3/.test(tofuMeta)) throw new Error("100 g tofu row " + tofuMeta);
  bar = await page.locator("#lGo").innerText();
  if (!/504/.test(bar)) throw new Error("pizza+tofu bar " + bar);

  await page.locator('.lrow[data-f="tofu"] input[data-amt]').fill("150");
  await page.locator('.lrow[data-f="tofu"] input[data-amt]').dispatchEvent("input");
  const tofu150 = await page.locator('.lrow[data-f="tofu"] .lname small').innerText();
  if (!/216 kcal/.test(tofu150) || !/P 26/.test(tofu150)) throw new Error("150 g tofu " + tofu150);
  await page.locator('.lrow[data-f="tofu"] input[data-amt]').fill("100");
  await page.locator('.lrow[data-f="tofu"] input[data-amt]').dispatchEvent("input");

  await page.screenshot({ path: path.join(ART, "meals_picker_pizza_base_and_tofu.png") });
  await page.click("#lGo");
  await page.waitForSelector("#mList .lm");
  const saved = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), "nn-v1:meals:" + DAY));
  const logged = saved.meals.find((m) => (m.items || []).some((it) => it.fid === "pizza_base" && it.fid !== undefined && m.id !== "homemade-pizza"));
  if (!logged) throw new Error("new meal not saved " + JSON.stringify(saved.meals.map((m) => m.id)));
  const pb = logged.items.find((it) => it.fid === "pizza_base");
  const tf = logged.items.find((it) => it.fid === "tofu_g");
  if (!pb || pb.a !== 2 || pb.b !== 1 || pb.s !== "quarter" || pb.k !== 180 || pb.p !== 7 || pb.c !== 37 || pb.f !== 1.5) throw new Error("logged pizza_base " + JSON.stringify(pb));
  if (!tf || tf.a !== 100 || tf.b !== 100 || tf.k !== 144 || tf.p !== 17.3 || tf.c !== 2.8 || tf.f !== 8.7) throw new Error("logged tofu_g " + JSON.stringify(tf));
  const pizzaMac = { k: pb.k * (pb.a / pb.b), p: pb.p * (pb.a / pb.b), c: pb.c * (pb.a / pb.b), f: pb.f * (pb.a / pb.b) };
  if (!near(pizzaMac.k, 360) || !near(pizzaMac.p, 14) || !near(pizzaMac.c, 74) || !near(pizzaMac.f, 3)) throw new Error("pizza macros " + JSON.stringify(pizzaMac));
  const tofuMac = { k: tf.k * (tf.a / tf.b), p: tf.p * (tf.a / tf.b), c: tf.c * (tf.a / tf.b), f: tf.f * (tf.a / tf.b) };
  if (!near(tofuMac.k, 144) || !near(tofuMac.p, 17.3) || !near(tofuMac.c, 2.8) || !near(tofuMac.f, 8.7)) throw new Error("tofu macros " + JSON.stringify(tofuMac));

  const keep = saved.meals.find((m) => m.id === "keep-breakfast");
  const oldPizza = saved.meals.find((m) => m.id === "homemade-pizza");
  if (!keep || keep.items[0].fid !== "egg" || keep.items[0].a !== 1) throw new Error("breakfast history changed");
  if (!oldPizza || oldPizza.items[0].fid !== "pizza_base" || oldPizza.items[0].a !== 2 || oldPizza.name !== "Homemade Pizza") throw new Error("seeded pizza history changed");

  await page.click('.lm[data-mid="homemade-pizza"] [data-edit]');
  await page.waitForSelector("#lList .lrow");
  const editPizza = await page.locator('.lrow[data-f="pizzabase"] .ln').innerText();
  if (editPizza !== "2") throw new Error("edit pizza_base count " + editPizza);
  const fx = await page.locator("#lList .lsec").first().innerText();
  if (/Already in this meal/.test(await page.locator("#lList").innerText()) && /saved item/.test(await page.locator("#lList").innerText())) {
    const savedItems = await page.locator("#lList").innerText();
    if (/Pizza crust/.test(savedItems) && /saved item/.test(savedItems)) throw new Error("pizza_base stayed unmatched: " + savedItems);
  }
  await page.locator('.lrow[data-f="pizzabase"] button[data-d="1"]').click();
  const editBar = await page.locator("#lGo").innerText();
  // 3 quarters pizza base 540 + 75 g paneer 198.75 = 738.75 → 739
  if (!/739/.test(editBar)) throw new Error("edit 3 quarters bar " + editBar);
  await page.screenshot({ path: path.join(ART, "meals_edit_logged_pizza_base.png") });
  await page.click("#lCancel");
  const afterCancel = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), "nn-v1:meals:" + DAY));
  const still = afterCancel.meals.find((m) => m.id === "homemade-pizza");
  if (!still || still.items[0].a !== 2) throw new Error("cancel edit mutated history");

  const eggStill = await page.evaluate(() => {
    const foods = [...document.querySelectorAll("#mList .lmi")].map((e) => e.textContent).join(" | ");
    return foods;
  });
  if (!/Egg/.test(eggStill)) throw new Error("existing egg meal disappeared " + eggStill);

  if (errors.length) throw new Error("page errors " + errors.join("\n"));
  await browser.close();
  server.close();
  console.log(JSON.stringify({ ok: true, version: want, posts, pizza: pizzaMac, tofu: tofuMac }));
}
main().catch((e) => { console.error(e); process.exit(1); });

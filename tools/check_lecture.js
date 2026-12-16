// Walk a rendered lecture's slides in a real browser and report, for every slide:
// whether it fits the 1280x720 page (with all its click-reveals showing and its SQL
// runner's result on screen), what each runner returned, and whether a Check exercise
// rejects its starting query and accepts its solution. Each runner is run twice, and must
// give the same result both times.
//   quarto render && node tools/check_lecture.js 02-select-and-filter [--shots DIR] [slide numbers to screenshot]
// Needs Playwright with Chromium. Exit code 1 if any slide overflows or a Check misbehaves.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const name = (args.shift() || "").replace(/\.(qmd|html)$/, "");
let shots = null; const want = [];
while (args.length) { const a = args.shift(); if (a === "--shots") shots = args.shift(); else want.push(Number(a)); }
if (!name) { console.error("usage: node tools/check_lecture.js NN-lecture-id [--shots DIR] [slide numbers]"); process.exit(2); }
const site = path.join(__dirname, "..", "_site");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".sql": "text/plain", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };

const server = http.createServer((req, res) => {
  const file = path.join(site, decodeURIComponent(req.url.split("?")[0]));
  if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

server.listen(0, async () => {
  let bad = 0;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) => { if (r.url().includes("localhost")) errors.push("FAILED " + r.url()); });
  await page.goto(`http://localhost:${server.address().port}/lectures/${name}.html`);
  await page.waitForFunction("window.Reveal && Reveal.isReady()");
  const total = await page.evaluate("Reveal.getTotalSlides()");
  console.log(total, "slides", total >= 40 ? "(TOO MANY: keep it under 40)" : "");
  if (total >= 40) bad++;
  for (let i = 0; i < total; i++) {
    const info = await page.evaluate(() => {
      document.querySelectorAll("[data-cur]").forEach((e) => e.removeAttribute("data-cur"));
      const s = Reveal.getCurrentSlide(); s.setAttribute("data-cur", "1");
      let guard = 0; while (Reveal.availableFragments().next && guard++ < 40) Reveal.nextFragment();
      return { title: (s.querySelector("h1,h2") || {}).textContent || "", h: s.scrollHeight, runners: s.querySelectorAll(".sql-runner").length };
    });
    let note = "";
    for (let r = 0; r < info.runners; r++) {
      const box = page.locator("[data-cur] .sql-runner").nth(r);
      const done = async () => { await box.locator(".sql-run:not([disabled])").waitFor({ timeout: 90000 }); await page.waitForTimeout(150); };
      await box.locator(".sql-run").click(); await done();
      const error = await box.locator(".sql-error").count() ? "ERROR: " + (await box.locator(".sql-error").innerText()).replace(/\n/g, " / ") : "";
      note += ` | run: ${await box.locator(".sql-status").innerText()} ${error}`;
      // A box must give the same answer when it is run a second time.
      const first = (await box.locator(".sql-status").innerText()) + error;
      await box.locator(".sql-run").click(); await done();
      const again = (await box.locator(".sql-status").innerText()) + (await box.locator(".sql-error").count() ? "ERROR: " + (await box.locator(".sql-error").innerText()).replace(/\n/g, " / ") : "");
      const expected = await box.evaluate((b) => b.dataset.rerun === "differs");   // rerun="differs" on the div
      if (again !== first && !expected && !/Execution Time|actual time/.test(again + first)) { bad++; note += ` | DIFFERENT ON SECOND RUN: ${again}`; }
      if (await box.locator(".sql-check").count()) {
        await box.locator(".sql-check").click(); await done();
        const first = await box.locator(".sql-verdict").count() ? await box.locator(".sql-verdict").innerText() : "(no verdict)";
        if (first.startsWith("✓")) { bad++; note += " | CHECK ACCEPTS THE STARTING QUERY"; }
        const solution = await box.evaluate((b) => b.sqlSolution);
        await box.locator(".sql-editor").fill(solution); await box.locator(".sql-check").click(); await done();
        const second = await box.locator(".sql-verdict").count() ? await box.locator(".sql-verdict").innerText() : "(no verdict)";
        if (!second.startsWith("✓")) { bad++; note += " | CHECK REJECTS ITS OWN SOLUTION: " + second; } else note += " | check ok";
        // An exercise with versions: each one must reject its start, accept its solution,
        // and ask for something different from the others (or one answer serves everyone).
        const versions = await box.evaluate((b) => b.sqlVersions);
        if (versions > 1) {
          const mine = await box.evaluate((b) => b.sqlVersion), solutions = new Set();
          for (let v = 0; v < versions; v++) {
            const sql = await box.evaluate((b, n) => { b.sqlUseVersion(n); return b.sqlSolution; }, v);
            solutions.add(sql);
            await box.locator(".sql-check").click(); await done();
            const before = await box.locator(".sql-verdict").count() ? await box.locator(".sql-verdict").innerText() : "";
            await box.locator(".sql-editor").fill(sql); await box.locator(".sql-check").click(); await done();
            const after = await box.locator(".sql-verdict").count() ? await box.locator(".sql-verdict").innerText() : "";
            const rows = await box.locator(".sql-table tbody tr").count();
            if (before.startsWith("✓") || !after.startsWith("✓") || rows === 0) { bad++; note += ` | VERSION ${v + 1} OF ${versions} IS NOT A FAIR QUESTION (${before.startsWith("✓") ? "start passes" : !after.startsWith("✓") ? "solution fails" : "no rows"})`; }
          }
          if (solutions.size < versions) { bad++; note += " | TWO VERSIONS ARE THE SAME"; }
          await box.evaluate((b, n) => b.sqlUseVersion(n), mine);
          note += ` | ${versions} versions ok`;
        }
      }
    }
    // A practice problem: a wrong answer is not accepted, the right one is, and the slide
    // still fits with the worked steps showing.
    for (const box of await page.locator("[data-cur] .practice-box").all()) {
      const right = await box.evaluate((b) => b.practiceAnswer);
      await box.locator(".practice-input").fill(String(right + 1)); await box.locator(".practice-check").click();
      const wrong = await box.locator(".practice-verdict").innerText();
      await box.locator(".practice-input").fill(String(right)); await box.locator(".practice-check").click();
      const ok = await box.locator(".practice-verdict").innerText();
      if (!wrong.startsWith("Not yet") || !ok.startsWith("✓") || !(await box.locator(".practice-steps").count())) { bad++; note += " | PRACTICE PROBLEM MISBEHAVES"; }
      else note += " | practice ok";
      info.h = await page.evaluate(() => Reveal.getCurrentSlide().scrollHeight);
    }
    // A multiple-choice question on a slide is answered once, by the first student to speak.
    if (await page.locator("[data-cur] .upper-alpha").count()) { bad++; note += " | MULTIPLE CHOICE ON A SLIDE: mark the slide {.reading-only} (docs/questions.md)"; }
    if (info.runners) info.h = await page.evaluate(() => Reveal.getCurrentSlide().scrollHeight);
    const over = info.h > 721;
    if (over) bad++;
    console.log(String(i + 1).padStart(2), over ? `OVERFLOW by ${info.h - 720}px` : "ok", "|", info.title.slice(0, 60), note.slice(0, 400));
    if (shots) await page.waitForTimeout(350);          // let click-reveals finish fading in
    if (shots && (want.length === 0 || want.includes(i + 1))) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `slide-${String(i + 1).padStart(2, "0")}.png`) }); }
    await page.evaluate("Reveal.next()"); await page.waitForTimeout(60);
  }
  if (errors.length) { bad++; console.log("page errors:", errors.slice(0, 8)); }
  console.log(bad ? `${bad} problem(s)` : "all good");
  await browser.close(); server.close(); process.exit(bad ? 1 : 0);
});

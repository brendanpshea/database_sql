// Use the practice console (theme/console/console.js) in a real browser, the way a
// student would, and report what breaks.
//   1. console/index.html: free play has no tasks. With ?lab=intern-access, do the lab by
//      clicking and typing, and expect all four tasks to end up done; run a query as alex
//      and expect it to be refused. A second roles lab loads with other people in it.
//      With ?lab=four-days, pick the right cause for each day and expect "Correct".
//   2. console/demo.html: every slide with a console panel must load it and fit 1280x720.
//   quarto render && node tools/check_console.js [--shots DIR]
// Needs Playwright with Chromium. Exit code 1 if anything is wrong.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const shots = args[0] === "--shots" ? args[1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const site = path.join(__dirname, "..", "_site");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".sql": "text/plain" };
const server = http.createServer((req, res) => {
  const file = path.join(site, decodeURIComponent(req.url.split("?")[0].split("#")[0]));
  if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

let bad = 0;
const expect = (ok, what) => { console.log((ok ? "  ok   " : "  FAIL ") + what); if (!ok) bad++; };

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) => { if (r.url().includes("localhost")) errors.push("FAILED " + r.url()); });
  const shot = async (name) => { if (shots) { await page.waitForTimeout(200); await page.screenshot({ path: path.join(shots, name + ".png"), fullPage: true }); } };

  // --- 1. The whole console ---
  const open = async (query) => {
    await page.goto(base + "/console/index.html" + query);
    await page.locator(".con-shell").waitFor();
  };
  const roles = page.locator(".con-roles");
  const done = () => page.locator(".con-tasklist li.con-done").count();
  const tasks = () => page.locator(".con-tasklist li").count();

  console.log("console/index.html: free play");
  await open("");
  await roles.locator(".con-matrix").waitFor({ timeout: 60000 });
  expect(await tasks() === 0, "free play has no tasks");
  expect(await roles.locator('[data-key^="grant:"]:checked').count() === 0, "in free play the first person shown (alex) has nothing granted");
  expect(await page.locator("[data-section]").count() === 4, "free play shows all four sections");

  // The clock and events. In free play alex has no privileges, so the real event is refused.
  const clock = () => page.locator(".con-stage > .con-clock .con-clock-time").innerText();
  const firing = () => page.locator(".con-monitor .con-firing").count();
  const section = (key) => page.locator(`[data-section="${key}"]`).click();
  expect(await clock() === "12:00", "the day starts at 12:00");
  await section("monitoring");
  expect(await page.locator(".con-diagnose").count() === 0, "free play monitoring asks no question");
  expect(await firing() === 0, "nothing is firing at noon");
  await section("simulate");
  await page.locator('[data-event="slow"]').click();
  await page.locator(".con-stage > .con-clock button", { hasText: "+1 hour" }).click();
  expect(await clock() === "13:00", "+1 hour moves the clock to 13:00");
  await section("monitoring");
  expect(await firing() === 2, "an hour after the slow query starts, two alerts are firing");
  expect(/statement: SELECT \* FROM sales/.test(await page.locator(".con-loglines").innerText()), "and the server log shows the statement");
  await shot("live-slow");
  await section("simulate");
  await page.locator(".con-happened button", { hasText: "Stop it" }).click();
  await page.locator(".con-stage > .con-clock button", { hasText: "+1 hour" }).click();
  await section("monitoring");
  expect(await firing() === 0 && await page.locator(".con-monitor .con-ended").count() === 2, "an hour after it is stopped, both alerts have ended");

  await section("simulate");
  await page.locator('[data-event="prices"]').click();
  await page.locator(".con-happened", { hasText: "refused" }).waitFor();
  await page.locator('[data-event="logins"]').click();
  await shot("simulate");
  await section("activity");
  await page.locator(".con-activity-table").waitFor({ timeout: 60000 });
  expect(/alex[\s\S]*UPDATE products SET price = 0.99;[\s\S]*refused: permission denied/.test(await page.locator(".con-activity-table").innerText()), "the activity log shows alex's UPDATE was refused");
  // Give alex UPDATE on products, and the same event goes through.
  await section("roles");
  await roles.locator('[data-key="grant:products:UPDATE"]').check();
  await section("simulate");
  await page.locator('[data-event="prices"]').click();
  await page.locator(".con-happened", { hasText: "82 rows affected" }).waitFor();
  await section("activity");
  const activity = await page.locator(".con-activity-table").innerText();
  expect(/GRANT UPDATE ON products TO alex;/.test(activity) && /ok: 82 rows affected/.test(activity), "after a GRANT (also logged), the same event changes all 82 prices");
  await shot("activity");
  await page.locator(".con-stage > .con-clock button", { hasText: "Start the day again" }).click();
  expect(await clock() === "12:00" && await page.locator(".con-happenedlist li").count() === 0, "'Start the day again' clears the day");

  console.log("console/index.html?lab=accountant");
  await open("?lab=accountant");
  await page.locator(".con-tasklist").waitFor({ timeout: 60000 });
  expect(await tasks() === 3 && await done() === 0, "the accountant lab has three tasks, none done");
  expect(await roles.locator(".con-detail h3", { hasText: "dana" }).count() === 1, "it starts on dana, who is not in the other lab");
  await shot("lab-accountant");

  await open("?lab=nonsense");
  expect(/no lab named/.test(await page.locator(".con-lab .con-problem").innerText()), "an unknown lab says so and falls back to free play");

  console.log("console/index.html?lab=intern-access");
  await open("?lab=intern-access");
  await page.locator(".con-tasklist").waitFor({ timeout: 60000 });
  await roles.locator(".con-matrix").waitFor();
  const grant = (table, priv) => roles.locator(`[data-key="grant:${table}:${priv}"]`);
  await shot("roles-start");
  expect(await done() === 0, "no task is done at the start");

  const runAs = async (sql) => {
    await roles.locator(".con-editor").fill(sql);
    await roles.locator(".con-try .con-primary").click();
    await roles.locator(".con-ran-as").waitFor();
    return roles.locator(".con-try-output").innerText();
  };
  expect(/1 row affected/.test(await runAs("UPDATE products SET price = 1 WHERE product_id = 55;")), "at the start, alex can change a price");

  // Task 1: alex keeps SELECT only.
  for (const table of ["artists", "albums", "products", "customers", "sales", "sale_items"]) {
    for (const priv of ["INSERT", "UPDATE", "DELETE"]) await grant(table, priv).uncheck();
  }
  expect(await done() === 1, "task 1 done after clearing alex's INSERT, UPDATE and DELETE boxes");
  expect(/permission denied for table products/i.test(await runAs("UPDATE products SET price = 1 WHERE product_id = 55;")), "now the same UPDATE as alex is refused");
  const log = await roles.locator(".con-log").innerText();
  expect(log.includes("REVOKE DELETE ON sale_items FROM alex;"), "the log shows the REVOKE statements");

  // Task 2: a group named interns that can read three tables.
  expect(await roles.locator(".con-newrole .con-problem").innerText() === "", "no complaint before a name is typed");
  await roles.locator(".con-newrole input[type=text]").fill("Interns!");
  await roles.locator(".con-newrole button").click();
  expect((await roles.locator(".con-newrole .con-problem").innerText()).length > 0, "a bad role name is refused with a reason");
  await roles.locator(".con-newrole input[type=text]").fill("interns");
  await roles.locator(".con-newrole button").click();
  await roles.locator(".con-detail h3", { hasText: "interns" }).waitFor();
  for (const table of ["artists", "albums", "products"]) await grant(table, "SELECT").check();
  expect(await done() === 2, "task 2 done after creating interns and granting SELECT on three tables");

  // Task 3: alex is a member of interns and has nothing of their own.
  await roles.locator('[data-key="role:alex"]').click();
  await roles.locator('[data-key="member:interns"]').check();
  for (const table of ["artists", "albums", "products", "customers", "sales", "sale_items"]) await grant(table, "SELECT").uncheck();
  expect(await done() === 3, "task 3 done after moving alex into interns");
  expect(await roles.locator(".con-via", { hasText: "via interns" }).count() === 3, "alex's three remaining privileges are marked 'via interns'");
  expect(/permission denied for table customers/i.test(await runAs("SELECT * FROM customers;")), "alex can no longer read customers");
  expect(/47 rows/.test(await runAs("SELECT title FROM albums;")), "alex can still read albums, through the group");

  // Task 4: sam is gone.
  await roles.locator('[data-key="role:sam"]').click();
  await roles.locator(".con-danger").click();
  await roles.locator('[data-key="role:sam"]').waitFor({ state: "detached" });
  expect(await done() === 4, "task 4 done after deleting sam");
  await shot("roles-done");

  await roles.locator("button", { hasText: "Reset the console" }).click();
  await roles.locator('[data-key="role:sam"]').waitFor();
  expect(await done() === 0, "Reset puts everything back");
  expect(/1 row affected/.test(await runAs("UPDATE products SET price = 1 WHERE product_id = 55;")), "after the reset alex can change a price again");

  console.log("console/index.html?lab=four-days");
  await open("?lab=four-days");
  expect((await page.locator(".con-monitor select option").first().innerText()) === "Day 1", "in the lab the days are numbered, not named");
  const monitor = page.locator(".con-monitor");
  const answers = { normal: "nothing", slow: "slow", leak: "leak", disk: "disk" };
  for (const scenario of Object.keys(answers)) {
    await monitor.locator("select").selectOption(scenario);
    const firing = await monitor.locator(".con-firing").count();
    expect((scenario === "normal") === (firing === 0), `${scenario}: ${firing} alert(s) firing at the end of the day`);
    await monitor.locator(`input[type=radio][value="${scenario === "normal" ? "disk" : "nothing"}"]`).check();
    await monitor.locator(".con-diagnose .con-primary").click();
    expect((await monitor.locator(".con-verdict").innerText()).startsWith("Not yet"), `${scenario}: a wrong cause is not accepted`);
    await monitor.locator(`input[type=radio][value="${answers[scenario]}"]`).check();
    await monitor.locator(".con-diagnose .con-primary").click();
    expect((await monitor.locator(".con-verdict").innerText()).startsWith("✓ Correct"), `${scenario}: the right cause is accepted`);
    await shot("monitoring-" + scenario);
  }
  // Moving an alert rule changes the alerts.
  await monitor.locator("select").selectOption("normal");
  const cpuRule = monitor.locator(".con-rule input").first();
  await cpuRule.fill("20"); await cpuRule.dispatchEvent("change");
  expect(await monitor.locator(".con-alertlist li").count() > 0, "lowering the CPU rule to 20 raises alerts on the ordinary day");
  const chartBox = await monitor.locator(".con-chart svg").first().boundingBox();
  await page.mouse.move(chartBox.x + chartBox.width / 2, chartBox.y + chartBox.height / 2);
  expect(/^1[12]:\d\d/.test(await monitor.locator(".con-chart-value").nth(2).innerText()), "pointing at one chart shows the reading at that time on the others");

  // --- 2. The demo slides ---
  console.log("console/demo.html");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(base + "/console/demo.html");
  await page.waitForFunction("window.Reveal && Reveal.isReady()");
  const total = await page.evaluate("Reveal.getTotalSlides()");
  for (let i = 0; i < total; i++) {
    const has = await page.evaluate(() => {
      let guard = 0; while (Reveal.availableFragments().next && guard++ < 40) Reveal.nextFragment();
      return Reveal.getCurrentSlide().querySelectorAll(".db-console").length;
    });
    if (has) await page.waitForFunction(() => Array.from(Reveal.getCurrentSlide().querySelectorAll(".db-console")).every((b) => b.conReady), null, { timeout: 60000 });
    const eventButton = page.locator(".reveal section.present [data-event]").first();
    if (await eventButton.count()) {
      await eventButton.click();
      await page.locator(".reveal section.present .con-clock button", { hasText: "+1 hour" }).click();
      expect(/password authentication failed/.test(await page.locator(".reveal section.present .con-loglines").innerText()), "on the slide, the event shows in the log after an hour");
    }
    const tryButton = page.locator(".reveal section.present .con-try .con-primary");
    if (await tryButton.count()) { await tryButton.click(); await page.locator(".reveal section.present .con-ran-as").waitFor(); }
    const firstBox = page.locator('.reveal section.present [data-key^="grant:"]').first();
    if (await firstBox.count()) { await firstBox.click(); await page.locator(".reveal section.present pre.con-sql").waitFor(); }
    const info = await page.evaluate(() => { const s = Reveal.getCurrentSlide(); return { title: (s.querySelector("h1,h2") || {}).textContent || "", h: s.scrollHeight }; });
    expect(info.h <= 721, `slide ${i + 1} fits (${info.h}px): ${info.title.trim()}`);
    if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(shots, `demo-${String(i + 1).padStart(2, "0")}.png`) }); }
    await page.evaluate("Reveal.next()");
  }
  errors.forEach((e) => { console.log("  PAGE ERROR " + e); bad++; });
  await browser.close();
  server.close();
  console.log(bad ? `${bad} problem(s)` : "all good");
  process.exit(bad ? 1 : 0);
});

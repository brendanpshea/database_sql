// The practice console: a small database admin console for Half Moon Records, for the
// lectures on running and securing a database. Admins do most of that work by clicking in
// a console, not by typing SQL, so students get a console to click in.
//
// The console is only the tool. What is in it to work on comes from somewhere else:
//   data/records/staff.sql          the shop's ordinary staff, as roles
//   console/labs/<id>.json          a LAB: a title, setup SQL that changes the starting
//                                   state (console/labs/<id>.setup.sql), tasks, and which
//                                   panels and monitoring days to show. A task's check is
//                                   a SQL query that returns true when the task is done,
//                                   so a new lab is a data file: no code changes here.
//                                   console/labs/README.md says how to write one.
//
//   console/index.html                              the whole console: free play
//   console/index.html?lab=intern-access            the whole console, with that lab
//   ::: {.console panel="roles" role="alex" lab="intern-access"}       one panel on a slide
//   ::: {.console panel="monitoring" scenario="disk" metrics="disk,cpu"}        a fixed day
//   ::: {.console panel="monitoring" live="true" events="logins" metrics="conns" log="true"}
//                                              today, with the clock and a button to start the event
//
// Two kinds of panel, and each says which it is:
//   roles       REAL. It runs on the same in-browser PostgreSQL as the SQL runner
//               (theme/sql/runner.js, which must load first). A checkbox runs GRANT or
//               REVOKE, "Run as" runs a query as that role, and every statement the
//               console runs is shown, so a click always teaches the SQL behind it.
//   activity    REAL. Every statement run through the console, who ran it, what happened.
//   monitoring  SIMULATED. A day of made-up measurements. The alert rules, the alerts
//               they raise, and the forecast are computed from those numbers; nothing
//               is measured.
//   simulate    Start an EVENT (a slow query, a password-guessing attack, an UPDATE with
//               no WHERE) and see it in the other panels. There is one clock for the page,
//               and it moves only when someone moves it. A simulated event changes the
//               made-up measurements from then on; a real event runs SQL on the database
//               as one of the shop's roles.
//
// The logic with no browser in it (the SQL a click produces, the simulated
// day, the alert rules) is plain functions, exported for tests/console.test.js.

(function () {
  "use strict";

  // === Roles: pure logic ===============================================================

  const PRIVILEGES = [
    { key: "SELECT", plain: "read rows" },
    { key: "INSERT", plain: "add rows" },
    { key: "UPDATE", plain: "change rows" },
    { key: "DELETE", plain: "remove rows" },
  ];
  const TABLE_ORDER = ["artists", "albums", "products", "customers", "sales", "sale_items"];

  function privilegeSQL(role, table, privilege, on) {
    return on ? `GRANT ${privilege} ON ${table} TO ${role};` : `REVOKE ${privilege} ON ${table} FROM ${role};`;
  }
  function membershipSQL(role, group, on) {
    return on ? `GRANT ${group} TO ${role};` : `REVOKE ${group} FROM ${role};`;
  }
  function createRoleSQL(name, login) { return `CREATE ROLE ${name} ${login ? "LOGIN" : "NOLOGIN"};`; }
  // PostgreSQL will not drop a role that still holds privileges: take them away first.
  function dropRoleSQL(name) { return `DROP OWNED BY ${name};\nDROP ROLE ${name};`; }

  // Why a name can't be used for a new role ("" if it can). Lowercase letters, digits and
  // underscores only, so that the SQL shown never needs quotation marks.
  function roleNameProblem(name, existing) {
    if (!name) return "Give the role a name.";
    if (!/^[a-z_][a-z0-9_]{0,30}$/.test(name)) return "Use lowercase letters, digits and underscores, starting with a letter.";
    if (/^pg_/.test(name) || name === "postgres" || name === "public") return "That name is reserved by PostgreSQL.";
    if (existing.includes(name)) return `There is already a role named ${name}.`;
    return "";
  }

  // state = { roles: [{ name, login, memberOf: [group names] }], tables: [names],
  //           direct: Set("role|table|PRIVILEGE"), effective: Set(same) }
  const has = (set, role, table, privilege) => set.has(`${role}|${table}|${privilege}`);

  // The groups through which a role holds a privilege it was not granted directly.
  function via(state, roleName, table, privilege) {
    const role = state.roles.find((r) => r.name === roleName);
    return role ? role.memberOf.filter((group) => has(state.effective, group, table, privilege)) : [];
  }

  // === Monitoring and events: pure logic ===============================================

  const POINTS = 288, MINUTES = 5;                   // one day, a reading every 5 minutes
  const METRICS = {
    cpu:   { name: "CPU in use", unit: "%", max: 100, threshold: 85 },
    conns: { name: "Open connections", unit: "", max: 100, threshold: 80, limitNote: "the server allows 100" },
    disk:  { name: "Disk used", unit: "%", max: 100, threshold: 80 },
    qtime: { name: "Average query time", unit: " ms", max: null, threshold: 500 },
  };

  // Things that can happen at the shop. A day is an ordinary day plus the events that
  // have started, each from its own time: [{ key, at, until }] (readings, 0 to 287;
  // until is null while it is still going on).
  //   simulated  changes the made-up measurements and the server log (simulate, below)
  //   real       runs `sql` on the database as the role `as`; whether it works depends
  //              on what that role is allowed to do at that moment
  const EVENTS = {
    slow: { name: "A slow query starts running", kind: "simulated",
      about: "A report that reads every row of sales, again and again.",
      watch: "Monitoring: query time and CPU. Server log." },
    leak: { name: "A program starts leaking connections", kind: "simulated",
      about: "The shop's website opens a connection for each visitor and never closes it.",
      watch: "Monitoring: open connections. Later, the server log." },
    disk: { name: "A table starts growing without limit", kind: "simulated",
      about: "A debugging switch was left on: every page view writes a row.",
      watch: "Monitoring: disk used, and the forecast. Server log." },
    logins: { name: "Someone tries hundreds of passwords", kind: "simulated", lasts: 8,
      about: "For 40 minutes, a program outside the shop guesses passwords for maya's account.",
      watch: "Server log. Monitoring: open connections (no alert fires)." },
    prices: { name: "alex runs an UPDATE with no WHERE", kind: "real", as: "alex",
      sql: "UPDATE products SET price = 0.99;",
      about: "Meant to mark one record down. Whether it works depends on what alex is allowed to do.",
      watch: "Activity log. Roles and privileges: run a query on products." },
  };
  // The fixed days: one event each, from a set time. Used by labs that ask "what is
  // happening?" and by slides that show one situation.
  const SCENARIOS = {
    normal: { name: "An ordinary day", cause: "nothing", events: [] },
    slow:   { name: "A slow query", cause: "slow", events: [{ key: "slow", at: 170, until: null }] },
    leak:   { name: "Connections that never close", cause: "leak", events: [{ key: "leak", at: 132, until: null }] },
    disk:   { name: "The disk filling up", cause: "disk", events: [{ key: "disk", at: 108, until: null }] },
  };
  const CAUSES = [
    { key: "nothing", text: "Nothing is wrong. This is an ordinary day.",
      why: "Every line follows the shop's day: quiet overnight, busy from 10:00 to 20:00. The CPU bump at 02:00 is the nightly backup, and the log says so. Knowing what an ordinary day looks like (the baseline) is what lets you spot a bad one." },
    { key: "slow", text: "One slow query is using up the CPU.",
      why: "At about 14:10 the average query time jumps from about 20 ms to over a second and the CPU goes to its limit, while the disk does not change. The log shows the same statement on sales taking seconds each time. A usual fix is an index on the column it filters by." },
    { key: "leak", text: "A program opens connections and never closes them.",
      why: "From 11:00 the number of open connections climbs in a straight line, even after the shop closes, while CPU and query time stay ordinary. It reaches the server's limit of 100, and then the log shows new connections being refused. The fix is in the program: close each connection, or use a connection pool." },
    { key: "disk", text: "The disk is filling up and will be full within hours.",
      why: "From 09:00 the disk fills at a steady rate that has nothing to do with how busy the shop is. The log names the table that is growing. Nothing has failed yet, which is the point: the alert and the forecast give you hours to act (stop what is writing, clear the table, or add disk)." },
  ];

  function mulberry32(seed) {                        // a small repeatable random number source
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const smooth = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round1 = (v) => Math.round(v * 10) / 10;
  function timeLabel(i) {
    const m = i * MINUTES;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }

  // "14:30" -> 174 (the reading at that time).
  function timeIndex(label) {
    const parts = String(label).split(":");
    return clamp(Math.round((Number(parts[0]) * 60 + Number(parts[1] || 0)) / MINUTES), 0, POINTS - 1);
  }

  // One simulated day, all 288 readings, given the events that have started (or the name
  // of a fixed day): { cpu, conns, disk, qtime: [numbers], logs: [{ i, level, source, text }] }.
  // The ordinary day underneath is the same whatever the events are, so starting an event
  // never changes the readings from before it.
  function simulate(events) {
    if (typeof events === "string") events = (SCENARIOS[events] || SCENARIOS.normal).events;
    const rng = mulberry32(7);
    const day = { cpu: [], conns: [], disk: [], qtime: [], logs: [] };
    const log = (i, level, source, text) => day.logs.push({ i, level, source, text });
    const going = (key, i) => events.find((e) => e.key === key && i >= e.at && (e.until == null || i < e.until));
    for (let i = 0; i < POINTS; i++) {
      const h = i / 12;
      const n = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5], r = [rng(), rng()];
      const open = smooth(h, 9, 10.5) - smooth(h, 19.5, 21);
      const busy = 0.08 + open * (0.5 + 0.25 * Math.exp(-((h - 12.5) ** 2) / 2) + 0.2 * Math.exp(-((h - 17.5) ** 2) / 2));
      const backup = h >= 2 && h < 2.5 ? 1 : 0;
      let cpu = 6 + 42 * busy + 35 * backup + 6 * n[0];
      let conns = 3 + 24 * busy + 2 * backup + 3 * n[1];
      let disk = 61 + 0.4 * (h / 24);
      let qtime = 9 + 14 * busy + 20 * backup + 4 * n[2];

      if (i === 24) log(i, "LOG", "backup", "nightly backup started");
      if (i === 30) log(i, "LOG", "backup", "nightly backup complete: 2.1 GB written in 28 min");
      if (i % 36 === 7) log(i, "LOG", "postgres", "checkpoint complete: wrote " + Math.round(40 + 400 * busy) + " buffers");

      if (going("slow", i)) {
        qtime = 1400 + 900 * busy + 500 * n[3];
        cpu = 91 + 10 * n[4];
        conns += 18 + 4 * n[3];
        if (i % 2 === 0) log(i, "LOG", "postgres", "duration: " + (6200 + Math.round(4000 * r[0])) +
          ".4 ms  statement: SELECT * FROM sales WHERE payment = 'gift card' ORDER BY sale_date");
      }
      const leak = going("leak", i);
      if (leak) {
        conns = Math.max(conns, 6 + ((i - leak.at) / 12) * 9 + 2 * n[3]);
        if (conns >= 100) {
          conns = 100;
          if (i % 2 === 0) log(i, "FATAL", "postgres", "sorry, too many clients already");
        }
      }
      // What a growing table wrote stays on the disk after the growing stops.
      events.filter((e) => e.key === "disk" && i >= e.at).forEach((e) => {
        const end = e.until == null ? i : Math.min(i, e.until);
        disk += ((end - e.at) / 12) * 2.15;
        if (i < (e.until == null ? POINTS : e.until)) {
          cpu += 6;
          if (i % 4 === 1) log(i, "LOG", "postgres", "checkpoints are occurring too frequently (" + (18 + Math.round(8 * r[0])) + " seconds apart)");
          if ((i - e.at) % 12 === 0) log(i, "LOG", "monitor", "largest table: debug_events, " + round1(1.2 + ((i - e.at) / 12) * 1.1) +
            " GB (grew 1.1 GB in the last hour)");
        }
      });
      if (going("logins", i)) {
        conns += 30 + 6 * n[3];
        cpu += 12;
        log(i, "FATAL", "postgres", 'password authentication failed for user "maya" (' + (40 + Math.round(30 * r[1])) +
          " times in 5 minutes, from 203.0.113.57)");
      }
      day.cpu.push(round1(clamp(cpu, 0, 100)));
      day.conns.push(Math.round(clamp(conns, 0, 100)));
      day.disk.push(round1(clamp(disk, 0, 100)));
      day.qtime.push(Math.round(Math.max(1, qtime)));
    }
    return day;
  }

  // An alert rule: "above the threshold for `hold` readings in a row" opens an alert, and
  // the same run of readings at or below it closes it. Returns [{ start, end }], where end
  // is null for an alert still firing at the end of the day.
  function alertsFor(values, threshold, hold) {
    hold = hold || 3;
    const alerts = [];
    let open = null, run = 0;
    values.forEach((v, i) => {
      const above = v > threshold;
      if ((open === null) === above) run++; else run = 0;
      if (run >= hold) {
        if (open === null) { open = i - hold + 1; } else { alerts.push({ start: open, end: i - hold + 1 }); open = null; }
        run = 0;
      }
    });
    if (open !== null) alerts.push({ start: open, end: null });
    return alerts;
  }

  // From the last `hours` of disk readings (fewer, early in the day): how fast it is
  // filling (points per hour) and how many hours until 100%. hoursLeft is null if it is
  // not filling.
  function diskForecast(disk, hours) {
    const n = Math.min((hours || 3) * 12, disk.length - 1);
    if (n < 1) return { perHour: 0, hoursLeft: null };
    const last = disk[disk.length - 1], perHour = ((last - disk[disk.length - 1 - n]) / n) * 12;
    return { perHour: round1(perHour), hoursLeft: perHour > 0.1 ? round1((100 - last) / perHour) : null };
  }

  const logic = { PRIVILEGES, METRICS, EVENTS, SCENARIOS, CAUSES, privilegeSQL, membershipSQL, createRoleSQL,
    dropRoleSQL, roleNameProblem, via, simulate, alertsFor, diskForecast, timeLabel, timeIndex };
  if (typeof module !== "undefined" && module.exports) { module.exports = logic; return; }

  // === In the browser ==================================================================

  const SQL = window.CourseSQL;                      // from theme/sql/runner.js
  const DB = "records";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(className, text, onClick) {
    const b = el("button", className, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  // Typing in the console must never turn the slide.
  const keepKeys = (node) => node.addEventListener("keydown", (event) => event.stopPropagation());

  // Run `go` the first time `node` is on screen (on a slide: when its slide comes up).
  function whenVisible(node, go) {
    let done = false;
    const once = () => { if (!done) { done = true; go(); } };
    if (window.Reveal && typeof window.Reveal.on === "function") {
      const check = () => { const slide = window.Reveal.getCurrentSlide(); if (slide && slide.contains(node)) once(); };
      window.Reveal.on("slidechanged", check);
      window.Reveal.on("ready", check);
      if (window.Reveal.isReady && window.Reveal.isReady()) check();
    } else if ("IntersectionObserver" in window) {
      const seen = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { seen.disconnect(); once(); } });
      seen.observe(node);
    } else once();
  }

  // --- The roles panel -----------------------------------------------------------------

  // A lab file, loaded once: console/labs/<id>.json, plus the text of its setup SQL.
  const labs = {};
  function loadLab(root, id) {
    if (!id) return Promise.resolve(null);
    if (!labs[id]) {
      labs[id] = (async () => {
        const file = /^[a-z0-9-]+$/.test(id) ? await fetch(`${root}console/labs/${id}.json`) : null;
        if (!file || !file.ok) throw new Error(`There is no lab named “${id}”.`);
        const lab = await file.json();
        lab.id = id;
        lab.setupSQL = "";
        if (lab.setup) {
          const setup = await fetch(`${root}console/labs/${lab.setup}`);
          if (!setup.ok) throw new Error(`Couldn't load the setup for the lab “${id}”.`);
          lab.setupSQL = await setup.text();
        }
        return lab;
      })();
    }
    return labs[id];
  }

  // Where the console records what was run through it (the Activity log). It is in its
  // own schema, so it is not one of the shop's tables and no shop role can touch it.
  const ACTIVITY_SQL = `DROP SCHEMA IF EXISTS console CASCADE; CREATE SCHEMA console;
    CREATE TABLE console.activity (id SERIAL PRIMARY KEY, at TEXT, who TEXT, statement TEXT, outcome TEXT);`;

  // After every seed and reset: the shop's ordinary staff, then the lab's own setup. One
  // page has one database, so it has one lab: the first one asked for.
  let staffHook = false;
  function useStaff(root, labId) {
    if (staffHook) return;
    staffHook = true;
    let staff = null;
    SQL.onSeed(DB, async (pg) => {
      if (staff === null) {
        const response = await fetch(root + "data/records/staff.sql");
        if (!response.ok) throw new Error("Couldn't load the shop's staff.");
        staff = await response.text();
      }
      await pg.exec(staff);
      await pg.exec(ACTIVITY_SQL);
      const lab = await loadLab(root, labId);
      if (lab && lab.setupSQL) await pg.exec(lab.setupSQL);
    });
  }

  // Which of a lab's tasks are done: each check is a query whose one value is true when
  // it is. A check that fails (it names a role that is gone, say) counts as not done.
  async function checkTasks(pg, tasks) {
    const done = [];
    for (const task of tasks) {
      try {
        const row = (await pg.query(task.check)).rows[0];
        done.push(!!row && Object.values(row)[0] === true);
      } catch (error) { done.push(false); }
    }
    return done;
  }

  async function readState(pg) {
    const mine = "r.rolname !~ '^pg_' AND r.rolname <> current_user";
    const roles = await pg.query(`
      SELECT r.rolname AS name, r.rolcanlogin AS login,
             COALESCE((SELECT string_agg(g.rolname, ',' ORDER BY g.rolname)
                       FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid
                       WHERE m.member = r.oid), '') AS groups
      FROM pg_roles r WHERE ${mine} ORDER BY r.rolname`);
    const grants = await pg.query(`
      SELECT r.rolname AS role, c.relname AS tbl, p.priv,
             has_table_privilege(r.oid, c.oid, p.priv) AS effective,
             EXISTS (SELECT 1 FROM aclexplode(c.relacl) a
                     WHERE a.grantee = r.oid AND a.privilege_type = p.priv) AS direct
      FROM pg_roles r
      CROSS JOIN pg_class c
      CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(priv)
      WHERE ${mine} AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`);
    const tables = (await pg.query(`SELECT relname FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY relname`)).rows.map((r) => r.relname);
    const rank = (t) => { const i = TABLE_ORDER.indexOf(t); return i < 0 ? TABLE_ORDER.length : i; };
    tables.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    const state = {
      roles: roles.rows.map((r) => ({ name: r.name, login: r.login, memberOf: r.groups ? r.groups.split(",") : [] })),
      tables, direct: new Set(), effective: new Set(),
    };
    grants.rows.forEach((g) => {
      const key = `${g.role}|${g.tbl}|${g.priv}`;
      if (g.effective) state.effective.add(key);
      if (g.direct) state.direct.add(key);
    });
    return state;
  }

  // options: { root, lab: id or "", full, role, tables: [names] or null, try: starting query or "" }
  function rolesPanel(box, options) {
    useStaff(options.root, options.lab);
    let pg = null, state = null, selected = options.role || null;
    const ran = [];                                  // [{ sql, error }] everything the console ran

    const panel = el("div", "con-roles" + (options.full ? " con-full" : ""));
    const note = el("p", "con-kind con-real", "Real: this panel runs PostgreSQL in your browser.");
    const status = el("p", "con-status", "Starting the database (a few seconds, the first time)…");
    status.setAttribute("role", "status");
    const roleList = el("div", "con-rolelist");
    const detail = el("div", "con-detail");
    const logBox = el("div", "con-log");
    const tryBox = el("div", "con-try");
    const main = el("div", "con-main");
    main.append(detail, tryBox, logBox);
    const body = el("div", "con-body");
    body.append(roleList, main);
    // A div, not a section: reveal.js takes a section inside a slide for another slide.
    if (options.full) panel.append(note);
    panel.append(status, body);
    box.append(panel);

    // "Run as": a query box that runs as the selected role.
    const tryEditor = el("textarea", "con-editor");
    tryEditor.value = options.try || "SELECT first_name, last_name, email\nFROM customers LIMIT 3;";
    tryEditor.rows = options.full ? 3 : 2;
    tryEditor.spellcheck = false;
    tryEditor.setAttribute("aria-label", "A query to run as the selected role");
    keepKeys(tryEditor);
    const tryButton = button("con-primary", "Run as …", () => runAs());
    const tryOutput = el("div", "con-try-output sql-runner");
    tryOutput.setAttribute("aria-live", "polite");
    const showTry = options.full || options.try;
    if (showTry) {
      const bar = el("div", "con-bar");
      bar.append(tryButton);
      tryBox.append(el("h4", null, "Try it"), tryEditor, bar, tryOutput);
    }
    tryEditor.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); runAs(); }
    });

    async function act(sql) {                        // something the console does on a click
      const entry = { sql, error: "" };
      ran.push(entry);
      try { await pg.exec(sql); }
      catch (error) { entry.error = error.message || String(error); await pg.exec("ROLLBACK").catch(() => {}); }
      await record(pg, "admin (you)", sql, entry.error ? "refused: " + entry.error : "ok");
      await refresh();
    }

    async function runAs() {
      if (!pg || !selected) return;
      const sql = tryEditor.value;
      if (!sql.trim()) return;
      tryOutput.textContent = "";
      const who = selected;
      let outcome;
      try {
        await pg.exec(`SET ROLE ${selected}`);
        const result = await SQL.run(pg, sql);
        if (result.table) {
          tryOutput.append(SQL.renderTable(result.table));
          tryOutput.prepend(el("p", "con-ran-as", `Ran as ${selected}: ${SQL.plural(result.table.rows.length, "row")}.`));
          outcome = "ok: " + SQL.plural(result.table.rows.length, "row") + " returned";
        } else {
          outcome = "ok: " + SQL.plural(result.affected || 0, "row") + " affected";
          tryOutput.append(el("p", "con-ran-as", `Ran as ${selected}: done, ${SQL.plural(result.affected || 0, "row")} affected.`));
        }
      } catch (error) {
        await pg.exec("ROLLBACK").catch(() => {});
        tryOutput.append(el("p", "con-ran-as", `Ran as ${selected}:`),
          el("pre", "sql-error", SQL.describeError(error, sql).join("\n")));
        outcome = "refused: " + (error.message || String(error));
      } finally {
        await pg.exec("RESET ROLE").catch(() => {});
      }
      await record(pg, who, sql, outcome);
      document.dispatchEvent(new CustomEvent("console-changed"));
    }

    function renderRoleList() {
      roleList.textContent = "";
      const groupOf = (title, hint, roles) => {
        roleList.append(el("h4", null, title), el("p", "con-hint", hint));
        const list = el("div", "con-rolebuttons");
        roles.forEach((role) => {
          const b = button("con-role" + (role.name === selected ? " con-selected" : ""), role.name, () => { selected = role.name; render(); });
          b.dataset.key = "role:" + role.name;
          b.setAttribute("aria-pressed", role.name === selected ? "true" : "false");
          list.append(b);
        });
        roleList.append(list);
      };
      groupOf("People", "can log in", state.roles.filter((r) => r.login));
      groupOf("Groups", "cannot log in; hold privileges for their members", state.roles.filter((r) => !r.login));

      if (options.full) {
        const form = el("form", "con-newrole");
        const name = el("input");
        name.type = "text"; name.placeholder = "new role name"; name.setAttribute("aria-label", "New role name");
        name.autocomplete = "off"; name.spellcheck = false;
        keepKeys(name);
        const login = el("input"); login.type = "checkbox"; login.checked = false;
        const loginLabel = el("label", "con-check"); loginLabel.append(login, " can log in");
        const add = el("button", "con-secondary", "Create role"); add.type = "submit";
        const problem = el("p", "con-problem");
        form.append(el("h4", null, "New role"), name, loginLabel, add, problem);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          const wanted = name.value.trim();
          const why = roleNameProblem(wanted, state.roles.map((r) => r.name));
          if (why) { problem.textContent = why; return; }
          selected = wanted;
          act(createRoleSQL(wanted, login.checked));
        });
        roleList.append(form);
        const reset = button("con-quiet", "Reset the console", async () => {
          status.textContent = "Resetting…";
          await SQL.reset(DB, options.root);           // the reset event refreshes every panel
          ran.length = 0;
          render();
        });
        roleList.append(reset);
      }
    }

    function renderDetail() {
      detail.textContent = "";
      const role = state.roles.find((r) => r.name === selected);
      if (!role) return;
      const head = el("div", "con-detail-head");
      const title = el("h3", null, role.name);
      title.append(el("span", "con-tag", role.login ? "can log in" : "group"));
      head.append(title);
      if (options.full) {
        head.append(button("con-quiet con-danger", "Delete this role", () => {
          const name = role.name;
          selected = null;
          act(dropRoleSQL(name));
        }));
      }
      detail.append(head);

      const groups = state.roles.filter((r) => !r.login && r.name !== role.name);
      if (groups.length) {
        const members = el("div", "con-members");
        members.append(el("span", "con-members-label", "Member of:"));
        groups.forEach((group) => {
          const box = el("input"); box.type = "checkbox"; box.checked = role.memberOf.includes(group.name);
          box.dataset.key = `member:${group.name}`;
          box.addEventListener("change", () => act(membershipSQL(role.name, group.name, box.checked)));
          const label = el("label", "con-check"); label.append(box, " " + group.name);
          members.append(label);
        });
        detail.append(members);
      }

      const table = el("table", "con-matrix");
      if (options.full) table.append(el("caption", null, `What ${role.name} may do in each table`));
      else table.setAttribute("aria-label", `What ${role.name} may do in each table`);
      const headRow = table.createTHead().insertRow();
      headRow.append(el("th", null, "Table"));
      PRIVILEGES.forEach((p) => {
        const th = el("th");
        th.scope = "col";
        th.append(el("code", null, p.key), el("span", "con-plain", p.plain));
        headRow.append(th);
      });
      const tbody = table.createTBody();
      const shown = options.tables ? state.tables.filter((t) => options.tables.includes(t)) : state.tables;
      shown.forEach((t) => {
        const tr = tbody.insertRow();
        const th = el("th", null, t); th.scope = "row";
        tr.append(th);
        PRIVILEGES.forEach((p) => {
          const td = tr.insertCell();
          const direct = has(state.direct, role.name, t, p.key);
          const inherited = !direct ? via(state, role.name, t, p.key) : [];
          const box = el("input"); box.type = "checkbox"; box.checked = direct;
          box.dataset.key = `grant:${t}:${p.key}`;
          box.setAttribute("aria-label", `${p.key} on ${t}` + (inherited.length ? `, already allowed through ${inherited.join(" and ")}` : ""));
          box.addEventListener("change", () => act(privilegeSQL(role.name, t, p.key, box.checked)));
          td.append(box);
          if (inherited.length) { td.className = "con-inherited"; td.append(el("span", "con-via", "via " + inherited.join(", "))); }
          else if (direct) td.className = "con-granted";
        });
      });
      detail.append(table);
      if (options.full) detail.append(el("p", "con-hint", "A checked box is a privilege granted to this role itself. “via” marks one it has through a group."));
    }

    function renderLog() {
      logBox.textContent = "";
      logBox.append(el("h4", null, "SQL the console ran"));
      const recent = ran.slice(options.full ? -6 : -2);
      if (!recent.length) { logBox.append(el("p", "con-hint", "Nothing yet. Tick or clear a box and the statement appears here.")); return; }
      const pre = el("pre", "con-sql");
      recent.forEach((entry) => {
        pre.append(el("span", null, entry.sql + "\n"));
        if (entry.error) pre.append(el("span", "con-sql-error", "-- refused: " + entry.error + "\n"));
      });
      logBox.append(pre);
      pre.scrollTop = pre.scrollHeight;
    }

    function render() {
      const focusKey = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      if (!state.roles.some((r) => r.name === selected)) selected = (state.roles.find((r) => r.login) || state.roles[0] || {}).name || null;
      status.textContent = "";
      status.hidden = true;
      renderRoleList();
      renderDetail();
      renderLog();
      tryButton.textContent = selected ? `Run as ${selected}` : "Run as …";
      if (focusKey) { const again = panel.querySelector(`[data-key="${focusKey}"]`); if (again) again.focus(); }
      document.dispatchEvent(new CustomEvent("console-changed"));   // a lab re-checks its tasks
    }

    async function refresh() { state = await readState(pg); render(); }

    whenVisible(box, async () => {
      try {
        pg = (await SQL.database(DB, options.root)).pg;
        await refresh();
        box.conReady = true;                           // for the checking tools
      } catch (error) {
        status.hidden = false;
        status.textContent = error.message || String(error);
      }
    });
    document.addEventListener("course-db-reset", (event) => {
      if (event.detail.name === DB && pg) { tryOutput.textContent = ""; refresh(); }
    });
  }

  // --- The clock, and what has happened today -------------------------------------------

  // One per page, shared by every panel that is "live": the time at the shop (which only
  // moves when someone moves it), the events started so far, and the log lines that real
  // events have added. Panels redraw on the "console-clock" event.
  const dayStart = { now: timeIndex("12:00"), events: [] };   // a lab can change where the day starts
  const live = { now: dayStart.now, events: [], logs: [] };
  const tick = () => document.dispatchEvent(new CustomEvent("console-clock"));
  function restartDay() {
    live.now = dayStart.now;
    live.events = dayStart.events.map((e) => Object.assign({}, e));
    live.logs = [];
    tick();
  }
  function advance(readings) { live.now = Math.min(POINTS - 1, live.now + readings); tick(); }

  // Keep a record of a statement someone ran through the console (the Activity log).
  async function record(pg, who, statement, outcome) {
    try {
      await pg.query("INSERT INTO console.activity (at, who, statement, outcome) VALUES ($1, $2, $3, $4)",
        [timeLabel(live.now), who, statement.trim(), outcome]);
    } catch (error) { /* the log must never stop the work */ }
  }

  async function startEvent(key, root) {
    const event = EVENTS[key];
    if (event.kind === "real") {
      const { pg } = await SQL.database(DB, root);
      let outcome;
      try {
        await pg.exec(`SET ROLE ${event.as}`);
        const result = await SQL.run(pg, event.sql);
        outcome = "ok: " + SQL.plural(result.affected || 0, "row") + " affected";
        live.logs.push({ i: live.now, level: "LOG", source: "postgres", text: `statement: ${event.sql}  (user ${event.as})` });
      } catch (error) {
        await pg.exec("ROLLBACK").catch(() => {});
        outcome = "refused: " + (error.message || String(error));
        live.logs.push({ i: live.now, level: "ERROR", source: "postgres", text: `${error.message}  (user ${event.as})` });
      } finally {
        await pg.exec("RESET ROLE").catch(() => {});
      }
      await record(pg, event.as, event.sql, outcome);
      live.events.push({ key, at: live.now, until: live.now, outcome });
      document.dispatchEvent(new CustomEvent("console-changed"));
    } else {
      live.events.push({ key, at: live.now, until: event.lasts ? Math.min(POINTS, live.now + event.lasts) : null });
    }
    tick();
  }
  function stopEvent(index) { live.events[index].until = live.now; tick(); }

  // The time at the shop, and the buttons that move it.
  function clockBar() {
    const bar = el("div", "con-clock");
    const time = el("strong", "con-clock-time");
    const moves = [["+15 min", 3], ["+1 hour", 12], ["To the end of the day", POINTS]].map(([text, n]) => button("con-secondary", text, () => advance(n)));
    const again = button("con-quiet", "Start the day again", restartDay);
    again.title = "Back to the start of the day, with nothing having happened. The database is not changed.";
    bar.append(el("span", "con-clock-label", "Time at the shop"), time, ...moves, again);
    const show = () => { time.textContent = timeLabel(live.now); moves.forEach((b) => { b.disabled = live.now >= POINTS - 1; }); };
    document.addEventListener("console-clock", show);
    show();
    return bar;
  }

  // Buttons that start events, and the list of what has happened so far today.
  function eventList(keys, root, compact) {
    const box = el("div", "con-events" + (compact ? " con-compact" : ""));
    const choices = el("div", "con-eventchoices");
    const happened = el("div", "con-happened");
    keys.forEach((key) => {
      const event = EVENTS[key];
      const card = el("div", "con-event");
      const start = button("con-primary", compact ? event.name : "Start now", async () => { start.disabled = true; await startEvent(key, root); start.disabled = false; });
      start.dataset.event = key;
      if (compact) card.append(start);
      else {
        const title = el("h4", null, event.name);
        title.append(el("span", "con-tag", event.kind === "real" ? "real" : "simulated"));
        card.append(title, el("p", null, event.about), el("p", "con-hint", "Where to look: " + event.watch), start);
      }
      choices.append(card);
    });
    function show() {
      happened.textContent = "";
      if (compact && !live.events.length) return;
      happened.append(el("h4", null, "What has happened today"));
      if (!live.events.length) { happened.append(el("p", "con-hint", "Nothing yet. Start an event, then move the clock forward and look at the other sections.")); return; }
      const list = el("ul", "con-happenedlist");
      live.events.forEach((e, index) => {
        const li = el("li");
        li.append(el("span", "con-when", timeLabel(e.at)), " " + EVENTS[e.key].name);
        if (e.outcome) li.append(el("span", "con-hint", " (" + e.outcome + ")"));
        else if (e.until == null || e.until > live.now) {
          li.append(el("span", "con-hint", " still going on "));
          li.append(button("con-quiet", "Stop it", () => stopEvent(index)));
        } else li.append(el("span", "con-hint", ` until ${timeLabel(Math.min(e.until, POINTS - 1))}`));
        list.append(li);
      });
      happened.append(list);
    }
    document.addEventListener("console-clock", show);
    show();
    box.append(choices, happened);
    return box;
  }

  // options: { root }
  function simulatePanel(box, options) {
    const panel = el("div", "con-simulate con-full");
    panel.append(el("p", "con-kind con-simulated", "Mostly simulated: each event says whether it changes the real database or the made-up measurements."),
      el("p", "con-lead", "Start an event. Then move the clock forward and look at the other sections to see what it did."),
      eventList(Object.keys(EVENTS), options.root, false));
    box.append(panel);
    box.conReady = true;
  }

  // --- The activity log -----------------------------------------------------------------

  // options: { root, lab }
  function activityPanel(box, options) {
    useStaff(options.root, options.lab);
    let pg = null, who = "";
    const panel = el("div", "con-activity con-full");
    const status = el("p", "con-status", "Starting the database (a few seconds, the first time)…");
    const bar = el("div", "con-bar");
    const out = el("div", "con-activity-out");
    panel.append(el("p", "con-kind con-real", "Real: every statement run through this console is recorded here, with who ran it and what happened."),
      status, bar, out,
      el("p", "con-hint", "A real server keeps a record like this through its logging settings or an audit extension. Here the console keeps it. The times are the shop's clock."));
    box.append(panel);

    async function render() {
      const rows = (await pg.query("SELECT at, who, statement, outcome FROM console.activity ORDER BY id")).rows;
      status.hidden = true;
      bar.textContent = "";
      const people = Array.from(new Set(rows.map((r) => r.who)));
      if (who && !people.includes(who)) who = "";
      const select = el("select");
      [["", "Everyone"]].concat(people.map((p) => [p, p])).forEach(([value, text]) => { const o = el("option", null, text); o.value = value; select.append(o); });
      select.value = who;
      select.addEventListener("change", () => { who = select.value; render(); });
      const label = el("label", "con-check", "Run by: "); label.append(select);
      const shown = rows.filter((r) => !who || r.who === who);
      bar.append(label, el("span", "con-hint", `${shown.length} of ${rows.length} statements`));
      out.textContent = "";
      if (!rows.length) { out.append(el("p", "con-hint", "Nothing yet. Change a privilege, run a query as someone, or start an event.")); return; }
      const table = el("table", "con-matrix con-activity-table");
      const head = table.createTHead().insertRow();
      ["Time", "Who", "Statement", "What happened"].forEach((h) => head.append(el("th", null, h)));
      const body = table.createTBody();
      shown.forEach((r) => {
        const tr = body.insertRow();
        tr.append(el("td", null, r.at), el("td", "con-who", r.who));
        const statement = tr.insertCell(); statement.append(el("code", null, r.statement));
        tr.append(el("td", /^refused/.test(r.outcome) ? "con-refused" : null, r.outcome));
      });
      out.append(table);
    }
    let queued = Promise.resolve();
    const again = () => { if (pg) queued = queued.then(render).catch(() => {}); };
    whenVisible(box, async () => {
      try { pg = (await SQL.database(DB, options.root)).pg; await render(); box.conReady = true; }
      catch (error) { status.textContent = error.message || String(error); }
    });
    document.addEventListener("console-changed", again);
    document.addEventListener("course-db-reset", again);
  }

  // --- The monitoring panel ------------------------------------------------------------

  const SVG = "http://www.w3.org/2000/svg";
  function svg(tag, attributes, text) {
    const node = document.createElementNS(SVG, tag);
    Object.keys(attributes || {}).forEach((key) => node.setAttribute(key, attributes[key]));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const format = (metric, value) => value + METRICS[metric].unit;

  // One metric's chart: the day's readings up to `now` (wide: drawn for a panel that shows
  // only this one; short: with less height, to leave room on a slide). Returns { node, setCross(i or null) }.
  function chart(metric, values, now, threshold, onCross, wide, short) {
    const spec = METRICS[metric];
    const W = wide ? 900 : 520, H = short ? 165 : wide ? 250 : 190, left = 50, right = 12, top = 10, bottom = 26;
    const plotW = W - left - right, plotH = H - top - bottom;
    const seen = values.slice(0, now + 1);
    let yMax = spec.max;
    if (!yMax) {                                     // query time: scale to the data and the rule
      const peak = Math.max(Math.max.apply(null, seen) * 1.1, threshold * 1.25, 50);
      const step = Math.pow(10, Math.floor(Math.log10(peak)));
      yMax = Math.ceil(peak / step) * step;
    }
    const x = (i) => left + (i / (POINTS - 1)) * plotW;
    const y = (v) => top + plotH - (Math.min(v, yMax) / yMax) * plotH;

    const wrap = el("figure", "con-chart" + (wide ? " con-wide" : ""));
    const head = el("figcaption");
    const readout = el("span", "con-chart-value");
    head.append(el("span", "con-chart-name", spec.name), readout);
    const picture = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: "0" });
    picture.setAttribute("aria-label", `${spec.name}, from 00:00 to ${timeLabel(now)}. Now ${format(metric, values[now])}. Alert rule: above ${format(metric, threshold)}.`);
    wrap.append(head, picture);

    [0, 0.5, 1].forEach((f) => {
      const v = yMax * f;
      picture.append(svg("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), class: "con-grid" }),
        svg("text", { x: left - 6, y: y(v) + 4, class: "con-tick", "text-anchor": "end" }, String(Math.round(v))));
    });
    [0, 6, 12, 18, 24].forEach((hour) => {
      const i = Math.min(POINTS - 1, hour * 12);
      picture.append(svg("text", { x: x(i), y: H - 6, class: "con-tick", "text-anchor": hour === 0 ? "start" : hour === 24 ? "end" : "middle" },
        String(hour).padStart(2, "0") + ":00"));
    });
    if (threshold <= yMax) {
      picture.append(svg("line", { x1: left, x2: W - right, y1: y(threshold), y2: y(threshold), class: "con-threshold" }),
        svg("text", { x: W - right - 2, y: y(threshold) - 5, class: "con-threshold-label", "text-anchor": "end" }, "alert above " + format(metric, threshold)));
    }
    if (now < POINTS - 1) {                          // the rest of the day has not happened yet
      picture.append(svg("line", { x1: x(now), x2: x(now), y1: top, y2: top + plotH, class: "con-nowline" }),
        svg("text", { x: x(now) + 5, y: top + 12, class: "con-tick" }, "now"));
    }
    picture.append(svg("path", { d: seen.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" "), class: "con-line" }));
    alertsFor(seen, threshold).forEach((alert) => {
      picture.append(svg("circle", { cx: x(alert.start), cy: y(values[alert.start]), r: 5, class: "con-alert-dot" }));
    });
    const cross = svg("line", { y1: top, y2: top + plotH, class: "con-cross", visibility: "hidden" });
    const dot = svg("circle", { r: 4.5, class: "con-cross-dot", visibility: "hidden" });
    picture.append(cross, dot);

    let at = null;
    function setCross(i) {
      at = i;
      if (i === null) {
        cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden");
        readout.textContent = "now " + format(metric, values[now]);
        return;
      }
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(values[i])); dot.setAttribute("visibility", "visible");
      readout.textContent = timeLabel(i) + "  " + format(metric, values[i]);
    }
    const indexAt = (event) => {
      const box = picture.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * W;
      return clamp(Math.round(((px - left) / plotW) * (POINTS - 1)), 0, now);
    };
    picture.addEventListener("pointermove", (event) => onCross(indexAt(event)));
    picture.addEventListener("pointerleave", () => onCross(null));
    picture.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      event.preventDefault(); event.stopPropagation();
      onCross(clamp((at === null ? now : at) + step * (event.shiftKey ? 12 : 1), 0, now));
    });
    picture.addEventListener("blur", () => onCross(null));
    setCross(null);
    return { node: wrap, setCross };
  }

  // options: { root, full, live: bool, events: [keys] (live, on a slide: buttons to start them),
  //            scenario, days: [scenario keys] (not live), metrics: [keys], log: bool, diagnose: bool }
  // Live: today, up to the shop's clock, with whatever events have started. Otherwise: one
  // of the fixed days, whole.
  function monitoringPanel(box, options) {
    let scenario = options.scenario || "normal";
    const thresholds = {};
    Object.keys(METRICS).forEach((m) => { thresholds[m] = METRICS[m].threshold; });
    let day, now, charts = {}, logLevel = "all";

    const panel = el("div", "con-monitor" + (options.full ? " con-full" : ""));
    const note = el("p", "con-kind con-simulated", "Simulated: these numbers are made up for practice. Nothing here is measured.");
    const top = el("div", "con-bar");
    const chartGrid = el("div", "con-charts con-charts-" + options.metrics.length);
    const side = el("div", "con-side");
    const rules = el("div", "con-rules");
    const alertBox = el("div", "con-alerts");
    const logBox = el("div", "con-serverlog");
    const diagnoseBox = el("div", "con-diagnose");
    const tableBox = el("details", "con-datatable");
    side.append(rules, alertBox);
    panel.append(note);
    if (options.live && !options.full) panel.append(clockBar(), eventList(options.events || [], options.root, true));
    if (options.full && !options.live) panel.append(top);
    const layout = el("div", "con-monitor-body");
    layout.append(chartGrid, side);
    panel.append(layout);
    if (options.log) panel.append(logBox);
    if (options.diagnose) panel.append(diagnoseBox);
    if (options.full) panel.append(tableBox);
    box.append(panel);

    if (options.full && !options.live) {
      const label = el("label", "con-check", "Day: ");
      const select = el("select");
      // In a lab that asks what is wrong, the days are numbered, not named.
      options.days.forEach((key, i) => {
        const option = el("option", null, options.diagnose ? "Day " + (i + 1) : SCENARIOS[key].name); option.value = key; select.append(option);
      });
      select.value = scenario;
      select.addEventListener("change", () => { scenario = select.value; load(); });
      label.append(select);
      top.append(label, el("span", "con-hint", options.diagnose ? "For each day, decide what is happening." : "Each day shows one situation at the shop."));
    }

    function renderRules() {
      rules.textContent = "";
      rules.append(el("h4", null, "Alert rules"), el("p", "con-hint", "Alert when a reading stays above the number for 15 minutes."));
      options.metrics.forEach((m) => {
        const row = el("label", "con-rule");
        const input = el("input");
        input.type = "number"; input.min = "1"; input.max = METRICS[m].max || 100000; input.value = thresholds[m];
        input.dataset.rule = m;
        keepKeys(input);
        input.addEventListener("change", () => {
          const n = Number(input.value);
          if (n > 0) thresholds[m] = n;
          load();
          const again = rules.querySelector(`[data-rule="${m}"]`); if (again) again.focus();
        });
        row.append(el("span", null, METRICS[m].name + " above"), input, el("span", null, METRICS[m].unit.trim()));
        rules.append(row);
      });
    }

    function renderAlerts() {
      alertBox.textContent = "";
      alertBox.append(el("h4", null, "Alerts"));
      const all = [];
      options.metrics.forEach((m) => alertsFor(day[m].slice(0, now + 1), thresholds[m]).forEach((a) => all.push({ m, start: a.start, end: a.end })));
      all.sort((a, b) => a.start - b.start);
      if (!all.length) { alertBox.append(el("p", "con-hint", options.live ? "No alerts so far today." : "No alerts today.")); }
      const list = el("ul", "con-alertlist");
      all.forEach((a) => {
        const li = el("li", a.end === null ? "con-firing" : "con-ended");
        li.append(el("span", "con-alert-state", a.end === null ? "▲ Firing" : "○ Ended"),
          ` ${timeLabel(a.start)}  ${METRICS[a.m].name} above ${format(a.m, thresholds[a.m])}` +
          (a.end === null ? "" : ` (until ${timeLabel(a.end)})`));
        list.append(li);
      });
      alertBox.append(list);
      if (options.metrics.includes("disk")) {
        const f = diskForecast(day.disk.slice(0, now + 1));
        alertBox.append(el("p", "con-forecast", f.hoursLeft === null
          ? "Disk forecast: not filling."
          : `Disk forecast: filling ${f.perHour} points an hour. Full in about ${Math.round(f.hoursLeft)} hours.`));
      }
    }

    function renderLog() {
      logBox.textContent = "";
      const head = el("div", "con-bar");
      head.append(el("h4", null, "Server log"));
      [["all", "All"], ["problems", "Errors only"]].forEach(([key, text]) => {
        const b = button("con-chip" + (logLevel === key ? " con-selected" : ""), text, () => { logLevel = key; renderLog(); });
        b.setAttribute("aria-pressed", logLevel === key ? "true" : "false");
        head.append(b);
      });
      const lines = day.logs.filter((l) => logLevel === "all" || l.level !== "LOG");
      head.append(el("span", "con-hint", `${lines.length} of ${day.logs.length} lines`));
      const pre = el("pre", "con-sql con-loglines");
      pre.tabIndex = 0;
      lines.forEach((l) => {
        pre.append(el("span", l.level === "LOG" ? null : "con-sql-error", `${timeLabel(l.i)}  ${l.source.padEnd(8)} ${l.level}:  ${l.text}\n`));
      });
      if (!lines.length) pre.textContent = "(no lines)";
      logBox.append(head, pre);
      logEnd();
    }
    // A log is read from its newest line. (On a slide that is not up yet nothing can
    // scroll, so this runs again when the slide comes up.)
    function logEnd() { const pre = logBox.querySelector("pre"); if (pre) pre.scrollTop = pre.scrollHeight; }

    function renderDiagnose() {
      diagnoseBox.textContent = "";
      diagnoseBox.append(el("h4", null, "What is happening on this day?"));
      const verdict = el("p", "con-verdict");
      verdict.setAttribute("role", "status");
      const group = "con-cause-" + Math.random().toString(36).slice(2);
      CAUSES.forEach((cause) => {
        const radio = el("input"); radio.type = "radio"; radio.name = group; radio.value = cause.key;
        const label = el("label", "con-check con-cause"); label.append(radio, " " + cause.text);
        diagnoseBox.append(label);
      });
      diagnoseBox.append(button("con-primary", "Check", () => {
        const picked = diagnoseBox.querySelector("input:checked");
        if (!picked) { verdict.textContent = "Pick one first."; verdict.className = "con-verdict"; return; }
        const right = SCENARIOS[scenario].cause;
        if (picked.value === right) {
          verdict.className = "con-verdict con-ok";
          verdict.textContent = "✓ Correct. " + CAUSES.find((c) => c.key === right).why;
        } else {
          verdict.className = "con-verdict con-not-yet";
          verdict.textContent = "Not yet. Look at which lines change and when, then read the log around that time.";
        }
      }), verdict);
    }

    function renderTable() {
      tableBox.textContent = "";
      tableBox.append(el("summary", null, "The same readings as a table (one row an hour)"));
      const table = el("table", "con-matrix");
      const head = table.createTHead().insertRow();
      head.append(el("th", null, "Time"));
      options.metrics.forEach((m) => head.append(el("th", null, METRICS[m].name)));
      const body = table.createTBody();
      for (let i = 0; i <= now; i += 12) {
        const tr = body.insertRow();
        tr.append(el("th", null, timeLabel(i)));
        options.metrics.forEach((m) => tr.append(el("td", null, format(m, day[m][i]))));
      }
      tableBox.append(table);
    }

    function load(keepQuestion) {
      if (options.live) {
        day = simulate(live.events);
        now = live.now;
        day.logs = day.logs.concat(live.logs).filter((l) => l.i <= now).sort((a, b) => a.i - b.i);
      } else {
        day = simulate(scenario);
        now = POINTS - 1;
      }
      chartGrid.textContent = "";
      charts = {};
      const cross = (i) => options.metrics.forEach((m) => charts[m].setCross(i));
      options.metrics.forEach((m) => { charts[m] = chart(m, day[m], now, thresholds[m], cross, options.metrics.length === 1, options.live && !options.full && options.log); chartGrid.append(charts[m].node); });
      renderRules();
      renderAlerts();
      if (options.log) renderLog();
      if (options.diagnose && !keepQuestion) renderDiagnose();
      if (options.full) renderTable();
    }
    load();
    if (options.live) document.addEventListener("console-clock", () => load(true));
    whenVisible(box, () => setTimeout(logEnd, 50));
    document.addEventListener("console-shown", logEnd);   // a section of the whole console came up
    box.conReady = true;
  }

  // --- The whole console (console/index.html) ------------------------------------------

  async function fullConsole(box, root) {
    const labId = new URLSearchParams(location.search).get("lab") || "";
    let lab = null, problem = "", listed = [];
    try { lab = await loadLab(root, labId); } catch (error) { problem = error.message; }
    try { listed = await (await fetch(root + "console/labs/index.json")).json(); } catch (error) { listed = []; }
    useStaff(root, lab ? labId : "");

    const sections = [
      { key: "roles", text: "Roles and privileges" },
      { key: "activity", text: "Activity log" },
      { key: "monitoring", text: "Monitoring" },
      { key: "simulate", text: "Simulate" },
      { key: "", text: "Connections", planned: true },
      { key: "", text: "Backups", planned: true },
      { key: "", text: "Availability", planned: true },
    ].filter((section) => !lab || !lab.panels || lab.panels.includes(section.key));
    const shell = el("div", "con-shell");
    const nav = el("nav", "con-nav");
    nav.setAttribute("aria-label", "Console sections");
    const stage = el("div", "con-stage");
    const views = {};
    sections.forEach((section) => {
      const b = button("con-navitem", section.text, () => show(section.key));
      if (section.planned) { b.disabled = true; b.append(el("span", "con-tag", "planned")); }
      else { b.dataset.section = section.key; views[section.key] = el("div", "db-console-view"); }
      nav.append(b);
    });

    // What you are here to do: free play, or a lab with its tasks.
    const labBar = el("div", "con-lab");
    const pick = el("select");
    pick.setAttribute("aria-label", "Free play, or a lab");
    [{ id: "", title: "Free play: no tasks" }].concat(listed).forEach((entry) => {
      const option = el("option", null, entry.id ? "Lab: " + entry.title : entry.title); option.value = entry.id; pick.append(option);
    });
    pick.value = lab ? labId : "";
    pick.addEventListener("change", () => { location.href = location.pathname + (pick.value ? "?lab=" + pick.value : ""); });
    const taskBox = el("div", "con-tasks");
    labBar.append(pick);
    if (problem) labBar.append(el("p", "con-problem", problem + " This is free play instead."));
    if (lab && lab.intro) labBar.append(el("p", "con-lab-intro", lab.intro));
    labBar.append(taskBox);
    stage.append(labBar);
    Object.keys(views).forEach((key) => stage.append(views[key]));
    shell.append(nav, stage);
    box.append(shell);

    const tasks = (lab && lab.tasks) || [];
    async function renderTasks() {
      const { pg } = await SQL.database(DB, root);
      const done = await checkTasks(pg, tasks);
      taskBox.textContent = "";
      const list = el("ol", "con-tasklist");
      tasks.forEach((task, i) => {
        const li = el("li", done[i] ? "con-done" : null);
        li.append(el("span", "con-mark", done[i] ? "✓ Done" : "To do"), " " + task.text);
        list.append(li);
      });
      const left = done.filter((d) => !d).length;
      taskBox.append(el("h4", null, "Tasks"), list, el("p", "con-hint", left
        ? `${left} of ${tasks.length} left. Each is checked against the database after every change.`
        : (lab.done || "All done.")));
    }
    if (tasks.length) {
      let queued = Promise.resolve();
      const again = () => { queued = queued.then(renderTasks).catch(() => {}); };
      document.addEventListener("console-changed", again);
      again();
    }

    // A lab can say what time it is and what has already happened today.
    const monitoring = (lab && lab.monitoring) || {};
    const liveDay = !monitoring.days;
    if (lab && lab.timeline) {
      dayStart.now = timeIndex(lab.timeline.now || "12:00");
      dayStart.events = (lab.timeline.events || []).map((e) => ({ key: e.key, at: timeIndex(e.at), until: e.until ? timeIndex(e.until) : null }));
    }
    restartDay();
    document.addEventListener("course-db-reset", restartDay);
    if (liveDay && (views.monitoring || views.simulate)) labBar.before(clockBar());

    const start = (lab && lab.start) || {};
    if (views.activity) activityPanel(views.activity, { root, lab: lab ? labId : "" });
    if (views.simulate) simulatePanel(views.simulate, { root });
    if (views.roles) rolesPanel(views.roles, { root, lab: lab ? labId : "", full: true, role: start.role, tables: null, try: start.try || "" });
    if (views.monitoring) {
      const days = (monitoring.days || []).slice();
      // Asked "what is happening?", every student gets the days in their own order, so
      // "Day 2 is the slow query" is no use to a neighbor.
      if (monitoring.diagnose) for (let i = days.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [days[i], days[j]] = [days[j], days[i]];
      }
      monitoringPanel(views.monitoring, { root, full: true, live: liveDay, scenario: days[0], days, metrics: ["cpu", "conns", "disk", "qtime"],
        log: true, diagnose: !!monitoring.diagnose });
    }
    function show(key) {
      Object.keys(views).forEach((k) => { views[k].hidden = k !== key; });
      nav.querySelectorAll("[data-section]").forEach((b) => {
        b.classList.toggle("con-selected", b.dataset.section === key);
        b.setAttribute("aria-current", b.dataset.section === key ? "page" : "false");
      });
      if (location.hash.slice(1) !== key) history.replaceState(null, "", location.pathname + location.search + "#" + key);
      document.dispatchEvent(new CustomEvent("console-shown"));
    }
    const first = Object.keys(views)[0];
    show(views[location.hash.slice(1)] ? location.hash.slice(1) : first);
  }

  function start() {
    document.querySelectorAll(".db-console").forEach((box) => {
      const d = box.dataset, root = d.root || "";
      const list = (text) => (text ? text.split(",").map((s) => s.trim()).filter(Boolean) : null);
      if (d.panel === "full") fullConsole(box, root);
      else if (d.panel === "monitoring") {
        const live = d.live === "true";
        if (live) useStaff(root, d.lab || "");
        monitoringPanel(box, { root, full: false, live, events: list(d.events) || [], scenario: d.scenario,
          metrics: list(d.metrics) || ["cpu", "conns", "disk", "qtime"], log: d.log === "true", diagnose: d.diagnose === "true" });
      } else rolesPanel(box, { root, lab: d.lab || "", full: false, role: d.role, tables: list(d.tables), try: d.try || "" });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

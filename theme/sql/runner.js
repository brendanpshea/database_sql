// The SQL runner: a query box that runs real PostgreSQL in the browser (PGlite).
//
// In a lecture, write
//
//   ::: {.sql db="movies"}
//   ```sql
//   SELECT name, founded FROM studios;
//   ```
//   :::
//
// and the filter (filters/codex.lua) turns it into <div class="sql-runner" data-db="movies">
// holding the starting query, which this script fills in. A second code block marked
// {.sql .solution} makes it a "your turn" exercise: Check compares the student's result
// with the solution's (add ordered="true" when the order of rows matters). A block marked
// {.sql .setup} is not shown: it runs, every time, just before the student's query, to put
// in place what the slide needs (a table, a view, a known starting state), so that a slide
// works whether or not the ones before it were run. Write it so it is safe to run twice.
//
// An exercise can give each student their own version, so that one student's answer is
// not everyone's:
//
//   ::: {.sql db="movies" vary="year: 2016..2023" task="Show the titles of the movies released in {year}."}
//
// (On a "Your own question" slide the task goes on the solution block instead, and there
// can be several solution blocks, each a different question: see lectures/_template.qmd.)
// vary names one or more values to draw ("name: 1..9" for whole numbers, "name: PG|PG-13|R"
// for a list; several separated by ";"). {name} is replaced in the task, the starting
// query, the setup and the solution. The task is shown above the box. A student keeps
// their question until the tab is closed, and "New question" draws another. Every version
// must be a fair question: tools/check_lecture.js tries the Check on each one.
//
// Every runner on a page with the same db shares one database, so a table created on one
// slide is there on the next. "Reset" rebuilds it from data/<db>/<db>.sql. The engine
// (about 5 MB) loads the first time it is needed, not when the page opens.
//
// The parts with no browser in them (comparing results, describing an error, formatting a
// value) are plain functions, exported for tests/sql-runner.test.js.

(function () {
  "use strict";

  const MAX_ROWS = 200;

  // --- Pure logic --------------------------------------------------------------------

  // A value as it appears in a result table. NULL is a thing to see, not an empty cell.
  function formatValue(value) {
    if (value === null || value === undefined) return { text: "NULL", isNull: true };
    if (value === true) return { text: "true", isNull: false };
    if (value === false) return { text: "false", isNull: false };
    if (typeof value === "object") return { text: JSON.stringify(value), isNull: false };
    return { text: String(value), isNull: false };
  }

  const rowKey = (row) => JSON.stringify(row.map((v) => formatValue(v).text));

  // Compare a student's result with the solution's. Column names are not compared (an
  // alias is a matter of taste); the number of columns, the rows, and (if asked) their
  // order are. Returns { ok, message }.
  function compareResults(got, want, ordered) {
    if (!got) return { ok: false, message: "Your query didn't return a table of rows." };
    if (got.columns.length !== want.columns.length) {
      return { ok: false, message: `Your result has ${plural(got.columns.length, "column")}; it should have ${want.columns.length}.` };
    }
    if (got.rows.length !== want.rows.length) {
      return { ok: false, message: `Your result has ${plural(got.rows.length, "row")}; it should have ${want.rows.length}.` };
    }
    const a = got.rows.map(rowKey), b = want.rows.map(rowKey);
    const sortedA = [...a].sort(), sortedB = [...b].sort();
    if (sortedA.some((key, i) => key !== sortedB[i])) {
      return { ok: false, message: "Right shape, but some of the values are different. Check which columns you chose, and your conditions." };
    }
    if (ordered && a.some((key, i) => key !== b[i])) {
      return { ok: false, message: "You have the right rows, in the wrong order." };
    }
    return { ok: true, message: "Correct." };
  }

  function plural(n, word) { return `${n} ${word}${n === 1 ? "" : "s"}`; }

  // Where in the query PostgreSQL says the error is: its position counts characters from 1.
  function locate(sql, position) {
    const index = Math.max(0, Math.min(sql.length, Number(position) - 1));
    const before = sql.slice(0, index);
    const line = before.split("\n").length;
    const column = index - (before.lastIndexOf("\n") + 1) + 1;
    return { line, column, lineText: sql.split("\n")[line - 1] || "" };
  }

  // An error as lines of text: the message, where it is, and PostgreSQL's hint if it has one.
  function describeError(error, sql) {
    const lines = [capitalize(error.message || String(error))];
    if (error.position) {
      const at = locate(sql, error.position);
      lines.push(`Line ${at.line}: ${at.lineText}`);
      lines.push(" ".repeat(`Line ${at.line}: `.length + at.column - 1) + "^");
    }
    if (error.detail) lines.push(error.detail);
    if (error.hint) lines.push("Hint: " + error.hint);
    return lines;
  }

  function capitalize(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  // What to say when a statement returns no rows to show ("3 rows updated").
  function statusLine(sql, affected) {
    const verb = (sql.trim().match(/^[a-z]+/i) || [""])[0].toUpperCase();
    const done = { INSERT: "inserted", UPDATE: "updated", DELETE: "deleted" }[verb];
    if (done) return `${plural(affected || 0, "row")} ${done}.`;
    return "Done. (This statement doesn't return rows.)";
  }

  // vary="year: 2016..2023; rating: PG|PG-13|R"  ->  { year: ["2016", ...], rating: ["PG", ...] }
  function parseVary(text) {
    const vary = {};
    String(text || "").split(";").forEach((part) => {
      const at = part.indexOf(":");
      if (at < 0) return;
      const name = part.slice(0, at).trim(), spec = part.slice(at + 1).trim();
      const range = spec.match(/^(-?\d+)\.\.(-?\d+)$/);
      if (range) {
        vary[name] = [];
        for (let n = Number(range[1]); n <= Number(range[2]); n++) vary[name].push(String(n));
      } else vary[name] = spec.split("|").map((v) => v.trim()).filter(Boolean);
    });
    return vary;
  }
  // Every version there is: [{ year: "2016", rating: "PG" }, ...]
  function allVersions(vary) {
    return Object.keys(vary).reduce((list, name) =>
      list.flatMap((version) => vary[name].map((value) => Object.assign({}, version, { [name]: value }))), [{}]);
  }
  // Put a version's values where the text says {name}. Other braces are left alone.
  function fill(text, version) {
    return String(text).replace(/\{(\w+)\}/g, (whole, name) => (name in version ? version[name] : whole));
  }

  const logic = { formatValue, compareResults, locate, describeError, statusLine, parseVary, allVersions, fill, MAX_ROWS };
  if (typeof module !== "undefined" && module.exports) { module.exports = logic; return; }

  // --- The database: one per db name per page, loaded when first needed ---------------

  const databases = {};      // name -> Promise of { pg, seed }

  // Dates and times stay as PostgreSQL prints them (2023-07-21), not as JavaScript dates.
  const asText = (value) => value;
  const PARSERS = { 1082: asText, 1083: asText, 1114: asText, 1184: asText, 1266: asText };

  function database(name, root) {
    if (!databases[name]) {
      databases[name] = (async () => {
        const [{ PGlite }, seed] = await Promise.all([
          import(new URL(root + "vendor/pglite/index.js", document.baseURI).href),
          fetch(root + `data/${name}/${name}.sql`).then((r) => {
            if (!r.ok) throw new Error(`Couldn't load the ${name} database.`);
            return r.text();
          }),
        ]);
        const pg = new PGlite();
        await pg.exec(seed);
        for (const hook of seedHooks[name] || []) await hook(pg);
        return { pg, seed };
      })();
      databases[name].catch(() => { delete databases[name]; });
    }
    return databases[name];
  }

  async function reset(name, root) {
    const { pg, seed } = await database(name, root);
    await pg.exec("ROLLBACK").catch(() => {});
    await pg.exec("RESET ROLE; DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT USAGE ON SCHEMA public TO PUBLIC;");
    await pg.exec(seed);
    for (const hook of seedHooks[name] || []) await hook(pg);
    document.dispatchEvent(new CustomEvent("course-db-reset", { detail: { name } }));
  }

  // Something to run after a database is built, and again after each reset: the practice
  // console (theme/console/console.js) uses it to add the shop's staff as roles.
  const seedHooks = {};      // name -> [async (pg) => ...]
  function onSeed(name, hook) {
    (seedHooks[name] = seedHooks[name] || []).push(hook);
    if (databases[name]) databases[name] = databases[name].then(async (db) => { await hook(db.pg); return db; });
  }

  // Run a script; give back its last result as { columns, rows } (or null) and a row count.
  async function run(pg, sql) {
    const results = await pg.exec(sql, { rowMode: "array", parsers: PARSERS });
    const last = results[results.length - 1];
    if (!last) return { table: null, affected: 0 };
    if (last.fields.length === 0) return { table: null, affected: last.affectedRows };
    return { table: { columns: last.fields.map((f) => f.name), rows: last.rows }, affected: last.affectedRows };
  }

  // --- The widget ---------------------------------------------------------------------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // EXPLAIN returns its plan as rows of text in one column. Show it as text, with the two
  // things a beginner should look for picked out: the kind of scan, and the time.
  const isPlan = (table) => table.columns.length === 1 && table.columns[0] === "QUERY PLAN";
  function renderPlan(table) {
    const pre = el("pre", "sql-plan");
    table.rows.forEach((row) => {
      const line = String(row[0]);
      const span = el("span", /\bScan\b|Execution Time/.test(line) ? "sql-plan-key" : null, line + "\n");
      pre.appendChild(span);
    });
    return pre;
  }

  function renderTable(table) {
    const wrap = el("div", "sql-table-wrap");
    const t = el("table", "sql-table");
    const head = t.createTHead().insertRow();
    table.columns.forEach((name) => head.appendChild(el("th", null, name)));
    const body = t.createTBody();
    table.rows.slice(0, MAX_ROWS).forEach((row) => {
      const tr = body.insertRow();
      row.forEach((value) => {
        const shown = formatValue(value);
        const td = el("td", shown.isNull ? "sql-null" : (typeof value === "number" || /^-?\d+(\.\d+)?$/.test(shown.text) ? "sql-num" : null), shown.text);
        tr.appendChild(td);
      });
    });
    wrap.appendChild(t);
    wrap.tabIndex = 0;                       // so a keyboard can scroll a long result
    return wrap;
  }

  function build(box) {
    const name = box.dataset.db, root = box.dataset.root || "";
    const source = {
      start: (box.querySelector(".sql-start") || {}).textContent || "",
      // Usually one solution. A practice box can hold several questions: each solution
      // block is one, with its own task="..." line.
      solutions: Array.from(box.querySelectorAll(".sql-solution")).map((pre) => ({ sql: pre.textContent, task: pre.dataset.task || box.dataset.task || "" })),
      setup: (box.querySelector(".sql-setup") || {}).textContent || "",
    };
    if (!source.solutions.length) source.solutions.push({ sql: "", task: box.dataset.task || "" });
    const ordered = box.dataset.ordered === "true";
    box.textContent = "";

    // This student's question: one of the solution blocks, with one set of the values
    // that vary. (Most boxes have one solution and nothing that varies: one question.)
    const values = allVersions(parseVary(box.dataset.vary));
    // A question that does not use a value would otherwise appear once for each value of it.
    const seen = new Set();
    const versions = source.solutions.flatMap((question) => values.map((version) => ({ question, version })))
      .filter(({ question, version }) => {
        const text = fill(question.task, version) + "\n" + fill(question.sql, version);
        return seen.has(text) ? false : seen.add(text);
      });
    const remembered = "sql-version:" + location.pathname + ":" + Array.from(document.querySelectorAll(".sql-runner[data-db]")).indexOf(box);
    let start, solution, setup;
    const taskLine = el("p", "sql-task");
    function useVersion(index) {
      const { question, version } = versions[index];
      start = fill(source.start, version); solution = fill(question.sql, version); setup = fill(source.setup, version);
      box.sqlSolution = solution;          // for tools/check_lecture.js
      box.sqlVersion = index;
      taskLine.textContent = "";
      if (question.task) {
        if (versions.length > 1) taskLine.appendChild(el("span", "sql-task-label", "Your question"));
        // The task may mark `code` and **bold**, as the slides do.
        fill(question.task, version).split(/(`[^`]*`|\*\*[^*]*\*\*)/).forEach((piece) => {
          if (piece.startsWith("`")) taskLine.appendChild(el("code", null, piece.slice(1, -1)));
          else if (piece.startsWith("**")) taskLine.appendChild(el("strong", null, piece.slice(2, -2)));
          else if (piece) taskLine.appendChild(document.createTextNode(piece));
        });
      }
      try { sessionStorage.setItem(remembered, String(index)); } catch (error) { /* private browsing */ }
    }
    let chosen = NaN;
    try { chosen = Number(sessionStorage.getItem(remembered) || NaN); } catch (error) { /* private browsing */ }
    useVersion(chosen >= 0 && chosen < versions.length ? chosen : Math.floor(Math.random() * versions.length));
    box.sqlVersions = versions.length;

    const editor = el("textarea", "sql-editor");
    editor.value = start;
    editor.spellcheck = false;
    editor.setAttribute("autocapitalize", "off");
    editor.setAttribute("autocomplete", "off");
    editor.setAttribute("aria-label", "SQL query");
    // One row per line of the query, counting a long line as the rows it wraps to. The box
    // grows as the student types more lines, and never shrinks below where it started.
    const rowsFor = (text) => Math.min(9, Math.max(2, text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 70)), 0)));
    editor.rows = rowsFor(start);
    // For tools/check_lecture.js, and for "New question": switch to version number `index`.
    box.sqlUseVersion = (index) => { useVersion(index); editor.value = start; editor.rows = rowsFor(start); output.textContent = ""; status.textContent = ""; };
    editor.addEventListener("input", () => { editor.rows = Math.max(editor.rows, rowsFor(editor.value)); });

    const bar = el("div", "sql-bar");
    const runButton = el("button", "sql-run", "Run");
    runButton.type = "button";
    runButton.title = "Run the query (Ctrl+Enter)";
    bar.appendChild(runButton);
    let checkButton = null;
    if (solution) {
      checkButton = el("button", "sql-check", "Check");
      checkButton.type = "button";
      bar.appendChild(checkButton);
    }
    const status = el("span", "sql-status");
    status.setAttribute("role", "status");
    bar.appendChild(status);
    const startOver = el("button", "sql-quiet", "Start over");
    startOver.type = "button";
    startOver.title = "Put the original query back";
    const resetButton = el("button", "sql-quiet", "Reset database");
    resetButton.type = "button";
    resetButton.title = "Rebuild the database as it was at the start";
    bar.append(startOver, resetButton);
    if (versions.length > 1) {
      const another = el("button", "sql-another", "New question");
      another.type = "button";
      another.title = "A different question of the same kind";
      another.addEventListener("click", () => {
        let next = Math.floor(Math.random() * (versions.length - 1));
        if (next >= box.sqlVersion) next++;
        box.sqlUseVersion(next);
      });
      bar.insertBefore(another, status);
    }

    const output = el("div", "sql-output");
    output.setAttribute("aria-live", "polite");
    if (source.solutions.some((question) => question.task)) box.append(taskLine);
    box.append(editor, bar, output);

    const buttons = [runButton, checkButton, resetButton].filter(Boolean);
    const busy = (on, message) => {
      buttons.forEach((b) => { b.disabled = on; });
      if (message !== undefined) status.textContent = message;
    };

    // On a slide, the output shares a fixed-height page with the text around it: give the
    // result table (which scrolls) whatever room is left, so nothing runs off the bottom.
    function fit() {
      const slide = box.closest(".reveal .slides section");
      const scroller = output.querySelector(".sql-table-wrap, .sql-plan, .sql-error");
      if (!slide || !scroller || !window.Reveal) return;
      scroller.style.maxHeight = "";
      const over = slide.scrollHeight - window.Reveal.getConfig().height;
      if (over > 0) scroller.style.maxHeight = Math.max(56, scroller.offsetHeight - over - 4) + "px";
    }

    async function execute(check) {
      try { await executeInner(check); } finally { fit(); }
    }

    async function executeInner(check) {
      const sql = editor.value;
      if (!sql.trim()) { status.textContent = "Type a query first."; return; }
      busy(true, databases[name] ? "Running…" : "Starting the database (a few seconds, the first time)…");
      output.textContent = "";
      try {
        const { pg } = await database(name, root);
        if (setup) await pg.exec(setup);
        let result;
        try {
          result = await run(pg, sql);
        } catch (error) {
          await pg.exec("ROLLBACK").catch(() => {});
          const pre = el("pre", "sql-error", describeError(error, sql).join("\n"));
          output.appendChild(pre);
          busy(false, "");
          return;
        }
        if (result.table) {
          output.appendChild(isPlan(result.table) ? renderPlan(result.table) : renderTable(result.table));
          const n = result.table.rows.length;
          status.textContent = n > MAX_ROWS ? `${n} rows (showing the first ${MAX_ROWS}).` : `${plural(n, "row")}.`;
        } else {
          status.textContent = statusLine(sql, result.affected);
        }
        if (check) {
          if (setup) await pg.exec(setup);          // the solution starts from the same state
          const want = (await run(pg, solution)).table;
          const verdict = compareResults(result.table, want, ordered);
          output.prepend(el("p", verdict.ok ? "sql-verdict sql-ok" : "sql-verdict sql-not-yet",
            verdict.ok ? "✓ " + verdict.message : "Not yet. " + verdict.message));
        }
      } catch (error) {
        output.appendChild(el("pre", "sql-error", error.message || String(error)));
        status.textContent = "";
      }
      busy(false);
    }

    runButton.addEventListener("click", () => execute(false));
    if (checkButton) checkButton.addEventListener("click", () => execute(true));
    editor.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); execute(false); }
      event.stopPropagation();               // typing must never turn the slide
    });
    startOver.addEventListener("click", () => { editor.value = start; output.textContent = ""; status.textContent = ""; editor.focus(); });
    resetButton.addEventListener("click", async () => {
      busy(true, "Resetting…");
      try { await reset(name, root); output.textContent = ""; status.textContent = "The database is back to how it started."; }
      catch (error) { status.textContent = error.message; }
      busy(false);
    });
  }

  // For other widgets on the page that use the same databases (theme/console/console.js).
  window.CourseSQL = { database, reset, run, onSeed, renderTable, describeError, plural, el };

  function start() {
    const boxes = Array.from(document.querySelectorAll(".sql-runner[data-db]"));
    boxes.forEach(build);
    // Warm the engine up shortly before it is needed: on slides, when a slide with a runner
    // (or the one before it) comes up; on a reading page, when a runner scrolls near.
    const warm = (box) => { if (box) database(box.dataset.db, box.dataset.root || "").catch(() => {}); };
    if (window.Reveal && typeof window.Reveal.on === "function") {
      const check = () => {
        const slide = window.Reveal.getCurrentSlide();
        const next = slide && slide.nextElementSibling;
        warm((slide && slide.querySelector(".sql-runner[data-db]")) || (next && next.querySelector && next.querySelector(".sql-runner[data-db]")));
      };
      window.Reveal.on("slidechanged", check);
      window.Reveal.on("ready", check);
      if (window.Reveal.isReady && window.Reveal.isReady()) check();
    } else if ("IntersectionObserver" in window) {
      const seen = new IntersectionObserver((entries) => {
        entries.forEach((entry) => { if (entry.isIntersecting) { warm(entry.target); seen.unobserve(entry.target); } });
      }, { rootMargin: "600px" });
      boxes.forEach((box) => seen.observe(box));
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

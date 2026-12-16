// Practice with your own numbers: a question whose numbers are drawn fresh for each
// student, answered by typing a number.
//
//   ::: {.practice problem="count-nulls"}
//   :::
//
// A question with one answer, shown once to a room, is used up by the first student who
// says it (docs/questions.md). Here every student has different numbers, so what can be
// shared is the method. The student types an answer, and only then sees the worked steps.
// "New numbers" gives another.
//
// Use it where a question's numbers can vary and the answer can be computed: not often.
// To add a problem, add an entry to PROBLEMS: make(r) draws the numbers (r.int(a, b) is a
// whole number from a to b; r.pick(list) is one of a list) and returns
//   text      the question; `code` and **bold** are marked as on a slide
//   query     optional SQL shown under the question
//   answer    the number, computed from the numbers drawn (never typed in by hand)
//   steps     [[step, work], ...] the method, in the lecture's own words
//   result    one sentence that states the rule
//   mistakes  [{ answer, note }] what a named mistake would give, and what to say about it
// A problem should draw its question from more than one form (COUNT(*) or COUNT(column)),
// so that no single habit is always right. tests/practice.test.js checks every problem.

(function () {
  "use strict";

  const PROBLEMS = {
    // Lecture 3: COUNT(*) counts rows, COUNT(column) counts values, and NULL is not a value.
    "count-nulls": {
      title: "What does the count return?",
      make(r) {
        const n = r.int(24, 96), k = r.int(3, Math.floor(n / 4));
        const column = r.pick(["email", "phone", "birthday"]);
        const ask = r.pick(["column", "star", "missing"]);
        const text = `A \`customers\` table has **${n}** rows. In **${k}** of them, \`${column}\` is NULL. What number does this query return?`;
        if (ask === "star") {
          return { text, query: "SELECT COUNT(*) FROM customers;", answer: n,
            steps: [["What does `COUNT(*)` count?", "rows"], ["How many rows are there?", String(n)]],
            result: "`COUNT(*)` counts rows. A NULL in one column does not remove the row.",
            mistakes: [{ answer: n - k, note: `That is what \`COUNT(${column})\` would return. \`COUNT(*)\` counts every row, NULLs or not.` }] };
        }
        if (ask === "missing") {
          return { text, query: `SELECT COUNT(*) FROM customers\nWHERE ${column} IS NULL;`, answer: k,
            steps: [["Which rows does `WHERE` keep?", `the ${k} where ${column} is NULL`], ["What does `COUNT(*)` count?", `those rows: ${k}`]],
            result: "`WHERE` chooses the rows first. Then `COUNT(*)` counts the rows that are left.",
            mistakes: [{ answer: n - k, note: "That counts the rows that have a value. `IS NULL` keeps the ones that don't." },
              { answer: n, note: "That is every row. `WHERE` runs before the count." }] };
        }
        return { text, query: `SELECT COUNT(${column}) FROM customers;`, answer: n - k,
          steps: [["How many rows are there?", String(n)], [`In how many is \`${column}\` NULL?`, String(k)], ["Count only the values", `${n} − ${k} = ${n - k}`]],
          result: "`COUNT(column)` counts values, and NULL is not a value.",
          mistakes: [{ answer: n, note: `That is \`COUNT(*)\`, the number of rows. \`COUNT(${column})\` skips the ${k} NULLs.` },
            { answer: k, note: "That is how many are skipped, not how many are counted." }] };
      },
    },

    // Lecture 4: an inner join keeps matches only; a LEFT JOIN keeps every row of the first table.
    "join-rows": {
      title: "How many rows does the join return?",
      make(r) {
        const n = r.int(40, 90), m = r.int(2, 9), c = r.int(12, 30), z = r.int(1, 4);
        const ask = r.pick(["inner", "left", "customers"]);
        const text = `\`orders\` has **${n}** rows. **${m}** of them have NULL in \`customer_id\`; each of the others matches one customer. \`customers\` has **${c}** rows, and **${z}** of the customers have no orders. How many rows does this return?`;
        const on = "\n  ON o.customer_id = c.customer_id;";
        if (ask === "inner") {
          return { text, query: "SELECT o.order_id, c.name\nFROM orders o JOIN customers c" + on, answer: n - m,
            steps: [["Which orders have a match?", `${n} − ${m} = ${n - m}`], ["Does an inner join keep the others?", "no"]],
            result: "An inner join returns a row only where the two tables match.",
            mistakes: [{ answer: n, note: `That is every order. The ${m} with no customer match nothing, so an inner join leaves them out.` },
              { answer: n * c, note: "A join does not pair every order with every customer, only the ones where `ON` is true." }] };
        }
        if (ask === "left") {
          return { text, query: "SELECT o.order_id, c.name\nFROM orders o LEFT JOIN customers c" + on, answer: n,
            steps: [["Which table comes first?", "orders"], ["A LEFT JOIN keeps all of its rows", String(n)], ["Do the customers with no orders appear?", "no: they are in the second table"]],
            result: "A LEFT JOIN keeps every row of the first table, matched or not.",
            mistakes: [{ answer: n - m, note: `That is the inner join. A LEFT JOIN also keeps the ${m} orders with no customer, with NULL for the name.` },
              { answer: n + z, note: `The ${z} customers with no orders are in the second table. A LEFT JOIN only keeps unmatched rows of the first.` }] };
        }
        return { text, query: "SELECT c.name, o.order_id\nFROM customers c LEFT JOIN orders o" + on, answer: n - m + z,
          steps: [["Rows where a customer matches an order", `${n} − ${m} = ${n - m}`], ["Customers with no orders still get one row each", String(z)], ["Together", `${n - m} + ${z} = ${n - m + z}`]],
          result: "A LEFT JOIN keeps every row of the first table: here, every customer, with or without orders.",
          mistakes: [{ answer: n - m, note: `That is the inner join. Each of the ${z} customers with no orders still gets one row.` },
            { answer: c, note: "A customer appears once for each of their orders, not once in all." },
            { answer: n + z, note: `The ${m} orders with no customer are in the second table here, so they are left out.` }] };
      },
    },
  };

  // A repeatable source of numbers, so a test can ask for the same problem twice.
  function source(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), pick: (list) => list[Math.floor(next() * list.length)] };
  }

  // What to say about a typed answer: { ok, note }.
  function judge(problem, typed) {
    const value = Number(String(typed).replace(/[,\s]/g, ""));
    if (String(typed).trim() === "" || !Number.isFinite(value)) return { ok: false, note: "Type a number." };
    if (value === problem.answer) return { ok: true, note: problem.result };
    const mistake = problem.mistakes.find((m) => m.answer === value);
    return { ok: false, note: mistake ? mistake.note : "" };
  }

  const logic = { PROBLEMS, source, judge };
  if (typeof module !== "undefined" && module.exports) { module.exports = logic; return; }

  // --- In the browser ------------------------------------------------------------------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // Text with `code` and **bold**, as on a slide.
  function marked(node, text) {
    String(text).split(/(`[^`]*`|\*\*[^*]*\*\*)/).forEach((piece) => {
      if (piece.startsWith("`")) node.appendChild(el("code", null, piece.slice(1, -1)));
      else if (piece.startsWith("**")) node.appendChild(el("strong", null, piece.slice(2, -2)));
      else if (piece) node.appendChild(document.createTextNode(piece));
    });
    return node;
  }

  function build(box) {
    const spec = PROBLEMS[box.dataset.problem];
    if (!spec) { box.textContent = `There is no practice problem named "${box.dataset.problem}".`; return; }
    let problem, streak = 0, tried = false;

    const question = el("p", "practice-text");
    const query = el("pre", "practice-query");
    const input = el("input", "practice-input");
    input.type = "text"; input.inputMode = "numeric"; input.autocomplete = "off";
    input.setAttribute("aria-label", "Your answer");
    const check = el("button", "practice-check", "Check"); check.type = "button";
    const fresh = el("button", "practice-quiet", "New numbers"); fresh.type = "button";
    const tally = el("span", "practice-tally");
    const bar = el("div", "practice-bar");
    bar.append(input, check, tally, fresh);
    const out = el("div", "practice-out");
    out.setAttribute("aria-live", "polite");
    const head = el("p", "practice-label");
    head.append(el("span", "practice-tag", "Your numbers"), " " + spec.title);
    box.append(head, question, query, bar, out);

    function steps() {
      const table = el("table", "practice-steps");
      problem.steps.forEach(([step, work]) => {
        const tr = table.insertRow();
        marked(tr.insertCell(), step); marked(tr.insertCell(), work);
      });
      return table;
    }
    function draw(seed) {
      problem = spec.make(source(seed));
      box.practiceAnswer = problem.answer;           // for tools/check_lecture.js
      tried = false;
      question.textContent = ""; marked(question, problem.text);
      query.hidden = !problem.query; query.textContent = problem.query || "";
      input.value = ""; out.textContent = "";
    }
    function answer() {
      const verdict = judge(problem, input.value);
      out.textContent = "";
      if (verdict.ok) {
        if (!tried) streak++;
        out.append(marked(el("p", "practice-verdict practice-ok"), "✓ Correct. " + verdict.note), steps());
      } else {
        if (input.value.trim() !== "") { streak = 0; tried = true; }
        out.append(marked(el("p", "practice-verdict practice-not-yet"), ("Not yet. " + verdict.note).trim()));
        if (tried) {
          const show = el("button", "practice-quiet", "Show the steps"); show.type = "button";
          show.addEventListener("click", () => { show.replaceWith(steps()); });
          out.append(show);
        }
      }
      tally.textContent = streak ? `${streak} right in a row` : "";
    }
    check.addEventListener("click", answer);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); answer(); }
      event.stopPropagation();                       // typing must never turn the slide
    });
    fresh.addEventListener("click", () => { draw(Math.floor(Math.random() * 1e9)); input.focus(); });
    draw(Math.floor(Math.random() * 1e9));
  }

  function start() { document.querySelectorAll(".practice-box").forEach(build); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

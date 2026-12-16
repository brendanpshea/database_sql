// Practice problems (theme/practice/practice.js): whatever numbers are drawn, the answer
// is a whole number, no named mistake gives the right answer, and no one habit is always
// right.
const test = require("node:test");
const assert = require("node:assert/strict");
const { PROBLEMS, source, judge } = require("../theme/practice/practice.js");

for (const name of Object.keys(PROBLEMS)) {
  test(`practice problem ${name}: sound for 500 draws`, () => {
    const queries = new Set();
    for (let seed = 1; seed <= 500; seed++) {
      const p = PROBLEMS[name].make(source(seed));
      assert.deepEqual(p, PROBLEMS[name].make(source(seed)), "the same seed gives the same problem");
      assert.ok(Number.isInteger(p.answer) && p.answer > 0, `a positive whole answer (seed ${seed})`);
      assert.ok(p.text && p.result && p.steps.length >= 2);
      const wrong = p.mistakes.map((m) => m.answer);
      assert.ok(!wrong.includes(p.answer), `no mistake gives the right answer (seed ${seed})`);
      assert.equal(new Set(wrong).size, wrong.length, `each mistake gives a different answer (seed ${seed})`);
      assert.equal(judge(p, String(p.answer)).ok, true);
      assert.equal(judge(p, " " + p.answer.toLocaleString("en-US") + " ").ok, true, "commas and spaces are fine");
      const said = judge(p, String(wrong[0]));
      assert.equal(said.ok, false);
      assert.equal(said.note, p.mistakes[0].note, "a named mistake gets its note");
      assert.equal(judge(p, "").note, "Type a number.");
      assert.equal(judge(p, "lots").ok, false);
      queries.add((p.query || "").replace(/email|phone|birthday/, "x"));
    }
    assert.ok(queries.size >= 3, "the question comes in at least three forms");
  });
}

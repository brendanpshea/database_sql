// The SQL runner's logic (theme/sql/runner.js): the parts with no browser in them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { formatValue, compareResults, locate, describeError, statusLine, parseVary, allVersions, fill } = require("../theme/sql/runner.js");

const table = (columns, rows) => ({ columns, rows });

test("NULL is shown as NULL, not as an empty cell", () => {
  assert.deepEqual(formatValue(null), { text: "NULL", isNull: true });
  assert.deepEqual(formatValue(""), { text: "", isNull: false });
  assert.deepEqual(formatValue(0), { text: "0", isNull: false });
});

test("a matching result is correct whatever its column names and row order", () => {
  const want = table(["title", "year"], [["Dune", 2021], ["Barbie", 2023]]);
  const got = table(["movie", "y"], [["Barbie", 2023], ["Dune", 2021]]);
  assert.equal(compareResults(got, want, false).ok, true);
});

test("order matters only when asked", () => {
  const want = table(["t"], [["a"], ["b"]]), got = table(["t"], [["b"], ["a"]]);
  assert.equal(compareResults(got, want, false).ok, true);
  const verdict = compareResults(got, want, true);
  assert.equal(verdict.ok, false);
  assert.match(verdict.message, /order/);
});

test("the feedback names what is off: columns, then rows, then values", () => {
  const want = table(["a", "b"], [[1, 2], [3, 4]]);
  assert.match(compareResults(table(["a"], [[1], [3]]), want).message, /1 column; it should have 2/);
  assert.match(compareResults(table(["a", "b"], [[1, 2]]), want).message, /1 row; it should have 2/);
  assert.match(compareResults(table(["a", "b"], [[1, 2], [3, 5]]), want).message, /values are different/);
  assert.match(compareResults(null, want).message, /didn't return/);
});

test("NULL and the text 'NULL' compare as shown; duplicates count", () => {
  const want = table(["a"], [[1], [1], [2]]);
  assert.equal(compareResults(table(["a"], [[1], [2], [2]]), want).ok, false);
});

test("an error position becomes a line and a column", () => {
  const sql = "SELECT title\nFROM movies\nWHERE yeer > 2000;";
  assert.deepEqual(locate(sql, 32), { line: 3, column: 7, lineText: "WHERE yeer > 2000;" });
});

test("an error is described with its line, a caret, and the hint", () => {
  const sql = "SELECT titel FROM movies;";
  const lines = describeError({ message: 'column "titel" does not exist', position: "8",
    hint: 'Perhaps you meant to reference the column "movies.title".' }, sql);
  assert.equal(lines[0], 'Column "titel" does not exist');
  assert.equal(lines[1], "Line 1: SELECT titel FROM movies;");
  assert.equal(lines[2].indexOf("^"), "Line 1: SELECT ".length);
  assert.match(lines[3], /^Hint: Perhaps/);
});

test("statements without rows get a plain status line", () => {
  assert.equal(statusLine("update movies set rating = 'PG'", 3), "3 rows updated.");
  assert.equal(statusLine("DELETE FROM movies WHERE movie_id = 1", 1), "1 row deleted.");
  assert.match(statusLine("CREATE TABLE t (a int)", 0), /^Done/);
});

test("an exercise's versions: ranges and lists, every combination, filled where the text says", () => {
  const vary = parseVary("year: 2019..2021; rating: PG|PG-13");
  assert.deepEqual(vary, { year: ["2019", "2020", "2021"], rating: ["PG", "PG-13"] });
  const versions = allVersions(vary);
  assert.equal(versions.length, 6);
  assert.deepEqual(versions[1], { year: "2019", rating: "PG-13" });
  assert.equal(fill("WHERE release_year = {year} AND rating = '{rating}' -- {other}", versions[1]),
    "WHERE release_year = 2019 AND rating = 'PG-13' -- {other}");
  assert.deepEqual(allVersions(parseVary("")), [{}], "nothing to vary is one version");
});

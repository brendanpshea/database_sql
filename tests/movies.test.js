// The movie database must keep the properties the lectures rely on (data/movies/README.md).
//   npm install && node --test tests/movies.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

let pg;
const one = async (sql) => Object.values((await pg.query(sql)).rows[0])[0];
const col = async (sql) => (await pg.query(sql)).rows.map((r) => Object.values(r)[0]);

test.before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  pg = new PGlite();
  await pg.exec(fs.readFileSync(path.join(__dirname, "../data/movies/movies.sql"), "utf8"));
});

test("studios fits on a slide", async () => {
  assert.ok((await one("SELECT count(*) FROM studios")) <= 12);
});

test("rating has a few repeated values", async () => {
  assert.deepEqual(await col("SELECT DISTINCT rating FROM movies ORDER BY 1"), ["G", "PG", "PG-13", "R"]);
  assert.equal(await one("SELECT count(*) FROM movies WHERE rating = 'G'"), 1, "a group of one");
});

test("titles work for LIKE", async () => {
  assert.ok((await one("SELECT count(*) FROM movies WHERE title LIKE 'The %'")) >= 5);
  assert.ok((await one("SELECT count(*) FROM movies WHERE title LIKE '%:%'")) >= 5);
});

test("there are ties to break", async () => {
  assert.ok((await one("SELECT max(n) FROM (SELECT count(*) n FROM movies GROUP BY runtime_min) t")) >= 3);
  assert.ok((await one("SELECT max(n) FROM (SELECT count(*) n FROM movies GROUP BY release_date) t")) >= 2);
});

test("some movies lost money", async () => {
  assert.ok((await one("SELECT count(*) FROM movies WHERE gross_millions < budget_millions")) >= 3);
});

test("NULLs: a few, each with a reason", async () => {
  const noGross = await col("SELECT s.name FROM movies m JOIN studios s USING (studio_id) WHERE gross_millions IS NULL");
  assert.ok(noGross.length >= 3 && noGross.length <= 8);
  assert.ok(noGross.every((s) => s === "Netflix"), "only streaming releases lack a box office figure");
  const noBudget = await one("SELECT count(*) FROM movies WHERE budget_millions IS NULL");
  assert.ok(noBudget >= 3 && noBudget <= 8);
  assert.equal(await one("SELECT count(*) FROM movies WHERE runtime_min IS NULL OR rating IS NULL"), 0);
});

test("the same title twice", async () => {
  assert.deepEqual(await col("SELECT title FROM movies GROUP BY title HAVING count(*) > 1 ORDER BY 1"),
    ["Mean Girls", "The Lion King"]);
});

test("one studio has no movies; every movie has a studio", async () => {
  assert.deepEqual(await col("SELECT name FROM studios s WHERE NOT EXISTS (SELECT 1 FROM movies m WHERE m.studio_id = s.studio_id)"),
    ["Focus Features"]);
  assert.equal(await one("SELECT count(*) FROM movies WHERE studio_id IS NULL"), 0);
});

test("studio groups vary in size", async () => {
  const sizes = await col("SELECT count(*) FROM movies GROUP BY studio_id ORDER BY 1");
  assert.equal(Number(sizes[0]), 1);
  assert.ok(Number(sizes.at(-1)) >= 15);
});

test("every movie has a director and an actor", async () => {
  for (const job of ["director", "actor"]) {
    assert.equal(await one(`SELECT count(*) FROM movies m WHERE NOT EXISTS
      (SELECT 1 FROM credits c WHERE c.movie_id = m.movie_id AND c.job = '${job}')`), 0, job);
  }
});

test("someone directs and acts in the same movie", async () => {
  const names = await col(`SELECT p.name FROM credits a JOIN credits d USING (movie_id, person_id)
    JOIN people p USING (person_id) WHERE a.job = 'actor' AND d.job = 'director' ORDER BY 1`);
  assert.deepEqual(names, ["Bradley Cooper", "John Krasinski"]);
});

test("people recur, and names are unique", async () => {
  assert.ok((await one("SELECT count(*) FROM (SELECT person_id FROM credits WHERE job = 'actor' GROUP BY 1 HAVING count(*) >= 4) t")) >= 4);
  assert.ok((await one("SELECT count(*) FROM (SELECT person_id FROM credits WHERE job = 'director' GROUP BY 1 HAVING count(*) >= 3) t")) >= 4);
  assert.equal(await one("SELECT count(*) - count(DISTINCT name) FROM people"), 0);
});

test("sequels point at earlier movies", async () => {
  assert.ok((await one("SELECT count(*) FROM movies WHERE sequel_to IS NOT NULL")) >= 8);
  assert.equal(await one("SELECT count(*) FROM movies m JOIN movies p ON m.sequel_to = p.movie_id WHERE p.release_date >= m.release_date"), 0);
});

test("above-average gross is a real subset", async () => {
  const n = await one("SELECT count(*) FROM movies WHERE gross_millions > (SELECT avg(gross_millions) FROM movies)");
  assert.ok(n >= 15 && n <= 45);
});

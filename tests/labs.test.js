// Every lab for the practice console (console/labs/) must be listed, must start with no
// task done, and must have every task done after its solution runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const dir = path.join(root, "console", "labs");
const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8");
const ids = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5));

test("index.json lists exactly the labs there are", () => {
  const listed = JSON.parse(read(dir, "index.json")).map((entry) => entry.id);
  assert.deepEqual([...listed].sort(), [...ids].sort());
});

for (const id of ids) {
  const lab = JSON.parse(read(dir, id + ".json"));
  test(`lab ${id}: starts undone, and its solution finishes it`, async () => {
    assert.ok(lab.title && lab.intro, "a lab needs a title and an intro");
    if (!lab.tasks) return;
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite();
    await pg.exec(read(root, "data", "records", "records.sql"));
    await pg.exec(read(root, "data", "records", "staff.sql"));
    if (lab.setup) await pg.exec(read(dir, lab.setup));
    const done = async () => {
      const out = [];
      for (const task of lab.tasks) {
        try { const row = (await pg.query(task.check)).rows[0]; out.push(!!row && Object.values(row)[0] === true); }
        catch (error) { out.push(false); }
      }
      return out;
    };
    assert.deepEqual(await done(), lab.tasks.map(() => false), "no task is done at the start");
    await pg.exec(read(dir, id + ".solution.sql"));
    assert.deepEqual(await done(), lab.tasks.map(() => true), "every task is done after the solution");
    // The setup must be safe to run again after a reset wipes the roles.
    await pg.exec(read(root, "data", "records", "staff.sql"));
    if (lab.setup) await pg.exec(read(dir, lab.setup));
    assert.deepEqual(await done(), lab.tasks.map(() => false), "a reset puts every task back");
    await pg.close();
  });
}

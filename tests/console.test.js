// The practice console's logic (theme/console/console.js): the SQL a click produces, the
// lab tasks, and the simulated monitoring day. tools/check_console.js tests the rest in a
// browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../theme/console/console.js");

test("a checkbox becomes a GRANT or a REVOKE", () => {
  assert.equal(c.privilegeSQL("alex", "customers", "DELETE", false), "REVOKE DELETE ON customers FROM alex;");
  assert.equal(c.privilegeSQL("interns", "albums", "SELECT", true), "GRANT SELECT ON albums TO interns;");
  assert.equal(c.membershipSQL("alex", "interns", true), "GRANT interns TO alex;");
  assert.equal(c.membershipSQL("priya", "clerks", false), "REVOKE clerks FROM priya;");
  assert.equal(c.createRoleSQL("interns", false), "CREATE ROLE interns NOLOGIN;");
  assert.match(c.dropRoleSQL("sam"), /^DROP OWNED BY sam;\nDROP ROLE sam;$/);
});

test("a role name that would need quoting, or is taken, is refused with a reason", () => {
  assert.equal(c.roleNameProblem("interns", ["alex"]), "");
  assert.match(c.roleNameProblem("", []), /name/);
  assert.match(c.roleNameProblem("Interns", []), /lowercase/);
  assert.match(c.roleNameProblem("x; DROP TABLE sales", []), /lowercase/);
  assert.match(c.roleNameProblem("pg_monitor", []), /reserved/);
  assert.match(c.roleNameProblem("alex", ["alex"]), /already/);
});

// A state like the one the console reads from the database.
function state(roles, grants) {
  const s = { roles, tables: ["artists", "albums", "products", "customers"], direct: new Set(), effective: new Set() };
  grants.forEach(([role, table, privilege, how]) => {
    s.effective.add(`${role}|${table}|${privilege}`);
    if (how !== "inherited") s.direct.add(`${role}|${table}|${privilege}`);
  });
  return s;
}

test("the lab tasks are judged from the state of the database", () => {
  const start = state(
    [{ name: "alex", login: true, memberOf: [] }, { name: "sam", login: true, memberOf: [] }],
    [["alex", "customers", "SELECT"], ["alex", "customers", "DELETE"]]);
  assert.deepEqual(c.TASKS.map((t) => t.done(start)), [false, false, false, false]);

  const read = ["artists", "albums", "products"];
  const fixed = state(
    [{ name: "alex", login: true, memberOf: ["interns"] }, { name: "interns", login: false, memberOf: [] }],
    [...read.map((t) => ["interns", t, "SELECT"]), ...read.map((t) => ["alex", t, "SELECT", "inherited"])]);
  assert.deepEqual(c.TASKS.map((t) => t.done(fixed)), [true, true, true, true]);
  assert.deepEqual(c.via(fixed, "alex", "albums", "SELECT"), ["interns"]);

  // interns that can also read customers, or can log in, is not what was asked for.
  const tooMuch = state([{ name: "interns", login: false, memberOf: [] }],
    [...read, "customers"].map((t) => ["interns", t, "SELECT"]));
  assert.equal(c.TASKS[1].done(tooMuch), false);
});

test("a simulated day is the same every time, and each scenario shows what it should", () => {
  assert.deepEqual(c.simulate("disk"), c.simulate("disk"));
  const last = (list) => list[list.length - 1];
  const normal = c.simulate("normal"), slow = c.simulate("slow"), leak = c.simulate("leak"), disk = c.simulate("disk");
  Object.keys(c.METRICS).forEach((m) => {
    assert.equal(normal[m].length, 288);
    assert.deepEqual(c.alertsFor(normal[m], c.METRICS[m].threshold), [], `an ordinary day raises no ${m} alert`);
  });
  assert.ok(Math.max(...slow.qtime) > 1000 && last(slow.cpu) > 85);
  assert.equal(last(leak.conns), 100);
  assert.ok(leak.logs.some((l) => l.level === "FATAL" && /too many clients/.test(l.text)));
  assert.ok(last(disk.disk) > 90 && last(disk.disk) < 100, "the disk is nearly full, not full");
  assert.ok(disk.logs.some((l) => /debug_events/.test(l.text)));
  // Only the scenario's own metrics alert.
  assert.deepEqual(c.alertsFor(disk.cpu, 85), []);
  assert.deepEqual(c.alertsFor(leak.qtime, 500), []);
  assert.equal(c.alertsFor(disk.disk, 80).length, 1);
});

test("an alert needs three readings in a row to open, and three to close", () => {
  assert.deepEqual(c.alertsFor([1, 9, 1, 9, 9, 1, 1], 5), [], "a blip is not an alert");
  assert.deepEqual(c.alertsFor([1, 9, 9, 9, 9, 1, 1, 1, 1], 5), [{ start: 1, end: 5 }]);
  assert.deepEqual(c.alertsFor([1, 1, 9, 9, 9, 1, 9], 5), [{ start: 2, end: null }], "still firing at the end");
});

test("the disk forecast is the recent rate carried forward", () => {
  const filling = Array.from({ length: 288 }, (_, i) => 50 + i * (2 / 12));   // 2 points an hour
  const forecast = c.diskForecast(filling);
  assert.equal(forecast.perHour, 2);
  assert.ok(Math.abs(forecast.hoursLeft - (100 - filling[287]) / 2) < 0.2);
  assert.equal(c.diskForecast(new Array(288).fill(61)).hoursLeft, null);
  assert.equal(c.timeLabel(0), "00:00");
  assert.equal(c.timeLabel(287), "23:55");
});

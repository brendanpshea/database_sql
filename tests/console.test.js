// The practice console's logic (theme/console/console.js): the SQL a click produces and
// the simulated monitoring day. tests/labs.test.js tests the labs. tools/check_console.js tests the rest in a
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

test("starting an event never changes the readings from before it", () => {
  const plain = c.simulate([]), at = c.timeIndex("14:00");
  assert.equal(at, 168);
  for (const key of ["slow", "leak", "disk", "logins"]) {
    const day = c.simulate([{ key, at, until: null }]);
    Object.keys(c.METRICS).forEach((m) => assert.deepEqual(day[m].slice(0, at), plain[m].slice(0, at), `${key} leaves ${m} alone before 14:00`));
    assert.ok(Object.keys(c.METRICS).some((m) => [6, 72].some((later) => day[m][at + later] !== plain[m][at + later])), `${key} changes something after 14:00`);
    // (A leak writes nothing until the server runs out of connections, hours later.)
    if (key !== "leak") assert.ok(day.logs.length > plain.logs.length, `${key} writes to the log`);
  }
});

test("stopping an event ends its effect, except what is already on the disk", () => {
  const plain = c.simulate([]);
  const slow = c.simulate([{ key: "slow", at: 150, until: 170 }]);
  assert.ok(slow.qtime[160] > 1000);
  assert.equal(slow.qtime[200], plain.qtime[200]);
  const disk = c.simulate([{ key: "disk", at: 150, until: 170 }]);
  assert.ok(disk.disk[170] > plain.disk[170] + 3, "the disk filled while the table grew");
  assert.ok(Math.abs((disk.disk[250] - plain.disk[250]) - (disk.disk[170] - plain.disk[170])) < 0.2, "and stays that full afterwards");
});

test("password guessing shows in the log, and raises no alert", () => {
  const day = c.simulate([{ key: "logins", at: 144, until: 152 }]);
  assert.equal(day.logs.filter((l) => /password authentication failed/.test(l.text)).length, 8);
  Object.keys(c.METRICS).forEach((m) => assert.deepEqual(c.alertsFor(day[m], c.METRICS[m].threshold), []));
});

test("every event says what it is, and a real one says what it runs and as whom", () => {
  Object.values(c.EVENTS).forEach((event) => {
    assert.ok(event.name && event.about && event.watch);
    assert.ok(event.kind === "simulated" || (event.kind === "real" && event.as && event.sql));
  });
});

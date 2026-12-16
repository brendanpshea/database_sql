# Labs for the practice console

The console (`theme/console/console.js`) is only the tool. A lab is a data file here that
says what the student starts with and what they must do. `console/index.html` with no lab
is free play; `console/index.html?lab=<id>` opens the lab in `<id>.json`.

To add a lab, add three files and one line:

| File | What it is |
|---|---|
| `<id>.json` | The lab (below). |
| `<id>.setup.sql` | Optional. Runs after the record store and its ordinary staff (`data/records/staff.sql`) are built, and again on every reset. Add people, grant too much, break something. |
| `<id>.solution.sql` | One way to finish. Not published. `tests/labs.test.js` uses it to prove the lab can be finished. |
| `index.json` | Add `{ "id": ..., "title": ... }` so the lab appears in the console's list. |

```json
{
  "title": "Shown in the console's list of labs",
  "intro": "One or two sentences: the situation, and what to do about it.",
  "setup": "<id>.setup.sql",
  "panels": ["roles"],
  "start": { "role": "alex", "try": "SELECT ... (the query the Try it box starts with)" },
  "tasks": [
    { "text": "What the student reads.",
      "check": "SELECT ... one value, true when the task is done" }
  ],
  "done": "Shown when every task is done.",
  "monitoring": { "days": ["normal", "slow", "leak", "disk"], "diagnose": true },
  "timeline": { "now": "16:00", "events": [{ "key": "leak", "at": "11:00" }] }
}
```

- `panels` lists the sections to show (`roles`, `activity`, `monitoring`, `simulate`);
  leave it out for all of them. Leave `simulate` out to keep students from seeing, or
  starting, events.
- A task's `check` is ordinary SQL, run as the database owner after every change. It must
  return true only when the task is done. A check that fails with an error (it names a
  role that no longer exists) counts as not done. `has_table_privilege` and `pg_has_role`
  do most of the work; the two roles labs here are examples.
- A task can also check what was run: `console.activity` (columns `at`, `who`, `statement`,
  `outcome`) holds every statement run through the console.
- `monitoring.days` chooses and orders the simulated days. With `diagnose`, the days are
  numbered instead of named, each student gets them in their own order, and the student is
  asked what is happening on each.

- `timeline` is for a lab that uses today's live monitoring instead of fixed days: the time
  the shop's clock starts at, and simulated events that have already started (the keys are
  in `EVENTS` in `theme/console/console.js`). The setup SQL can plant a real incident the
  same way: run a statement as a role, and add a row to `console.activity`.

Run `node --test tests/` after adding a lab: every task must start not done, and be done
after the solution runs.

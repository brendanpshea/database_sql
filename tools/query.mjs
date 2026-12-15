// Run SQL against a course database and print the result, to check a query before it
// goes on a slide.
//   node tools/query.mjs "SELECT title FROM movies WHERE runtime_min > 170"
//   node tools/query.mjs --db movies -f some.sql
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const args = process.argv.slice(2);
let db = "movies", sql = "";
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--db") db = args[++i];
  else if (args[i] === "-f") sql = fs.readFileSync(args[++i], "utf8");
  else sql = args[i];
}
if (!sql) { console.error('usage: node tools/query.mjs [--db movies] "SQL" | -f file.sql'); process.exit(2); }

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pg = new PGlite();
await pg.exec(fs.readFileSync(path.join(root, "data", db, db + ".sql"), "utf8"));
try {
  const results = await pg.exec(sql);
  const last = results[results.length - 1];
  if (last && last.fields.length) {
    console.log(last.fields.map((f) => f.name).join(" | "));
    for (const row of last.rows) console.log(Object.values(row).map((v) => v === null ? "NULL" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).join(" | "));
    console.log(`(${last.rows.length} rows)`);
  } else console.log("OK", last ? `(${last.affectedRows ?? 0} rows affected)` : "");
} catch (error) {
  console.log("ERROR:", error.message, error.hint ? "\nHINT: " + error.hint : "");
  process.exitCode = 1;
}

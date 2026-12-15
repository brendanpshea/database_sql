// The record store database must keep the properties the lectures rely on
// (data/records/README.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

let pg;
const one = async (sql) => Object.values((await pg.query(sql)).rows[0])[0];
const fails = async (sql, pattern) => { await assert.rejects(pg.query(sql), pattern); };

test.before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  pg = new PGlite();
  await pg.exec(fs.readFileSync(path.join(__dirname, "../data/records/records.sql"), "utf8"));
});

test("table sizes are as documented", async () => {
  const want = { artists: 26, albums: 47, products: 82, customers: 30, sales: 140, sale_items: 268, sales_sheet: 268, stock_sheet: 47 };
  for (const [table, n] of Object.entries(want)) assert.equal(await one(`SELECT count(*) FROM ${table}`), n, table);
});

test("unmatched rows exist", async () => {
  assert.equal(await one("SELECT count(*) FROM artists a WHERE NOT EXISTS (SELECT 1 FROM albums b WHERE b.artist_id = a.artist_id)"), 1);
  assert.equal(await one("SELECT count(*) FROM customers c WHERE NOT EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = c.customer_id)"), 5);
  assert.equal(await one("SELECT count(*) FROM sales WHERE customer_id IS NULL"), 25);
  assert.equal(await one("SELECT count(*) FROM customers WHERE email IS NULL"), 4);
});

test("each rule refuses bad data", async () => {
  await fails("INSERT INTO artists VALUES (1, 'X', 'Y', 'solo')", /duplicate key/);
  await fails("INSERT INTO albums VALUES (900, 'X', 999, 2020, 'Pop')", /foreign key/);
  await fails("INSERT INTO products VALUES (900, 1, 'vinyl', 9.99, 1)", /duplicate key/);
  await fails("INSERT INTO products VALUES (900, 1, '8-track', 9.99, 1)", /check constraint/);
  await fails("UPDATE products SET price = 0 WHERE product_id = 1", /check constraint/);
  await fails("INSERT INTO customers VALUES (900, 'A', NULL, NULL, 'Rochester', '2026-01-01')", /null value/);
  await fails("INSERT INTO customers SELECT 900, 'A', 'B', email, 'Rochester', '2026-01-01' FROM customers WHERE email IS NOT NULL LIMIT 1", /duplicate key/);
  await fails("DELETE FROM artists WHERE artist_id = 1", /foreign key/);
});

test("the last copy of Rumours cannot be sold twice", async () => {
  const id = await one("SELECT product_id FROM products p JOIN albums a USING (album_id) WHERE a.title = 'Rumours' AND p.format = 'vinyl'");
  assert.equal(await one(`SELECT stock FROM products WHERE product_id = ${id}`), 1);
  await fails(`UPDATE products SET stock = stock - 2 WHERE product_id = ${id}`, /check constraint/);
  assert.equal(await one("SELECT count(*) FROM products WHERE stock = 0"), 2);
});

test("some items sold below today's price", async () => {
  assert.equal(await one("SELECT count(*) FROM sale_items i JOIN products p USING (product_id) WHERE i.unit_price <> p.price"), 35);
});

test("the spreadsheet repeats facts and holds the documented mistakes", async () => {
  assert.equal(await one("SELECT count(*) FROM sales_sheet WHERE artist_name = 'Taylor Swift'"), 54);
  assert.equal(await one("SELECT count(*) FROM sales_sheet WHERE artist_name = 'Beyonce'"), 5);
  assert.equal(await one("SELECT count(*) FROM sales_sheet WHERE artist_name = 'Tyler the Creator'"), 7);
  assert.equal(await one("SELECT count(DISTINCT artist_country) FROM sales_sheet WHERE artist_name = 'Bad Bunny'"), 2);
  assert.equal(await one("SELECT count(DISTINCT release_year) FROM sales_sheet WHERE album_title = 'Folklore'"), 2);
  assert.equal(await one("SELECT count(DISTINCT customer_city) FROM sales_sheet WHERE customer_name = 'Jonas Hanson'"), 2);
  assert.ok((await one("SELECT count(*) FROM stock_sheet WHERE formats LIKE '%,%'")) > 20);
});

test("the tidy tables and the spreadsheet agree on totals", async () => {
  assert.equal(await one("SELECT sum(quantity * unit_price) FROM sale_items"), await one("SELECT sum(quantity * unit_price) FROM sales_sheet"));
});

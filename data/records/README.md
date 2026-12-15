# The record store database

Half Moon Records is an invented shop in Rochester, Minnesota. Its **albums and artists
are real**; its customers, prices, stock and sales are **made up**, generated from a fixed
seed by `build.py`. Use it with `::: {.sql db="records"}`.

```bash
python3 data/records/build.py      # rewrites records.sql (and data/empty/empty.sql)
```

## The tidy tables

| Table | One row is… | Rows | Notes |
|:--|:--|--:|:--|
| `artists` | an artist | 26 | `kind` is `solo` or `group`. Doechii has no albums here. |
| `albums` | an album | 47 | `artist_id` → `artists`. |
| `products` | an album in one format | 82 | `format` is `vinyl`, `CD` or `cassette`; `price`; `stock`. One row per (album, format). |
| `customers` | a customer | 30 | 4 have no email (NULL). 5 have never bought anything. |
| `sales` | a visit to the till | 140 | `customer_id` is NULL for 25 walk-in sales. |
| `sale_items` | one product on one sale | 268 | Key is (`sale_id`, `product_id`). `unit_price` is what was paid. |

Properties the lectures rely on (checked by `tests/records.test.js`):

- **Rules to break (Lecture 9):** primary keys, foreign keys, `NOT NULL`, `UNIQUE`
  (`customers.email`, `products (album_id, format)`), `CHECK` (`price > 0`, `stock >= 0`,
  `format` and `payment` lists), a `DEFAULT` (`stock`).
- **A transaction that must fail (Lecture 10):** the vinyl of *Rumours* has `stock` 1, so
  selling two breaks `CHECK (stock >= 0)`. Both products of *In Rainbows* have `stock` 0.
  Selling means two changes that belong together: a new `sale_items` row and a lower `stock`.
- **Price paid is not today's price (Lectures 7, 10, 12):** 35 sale items were sold below
  the product's current price, which is why `sale_items` keeps its own `unit_price`.
- **Unmatched rows:** an artist with no albums, 9 products never sold, 5 customers with no sales.
- Stock is not reduced by the generated sales; treat `stock` as today's count.

## The old spreadsheets

Two flat tables with no keys and no rules, as the shop kept them before it had a database.

- `sales_sheet` (268 rows): one row per product per sale, with the customer, album and
  artist typed in again every time. Taylor Swift appears on 54 rows.
- `stock_sheet` (47 rows): one row per album with every format in one cell
  (`'vinyl, CD, cassette'`) and every price in another: a repeating group.

Mistakes placed in `sales_sheet` on purpose, the kind repetition causes:

| Mistake | Rows |
|:--|:--|
| Beyoncé typed as `Beyonce` | 5 of 15 |
| Tyler, the Creator typed as `Tyler the Creator` | 7 of 14 |
| Bad Bunny's country typed as `United States` | 3 of 13 |
| *Folklore*'s year typed as 2021 | 2 of 8 |
| Jonas Hanson's city differs between rows | 10 of 30 |

The tidy tables hold the right values, so a lecture can show the mess, then the repair.

## An empty database

`::: {.sql db="empty"}` starts with no tables, for lectures where students create every
table themselves.

## Sources

Album titles, artists and release years are well-known facts entered by hand; they have
not yet been checked against a published source. Genres are one broad label each, chosen
for teaching, and are a matter of opinion.

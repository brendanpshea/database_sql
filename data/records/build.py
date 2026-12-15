#!/usr/bin/env python3
"""Build the record store database (data/records/records.sql).

Half Moon Records is an invented shop. Its albums and artists are real (see ALBUMS below);
its customers, prices, stock and sales are made up, generated from a fixed seed so the
file is the same every time this runs.

    python3 data/records/build.py

The database holds the shop twice:
  - six tidy tables (artists, albums, products, customers, sales, sale_items), for the
    lectures on creating tables, changing data, and code in the database;
  - two flat "spreadsheet" tables (sales_sheet, stock_sheet), the way the shop kept its
    records before it had a database, for the lectures on design and normalization.
    They repeat facts on purpose and contain the mistakes that repetition causes.
"""
import random
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).parent
rng = random.Random(1977)

# name, country, kind
ARTISTS = [
    ("Taylor Swift", "United States", "solo"), ("Beyoncé", "United States", "solo"),
    ("Kendrick Lamar", "United States", "solo"), ("Billie Eilish", "United States", "solo"),
    ("Olivia Rodrigo", "United States", "solo"), ("Bad Bunny", "Puerto Rico", "solo"),
    ("Harry Styles", "United Kingdom", "solo"), ("Adele", "United Kingdom", "solo"),
    ("The Weeknd", "Canada", "solo"), ("Dua Lipa", "United Kingdom", "solo"),
    ("SZA", "United States", "solo"), ("Tyler, the Creator", "United States", "solo"),
    ("Fleetwood Mac", "United Kingdom", "group"), ("Nirvana", "United States", "group"),
    ("Lauryn Hill", "United States", "solo"), ("Daft Punk", "France", "group"),
    ("BTS", "South Korea", "group"), ("Rosalía", "Spain", "solo"),
    ("Chappell Roan", "United States", "solo"), ("Sabrina Carpenter", "United States", "solo"),
    ("Prince", "United States", "solo"), ("Bob Dylan", "United States", "solo"),
    ("Lizzo", "United States", "solo"), ("Charli XCX", "United Kingdom", "solo"),
    ("Radiohead", "United Kingdom", "group"),
    ("Doechii", "United States", "solo"),          # no albums in the shop: an unmatched row
]

# artist, title, year, genre, weight (how well it sells here)
ALBUMS = [
    ("Taylor Swift", "Red", 2012, "Pop", 3), ("Taylor Swift", "1989", 2014, "Pop", 6),
    ("Taylor Swift", "Lover", 2019, "Pop", 3), ("Taylor Swift", "Folklore", 2020, "Folk", 5),
    ("Taylor Swift", "Midnights", 2022, "Pop", 5),
    ("Taylor Swift", "The Tortured Poets Department", 2024, "Pop", 6),
    ("Beyoncé", "Lemonade", 2016, "R&B", 4), ("Beyoncé", "Renaissance", 2022, "Dance", 4),
    ("Beyoncé", "Cowboy Carter", 2024, "Country", 4),
    ("Kendrick Lamar", "To Pimp a Butterfly", 2015, "Hip-Hop", 4),
    ("Kendrick Lamar", "DAMN.", 2017, "Hip-Hop", 4), ("Kendrick Lamar", "GNX", 2024, "Hip-Hop", 5),
    ("Billie Eilish", "When We All Fall Asleep, Where Do We Go?", 2019, "Pop", 3),
    ("Billie Eilish", "Happier Than Ever", 2021, "Pop", 3),
    ("Billie Eilish", "Hit Me Hard and Soft", 2024, "Pop", 5),
    ("Olivia Rodrigo", "Sour", 2021, "Pop", 4), ("Olivia Rodrigo", "Guts", 2023, "Rock", 4),
    ("Bad Bunny", "Un Verano Sin Ti", 2022, "Latin", 4),
    ("Bad Bunny", "Debí Tirar Más Fotos", 2025, "Latin", 5),
    ("Harry Styles", "Fine Line", 2019, "Pop", 3), ("Harry Styles", "Harry's House", 2022, "Pop", 3),
    ("Adele", "21", 2011, "Pop", 3), ("Adele", "25", 2015, "Pop", 2), ("Adele", "30", 2021, "Pop", 2),
    ("The Weeknd", "Starboy", 2016, "R&B", 2), ("The Weeknd", "After Hours", 2020, "R&B", 3),
    ("Dua Lipa", "Future Nostalgia", 2020, "Dance", 3),
    ("SZA", "Ctrl", 2017, "R&B", 3), ("SZA", "SOS", 2022, "R&B", 4),
    ("Tyler, the Creator", "Igor", 2019, "Hip-Hop", 3),
    ("Tyler, the Creator", "Chromakopia", 2024, "Hip-Hop", 4),
    ("Fleetwood Mac", "Rumours", 1977, "Rock", 5), ("Nirvana", "Nevermind", 1991, "Rock", 4),
    ("Lauryn Hill", "The Miseducation of Lauryn Hill", 1998, "R&B", 3),
    ("Daft Punk", "Discovery", 2001, "Dance", 3),
    ("Daft Punk", "Random Access Memories", 2013, "Dance", 3),
    ("BTS", "Map of the Soul: 7", 2020, "Pop", 2),
    ("Rosalía", "El Mal Querer", 2018, "Latin", 1), ("Rosalía", "Motomami", 2022, "Latin", 2),
    ("Chappell Roan", "The Rise and Fall of a Midwest Princess", 2023, "Pop", 5),
    ("Sabrina Carpenter", "Short n' Sweet", 2024, "Pop", 5),
    ("Prince", "Purple Rain", 1984, "Rock", 4), ("Bob Dylan", "Highway 61 Revisited", 1965, "Folk", 2),
    ("Lizzo", "Cuz I Love You", 2019, "Pop", 2), ("Charli XCX", "Brat", 2024, "Dance", 4),
    ("Radiohead", "OK Computer", 1997, "Rock", 3), ("Radiohead", "In Rainbows", 2007, "Rock", 0),
]

FIRST = ["Maya", "Liam", "Sofia", "Noah", "Amara", "Diego", "Hana", "Omar", "Ella", "Kai", "Priya",
         "Lucas", "Zoe", "Mateo", "Nia", "Ethan", "Fatima", "Jonas", "Ivy", "Tariq", "Chloe", "Andre",
         "Mei", "Samir", "Ruby", "Felix", "Leila", "Owen", "Anika", "Marcus"]
LAST = ["Olson", "Nguyen", "Garcia", "Hassan", "Johnson", "Larson", "Patel", "Kim", "Anderson",
        "Okafor", "Schmidt", "Rivera", "Peterson", "Ali", "Thompson", "Vang", "Meyer", "Lopez",
        "Carlson", "Abdi", "Nelson", "Chen", "Hernandez", "Berg", "Yang", "Omar", "Erickson",
        "Singh", "Moua", "Hanson"]
CITIES = ["Rochester"] * 12 + ["Byron"] * 3 + ["Stewartville"] * 3 + ["Kasson"] * 3 + \
         ["Winona"] * 3 + ["Austin"] * 2 + ["Pine Island"] * 2 + ["Minneapolis"] * 2


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return f"{v:.2f}" if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def insert(table, cols, rows):
    out = [f"INSERT INTO {table} ({', '.join(cols)}) VALUES"]
    out.append(",\n".join("    (" + ", ".join(q(v) for v in r) + ")" for r in rows) + ";\n")
    return "\n".join(out)


artists = [(i + 1, *a) for i, a in enumerate(ARTISTS)]
artist_id = {a[1]: a[0] for a in artists}
albums = [(i + 1, t, artist_id[a], y, g) for i, (a, t, y, g, _) in enumerate(ALBUMS)]
weight = {i + 1: w for i, (*_, w) in enumerate(ALBUMS)}

# Products: an album in a format. Every album is on vinyl; most are on CD; a few on cassette.
products, pid = [], 0
for (aid, title, _, year, _) in albums:
    formats = ["vinyl"] + (["CD"] if rng.random() < 0.7 else []) + (["cassette"] if rng.random() < 0.18 else [])
    for f in formats:
        pid += 1
        price = {"vinyl": rng.choice([24.99, 27.99, 29.99, 34.99, 39.99]),
                 "CD": rng.choice([11.99, 12.99, 13.99, 14.99]),
                 "cassette": rng.choice([9.99, 12.99])}[f]
        products.append([pid, aid, f, price, rng.randint(2, 14)])
# "In Rainbows" was ordered but has never been sold or stocked: a product with stock 0.
for p in products:
    if weight[p[1]] == 0:
        p[4] = 0

customers = []
for i in range(30):
    first, last = FIRST[i], LAST[(i * 7) % 30]
    email = None if i in (4, 11, 19, 26) else f"{first.lower()}.{last.lower()}@example.com"
    joined = date(2023, 1, 9) + timedelta(days=rng.randint(0, 1050))
    customers.append((i + 1, first, last, email, CITIES[i], joined.isoformat()))

# Sales: about one in five is a walk-in with no customer on record. Customers 29 and 30
# have joined but never bought anything.
sales, items = [], []
buyers = [c[0] for c in customers[:28]]
buyer_weights = [rng.choice([1, 1, 2, 2, 3, 5]) for _ in buyers]
sellable = [p for p in products if weight[p[1]] > 0]
day = date(2025, 9, 2)
for sid in range(1, 141):
    day += timedelta(days=rng.choice([0, 0, 1, 1, 1, 2, 2, 3, 4]))
    cust = None if rng.random() < 0.2 else rng.choices(buyers, buyer_weights)[0]
    sales.append((sid, cust, day.isoformat(), rng.choice(["card", "card", "card", "cash", "gift card"])))
    n = rng.choices([1, 2, 3, 4], [50, 30, 14, 6])[0]
    chosen = []
    while len(chosen) < n:
        p = rng.choices(sellable, [weight[p[1]] * (2 if p[2] == "vinyl" else 1) for p in sellable])[0]
        if p not in chosen:
            chosen.append(p)
    for p in chosen:
        qty = rng.choices([1, 2, 3], [86, 11, 3])[0]
        # The price charged can differ from today's price: a sale records what was paid.
        paid = p[3] if rng.random() < 0.85 else round(p[3] - rng.choice([2, 3, 5]), 2)
        items.append((sid, p[0], qty, paid))

# One product is down to a single copy, for the "two people buy the last copy" example.
last_copy = next(p for p in products if albums[p[1] - 1][1] == "Rumours" and p[2] == "vinyl")
last_copy[4] = 1

schema = """\
-- The record store database (Half Moon Records, an invented shop).
-- Generated by data/records/build.py; do not edit by hand.
-- Albums and artists are real. Customers, prices, stock and sales are made up.

DROP TABLE IF EXISTS sale_items, sales, customers, products, albums, artists, sales_sheet, stock_sheet CASCADE;

CREATE TABLE artists (
    artist_id INTEGER PRIMARY KEY,
    name      TEXT NOT NULL UNIQUE,
    country   TEXT NOT NULL,
    kind      TEXT NOT NULL CHECK (kind IN ('solo', 'group'))
);

CREATE TABLE albums (
    album_id     INTEGER PRIMARY KEY,
    title        TEXT NOT NULL,
    artist_id    INTEGER NOT NULL REFERENCES artists (artist_id),
    release_year INTEGER NOT NULL CHECK (release_year BETWEEN 1900 AND 2100),
    genre        TEXT NOT NULL
);

-- A product is one album in one format: the thing with a price that sits on a shelf.
CREATE TABLE products (
    product_id INTEGER PRIMARY KEY,
    album_id   INTEGER NOT NULL REFERENCES albums (album_id),
    format     TEXT NOT NULL CHECK (format IN ('vinyl', 'CD', 'cassette')),
    price      NUMERIC(6,2) NOT NULL CHECK (price > 0),
    stock      INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    UNIQUE (album_id, format)
);

CREATE TABLE customers (
    customer_id INTEGER PRIMARY KEY,
    first_name  TEXT NOT NULL,
    last_name   TEXT NOT NULL,
    email       TEXT UNIQUE,
    city        TEXT NOT NULL,
    joined      DATE NOT NULL
);

-- customer_id is NULL for a walk-in sale with no customer on record.
CREATE TABLE sales (
    sale_id     INTEGER PRIMARY KEY,
    customer_id INTEGER REFERENCES customers (customer_id),
    sale_date   DATE NOT NULL,
    payment     TEXT NOT NULL CHECK (payment IN ('card', 'cash', 'gift card'))
);

-- One row for each product on a sale. unit_price is what was paid, which can differ
-- from the product's price today.
CREATE TABLE sale_items (
    sale_id    INTEGER NOT NULL REFERENCES sales (sale_id),
    product_id INTEGER NOT NULL REFERENCES products (product_id),
    quantity   INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(6,2) NOT NULL CHECK (unit_price > 0),
    PRIMARY KEY (sale_id, product_id)
);

-- The shop's old spreadsheets, kept as two flat tables with no keys and no rules.
-- sales_sheet: one row for each product on each sale, with everything about the customer,
-- the album and the artist typed in again every time.
CREATE TABLE sales_sheet (
    sale_no        INTEGER,
    sale_date      DATE,
    customer_name  TEXT,
    customer_email TEXT,
    customer_city  TEXT,
    album_title    TEXT,
    artist_name    TEXT,
    artist_country TEXT,
    release_year   INTEGER,
    genre          TEXT,
    format         TEXT,
    quantity       INTEGER,
    unit_price     NUMERIC(6,2)
);

-- stock_sheet: one row for each album, with all of its formats in one cell.
CREATE TABLE stock_sheet (
    album_title    TEXT,
    artist_name    TEXT,
    artist_country TEXT,
    formats        TEXT,
    prices         TEXT
);
"""

by_id = lambda rows: {r[0]: r for r in rows}
A, AL, P, C, S = by_id(artists), by_id(albums), by_id(products), by_id(customers), by_id(sales)

sheet = []
for (sid, prod, qty, paid) in items:
    s, p = S[sid], P[prod]
    al = AL[p[1]]; ar = A[al[2]]; c = C.get(s[1])
    sheet.append([sid, s[2], f"{c[1]} {c[2]}" if c else None, c[3] if c else None, c[4] if c else None,
                  al[1], ar[1], ar[2], al[3], al[4], p[2], qty, paid])

# The mistakes a spreadsheet invites. Each is small, deliberate, and documented in the README.
notes = []
def spoil(match, col, value, every, what):
    hits = [r for r in sheet if match(r)]
    changed = hits[1::every]
    for r in changed:
        r[col] = value
    notes.append(f"{what}: {len(changed)} of {len(hits)} rows")
spoil(lambda r: r[6] == "Beyoncé", 6, "Beyonce", 3, "artist typed as 'Beyonce'")
spoil(lambda r: r[6] == "Tyler, the Creator", 6, "Tyler the Creator", 2, "artist typed as 'Tyler the Creator'")
spoil(lambda r: r[6] == "Bad Bunny", 7, "United States", 4, "Bad Bunny's country typed as 'United States'")
spoil(lambda r: r[5] == "Folklore", 8, 2021, 5, "Folklore's year typed as 2021")
top = max(buyers, key=lambda b: sum(1 for r in sheet if r[2] == f"{C[b][1]} {C[b][2]}"))
top_name = f"{C[top][1]} {C[top][2]}"
spoil(lambda r: r[2] == top_name, 4, "Byron" if C[top][4] != "Byron" else "Kasson", 3,
      f"{top_name}'s city differs between rows")

stock = []
for al in albums:
    ps = [p for p in products if p[1] == al[0]]
    stock.append((al[1], A[al[2]][1], A[al[2]][2], ", ".join(p[2] for p in ps), ", ".join(f"{p[3]:.2f}" for p in ps)))

sql = schema + "\n" + "\n".join([
    insert("artists", ["artist_id", "name", "country", "kind"], artists),
    insert("albums", ["album_id", "title", "artist_id", "release_year", "genre"], albums),
    insert("products", ["product_id", "album_id", "format", "price", "stock"], products),
    insert("customers", ["customer_id", "first_name", "last_name", "email", "city", "joined"], customers),
    insert("sales", ["sale_id", "customer_id", "sale_date", "payment"], sales),
    insert("sale_items", ["sale_id", "product_id", "quantity", "unit_price"], items),
    insert("sales_sheet", ["sale_no", "sale_date", "customer_name", "customer_email", "customer_city",
                           "album_title", "artist_name", "artist_country", "release_year", "genre",
                           "format", "quantity", "unit_price"], sheet),
    insert("stock_sheet", ["album_title", "artist_name", "artist_country", "formats", "prices"], stock),
])
(HERE / "records.sql").write_text(sql, encoding="utf-8")
(HERE.parent / "empty" / "empty.sql").write_text(
    "-- An empty database, for lectures where students create every table themselves.\n", encoding="utf-8")
print(f"{len(artists)} artists, {len(albums)} albums, {len(products)} products, {len(customers)} customers, "
      f"{len(sales)} sales, {len(items)} sale items, {len(sheet)} sheet rows, {len(stock)} stock rows")
print("Mistakes placed in sales_sheet:"); [print("  -", n) for n in notes]

# Databases and SQL

An open introductory course in databases, by Brendan Shea, PhD: 25 short lectures as slides and
reading pages, with real SQL that runs in the browser. It works toward the CompTIA DataSys+
(DS0-002) exam objectives.

- **Course site:** <https://brendanpshea.github.io/database_sql/>
- **First edition (Jupyter notebooks):** kept in [`archive/`](archive/), no longer maintained.

## How it is put together

| Path | What it is |
|:--|:--|
| `lectures/NN-<id>.qmd` | One lecture. Quarto renders each to slides (`.html`) and a reading page (`.notes.html`). |
| `lectures/_template.qmd` | The pattern and rules for a lecture. `01-what-is-a-database.qmd` is the worked example. |
| `curriculum/objectives.yml` | The DataSys+ objectives, each item with a stable id. |
| `curriculum/outline.yml` | The 25 lectures: which objectives each teaches, reinforces, and previews. |
| `tools/check_outline.py` | Checks the outline against the objectives and writes `reports/coverage.md`. |
| `data/movies/` | The movie database used in the early lectures, and the scripts that build it. |
| `theme/sql/` | The SQL runner: a query box backed by PostgreSQL in the browser (PGlite, in `vendor/`). |
| `filters/`, `theme/` | Quarto filters and the slide and page styles. |
| `tests/` | Tests for the runner's logic and for the properties the lectures rely on in the data. |

## Working on it

```bash
quarto render                    # build the site into _site/ (Quarto 1.6)
```

```bash
python3 tools/check_outline.py   # coverage of the exam objectives
```

```bash
npm install && node --test tests/
```

A lecture appears on the home page as soon as its `.qmd` file exists. Pushing to `main`
publishes the site through GitHub Actions (`.github/workflows/publish.yml`).

## A SQL runner in a lecture

````markdown
::: {.sql db="movies"}
```sql
SELECT title, release_year FROM movies;
```
:::
````

Add a second block, ```` ```{.sql .solution} ````, to give the runner a Check button that
compares the student's result with the solution's.

## Questions on slides

A question with one right answer is answered once, by the first student to speak. So the
slides ask for code, for the student's own experience or argument, or for an answer from
numbers drawn for that student; multiple-choice questions are kept in the reading only.
Each lecture ends with a "Your own question" coding slide that gives every student a
different question and has a **New question** button.
`docs/questions.md` has the rule, how to write a discussion question, and the practice
problems.

## The practice console (linked from the home page; not yet used by a lecture)

Units 3 to 5 are about work that is mostly done by clicking in an admin console. `console/`
is a small one for the record store, built for those lectures:

- `console/index.html` is the whole console. On its own it is free play; with
  `?lab=<id>` it opens a lab. `console/demo.qmd` is a short deck that shows single
  panels on slides: `::: {.console panel="roles" role="alex"}`.
- The console is only the tool. A lab is a data file in `console/labs/`: setup SQL, and
  tasks whose checks are SQL queries. `console/labs/README.md` says how to add one.
- **Roles and privileges** is real. It runs on the same in-browser PostgreSQL as the SQL
  runner, with the shop's ordinary staff from `data/records/staff.sql`. Every click shows the SQL
  it ran.
- **Activity log** is real too: every statement run through the console, who ran it, and
  what happened.
- **Monitoring** is simulated: a made-up day, with alert rules and a disk forecast
  computed from it. The panel says so.
- **Simulate** starts events (a slow query, a password-guessing attack, an UPDATE with no
  WHERE) that show up in the other sections. The page has one clock, which moves only when
  someone moves it. Events are defined in `EVENTS` in the code; a simulated one changes
  the made-up measurements, a real one runs SQL as one of the shop's roles.
- The code is `theme/console/console.js`. Check it with `node --test tests/` and, after
  `quarto render`, `node tools/check_console.js` (which does the lab in a real browser).

## License

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Movie facts come from Wikidata
(CC0). This course is independent of CompTIA.

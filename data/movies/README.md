# The movie database

The example database for the querying lectures (1–6), and a source of examples after
that. Six tables, 83 movies (three older ones plus 2015–2025), 231 people.

```text
studios (studio_id, name, founded, headquarters)                              12 rows
movies  (movie_id, title, release_date, release_year, runtime_min, rating,
         budget_millions, gross_millions, studio_id → studios, sequel_to → movies)   83 rows
people  (person_id, name, birth_year, birth_country)                         231 rows
credits (movie_id → movies, person_id → people, job)                         330 rows
genres  (genre_id, name)                                                      13 rows
movie_genres (movie_id → movies, genre_id → genres)                          186 rows
```

- **studio**: the company that released the movie in U.S. theaters, or on its own
  streaming service.
- **money**: millions of U.S. dollars. `gross_millions` is the worldwide box office.
- **credits.job**: `'director'` or `'actor'`. Every director is listed; actors are two to
  six leads chosen for the course, not the full cast.
- **sequel_to**: the earlier movie this one directly continues, *when that movie is also
  in the table*. NULL does not mean "not a sequel": *Frozen II* and *Blade Runner 2049*
  are sequels whose first movie isn't here.

## What the data is built to show

`tests/movies.test.js` checks every line of this table, so a change to the movie list
can't quietly break a lecture.

| Lecture | Property | Where |
|---|---|---|
| 1 | A table small enough to read whole on a slide | `studios`: 12 rows, 4 columns |
| 1 | Text, whole numbers, decimals, and dates in one table | `movies` |
| 2 | A column with a few repeated values, for `DISTINCT` and `IN` | `rating`: G, PG, PG-13, R |
| 2 | Titles for `LIKE` | 8 start with "The ", 15 contain a colon, 5 contain a digit |
| 2 | Ties, so `ORDER BY` needs a second column | several movies share a runtime; *Barbie* and *Oppenheimer* share a release date |
| 2 | Arithmetic that means something | 6 movies took in less at the box office than they cost (all six went mainly to streaming) |
| 3 | NULLs with a real-world reason | 4 Netflix movies have no box office; 5 movies have no published budget |
| 3 | `COUNT(*)` ≠ `COUNT(column)`; `AVG` skips NULLs | `gross_millions`, `budget_millions` |
| 3 | Groups of very different sizes, including a group of one | by studio (23 down to 1); one G-rated movie |
| 4 | Two different movies with the same title, so a title can't be a key | *The Lion King* (1994, 2019), *Mean Girls* (2004, 2024) |
| 4 | One-to-many | a studio has many movies |
| 4 | A row with no match, for `LEFT JOIN` | Focus Features has no movies |
| 4 | Many-to-many through a third table | `credits`, `movie_genres` |
| 4 | One person, two jobs on one movie, so the key needs three columns | Bradley Cooper, *A Star Is Born*; John Krasinski, *A Quiet Place* |
| 4 | People who appear many times | four actors with 5 movies each; four directors with 3 or more |
| 5 | "Above average" has a real answer | 31 movies grossed more than the average |
| 5 | `UNION` / `INTERSECT` | 3 people both direct and act |
| 5 | `NOT IN` meets NULL | `sequel_to` is mostly NULL |
| 6 | Something to rank within | movies per studio, per year |
| 6 | A series to compare row with previous row; a self-join | 11 sequel pairs |

## Where the facts come from

`curated.yml` is the course's own list: which movies, each one's studio, lead actors,
genres, and sequel links. `fetch.py` looks every movie up in
[Wikidata](https://www.wikidata.org) (public domain, CC0) and saves what it finds in
`wikidata_cache.json`: release dates, runtimes, ratings, budgets, box office, directors,
and each person's birth year and country. `build.py` combines the two into `movies.sql`.

```bash
python data/movies/fetch.py     # only when the movie list changes; needs network access
python data/movies/build.py     # writes movies.sql and prints what needs checking
node --test tests/movies.test.js
```

**Not yet verified.** Wikidata's box office figures are missing or out of date for many
recent movies, and a few of its U.S. release dates are wrong. `curated.yml` has an
`overrides` section that fills those in **from memory, rounded**. `build.py` lists every
override it applies. Check them against a published source before a lecture or a quiz
question depends on an exact figure. Studio founding years and headquarters are also
from memory.

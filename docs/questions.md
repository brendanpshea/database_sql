# Questions: which kinds go on a slide

One test decides the form of every slide that asks students something:

**Does each student have their own answer to find?**

A question with one answer, shown once to a whole room, is used up by the first student
who says it. That is true in class and it is true online, where the first post answers it
for everyone after. So the lectures ask three kinds of question, and move the fourth kind
off the slides.

| Kind of slide | Passes? | What to do |
|---|---|---|
| **Coding** ("Your turn", with a runner and a Check button) | Yes | Keep. A shared problem is fine: each student still has to write the query and get it past Check. |
| **Bell ringer, Discuss** | Yes, if written to the rule below | Ask for the student's own experience, example, or argument. |
| **Exit ticket** | Yes: it is written alone and handed in | Keep. |
| **Predict, then run** | Yes, if the guess is made before anyone runs it | Keep the ones that set up a surprise. |
| **Your own question** (a runner with `vary`, near the end) | Yes: every student's question differs | One in each lecture, just before the exit ticket. **New question** draws another. |
| **Practice with your own numbers** (`::: {.practice}`) | Yes: every student's numbers differ | Use on occasion, where the numbers can vary and the answer can be computed. |
| **Multiple choice, or any other non-coding question with one right answer** | No | Mark the slide `{.reading-only}`. It leaves the slides and stays in the reading, where a student studying alone has no one to answer first. |

`tools/check_lecture.js` reports a multiple-choice list that is still on a slide.

## Writing a discussion question

- It has **no single right answer**, and it can't be met with "I agree with them". So not
  yes/no, and not "which of these three".
- It **starts from the student**: something that happened to them, an example of their own,
  or a position they have to argue for. An 18-year-old with no experience of databases
  must be able to say something true and their own.
- It then **widens** into the lecture's idea: what went wrong, who decides, what would have
  caught it, what is lost.
- About 40 words, so it fits the slide.

Instead of *"Should a phone number be an INTEGER or TEXT?"* (one answer), ask *"Some
'numbers' are never added up or averaged: a phone number, a ZIP code, a jersey number. Name
one from your own life. What should a database do with it that it shouldn't do with a
price?"*

When a question comes off the slides, make sure its best line of explanation still appears
on a slide: in a content slide, a "Your turn" answer, or a practice problem's mistake note.

## Practice with your own numbers

`::: {.practice problem="count-nulls"}` draws fresh numbers for each student, takes a typed
answer, and then shows the method. Problems live in `PROBLEMS` in
`theme/practice/practice.js`; the comment at the top of that file says how to add one, and
`tests/practice.test.js` checks every problem over 500 draws.

| Problem | Lecture | Asks |
|---|---|---|
| `count-nulls` | 3 | What `COUNT(*)`, `COUNT(column)`, or a count with `IS NULL` returns |
| `join-rows` | 4 | How many rows an inner join or a LEFT JOIN returns, in either direction |

Good candidates later in the course: downtime allowed by an availability target, data lost
between backups, how long a restore takes, when a disk fills at a given rate.

## "Your own question" slides

Near the end of each lecture, just before the exit ticket, one coding slide gives each
student a question of their own. It has its own title, **Your own question**, so it reads
differently from the shared "Your turn" slides. The box shows the question, and a **New
question** button draws another one of the same kind. A student keeps the same question if
the page is reloaded in the same tab.

````markdown
## Your own question {.check}

Everyone gets a different question. **New question** gives you another one of the same kind.

::: {.sql db="movies" vary="rating: PG|PG-13|R; year: 2016..2022; n: 5..9"}
```sql
SELECT COUNT(*) FROM movies;
```

```{.sql .solution task="How many **{rating}** movies were released in **{year}** or later?"}
SELECT COUNT(*) FROM movies
WHERE rating = '{rating}' AND release_year >= {year};
```

```{.sql .solution task="Show each release year that has **{n}** or more movies, and how many it has."}
SELECT release_year, COUNT(*) FROM movies
GROUP BY release_year HAVING COUNT(*) >= {n};
```
:::
````

- `vary` names the values that change: `a..b` is a range of whole numbers, `X|Y|Z` is a list.
- Each `.solution` block is one kind of question; its `task` is the wording. `{name}` in the
  task, the solution, the starting query and the setup is replaced by that student's value.
- The questions are every solution crossed with every value it uses. A solution that does
  not use a value is not repeated for it.
- The starting query is shared by all of them, so keep the kinds of question close enough
  that one starting query suits them.
- `tools/check_lecture.js` tries every version: the starting query must fail Check, the
  solution must pass and return at least one row, and no two versions may be the same.
  Avoid `LIMIT` where there may be ties, since two correct answers could then differ.

Lecture 4 is at the slide limit, so its slide replaced a shared exercise of the same kind
instead of being added.

## In the practice console

A lab's tasks are done by each student in their own database, so they pass. Where a lab
asks a question with one answer ("what is happening on this day?"), each student gets the
days in their own order.

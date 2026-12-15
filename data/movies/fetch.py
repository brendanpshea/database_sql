"""Fetch facts for the movies in curated.yml from Wikidata into wikidata_cache.json.

    python data/movies/fetch.py

Needs network access to query.wikidata.org. build.py reads only the cache, so the
database can be rebuilt offline. Wikidata's data is CC0 (public domain).
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path
import yaml

HERE = Path(__file__).parent
UA = "course-dataset-builder/0.1 (educational; python-urllib)"

def sparql(query):
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": query, "format": "json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90) as r:
                return json.load(r)["results"]["bindings"]
        except Exception as e:
            print("  retry:", e, file=sys.stderr); time.sleep(3 * (attempt + 1))
    raise SystemExit("Wikidata query failed")

def val(b, k): return b[k]["value"] if k in b else None
def qid(uri): return uri.rsplit("/", 1)[-1] if uri else None

def load_curated():
    data = yaml.safe_load((HERE / "curated.yml").read_text(encoding="utf-8"))
    movies = []
    for line in data["movies"]:
        title, year, studio, genres, cast, *rest = [p.strip() for p in line.split("|")]
        movies.append(dict(title=title, year=int(year), studio=studio, qid=rest[0] if rest else None,
                           genres=[g.strip() for g in genres.split(",")],
                           cast=[c.strip() for c in cast.split(",")]))
    return data, movies

def resolve(movies):
    """Find each movie's Wikidata item: English label, a release date in that year, and a director
    (which rules out books, albums and games; Q5398426 rules out television series)."""
    out = {}
    for i in range(0, len(movies), 20):
        chunk = movies[i:i + 20]
        # Wikidata keeps a label under "en", or under "mul" when it is the same in every language.
        labels = " ".join(json.dumps(m["title"], ensure_ascii=False) + lang for m in chunk for lang in ("@en", "@mul"))
        rows = sparql(f"""SELECT DISTINCT ?f (STR(?label) AS ?title) (YEAR(?d) AS ?y) WHERE {{
            VALUES ?label {{ {labels} }} ?f rdfs:label ?label; wdt:P577 ?d.
            FILTER EXISTS {{ ?f wdt:P57 ?anyDirector }} FILTER NOT EXISTS {{ ?f wdt:P31 wd:Q5398426 }} }}""")
        for m in chunk:
            hits = sorted({qid(val(r, "f")) for r in rows if val(r, "title") == m["title"]
                           and abs(int(val(r, "y")) - m["year"]) <= 0})
            if not hits:
                hits = sorted({qid(val(r, "f")) for r in rows if val(r, "title") == m["title"]
                               and abs(int(val(r, "y")) - m["year"]) <= 1})
            out[f'{m["title"]} ({m["year"]})'] = [m["qid"]] if m["qid"] else hits
    return out

def facts(qids):
    v = " ".join("wd:" + q for q in qids)
    res = {q: dict(dates=[], durations=[], box=[], cost=[], ratings=[], directors=[], cast=[], follows=[], distributors=[], label=None) for q in qids}
    def add(query, handler):
        for r in sparql(query): handler(res[qid(val(r, "f"))], r)
    add(f"""SELECT ?f ?fLabel WHERE {{ VALUES ?f {{ {v} }} SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}""",
        lambda d, r: d.__setitem__("label", val(r, "fLabel")))
    add(f"""SELECT ?f ?d ?place WHERE {{ VALUES ?f {{ {v} }} ?f p:P577 ?s. ?s ps:P577 ?d. OPTIONAL {{ ?s pq:P291 ?place }} }}""",
        lambda d, r: d["dates"].append([val(r, "d")[:10], qid(val(r, "place"))]))
    add(f"""SELECT ?f ?n ?unit WHERE {{ VALUES ?f {{ {v} }} ?f p:P2047/psv:P2047 [wikibase:quantityAmount ?n; wikibase:quantityUnit ?unit] }}""",
        lambda d, r: d["durations"].append([float(val(r, "n")), qid(val(r, "unit"))]))
    for prop, key in (("P2142", "box"), ("P2130", "cost")):
        add(f"""SELECT ?f ?n ?unit ?place ?rank WHERE {{ VALUES ?f {{ {v} }} ?f p:{prop} ?s. ?s psv:{prop} [wikibase:quantityAmount ?n; wikibase:quantityUnit ?unit]; wikibase:rank ?rank.
                OPTIONAL {{ ?s pq:P3005 ?place }} }}""",
            lambda d, r, key=key: d[key].append([float(val(r, "n")), qid(val(r, "unit")), qid(val(r, "place")), val(r, "rank").rsplit("#", 1)[-1]]))
    add(f"""SELECT ?f ?rLabel WHERE {{ VALUES ?f {{ {v} }} ?f wdt:P1657 ?r. SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}""",
        lambda d, r: d["ratings"].append(val(r, "rLabel")))
    add(f"""SELECT ?f ?dLabel WHERE {{ VALUES ?f {{ {v} }} ?f wdt:P750 ?d. SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}""",
        lambda d, r: d["distributors"].append(val(r, "dLabel")))
    add(f"""SELECT ?f ?p WHERE {{ VALUES ?f {{ {v} }} ?f wdt:P155 ?p }}""",
        lambda d, r: d["follows"].append(qid(val(r, "p"))))
    people = {}
    def person(d, r, key):
        p = qid(val(r, "p")); d[key].append(p)
        people[p] = dict(name=val(r, "pLabel"), born=(val(r, "born") or "")[:4] or None, country=val(r, "cLabel"))
    for prop, key in (("P57", "directors"), ("P161", "cast"), ("P725", "cast")):   # P725: voice actors
        add(f"""SELECT ?f ?p ?pLabel ?born ?cLabel WHERE {{
                {{ SELECT ?f ?p (MIN(?b) AS ?born) (SAMPLE(?c0) AS ?c) WHERE {{ VALUES ?f {{ {v} }} ?f wdt:{prop} ?p.
                   OPTIONAL {{ ?p wdt:P569 ?b }} OPTIONAL {{ ?p wdt:P19/wdt:P17 ?c0 }} }} GROUP BY ?f ?p }}
                SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}""",
            lambda d, r, key=key: person(d, r, key))
    return res, people

if __name__ == "__main__":
    _, movies = load_curated()
    resolved = resolve(movies)
    for k, hits in resolved.items():
        if len(hits) != 1: print("RESOLVE?", k, hits)
    qids = sorted({h for hits in resolved.values() for h in hits})
    res, people = {}, {}
    for i in range(0, len(qids), 30):
        r, p = facts(qids[i:i + 30]); res.update(r); people.update(p); print("fetched", min(i + 30, len(qids)), "/", len(qids))
    (HERE / "wikidata_cache.json").write_text(json.dumps(dict(resolved=resolved, films=res, people=people), ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")

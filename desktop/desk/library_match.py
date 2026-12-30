"""Finds library queries that fit the open database.

Each query is compiled with EXPLAIN, which makes SQLite check every table and column it names
without reading a row. That is stricter than comparing file names and works on renamed files."""
import re, sqlite3
from fnmatch import fnmatch

from .sqltool import _auth

KEYS = {"select", "distinct", "all", "where", "and", "or", "not", "on", "by", "then", "else", "when", "like", "in", "is", "between", "from", "join", "having", "glob", "case", "limit"}


def name_fits(target, name):
    name = name.lower()
    for path in target.split("\n"):
        last = path.strip().lower().replace("\\", "/").rsplit("/", 1)[-1]
        if len(re.sub(r"[*?\[\]]", "", last)) >= 4 and fnmatch(name, last):
            return True
    return False


def quoted_doubts(sql, known):
    """SQLite quietly treats "missing_column" as text. Such a query runs but its output is wrong."""
    out = []
    for m in re.finditer(r'"([^"\n]+)"', re.sub(r"'(?:[^']|'')*'|--[^\n]*", lambda x: " " * len(x.group()), sql)):
        before = sql[:m.start()].rstrip()
        word = re.search(r"(\w+)$", before)
        alias = before[-1:] in (")", "]", "'", '"') or (word and word.group(1).lower() not in KEYS)
        if not alias and m.group(1).lower() not in known and m.group(1) not in out:
            out.append(m.group(1))
    return out


def match(ev, queries, view="applied"):
    con, read = ev.con(view), set()

    def auth(action, a1, a2, db, trig):
        if action == sqlite3.SQLITE_READ and a1:
            read.add(a1.lower())
        return _auth(action, a1, a2, db, trig)
    schema = ev.schema(view)
    known = {t["name"].lower() for t in schema} | {c[0].lower() for t in schema for c in t["columns"]} | {"rowid", "oid", "_rowid_"}
    real = {t["name"].lower() for t in schema if not t["name"].startswith("sqlite_")}  # ignores a query's own WITH tables
    fits, misses, manual = [], [], []
    con.set_authorizer(auth)
    try:
        for q in queries:
            named = name_fits(q["target"] or "", ev.name)
            row = dict(id=q["id"], title=q["title"], origin=q["origin"], platform=q["platform"], named=named)
            if q["template"]:
                if named:
                    manual.append(row)
                continue
            read.clear()  # the id comment below stops SQLite reusing an identical query, which would skip auth()
            try:
                con.execute("explain /* %d */ " % q["id"] + q["body"].strip().rstrip(";")).fetchone()
            except (sqlite3.Error, sqlite3.Warning, ValueError) as e:
                if named:
                    (manual if "binding" in str(e) else misses).append(dict(row, why=str(e)))
                continue
            tables = sorted(read & real)
            if tables:
                fits.append(dict(row, tables=tables, doubts=quoted_doubts(q["body"], known | {a.lower() for a in re.findall(r'\bas\s+"([^"]+)"', q["body"], re.I)})))
    finally:
        con.set_authorizer(_auth)
    fits.sort(key=lambda r: (not r["named"], r["origin"] != "mine", bool(r["doubts"]), r["title"].lower()))
    return dict(fits=fits, misses=misses, manual=manual)

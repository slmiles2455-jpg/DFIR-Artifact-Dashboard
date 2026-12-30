"""Builds the artifact + SQL reference library from the open-source LEAPP parsers (MIT licence).
The parser files are only read as text and parsed into a syntax tree. They are never executed."""
import ast, gzip, io, json, re, sys, textwrap, zipfile
from pathlib import Path

REPOS = {"iLEAPP": "iOS", "ALEAPP": "Android"}
ZIP = "https://codeload.github.com/abrignoni/%s/zip/refs/heads/main"
BLOB = "https://github.com/abrignoni/%s/blob/main/scripts/artifacts/%s"
SELECT = re.compile(r"\s*(--[^\n]*\n\s*)*(select|with)\b", re.I)


def _lit(node):
    """Best-effort literal: skips values (such as lambdas) that aren't plain data."""
    try:
        return ast.literal_eval(node)
    except Exception:
        if isinstance(node, ast.Dict):
            return {k: _lit(v) for k, v in ((_lit(k), v) for k, v in zip(node.keys, node.values) if k) if isinstance(k, str)}
        return None


def _text(v):
    if isinstance(v, (list, tuple, set)):
        return "\n".join(str(x) for x in v if x)
    return str(v or "")


def _fstring(node):
    return "".join(v.value if isinstance(v, ast.Constant) else "{%s}" % ast.unparse(v.value) for v in node.values)


def parse_module(repo, fname, src):
    platform, url = REPOS[repo], BLOB % (repo, fname)
    tree, arts, queries = ast.parse(src), {}, []
    for n in tree.body:
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "").startswith("__artifacts"):
            d = _lit(n.value)
            for key, a in (d or {}).items():
                if isinstance(a, dict):
                    arts[key] = dict(platform=platform, name=_text(a.get("name")) or key, category=_text(a.get("category")),
                                     description=_text(a.get("description")), notes=_text(a.get("notes")),
                                     paths=_text(a.get("paths")), author=_text(a.get("author")), source_url=url)
                elif isinstance(a, (tuple, list)) and len(a) >= 2:
                    arts[key] = dict(platform=platform, name=key, category=_text(a[0]), description="", notes="",
                                     paths=_text(a[1]), author="", source_url=url)

    def walk(node, func):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and func is None:
            func = node.name
        sql, tpl = None, 0
        if isinstance(node, ast.JoinedStr):
            sql, tpl = _fstring(node), 1
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            sql = node.value
        if sql is not None:
            if SELECT.match(sql) and re.search(r"\bfrom\b", sql, re.I) and len(sql) > 40:
                queries.append((func, textwrap.dedent(sql).strip("\n").rstrip(), tpl))
            return
        for c in ast.iter_child_nodes(node):
            walk(c, func)
    walk(tree, None)

    out, seen, n = [], set(), {}
    for func, sql, tpl in queries:
        flat = re.sub(r"\s+", " ", sql)
        if flat in seen:
            continue
        seen.add(flat)
        a = arts.get(func) or (next(iter(arts.values())) if len(arts) == 1 else None)
        title = a["name"] if a else "%s: %s" % (fname[:-3], func or "query")
        n[title] = n.get(title, 0) + 1
        if n[title] > 1:
            title += " (%d)" % n[title]
        paths = a["paths"] if a else "\n".join(dict.fromkeys(p for x in arts.values() for p in x["paths"].split("\n") if p))
        out.append(dict(title=title, platform=platform, tags=(a["category"] if a else ""), target=paths[:600], body=sql,
                        origin=repo, source_url=url, template=tpl))
    return list(arts.values()), out


def build(files):
    """files: iterable of (repo, filename, source text)"""
    lib = {"artifacts": [], "queries": [], "skipped": 0}
    for repo, fname, src in files:
        try:
            a, q = parse_module(repo, fname, src)
        except (SyntaxError, ValueError, RecursionError):
            lib["skipped"] += 1
            continue
        lib["artifacts"] += a
        lib["queries"] += q
    return lib


def from_zip(repo, data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for n in sorted(z.namelist()):
            if "/scripts/artifacts/" in n and n.endswith(".py") and not n.endswith("__init__.py"):
                yield repo, n.rsplit("/", 1)[1], z.read(n).decode("utf8", "replace")


def install(store, lib):
    """Replace the LEAPP part of the library. The user's own queries are left alone."""
    with store.lock, store.con:
        c = store.con
        old = [r[0] for r in c.execute("select id from queries where origin in ('iLEAPP','ALEAPP')")]
        c.executemany("delete from fts where rowid=?", [(4 * 10 ** 9 + i,) for i in old])
        c.executemany("delete from fts where rowid=?", [(5 * 10 ** 9 + r[0],) for r in c.execute("select id from artifacts").fetchall()])
        c.execute("delete from queries where origin in ('iLEAPP','ALEAPP')")
        c.execute("delete from artifacts")
        for q in lib["queries"]:
            i = c.execute("insert into queries(title,platform,tags,target,body,origin,source_url,template) values(:title,:platform,:tags,:target,:body,:origin,:source_url,:template)", q).lastrowid
            c.execute("insert into fts(rowid,title,body,tags) values(?,?,?,?)", (4 * 10 ** 9 + i, q["title"], q["body"] + "\n" + q["target"], q["tags"] + " " + q["platform"]))
        for a in lib["artifacts"]:
            i = c.execute("insert into artifacts(platform,name,category,description,notes,paths,author,source_url) values(:platform,:name,:category,:description,:notes,:paths,:author,:source_url)", a).lastrowid
            c.execute("insert into fts(rowid,title,body,tags) values(?,?,?,?)", (5 * 10 ** 9 + i, a["name"], "\n".join((a["description"], a["paths"], a["notes"])), a["category"] + " " + a["platform"]))


def load_bundled(path):
    with gzip.open(path, "rt", encoding="utf8") as f:
        return json.load(f)


if __name__ == "__main__":  # python -m desk.leapp <folder holding iLEAPP and ALEAPP> <out.json.gz> <date>
    root = Path(sys.argv[1])
    lib = build((r, p.name, p.read_text("utf8", "replace")) for r in REPOS for p in sorted((root / r / "scripts/artifacts").glob("*.py")))
    lib["built"] = sys.argv[3]
    with gzip.open(sys.argv[2], "wt", encoding="utf8", compresslevel=9) as f:
        json.dump(lib, f, ensure_ascii=False)
    print({k: len(v) if isinstance(v, list) else v for k, v in lib.items()})

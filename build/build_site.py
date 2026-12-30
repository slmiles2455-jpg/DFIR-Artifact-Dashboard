"""Assembles the website into dist/.   python build/build_site.py [--leapp FOLDER | --offline]"""
import gzip, hashlib, json, os, shutil, sqlite3, sys, tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ.setdefault("FORENSICDESK_HOME", tempfile.mkdtemp())
sys.path.insert(0, str(ROOT / "desktop"))
from desk import feeds, leapp, seed  # noqa: E402

SPAN = 10 ** 15  # must match web/store.js
KIND = {"article": 1, "query": 4, "artifact": 5}


def library():
    if "--leapp" in sys.argv:
        root = Path(sys.argv[sys.argv.index("--leapp") + 1])
        files = [(r, p.name, p.read_text("utf8", "replace")) for r in leapp.REPOS for p in sorted((root / r / "scripts/artifacts").glob("*.py"))]
    elif "--offline" in sys.argv:
        files = []
    else:
        files = []
        try:
            for r in leapp.REPOS:
                files += list(leapp.from_zip(r, feeds.fetch(leapp.ZIP % r, timeout=180, limit=600 << 20)[0]))
        except feeds.FetchError as e:
            print("LEAPP download failed (%s), using the bundled copy" % e)
            files = []
    lib = leapp.build(files)
    if len(lib["queries"]) < 500:
        return leapp.load_bundled(ROOT / "desktop/data/library.json.gz")
    lib["built"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return lib


def content(path, lib):
    c = sqlite3.connect(path)
    c.executescript("""pragma page_size=4096;
      create table articles(id integer primary key, source text, url text, title text, published text, sort text, excerpt text);
      create index art_sort on articles(sort desc);
      create table sources(name text, url text, focus text, ok int, status text);
      create table lib_queries(id integer primary key, title text, tags text, platform text, target text, body text, notes text, origin text, source_url text, template int);
      create table artifacts(id integer primary key, platform text, name text, category text, description text, notes text, paths text, author text, source_url text);
      create virtual table fts using fts5(title, body, tags, tokenize="unicode61 remove_diacritics 2");""")
    put = lambda k, i, t, b, g="": c.execute("insert into fts(rowid,title,body,tags) values(?,?,?,?)", (KIND[k] * SPAN + i, t, b, g))
    arts = json.loads((ROOT / "data/articles.json").read_text("utf8"))["articles"]
    for i, a in enumerate(arts, 1):
        c.execute("insert into articles values(?,?,?,?,?,?,?)", (i, a["s"], a["u"], a["t"], a.get("d"), a.get("d") or "", a["x"]))
        put("article", i, a["t"], a["x"] + "\nMentions: " + ", ".join(a["k"]), a["s"])
    st = ROOT / "data/status.json"
    st = json.loads(st.read_text("utf8")) if st.exists() else {}
    for s in json.loads((ROOT / "config/sources.json").read_text("utf8")):
        x = st.get(s["name"], {"ok": None, "status": "not checked yet"})
        c.execute("insert into sources values(?,?,?,?,?)", (s["name"], s["url"], s.get("focus", ""), x["ok"], x["status"]))
    qs = [dict(title=t, tags=g, platform="SQLite", target="", body=b, notes=n, origin="starter", source_url="", template=0) for t, g, b, n in seed.QUERIES]
    for i, q in enumerate(qs + [dict(q, notes="") for q in lib["queries"]], 1):
        c.execute("insert into lib_queries values(?,:title,:tags,:platform,:target,:body,:notes,:origin,:source_url,:template)".replace("?", str(i)), q)
        put("query", i, q["title"], "\n".join((q["body"], q["target"], q["notes"])), q["tags"] + " " + q["platform"])
    for i, a in enumerate(lib["artifacts"], 1):
        c.execute("insert into artifacts values(%d,:platform,:name,:category,:description,:notes,:paths,:author,:source_url)" % i, a)
        put("artifact", i, a["name"], "\n".join((a["description"], a["paths"], a["notes"])), a["category"] + " " + a["platform"])
    c.execute("insert into fts(fts) values('optimize')")
    c.commit()
    c.execute("vacuum")
    c.close()
    return len(arts)


def main():
    dist = ROOT / "dist"
    shutil.rmtree(dist, ignore_errors=True)
    shutil.copytree(ROOT / "web", dist)
    for f in ("timestamps.js", "cards.js", "app.css"):
        shutil.copy(ROOT / "desktop/static" / f, dist / f)
    lib = library()
    tmp = Path(tempfile.mkdtemp()) / "c.db"
    n = content(tmp, lib)
    data = gzip.compress(tmp.read_bytes(), 9, mtime=0)
    (dist / "content.bin").write_bytes(data)
    links = [dict(category=c, title=t, url=u, about=a) for g in (seed.LINKS, seed.LINKS_2) for c, rows in g.items() for t, u, a in rows]
    (dist / "links.json").write_text(json.dumps(links, ensure_ascii=False), "utf8")
    h = hashlib.sha256()
    names = sorted(str(p.relative_to(dist)).replace(os.sep, "/") for p in dist.rglob("*") if p.is_file())
    for f in names:
        h.update((dist / f).read_bytes())
    build = h.hexdigest()[:12]
    info = dict(build=build, content=hashlib.sha256(data).hexdigest()[:12], made=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), library=lib["built"],
                queries=len(lib["queries"]) + len(seed.QUERIES), artifacts=len(lib["artifacts"]), articles=n, repo=os.environ.get("GITHUB_REPOSITORY", ""))
    (dist / "build.json").write_text(json.dumps(info), "utf8")
    sw = (dist / "sw.js").read_text("utf8")
    skip = ("sw.js", "content.bin")
    (dist / "sw.js").write_text(sw.replace("__BUILD__", build).replace("__CONTENT__", info["content"]).replace("[/*FILES*/]", json.dumps(["./"] + [f for f in names + ["build.json"] if f not in skip and "LICENSE" not in f and f != "index.html"])), "utf8")
    (dist / ".nojekyll").write_text("")
    print(json.dumps(info), "content.bin %.1f MB (%.1f MB unpacked)" % (len(data) / 1e6, tmp.stat().st_size / 1e6))


if __name__ == "__main__":
    main()

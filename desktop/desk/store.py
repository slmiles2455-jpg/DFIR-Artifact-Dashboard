"""Local storage: one SQLite file in the user's home folder, with full-text search."""
import json, os, sqlite3, threading, time
from pathlib import Path

_OLD = Path.home() / "ForensicDesk-Data"  # the app's earlier name. An existing folder keeps being used, so nothing is lost
HOME = Path(os.environ.get("FORENSICDESK_HOME") or (_OLD if _OLD.is_dir() else Path.home() / "DFIR-Dashboard-Data"))
KINDS = {"article": 1, "pin": 2, "note": 3, "query": 4, "artifact": 5, "link": 6, "document": 7, "report": 8}
KIND_NAMES = {v: k for k, v in KINDS.items()}
SPAN = 10 ** 9

SCHEMA = """
create table if not exists sources(id integer primary key, name text, url text unique, feeds text default '[]',
  pattern text default '', focus text default '', enabled int default 1, feed text default '', platform text default '',
  status text default 'never checked', ok int default 0, checked real, archived real);
create table if not exists articles(id integer primary key, source_id int, url text unique, title text, author text,
  published text, sort real, content text, is_read int default 0, full int default 0);
create index if not exists art_sort on articles(sort desc);
create table if not exists pins(id integer primary key, url text, title text, tags text default '', body text default '', created real, updated real);
create table if not exists notes(id integer primary key, title text, tags text default '', body text default '', created real, updated real);
create table if not exists queries(id integer primary key, title text, tags text default '', platform text default '', target text default '',
  body text, notes text default '', origin text default 'mine', source_url text default '', template int default 0, created real, updated real);
create table if not exists artifacts(id integer primary key, platform text, name text, category text, description text, notes text,
  paths text, author text, source_url text);
create table if not exists links(id integer primary key, category text, title text, url text, about text default '', status text default '');
create table if not exists docs(name text primary key, stamp text, status text);
create table if not exists docpages(id integer primary key, name text, page int);
create table if not exists reports(id integer primary key, title text, data text, created real, updated real);
create table if not exists meta(k text primary key, v text);
create virtual table if not exists fts using fts5(title, body, tags, tokenize="unicode61 remove_diacritics 2");
"""


def now():
    return time.time()


class Store:
    def __init__(self, path=None):
        HOME.mkdir(parents=True, exist_ok=True)
        self.path = str(path or HOME / "forensicdesk.db")
        self.lock = threading.RLock()
        self.con = sqlite3.connect(self.path, check_same_thread=False)
        self.con.row_factory = sqlite3.Row
        self.con.execute("pragma journal_mode=wal")
        self.con.executescript(SCHEMA)
        self.con.commit()

    def all(self, sql, *a):
        with self.lock:
            return [dict(r) for r in self.con.execute(sql, a)]

    def one(self, sql, *a):
        with self.lock:
            r = self.con.execute(sql, a).fetchone()
            return dict(r) if r else None

    def run(self, sql, *a):
        with self.lock, self.con:
            return self.con.execute(sql, a).lastrowid

    def meta(self, k, v=None):
        if v is None:
            r = self.one("select v from meta where k=?", k)
            return json.loads(r["v"]) if r else None
        self.run("insert or replace into meta values(?,?)", k, json.dumps(v))

    # ---- search index
    def index(self, kind, id_, title, body, tags=""):
        rid = KINDS[kind] * SPAN + id_
        with self.lock, self.con:
            self.con.execute("delete from fts where rowid=?", (rid,))
            self.con.execute("insert into fts(rowid,title,body,tags) values(?,?,?,?)", (rid, title or "", body or "", tags or ""))

    def unindex(self, kind, id_):
        self.run("delete from fts where rowid=?", KINDS[kind] * SPAN + id_)

    @staticmethod
    def match(text):
        """Turn what a person types into a safe FTS query. "quoted phrases" stay together,
        photos.sqlite is matched as a phrase, and the last word matches as a prefix."""
        parts, buf, quoted = [], "", False
        for ch in text + " ":
            if ch == '"':
                if buf.strip():
                    parts.append(buf.strip())
                buf, quoted = "", not quoted
            elif ch.isspace() and not quoted:
                if buf.strip():
                    parts.append(buf.strip())
                buf = ""
            else:
                buf += ch
        if buf.strip():
            parts.append(buf.strip())
        parts = [p for p in parts if any(c.isalnum() for c in p)]
        if not parts:
            return None
        out = ['"%s"' % p for p in parts]
        if not text.rstrip().endswith('"') and not text.endswith(" "):
            out[-1] += "*"
        return " ".join(out)

    def search(self, text, kinds=None, limit=60, offset=0):
        m = self.match(text)
        if not m:
            return {"counts": {}, "rows": []}
        with self.lock:
            counts = {KIND_NAMES[r[0]]: r[1] for r in self.con.execute(
                "select rowid/%d k, count(*) from fts where fts match ? group by k" % SPAN, (m,))}
            use = [KINDS[k] for k in (kinds or KINDS) if k in KINDS]
            where = " or ".join("rowid between %d and %d" % (k * SPAN, (k + 1) * SPAN - 1) for k in use)
            hits = self.con.execute(
                "select rowid, title, snippet(fts,1,char(1),char(2),' … ',28) s, bm25(fts,8,1,4) r from fts "
                "where fts match ? and (%s) order by rowid/1000000000 in (4,5,6), r limit ? offset ?" % where, (m, limit, offset)).fetchall()
        rows = []
        for h in hits:
            kind, id_ = KIND_NAMES[h["rowid"] // SPAN], h["rowid"] % SPAN
            rows.append({"kind": kind, "id": id_, "title": h["title"], "snippet": h["s"], **self.context(kind, id_)})
        return {"counts": counts, "rows": rows}

    def context(self, kind, id_):
        if kind == "article":
            return self.one("select a.url, a.published, s.name source from articles a left join sources s on s.id=a.source_id where a.id=?", id_) or {}
        if kind == "pin":
            return self.one("select url, tags from pins where id=?", id_) or {}
        if kind == "query":
            return self.one("select platform source, target, origin from queries where id=?", id_) or {}
        if kind == "artifact":
            return self.one("select platform||' / '||category source, source_url url from artifacts where id=?", id_) or {}
        if kind == "document":
            r = self.one("select name, page from docpages where id=?", id_) or {"name": "", "page": 1}
            return {"title": r["name"].rsplit(".", 1)[0], "file": r["name"], "page": r["page"], "source": "page %d" % r["page"]}
        if kind == "report":
            return {}
        if kind == "link":
            return self.one("select url, category source from links where id=?", id_) or {}
        return self.one("select tags from notes where id=?", id_) or {}

"""Read-only SQLite workbench.

The evidence file is never opened by SQLite. It is hashed, copied to a private temp folder,
and every query runs on the copy with writes blocked. Two copies are kept when a -wal or
-journal file sits beside the database: one with it applied and one without."""
import csv, hashlib, io, os, re, shutil, sqlite3, struct, tempfile, time
from collections import Counter
from pathlib import Path

PRAGMAS = {"table_info", "table_xinfo", "table_list", "index_list", "index_info", "index_xinfo", "foreign_key_list", "database_list",
           "page_count", "page_size", "freelist_count", "user_version", "application_id", "schema_version", "encoding", "journal_mode",
           "auto_vacuum", "quick_check", "integrity_check", "compile_options", "collation_list", "function_list"}
NO_ARG = {"user_version", "application_id", "schema_version", "encoding", "journal_mode", "auto_vacuum", "page_size"}
ROW_LIMIT = 1000


class ToolError(Exception):
    pass


def hash_file(path):
    hs = [hashlib.md5(), hashlib.sha1(), hashlib.sha256()]
    with open(path, "rb") as f:
        while b := f.read(4 << 20):
            for h in hs:
                h.update(b)
    return dict(zip(("md5", "sha1", "sha256"), (h.hexdigest() for h in hs)))


def _auth(action, a1, a2, db, trig):
    ok = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_RECURSIVE}
    if action in ok:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_FUNCTION:
        return sqlite3.SQLITE_DENY if (a2 or "").lower() == "load_extension" else sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_PRAGMA:
        n = (a1 or "").lower()
        return sqlite3.SQLITE_OK if n in PRAGMAS and not (n in NO_ARG and a2) else sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_DENY


def _text(b):
    try:
        return b.decode("utf8")
    except UnicodeDecodeError:
        return b  # keep the raw bytes: shown as a BLOB instead of being silently altered


def q(name):
    return '"' + name.replace('"', '""') + '"'


def cell(v):
    """Typed cells. Integers travel as text because JavaScript rounds above 2^53."""
    if v is None:
        return ["null", ""]
    if isinstance(v, int):
        return ["int", str(v)]
    if isinstance(v, float):
        return ["real", repr(v)]
    if isinstance(v, bytes):
        return ["blob", v[:48].hex(), len(v)]
    return ["text", v if len(v) <= 4000 else v[:4000] + "…", len(v)]


class Evidence:
    def __init__(self, path):
        p = Path(path.strip().strip('"')).expanduser()
        if not p.is_file():
            raise ToolError("No file at that path.")
        with open(p, "rb") as f:
            head = f.read(100)
        if head[:16] != b"SQLite format 3\x00":
            raise ToolError("That file does not start with the SQLite header. It may be encrypted, empty or another format.")
        self.path, self.name, self.header = p, p.name, head
        self.tmp = Path(tempfile.mkdtemp(prefix="forensicdesk-"))
        try:
            self._load(p)
        except Exception:
            self.close()
            raise
        self.last = None

    def _load(self, p):
        self.size, self.hashes = p.stat().st_size, hash_file(p)
        self.side = {}
        (self.tmp / "main").mkdir()
        shutil.copyfile(p, self.tmp / "main" / "copy.db")
        if hash_file(self.tmp / "main" / "copy.db")["sha256"] != self.hashes["sha256"]:
            raise ToolError("The working copy did not match the original. Is something still writing to the file?")
        for ext in ("-wal", "-journal"):
            s = Path(str(p) + ext)
            if s.is_file() and s.stat().st_size:
                self.side[ext] = {"size": s.stat().st_size, "sha256": hash_file(s)["sha256"]}
        self.cons = {"main": self._open(self.tmp / "main" / "copy.db", True)}
        if self.side:
            (self.tmp / "applied").mkdir()
            shutil.copyfile(p, self.tmp / "applied" / "copy.db")
            for ext in self.side:
                shutil.copyfile(str(p) + ext, self.tmp / "applied" / ("copy.db" + ext))
            self.cons["applied"] = self._open(self.tmp / "applied" / "copy.db", False)

    def _open(self, path, immutable):
        c = sqlite3.connect(path.as_uri() + ("?mode=ro&immutable=1" if immutable else "?mode=rw"), uri=True, check_same_thread=False)
        c.text_factory = _text
        c.execute("select count(*) from sqlite_master").fetchone()  # applies the WAL/journal on the copy
        c.execute("pragma query_only=on")
        c.execute("pragma trusted_schema=off")
        c.set_authorizer(_auth)
        return c

    @property
    def views(self):
        return list(self.cons)

    def con(self, view):
        return self.cons.get(view) or self.cons.get("applied") or self.cons["main"]

    def info(self):
        h = self.header
        be = lambda o, n=4: int.from_bytes(h[o:o + n], "big")
        ps = be(16, 2)
        return dict(name=self.name, path=str(self.path), size=self.size, hashes=self.hashes, side=self.side, views=self.views,
                    header={"Page size": 65536 if ps == 1 else ps, "Journal mode in header": "WAL" if h[18] == 2 else "rollback",
                            "Pages in header": be(28), "Freelist pages": be(36), "Auto-vacuum": "on" if be(52) else "off",
                            "Text encoding": {1: "UTF-8", 2: "UTF-16le", 3: "UTF-16be"}.get(be(56), str(be(56))),
                            "User version": struct.unpack(">i", h[60:64])[0], "Written by SQLite version": self._ver(be(96))},
                    schema=self.schema())

    @staticmethod
    def _ver(n):
        return "%d.%d.%d" % (n // 1000000, n // 1000 % 1000, n % 1000) if n else "not recorded"

    def schema(self, view="applied"):
        c, out = self.con(view), []
        for typ, name, sql in c.execute("select type,name,sql from sqlite_master where type in('table','view') order by type,name").fetchall():
            d = dict(type=typ, name=name, sql=sql, columns=[])
            try:
                d["columns"] = [[r[1], r[2]] for r in c.execute("pragma table_info(%s)" % q(name))]
            except sqlite3.Error as e:
                d["error"] = str(e)
            out.append(d)
        return out

    def _exec(self, view, sql, limit, seconds=60):
        c, end = self.con(view), time.time() + seconds
        c.set_progress_handler(lambda: time.time() > end, 20000)
        try:
            cur = c.execute(sql)
            cols = [d[0] for d in cur.description or []]
            rows = cur.fetchmany(limit) if limit else cur.fetchall()
            more = bool(limit) and len(rows) == limit and cur.fetchone() is not None
            return cols, rows, more
        except sqlite3.OperationalError as e:
            if "interrupted" in str(e):
                raise ToolError("Stopped after %d seconds. Try adding a WHERE or LIMIT." % seconds)
            raise ToolError(str(e))
        except sqlite3.DatabaseError as e:
            m = str(e)
            raise ToolError("Blocked: this workbench only runs read-only statements." if "not authorized" in m or "prohibited" in m else m)
        except (sqlite3.Warning, sqlite3.Error, ValueError) as e:
            raise ToolError(str(e))
        finally:
            c.set_progress_handler(None, 0)

    def run(self, sql, view="applied"):
        t = time.time()
        cols, rows, more = self._exec(view, sql, ROW_LIMIT)
        self.last = rows
        return dict(columns=cols, rows=[[cell(v) for v in r] for r in rows], more=more, ms=round((time.time() - t) * 1000),
                    view=view if view in self.cons else "main")

    def value(self, r, c):
        v = self.last[r][c]
        return v if isinstance(v, bytes) else str(v).encode("utf8")

    def compare(self, sql):
        if "applied" not in self.cons:
            raise ToolError("There is no -wal or -journal file beside this database, so there is nothing to compare.")
        cols, a, _ = self._exec("applied", sql, 0)
        cols2, m, _ = self._exec("main", sql, 0)
        ca, cm = Counter(a), Counter(m)
        fmt = lambda c: [[cell(v) for v in r] for r in list(c.elements())[:300]]
        only_a, only_m = ca - cm, cm - ca
        return dict(columns=cols, applied=len(a), main=len(m), only_applied=fmt(only_a), only_main=fmt(only_m),
                    n_applied=sum(only_a.values()), n_main=sum(only_m.values()))

    def export(self, sql, view):
        cols, rows, _ = self._exec(view, sql, 0, 300)
        f = io.StringIO()
        w = csv.writer(f)
        w.writerow(cols)
        for r in rows:
            w.writerow(["" if v is None else v.hex() if isinstance(v, bytes) else v for v in r])
        return f.getvalue()

    def gaps(self, table, view="applied"):
        """Missing rowids. A gap fits a deletion but has other causes, so it is a lead and not proof."""
        c = self.con(view)
        try:
            n, lo, hi = c.execute("select count(*),min(rowid),max(rowid) from %s" % q(table)).fetchone()
            rows = c.execute("select prev+1, r-1, r-prev-1 from (select rowid r, lag(rowid) over (order by rowid) prev from %s) "
                             "where r-prev>1 order by 1 limit 500" % q(table)).fetchall()
            missing = c.execute("select coalesce(sum(r-prev-1),0) from (select rowid r, lag(rowid) over (order by rowid) prev from %s) where r-prev>1" % q(table)).fetchone()[0]
        except sqlite3.Error as e:
            raise ToolError("Can't check this table: %s" % e)
        seq = None
        try:
            r = c.execute("select seq from sqlite_sequence where name=?", (table,)).fetchone()
            seq = r and r[0]
        except sqlite3.Error:
            pass
        return dict(table=table, count=n, min=lo, max=hi, sequence=seq, missing=missing, gaps=rows,
                    after_last=(seq - (hi or 0)) if isinstance(seq, int) and seq > (hi or 0) else 0)

    def verify(self):
        """Re-hash the original to show that it is unchanged."""
        try:
            h = hash_file(self.path)
            side = {e: hash_file(str(self.path) + e)["sha256"] for e in self.side}
        except OSError as e:
            raise ToolError("The original can't be read any more: %s" % e)
        return dict(same=h == self.hashes and side == {e: s["sha256"] for e, s in self.side.items()}, hashes=h)

    def close(self):
        for c in getattr(self, "cons", {}).values():
            c.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

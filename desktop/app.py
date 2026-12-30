#!/usr/bin/env python3
"""DFIR Artifact Dashboard, desktop version: a local desk for digital forensics. Start with:  python app.py
Needs Python 3.9+ and nothing else. Listens on 127.0.0.1 only."""
import atexit, base64, json, os, secrets, shutil, subprocess, sys, threading, time, traceback, urllib.request, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

from desk import decoders, documents, feeds, leapp, library_match, report, seed, sqltool, store as st

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("FORENSICDESK_PORT", "8765"))
TOKEN = secrets.token_urlsafe(24)
TYPES = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml"}
API, SESS, SQL_LOCK = {}, {}, threading.RLock()
Bad = sqltool.ToolError
S = R = DOCS = None


def api(f):
    API[f.__name__] = f
    return f


def web(url):
    url = (url or "").strip()
    if url and not url.lower().startswith(("http://", "https://")):
        if ":" in url.split("/")[0]:
            raise Bad("Only http and https links can be saved.")
        url = "https://" + url
    return url


# ---------- setup
def setup():
    global S, R, DOCS
    S = st.Store()
    R = feeds.Reader(S)
    DOCS = documents.Indexer(S, shelf)
    if not S.meta("seeded"):
        for name, url, fs, pat, focus in seed.SOURCES:
            S.run("insert or ignore into sources(name,url,feeds,pattern,focus) values(?,?,?,?,?)", name, url, json.dumps(fs), pat, focus)
        for cat, rows in seed.LINKS.items():
            for t, u, about in rows:
                save_link(category=cat, title=t, url=u, about=about)
        for t, tags, body, notes in seed.QUERIES:
            save_query(title=t, tags=tags, body=body, notes=notes, platform="SQLite", origin="starter")
        S.meta("seeded", 1)
        S.meta("changed", 0)
    if not S.meta("links_2"):
        for cat, rows in seed.LINKS_2.items():
            for t, u, about in rows:
                if not S.one("select 1 from links where url=?", u):
                    save_link(category=cat, title=t, url=u, about=about)
        S.meta("links_2", 1)
    if not S.meta("library"):
        lib = leapp.load_bundled(ROOT / "data" / "library.json.gz")
        leapp.install(S, lib)
        S.meta("library", {"built": lib["built"], "queries": len(lib["queries"]), "artifacts": len(lib["artifacts"])})


# ---------- home, search, articles
@api
def home():
    return dict(articles=S.all("select a.id,a.title,a.url,a.published,a.is_read,s.name source from articles a join sources s on s.id=a.source_id order by a.sort desc limit 12"),
                pins=S.all("select id,title,url,tags from pins order by created desc limit 8"),
                notes=S.all("select id,title,updated from notes order by updated desc limit 6"),
                queries=S.all("select id,title,platform from queries where origin='mine' order by updated desc limit 6"),
                counts={t: S.one("select count(*) n from " + t)["n"] for t in ("articles", "pins", "notes", "queries", "artifacts", "sources")},
                last_refresh=S.meta("last_refresh"), backed=S.meta("backed") or 0, changed=S.meta("changed") or 0, library=S.meta("library"), data=str(st.HOME))


@api
def search(text, kinds=None, limit=60, offset=0):
    return S.search(text, kinds, min(int(limit), 200), int(offset))


@api
def articles(source=None, unread=False, offset=0):
    w, a = ["1=1"], []
    if source:
        w.append("a.source_id=?"); a.append(source)
    if unread:
        w.append("a.is_read=0")
    return S.all("select a.id,a.title,a.url,a.author,a.published,a.is_read,substr(a.content,1,260) excerpt,s.name source from articles a "
                 "join sources s on s.id=a.source_id where %s order by a.sort desc, a.id desc limit 60 offset ?" % " and ".join(w), *a, int(offset))


@api
def mark_read(id=None, source=None):
    if id:
        S.run("update articles set is_read=1 where id=?", id)
    elif source:
        S.run("update articles set is_read=1 where source_id=?", source)
    else:
        S.run("update articles set is_read=1")


@api
def sources():
    return S.all("select s.*, (select count(*) from articles a where a.source_id=s.id) n from sources s order by name collate nocase")


@api
def save_source(name, url, focus="", id=None, enabled=1):
    url = web(url)
    if not name.strip() or not url:
        raise Bad("A source needs a name and an address.")
    if id:
        S.run("update sources set name=?,url=?,focus=?,enabled=? where id=?", name.strip(), url, focus, int(enabled), id)
        return id
    if S.one("select 1 from sources where url=?", url):
        raise Bad("That address is already in your sources.")
    return S.run("insert into sources(name,url,focus) values(?,?,?)", name.strip(), url, focus)


@api
def delete_source(id):
    for a in S.all("select id from articles where source_id=?", id):
        S.unindex("article", a["id"])
    S.run("delete from articles where source_id=?", id)
    S.run("delete from sources where id=?", id)


@api
def refresh(mode="refresh", ids=None):
    if not R.start("archive" if mode == "archive" else "refresh", ids):
        raise Bad("A download is already running.")


@api
def stop_job():
    R.stop.set()


@api
def job():
    return dict(R.job)


# ---------- pins, notes, queries, links
def touched():
    """Remembers when something first changed after the last backup."""
    if not S.meta("changed"):
        S.meta("changed", time.time())


def _save(table, kind, id, fields, body):
    fields["updated"] = time.time()
    if id:
        S.run("update %s set %s where id=?" % (table, ",".join(k + "=?" for k in fields)), *fields.values(), id)
    else:
        fields["created"] = fields["updated"]
        id = S.run("insert into %s(%s) values(%s)" % (table, ",".join(fields), ",".join("?" * len(fields))), *fields.values())
    S.index(kind, id, fields["title"], body, fields.get("tags", ""))
    touched()
    return id


@api
def pins():
    return S.all("select * from pins order by created desc")


@api
def save_pin(title="", url="", tags="", body="", id=None):
    url = web(url)
    if not title.strip() and not url:
        raise Bad("Add a title or a link first.")
    return _save("pins", "pin", id, dict(title=title.strip() or url, url=url, tags=tags.strip(), body=body), body + "\n" + url)


@api
def notes():
    return S.all("select * from notes order by updated desc")


@api
def save_note(title="", tags="", body="", id=None):
    return _save("notes", "note", id, dict(title=title.strip() or "Untitled note", tags=tags.strip(), body=body), body)


@api
def queries(text="", origin="", platform="", offset=0):
    w, a = ["1=1"], []
    if origin:
        w.append("origin=?"); a.append(origin)
    if platform:
        w.append("platform=?"); a.append(platform)
    m = S.match(text) if text.strip() else None
    if m:
        w.append("id in (select rowid-4000000000 from fts where fts match ? and rowid between 4000000000 and 4999999999)"); a.append(m)
    n = S.one("select count(*) n from queries where " + " and ".join(w), *a)["n"]
    order = "case origin when 'mine' then 0 when 'starter' then 1 else 2 end, title collate nocase"
    return dict(total=n, rows=S.all("select id,title,tags,platform,target,origin,template from queries where %s order by %s limit 100 offset ?" % (" and ".join(w), order), *a, int(offset)))


@api
def query(id):
    return S.one("select * from queries where id=?", id)


@api
def save_query(title, body, tags="", platform="", target="", notes="", origin="mine", id=None):
    if not title.strip() or not body.strip():
        raise Bad("A query needs a name and some SQL.")
    if id and S.one("select origin from queries where id=?", id)["origin"] != "mine":
        id = None  # library queries stay as published: an edit becomes your own copy
    return _save("queries", "query", id, dict(title=title.strip(), body=body, tags=tags, platform=platform, target=target, notes=notes,
                                               origin="starter" if origin == "starter" else "mine"), "\n".join((body, target, notes)))


@api
def links():
    return S.all("select * from links order by id")


@api
def save_link(category, title, url, about="", id=None):
    url = web(url)
    if not title.strip() or not url:
        raise Bad("A link needs a name and an address.")
    v = (category.strip() or "Other", title.strip(), url, about.strip())
    if id:
        S.run("update links set category=?,title=?,url=?,about=?,status='' where id=?", *v, id)
    else:
        id = S.run("insert into links(category,title,url,about) values(?,?,?,?)", *v)
    S.index("link", id, title, about + "\n" + url, category)
    return id


@api
def check_links():
    R.check_links()
    return links()


@api
def delete(kind, id):
    table = {"pin": "pins", "note": "notes", "query": "queries", "link": "links", "report": "reports"}.get(kind)
    if not table:
        raise Bad("That can't be deleted.")
    if kind == "query" and (S.one("select origin from queries where id=?", id) or {}).get("origin") in leapp.REPOS:
        raise Bad("Library queries are managed by the library update.")
    S.run("delete from %s where id=?" % table, id)
    S.unindex(kind, id)


# ---------- document shelf: posters and guides kept for offline use
DOC_TYPES = (".pdf", ".png", ".jpg", ".jpeg")


def shelf():
    d = st.HOME / "Documents"
    d.mkdir(parents=True, exist_ok=True)
    return d


def shelf_file(name):
    p = shelf() / name
    if Path(name).name != name or "\\" in name or p.suffix.lower() not in DOC_TYPES or not p.is_file():
        raise Bad("That document is no longer on the shelf.")
    return p


@api
def docs():
    DOCS.start()
    status = {r["name"]: r["status"] for r in S.all("select name,status from docs")}
    return dict(folder=str(shelf()), files=[dict(name=p.name, size=p.stat().st_size, status=status.get(p.name, "reading for search" if p.suffix.lower() == ".pdf" else "image, not searchable")) for p in sorted(shelf().iterdir(), key=lambda p: p.name.lower())
                                            if p.is_file() and p.suffix.lower() in DOC_TYPES])


def shelve(name, data):
    p = shelf() / name
    if p.exists():
        raise Bad("%s is already on the shelf." % name)
    p.write_bytes(data)
    DOCS.start()
    return name


@api
def doc_add(path):
    p = Path(path.strip().strip('"')).expanduser()
    if not p.is_file() or p.suffix.lower() not in DOC_TYPES:
        raise Bad("Choose a PDF, PNG or JPG file.")
    return shelve(p.name, p.read_bytes())


@api
def doc_save_link(id):
    link = S.one("select title,url from links where id=?", id)
    try:
        data, _, _ = feeds.fetch(link["url"], timeout=90, limit=200 * 1024 * 1024)
    except feeds.FetchError as e:
        raise Bad("Could not download it (%s). Open the link and use Add a file instead." % e)
    if not data.startswith(b"%PDF-"):
        raise Bad("The site sent a web page, not a PDF. Open the link and use Add a file instead.")
    return shelve("".join(c if c.isalnum() or c in " -_." else "_" for c in link["title"])[:120].strip(" .") + ".pdf", data)


@api
def doc_delete(name):
    shelf_file(name).unlink()
    DOCS.sync()


# ---------- artifact library
@api
def artifacts(text="", platform="", offset=0):
    w, a = ["1=1"], []
    if platform:
        w.append("platform=?"); a.append(platform)
    m = S.match(text) if text.strip() else None
    if m:
        w.append("id in (select rowid-5000000000 from fts where fts match ? and rowid between 5000000000 and 5999999999)"); a.append(m)
    n = S.one("select count(*) n from artifacts where " + " and ".join(w), *a)["n"]
    return dict(total=n, rows=S.all("select * from artifacts where %s order by category collate nocase, name collate nocase limit 60 offset ?" % " and ".join(w), *a, int(offset)))


@api
def artifact(id):
    a = S.one("select * from artifacts where id=?", id)
    a["queries"] = S.all("select id,title from queries where source_url=? order by title", a["source_url"])
    return a


@api
def update_library():
    files = []
    for repo in leapp.REPOS:
        try:
            data, _, _ = feeds.fetch(leapp.ZIP % repo, timeout=180, limit=600 * 1024 * 1024)
        except feeds.FetchError as e:
            raise Bad("Could not download %s: %s" % (repo, e))
        files += list(leapp.from_zip(repo, data))
    lib = leapp.build(files)
    if len(lib["queries"]) < 500:
        raise Bad("The download looked incomplete, so your current library was kept.")
    leapp.install(S, lib)
    v = {"built": time.strftime("%Y-%m-%d"), "queries": len(lib["queries"]), "artifacts": len(lib["artifacts"])}
    S.meta("library", v)
    return v


# ---------- SQL workbench
def sess(sid):
    if sid not in SESS:
        raise Bad("That database is no longer open. Open it again.")
    return SESS[sid]


@api
def pick_file():
    if sys.platform == "darwin":  # the Mac's own dialog
        p = subprocess.run(["osascript", "-e", "activate", "-e", 'POSIX path of (choose file with prompt "Choose a file")'], capture_output=True, timeout=600)
        if p.returncode and b"-128" not in p.stderr:  # -128 means Cancel
            raise Bad("The file picker isn't available here. Paste the full path instead.")
        return p.stdout.decode("utf8").rstrip("\n")
    code = ("import tkinter as t,tkinter.filedialog as f,sys;r=t.Tk();r.withdraw();r.attributes('-topmost',True);"
            "sys.stdout.buffer.write((f.askopenfilename() or '').encode('utf8'))")
    try:
        p = subprocess.run([sys.executable, "-c", code], capture_output=True, timeout=600)
    except subprocess.TimeoutExpired:
        return ""
    if p.returncode:
        raise Bad("The file picker isn't available here. Paste the full path instead.")
    return p.stdout.decode("utf8")


@api
def db_open(path):
    with SQL_LOCK:
        e = sqltool.Evidence(path)
        for k in list(SESS):
            SESS.pop(k).close()
        sid = secrets.token_hex(6)
        SESS[sid] = e
        return dict(sid=sid, **e.info())


@api
def db_run(sid, sql, view="applied"):
    with SQL_LOCK:
        return sess(sid).run(sql, view)


@api
def db_compare(sid, sql):
    with SQL_LOCK:
        return sess(sid).compare(sql)


@api
def db_gaps(sid, table, view="applied"):
    with SQL_LOCK:
        return sess(sid).gaps(table, view)


@api
def db_export(sid, sql, view="applied"):
    with SQL_LOCK:
        return sess(sid).export(sql, view)


@api
def db_match(sid, view="applied"):
    with SQL_LOCK:
        return library_match.match(sess(sid), S.all("select id,title,origin,platform,target,body,template from queries"), view)


# ---------- validation reports
@api
def report_create(sid, sql, view="applied"):
    with SQL_LOCK:
        facts = report.capture(sess(sid), sql, view)
    return _save_report(None, "Validation of " + facts["file"], dict(facts=facts, text={}))


def _save_report(id, title, d):
    now, body = time.time(), json.dumps(d, ensure_ascii=False)
    if id:
        S.run("update reports set title=?,data=?,updated=? where id=?", title, body, now, id)
    else:
        id = S.run("insert into reports(title,data,created,updated) values(?,?,?,?)", title, body, now, now)
    S.index("report", id, title, "\n".join([*map(str, d["text"].values()), d["facts"]["file"], d["facts"]["sql"]]))
    touched()
    return id


@api
def reports():
    return S.all("select id,title,created,updated from reports order by updated desc")


@api
def report_get(id):
    r = S.one("select * from reports where id=?", id)
    if not r:
        raise Bad("That report no longer exists.")
    return dict(r, data=json.loads(r["data"]), fields=report.FIELDS)


@api
def report_save(id, title, text):
    d = report_get(id)["data"]  # the captured facts are kept exactly as they were
    d["text"] = {k: str(text.get(k) or "") for k, _ in report.FIELDS}
    return _save_report(id, title.strip() or "Validation report", d)


@api
def report_html(id):
    r = report_get(id)
    return report.render(r["title"], r["data"])


@api
def db_verify(sid):
    with SQL_LOCK:
        return sess(sid).verify()


@api
def db_cell(sid, row, col):
    with SQL_LOCK:
        b = sess(sid).value(int(row), int(col))
    return dict(hex=b[:200000].hex(), decoded=decoders.decode(b))


# ---------- toolbox
@api
def decode_text(text, mode="auto"):
    try:
        b, how = decoders.to_bytes(text, mode)
    except ValueError as e:
        raise Bad(str(e))
    return dict(how=how, decoded=decoders.decode(b))


@api
def decode_file(path):
    p = Path(path.strip().strip('"')).expanduser()
    if not p.is_file():
        raise Bad("No file at that path.")
    if p.stat().st_size > 64 << 20:
        raise Bad("That file is over 64 MB. This decoder is for plists, protobufs and other small files.")
    return dict(how="file", decoded=decoders.decode(p.read_bytes()))


@api
def hash_path(path):
    p = Path(path.strip().strip('"')).expanduser()
    if not p.is_file():
        raise Bad("No file at that path.")
    with open(p, "rb") as f:
        head = f.read(64)
    return dict(name=p.name, size=p.stat().st_size, type=decoders.identify(head), **sqltool.hash_file(p))


# ---------- backup
@api
def backup():
    return dict(app="DFIR Artifact Dashboard", version=1, made=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), pins=pins(), notes=notes(), links=links(),
                queries=S.all("select * from queries where origin='mine'"),
                reports=S.all("select title,data from reports"),
                sources=S.all("select name,url,feeds,pattern,focus,enabled from sources"))


@api
def backed_up():
    S.meta("backed", time.time())
    S.meta("changed", 0)


@api
def restore(data):
    """Adds what is missing. Never overwrites or deletes."""
    if not isinstance(data, dict) or data.get("app") not in ("ForensicDesk", "DFIR Artifact Dashboard"):
        raise Bad("That isn't a backup from this app.")
    n = 0
    for table, key, save, cols in (("pins", ("title", "url", "body"), save_pin, ("title", "url", "tags", "body")),
                                   ("notes", ("title", "body"), save_note, ("title", "tags", "body")),
                                   ("queries", ("title", "body"), save_query, ("title", "body", "tags", "platform", "target", "notes")),
                                   ("links", ("category", "url"), save_link, ("category", "title", "url", "about"))):
        for row in data.get(table, []):
            if not S.one("select 1 from %s where %s" % (table, " and ".join(k + "=?" for k in key)), *[row.get(k, "") for k in key]):
                save(**{c: str(row.get(c) or "") for c in cols}); n += 1
    have = [(r["title"], json.loads(r["data"])) for r in S.all("select title,data from reports")]
    for r in data.get("reports", []):
        d = json.loads(r["data"])  # compared by meaning: the web version writes the same report with different spacing
        if (r["title"], d) not in have:
            _save_report(None, r["title"], d); n += 1
    for r in data.get("sources", []):
        if not S.one("select 1 from sources where url=?", r["url"]):
            S.run("insert into sources(name,url,feeds,pattern,focus,enabled) values(?,?,?,?,?,?)", r["name"], web(r["url"]), r.get("feeds") or "[]", r.get("pattern") or "", r.get("focus") or "", int(r.get("enabled", 1))); n += 1
    return n


# ---------- web server, this computer only
class Handler(BaseHTTPRequestHandler):
    server_version, sys_version, protocol_version = "DFIR-Dashboard", "", "HTTP/1.1"

    def log_message(self, *a):
        pass

    def local(self):  # stops other websites from reaching the app through the browser
        return self.headers.get("Host") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def send(self, code, body, ctype):
        self.send_response(code)
        text = ctype.startswith(("text/", "application/json", "image/svg"))
        for k, v in {"Content-Type": ctype + ("; charset=utf-8" if text else ""), "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Frame-Options": "DENY",
                     "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}.items():
            if ctype == "application/pdf" and k == "Content-Security-Policy":
                continue  # it stops the browser's own PDF viewer
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.local():
            return self.send(403, b"Forbidden", "text/plain")
        if path == "/ping":
            return self.send(200, b"dfir-dashboard", "text/plain")
        if path.startswith(("/doc/", "/report/")):
            if self.headers.get("Sec-Fetch-Site", "none") not in ("none", "same-origin"):
                return self.send(403, b"Forbidden", "text/plain")
            try:
                if path.startswith("/doc/"):
                    p = shelf_file(unquote(path[5:]))
                    return self.send(200, p.read_bytes(), {".pdf": "application/pdf", ".png": "image/png"}.get(p.suffix.lower(), "image/jpeg"))
                r = report_get(int(path[8:]))
                return self.send(200, report.render(r["title"], r["data"], True).encode("utf8", "replace"), "text/html")
            except (Bad, ValueError, OSError):
                return self.send(404, b"Not found", "text/plain")
        f = (ROOT / "static" / (path.lstrip("/") or "index.html")).resolve()
        if f.parent != ROOT / "static" or not f.is_file() or f.suffix not in TYPES:
            return self.send(404, b"Not found", "text/plain")
        body = f.read_bytes()
        if f.name == "index.html":
            body = body.replace(b"__TOKEN__", TOKEN.encode())
        self.send(200, body, TYPES[f.suffix])

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not self.local() or n > 200 << 20 or not secrets.compare_digest(self.headers.get("X-Token", ""), TOKEN):
            self.close_connection = True
            return self.send(403, b'{"error":"This page is out of date. Reload it."}', "application/json")
        code = 200
        try:
            args = json.loads(self.rfile.read(n) or b"{}")
            f = API.get(self.path[5:]) if self.path.startswith("/api/") else None
            if not f:
                raise Bad("Unknown action.")
            out = {"ok": f(**args)}
        except (Bad, OSError) as e:
            code, out = 400, {"error": str(e)}
        except Exception as e:
            traceback.print_exc()
            code, out = 500, {"error": "Something went wrong: %s" % e}
        self.send(code, json.dumps(out, ensure_ascii=False).encode("utf8", "replace"), "application/json")


def show(url):
    """Open as its own window through Edge or Chrome, or as a normal browser tab."""
    names = ["msedge", "google-chrome", "chrome", "chromium", "microsoft-edge"]
    spots = [os.path.join(os.environ.get(v, ""), p) for v in ("ProgramFiles(x86)", "ProgramFiles", "LocalAppData") if os.environ.get(v)
             for p in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")]
    if sys.platform == "darwin":
        for base in ("/Applications", str(Path.home() / "Applications")):
            spots += [base + "/Google Chrome.app/Contents/MacOS/Google Chrome", base + "/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    exe = next((p for p in spots if os.path.isfile(p)), None) or next(filter(None, map(shutil.which, names)), None)
    if exe:
        try:
            subprocess.Popen([exe, "--app=" + url, "--window-size=1440,920"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except OSError:
            pass
    webbrowser.open(url)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"  # on Windows this would let two copies share the port


def main():
    url = "http://127.0.0.1:%d/" % PORT
    try:
        srv = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url + "ping", timeout=3) as r:
                running = r.read(100)
        except OSError:
            running = b""
        if running == b"forensicdesk":
            sys.exit("The older ForensicDesk is still running. Close its window first, then start this again.")
        if running == b"dfir-dashboard":
            print("Already running. Opening its window.")
            return show(url)
        sys.exit("Port %d is in use by another program. Set FORENSICDESK_PORT to a free port and try again." % PORT)
    print("Starting DFIR Artifact Dashboard (the first start takes a few seconds)...")
    setup()
    for old in Path(sqltool.tempfile.gettempdir()).glob("forensicdesk-*"):  # working copies left by a closed window
        shutil.rmtree(old, ignore_errors=True)
    DOCS.start()
    atexit.register(lambda: [e.close() for e in SESS.values()])
    print("Running at %s\nYour data: %s\nKeep this window open. Close it, or press Ctrl+C, to quit." % (url, st.HOME))
    if "--no-window" not in sys.argv:
        show(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")


if __name__ == "__main__":
    main()

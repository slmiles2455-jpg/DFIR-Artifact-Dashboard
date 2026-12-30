"""Run from the desktop folder:  python -m unittest discover tests"""
import base64, gzip, hashlib, json, os, plistlib, shutil, sqlite3, struct, sys, tempfile, threading, time, unittest, uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
TMP = tempfile.mkdtemp(); os.environ["FORENSICDESK_HOME"] = TMP
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app
from desk import documents, library_match, report
from desk import decoders as D, feeds, leapp, seed, sqltool

HITS = []


class Blog(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        HITS.append(self.path); base = "http://127.0.0.1:%d" % self.server.server_port; p = self.path; out = None
        def rss(gen, rng):
            return "<?xml version='1.0'?><rss version='2.0' xmlns:content='http://purl.org/rss/1.0/modules/content/'><channel><title>B</title><generator>%s</generator>%s</channel></rss>" % (gen, "".join(
                "<item><title>Post %d &amp;amp; more</title><link>%s/p/%d</link><pubDate>Mon, %02d Jan 2024 10:00:00 +0200</pubDate><content:encoded><![CDATA[<p>Body %d about Photos.sqlite ZASSET</p><script>alert(1)</script>]]></content:encoded></item>" % (i, base, i, i + 1, i) for i in rng))
        if p == "/wp/feed/": out = rss("https://wordpress.org/?v=6", range(1, 6))
        elif p.startswith("/wp/feed/?paged="):
            n = int(p.split("=")[1]); out = rss("https://wordpress.org/?v=6", range(n * 5 - 4, n * 5 + 1)) if n <= 3 else None
        elif p == "/bl/feed":
            out = "<feed xmlns='http://www.w3.org/2005/Atom'><generator uri='http://www.blogger.com'>Blogger</generator><entry><title>Atom one</title><published>2023-05-01T00:00:00Z</published><link rel='replies' href='%s/no'/><link rel='alternate' href='%s/a/1'/><content type='html'>&lt;b&gt;knowledgeC&lt;/b&gt; text</content><author><name>Al</name></author></entry></feed>" % (base, base)
        elif p == "/auto": out = "<html><head><link rel='alternate' type='application/rss+xml' href='/wp/feed/'></head></html>"
        elif p == "/list": out = "<a href='/list/f/one'>First artifact post</a><a href='/list/f/secret'>Hidden one post</a><a href='/about'>About</a>"
        elif p.startswith("/list/f/"): out = "<html><head><title>x</title></head><nav>menu</nav><h1>First</h1><p>March 5, 2025</p><p>Biome tile cache</p></html>"
        elif p == "/dbl": out = "<span class='subHeader'>Real title here</span><br><em>2nd July 2024</em><a href='xyz'>Click here to read full article</a><a href='/about'>About</a>"
        elif p == "/xyz": out = "<div>Real title here</div>Posted: 2nd July 2024<p>battery temperature</p>"
        elif p == "/gd/f.rss": out = "<rss version='2.0'><channel><item><title>GD</title><link>%s/gd/1</link><description>Short excerpt</description></item><item><title>JS only</title><link>%s/gd/2</link><description>Another teaser</description></item></channel></rss>" % (base, base)
        elif p == "/gd/1": out = "<script>window._BLOG_DATA=" + json.dumps({"post": {"fullContent": json.dumps({"blocks": [{"text": "Short excerpt"}, {"text": "and the full wombat text"}]})}}) + ";</script><p>cookies</p>"
        elif p == "/gd/2": out = "<p>This website uses cookies. We use cookies to analyze website traffic.</p>"
        elif p == "/g.pdf": out = "%PDF-1.7 test"
        elif p == "/robots.txt": out = "User-agent: *\nDisallow: /list/f/secret\n"
        self.send_response(200 if out else 404); self.end_headers(); self.wfile.write((out or "").encode())


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not app.S:
            app.setup(); app.S.run("delete from sources")
            cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), Blog); threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
            Base.url = "http://127.0.0.1:%d" % cls.srv.server_port


class Feeds(Base):
    def src(self, path, feeds_=(), pat=""):
        i = app.S.run("insert into sources(name,url,feeds,pattern) values(?,?,?,?)", path, self.url + path, json.dumps([self.url + f for f in feeds_]), pat)
        return app.S.one("select * from sources where id=?", i)
    def titles(self, s): return [r["title"] for r in app.S.all("select title from articles where source_id=? order by title", s["id"])]

    def test_wordpress_archive_and_search(self):
        s = self.src("/wp", ["/wp/feed/"]); app.R.archive_one(s, delay=0)
        rows = app.S.all("select * from articles where source_id=?", s["id"]); self.assertEqual(len(rows), 15)
        self.assertNotIn("alert", rows[0]["content"]); self.assertIn("Post 1 & more", self.titles(s))
        self.assertEqual(rows[0]["published"], "2024-01-02T08:00:00+00:00")
        self.assertEqual(app.search("photos.sqlite", ["article"])["counts"]["article"], 15)
        app.R.archive_one(s, delay=0); self.assertEqual(len(self.titles(s)), 15)  # no duplicates
    def test_blogger(self):
        s = self.src("/bl", ["/bl/feed"]); app.R.refresh_one(s); r = app.S.one("select * from articles where source_id=?", s["id"])
        self.assertTrue(r["url"].endswith("/a/1")); self.assertEqual((r["author"], r["content"]), ("Al", "knowledgeC text"))
    def test_autodiscovery(self):
        self.assertTrue(app.R.locate(self.src("/auto"))[0].endswith("/wp/feed/"))
    def test_site_without_feed_respects_robots(self):
        s = self.src("/list", [], r"/list/f/[^?#]+$"); app.R.refresh_one(s)
        self.assertEqual(self.titles(s), ["First artifact post"]); self.assertNotIn("/list/f/secret", HITS)
        r = app.S.one("select * from articles where source_id=?", s["id"]); self.assertTrue(r["published"].startswith("2025-03-05")); self.assertNotIn("menu", r["content"])
    def test_read_more_links(self):
        s = self.src("/dbl", [], "text:read full article"); app.R.refresh_one(s); r = app.S.all("select * from articles where source_id=?", s["id"])
        self.assertEqual([(x["title"], x["published"][:10]) for x in r], [("Real title here", "2024-07-02")])
    def test_excerpts_are_filled_but_not_with_cookie_banners(self):
        s = self.src("/gd", ["/gd/f.rss"]); app.R.archive_one(s, delay=0); r = {x["title"]: x["content"] for x in app.S.all("select * from articles where source_id=?", s["id"])}
        self.assertIn("wombat", r["GD"]); self.assertEqual(r["JS only"], "Another teaser")
    def test_wordpress_without_generator(self):
        self.assertEqual(feeds.parse_feed(b"<rss><channel><site xmlns='com-wordpress:feed-additions:1'>1</site><item><link>https://a.b/c</link></item></channel></rss>")[0], "wordpress")
    def test_failure_is_reported(self):
        s = self.src("/gone"); app.R.refresh_one(s); self.assertEqual(app.S.one("select ok from sources where id=?", s["id"])["ok"], 0)


class Library(Base):
    def test_search_syntax_never_errors(self):
        for t in ('"', "a AND", "NEAR(", "*", "photos.sqlite", '"x y" z', "col:val", "'--", "é"): app.search(t)
    def test_library(self):
        c = app.home()["counts"]; self.assertGreater(c["queries"], 2000); self.assertGreater(c["artifacts"], 3000)
        self.assertTrue(app.queries("ZASSET", platform="iOS")["total"])
    def test_seed_queries_run(self):
        c = sqlite3.connect(":memory:"); c.execute("create table t(a integer primary key autoincrement, some_date)")
        for t, _, sql, _n in seed.QUERIES: c.execute(sql).fetchall()
        r = c.execute(seed.QUERIES[0][2]).fetchone(); self.assertEqual(r[0], "2001-01-01 00:00:00"); self.assertEqual(r[2], "2023-11-14 22:13:20")
    def test_edit_library_makes_copy(self):
        q = app.queries("", "iLEAPP")["rows"][0]; n = app.save_query(id=q["id"], title="mine", body="select 1 from x"); self.assertNotEqual(n, q["id"])
        leapp.install(app.S, leapp.load_bundled(app.ROOT / "data/library.json.gz")); self.assertEqual(app.query(n)["title"], "mine")
    def test_feed_ignores_attached_pictures(self):
        x = b'''<rss xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/"><channel><item><title>Real title</title><link>https://e.com/1</link>
<content:encoded>&lt;p&gt;Real text&lt;/p&gt;</content:encoded><media:title>pic</media:title><media:content url="https://e.com/a.jpg"><media:title>author name</media:title></media:content></item></channel></rss>'''
        self.assertEqual([(i["title"], i["content"]) for i in app.feeds.parse_feed(x)[1]], [("Real title", "Real text")])

    def test_backup_roundtrip(self):
        app.save_pin(title="P", url="example.com/x"); app.save_note(title="N", body="B"); b = json.loads(json.dumps(app.backup()))
        self.assertEqual(app.restore(b), 0); app.delete("pin", app.pins()[0]["id"]); self.assertEqual(app.restore(b), 1)
    def test_bad_links_refused(self):
        with self.assertRaises(app.Bad): app.save_pin(title="x", url="javascript:alert(1)")


class Shelf(Base):
    def test_shelf(self):
        n = app.doc_save_link(app.save_link("x", "A: guide/1", self.url + "/g.pdf")); self.assertEqual(n, "A_ guide_1.pdf")
        self.assertEqual([f["name"] for f in app.docs()["files"]], [n])
        for f in (lambda: app.doc_save_link(app.save_link("x", "y", self.url + "/auto")), lambda: app.shelf_file("../forensicdesk.db"), lambda: app.doc_delete("..\\x.pdf"), lambda: app.doc_add(__file__)):
            with self.assertRaises(app.Bad): f()
        app.doc_delete(n); self.assertEqual(app.docs()["files"], [])
    def test_pdf_pages_searchable(self):
        objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>"] + [b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents %d 0 R/Resources<</Font<</F 7 0 R>>>>>>" % n for n in (5, 6)]
        for t in (b"cover page", b"quokka imaging steps"):
            c = b"BT /F 12 Tf 20 200 Td (" + t + b") Tj ET"; objs.append(b"<</Length %d>>stream\n%s\nendstream" % (len(c), c))
        objs.append(b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"); out, off = b"%PDF-1.4\n", []
        for i, o in enumerate(objs, 1): off.append(len(out)); out += b"%d 0 obj%s endobj\n" % (i, o)
        x = len(out); out += b"xref\n0 8\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in off) + b"trailer<</Size 8/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % x
        (app.shelf() / "Mac guide.pdf").write_bytes(out); (app.shelf() / "broken.pdf").write_bytes(b"%PDF-junk"); app.DOCS.sync()
        r = app.search("quokka")["rows"]; self.assertEqual([(x["kind"], x["title"], x["page"]) for x in r], [("document", "Mac guide", 2)])
        self.assertEqual(len(app.search("mac guide", ["document"])["rows"]), 1)
        st = {f["name"]: f["status"] for f in app.docs()["files"]}; self.assertEqual(st["Mac guide.pdf"], "2 pages searchable"); self.assertIn("could not", st["broken.pdf"])
        app.doc_delete("Mac guide.pdf"); app.doc_delete("broken.pdf"); self.assertEqual(app.search("quokka")["rows"], [])
        self.assertEqual(documents.tidy("S e c t i o n  0 2\nI am a normal line"), "Section 0 2\nI am a normal line")
    def test_new_links_added_once(self):
        n = len(app.links()); app.S.run("delete from meta where k='links_2'"); app.setup(); self.assertEqual(len(app.links()), n)


class Sql(Base):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp()); live = self.d / "live.db"; c = sqlite3.connect(live)
        c.executescript("pragma journal_mode=wal; pragma wal_autocheckpoint=0; create table m(id integer primary key autoincrement, t, b); insert into m(t,b) values('one',x'62'),('two',null),('three',9007199254740993);"); c.commit()
        c.execute("pragma wal_checkpoint(truncate)"); c.execute("delete from m where id=2"); c.execute("insert into m(t) values('four')"); c.execute("insert into m(t) values('five')"); c.execute("delete from m where id=5"); c.commit()
        for e in ("", "-wal"): shutil.copy(str(live) + e, str(self.d / "ev.db") + e)
        c.close(); self.before = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in self.d.glob("ev*")}; self.e = sqltool.Evidence(str(self.d / "ev.db"))
    def tearDown(self):
        t = self.e.tmp; self.e.close(); self.assertFalse(t.exists())
        self.assertEqual(self.before, {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in self.d.glob("ev*")})  # evidence untouched, no new files
    def test_wal(self):
        r = self.e.compare("select id,t from m"); self.assertEqual((r["applied"], r["main"]), (3, 3)); self.assertEqual(r["only_main"][0][1][1], "two"); self.assertEqual(r["only_applied"][0][1][1], "four")
    def test_types(self):
        r = self.e.run("select b from m order by id", "main")["rows"]; self.assertEqual(r[0][0], ["blob", "62", 1]); self.assertEqual(r[1][0][0], "null"); self.assertEqual(r[2][0], ["int", "9007199254740993"])
    def test_writes_blocked(self):
        for s in ("delete from m", "create table x(a)", "attach '/tmp/zz.db' as z", "pragma user_version=5", "pragma query_only=off", "vacuum into '/tmp/zz2.db'", "select load_extension('x')", "pragma wal_checkpoint"):
            for v in ("applied", "main"):
                with self.assertRaises(app.Bad, msg=s): self.e.run(s, v)
    def test_reads_allowed(self):
        for s in ("pragma table_info(m)", "pragma quick_check", "with recursive n(i) as (select 1 union all select i+1 from n where i<5) select * from n", "select * from pragma_table_info('m')"): self.assertTrue(self.e.run(s)["rows"])
    def test_gaps(self):
        g = self.e.gaps("m"); self.assertEqual((g["count"], g["missing"], g["sequence"], g["after_last"]), (3, 1, 5, 1))
    def test_library_match(self):
        Q = lambda i, body, target="*/ev.db*", tpl=0: dict(id=i, title=str(i), origin="x", platform="", target=target, body=body, template=tpl)
        m = library_match.match(self.e, [Q(1, "select t from m;"), Q(2, "select nope from m"), Q(3, "select t from m", "*/other.db"), Q(4, "select x from gone", "*/other.db"), Q(5, "select {a} from m", tpl=1), Q(6, "select * from sqlite_master"),
                                        Q(7, 'select "missing", t "Nice name", id as "Other" from m where "t" = 1'), Q(8, "select t from m where id=?"), Q(9, "delete from m"), Q(10, "with z(a) as (values(1)) select a from z")])
        self.assertEqual([x["id"] for x in m["fits"]], [1, 7, 3]); self.assertEqual(m["fits"][1]["doubts"], ["missing"]); self.assertEqual([x["id"] for x in m["misses"]], [2, 9]); self.assertIn("no such column", m["misses"][0]["why"]); self.assertEqual([x["id"] for x in m["manual"]], [5, 8])
        with self.assertRaises(app.Bad): self.e.run("delete from m")  # guard is back in place
    def test_report(self):
        app.SESS["s"] = self.e; sql = "select id, t, b, '<script>x</script>' as h from m"
        try:
            i = app.report_create("s", sql); r = app.report_get(i); f = r["data"]["facts"]
            self.assertEqual((f["total"], f["unchanged"], f["wal"]["n_main"]), (3, True, 1)); self.assertEqual(f["csv_sha256"], hashlib.sha256(("\ufeff" + app.db_export("s", sql)).encode()).hexdigest())
            app.report_save(i, "My <b>report", {"conclusion": "numbat & co", "facts": "ignored"}); h = app.report_html(i)
            self.assertEqual(app.report_get(i)["data"]["facts"], f); self.assertNotIn("<script", h); self.assertNotIn("<b>report", h); self.assertIn("numbat &amp; co", h); self.assertIn("Not recorded", h); self.assertIn(self.e.hashes["sha256"], h)
            self.assertEqual(app.search("numbat")["rows"][0]["kind"], "report"); b = app.backup(); self.assertEqual(app.restore(b), 0); web = [dict(r, data=json.dumps(json.loads(r["data"]), separators=(",", ":"))) for r in b["reports"]]; self.assertEqual(app.restore(dict(b, reports=web)), 0); app.delete("report", i); self.assertEqual(app.restore(b), 1)
            w = self.d / "ev.db-wal"; keep = w.read_bytes(); w.write_bytes(keep + b"x"); self.assertFalse(self.e.verify()["same"]); w.write_bytes(keep)
        finally: del app.SESS["s"]
    def test_not_sqlite(self):
        p = self.d / "x.db"; p.write_bytes(b"nope" * 50)
        with self.assertRaises(app.Bad): sqltool.Evidence(str(p))


class Decode(unittest.TestCase):
    def test_protobuf(self):
        b = bytes.fromhex("089601") + b"\x12\x07testing" + b"\x1a\x03\x08\x96\x01" + b"\x21" + struct.pack("<d", 1.5); r = D.protobuf(b)
        self.assertEqual([x["value"] for x in r[:2]], ["150", "testing"]); self.assertEqual(r[2]["value"][0]["value"], "150"); self.assertEqual(r[3]["float"], "1.5")
    def test_keyed_archive(self):
        U = plistlib.UID; p = {"$archiver": "NSKeyedArchiver", "$version": 100000, "$top": {"root": U(1)}, "$objects": ["$null", {"$class": U(5), "NS.keys": [U(2)], "NS.objects": [U(3)]}, "when", {"$class": U(4), "NS.time": 0.0}, {"$classname": "NSDate"}, {"$classname": "NSDictionary"}]}
        r = D.decode(plistlib.dumps(p, fmt=plistlib.FMT_BINARY)); t = next(x for x in r if "unpacked" in x["name"])["tree"]; self.assertTrue(t["root"]["when"].startswith("2001-01-01T00:00:00"))
    def test_gzip_and_input(self):
        b, how = D.to_bytes(base64.b64encode(gzip.compress(b"hello there")).decode()); self.assertEqual(how, "base64"); self.assertTrue(any("inner" in x for x in D.decode(b)))
        self.assertEqual(D.to_bytes("0x62 6C")[0], b"bl"); self.assertEqual(D.to_bytes("X'626C'")[0], b"bl")
    def test_garbage(self):
        import random; random.seed(1)
        for n in range(400): json.dumps(D.decode(random.choice([b"", b"bplist00", b"\x1f\x8b", b"\x78\x9c"]) + random.randbytes(n % 90)))


if __name__ == "__main__":
    unittest.main()

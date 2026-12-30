"""Finds, reads and archives blog posts. Downloads only from the sources listed in the app."""
import html, json, os, re, ssl, threading, time, zlib
import urllib.error, urllib.request, urllib.robotparser
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

UA = "ForensicDesk/1.0 (personal feed reader)"
MAX = 20 * 1024 * 1024
A = "{http://www.w3.org/2005/Atom}"


class FetchError(Exception):
    pass


def _tls():
    """Normal certificate checks. Python from python.org on a Mac can start with no trusted
    certificates at all, so in that case use the list that macOS itself keeps."""
    c = ssl.create_default_context()
    c.set_alpn_protocols(["http/1.1"])  # what urllib sends by default. Some sites refuse clients without it
    if not c.cert_store_stats()["x509_ca"] and not os.environ.get("SSL_CERT_FILE") and os.path.isfile("/etc/ssl/cert.pem"):
        c.load_verify_locations("/etc/ssl/cert.pem")
    return c


TLS = _tls()


def fetch(url, timeout=25, limit=MAX):
    if urlsplit(url).scheme not in ("http", "https"):
        raise FetchError("only http and https addresses are supported")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "gzip, deflate"})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=TLS) as r:
            data, enc, final = r.read(limit + 1), (r.headers.get("Content-Encoding") or "").lower(), r.geturl()
            charset = r.headers.get_content_charset()
    except urllib.error.HTTPError as e:
        raise FetchError("HTTP %d" % e.code)
    except Exception as e:
        raise FetchError(str(getattr(e, "reason", e)) or type(e).__name__)
    if len(data) > limit:
        raise FetchError("page is too large")
    if enc in ("gzip", "deflate"):
        d = zlib.decompressobj(47 if enc == "gzip" else (15 if data[:1] == b"\x78" else -15))
        data = d.decompress(data, limit)
    return data, final, charset


class _Page(HTMLParser):
    """Pulls readable text, links and dates out of a page. No markup survives."""
    SKIP = {"script", "style", "noscript", "svg", "nav", "header", "footer", "form", "template"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "pre", "section", "article", "blockquote"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text, self.links, self.feeds, self.meta = [], [], [], {}
        self.title = self.h1 = self.time = ""
        self.skip, self.cur, self.a = 0, "", None
        self.near, self.near_tag = "", None  # latest heading, for sites whose links only say "read more"

    def handle_starttag(self, t, attrs):
        a = {k: v or "" for k, v in attrs}
        if t in self.SKIP:
            self.skip += 1
        if t in self.BLOCK:
            self.text.append("\n")
        if t in ("title", "h1"):
            self.cur = t
        if t in ("h1", "h2", "h3", "h4") or (t in ("span", "div", "p") and re.search(r"header|title", a.get("class", ""), re.I)):
            self.near, self.near_tag = "", t
        if t == "a":
            self.a = [a.get("href", ""), a.get("title", "") or a.get("aria-label", ""), self.near.strip()]
            self.links.append(self.a)
        if t == "link" and "alternate" in a.get("rel", "") and re.search("rss|atom", a.get("type", "")):
            self.feeds.append(a.get("href", ""))
        if t == "meta":
            self.meta[(a.get("property") or a.get("name") or a.get("itemprop") or "").lower()] = a.get("content", "")
        if t == "time" and not self.time:
            self.time = a.get("datetime", "")

    def handle_endtag(self, t):
        if t in self.SKIP and self.skip:
            self.skip -= 1
        if t == self.cur:
            self.cur = ""
        if t == self.near_tag:
            self.near_tag = None
        if t == "a":
            self.a = None

    def handle_data(self, d):
        if self.cur == "title":
            self.title += d
        elif self.cur == "h1":
            self.h1 += d
        if self.near_tag:
            self.near += d
        if self.a is not None and d.strip():
            self.a[1] = (self.a[1] + " " + d.strip()).strip()
        if not self.skip and self.cur != "title":
            self.text.append(d)


def read_html(s):
    p = _Page()
    try:
        p.feed(s)
        p.close()
    except Exception:
        pass
    p.plain = re.sub(r"\n\s*\n+", "\n", re.sub(r"[ \t\xa0]+", " ", "".join(p.text))).strip()
    return p


def strip_html(s):
    return read_html(s or "").plain


def parse_date(s):
    s = re.sub(r"\b(\d{1,2})(st|nd|rd|th)\b", r"\1", (s or "").strip())
    if not s:
        return None
    d = None
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        try:
            d = parsedate_to_datetime(s)
        except Exception:
            for f in ("%B %d, %Y", "%b %d, %Y", "%d %B %Y", "%d %b %Y"):
                try:
                    d = datetime.strptime(s, f)
                    break
                except ValueError:
                    pass
    if not d:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc)


def parse_feed(data):
    """RSS 2.0, RSS 1.0 and Atom -> (platform, [items])"""
    if b"<!ENTITY" in data[:5000]:
        raise FetchError("feed uses XML entities, refused")
    try:
        root = ET.fromstring(data.lstrip())
    except ET.ParseError:
        raise FetchError("not a feed")
    tag = root.tag.split("}")[-1].lower()
    if tag not in ("rss", "rdf", "feed"):
        raise FetchError("not a feed")
    gen, items = "", []

    def kids(e):
        d = {}
        for c in e:
            if "/mrss" in c.tag:  # pictures attached to a post also have a "content" and a "title"
                continue
            n = c.tag.split("}")[-1].lower()
            if n == "encoded" and "content" in c.tag:
                n = "content"
            if n not in d or n == "content":
                d[n] = c
        return d

    def txt(e):
        return "" if e is None else "".join(e.itertext()).strip()
    for e in root.iter():
        n = e.tag.split("}")[-1].lower() if isinstance(e.tag, str) else ""
        if n == "generator" and not gen:
            gen = (txt(e) + " " + (e.get("uri") or "")).lower()
        if n not in ("item", "entry"):
            continue
        k = kids(e)
        link = ""
        if n == "entry":
            ls = [x for x in e if x.tag == A + "link"]
            link = next((x.get("href") for x in ls if x.get("rel", "alternate") == "alternate"), ls[0].get("href") if ls else "")
        else:
            link = txt(k.get("link")) or (txt(k.get("guid")) if txt(k.get("guid")).startswith("http") else "")
        au = k.get("author", k.get("creator"))
        name = au.find(A + "name") if au is not None else None
        raw = txt(k.get("content")) or txt(k.get("description")) or txt(k.get("summary"))
        items.append(dict(url=(link or "").strip(), title=html.unescape(strip_html(txt(k.get("title")))) or "(untitled)",
                          author=txt(name if name is not None else au),
                          published=parse_date(txt(k.get("published")) or txt(k.get("pubdate")) or txt(k.get("date")) or txt(k.get("updated"))),
                          content=strip_html(raw)))
    head = data.split(b"<item", 1)[0].lower()
    platform = "wordpress" if "wordpress" in gen or b"com-wordpress" in head or b"/wp-content/" in head else "blogger" if "blogger" in gen else ""
    return platform, [i for i in items if urlsplit(i["url"]).scheme in ("http", "https")]


def decode(data, charset):
    try:
        return data.decode(charset or "utf8", "replace")
    except LookupError:
        return data.decode("utf8", "replace")


def embedded_post(raw):
    """GoDaddy blogs draw the post with JavaScript. The text sits in the page as JSON."""
    i = raw.find("window._BLOG_DATA=")
    if i < 0:
        return ""
    try:
        post = json.JSONDecoder().raw_decode(raw, i + 18)[0]["post"]
        body = json.loads(post["fullContent"])
        return "\n".join(b.get("text", "") for b in body["blocks"]).strip()
    except (ValueError, KeyError, TypeError):
        return ""


def page_article(url, fallback=""):
    data, final, cs = fetch(url)
    p = read_html(decode(data, cs))
    raw = decode(data, cs)
    ld = re.search(r'"datePublished"\s*:\s*"([^"]+)"', raw)
    d = parse_date(p.meta.get("article:published_time")) or parse_date(ld and ld.group(1)) or parse_date(p.time)
    if not d:
        m = re.search(r"\b(\d{1,2}(?:st|nd|rd|th)? (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4})\b", p.plain[:600]) or re.search(r"\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}, \d{4})\b", p.plain[:3000])
        d = parse_date(m and m.group(1).replace(".", ""))
    title = fallback if len(fallback) > 3 else (p.meta.get("og:title") or p.h1.strip() or p.title.strip() or url)
    return dict(url=url, title=re.sub(r"\s+", " ", title)[:300], author=p.meta.get("author", ""), published=d, content=embedded_post(raw) or p.plain)


def page_links(src_url, pattern):
    data, final, cs = fetch(src_url)
    out = {}
    by_text = pattern.startswith("text:")  # match on the link's wording instead of its address
    for href, text, near in read_html(decode(data, cs)).links:
        u = urljoin(final, href).split("#")[0]
        if urlsplit(u).scheme in ("http", "https") and (re.search(pattern[5:], text) if by_text else re.search(pattern, u)) and u.rstrip("/") != src_url.rstrip("/"):
            if re.match(r"\W*(click here|read (more|full)|continue)", text, re.I):
                text = near
            text = re.sub(r"\s+", " ", text)
            if len(text) > len(out.get(u, "")) or u not in out:
                out[u] = text[:300]
    return out


class Reader:
    def __init__(self, store):
        self.store, self.lock = store, threading.Lock()
        self.job = {"running": False, "what": "", "done": 0, "total": 0, "new": 0, "log": []}
        self.stop = threading.Event()

    # ---- saving
    def save(self, src, items):
        first = not self.store.one("select 1 from articles where source_id=? limit 1", src["id"])
        new = 0
        for it in items:
            pub = it["published"]
            sort = pub.timestamp() if pub else (0 if first else time.time())
            old = self.store.one("select id, length(content) n from articles where url=?", it["url"])
            if old:
                if len(it["content"]) > (old["n"] or 0):
                    self.store.run("update articles set title=?, content=? where id=?", it["title"], it["content"], old["id"])
                    self.store.index("article", old["id"], it["title"], it["content"], src["name"])
                continue
            i = self.store.run("insert into articles(source_id,url,title,author,published,sort,content) values(?,?,?,?,?,?,?)",
                               src["id"], it["url"], it["title"], it["author"], pub.isoformat() if pub else None, sort, it["content"])
            self.store.index("article", i, it["title"], it["content"], src["name"])
            new += 1
        with self.lock:
            self.job["new"] += new
        return new

    def fill(self, src, limit, delay=1.0):
        """Some feeds carry only an excerpt. Fetch the post itself so its full text is searchable."""
        rows = self.store.all("select id,url,title,content from articles where source_id=? and full=0 and length(content)<1200 order by sort desc limit ?", src["id"], limit)
        rp = self.robots(src["url"]) if rows else None
        for r in rows:
            if self.stop.is_set():
                return
            if rp.can_fetch(UA, r["url"]):
                try:
                    text = page_article(r["url"])["content"]
                except FetchError:
                    continue  # try again next time
                flat = lambda t: re.sub(r"\W+", "", t).lower()
                probe = flat(r["content"])[:50]
                if len(text) > len(r["content"]) and probe in flat(text):  # otherwise it's a menu or a cookie notice
                    self.store.run("update articles set content=? where id=?", text, r["id"])
                    self.store.index("article", r["id"], r["title"], text, src["name"])
                time.sleep(delay)
            self.store.run("update articles set full=1 where id=?", r["id"])

    # ---- finding the feed
    def locate(self, src):
        """Try the remembered feed, then known candidates, then what the page advertises."""
        tried, errs = [], []
        for u in [src["feed"]] + json.loads(src["feeds"] or "[]"):
            if u and u not in tried:
                tried.append(u)
                try:
                    p, items = parse_feed(fetch(u)[0])
                    if items:
                        return u, p, items
                    errs.append("empty feed")
                except FetchError as e:
                    errs.append(str(e))
        try:
            data, final, cs = fetch(src["url"])
        except FetchError as e:
            raise FetchError("%s (feed: %s)" % (e, errs[-1]) if errs else str(e))
        try:
            p, items = parse_feed(data)
            if items:
                return src["url"], p, items
        except FetchError:
            pass
        page = read_html(decode(data, cs))
        base = final.rstrip("/")
        found = [urljoin(final, f) for f in page.feeds if "comments" not in f]
        found += [base + "/feed/", base + "/rss.xml", base + "/feed.xml", base + "/atom.xml", base + "?format=rss"]
        for u in found:
            if u in tried:
                continue
            tried.append(u)
            try:
                p, items = parse_feed(fetch(u)[0])
                if items:
                    return u, p, items
            except FetchError:
                pass
        return None

    def refresh_one(self, src):
        try:
            hit = self.locate(src)
            if hit:
                feed, platform, items = hit
                n = self.save(src, items)
                self.fill(src, 10)
                msg = "feed OK, %d items" % len(items)
                self.store.run("update sources set feed=?, platform=?, status=?, ok=1, checked=? where id=?", feed, platform, msg, time.time(), src["id"])
            elif src["pattern"]:
                n = self.crawl(src, limit=15)
                self.store.run("update sources set feed='', platform='page', status=?, ok=1, checked=? where id=?", "no feed, reading the page's post list", time.time(), src["id"])
            else:
                raise FetchError("no feed found on this page")
        except Exception as e:
            self.store.run("update sources set status=?, ok=0, checked=? where id=?", "failed: %s" % str(e)[:200], time.time(), src["id"])
            with self.lock:
                self.job["log"].append("%s: %s" % (src["name"], str(e)[:200]))

    # ---- whole-blog archive, so old posts are searchable
    def robots(self, url):
        s = urlsplit(url)
        rp = urllib.robotparser.RobotFileParser()
        try:
            data, _, cs = fetch("%s://%s/robots.txt" % (s.scheme, s.netloc), timeout=10)
            rp.parse(decode(data, cs).splitlines())
        except FetchError:
            rp.parse([])
        return rp

    def crawl(self, src, limit, links=None, delay=1.0):
        rp = self.robots(src["url"])
        links = links if links is not None else page_links(src["url"], src["pattern"])
        todo = [u for u in links if not self.store.one("select 1 from articles where url=?", u) and rp.can_fetch(UA, u)]
        batch = []
        for u in todo[:limit]:
            if self.stop.is_set():
                break
            try:
                batch.append(page_article(u, links[u]))
            except FetchError:
                continue
            time.sleep(delay)
        return self.save(src, batch)

    def archive_one(self, src, max_pages=150, delay=1.0):
        try:
            hit = self.locate(src)
            total = 0
            if hit:
                feed, platform, items = hit
                self.save(src, items)
                self.store.run("update sources set feed=?, platform=?, ok=1, checked=? where id=?", feed, platform, time.time(), src["id"])
                seen = {i["url"] for i in items}
                if platform in ("wordpress", "blogger"):
                    sep = "&" if "?" in feed else "?"
                    start = 1 + len(items)
                    for n in range(2, max_pages):
                        if self.stop.is_set():
                            return
                        u = feed + sep + ("paged=%d" % n if platform == "wordpress" else "max-results=50&start-index=%d" % start)
                        try:
                            _, more = parse_feed(fetch(u)[0])
                        except FetchError:
                            break  # WordPress answers 404 after the last page
                        fresh = [i for i in more if i["url"] not in seen]
                        if not fresh:
                            break
                        seen.update(i["url"] for i in fresh)
                        start += len(more)
                        self.save(src, fresh)
                        self.job["what"] = "%s: %d posts" % (src["name"], len(seen))
                        time.sleep(delay)
                    total = len(seen)
            if not total:
                s = urlsplit(src["url"])
                pat = src["pattern"] or re.escape(src["url"].rstrip("/")) + r"/.+"
                links = {}
                for sm in ("/sitemap.xml", "/sitemap.blog.xml", "/blog-posts-sitemap.xml"):
                    try:
                        x = decode(*fetch("%s://%s%s" % (s.scheme, s.netloc, sm))[::2])
                        links.update({html.unescape(u): "" for u in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", x) if re.search(pat, u)})
                    except FetchError:
                        pass
                try:
                    links.update(page_links(src["url"], pat))
                except FetchError:
                    pass
                if not hit and not links:
                    raise FetchError("could not reach the site or find any posts")
                self.crawl(src, 400, links, delay)
            self.fill(src, 400, delay)
            if self.stop.is_set():
                return
            c = self.store.one("select count(*) n from articles where source_id=?", src["id"])["n"]
            self.store.run("update sources set status=?, ok=1, archived=? where id=?", "archive built, %d posts searchable" % c, time.time(), src["id"])
        except Exception as e:
            self.store.run("update sources set status=?, ok=0, checked=? where id=?", "failed: %s" % str(e)[:200], time.time(), src["id"])
            with self.lock:
                self.job["log"].append("%s: %s" % (src["name"], str(e)[:200]))

    def start(self, mode, ids=None):
        with self.lock:
            if self.job["running"]:
                return False
            src = [s for s in self.store.all("select * from sources where enabled=1 order by name") if not ids or s["id"] in ids]
            self.stop.clear()
            self.job = {"running": True, "mode": mode, "what": "starting", "done": 0, "total": len(src), "new": 0, "log": []}

        def one(s):
            if self.stop.is_set():
                return
            self.job["what"] = s["name"]
            (self.refresh_one if mode == "refresh" else self.archive_one)(s)
            with self.lock:
                self.job["done"] += 1

        def work():
            try:
                with ThreadPoolExecutor(6) as ex:
                    list(ex.map(one, src))
                if mode == "refresh":
                    self.store.meta("last_refresh", time.time())
            finally:
                self.job["running"] = False
        threading.Thread(target=work, daemon=True).start()
        return True

    def check_links(self):
        rows = self.store.all("select id,url from links")

        def one(r):
            try:
                fetch(r["url"], timeout=15, limit=MAX)
                s = "ok"
            except FetchError as e:
                m = str(e)
                s = "missing" if m in ("HTTP 404", "HTTP 410") else "ok" if m == "page is too large" else "unsure: " + m[:80]
            self.store.run("update links set status=? where id=?", s, r["id"])
        with ThreadPoolExecutor(8) as ex:
            list(ex.map(one, rows))

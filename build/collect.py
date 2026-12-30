"""Checks every blog in config/sources.json and updates data/articles.json.

Run by GitHub on a schedule. The site is public, so it never republishes articles: for each post it keeps
the title, link, date, a short excerpt and the technical terms mentioned, which is what makes search work."""
import json, os, re, sys, tempfile, threading, time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ["FORENSICDESK_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, str(ROOT / "desktop"))
from desk import feeds, store  # noqa: E402

DATA, STATUS = ROOT / "data" / "articles.json", ROOT / "data" / "status.json"
STOP = set("""about above after again against also although always another around based because been before being below between both cannot could
does doing done down during each either else enough even ever every example find first following found from further getting give given goes going good great have having
here however http https image images into itself just know later least less like likely list little long look looking made make makes making many might more most much need
next once only other others over part people perhaps post posts really same second seen several should show shown shows since some something still such sure take than that
their them then there these they thing things think this those though three through time times under until used user users using very want well were what when where whether
which while will with within without work working would www your youre dont didnt doesnt isnt blog read share comment comments please thanks today year years email click
different number numbers able actually already anything available better called case certain come comes contains create created data entry file files information""".split())
TECH = [r"\b[\w\-]+\.(?:sqlite3?|sqlitedb|db|storedata|plist|log|segb|pb|dat|pf|evtx|hve|realm|abx|ips|tracev3)\b", r"\bcom\.[a-z0-9_]+(?:\.\w+)+", r"\bZ[A-Z][A-Z_0-9]{3,}\b",
        r"\b[a-z]+[A-Z]\w+\b", r"\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+\b", r"\b[A-Z]{3,}[A-Za-z0-9]*\b", r"\biOS ?\d+\b", r"\bAndroid ?\d+\b"]


def excerpt(text, n=240):
    t = re.sub(r"\s+", " ", text).strip()
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "…"


def terms(title, text, cap=90):
    seen, out = set(), []
    def add(w):
        if len(w) <= 60 and w.lower() not in seen and len(out) < cap:
            seen.add(w.lower()); out.append(w)
    for rx in TECH:
        for w, _ in Counter(re.findall(rx, title + " " + text)).most_common(25):
            add(w)
    words = Counter(w for w in re.findall(r"[a-z][a-z\-]{4,24}", text.lower()) if w not in STOP)
    for w, c in words.most_common(30):
        if c > 1:
            add(w)
    return out


def main():
    old = json.loads(DATA.read_text("utf8")) if DATA.exists() else {"archived": [], "articles": []}
    conf = json.loads((ROOT / "config" / "sources.json").read_text("utf8"))
    minutes = float(os.environ.get("COLLECT_MINUTES", "30"))  # a slow or broken site must never hold up the rest
    only = set(sys.argv[1:])
    names = {c["name"] for c in conf}
    db = store.Store()
    reader = feeds.Reader(db)
    ids = {}
    for c in conf:
        ids[c["name"]] = db.run("insert into sources(name,url,feeds,pattern,focus) values(?,?,?,?,?)", c["name"], c["url"], json.dumps(c.get("feeds") or []), c.get("pattern", ""), c.get("focus", ""))
    kept = [a for a in old["articles"] if a["s"] in names]
    for a in kept:  # known posts are marked complete, so they are not downloaded again
        db.run("insert or ignore into articles(source_id,url,title,published,content,full) values(?,?,?,?,?,1)", ids[a["s"]], a["u"], a["t"], a.get("d"), a["x"])
    archived = set(old["archived"]) & names

    def one(c):
        s = db.one("select * from sources where id=?", ids[c["name"]])
        (reader.refresh_one if c["name"] in archived else reader.archive_one)(s)
        print("%-32s %s" % (c["name"], db.one("select status from sources where id=?", s["id"])["status"]), flush=True)
    todo = [c for c in conf if not only or c["name"] in only]
    end = time.time() + minutes * 60
    threads = [threading.Thread(target=one, args=(c,), daemon=True) for c in todo]
    for t in threads:
        t.start()
    for t in threads:
        t.join(max(0, end - time.time()))
    if any(t.is_alive() for t in threads):  # keep what arrived. Unfinished blogs are tried again next time
        reader.stop.set()
        time.sleep(3)
        print("Out of time:", ", ".join(c["name"] for c, t in zip(todo, threads) if t.is_alive()), flush=True)

    have, now = {a["u"]: a for a in kept}, datetime.now(timezone.utc).strftime("%Y-%m-%d")
    for r in db.all("select a.*, s.name source from articles a join sources s on s.id=a.source_id"):
        a = have.get(r["url"])
        if a and len(a["x"]) < 100 and len(r["content"]) > len(a["x"]):  # the blog has more text than was saved before
            a.update(x=excerpt(r["content"]), k=terms(r["title"], r["content"]))
        if not a:
            kept.append({"t": r["title"], "u": r["url"], "d": r["published"], "s": r["source"], "a": now, "x": excerpt(r["content"]), "k": terms(r["title"], r["content"])})
    stat = {}
    for c in conf:
        s = db.one("select status, ok, checked from sources where id=?", ids[c["name"]])
        if s["status"].startswith("archive built"):
            archived.add(c["name"])
        elif s["status"] == "never checked":
            s = {"ok": 0, "status": "ran out of time, will try again"}
        stat[c["name"]] = {"ok": bool(s["ok"]), "status": s["status"]}
    kept.sort(key=lambda a: (a.get("d") or "", a["u"]), reverse=True)
    new = {"archived": sorted(archived), "articles": kept}
    if new != old:
        DATA.write_text(json.dumps(new, ensure_ascii=False, indent=0) + "\n", "utf8")
    if not only:
        STATUS.write_text(json.dumps(stat), "utf8")
    print("%d articles, %d new. %d of %d sources OK" % (len(kept), len(kept) - len(old["articles"]), sum(s["ok"] for s in stat.values()), len(conf)), flush=True)


if __name__ == "__main__":
    main()
    os._exit(0)  # don't wait for a stalled download

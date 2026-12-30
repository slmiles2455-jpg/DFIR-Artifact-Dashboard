"""Reads the text of shelf PDFs, page by page, so search can point to the right page."""
import re, sys, threading
from pathlib import Path

for _w in sorted((Path(__file__).resolve().parent.parent / "vendor").glob("*.whl")):
    sys.path.append(str(_w))  # pure-Python wheels run straight from the zip, nothing to install


def tidy(s):
    s = re.sub(r"(?<!\S)(?:\S ){3,}\S(?!\S)", lambda m: m.group().replace(" ", ""), s or "")  # s p a c e d  headings
    return re.sub(r"\n\s*\n+", "\n", re.sub(r"[ \t\xa0]+", " ", s)).strip()


def read_pdf(path):
    import logging
    logging.getLogger("pypdf").setLevel(logging.CRITICAL)
    from pypdf import PdfReader
    r = PdfReader(str(path))
    if r.is_encrypted and not r.decrypt(""):
        raise ValueError("password protected")
    out = []
    for p in r.pages:
        try:
            out.append(tidy(p.extract_text()))
        except Exception:
            out.append("")  # one damaged page shouldn't lose the rest
    return out


class Indexer:
    def __init__(self, store, folder):
        self.store, self.folder, self.lock = store, folder, threading.Lock()

    def forget(self, name):
        for r in self.store.all("select id from docpages where name=?", name):
            self.store.unindex("document", r["id"])
        self.store.run("delete from docpages where name=?", name)
        self.store.run("delete from docs where name=?", name)

    def sync(self):
        """Index new or changed PDFs and drop removed ones."""
        with self.lock:
            files = {p.name: p for p in self.folder().iterdir() if p.suffix.lower() == ".pdf" and p.is_file()}
            have = {r["name"]: r["stamp"] for r in self.store.all("select name,stamp from docs")}
            for n in have:
                if n not in files:
                    self.forget(n)
            for n, p in files.items():
                try:
                    st = p.stat()
                except OSError:
                    continue  # removed while we were working
                stamp = "%d-%d" % (st.st_size, st.st_mtime_ns)
                if have.get(n) == stamp:
                    continue
                self.forget(n)
                try:
                    pages = read_pdf(p)
                    words = sum(1 for t in pages if t)
                    status = "%d pages searchable" % words if words == len(pages) else "%d of %d pages have searchable text" % (words, len(pages)) if words else "no text to search, it may be a scan or an image"
                except Exception as e:
                    pages, status = [], "could not be read for search: %s" % (str(e)[:100] or type(e).__name__)
                for i, t in enumerate(pages, 1):
                    if t or i == 1:
                        d = self.store.run("insert into docpages(name,page) values(?,?)", n, i)
                        self.store.index("document", d, p.stem if i == 1 else "", t)
                self.store.run("insert or replace into docs(name,stamp,status) values(?,?,?)", n, stamp, status)

    def start(self):
        if not self.lock.locked():
            threading.Thread(target=self.sync, daemon=True).start()

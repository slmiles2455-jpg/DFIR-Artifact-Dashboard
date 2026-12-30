"""Validation reports: facts captured from the workbench plus what the examiner writes."""
import hashlib, platform, sqlite3, time
from html import escape as esc

from .sqltool import cell

KEEP = 200
FIELDS = [("case", "Case reference"), ("examiner", "Examiner"), ("lab", "Laboratory or agency"), ("exhibit", "Exhibit or item"), ("device", "Device, OS and app version"),
          ("path", "Where the file came from (path in the extraction)"),
          ("question", "What is being validated"), ("tool", "Tool and version being checked"), ("tool_result", "What that tool reported"),
          ("second", "Second tool or method, with version"), ("second_result", "What the second tool or method showed"), ("test", "Test device or reference data result"),
          ("outcome", "Outcome"), ("conclusion", "Conclusion"), ("limits", "Limits and other explanations")]


def capture(ev, sql, view):
    """Everything here is measured, not typed, and can't be edited afterwards."""
    view = view if view in ev.cons else "main"
    text = ev.export(sql, view)
    cols, rows, _ = ev._exec(view, sql, 0, 300)
    check = ev.verify()
    out = dict(made=time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()), file=ev.name, path=str(ev.path), size=ev.size, hashes=ev.hashes, header=ev.info()["header"],
               side=ev.side, view=view, unchanged=check["same"], sql=sql, columns=cols, total=len(rows), rows=[[cell(v) for v in r] for r in rows[:KEEP]],
               csv_sha256=hashlib.sha256(("\ufeff" + text).encode("utf8", "replace")).hexdigest(), sqlite=sqlite3.sqlite_version, python=platform.python_version())
    if "applied" in ev.cons:
        c = ev.compare(sql)
        out["wal"] = {k: c[k] for k in ("applied", "main", "n_applied", "n_main")}
    return out


CSS = """body{font:11pt/1.45 "Segoe UI",Arial,sans-serif;color:#111;background:#fff;max-width:190mm;margin:12mm auto;padding:0 6mm}h1{font-size:19pt;margin:0 0 2mm}h2{font-size:13pt;margin:8mm 0 2mm;border-bottom:1px solid #999;padding-bottom:1mm;break-after:avoid}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:1.2mm 2mm;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eee}.k th{width:52mm;font-weight:600}.data{font:8.5pt Consolas,monospace}thead{display:table-header-group}tr{break-inside:avoid}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:9pt/1.4 Consolas,monospace;border:1px solid #bbb;padding:3mm;margin:0}.none{color:#666;font-style:italic}.p{white-space:pre-wrap}.small{font-size:9pt;color:#444}#bar{background:#f4c430;padding:3mm 4mm;margin-bottom:8mm}#bar button{font:inherit;padding:1mm 4mm}@page{margin:15mm}@media print{#bar{display:none}body{margin:0;max-width:none;padding:0}}"""


def _val(v):
    return '<span class="p">%s</span>' % esc(v.strip()) if (v or "").strip() else '<span class="none">Not recorded</span>'


def _rows(pairs):
    return '<table class="k">%s</table>' % "".join("<tr><th>%s</th><td>%s</td></tr>" % (esc(k), v) for k, v in pairs)


def _cell(c):
    return '<span class="none">NULL</span>' if c[0] == "null" else esc("BLOB, %d bytes: %s%s" % (c[2], c[1], "…" if c[2] > 48 else "")) if c[0] == "blob" else esc(c[1])


def render(title, d, bar=False):
    f, t = d["facts"], d.get("text", {})
    names = dict(FIELDS)
    pick = lambda *ks: _rows((names[k], _val(t.get(k))) for k in ks)
    facts = [("File", esc(f["file"])), ("Path when examined", esc(f["path"] or "Not recorded, the web version can't see it")), ("Size", "%d bytes" % f["size"]), ("MD5", f["hashes"]["md5"]), ("SHA-1", f["hashes"]["sha1"]), ("SHA-256", f["hashes"]["sha256"])]
    facts += [("%s file beside it" % esc(k), "%d bytes, SHA-256 %s" % (s["size"], s["sha256"])) for k, s in f["side"].items()]
    facts += [("Re-hashed after the query", "Unchanged, all hashes match" if f["unchanged"] else "<strong>CHANGED. The file no longer matches the hashes above</strong>"),
              ("Database header", esc(". ".join("%s: %s" % x for x in f["header"].items())))]
    how = [("Queried", "Working copy with the side file applied" if f["view"] == "applied" else "Working copy of the main database file" + (" only, side file ignored" if f["side"] else "")),
           ("Run at", esc(f["made"])), ("Engine", esc("%s, SQLite %s" % (f["engine"], f["sqlite"]) if f.get("engine") else "DFIR Artifact Dashboard, desktop version, SQLite %s, Python %s" % (f["sqlite"], f["python"])))]
    if f.get("wal"):
        w = f["wal"]
        how.append(("With and without the side file", "%d rows with it applied, %d without. %d rows appear only with it, %d only without it." % (w["applied"], w["main"], w["n_applied"], w["n_main"])))
    shown = len(f["rows"])
    head = "".join("<th>%s</th>" % esc(c) for c in f["columns"])
    data = "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % _cell(c) for c in r) for r in f["rows"])
    return """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>%s</title><style>%s</style>%s</head><body>%s
<h1>%s</h1><p class="small">Validation report. Evidence, query and result sections were recorded by the software when the query ran. The rest was written by the examiner.</p>
<h2>Summary</h2>%s<h2>Evidence file</h2>%s<h2>Tool result being checked</h2>%s<h2>Query</h2>%s<pre>%s</pre>
<h2>Result</h2><p>%d row%s returned%s. SHA-256 of the full CSV export: %s</p>%s<h2>Corroboration</h2>%s<h2>Conclusion</h2>%s
<table class="k" style="margin-top:14mm"><tr><th>Signature</th><td style="height:12mm"></td><th style="width:20mm">Date</th><td></td></tr></table></body></html>""" % (
        esc(title), CSS, '<script src="/print.js" defer></script>' if bar else "", '<div id="bar"><button type="button">Print or save as PDF</button></div>' if bar else "", esc(title),
        pick("case", "examiner", "lab", "exhibit", "device", "path", "question"), _rows(facts), pick("tool", "tool_result"), _rows(how), esc(f["sql"].strip()),
        f["total"], "" if f["total"] == 1 else "s", ". The first %d are shown" % shown if shown < f["total"] else "", f["csv_sha256"],
        '<table class="data"><thead><tr>%s</tr></thead>%s</table>' % (head, data) if head else "", pick("second", "second_result", "test"), pick("outcome", "conclusion", "limits"))

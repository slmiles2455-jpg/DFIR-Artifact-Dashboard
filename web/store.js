// Search and everything you save. The site's content arrives as a ready-made SQLite file, held in memory.
// Your own items live in IndexedDB and are added to that copy, so one search covers both.
import { t as init } from "./vendor/sqlite3.mjs";
import * as idb from "./db.js";
import { serve } from "./rpc.js";
import { FIELDS } from "./report.js";
const SPAN = 1e15, KINDS = { article: 1, pin: 2, note: 3, query: 4, artifact: 5, link: 6, document: 7, report: 8 }, NAMES = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [v, k]));
const TABLE = { pin: "pins", note: "notes", query: "queries", link: "links", report: "reports", document: "docs" }, KIND = Object.fromEntries(Object.entries(TABLE).map(([k, v]) => [v, k]));
let db, info, meta = {}; const mem = {}, now = () => Date.now() / 1000, fail = m => { throw new Error(m); };
const all = (sql, ...bind) => db.selectObjects(sql, bind.length ? bind : undefined), one = (sql, ...b) => all(sql, ...b)[0] || null, run = (sql, ...bind) => db.exec({ sql, bind: bind.length ? bind : undefined });

const ready = (async () => {
  info = await (await fetch("build.json", { cache: "no-cache" })).json();
  const [S, res] = await Promise.all([init({ print() { }, printErr() { } }), fetch("content.bin?v=" + info.content)]); if (!res.ok) throw new Error("The search library could not be downloaded. Check your connection and reload.");
  const raw = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  S.capi.sqlite3_js_posix_create_file("/content.db", raw); db = new S.oo1.DB("/content.db", "w");
  db.exec("pragma journal_mode=memory; pragma synchronous=off; create table reads(url text primary key); create table docpages(id integer primary key, doc int, page int)");
  for (const m of await idb.all("meta")) meta[m.id] = m.v;
  if (!meta.links_seeded) { const l = await (await fetch("links.json")).json(); await idb.putAll("links", l.map(x => ({ ...x, id: idb.newId(), created: now(), updated: now(), stock: 1 }))); await setMeta("links_seeded", 1); }
  db.exec("begin"); for (const t of Object.values(TABLE)) { mem[t] = new Map(); for (const r of await idb.all(t)) load(t, r); } for (const r of await idb.all("reads")) run("insert or ignore into reads values(?)", r.id); db.exec("commit");
})();
const setMeta = (k, v) => { meta[k] = v; return idb.put("meta", { id: k, v }); };

// ---- keeping memory in step with what is stored, in every open tab
const chan = new BroadcastChannel("dfir-artifact-dashboard");
chan.onmessage = async ({ data: { t, id } }) => { await ready; if (t === "reads") { for (const r of await idb.all("reads")) run("insert or ignore into reads values(?)", r.id); return; } if (t === "meta") { for (const m of await idb.all("meta")) meta[m.id] = m.v; return; } const r = await idb.get(t, id); r ? load(t, r) : drop(t, id); };
const unindex = (kind, id) => run("delete from fts where rowid=?", KINDS[kind] * SPAN + id), index = (kind, id, title, body, tags) => { unindex(kind, id); run("insert into fts(rowid,title,body,tags) values(?,?,?,?)", KINDS[kind] * SPAN + id, title || "", body || "", tags || ""); };
function drop(t, id) { mem[t].delete(id); if (t === "docs") { for (const p of all("select id from docpages where doc=?", id)) unindex("document", p.id); run("delete from docpages where doc=?", id); return; } if (t === "queries") run("delete from lib_queries where id=?", id); unindex(KIND[t], id); }
function load(t, r) {
  drop(t, r.id); const k = KIND[t];
  if (t === "docs") { const { pages, blob, ...rest } = r; mem.docs.set(r.id, rest); (pages && pages.length ? pages : [""]).forEach((text, i) => { if (!text && i) return; const id = r.id + i; run("insert into docpages values(?,?,?)", id, r.id, i + 1); index("document", id, i ? "" : r.name.replace(/\.\w+$/, ""), text); }); return; }
  mem[t].set(r.id, r);
  if (t === "queries") run("insert into lib_queries values(?,?,?,?,?,?,?,'mine','',0)", r.id, r.title, r.tags, r.platform, r.target, r.body, r.notes);
  index(k, r.id, r.title, t === "pins" ? r.body + "\n" + r.url : t === "queries" ? [r.body, r.target, r.notes].join("\n") : t === "links" ? r.about + "\n" + r.url : t === "reports" ? [...Object.values(r.data.text), r.data.facts.file, r.data.facts.sql].join("\n") : r.body, t === "links" ? r.category : r.tags);
}
async function keep(t, r, id) { // saved to disk first, so nothing is shown as saved that isn't
  const old = id && mem[t].get(id); if (id && !old) fail("That item no longer exists. It may have been deleted in another tab."); const v = { ...old, ...r, id: id || idb.newId(), created: old ? old.created : r.created || now(), updated: now() }; if (old && old.stock) delete v.stock;
  await idb.put(t, v); load(t, v); chan.postMessage({ t, id: v.id }); if (!meta.changed) { await setMeta("changed", now()); chan.postMessage({ t: "meta" }); } return v.id;
}
const list = (t, by = "updated") => [...mem[t].values()].sort((a, b) => b[by] - a[by]), S = v => String(v ?? "");
function web(url) { url = S(url).trim(); if (url && !/^https?:\/\//i.test(url)) { if (url.split("/")[0].includes(":")) fail("Only http and https links can be saved."); url = "https://" + url; } return url; }
export function match(text) { // "quoted phrases" stay together, photos.sqlite is a phrase, the last word matches as a prefix
  const parts = []; let buf = "", quoted = false; const push = () => { if (/[\p{L}\p{N}]/u.test(buf)) parts.push(buf.trim()); buf = ""; };
  for (const ch of text + " ") if (ch === '"') { push(); quoted = !quoted; } else if (/\s/.test(ch) && !quoted) push(); else buf += ch; push();
  return parts.length ? parts.map(p => `"${p}"`).join(" ") + (/["\s]$/.test(text) ? "" : "*") : null;
}
const within = (kind, m) => [`id in (select rowid-${KINDS[kind]}*${SPAN} from fts where fts match ? and rowid between ${KINDS[kind] * SPAN} and ${(KINDS[kind] + 1) * SPAN - 1})`, m];
function context(kind, id) {
  if (kind === "article") return one("select url, published, source from articles where id=?", id); if (kind === "query") return one("select platform source, target, origin from lib_queries where id=?", id); if (kind === "artifact") return one("select platform||' / '||category source, source_url url from artifacts where id=?", id);
  if (kind === "document") { const p = one("select doc, page from docpages where id=?", id), d = p && mem.docs.get(p.doc); return d ? { title: d.name.replace(/\.\w+$/, ""), doc: d.id, page: p.page, source: "page " + p.page } : {}; }
  const r = mem[TABLE[kind]].get(id) || {}; return kind === "link" ? { url: r.url, source: r.category } : kind === "pin" ? { url: r.url, tags: r.tags } : {};
}
const ART = "select a.id,a.title,a.url,a.published,a.excerpt,a.source,exists(select 1 from reads r where r.url=a.url) is_read from articles a";
const markRead = async urls => { await idb.putAll("reads", urls.map(id => ({ id }))); for (const u of urls) run("insert or ignore into reads values(?)", u); chan.postMessage({ t: "reads" }); };
const api = {
  home: () => ({ articles: all(ART + " order by a.sort desc, a.id limit 12"), pins: list("pins", "created").slice(0, 8), notes: list("notes").slice(0, 6).map(({ id, title }) => ({ id, title })), queries: list("queries").slice(0, 6).map(({ id, title }) => ({ id, title })), info,
    own: ["pins", "notes", "queries", "reports", "docs"].reduce((n, t) => n + mem[t].size, 0), backed: meta.backed || 0, changed: meta.changed || 0 }),
  search({ text, kinds, limit = 60, offset = 0 }) {
    const m = match(text); if (!m) return { counts: {}, rows: [] }; const counts = Object.fromEntries(all(`select rowid/1000000000000000 k, count(*) n from fts where fts match ? group by k`, m).map(r => [NAMES[r.k], r.n]));
    const where = (kinds || Object.keys(KINDS)).filter(k => KINDS[k]).map(k => `rowid between ${KINDS[k] * SPAN} and ${(KINDS[k] + 1) * SPAN - 1}`).join(" or ");
    return { counts, rows: all(`select rowid r, title, snippet(fts,1,char(1),char(2),' … ',28) snippet from fts where fts match ? and (${where}) order by rowid/1000000000000000 in (4,5,6), bm25(fts,8,1,4) limit ? offset ?`, m, limit, offset).map(h => { const k = NAMES[Math.floor(h.r / SPAN)], id = h.r % SPAN; return { kind: k, id, title: h.title, snippet: h.snippet, ...context(k, id) }; }) };
  },
  articles({ source, unread, offset = 0 }) { const w = ["1=1"], a = []; if (source) { w.push("a.source=?"); a.push(source); } if (unread) w.push("is_read=0"); return all(`${ART} where ${w.join(" and ")} order by a.sort desc, a.id limit 60 offset ?`, ...a, offset); },
  mark_read: ({ url, source }) => markRead(url ? [url] : all("select url from articles where ?1 is null or source=?1", source || null).map(r => r.url)),
  sources: () => all("select s.*, (select count(*) from articles a where a.source=s.name) n from sources s order by name collate nocase"),
  pins: () => list("pins", "created"), notes: () => list("notes"), links: () => [...mem.links.values()].sort((a, b) => a.id - b.id), docs: () => [...mem.docs.values()].sort((a, b) => a.name.localeCompare(b.name)),
  save_pin({ id, title, url, tags, body }) { url = web(url); if (!S(title).trim() && !url) fail("Add a title or a link first."); return keep("pins", { title: S(title).trim() || url, url, tags: S(tags).trim(), body: S(body) }, id); },
  save_note: ({ id, title, tags, body }) => keep("notes", { title: S(title).trim() || "Untitled note", tags: S(tags).trim(), body: S(body) }, id),
  queries({ text = "", origin, platform, offset = 0 }) { const w = ["1=1"], a = [], m = text.trim() && match(text); if (origin) { w.push("origin=?"); a.push(origin); } if (platform) { w.push("platform=?"); a.push(platform); } if (m) { const [s, x] = within("query", m); w.push(s); a.push(x); } const W = w.join(" and ");
    return { total: one("select count(*) n from lib_queries where " + W, ...a).n, rows: all(`select id,title,tags,platform,target,origin,template from lib_queries where ${W} order by case origin when 'mine' then 0 when 'starter' then 1 else 2 end, title collate nocase limit 100 offset ?`, ...a, offset) }; },
  query: ({ id }) => one("select * from lib_queries where id=?", id), all_queries: () => all("select id,title,origin,platform,target,body,template from lib_queries"),
  save_query({ id, title, body, tags, platform, target, notes }) { if (!S(title).trim() || !S(body).trim()) fail("A query needs a name and some SQL."); return keep("queries", { title: S(title).trim(), body, tags: S(tags), platform: S(platform), target: S(target), notes: S(notes) }, mem.queries.has(id) ? id : undefined); }, // library queries stay as published: an edit becomes your own copy
  save_link({ id, category, title, url, about }) { url = web(url); if (!S(title).trim() || !url) fail("A link needs a name and an address."); return keep("links", { category: S(category).trim() || "Other", title: S(title).trim(), url, about: S(about).trim() }, id); },
  async delete({ kind, id }) { const t = TABLE[kind]; if (!t || !mem[t].has(id)) fail("That can't be deleted."); await idb.remove(t, id); drop(t, id); chan.postMessage({ t, id }); },
  doc_add({ name, blob, pages, status }) { if (api.docs().some(d => d.name === name)) fail(`${name} is already on the shelf.`); return keep("docs", { name, size: blob.size, blob, pages, status }); },
  artifacts({ text = "", platform, offset = 0 }) { const w = ["1=1"], a = [], m = text.trim() && match(text); if (platform) { w.push("platform=?"); a.push(platform); } if (m) { const [s, x] = within("artifact", m); w.push(s); a.push(x); } const W = w.join(" and "); return { total: one("select count(*) n from artifacts where " + W, ...a).n, rows: all(`select * from artifacts where ${W} order by category collate nocase, name collate nocase limit 60 offset ?`, ...a, offset) }; },
  artifact({ id }) { const a = one("select * from artifacts where id=?", id) || fail("That artifact is no longer in the library."); return { ...a, queries: all("select id,title from lib_queries where source_url=? order by title", a.source_url) }; },
  reports: () => list("reports").map(({ id, title, updated }) => ({ id, title, updated })), report_create: ({ facts }) => keep("reports", { title: "Validation of " + facts.file, data: { facts, text: {} } }), report_get: ({ id }) => mem.reports.get(id) || fail("That report no longer exists."),
  report_save({ id, title, text }) { const r = api.report_get({ id }); return keep("reports", { title: S(title).trim() || "Validation report", data: { facts: r.data.facts, text: Object.fromEntries(FIELDS.map(([k]) => [k, S(text[k])])) } }, id); }, // the captured facts are kept exactly as they were
  async backup() { return { app: "DFIR Artifact Dashboard", version: 1, made: new Date().toISOString().slice(0, 19) + "Z", pins: list("pins", "created"), notes: list("notes"), links: api.links(), queries: list("queries"), reports: list("reports").map(r => ({ title: r.title, data: JSON.stringify(r.data) })) }; },
  async backed_up() { await setMeta("backed", now()); await setMeta("changed", 0); chan.postMessage({ t: "meta" }); },
  async restore({ data }) { // adds what is missing. Never overwrites or deletes. Reads backups from the desktop version too.
    if (!data || !["ForensicDesk", "DFIR Artifact Dashboard"].includes(data.app)) fail("That isn't a backup from this app."); let n = 0, skipped = 0; const rows = k => Array.isArray(data[k]) ? data[k] : [];
    for (const [t, key, save, cols] of [["pins", ["title", "url", "body"], api.save_pin, ["title", "url", "tags", "body"]], ["notes", ["title", "body"], api.save_note, ["title", "tags", "body"]], ["queries", ["title", "body"], api.save_query, ["title", "body", "tags", "platform", "target", "notes"]], ["links", ["category", "url"], api.save_link, ["category", "title", "url", "about"]]]) {
      const k = r => JSON.stringify(key.map(c => S(r[c]))), have = new Set([...mem[t].values()].map(k)); for (const r of rows(t).reverse()) { if (have.has(k(r))) continue; try { const id = await save(Object.fromEntries(cols.map(c => [c, S(r[c])]))); have.add(k(r)); n++; if (+r.created) { const v = { ...mem[t].get(id), created: +r.created, updated: +r.updated || +r.created }; await idb.put(t, v); load(t, v); } } catch (e) { if (/room|store data|Could not save/.test(e.message)) throw e; skipped++; } }
    }
    const have = new Set([...mem.reports.values()].map(r => r.title + JSON.stringify(r.data))); for (const r of rows("reports").reverse()) { let d; try { d = JSON.parse(r.data); if (!d.facts.hashes.sha256 || !Array.isArray(d.facts.rows)) throw 0; } catch (e) { skipped++; continue; } if (have.has(r.title + JSON.stringify(d))) continue; await keep("reports", { title: S(r.title), data: { facts: d.facts, text: d.text || {} } }); n++; } return { added: n, skipped };
  },
};
serve(api, ready);

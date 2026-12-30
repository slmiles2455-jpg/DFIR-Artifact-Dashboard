"use strict";
const $ = s => document.querySelector(s), TOKEN = $("meta[name=token]").content;
function h(tag, props, ...kids) { // builds DOM nodes. Text is always text, never HTML.
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "class") e.className = v; else if (k === "value") e.value = v; else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
// swaps an element's content, skipping the empty results of conditions
const fill = (e, ...kids) => e.replaceChildren(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
async function call(name, args) {
  let r, j;
  try { r = await fetch("/api/" + name, { method: "POST", headers: { "X-Token": TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(args || {}) }); j = await r.json(); }
  catch (e) { throw new Error("The app isn't responding. Check that its console window is still open."); }
  if (j.error) throw new Error(j.error);
  return j.ok;
}
const unsaved = new Set(); // functions that save what was typed in the last moment
document.addEventListener("visibilitychange", () => document.hidden && unsaved.forEach(f => f())); window.addEventListener("beforeunload", e => { if (unsaved.size) { unsaved.forEach(f => f()); e.preventDefault(); } });
let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.className = "show"; clearTimeout(toastT); toastT = setTimeout(() => t.className = "", 3500); }
const act = f => async ev => { const b = ev && ev.currentTarget, isB = b && b.tagName === "BUTTON"; if (isB) b.disabled = true; try { await f(ev); } catch (e) { toast(e.message); } finally { if (isB) b.disabled = false; } };
const copy = async t => { try { await navigator.clipboard.writeText(t); toast("Copied"); } catch (e) { toast("Copying was blocked by the browser"); } };
const day = s => s ? s.slice(0, 10) : "date unknown", when = t => t ? new Date(t * 1000).toLocaleString() : "never";
const http = u => /^https?:\/\//i.test(u || "");
const ext = (u, t, o) => http(u) ? h("a", Object.assign({ href: u, target: "_blank", rel: "noopener noreferrer" }, o), t) : h("span", o, t);
const btn = (t, f, c) => h("button", { type: "button", class: c, onclick: act(f) }, t);
const tags = s => (s || "").split(",").map(x => x.trim()).filter(Boolean).map(t => h("span", { class: "tag" }, t));
const field = (l, i) => h("label", null, l, i);
const head = (t, sub, ...r) => h("div", { class: "head" }, h("div", null, h("h1", null, t), sub && h("p", { class: "mut" }, sub)), h("div", { class: "row" }, r));
const empty = t => h("div", { class: "empty" }, t);
function save(name, text, type) { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: type || "text/plain" })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function snip(s) { const out = []; (s || "").split("\x01").forEach((p, i) => { if (!i) return out.push(p); const [a, b] = p.split("\x02"); out.push(h("mark", null, a), b || ""); }); return out; }
const go = p => { if (location.hash === "#" + p) route(); else location.hash = p; };
const sure = (e, t) => { const b = e.currentTarget; if (b.dataset.sure) return true; const old = b.textContent; b.dataset.sure = 1; b.textContent = t || "Click again to delete"; setTimeout(() => { delete b.dataset.sure; b.textContent = old; }, 3000); return false; };
const del = (kind, id, after) => btn("Delete", async e => { if (!sure(e)) return; await call("delete", { kind, id }); after(); }, "quiet");

const V = {}, NAV = [["home", "Home"], ["feed", "Blog feed"], ["search", "Search"], 0, ["pins", "Pins"], ["notes", "Notes"], ["links", "Links"], 0, ["sql", "SQL workbench"], ["reports", "Validation reports"], ["queries", "Query library"], ["artifacts", "Artifact finder"], ["cards", "Quick reference"], 0, ["time", "Timestamps"], ["tools", "Toolbox"], 0, ["sources", "Sources and backup"]];
$("#nav").append(...NAV.map(n => n ? h("a", { href: "#/" + n[0], "data-v": n[0] }, n[1]) : h("hr")));
let turn = 0;
async function route() {
  const [p, qs] = (location.hash.slice(2) || "home").split("?"), v = V[p] ? p : "home", me = ++turn;
  document.querySelectorAll("#nav a").forEach(a => { const on = a.dataset.v === v; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  document.title = (NAV.find(n => n && n[0] === v) || [])[1] + " - DFIR Artifact Dashboard";
  let kids; try { kids = await V[v](new URLSearchParams(qs || "")); } catch (e) { kids = [h("p", { class: "bad" }, e.message)]; }
  if (me !== turn) return; // a newer page was opened while this one loaded
  fill($("#view"), ...[kids].flat(Infinity).filter(Boolean)); $("#view").scrollTop = 0;
  const f = $("#view [data-focus]"); if (f) f.focus();
}
window.addEventListener("hashchange", route);
$("#gs").addEventListener("submit", e => { e.preventDefault(); const q = $("#q").value.trim(); if (q) go("/search?q=" + encodeURIComponent(q)); });
window.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#q").select(); $("#q").focus(); } });
const THEMES = { light: "Light", slate: "Slate blue", sand: "Sand", dark: "Dark", midnight: "Midnight blue", graphite: "Graphite" };
const theme = t => { if (!THEMES[t]) t = "light"; document.documentElement.dataset.theme = t; localStorage.theme = t; $("#theme").value = t; };
$("#theme").append(...Object.entries(THEMES).map(([k, v]) => h("option", { value: k }, v)));
$("#theme").onchange = e => theme(e.target.value);
theme(localStorage.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
const SIZES = [85, 100, 115, 130, 150, 175, 200];
const textSize = n => { if (!SIZES.includes(n)) n = 100; localStorage.textSize = n; document.documentElement.style.setProperty("--zoom", n / 100); $("#reset").textContent = n + "%"; $("#smaller").disabled = n === SIZES[0]; $("#bigger").disabled = n === SIZES[SIZES.length - 1]; document.documentElement.classList.toggle("large", n >= 150); };
const step = d => textSize(SIZES[SIZES.indexOf(+localStorage.textSize) + d]);
$("#smaller").onclick = () => step(-1); $("#bigger").onclick = () => step(1); $("#reset").onclick = () => textSize(100);
textSize(+localStorage.textSize || 100);

/* ---- background downloads */
let polling = false;
async function poll() {
  if (polling) return; polling = true;
  try {
    for (;;) {
      const j = await call("job"), bar = $("#jobbar");
      if (!j.running) { fill(bar, ); if (j.total) { toast(`${j.new} new article${j.new === 1 ? "" : "s"}` + (j.log.length ? `. ${j.log.length} source${j.log.length === 1 ? "" : "s"} failed, see Sources` : "")); if (/^#\/(home|feed|sources)|^$/.test(location.hash)) route(); } break; }
      fill(bar, h("span", null, `${j.mode === "archive" ? "Building archive" : "Checking feeds"} ${j.done}/${j.total}: ${j.what}`), btn("Stop", () => call("stop_job"), "quiet"));
      await new Promise(r => setTimeout(r, 1000));
    }
  } catch (e) { toast(e.message); } finally { polling = false; }
}
const refresh = async (mode, ids) => { await call("refresh", { mode, ids }); poll(); };

/* ---- articles */
const pinArticle = a => btn("Pin", async () => { await call("save_pin", { title: a.title, url: a.url, tags: a.source || "" }); toast("Pinned"); }, "quiet");
const artRow = a => h("li", { class: a.is_read ? "read" : "" }, h("div", { class: "item" }, h("div", { class: "grow" },
  ext(a.url, a.title, { class: "t", onclick: e => { call("mark_read", { id: a.id }); e.target.closest("li").className = "read"; } }), h("div", { class: "meta" }, `${a.source}, ${day(a.published)}`), a.excerpt && h("div", { class: "ex" }, a.excerpt)), pinArticle(a)));

V.home = async () => {
  const d = await call("home"), t = h("input", { placeholder: "Paste a timestamp, e.g. 727000000", class: "mono", "aria-label": "Timestamp" }), out = h("div", { class: "small", style: "margin-top:8px" });
  t.oninput = () => fill(out, ...likely(TS.decode(t.value)).slice(0, 4).map(r => h("div", null, h("span", { class: "mono" }, TS.iso(r.ns)), " ", h("span", { class: "mut" }, r.name))));
  const few = (title, link, rows, f, none) => h("section", { class: "panel" }, h("div", { class: "item" }, h("h2", null, title), h("a", { href: link, class: "small" }, "Open")), rows.length ? h("ul", { class: "list" }, rows.map(r => h("li", null, f(r)))) : h("p", { class: "mut small" }, none));
  return [head("Your dashboard", `${d.counts.articles} articles, ${d.counts.queries} queries and ${d.counts.artifacts} artifacts searchable. Feeds last checked: ${when(d.last_refresh)}.`, btn("Check feeds now", () => refresh("refresh"), "main")),
    d.changed && Date.now() / 1000 - d.changed > 7 * 86400 && h("p", { class: "warn" }, "Some of your notes, pins or reports have changed since your last backup. ", h("a", { href: "#/sources" }, "Download a backup"), "."),
    h("div", { class: "homegrid" }, h("section", { class: "panel" }, h("div", { class: "item" }, h("h2", null, "Latest articles"), h("a", { href: "#/feed", class: "small" }, "Open")),
      d.articles.length ? h("ul", { class: "list" }, d.articles.map(artRow)) : h("div", null, h("p", null, "No articles yet. Two steps get you going:"), h("ol", null, h("li", null, "Check feeds now, to pull the newest posts."), h("li", null, h("a", { href: "#/sources" }, "Build the archive"), ", to make older posts searchable too. It takes a few minutes, once.")))),
    h("div", null, h("section", { class: "panel" }, h("h2", null, "Quick timestamp"), t, out),
      few("Pins", "#/pins", d.pins, p => ext(p.url, p.title), "Save useful articles from LinkedIn or anywhere else."),
      few("Notes", "#/notes", d.notes, n => h("a", { href: "#/notes?id=" + n.id }, n.title), "Nothing written yet."),
      few("My queries", "#/queries", d.queries, q => h("a", { href: "#/queries?id=" + q.id }, q.title), "Queries you save appear here.")))];
};
V.feed = async p => {
  const src = +p.get("source") || null, unread = p.get("unread") === "1", ss = await call("sources"), rows = await call("articles", { source: src, unread });
  const nav = (s, u) => go("/feed?" + new URLSearchParams(Object.assign({}, s && { source: s }, u && { unread: 1 })));
  const ul = h("ul", { class: "list" }, rows.map(artRow)); let off = rows.length;
  const more = btn("Show more", async () => { const r = await call("articles", { source: src, unread, offset: off }); off += r.length; ul.append(...r.map(artRow)); if (r.length < 60) more.remove(); });
  return [head("Blog feed", "Newest first. Titles open the original article.", btn("Check feeds now", () => refresh("refresh"), "main")),
    h("div", { class: "row", style: "margin-bottom:14px" }, h("select", { "aria-label": "Source", onchange: e => nav(e.target.value, unread) }, h("option", { value: "" }, "All sources"), ss.map(s => h("option", { value: s.id, selected: s.id === src }, `${s.name} (${s.n})`))),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: unread, onchange: e => nav(src, e.target.checked) }), "Unread only"), btn("Mark all read", async () => { await call("mark_read", { source: src }); route(); }, "quiet")),
    h("div", { class: "panel" }, rows.length ? ul : empty("Nothing here yet. Check the feeds, or change the filter."), rows.length === 60 && more)];
};

/* ---- search */
const docLink = (f, page, t) => h("a", { class: "t", target: "_blank", rel: "noopener", href: "/doc/" + encodeURIComponent(f) + (page > 1 ? "#page=" + page : "") }, t);
const KIND = { article: "Articles", pin: "Pins", note: "Notes", query: "Queries", document: "Documents", report: "Reports", artifact: "Artifacts", link: "Links" };
V.search = async p => {
  const q = p.get("q") || "", k = p.get("k") || ""; $("#q").value = q;
  if (!q) return [head("Search", "Looks through every downloaded article, the PDFs on your shelf, and your pins, notes, reports, queries, artifacts and links."), h("div", { class: "panel" }, h("p", null, "Type in the box above. Some that work well:"), h("div", { class: "row" }, ["photos.sqlite", "knowledgeC", "\"significant locations\"", "biome", "sms.db deleted"].map(s => h("a", { class: "btn", href: "#/search?q=" + encodeURIComponent(s) }, s))), h("p", { class: "mut small", style: "margin-top:12px" }, "All words must match. Use \"quotes\" for an exact phrase."))];
  const ss = await call("sources"), sites = [...new Set(ss.filter(s => s.enabled).map(s => new URL(s.url).hostname.replace(/^www\./, "")))];
  const want = k ? [k] : null, d = await call("search", { text: q, kinds: want });
  const open = r => r.kind === "article" || r.kind === "link" ? ext(r.url, r.title, { class: "t" }) : r.kind === "document" ? docLink(r.file, r.page, r.title) : r.kind === "pin" ? h("a", { class: "t", href: "#/pins?id=" + r.id }, r.title) : h("a", { class: "t", href: `#/${{ note: "notes", query: "queries", artifact: "artifacts", report: "reports" }[r.kind]}?id=${r.id}` }, r.title);
  const row = r => h("li", null, h("div", { class: "item" }, h("div", { class: "grow" }, open(r), h("div", { class: "meta" }, [KIND[r.kind].replace(/s$/, "").replace("Querie", "Query"), r.source, r.kind === "article" && day(r.published)].filter(Boolean).join(", ")), h("div", { class: "ex" }, snip(r.snippet))), r.kind === "article" && pinArticle(r)));
  const ul = h("ul", { class: "list" }, d.rows.map(row)), total = k ? d.counts[k] || 0 : Object.values(d.counts).reduce((a, b) => a + b, 0); let off = d.rows.length;
  const more = btn("Show more", async () => { const r = (await call("search", { text: q, kinds: want, offset: off })).rows; off += r.length; ul.append(...r.map(row)); if (off >= total || !r.length) more.remove(); });
  const groups = []; for (let i = 0; i < sites.length; i += 8) groups.push(sites.slice(i, i + 8));
  return [head(`Results for “${q}”`, `${total} match${total === 1 ? "" : "es"}`),
    h("div", { class: "row", style: "margin-bottom:14px" }, h("button", { class: k ? "" : "on", onclick: () => go("/search?q=" + encodeURIComponent(q)) }, "Everything"), Object.keys(KIND).filter(x => d.counts[x]).map(x => h("button", { class: k === x ? "on" : "", onclick: () => go(`/search?k=${x}&q=` + encodeURIComponent(q)) }, `${KIND[x]} ${d.counts[x]}`))),
    h("div", { class: "panel" }, d.rows.length ? ul : empty("Nothing saved here matches. If you haven't built the blog archive yet, do that under Sources."), off < total && more),
    h("div", { class: "panel" }, h("h2", null, "Search the same blogs on the web"), h("p", { class: "mut small" }, "Opens Google limited to your sources. Google will see your search terms, so leave out case details."), h("div", { class: "row" }, groups.map((g, i) => ext("https://www.google.com/search?q=" + encodeURIComponent(q + " (" + g.map(s => "site:" + s).join(" OR ") + ")"), `Google, blogs ${i * 8 + 1} to ${i * 8 + g.length}`, { class: "btn" }))))];
};

/* ---- pins */
V.pins = async p => {
  const all = await call("pins"), id = +p.get("id"), e = all.find(x => x.id === id) || {};
  const f = { title: h("input", { value: e.title || p.get("title") || "", "data-focus": p.get("url") ? true : null }), url: h("input", { value: e.url || p.get("url") || "", placeholder: "https://" }), tags: h("input", { value: e.tags || "", placeholder: "ios, photos, validation" }), body: h("textarea", { rows: 6, placeholder: "Paste the key passage or say why it matters. It becomes searchable." }) };
  f.body.value = e.body || p.get("text") || "";
  const flt = h("input", { placeholder: "Filter pins", "aria-label": "Filter pins" }), ul = h("ul", { class: "list" });
  const draw = () => { const w = flt.value.toLowerCase(), r = all.filter(x => (x.title + x.tags + x.body + x.url).toLowerCase().includes(w)); fill(ul, ...(r.length ? r.map(x => h("li", null, h("div", { class: "item" }, h("div", { class: "grow" }, ext(x.url, x.title, { class: "t" }), h("div", { class: "meta" }, tags(x.tags), when(x.created)), x.body && h("div", { class: "ex", style: "white-space:pre-wrap" }, x.body.slice(0, 500))), h("div", null, h("a", { class: "small", href: "#/pins?id=" + x.id }, "Edit"), del("pin", x.id, () => go("/pins"))))))  : [empty(all.length ? "No pins match." : "No pins yet. Add the first one here.")])); };
  flt.oninput = draw; draw();
  const mark = `javascript:(()=>{const s=encodeURIComponent;window.open('${location.origin}/#/pins?url='+s(location.href)+'&title='+s(document.title)+'&text='+s(String(getSelection()).slice(0,1500)))})()`;
  return [head("Pins", "Articles worth keeping, from anywhere."), h("div", { class: "homegrid" }, h("div", { class: "panel" }, all.length > 5 && h("div", { style: "margin-bottom:12px" }, flt), ul),
    h("div", null, h("form", { class: "panel", onsubmit: ev => { ev.preventDefault(); act(async () => { await call("save_pin", { id: e.id, title: f.title.value, url: f.url.value, tags: f.tags.value, body: f.body.value }); toast("Pin saved"); go("/pins"); })(); } }, h("h2", null, e.id ? "Edit pin" : "Add a pin"), field("Link", f.url), field("Title", f.title), field("Tags, separated by commas", f.tags), field("Notes or excerpt", f.body), h("div", { class: "row" }, h("button", { class: "main" }, "Save pin"), e.id && btn("Cancel", () => go("/pins")))),
      h("div", { class: "panel small" }, h("h2", null, "Pin from your browser"), h("p", null, "Make a new bookmark and paste this as its address. Click it on any page, LinkedIn included, and this form opens filled in. Text you selected comes along."), btn("Copy bookmark address", () => copy(mark)))))];
};

/* ---- notes */
const NOTE_T = { "Validation record": "Artifact:\nQuestion:\n\nSource file and path:\nSHA-256:\nDevice, OS and app version:\n\nTool and version:\nWhat the tool reported:\nRaw value:\nMy decoding:\n\nSecond tool or method:\nTest device result:\n\nConclusion:\nLimits and other explanations:\n", "Artifact note": "Artifact:\nPath:\nWhat it shows:\nWhat it does not show:\nTime format and zone:\nTested on:\nReferences:\n" };
V.notes = async p => {
  const all = await call("notes"), cur = p.get("id") === "new" ? {} : all.find(n => n.id === +p.get("id")) || all[0] || {}; let id = cur.id, timer, busy = Promise.resolve();
  const ti = h("input", { value: cur.title || "", placeholder: "Title", "aria-label": "Title", style: "font-size:18px;font-weight:600" }), tg = h("input", { value: cur.tags || "", placeholder: "Tags, separated by commas", "aria-label": "Tags" }), bo = h("textarea", { rows: 24, class: "mono", "aria-label": "Note", placeholder: "Write here. It saves as you type." }), st = h("span", { class: "mut small", role: "status" });
  bo.value = cur.body || "";
  const put = () => { clearTimeout(timer); timer = 0; const a = { title: ti.value, tags: tg.value, body: bo.value }; if (!id && !a.title.trim() && !a.body.trim()) { unsaved.delete(flush); return busy; } return busy = busy.then(async () => { try { id = await call("save_note", Object.assign({ id }, a)); st.textContent = "Saved"; const l = side.querySelector(`[data-id="${id}"]`); if (l) l.textContent = a.title || "Untitled note"; else side.prepend(link({ id, title: a.title || "Untitled note" }, true)); } catch (e) { st.textContent = "Not saved: " + e.message; } finally { if (!timer) unsaved.delete(flush); } }); };
  const flush = () => { if (timer) put(); }, dirty = () => { st.textContent = "Saving…"; unsaved.add(flush); clearTimeout(timer); timer = setTimeout(put, 400); };
  for (const x of [ti, tg, bo]) { x.oninput = dirty; x.onblur = () => timer && put(); }
  const link = (n, on) => h("a", { class: "btn pick" + (on ? " on" : ""), href: "#/notes?id=" + n.id, "data-id": n.id }, n.title), side = h("div", null, all.map(n => link(n, n.id === id)));
  const flt = h("input", { placeholder: "Filter notes", "aria-label": "Filter notes", style: "margin-bottom:8px", oninput: e => { const w = e.target.value.toLowerCase(); side.querySelectorAll("a").forEach(a => { const n = all.find(x => x.id === +a.dataset.id) || {}; a.hidden = !((n.title || "") + n.tags + n.body).toLowerCase().includes(w); a.style.display = a.hidden ? "none" : ""; }); } });
  return [head("Notes", "Saved on this computer and included in search.", btn("New note", () => go("/notes?id=new"), "main")), h("div", { class: "split" }, h("div", { class: "panel" }, flt, side, !all.length && empty("No notes yet.")),
    h("div", { class: "panel" }, ti, h("div", { style: "margin:8px 0" }, tg), bo, h("div", { class: "row", style: "margin-top:10px" }, h("select", { "aria-label": "Insert template", onchange: e => { if (NOTE_T[e.target.value]) { bo.value += (bo.value && !bo.value.endsWith("\n") ? "\n" : "") + NOTE_T[e.target.value]; if (!ti.value) ti.value = e.target.value; dirty(); } e.target.value = ""; } }, h("option", { value: "" }, "Insert template"), Object.keys(NOTE_T).map(k => h("option", null, k))), btn("Copy", () => copy(bo.value)), btn("Export .txt", () => save((ti.value || "note").replace(/[^\w -]/g, "_") + ".txt", bo.value)), cur.id && del("note", cur.id, () => go("/notes")), st)))];
};

/* ---- links */
V.links = async p => {
  const all = await call("links"), docs = await call("docs"), cats = [...new Set(all.map(l => l.category))], e = all.find(l => l.id === +p.get("id")) || {}, edit = p.has("id");
  const f = { category: h("input", { value: e.category || "", list: "cats" }), title: h("input", { value: e.title || "" }), url: h("input", { value: e.url || "", placeholder: "https://" }), about: h("input", { value: e.about || "" }) };
  if (!edit && docs.files.some(d => d.status === "reading for search")) { const at = turn; setTimeout(() => at === turn && location.hash === "#/links" && route(), 2000); }
  return [head("Links", "Your start page. Change anything you like.", btn("Check for dead links", async () => { toast("Checking, this can take a minute"); const r = await call("check_links"); toast(`${r.filter(x => x.status === "missing").length} dead, ${r.filter(x => x.status.startsWith("unsure")).length} could not be confirmed`); route(); }), btn("Add link", () => go("/links?id=new"), "main")),
    edit && h("form", { class: "panel", onsubmit: ev => { ev.preventDefault(); act(async () => { await call("save_link", { id: e.id, category: f.category.value, title: f.title.value, url: f.url.value, about: f.about.value }); go("/links"); })(); } }, h("h2", null, e.id ? "Edit link" : "Add a link"), h("datalist", { id: "cats" }, cats.map(c => h("option", { value: c }))), h("div", { class: "cols" }, h("div", null, field("Name", f.title), field("Address", f.url)), h("div", null, field("Group", f.category), field("Description", f.about))), h("div", { class: "row" }, h("button", { class: "main" }, "Save link"), btn("Cancel", () => go("/links")), e.id && del("link", e.id, () => go("/links")))),
    h("section", { class: "panel" }, h("div", { class: "item" }, h("div", null, h("h2", null, "Document shelf"), h("p", { class: "mut small" }, "Posters and guides kept on this computer, so they open offline. Download a SANS poster once with your login, then add it here.")), btn("Add a file", async () => { const x = await call("pick_file"); if (x) { await call("doc_add", { path: x }); route(); } })),
      docs.files.length ? h("ul", { class: "list" }, docs.files.map(d => h("li", null, h("div", { class: "item" }, h("div", { class: "grow" }, docLink(d.name, 1, d.name), h("div", { class: "meta" }, `${size(d.size)}, ${d.status}`)), h("div", null, btn("Remove", async e => { if (!sure(e, "Click again to delete the file")) return; await call("doc_delete", { name: d.name }); route(); }, "quiet")))))) : h("p", { class: "mut" }, "Nothing here yet."), h("p", { class: "mut small", style: "margin:8px 0 0;overflow-wrap:anywhere" }, "You can also drop files into " + docs.folder)),
    h("div", { class: "cols" }, cats.map(c => h("section", { class: "panel" }, h("h2", null, c), h("ul", { class: "list" }, all.filter(l => l.category === c).map(l => h("li", null, h("div", { class: "item" }, h("div", { class: "grow" }, ext(l.url, l.title, { class: "t" }), h("div", { class: "meta" }, l.about), l.status === "missing" && h("div", { class: "small bad" }, "Page not found at last check"), l.status.startsWith("unsure") && h("div", { class: "small mut" }, "Could not confirm: " + l.status.slice(8)), /\.pdf($|\?)/i.test(l.url) && btn("Save to shelf", async () => { toast("Downloading"); toast("Saved " + await call("doc_save_link", { id: l.id })); route(); }, "quiet")), h("a", { class: "small", href: "#/links?id=" + l.id }, "Edit"))))))))];
};

/* ---- query library */
V.queries = async p => {
  if (p.has("id")) return queryPage(p.get("id"));
  const s = { text: "", origin: "", platform: "" }, ul = h("ul", { class: "list" }), n = h("p", { class: "mut small" }); let off = 0;
  const load = async add => { if (!add) off = 0; const t = JSON.stringify(s), d = await call("queries", Object.assign({ offset: off }, s)); if (t !== JSON.stringify(s)) return; off += d.rows.length; n.textContent = `${d.total} quer${d.total === 1 ? "y" : "ies"}`; if (!add) fill(ul, ); ul.append(...d.rows.map(q => h("li", null, h("a", { class: "t", href: "#/queries?id=" + q.id }, q.title), h("div", { class: "meta" }, h("span", { class: "tag" }, q.origin === "mine" ? "mine" : q.origin === "starter" ? "starter" : "from " + q.origin), [q.platform, q.tags].filter(Boolean).join(", "), q.template ? ", has placeholders" : ""), q.target && h("div", { class: "ex mono" }, q.target.split("\n")[0])))); more.style.display = off < d.total ? "" : "none"; if (!d.total) ul.append(empty("No queries match.")); };
  const more = btn("Show more", () => load(true)); let t;
  const pick = (k, o) => h("select", { "aria-label": k, onchange: e => { s[k] = e.target.value; load(); } }, o.map(x => h("option", { value: x[0] }, x[1])));
  await load();
  return [head("Query library", "Your own queries, starter patterns, and the SQL inside the iLEAPP and ALEAPP parsers.", btn("New query", () => go("/queries?id=new"), "main")),
    h("div", { class: "row", style: "margin-bottom:12px" }, h("div", { class: "grow" }, h("input", { type: "search", placeholder: "Table, column, app or file name, e.g. ZASSET", "aria-label": "Search queries", "data-focus": true, oninput: e => { s.text = e.target.value; clearTimeout(t); t = setTimeout(act(() => load()), 200); } })), pick("origin", [["", "All origins"], ["mine", "Mine"], ["starter", "Starter patterns"], ["iLEAPP", "iLEAPP"], ["ALEAPP", "ALEAPP"]]), pick("platform", [["", "All platforms"], ["iOS", "iOS"], ["Android", "Android"], ["SQLite", "SQLite"]])), n, h("div", { class: "panel" }, ul, more)];
};
async function queryPage(id) {
  const q = id === "new" ? { origin: "mine", body: SQL.draft && id === "new" ? SQL.text : "" } : await call("query", { id: +id }); SQL.draft = false; if (!q) return empty("That query no longer exists.");
  const mine = q.origin === "mine", F = (k, ph) => h("input", { value: q[k] || "", placeholder: ph }), f = { title: F("title"), platform: F("platform", "iOS, Android, Windows"), target: F("target", "sms.db"), tags: F("tags") }, body = h("textarea", { class: "mono", rows: 18, spellcheck: "false" }), notes = h("textarea", { rows: 4, placeholder: "Which versions you tested on, what it misses" }); body.value = q.body || ""; notes.value = q.notes || "";
  const multi = h("pre", null, q.target || "");
  return [h("p", { class: "small" }, h("a", { href: "#/queries" }, "Back to the library")), head(q.title || "New query", mine ? "" : q.origin === "starter" ? "Starter pattern. Saving makes your own copy." : `SQL from ${q.origin} (MIT licence, by the LEAPP contributors). Saving makes your own copy.`, q.source_url && ext(q.source_url, "View parser source", { class: "btn" }), btn("Copy SQL", () => copy(body.value)), btn("Open in workbench", () => { SQL.text = body.value; go("/sql"); }, "main")),
    q.template ? h("p", { class: "warn" }, "This one contains {placeholders} that the parser fills in when it runs. Read the parser source, then replace them before running it.") : null,
    !mine && q.origin !== "starter" && h("p", { class: "warn" }, "Shown as published, not tested against your data. The parser may also change values after the query runs, so check its source before relying on a column."),
    h("div", { class: "homegrid" }, h("div", { class: "panel" }, body), h("div", { class: "panel" }, field("Name", f.title), field("Platform", f.platform), mine ? field("Database or path", f.target) : q.target && h("div", { style: "margin-bottom:10px" }, h("div", { class: "small mut" }, "File the parser looks for"), multi), field("Tags", f.tags), field("Notes", notes),
      h("div", { class: "row" }, btn(mine ? "Save query" : "Save as my own", async () => { const n = await call("save_query", { id: q.id, title: f.title.value, body: body.value, platform: f.platform.value, target: f.target.value, tags: f.tags.value, notes: notes.value }); toast("Query saved"); go("/queries?id=" + n); }, "main"), q.id && (mine || q.origin === "starter") && del("query", q.id, () => go("/queries")))))];
}

/* ---- SQL workbench. State survives switching pages. */
const SQL = { text: "SELECT type, name, sql FROM sqlite_master;", db: null, view: "applied", res: null, path: "" };
const size = n => n < 1024 ? n + " bytes" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";
function grid(cols, rows, click) { return h("div", { class: "scroll tall" }, h("table", { class: "data" }, h("thead", null, h("tr", null, cols.map(c => h("th", null, c)))), h("tbody", null, rows.map((r, i) => h("tr", null, r.map((c, j) => h("td", { class: c[0] + (click && c[0] !== "null" ? " clk" : ""), title: click && c[0] !== "null" ? "Click to inspect" : null, onclick: click && c[0] !== "null" ? act(() => click(i, j, c)) : null }, c[0] === "null" ? "NULL" : c[0] === "blob" ? `BLOB ${c[2]} bytes ${c[1]}` : c[1])))))));  }
V.sql = async () => {
  const path = h("input", { value: SQL.path, class: "mono", placeholder: "Full path to a database file", "aria-label": "Database path" }), ed = h("textarea", { class: "mono", rows: 9, spellcheck: "false", "aria-label": "SQL", oninput: e => SQL.text = e.target.value }); ed.value = SQL.text;
  const out = h("div"), insp = h("div"), info = h("div"), fit = h("div"), side = h("div", null, h("div", { class: "panel mut small" }, "Tables appear here once a database is open."));
  const open = async () => { fill(info, h("p", { class: "mut" }, "Hashing and copying…")); try { SQL.db = await call("db_open", { path: path.value }); } catch (e) { SQL.db = null; fill(info, h("p", { class: "bad" }, e.message)); fill(side, ); fill(fit, ); return; } SQL.path = path.value; SQL.view = SQL.db.views.includes("applied") ? "applied" : "main"; SQL.res = null; fill(out, ); fill(insp, ); drawDb(); await match(); };
  const need = () => { if (!SQL.db) throw new Error("Open a database first."); return SQL.db.sid; };
  const inspect = async (i, j, c) => { const d = await call("db_cell", { sid: need(), row: i, col: j }); fill(insp, h("div", { class: "panel" }, h("div", { class: "item" }, h("h2", null, `Row ${i + 1}, ${SQL.res.columns[j]}`), h("div", null, btn("Copy value", () => copy(c[0] === "blob" ? d.hex : c[1]), "quiet"), btn("Close", () => fill(insp, ), "quiet"))), /^(int|real)$/.test(c[0]) && timeTable(c[1], false), c[0] !== "int" && c[0] !== "real" && decoded(d.decoded))); insp.scrollIntoView({ block: "nearest" }); };
  const drawRes = () => { const r = SQL.res; if (!r) return; fill(out, h("div", { class: "panel" }, h("p", { class: "mut small" }, `${r.rows.length}${r.more ? "+ (first 1,000 shown, export for all)" : ""} rows in ${r.ms} ms. Click a value to decode it.`), r.columns.length ? grid(r.columns, r.rows, inspect) : empty("The statement returned nothing."))); };
  const run = async () => { fill(insp, ); try { SQL.res = await call("db_run", { sid: need(), sql: ed.value, view: SQL.view }); SQL.ran = ed.value; drawRes(); } catch (e) { fill(out, h("p", { class: "bad panel" }, e.message)); } };
  ed.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); } };
  const cmp = async () => { const r = await call("db_compare", { sid: need(), sql: ed.value }); fill(insp, ); fill(out, h("div", { class: "panel" }, h("h2", null, "With and without the pending changes"), h("p", null, `${r.applied} rows with the side file applied, ${r.main} rows in the main file alone.`), !r.n_applied && !r.n_main && h("p", { class: "good" }, "Both versions return the same rows."), r.n_applied ? [h("h3", null, `Only when applied (${r.n_applied}): added or changed recently`), grid(r.columns, r.only_applied)] : null, r.n_main ? [h("h3", null, `Only in the main file (${r.n_main}): since deleted or changed`), grid(r.columns, r.only_main)] : null)); };
  const gap = async t => { const g = await call("db_gaps", { sid: need(), table: t, view: SQL.view }); fill(insp, ); fill(out, h("div", { class: "panel" }, h("h2", null, "Missing rowids in " + t), h("p", null, `${g.count} rows, rowid ${g.min ?? "-"} to ${g.max ?? "-"}. ${g.missing} missing in between.` + (g.sequence !== null ? ` AUTOINCREMENT reached ${g.sequence}` + (g.after_last ? `, so ${g.after_last} more are missing after the last row.` : ".") : "")), h("p", { class: "warn" }, "A gap is a lead, not proof of deletion. Failed inserts, sync and app clean-up leave gaps too."), g.gaps.length ? grid(["first missing", "last missing", "how many"], g.gaps.map(r => r.map(x => ["int", String(x)]))) : null)); };
  const record = async () => { need(); if (!SQL.res) throw new Error("Run the query first."); go("/reports?id=" + await call("report_create", { sid: need(), sql: SQL.ran, view: SQL.res.view })); };
  const drawDb = () => { const d = SQL.db; if (!d) return; const names = Object.keys(d.side);
    fill(info, h("div", { class: "small" }, h("div", null, h("b", null, d.name), `, ${size(d.size)}. SHA-256 `, h("span", { class: "mono", style: "overflow-wrap:anywhere" }, d.hashes.sha256)), h("div", { class: "mut" }, Object.entries(d.header).map(([k, v]) => `${k}: ${v}`).join(". ") + ".")),
      names.length ? h("p", { class: "warn", style: "margin-top:10px" }, `Found a ${names.join(" and ")} file beside this database, holding changes not yet written to the main file. `, h("select", { "aria-label": "Version to query", onchange: e => { SQL.view = e.target.value; act(match)(); } }, h("option", { value: "applied", selected: SQL.view === "applied" }, "Query with it applied"), h("option", { value: "main", selected: SQL.view === "main" }, "Query the main file only"))) : d.header["Journal mode in header"] === "WAL" ? h("p", { class: "warn", style: "margin-top:10px" }, `This database uses a -wal file, and there is none beside it. If the extraction has ${d.name}-wal, export it to the same folder and open this again, or you may miss recent and deleted records.`) : null);
    const flt = h("input", { placeholder: "Filter tables and columns", "aria-label": "Filter tables", style: "margin-bottom:8px", oninput: e => { const w = e.target.value.toLowerCase(); box.childNodes.forEach(n => n.style.display = n.dataset.k.includes(w) ? "" : "none"); } });
    const qn = n => '"' + n.replace(/"/g, '""') + '"', box = h("div", { class: "tall scroll" }, d.schema.map(t => h("details", { "data-k": (t.name + " " + t.columns.map(c => c[0]).join(" ")).toLowerCase() }, h("summary", null, t.name, t.type === "view" ? h("span", { class: "mut small" }, " view") : ""), h("div", { class: "row" }, btn("Show rows", () => { ed.value = SQL.text = `SELECT rowid, * FROM ${qn(t.name)} LIMIT 200;`; if (t.type === "view" || /without\s+rowid/i.test(t.sql || "")) ed.value = SQL.text = `SELECT * FROM ${qn(t.name)} LIMIT 200;`; return run(); }, "quiet"), t.type === "table" && btn("Missing rowids", () => gap(t.name), "quiet"), btn("Copy schema", () => copy(t.sql || ""), "quiet")), t.error && h("div", { class: "small bad" }, t.error), h("div", { class: "mono small" }, t.columns.map(c => h("div", null, c[0], " ", h("span", { class: "mut" }, c[1])))))));
    fill(side, h("div", { class: "panel" }, h("h2", null, `${d.schema.length} table${d.schema.length === 1 ? "" : "s"} and views`), flt, box)); };
  const use = async q => { const d = await call("query", { id: q.id }); ed.value = SQL.text = d.body; fill(insp, ); ed.scrollIntoView({ block: "nearest" }); };
  const drawFit = () => { const m = SQL.fit; if (!m || !SQL.db) return;
    const row = (q, extra) => h("div", { "data-k": q.title.toLowerCase() }, h("button", { class: "pick", type: "button", onclick: act(() => use(q)) }, q.title, h("div", { class: "mut small" }, q.origin === "mine" ? "mine" : q.origin, q.tables ? ": " + q.tables.join(", ") : ""), extra));
    const doubt = q => q.doubts.length ? h("div", { class: "small bad" }, `Check: ${q.doubts.map(x => '"' + x + '"').join(", ")} is not a column here, so SQLite would treat it as text`) : null;
    const named = m.fits.filter(q => q.named), other = m.fits.filter(q => !q.named), box = h("div", { class: "scroll", style: "max-height:44vh" }, named.map(q => row(q, doubt(q))), other.length ? h("h3", null, "Written for another file, but fit this one") : null, other.map(q => row(q, doubt(q))));
    const flt = h("input", { placeholder: "Filter these queries", "aria-label": "Filter matching queries", style: "margin-bottom:8px", oninput: e => box.querySelectorAll("[data-k]").forEach(n => n.style.display = n.dataset.k.includes(e.target.value.toLowerCase()) ? "" : "none") });
    fill(fit, h("div", { class: "panel" }, h("h2", null, `${m.fits.length} library quer${m.fits.length === 1 ? "y fits" : "ies fit"}`), h("p", { class: "mut small" }, "Every table and column they name exists here. That means they will run, not that they are right for this version."), m.fits.length > 6 && flt, box,
      m.manual.length ? h("details", null, h("summary", { class: "small" }, `${m.manual.length} for this file need values filled in`), m.manual.map(q => row(q))) : null,
      m.misses.length ? h("details", null, h("summary", { class: "small" }, `${m.misses.length} for this file don't fit this version`), m.misses.map(q => row(q, h("div", { class: "small mut" }, q.why)))) : null)); };
  const match = async () => { SQL.fit = null; fill(fit, h("p", { class: "mut small" }, "Matching the query library…")); try { SQL.fit = await call("db_match", { sid: need(), view: SQL.view }); drawFit(); } catch (e) { fill(fit, h("p", { class: "bad small" }, e.message)); } };
  drawDb(); drawFit(); drawRes();
  return [head("SQL workbench", "The original is hashed and copied. Queries run read-only on the copy."), h("div", { class: "panel" }, h("div", { class: "row" }, h("div", { class: "grow" }, path), btn("Browse", async () => { const f = await call("pick_file"); if (f) { path.value = f; await open(); } }), btn("Open database", open, "main")), h("div", { style: "margin-top:10px" }, info)),
    h("div", { class: "split" }, h("div", null, fit, side), h("div", null, h("div", { class: "panel" }, ed, h("div", { class: "row", style: "margin-top:10px" }, btn("Run", run, "main"), h("span", { class: "mut small" }, "Ctrl+Enter"), btn("Compare with and without WAL", cmp), btn("Export CSV", async () => { save((SQL.db ? SQL.db.name : "query") + ".csv", "\ufeff" + await call("db_export", { sid: need(), sql: ed.value, view: SQL.view }), "text/csv"); }), btn("Save to library", () => { SQL.draft = true; go("/queries?id=new"); }), btn("Make validation report", record))), out, insp))];
};

/* ---- validation reports */
V.reports = async p => {
  if (!p.has("id")) { const all = await call("reports"); return [head("Validation reports", "Hashes, query and results are captured by the app. You add the comparison and the conclusion."), h("div", { class: "panel" }, all.length ? h("ul", { class: "list" }, all.map(r => h("li", null, h("a", { class: "t", href: "#/reports?id=" + r.id }, r.title), h("div", { class: "meta" }, "Changed " + when(r.updated))))) : h("p", null, "None yet. Open a database in the ", h("a", { href: "#/sql" }, "SQL workbench"), ", run a query and choose Make validation report."))]; }
  const r = await call("report_get", { id: +p.get("id") }), d = r.data.facts, t = r.data.text, ti = h("input", { value: r.title, "aria-label": "Title", style: "font-size:18px;font-weight:600" }), st = h("span", { class: "mut small", role: "status" }), f = {}; let timer, busy = Promise.resolve();
  const KEEP = ["examiner", "lab"], fresh = !Object.keys(t).length;
  for (const [k] of r.fields) { const v = t[k] || (fresh && KEEP.includes(k) && localStorage["rep_" + k]) || ""; f[k] = k === "outcome" ? h("select", null, ["", "Supported", "Partly supported", "Not supported", "Inconclusive"].map(o => h("option", { value: o, selected: o === v }, o || "Choose"))) : ["question", "tool_result", "second_result", "test", "conclusion", "limits"].includes(k) ? h("textarea", { rows: 3 }) : h("input"); if (k !== "outcome") f[k].value = v; }
  const put = () => { clearTimeout(timer); timer = 0; const text = Object.fromEntries(Object.entries(f).map(([k, e]) => [k, e.value])); KEEP.forEach(k => localStorage["rep_" + k] = text[k]); const title = ti.value; return busy = busy.then(async () => { try { await call("report_save", { id: r.id, title, text }); st.textContent = "Saved"; } catch (e) { st.textContent = "Not saved: " + e.message; throw e; } finally { if (!timer) unsaved.delete(flush); } }).catch(e => { busy = Promise.resolve(); throw e; }); };
  const flush = () => { if (timer) put().catch(() => { }); }, dirty = () => { st.textContent = "Saving…"; unsaved.add(flush); clearTimeout(timer); timer = setTimeout(() => put().catch(() => { }), 400); };
  for (const e of [ti, ...Object.values(f)]) { e.addEventListener("input", dirty); e.addEventListener("blur", () => timer && put().catch(() => { })); }
  const lab = Object.fromEntries(r.fields), F = (...ks) => ks.map(k => field(lab[k], f[k]));
  return [h("p", { class: "small" }, h("a", { href: "#/reports" }, "Back to all reports")), head("Validation report", "Saves as you type. Blank fields print as “Not recorded”.", st, btn("Download HTML", async () => { await put(); save(ti.value.replace(/[^\w -]/g, "_") + ".html", await call("report_html", { id: r.id }), "text/html"); }), btn("Preview and print", async () => { const w = window.open("about:blank"); try { await put(); w.location = "/report/" + r.id; } catch (e) { w.close(); throw e; } }, "main"), del("report", r.id, () => go("/reports"))),
    !d.unchanged && h("p", { class: "warn" }, "The evidence file did not match its earlier hash when this was made."),
    h("div", { class: "cols" }, h("div", null, h("div", { class: "panel" }, ti, h("div", { style: "height:10px" }), F("case", "examiner", "lab", "exhibit", "device", "path", "question")), h("div", { class: "panel" }, h("h2", null, "Tool result being checked"), F("tool", "tool_result"))),
      h("div", null, h("div", { class: "panel" }, h("h2", null, "Corroboration"), F("second", "second_result", "test")), h("div", { class: "panel" }, h("h2", null, "Conclusion"), F("outcome", "conclusion", "limits")))),
    h("div", { class: "panel", style: "margin-top:16px" }, h("h2", null, "Captured facts"), h("p", { class: "small" }, `${d.file}, ${size(d.size)}, ${d.total} rows, run ${d.made}. SHA-256 `, h("span", { class: "mono", style: "overflow-wrap:anywhere" }, d.hashes.sha256)), h("pre", null, d.sql), d.columns.length ? h("div", { style: "margin-top:12px" }, grid(d.columns, d.rows)) : null, d.total > d.rows.length && h("p", { class: "mut small" }, `The report holds the first ${d.rows.length} rows. Attach the CSV export for the rest: its hash is in the report.`))];
};

/* ---- artifacts and cards */
V.artifacts = async p => {
  if (p.has("id")) { const a = await call("artifact", { id: +p.get("id") }); return [h("p", { class: "small" }, h("a", { href: "#/artifacts" }, "Back to all artifacts")), head(a.name, `${a.platform}, ${a.category}`, ext(a.source_url, "View parser source", { class: "btn" })), h("div", { class: "homegrid" }, h("div", { class: "panel" }, a.description && h("p", null, a.description), h("h3", null, "Where the parser looks"), h("pre", null, a.paths || "Not listed"), a.notes && [h("h3", null, "Parser author's notes"), h("p", { style: "white-space:pre-wrap" }, a.notes)], h("p", { class: "mut small", style: "margin-top:12px" }, "From the LEAPP project, MIT licence.", a.author ? " Author: " + a.author : "")), h("div", { class: "panel" }, h("h2", null, "SQL in this parser"), a.queries.length ? h("ul", { class: "list" }, a.queries.map(q => h("li", null, h("a", { href: "#/queries?id=" + q.id }, q.title)))) : h("p", { class: "mut" }, "None. It reads another file type or builds its SQL in code.")))]; }
  const s = { text: "", platform: "" }, ul = h("ul", { class: "list" }), n = h("p", { class: "mut small" }); let off = 0, t;
  const load = async add => { if (!add) off = 0; const k = JSON.stringify(s), d = await call("artifacts", Object.assign({ offset: off }, s)); if (k !== JSON.stringify(s)) return; off += d.rows.length; n.textContent = `${d.total} artifacts`; if (!add) fill(ul, ); ul.append(...d.rows.map(a => h("li", null, h("a", { class: "t", href: "#/artifacts?id=" + a.id }, a.name), h("div", { class: "meta" }, h("span", { class: "tag" }, a.platform), a.category), h("div", { class: "ex" }, a.description), h("div", { class: "ex mono" }, (a.paths || "").split("\n").slice(0, 3).map(x => h("div", null, x)))))); if (!d.total) ul.append(empty("No artifacts match.")); more.style.display = off < d.total ? "" : "none"; };
  const more = btn("Show more", () => load(true)); await load();
  return [head("Artifact finder", "What an iOS or Android file holds and where it lives, taken from the LEAPP parsers."), h("div", { class: "row", style: "margin-bottom:12px" }, h("div", { class: "grow" }, h("input", { type: "search", "aria-label": "Search artifacts", "data-focus": true, placeholder: "App, file name or topic, e.g. DataUsage.sqlite", oninput: e => { s.text = e.target.value; clearTimeout(t); t = setTimeout(act(() => load()), 200); } })), h("select", { "aria-label": "Platform", onchange: e => { s.platform = e.target.value; load(); } }, [["", "Both platforms"], ["iOS", "iOS"], ["Android", "Android"]].map(x => h("option", { value: x[0] }, x[1])))), n, h("div", { class: "panel" }, ul, more)];
};
V.cards = () => {
  const secs = CARDS.map(([t, note, cols, rows]) => h("section", { class: "panel" }, h("h2", null, t), note && h("p", { class: "mut small" }, note), h("div", { class: "scroll" }, h("table", null, h("thead", null, h("tr", null, cols.map(c => h("th", null, c)))), h("tbody", null, rows.map(r => h("tr", null, r.map((c, i) => h("td", { class: /[\\/]\w.*[\\/.]/.test(c) && i ? "mono" : "", style: "overflow-wrap:anywhere" }, c)))))))));
  return [head("Quick reference", "Starting points to verify, not citations."), h("div", { style: "margin-bottom:14px;max-width:480px" }, h("input", { type: "search", "aria-label": "Filter reference cards", placeholder: "Filter, e.g. 4624, USB, epoch", "data-focus": true, oninput: e => { const w = e.target.value.toLowerCase(); secs.forEach(s => { const hit = s.querySelector("h2").textContent.toLowerCase().includes(w); let any = false; s.querySelectorAll("tbody tr").forEach(r => { const ok = hit || r.textContent.toLowerCase().includes(w); r.style.display = ok ? "" : "none"; any = any || ok; }); s.style.display = any ? "" : "none"; }); } })), ...secs];
};

/* ---- timestamps */
const T0 = 978393600000000000n, likely = r => r.filter(x => x.ns > T0 && x.ns < BigInt(Date.now()) * 1000000n + 63072000000000000n);
const ZONES = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"];
const zone = () => localStorage.zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
function timeTable(text, all) {
  const r = TS.decode(text), l = all ? r : likely(r); if (!l.length) return h("p", { class: "mut" }, r.length ? "No reading gives a date from 2001 to two years from now. Show unlikely dates to see the rest." : "That doesn't match any known format.");
  return h("div", { class: "scroll" }, h("table", null, h("thead", null, h("tr", null, ["Format", "UTC", "Local: " + zone(), ""].map(x => h("th", null, x)))), h("tbody", null, l.map(x => h("tr", null, h("td", null, x.name, h("div", { class: "mut small" }, x.where)), h("td", { class: "mono" }, x.tz === "local" ? [TS.iso(x.ns), h("div", { class: "mut small" }, "as stored, no zone recorded")] : TS.iso(x.ns)), h("td", { class: "mono" }, x.tz === "local" ? "not converted" : TS.inZone(x.ns, zone())), h("td", null, btn("Copy", () => copy(TS.iso(x.ns) + (x.tz === "local" ? "" : " UTC") + " (" + x.name + ")"), "quiet"), x.sql && btn("SQL", () => copy(x.sql), "quiet")))))));
}
const TM = { text: "", all: false, batch: "", fmt: "cocoa_s", enc: "" };
V.time = () => {
  const inp = h("input", { class: "big", value: TM.text, "aria-label": "Value to decode", "data-focus": true, placeholder: "Number, hex, UUID, Discord or TikTok ID, or a date" }), out = h("div"), enc = h("input", { class: "mono", value: TM.enc, placeholder: "2024-01-15 13:45:00 -05:00", "aria-label": "Date to convert" }), eout = h("div"), ba = h("textarea", { class: "mono", rows: 7, placeholder: "One value per line" }), bout = h("pre", null, " "), fm = h("select", { "aria-label": "Format" }, TS.NUM.map(n => h("option", { value: n[0], selected: n[0] === TM.fmt }, n[1]))); ba.value = TM.batch;
  const d1 = () => { TM.text = inp.value; fill(out, inp.value.trim() ? timeTable(inp.value, TM.all) : empty("Every plausible reading is listed, so you can see which ones fit the context.")); };
  const d2 = () => { TM.enc = enc.value; const p = TS.parseText(enc.value); fill(eout, !enc.value.trim() ? "" : !p ? h("p", { class: "bad" }, "Write it as YYYY-MM-DD hh:mm:ss, with an offset like -05:00 if it isn't UTC.") : h("div", { class: "scroll" }, h("p", { class: "small mut" }, "Read as " + TS.iso(p.ns) + " UTC"), h("table", null, TS.encode(p.ns).map(r => h("tr", null, h("td", null, r.name), h("td", { class: "mono" }, r.value), h("td", null, btn("Copy", () => copy(r.value), "quiet"))))))); };
  const bt = () => ba.value.split(/\r?\n/).map(v => { v = v.trim(); let n = null; try { n = v ? TS.fromNumber(fm.value, v) : null; } catch (e) { } const i = n === null ? null : TS.iso(n); return v ? v + "\t" + (i || "not a valid value") : ""; }).join("\n");
  const d3 = () => { TM.batch = ba.value; TM.fmt = fm.value; bout.textContent = bt() || " "; };
  inp.oninput = d1; enc.oninput = d2; ba.oninput = fm.onchange = d3; d1(); d2(); d3();
  return [head("Timestamps", "Calculated here in the app with exact integer maths. Nothing is sent anywhere.", h("label", { class: "check" }, "Local zone", h("select", { onchange: e => { localStorage.zone = e.target.value; d1(); } }, [...new Set(["UTC", zone(), ...ZONES])].map(z => h("option", { selected: z === zone() }, z))))),
    h("div", { class: "panel" }, inp, h("div", { style: "margin:10px 0" }, h("label", { class: "check" }, h("input", { type: "checkbox", checked: TM.all, onchange: e => { TM.all = e.target.checked; d1(); } }), "Show unlikely dates")), out),
    h("div", { class: "cols" }, h("div", { class: "panel" }, h("h2", null, "Date to every format"), h("p", { class: "mut small" }, "Useful for finding a known event in raw data."), enc, eout), h("div", { class: "panel" }, h("h2", null, "Convert a column"), field("Format", fm), ba, h("div", { style: "margin:10px 0" }, btn("Copy as table", () => copy(bt()))), bout))];
};

/* ---- toolbox */
function tree(v, k) { const lab = k === undefined ? "" : k + ": "; if (v && typeof v === "object") { const e = Object.entries(v); return h("details", { open: k === undefined || e.length < 12 }, h("summary", null, lab + (Array.isArray(v) ? `list of ${e.length}` : `${e.length} item${e.length === 1 ? "" : "s"}`)), e.map(([a, b]) => tree(b, a))); } return h("div", { class: "mono", style: "margin-left:14px;overflow-wrap:anywhere;white-space:pre-wrap" }, h("b", null, lab), String(v)); }
const proto = f => f.map(x => x.type === "message" ? h("details", { open: true }, h("summary", { class: "mono" }, `${x.field}: message, ${x.length} bytes`), proto(x.value)) : h("div", { class: "mono", style: "margin-left:14px;overflow-wrap:anywhere;white-space:pre-wrap" }, h("b", null, x.field + ": "), x.value, h("span", { class: "mut" }, `  ${x.type}` + (x.float ? `, as float ${x.float}` : "") + (x.signed ? `, signed ${x.signed}` : ""))));
const decoded = l => h("div", null, l.map(d => d.name === "Size" ? h("p", { class: "mut small" }, d.text) : h("details", { open: d.name !== "Hex" }, h("summary", null, d.name), d.tree !== undefined ? tree(d.tree) : d.proto ? proto(d.proto) : d.inner ? decoded(d.inner) : h("pre", null, d.text))));
const luhn = s => [...s].reverse().reduce((a, c, i) => { let n = +c; if (i % 2) { n *= 2; if (n > 9) n -= 9; } return a + n; }, 0) % 10;
V.tools = () => {
  const dt = h("textarea", { class: "mono", rows: 6, placeholder: "Paste hex, Base64 or text", "aria-label": "Data to decode" }), dm = h("select", { "aria-label": "Input type" }, [["auto", "Detect input"], ["hex", "Hex"], ["base64", "Base64"], ["text", "Plain text"]].map(o => h("option", { value: o[0] }, o[1]))), dout = h("div", { style: "margin-top:12px" });
  const show = r => fill(dout, h("p", { class: "small mut" }, "Read as " + r.how), decoded(r.decoded));
  const hp = h("input", { class: "mono", placeholder: "Full path to a file", "aria-label": "File path" }), he = h("input", { class: "mono", placeholder: "Expected hash (optional)", "aria-label": "Expected hash" }), hout = h("div", { style: "margin-top:12px" });
  const hash = async () => { fill(hout, h("p", { class: "mut" }, "Hashing…")); try { const r = await call("hash_path", { path: hp.value }), x = he.value.replace(/\s/g, "").toLowerCase(); fill(hout, h("p", { class: "small" }, `${r.name}, ${r.size} bytes. `, r.type.length ? "Signature: " + r.type.join(", ") : "Signature not recognised"), x ? h("p", { class: [r.md5, r.sha1, r.sha256].includes(x) ? "good" : "bad" }, [r.md5, r.sha1, r.sha256].includes(x) ? "Match" : "No match") : "", h("pre", null, `MD5      ${r.md5}\nSHA-1    ${r.sha1}\nSHA-256  ${r.sha256}`), btn("Copy", () => copy(`${r.name}\nMD5 ${r.md5}\nSHA-1 ${r.sha1}\nSHA-256 ${r.sha256}`), "quiet")); } catch (e) { fill(hout, h("p", { class: "bad" }, e.message)); } };
  const co = h("input", { class: "mono", "aria-label": "Coordinates", placeholder: "40.7128, -74.0060  or  40°42'46\"N 74°0'22\"W  or  E7" }), cout = h("div", { style: "margin-top:10px" });
  co.oninput = () => { const c = coords(co.value); if (!co.value.trim()) return fill(cout, ); if (!c) return fill(cout, h("p", { class: "bad" }, "Could not read two valid coordinates.")); const [a, b] = c, dms = (v, p, n) => { const s = Math.round(Math.abs(v) * 3600000), sec = (s % 60000) / 1000; return `${Math.floor(s / 3600000)}°${Math.floor(s % 3600000 / 60000)}'${sec.toFixed(3)}"${v < 0 ? n : p}`; }; fill(cout, h("pre", null, `Decimal  ${a}, ${b}\nDMS      ${dms(a, "N", "S")} ${dms(b, "E", "W")}\nE7       ${Math.round(a * 1e7)}, ${Math.round(b * 1e7)}`), h("p", { class: "small", style: "margin-top:8px" }, ext(`https://www.openstreetmap.org/?mlat=${a}&mlon=${b}#map=17/${a}/${b}`, "Open in OpenStreetMap"), h("span", { class: "mut" }, "  This sends the location to that website."))); };
  const im = h("input", { class: "mono", "aria-label": "IMEI or ICCID", placeholder: "IMEI or ICCID" }), iout = h("p", { class: "small", style: "margin-top:10px" });
  im.oninput = () => { const s = im.value.replace(/[\s-]/g, ""); iout.className = "small"; if (!s) return iout.textContent = ""; if (!/^\d+$/.test(s)) return iout.textContent = "Digits only."; const ck = luhn(s) === 0, full = d => (10 - luhn(d + "0")) % 10; if (s.length === 14) iout.textContent = `IMEI without its check digit. The check digit is ${full(s)}, giving ${s + full(s)}.`; else if (s.length === 15) iout.textContent = ck ? `Valid IMEI check digit. Type Allocation Code ${s.slice(0, 8)}.` : `Fails the IMEI check. The last digit should be ${full(s.slice(0, 14))}. (An IMSI is also 15 digits and has no check digit.)`; else if (s.length === 16) iout.textContent = `16 digits suggests an IMEISV, which has no check digit. Software version ${s.slice(14)}. IMEI is ${s.slice(0, 14) + full(s.slice(0, 14))}.`; else if (/^89\d{16,18}$/.test(s)) iout.textContent = ck ? "Valid ICCID check digit." : "Fails the ICCID check digit. Some carriers print the number without it."; else iout.textContent = "Not the length of an IMEI (14 to 16) or ICCID (18 to 20, starting 89)."; };
  const r1 = h("textarea", { class: "mono", rows: 6, "aria-label": "List A", placeholder: "List A" }), r2 = h("textarea", { class: "mono", rows: 6, "aria-label": "List B", placeholder: "List B" }), rout = h("div", { style: "margin-top:10px" });
  const lines = e => e.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  return [head("Toolbox", "Small checks that run on this computer."), h("div", { class: "panel" }, h("h2", null, "Decode data"), h("p", { class: "mut small" }, "Unpacks property lists, NSKeyedArchiver, protobuf, gzip, text and numbers."), dt, h("div", { class: "row", style: "margin-top:10px" }, dm, btn("Decode", async () => show(await call("decode_text", { text: dt.value, mode: dm.value })), "main"), btn("Decode a file", async () => { const f = await call("pick_file"); if (f) show(await call("decode_file", { path: f })); })), dout),
    h("div", { class: "cols" }, h("div", { class: "panel" }, h("h2", null, "Hash and identify a file"), hp, h("div", { style: "margin:8px 0" }, he), h("div", { class: "row" }, btn("Browse", async () => { const f = await call("pick_file"); if (f) { hp.value = f; await hash(); } }), btn("Hash file", hash, "main")), hout), h("div", { class: "panel" }, h("h2", null, "Coordinates"), co, cout), h("div", { class: "panel" }, h("h2", null, "IMEI and ICCID check"), im, iout),
      h("div", { class: "panel" }, h("h2", null, "Compare two tools' output"), h("p", { class: "mut small" }, "Paste one ID or value per line from each tool."), h("div", { class: "row", style: "align-items:stretch" }, h("div", { class: "grow" }, r1), h("div", { class: "grow" }, r2)), h("div", { style: "margin-top:10px" }, btn("Compare", () => { const c = l => l.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map()), a = c(lines(r1)), b = c(lines(r2)), diff = (x, y) => [...x].flatMap(([k, n]) => { const d = n - (y.get(k) || 0); return d > 0 ? [k + (d > 1 ? `  (x${d})` : "")] : []; }), oa = diff(a, b), ob = diff(b, a); fill(rout, oa.length || ob.length ? h("pre", null, `Only in A (${oa.length}):\n${oa.join("\n") || "-"}\n\nOnly in B (${ob.length}):\n${ob.join("\n") || "-"}`) : h("p", { class: "good" }, "Both lists hold the same values, in any order.")); }, "main")), rout))];
};
function coords(s) {
  const n = [...s.matchAll(/([NSEW])?\s*(-?\d+(?:\.\d+)?)\s*(?:[°d]\s*(?:(\d+(?:\.\d+)?)\s*['′m]\s*(?:(\d+(?:\.\d+)?)\s*(?:"|″|''|s)?)?)?)?\s*([NSEW])?/gi)]; if (n.length !== 2) return null;
  let v = n.map(m => { let x = Math.abs(+m[2]) + (+m[3] || 0) / 60 + (+m[4] || 0) / 3600; const d = (m[1] || m[5] || "").toUpperCase(); return [m[2].startsWith("-") || d === "S" || d === "W" ? -x : x, d]; });
  if (/[EW]/.test(v[0][1]) && /[NS]/.test(v[1][1])) v.reverse(); let [a, b] = v.map(x => x[0]);
  if (!/[.°]/.test(s) && (Math.abs(a) > 180 || Math.abs(b) > 180)) { a /= 1e7; b /= 1e7; }
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [+a.toFixed(8), +b.toFixed(8)] : null;
}

/* ---- sources and backup */
V.sources = async () => {
  const ss = await call("sources"), d = await call("home"), n = h("input"), u = h("input", { placeholder: "https://" }), fo = h("input"), file = h("input", { type: "file", accept: ".json", "aria-label": "Backup file" });
  return [head("Sources and backup", "This app goes online only when you press a button.", btn("Check feeds now", () => refresh("refresh")), btn("Build the archive", () => refresh("archive"), "main")),
    h("p", { class: "warn" }, "Feeds usually carry only the latest posts. Building the archive walks back through each blog's older posts, pausing a second between requests, so search covers them too. Copies stay on this computer for your own searching."),
    h("div", { class: "panel" }, h("div", { class: "scroll" }, h("table", null, h("thead", null, h("tr", null, ["Source", "Covers", "Posts", "Status", ""].map(x => h("th", null, x)))), h("tbody", null, ss.map(s => h("tr", null, h("td", null, ext(s.url, s.name)), h("td", { class: "mut" }, s.focus), h("td", null, s.n), h("td", { class: s.checked && !s.ok ? "bad" : "mut" }, s.enabled ? s.status : "turned off", s.checked ? h("div", { class: "small mut" }, when(s.checked)) : ""), h("td", null, h("div", { class: "row" }, btn("Archive", () => refresh("archive", [s.id]), "quiet"), btn(s.enabled ? "Turn off" : "Turn on", async () => { await call("save_source", Object.assign({}, { id: s.id, name: s.name, url: s.url, focus: s.focus, enabled: s.enabled ? 0 : 1 })); route(); }, "quiet"), btn("Remove", async e => { if (!sure(e, "Click again to remove")) return; await call("delete_source", { id: s.id }); route(); }, "quiet"))))))))),
    h("div", { class: "cols" }, h("form", { class: "panel", onsubmit: e => { e.preventDefault(); act(async () => { const id = await call("save_source", { name: n.value, url: u.value, focus: fo.value }); await refresh("refresh", [id]); route(); })(); } }, h("h2", null, "Add a blog"), field("Name", n), field("Blog or feed address", u), field("Covers", fo), h("button", { class: "main" }, "Add and find its feed")),
      h("div", { class: "panel" }, h("h2", null, "LEAPP library"), h("p", null, `${d.library.queries} queries and ${d.library.artifacts} artifacts, as of ${d.library.built}.`), h("p", { class: "mut small" }, "Updating downloads the current iLEAPP and ALEAPP source from GitHub and reads it as text. None of it is run. Your own queries are not touched."), btn("Update from GitHub", async () => { toast("Downloading, this can take a few minutes"); const v = await call("update_library"); toast(`Library updated: ${v.queries} queries`); route(); })),
      h("div", { class: "panel" }, h("h2", null, "Backup"), h("p", null, "Pins, notes, reports, links, sources and your own queries in one file. Restoring adds what is missing and never overwrites. The web version reads and writes the same file."), h("p", { class: "mut small" }, d.backed ? "Last backup: " + when(d.backed) + "." : "No backup made yet."), h("div", { class: "row" }, btn("Download backup", async () => { save(`dfir-dashboard-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await call("backup"), null, 1), "application/json"); await call("backed_up"); route(); }, "main")), h("h3", null, "Restore"), file, " ", btn("Restore", async () => { if (!file.files[0]) throw new Error("Choose a backup file first."); let j; try { j = JSON.parse(await file.files[0].text()); } catch (e) { throw new Error("That file isn't a valid backup."); } const c = await call("restore", { data: j }); toast(`${c} item${c === 1 ? "" : "s"} added`); route(); }), h("p", { class: "mut small", style: "margin-top:12px;overflow-wrap:anywhere" }, "Everything is stored in " + d.data)))];
};
route(); call("job").then(j => j.running && poll()).catch(() => { });

// Read-only SQLite workbench. The file you pick is read, hashed and copied into memory.
// Queries only ever touch the copy. With a -wal or -journal file there are two copies: one with it applied, one without.
const PRAGMAS = new Set("table_info table_xinfo table_list index_list index_info index_xinfo foreign_key_list database_list page_count page_size freelist_count user_version application_id schema_version encoding journal_mode auto_vacuum quick_check integrity_check compile_options collation_list function_list".split(" "));
const NO_ARG = new Set("user_version application_id schema_version encoding journal_mode auto_vacuum page_size".split(" "));
const ROW_LIMIT = 1000, MAX = 1.5 * 2 ** 30;
export const hex = (b, sep = "") => Array.from(b, x => x.toString(16).padStart(2, "0")).join(sep);
const q = n => '"' + n.replace(/"/g, '""') + '"', strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function repr(v) { // the same text Python gives, so both versions export identical files
  if (Number.isNaN(v)) return "nan"; if (!Number.isFinite(v)) return v < 0 ? "-inf" : "inf";
  if (v === 0) return Object.is(v, -0) ? "-0.0" : "0.0";
  const [m, e] = v.toExponential().split("e"), x = +e, neg = m[0] === "-", d = m.replace(/[-.]/g, "");
  let s; if (x < -4 || x >= 16) s = d[0] + (d.length > 1 ? "." + d.slice(1) : "") + "e" + (x < 0 ? "-" : "+") + String(Math.abs(x)).padStart(2, "0");
  else if (x < 0) s = "0." + "0".repeat(-x - 1) + d; else s = d.length <= x + 1 ? d.padEnd(x + 1, "0") + ".0" : d.slice(0, x + 1) + "." + d.slice(x + 1);
  return (neg ? "-" : "") + s;
}
// Inside this file a value is null, a BigInt, {f: number}, a string, or bytes. Integers never pass through a rounded number.
const cell = v => v === null ? ["null", ""] : typeof v === "bigint" ? ["int", String(v)] : v instanceof Uint8Array ? ["blob", hex(v.subarray(0, 48)), v.length]
  : typeof v === "object" ? ["real", repr(v.f)] : ["text", v.length <= 4000 ? v : v.slice(0, 4000).replace(/[\ud800-\udbff]$/, "") + "…", v.length];
const plain = v => v === null ? "" : typeof v === "bigint" ? String(v) : v instanceof Uint8Array ? hex(v) : typeof v === "object" ? repr(v.f) : v;
const key = r => r.map(v => v === null ? "n" : (typeof v === "bigint" ? "i" : v instanceof Uint8Array ? "b" : typeof v === "object" ? "f" : "t") + JSON.stringify(plain(v))).join("|");

export async function hashFile(file, make, step = 8 << 20) { // reads in pieces, so any size works
  const hs = await Promise.all([make.createMD5(), make.createSHA1(), make.createSHA256()]); hs.forEach(h => h.init());
  for (let o = 0; o < file.size; o += step) { const b = new Uint8Array(await file.slice(o, o + step).arrayBuffer()); hs.forEach(h => h.update(b)); }
  const [md5, sha1, sha256] = hs.map(h => h.digest("hex")); return { md5, sha1, sha256 };
}

let serial = 0;
export class Evidence {
  static async open(files, S, make) {
    const e = new Evidence(); e.S = S; e.c = S.capi; e.make = make; e.cons = {}; e.side = {}; e.files = {};
    files = files.filter(f => !/-shm$/i.test(f.name)); // SQLite rebuilds that one itself
    const extra = f => (/-(wal|journal)$/i.exec(f.name) || [""])[0].toLowerCase(), main = files.filter(f => !extra(f));
    if (main.length !== 1) throw new Error(main.length ? "Choose one database at a time, plus its -wal or -journal file if it has one." : "Choose the database itself as well as its -wal or -journal file.");
    const f = main[0]; for (const s of files) if (s !== f && s.name.toLowerCase() !== f.name.toLowerCase() + extra(s)) throw new Error(`${s.name} doesn't belong to ${f.name}. The names must match, e.g. ${f.name}${extra(s)}.`);
    const head = new Uint8Array(await f.slice(0, 100).arrayBuffer());
    if (new TextDecoder("latin1").decode(head.subarray(0, 16)) !== "SQLite format 3\0") throw new Error("That file does not start with the SQLite header. It may be encrypted, empty or another format.");
    if (head[59] === 2 || head[59] === 3) throw new Error("This database stores its text as UTF-16, which SQLite for browsers can't read. The file isn't damaged. Use the desktop version for this one.");
    if (files.reduce((n, x) => n + x.size, 0) > MAX) throw new Error("That database is over 1.5 GB, too large for a browser to hold. Use the desktop version for this one.");
    e.name = f.name; e.size = f.size; e.head = head; e.file = f; e.hashes = await hashFile(f, make);
    const read = async (x, want) => { const b = new Uint8Array(await x.arrayBuffer()), h = await make.createSHA256(); h.init(); h.update(b); if (h.digest("hex") !== want) throw new Error("The working copy did not match the original. Is something still writing to the file?"); return b; };
    const db = await read(f, e.hashes.sha256), sides = {};
    for (const s of files) if (s !== f && s.size) { const x = extra(s), h = (await hashFile(s, make)).sha256; e.side[x] = { size: s.size, sha256: h }; e.files[x] = s; sides[x] = await read(s, h); }
    try { e.cons.main = e.connect("main", db, {}); if (Object.keys(sides).length) e.cons.applied = e.connect("applied", db, sides); }
    catch (x) { e.close(); throw x; }
    return e;
  }
  connect(view, db, sides) {
    const c = this.c, n = `/ev${++serial}-${view}.db`; (this.paths ||= []).push(n);
    c.sqlite3_js_posix_create_file(n, db); for (const [x, b] of Object.entries(sides)) c.sqlite3_js_posix_create_file(n + x, b);
    const d = new this.S.oo1.DB(n, "w");
    try {
      d.exec("pragma locking_mode=exclusive; pragma trusted_schema=off"); d.selectValue("select count(*) from sqlite_master"); // applies the WAL or journal to the copy
      d.exec("pragma query_only=on"); c.sqlite3_db_config(d, c.SQLITE_DBCONFIG_DEFENSIVE, 1, 0); this.guard(d);
    } catch (x) { d.close(); throw new Error(this.tidy(x.message)); }
    return d;
  }
  allow(a, a1, a2) {
    const c = this.c; if (a === c.SQLITE_SELECT || a === c.SQLITE_READ || a === c.SQLITE_RECURSIVE) return c.SQLITE_OK;
    if (a === c.SQLITE_FUNCTION) return (a2 || "").toLowerCase() === "load_extension" ? c.SQLITE_DENY : c.SQLITE_OK;
    if (a === c.SQLITE_PRAGMA) { const n = (a1 || "").toLowerCase(); return PRAGMAS.has(n) && !(NO_ARG.has(n) && a2) ? c.SQLITE_OK : c.SQLITE_DENY; }
    return c.SQLITE_DENY;
  }
  guard(d, seen) { const c = this.c; c.sqlite3_set_authorizer(d, (_, a, a1, a2) => { if (seen && a === c.SQLITE_READ && a1) seen.add(a1.toLowerCase()); return this.allow(a, a1, a2); }, 0); }
  tidy(m) { return m.replace(/^SQLITE_\w+: (sqlite3 result code \d+: )?/, ""); }
  get views() { return Object.keys(this.cons); }
  con(v) { return Object.hasOwn(this.cons, v) ? this.cons[v] : this.cons.applied || this.cons.main; }

  prepare(d, sql) { // exactly one statement, nothing hidden behind it
    const c = this.c, w = this.S.wasm, at = w.scopedAllocPush();
    try {
      const ps = w.scopedAllocPtr(), pt = w.scopedAllocPtr(); let p = w.scopedAllocCString(sql, false), st = 0;
      const one = () => { w.pokePtr(ps, 0); if (c.sqlite3_prepare_v3(d.pointer, p, -1, 0, ps, pt)) { if (st) c.sqlite3_finalize(st); throw new Error(c.sqlite3_errmsg(d.pointer)); } return w.peekPtr(ps); };
      while (!st && w.peek(p)) { st = one(); p = w.peekPtr(pt); }
      if (!st) throw new Error("There is no SQL to run.");
      while (w.peek(p)) { const x = one(); p = w.peekPtr(pt); if (x) { c.sqlite3_finalize(x); c.sqlite3_finalize(st); throw new Error("You can only execute one statement at a time."); } }
      return st;
    } finally { w.scopedAllocPop(at); }
  }
  value(st, i) {
    const c = this.c, w = this.S.wasm, t = c.sqlite3_column_type(st, i);
    if (t === c.SQLITE_NULL) return null; if (t === c.SQLITE_INTEGER) return BigInt(c.sqlite3_column_int64(st, i)); if (t === c.SQLITE_FLOAT) return { f: c.sqlite3_column_double(st, i) };
    const p = t === c.SQLITE_TEXT ? w.exports.sqlite3_column_text(st, i) : c.sqlite3_column_blob(st, i), n = c.sqlite3_column_bytes(st, i), b = n ? w.heap8u().slice(Number(p), Number(p) + n) : new Uint8Array();
    if (t !== c.SQLITE_TEXT) return b;
    try { return strict.decode(b); } catch (e) { return b; } // damaged text is shown as raw bytes, never silently altered
  }
  exec(view, sql, limit, seconds = 60, bind = []) {
    const c = this.c, d = this.con(view), end = Date.now() + seconds * 1000; let st, late = false;
    c.sqlite3_progress_handler(d.pointer, 20000, () => (late = Date.now() > end) ? 1 : 0, 0);
    try {
      st = this.prepare(d, sql);
      if (c.sqlite3_bind_parameter_count(st) !== bind.length) throw new Error("This query has ? or :name placeholders. Replace them with values first.");
      bind.forEach((v, i) => c.sqlite3_bind_text(st, i + 1, v, -1, c.SQLITE_TRANSIENT));
      const n = c.sqlite3_column_count(st), cols = Array.from({ length: n }, (_, i) => c.sqlite3_column_name(st, i)), rows = []; let more = false, rc;
      while ((rc = c.sqlite3_step(st)) === c.SQLITE_ROW) { if (limit && rows.length === limit) { more = true; break; } rows.push(Array.from({ length: n }, (_, i) => this.value(st, i))); }
      if (!more && rc !== c.SQLITE_DONE) throw new Error(c.sqlite3_errmsg(d.pointer));
      return { cols, rows, more };
    } catch (e) {
      if (late) throw new Error(`Stopped after ${seconds} seconds. Try adding a WHERE or LIMIT.`);
      throw new Error(/not authorized|prohibited/.test(e.message) ? "Blocked: this workbench only runs read-only statements." : this.tidy(e.message));
    } finally { if (st) c.sqlite3_finalize(st); c.sqlite3_progress_handler(d.pointer, 0, 0, 0); }
  }
  info() {
    const h = new DataView(this.head.buffer, this.head.byteOffset), be = o => h.getUint32(o), ps = h.getUint16(16), v = be(96);
    return { name: this.name, size: this.size, hashes: this.hashes, side: this.side, views: this.views, schema: this.schema(), header: {
      "Page size": ps === 1 ? 65536 : ps, "Journal mode in header": this.head[18] === 2 ? "WAL" : "rollback", "Pages in header": be(28), "Freelist pages": be(36), "Auto-vacuum": be(52) ? "on" : "off",
      "Text encoding": { 1: "UTF-8", 2: "UTF-16le", 3: "UTF-16be" }[be(56)] || String(be(56)), "User version": h.getInt32(60), "Written by SQLite version": v ? `${Math.floor(v / 1e6)}.${Math.floor(v / 1000) % 1000}.${v % 1000}` : "not recorded" } };
  }
  schema(view = "applied") {
    return this.exec(view, "select type,name,sql from sqlite_master where type in('table','view') order by type,name").rows.map(r => { const [type, name, sql] = r.map(v => v === null ? null : plain(v)), d = { type, name, sql, columns: [] };
      try { d.columns = this.exec(view, `pragma table_info(${q(name)})`).rows.map(x => [plain(x[1]), plain(x[2])]); } catch (e) { d.error = e.message; } return d; });
  }
  run(sql, view) { const t = performance.now(), r = this.exec(view, sql, ROW_LIMIT); this.last = r.rows; return { columns: r.cols, rows: r.rows.map(x => x.map(cell)), more: r.more, ms: Math.round(performance.now() - t), view: Object.hasOwn(this.cons, view) ? view : "main" }; }
  bytes(r, c) { const v = this.last[r][c]; return v instanceof Uint8Array ? v : new TextEncoder().encode(plain(v)); }
  compare(sql) {
    if (!this.cons.applied) throw new Error("No -wal or -journal file was opened with this database, so there is nothing to compare.");
    const a = this.exec("applied", sql, 0), m = this.exec("main", sql, 0), count = rows => { const x = new Map(); for (const r of rows) { const k = key(r), e = x.get(k); e ? e[1]++ : x.set(k, [r, 1]); } return x; };
    const ca = count(a.rows), cm = count(m.rows), minus = (x, y) => { let n = 0; const out = []; for (const [k, [r, c]] of x) { const d = c - (y.has(k) ? y.get(k)[1] : 0); if (d > 0) { n += d; for (let i = 0; i < d && out.length < 300; i++) out.push(r.map(cell)); } } return [n, out]; };
    const [na, oa] = minus(ca, cm), [nm, om] = minus(cm, ca); return { columns: a.cols, applied: a.rows.length, main: m.rows.length, only_applied: oa, only_main: om, n_applied: na, n_main: nm };
  }
  csv({ cols, rows }) { const f = s => /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s, line = r => (r.length === 1 && r[0] === "" ? '""' : r.map(f).join(",")) + "\r\n"; const out = [line(cols)]; for (const r of rows) out.push(line(r.map(plain))); return out.join(""); }
  export(sql, view) { return this.csv(this.exec(view, sql, 0, 300)); }
  gaps(table, view) { // a gap fits a deletion but has other causes, so it is a lead and not proof
    const one = (s, b) => this.exec(view, s, 0, 60, b).rows, T = q(table), num = v => typeof v === "bigint" ? String(v) : null, sub = `(select rowid r, lag(rowid) over (order by rowid) prev from ${T}) where r-prev>1`; let r, gaps, missing;
    try { r = one(`select count(*),min(rowid),max(rowid) from ${T}`)[0]; gaps = one(`select prev+1, r-1, r-prev-1 from ${sub} order by 1 limit 500`); missing = one(`select coalesce(sum(r-prev-1),0) from ${sub}`)[0][0]; } catch (e) { throw new Error("Can't check this table: " + e.message); }
    let seq = null; try { const s = one("select seq from sqlite_sequence where name=?", [table]); if (s.length && typeof s[0][0] === "bigint") seq = s[0][0]; } catch (e) { }
    const hi = r[2] ?? 0n; return { table, count: num(r[0]), min: num(r[1]), max: num(r[2]), sequence: seq === null ? null : String(seq), missing: plain(missing), gaps: gaps.map(x => x.map(plain)), after_last: seq !== null && seq > hi ? String(seq - hi) : 0 };
  }
  async verify() { // hash the original again, to show that it is unchanged
    try { const h = await hashFile(this.file, this.make); let same = ["md5", "sha1", "sha256"].every(k => h[k] === this.hashes[k]); for (const [x, f] of Object.entries(this.files)) same = same && (await hashFile(f, this.make)).sha256 === this.side[x].sha256; return same; }
    catch (e) { throw new Error("The original can't be read any more. It was changed, moved or disconnected since you opened it. Open it again."); }
  }
  async capture(sql, view, engine) { // everything here is measured, not typed, and can't be edited afterwards
    view = Object.hasOwn(this.cons, view) ? view : "main"; const r = this.exec(view, sql, 0, 300), h = await this.make.createSHA256(); h.init(); h.update("\ufeff" + this.csv(r));
    const out = { made: new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC", file: this.name, path: "", size: this.size, hashes: this.hashes, header: this.info().header, side: this.side, view, unchanged: await this.verify(), sql, columns: r.cols, total: r.rows.length, rows: r.rows.slice(0, 200).map(x => x.map(cell)), csv_sha256: h.digest("hex"), sqlite: this.c.sqlite3_libversion(), engine };
    if (this.cons.applied) { const { applied, main, n_applied, n_main } = this.compare(sql); out.wal = { applied, main, n_applied, n_main }; } return out;
  }
  match(queries, view) { // SQLite compiles each query, which checks every table and column it names without reading a row
    const d = this.con(view), read = new Set(), schema = this.schema(view), low = s => s.toLowerCase();
    const known = new Set([...schema.map(t => low(t.name)), ...schema.flatMap(t => t.columns.map(c => low(c[0]))), "rowid", "oid", "_rowid_"]), real = new Set(schema.map(t => low(t.name)).filter(n => !n.startsWith("sqlite_"))), fits = [], misses = [], manual = [];
    this.guard(d, read);
    try {
      for (const x of queries) {
        const named = nameFits(x.target || "", this.name), row = { id: x.id, title: x.title, origin: x.origin, platform: x.platform, named }; if (x.template) { if (named) manual.push(row); continue; }
        read.clear(); let st; try { st = this.prepare(d, x.body.trim()); if (this.c.sqlite3_bind_parameter_count(st)) { if (named) manual.push(row); continue; } } catch (e) { if (named) misses.push({ ...row, why: this.tidy(e.message) }); continue; } finally { if (st) this.c.sqlite3_finalize(st); }
        const tables = [...read].filter(t => real.has(t)).sort(); if (tables.length) fits.push({ ...row, tables, doubts: doubts(x.body, new Set([...known, ...[...x.body.matchAll(/\bas\s+"([^"]+)"/gi)].map(m => low(m[1]))])) });
      }
    } finally { this.guard(d); }
    const k = r => [r.named ? 0 : 1, r.origin === "mine" ? 0 : 1, r.doubts.length ? 1 : 0, low(r.title)]; fits.sort((a, b) => { const x = k(a), y = k(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; });
    return { fits, misses, manual };
  }
  close() { for (const d of Object.values(this.cons)) d.close(); this.cons = {}; for (const p of this.paths || []) for (const x of ["", "-wal", "-journal", "-shm"]) try { this.c.sqlite3_js_posix_create_file(p + x, new Uint8Array()); } catch (e) { } }
}
function nameFits(target, name) {
  name = name.toLowerCase();
  return target.split("\n").some(p => { const last = p.trim().toLowerCase().replace(/\\/g, "/").split("/").pop(); if (last.replace(/[*?[\]]/g, "").length < 4) return false;
    let re = ""; for (let i = 0; i < last.length; i++) { const ch = last[i]; if (ch === "*") re += ".*"; else if (ch === "?") re += "."; else if (ch === "[" && last.indexOf("]", i + 2) > 0) { const j = last.indexOf("]", i + 2), s = last.slice(i + 1, j).replace(/\\/g, "\\\\").replace(/^!/, "^"); re += "[" + s + "]"; i = j; } else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    try { return new RegExp("^" + re + "$", "s").test(name); } catch (e) { return false; } });
}
const KEYS = new Set("select distinct all where and or not on by then else when like in is between from join having glob case limit".split(" "));
function doubts(sql, known) { // SQLite quietly treats "missing_column" as text. Such a query runs but its output is wrong.
  const out = [], s = sql.replace(/'(?:[^']|'')*'|--[^\n]*/g, x => " ".repeat(x.length));
  for (const m of s.matchAll(/"([^"\n]+)"/g)) { const before = sql.slice(0, m.index).trimEnd(), w = /(\w+)$/.exec(before), alias = ")]'\"".includes(before.slice(-1) || " ") || (w && !KEYS.has(w[1].toLowerCase())); if (!alias && !known.has(m[1].toLowerCase()) && !out.includes(m[1])) out.push(m[1]); }
  return out;
}

// Decoders for pasted values and BLOBs. Everything runs in this browser.
import { hex, repr } from "./evidence.js";
const MAGIC = [["SQLite database", 0, "53514c69746520666f726d6174203300"], ["Binary property list", 0, "62706c697374"], ["JPEG image", 0, "ffd8ff"], ["PNG image", 0, "89504e470d0a1a0a"], ["GIF image", 0, "47494638"], ["PDF document", 0, "25504446"],
["ZIP container (also docx, xlsx, apk, ipa)", 0, "504b0304"], ["GZIP", 0, "1f8b"], ["SQLite WAL", 0, "377f0682"], ["SQLite WAL", 0, "377f0683"], ["SQLite rollback journal", 0, "d9d505f920a163d7"], ["7-Zip", 0, "377abcaf271c"], ["RAR", 0, "526172211a07"], ["Windows EXE/DLL (MZ)", 0, "4d5a"],
["ELF binary", 0, "7f454c46"], ["Windows event log (evtx)", 0, "456c6646696c6500"], ["Windows registry hive", 0, "72656766"], ["Windows shortcut (LNK)", 0, "4c00000001140200"], ["OLE compound file (doc, xls, msi, jump list)", 0, "d0cf11e0a1b11ae1"], ["Prefetch, compressed (MAM)", 0, "4d414d"], ["Prefetch (SCCA)", 4, "53434341"],
["Apple SEGB (Biome) v2", 0, "53454742"], ["Apple SEGB (Biome) v1", 52, "53454742"], ["HEIC/HEIF image", 4, "66747970686569"], ["HEIF image", 4, "667479706d696631"], ["QuickTime movie", 4, "667479707174"], ["MP4 / ISO media", 4, "66747970"], ["RIFF (WAV, AVI, WebP)", 0, "52494646"], ["MP3 with ID3", 0, "494433"], ["Ogg", 0, "4f676753"],
["AMR audio", 0, "2321414d52"], ["EnCase E01", 0, "455646090d0aff00"], ["LZFSE compressed", 0, "62767832"], ["LevelDB table footer or other", -8, "57fb808b247547db"], ["Zstandard", 0, "28b52ffd"], ["Mach-O 64-bit", 0, "cffaedfe"], ["DEX (Android)", 0, "6465780a"], ["Android binary XML (ABX)", 0, "41425800"], ["XML text", 0, "3c3f786d6c"]];
export function identify(b) { let out = []; for (const [n, o, s] of MAGIC) if (hex(o < 0 ? b.slice(o) : b.slice(o, o + s.length / 2)) === s && !out.includes(n)) out.push(n); return out.length > 1 ? out.filter(n => n !== "MP4 / ISO media") : out; }
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16)), utf8 = b => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch (e) { return null; } };
export function toBytes(text, mode = "auto") {
  const t = text.trim(); let h = t.replace(/0x|\\x|[\s:,\-]/g, ""); if (/^x'/i.test(h)) h = h.slice(2).replace(/'+$/, "");
  if ((mode === "auto" || mode === "hex") && h.length % 2 === 0 && /^[0-9a-f]+$/i.test(h)) return [unhex(h), "hex"]; if (mode === "hex") throw new Error("That isn't valid hex.");
  const s = t.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/"), body = s.replace(/=+$/, "");
  if (mode === "base64" || (mode === "auto" && s.length >= 8 && /^[A-Za-z0-9+/]+={0,2}$/.test(s) && body.length % 4 !== 1)) try { return [Uint8Array.from(atob(body + "=".repeat((4 - body.length % 4) % 4)), c => c.charCodeAt(0)), "base64"]; } catch (e) { if (mode === "base64") throw new Error("That isn't valid Base64."); }
  return [new TextEncoder().encode(text), "text"];
}
const int = (b, big, signed) => { let n = 0n; for (const x of big ? b : [...b].reverse()) n = n << 8n | BigInt(x); return signed && b.length ? BigInt.asIntN(b.length * 8, n) : n; };
const float = (b, big) => { const v = new DataView(b.buffer, b.byteOffset, b.length); return b.length === 4 ? v.getFloat32(0, !big) : v.getFloat64(0, !big); };
const printable = s => !/[^\P{C} ]|[^\P{Z} ]/u.test(s);
export function protobuf(b, depth = 0) { // field meanings are guesses until checked against a .proto
  const bad = () => { throw new RangeError("not protobuf"); }, out = []; let i = 0; if (!b.length || depth > 24) bad();
  const varint = () => { let n = 0n, s = 0n; for (;;) { if (i >= b.length || s > 63n) bad(); const c = b[i++]; n |= BigInt(c & 127) << s; if (c < 128) return n; s += 7n; } }, take = n => { if (n > b.length - i) bad(); const r = b.slice(i, i + n); i += n; return r; };
  while (i < b.length) {
    const k = varint(), field = Number(k >> 3n), w = Number(k & 7n); if (!(field > 0 && field < 2 ** 29)) bad(); let d;
    if (w === 0) { const v = BigInt.asUintN(64, varint()); d = { field, type: "varint", value: String(v) }; if (v >= 1n << 63n) d.signed = String(BigInt.asIntN(64, v)); }
    else if (w === 1 || w === 5) { const r = take(w === 1 ? 8 : 4); d = { field, type: "fixed" + r.length * 8, value: String(int(r)), float: repr(float(r)) }; }
    else if (w === 2) { const n = Number(varint()), r = take(n); let t = utf8(r), sub = null; if (t !== null && /[\0-\x08\x0b\x0c\x0e-\x1f]/.test(t)) t = null;
      if (n && (t === null || [...t].length < 2 || !printable(t))) try { sub = protobuf(r, depth + 1); } catch (e) { if (!(e instanceof RangeError)) throw e; }
      d = sub ? { field, type: "message", length: n, value: sub } : t !== null ? { field, type: "string", length: n, value: t } : { field, type: "bytes", length: n, value: n <= 2048 ? hex(r) : hex(r.slice(0, 2048)) + "…" }; }
    else bad();
    out.push(d);
  }
  return out;
}
// ---- property lists. Dictionaries become Maps, so key order and odd key names survive.
class UID { constructor(n) { this.n = n; } } class When { constructor(s) { this.s = s; } } class Real { constructor(v) { this.v = v; } }
const iso = s => { const us = Math.round(s * 1e6), whole = Math.floor(us / 1e6), f = us - whole * 1e6, d = new Date((whole + 978307200) * 1000); return isNaN(d) ? null : d.toISOString().slice(0, 19) + (f ? "." + String(f).padStart(6, "0") : ""); };
export function bplist(b) {
  if (b.length < 40) throw new Error("too short"); const t = b.slice(-32), os = t[6], rs = t[7], num = (o, n) => { if (o < 0 || o + n > b.length) throw new Error("points outside the data"); return Number(int(b.slice(o, o + n), true)); };
  const count = Number(int(t.slice(8, 16), true)), top = Number(int(t.slice(16, 24), true)), table = Number(int(t.slice(24, 32), true)), done = new Map(), busy = new Set(); if (!os || !rs || table + count * os > b.length) throw new Error("damaged offset table");
  const at = n => {
    if (done.has(n)) return done.get(n); if (n >= count || busy.has(n) || busy.size > 500) throw new Error("damaged reference"); busy.add(n);
    let o = num(table + n * os, os); const m = b[o++], hi = m >> 4, lo = m & 15; let v; const len = () => { if (lo < 15) return lo; const s = 1 << (b[o++] & 15), x = num(o, s); o += s; return x; }, take = x => { if (o + x > b.length) throw new Error("points outside the data"); return b.slice(o, o + x); }, refs = (x, f) => Array.from({ length: x }, (_, i) => at(num(f + i * rs, rs)));
    if (m === 0) v = null; else if (m === 8) v = false; else if (m === 9) v = true; else if (m === 15) v = new Uint8Array(); else if (hi === 1) v = int(take(1 << lo), true, lo >= 3); else if (m === 0x22 || m === 0x23) v = new Real(float(take(1 << lo), true)); else if (m === 0x33) v = new When(float(take(8), true));
    else if (hi === 4) v = take(len()); else if (hi === 5) { const x = len(); v = new TextDecoder("latin1").decode(take(x)); } else if (hi === 6) { const x = len(); v = new TextDecoder("utf-16be", { ignoreBOM: true }).decode(take(x * 2)); } else if (hi === 8) v = new UID(Number(int(take(lo + 1), true)));
    else if (hi === 10) { const x = len(); if (x * rs > b.length) throw new Error("damaged"); v = refs(x, o); } else if (hi === 13) { const x = len(); if (x * rs > b.length) throw new Error("damaged"); const ks = refs(x, o), vs = refs(x, o + x * rs); v = new Map(ks.map((k, i) => [k, vs[i]])); } else throw new Error("unknown object type");
    busy.delete(n); done.set(n, v); return v;
  };
  return at(top);
}
function xmlPlist(s) {
  if (/<!ENTITY/i.test(s)) throw new Error("XML entity declarations are not supported"); s = s.replace(/<!--[\s\S]*?-->/g, ""); const re = /<(\/?)([a-z]+)[^>]*?(\/?)>/g; re.lastIndex = Math.max(0, s.indexOf("<plist")); const END = {};
  const un = x => x.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, c, e) => e === undefined ? c : { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e.toLowerCase()] || String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)));
  const next = (depth = 0) => {
    if (depth > 500) throw new Error("nested too deeply"); const m = re.exec(s); if (!m) throw new Error("it ends early"); const [, close, t, empty] = m; if (close) return END; if (t === "plist") return next(depth); if (t === "true" || t === "false") { if (!empty) re.exec(s); return t === "true"; }
    if (t === "array") { const a = []; if (!empty) for (let v; (v = next(depth + 1)) !== END;) a.push(v); return a; }
    if (t === "dict") { const d = new Map(); if (!empty) for (let k; (k = next(depth + 1)) !== END;) { if (!(k instanceof Key)) throw new Error("a value has no key"); const v = next(depth + 1); if (v === END) throw new Error("a key has no value"); d.set(k.k, v); } return d; }
    let x = ""; if (!empty) { const e = s.indexOf("</" + t, re.lastIndex); if (e < 0) throw new Error("it ends early"); x = un(s.slice(re.lastIndex, e)); re.lastIndex = s.indexOf(">", e) + 1; }
    if (t === "key") return new Key(x); if (t === "string") return x; if (t === "integer") { x = x.trim(); return /^-/.test(x) ? -BigInt(x.slice(1)) : BigInt(x); } if (t === "real") return new Real(Number(x)); if (t === "data") return Uint8Array.from(atob(x.replace(/\s/g, "")), c => c.charCodeAt(0));
    if (t === "date") { const d = Date.parse(x.trim()); if (isNaN(d)) throw new Error("bad date"); return new When(d / 1000 - 978307200); } throw new Error("unknown tag " + t);
  };
  const v = next(); if (v === END) throw new Error("it is empty"); return v;
}
class Key { constructor(k) { this.k = k; } }
const str = k => typeof k === "string" ? k : k === null ? "None" : k === true ? "True" : k === false ? "False" : k instanceof Real ? repr(k.v) : k instanceof UID ? `UID(${k.n})` : k instanceof When ? iso(k.s) : k instanceof Uint8Array ? hex(k) : k instanceof Map || Array.isArray(k) ? "(complex key)" : String(k);
function show(v, d = 0) {
  if (d > 60) return "(nested too deeply)"; if (v instanceof Map) return new Map([...v].map(([k, x]) => [str(k), show(x, d + 1)])); if (Array.isArray(v)) return v.map(x => show(x, d + 1)); if (v instanceof Uint8Array) return new Map([[`(data, ${v.length} bytes)`, hex(v.slice(0, 512)) + (v.length > 512 ? "…" : "")]]);
  if (v instanceof When) return (iso(v.s) ?? "date out of range: " + v.s) + "Z"; if (v instanceof UID) return `UID(${v.n})`; if (v instanceof Real) return repr(v.v); return typeof v === "bigint" ? String(v) : v;
}
function unarchive(p) {
  const objs = p.get("$objects"), go = (v, st) => {
    if (v instanceof UID) return st.includes(v.n) ? `(loops back to object ${v.n})` : v.n >= objs.length ? `(missing object ${v.n})` : st.length < 60 ? go(objs[v.n], [...st, v.n]) : "(nested too deeply)"; if (v === "$null") return null; if (Array.isArray(v)) return v.map(x => go(x, st)); if (!(v instanceof Map)) return v;
    const c = v.get("$class"), cls = c instanceof UID && objs[c.n] instanceof Map ? objs[c.n].get("$classname") || "" : "", g = k => v.get(k);
    if (v.has("NS.keys")) return new Map(g("NS.keys").map((k, i) => [str(go(k, st)), go(g("NS.objects")[i], st)])); if (v.has("NS.objects")) return g("NS.objects").map(x => go(x, st)); if (v.has("NS.string")) return go(g("NS.string"), st);
    if (v.has("NS.time")) { const t = g("NS.time"), n = t instanceof Real ? t.v : Number(t); return (iso(n) ?? "date out of range") + `+00:00  (NS.time ${t instanceof Real ? repr(n) : t})`; } if (v.has("NS.data")) return go(g("NS.data"), st); if (v.has("NS.uuidbytes")) return hex(g("NS.uuidbytes")).toUpperCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.*)$/, "$1-$2-$3-$4-$5");
    const d = new Map([...v].filter(([k]) => k !== "$class").map(([k, x]) => [k, go(x, st)])); return cls ? new Map([[`(${cls})`, d]]) : d;
  };
  return new Map([...p.get("$top")].map(([k, v]) => [k, go(v, [])]));
}
async function inflate(b, format) { // keeps what was recovered even if the data is cut short
  const s = new DecompressionStream(format), w = s.writable.getWriter(), r = s.readable.getReader(), out = []; let n = 0; w.write(b).catch(() => { }); w.close().catch(() => { });
  try { for (let x; !(x = await r.read()).done;) { out.push(x.value); if ((n += x.value.length) > 32 << 20) { r.cancel().catch(() => { }); break; } } } catch (e) { if (!n) return null; } const all = new Uint8Array(n); let o = 0; for (const x of out) { all.set(x, o); o += x.length; } return all;
}
const dump = (b, n = 4096) => { const l = []; for (let i = 0; i < Math.min(b.length, n); i += 16) { const r = b.slice(i, i + 16); l.push(i.toString(16).padStart(8, "0") + "  " + hex(r, " ").padEnd(47) + "  " + Array.from(r, c => c >= 32 && c < 127 ? String.fromCharCode(c) : ".").join("")); } return l.join("\n") + (b.length > n ? `\n… ${b.length - n} more bytes` : ""); };
export async function decode(b, depth = 0) { // everything this BLOB could reasonably be, most specific first
  const out = [{ name: "Size", text: b.length + " bytes" }], ids = identify(b), start = new TextDecoder("latin1").decode(b.slice(0, 600)); if (ids.length) out.push({ name: "Signature", text: ids.join(", ") });
  if (start.startsWith("bplist") || (start.trimStart().startsWith("<?xml") && start.includes("<plist"))) try {
    const p = start.startsWith("bplist") ? bplist(b) : xmlPlist(new TextDecoder().decode(b)); if (p instanceof Map && p.get("$archiver") && p.has("$objects")) try { out.push({ name: "NSKeyedArchiver, unpacked", tree: show(unarchive(p)) }); } catch (e) { out.push({ name: "NSKeyedArchiver", text: `Could not unpack (${e.message}). Raw plist below.` }); }
    out.push({ name: "Property list", tree: show(p) });
  } catch (e) { out.push({ name: "Property list", text: "Looks like a plist but did not parse: " + e.message }); }
  if (depth < 2) for (const [name, f, ok] of [["GZIP", "gzip", b[0] === 0x1f && b[1] === 0x8b], ["zlib", "deflate", b[0] === 0x78]]) if (ok) { const x = await inflate(b, f); if (x) out.push({ name: name + ", decompressed", inner: await decode(x, depth + 1) }); }
  if (!ids.length && b.length >= 2) try { out.push({ name: "Protobuf (no schema, field meanings are not known)", proto: protobuf(b) }); } catch (e) { if (!(e instanceof RangeError)) throw e; }
  for (const enc of ["utf-8", "utf-16le", "utf-16be"]) { let t; try { t = new TextDecoder(enc, { fatal: true, ignoreBOM: true }).decode(b); } catch (e) { continue; } const c = [...t]; if (!c.length) continue; const good = c.filter(x => printable(x) || "\r\n\t".includes(x)).length; if (good / c.length > .95 && (enc === "utf-8" || c.filter(x => x.codePointAt(0) < 0x250).length / c.length > .8)) out.push({ name: { "utf-8": "UTF-8", "utf-16le": "UTF-16-LE", "utf-16be": "UTF-16-BE" }[enc] + " text", text: c.slice(0, 20000).join("") }); }
  if ([1, 2, 4, 8, 16].includes(b.length)) { const r = []; for (const [n, big] of [["LE", false], ["BE", true]]) { r.push(`${n} unsigned  ${int(b, big)}`, `${n} signed    ${int(b, big, true)}`); if (b.length === 4 || b.length === 8) r.push(`${n} float     ${repr(float(b, big))}`); } out.push({ name: "As a number", text: r.join("\n") }); }
  out.push({ name: "Hex", text: dump(b) }); return out;
}

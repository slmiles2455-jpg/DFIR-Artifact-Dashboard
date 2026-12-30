/* Timestamp decoding. All arithmetic uses BigInt nanoseconds, so nothing is rounded. */
(function (root) {
  "use strict";
  const S = 1000000000n, MS = 1000000n, US = 1000n, DAY = 86400n * S;
  const E = { unix: 0n, cocoa: 978307200n * S, win: -11644473600n * S, net: -62135596800n * S, hfs: -2082844800n * S,
    gps: 315964800n * S, ole: -2209161600n * S, julian: -(2440587n * DAY + DAY / 2n) };
  // id, name, unit, epoch, where seen, SQLite conversion, tz ("" = UTC, "local" = no zone stored)
  const NUM = [
    ["unix_s", "Unix seconds", S, E.unix, "Android and Linux generally, many apps", "datetime(COL,'unixepoch')", ""],
    ["unix_ms", "Unix milliseconds", MS, E.unix, "Android sms/calls, Java, JavaScript, WhatsApp", "datetime(COL/1000,'unixepoch')", ""],
    ["unix_us", "Unix microseconds", US, E.unix, "Firefox (PRTime), Google apps", "datetime(COL/1000000,'unixepoch')", ""],
    ["unix_ns", "Unix nanoseconds", 1n, E.unix, "APFS, some logs", "datetime(COL/1000000000,'unixepoch')", ""],
    ["cocoa_s", "Apple Cocoa / Mac Absolute, seconds", S, E.cocoa, "Core Data (Z… tables), Photos.sqlite, knowledgeC, Safari", "datetime(COL+978307200,'unixepoch')", ""],
    ["cocoa_ns", "Apple Cocoa, nanoseconds", 1n, E.cocoa, "sms.db message.date on iOS 11 and later", "datetime(COL/1000000000+978307200,'unixepoch')", ""],
    ["cocoa_us", "Apple Cocoa, microseconds", US, E.cocoa, "Uncommon", "datetime(COL/1000000+978307200,'unixepoch')", ""],
    ["webkit", "WebKit / Chrome, microseconds since 1601", US, E.win, "Chrome, Edge and other Chromium History and Cookies", "datetime(COL/1000000-11644473600,'unixepoch')", ""],
    ["filetime", "Windows FILETIME, 100 ns since 1601", 100n, E.win, "NTFS, registry, Active Directory", "datetime(COL/10000000-11644473600,'unixepoch')", ""],
    ["net", ".NET ticks, 100 ns since year 1", 100n, E.net, ".NET apps (zone depends on the app)", "datetime(COL/10000000-62135596800,'unixepoch')", ""],
    ["hfs", "HFS+ seconds since 1904", S, E.hfs, "HFS+, QuickTime/MP4 atoms (HFS classic is local)", "datetime(COL-2082844800,'unixepoch')", ""],
    ["gps", "GPS seconds since 1980", S, E.gps, "GPS logs. Leap seconds are NOT removed (GPS runs 18 s ahead of UTC since 2017)", "datetime(COL+315964800,'unixepoch')", ""],
    ["ole", "OLE Automation / Excel days since 1899-12-30", DAY, E.ole, "Excel, Access, Delphi apps", "datetime(COL+2415018.5)", "local"],
    ["julian", "Julian day", DAY, E.julian, "SQLite julianday()", "datetime(COL)", ""]
  ];
  const SNOW = [["X / Twitter ID", 22n, 1288834974657n], ["Discord ID", 22n, 1420070400000n], ["Instagram media ID", 23n, 1314220021721n], ["LinkedIn post/activity ID", 22n, 0n], ["Mastodon ID", 16n, 0n]];

  function dec(str) { // "123.45" → numerator, denominator, exactly
    const m = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(str); if (!m) return null;
    const f = m[3] || "", ex = parseInt(m[4] || "0", 10); if (Math.abs(ex) > 40) return null;
    let n = BigInt(m[2] + f), d = 10n ** BigInt(f.length);
    if (ex > 0) n *= 10n ** BigInt(ex); else d *= 10n ** BigInt(-ex);
    return [m[1] === "-" ? -n : n, d];
  }
  const floorDiv = (a, b) => { const q = a / b; return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q; };
  function iso(ns) { // UTC text at full precision, trailing zeros trimmed
    const ms = floorDiv(ns, MS); if (ms > 8640000000000000n || ms < -8640000000000000n) return null;
    const sec = floorDiv(ns, S), frac = (ns - sec * S).toString().padStart(9, "0").replace(/0+$/, "");
    const d = new Date(Number(sec) * 1000).toISOString();
    return d.replace(".000Z", "").replace("T", " ") + (frac ? "." + frac : "");
  }
  function inZone(ns, zone) {
    try {
      const d = new Date(Number(floorDiv(ns, S)) * 1000);
      const p = {}; for (const x of new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" }).formatToParts(d)) p[x.type] = x.value;
      return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} ${p.timeZoneName.replace("GMT", "UTC")}`;
    } catch (e) { return null; }
  }
  const numIds = new Map(NUM.map(n => [n[0], n]));
  function fromNumber(id, str) { const n = numIds.get(id), v = dec(str); return v && floorDiv(v[0] * n[2], v[1]) + n[3]; }
  function utc(y, mo, d, h, mi, s, ms) {
    const t = Date.UTC(y, mo - 1, d, h, mi, s, ms || 0), x = new Date(t);
    if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 59 || x.getUTCDate() !== d || x.getUTCMonth() !== mo - 1) return null;
    return BigInt(t) * MS;
  }
  function dos(v) { const d = v >>> 16, t = v & 0xffff; return utc((d >> 9) + 1980, (d >> 5) & 15, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2); }

  function decode(input) {
    const raw = input.trim(), out = [];
    const add = (name, ns, where, o) => { if (ns !== null && ns !== undefined && iso(ns)) out.push(Object.assign({ name, ns, where: where || "", sql: "", tz: "" }, o)); };
    if (!raw) return out;
    if (dec(raw)) {
      for (const [id, name, , , where, sql, tz] of NUM) add(name, fromNumber(id, raw), where, { sql, tz, id });
      if (/^\d{15,20}$/.test(raw)) {
        const v = BigInt(raw);
        for (const [n, sh, ep] of SNOW) add(n, ((v >> sh) + ep) * MS, "Creation time inside the ID");
        add("TikTok video ID", (v >> 32n) * S, "Creation time inside the ID");
      }
      if (/^\d{1,10}$/.test(raw) && Number(raw) <= 0xffffffff) add("DOS / FAT date and time", dos(Number(raw)), "FAT, ZIP entries, shellbags. 2-second steps", { tz: "local" });
      if (/^\d{14}$/.test(raw)) { const p = raw.match(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/).slice(1).map(Number); add("Digits as YYYYMMDDhhmmss", utc(...p), "EXIF style, logs", { tz: "local" }); }
    }
    const hex = raw.replace(/^0x/i, "").replace(/^x'(.*)'$/i, "$1").replace(/[\s:,]/g, "");
    if (/^[0-9a-f]+$/i.test(hex) && hex.length % 2 === 0 && !/^[+-]|\./.test(raw)) {
      const b = Uint8Array.from(hex.match(/../g).map(x => parseInt(x, 16))), dv = new DataView(b.buffer), H = "hex ";
      if (b.length === 4) for (const le of [false, true]) {
        const t = le ? "little-endian" : "big-endian", v = dv.getUint32(0, le);
        for (const id of ["unix_s", "cocoa_s", "hfs", "gps"]) add(`${numIds.get(id)[1]}, ${H}32-bit ${t}`, fromNumber(id, String(v)), numIds.get(id)[4]);
        add(`DOS / FAT, ${H}32-bit ${t}`, dos(v), "FAT, ZIP, shellbags", { tz: "local" });
        if (!le) continue;
        add(`DOS / FAT, ${H}date word then time word`, dos(((dv.getUint16(0, true) << 16) | dv.getUint16(2, true)) >>> 0), "Shell items and shellbags", { tz: "local" });
      }
      if (b.length === 8) for (const le of [false, true]) {
        const t = le ? "little-endian" : "big-endian", v = dv.getBigInt64(0, le).toString(), f = dv.getFloat64(0, le);
        for (const [id, name, , , w, , tz] of NUM) if (!["ole", "julian", "gps"].includes(id)) add(`${name}, ${H}64-bit ${t}`, fromNumber(id, v), w, { tz });
        if (isFinite(f) && Math.abs(f) > 1e3 && Math.abs(f) < 1e19) for (const id of ["cocoa_s", "unix_s", "ole"]) { const n = numIds.get(id); add(`${n[1]}, ${H}64-bit float ${t}`, fromNumber(id, String(f)), n[4], { tz: n[6] }); }
      }
      if (b.length === 16) { const w = i => dv.getUint16(i * 2, true); if (w(0) > 1600 && w(0) < 3000) add("Windows SYSTEMTIME, hex", utc(w(0), w(1), w(3), w(4), w(5), w(6), w(7)), "Registry (time zone, network list), usually UTC or local by key", { tz: "local" }); }
      if (b.length === 12) add("MongoDB ObjectId", BigInt(dv.getUint32(0)) * S, "First 4 bytes are Unix seconds");
      if (b.length === 7) { // GSM 03.40 service-centre timestamp, swapped digits
        const n = [...b].map(x => (x & 15) * 10 + (x >> 4)), z = b[6], q = (z & 7) * 10 + (z >> 4);
        const t = [...b.slice(0, 6)].every(x => (x & 15) < 10 && x >> 4 < 10) && q <= 56 ? utc(n[0] + (n[0] < 80 ? 2000 : 1900), n[1], n[2], n[3], n[4], n[5]) : null;
        if (t !== null) add("SMS PDU timestamp (SCTS)", t - (z & 8 ? -1n : 1n) * BigInt(q * 15 * 60) * S, "7-byte swapped digits. Converted to UTC using its own offset (" + (z & 8 ? "-" : "+") + q / 4 + " h)");
      }
    }
    const u = raw.replace(/[{}-]/g, "");
    if (/^[0-9a-f]{32}$/i.test(u) && raw.replace(/[{}]/g, "").length === 36) {
      const ver = u[12];
      if (ver === "1") add("UUID version 1", (BigInt("0x" + u.slice(13, 16) + u.slice(8, 12) + u.slice(0, 8)) - 122192928000000000n) * 100n, "Time the UUID was generated");
      if (ver === "6") add("UUID version 6", (BigInt("0x" + u.slice(0, 12) + u.slice(13, 16)) - 122192928000000000n) * 100n, "Time the UUID was generated");
      if (ver === "7") add("UUID version 7", BigInt("0x" + u.slice(0, 12)) * MS, "Time the UUID was generated");
    }
    if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(raw)) add("ULID", [...raw.slice(0, 10).toUpperCase()].reduce((a, c) => a * 32n + BigInt("0123456789ABCDEFGHJKMNPQRSTVWXYZ".indexOf(c)), 0n) * MS, "Time the ID was generated");
    const w = parseText(raw); if (w) add(w.zone ? "Written date" : "Written date, no zone given (read as UTC)", w.ns, "");
    return out;
  }
  function parseText(s) { // ISO-like text with an optional offset
    const m = /^(\d{4})[-:\/](\d{1,2})[-:\/](\d{1,2})(?:[T ]+(\d{1,2}):(\d\d)(?::(\d\d)(?:[.,](\d{1,9}))?)?)?\s*(Z|UTC|[+-]\d\d:?\d\d)?$/i.exec(s.trim()); if (!m) return null;
    let ns = utc(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); if (ns === null) return null;
    ns += BigInt((m[7] || "").padEnd(9, "0"));
    const z = m[8] || "", o = /([+-])(\d\d):?(\d\d)/.exec(z);
    if (o) ns -= (o[1] === "-" ? -1n : 1n) * BigInt((+o[2] * 60 + +o[3]) * 60) * S;
    return { ns, zone: z };
  }
  function encode(ns) { // one moment → every numeric format
    return NUM.map(([id, name, unit, ep, where, sql]) => {
      const v = ns - ep, a = v < 0n ? -v : v, i = a / unit, r = a % unit;
      const f = r ? "." + (r * 10n ** 9n / unit).toString().padStart(9, "0").replace(/0+$/, "") : "";
      return { id, name, where, sql, value: (v < 0n ? "-" : "") + i + (f === "." ? "" : f) };
    });
  }
  const api = { decode, encode, iso, inZone, parseText, fromNumber, NUM };
  if (typeof module !== "undefined") module.exports = api; else root.TS = api;
})(this);

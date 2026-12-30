// node tests/timestamps.test.js   Expected values come from published examples or Python's datetime.
const T = require("../static/timestamps.js"), A = require("assert");
const has = (v, name, want) => { const r = T.decode(v).filter(x => x.name.includes(name)); A(r.some(x => T.iso(x.ns) === want), `${v} ${name}: got ${r.map(x => T.iso(x.ns))}, want ${want}`); };
has("0", "Unix seconds", "1970-01-01 00:00:00"); has("0", "Cocoa / Mac", "2001-01-01 00:00:00"); has("700000000.123456", "Cocoa / Mac", "2023-03-08 20:26:40.123456");
has("700000000123456789", "Cocoa, nanoseconds", "2023-03-08 20:26:40.123456789"); has("13344473600000000", "WebKit", "2023-11-14 22:13:20"); has("133444736000000001", "FILETIME", "2023-11-14 22:13:20.0000001");
has("638355968000000000", ".NET", "2023-11-14 22:13:20"); has("3782844800", "HFS+", "2023-11-14 22:13:20"); has("45244.926", "OLE", "2023-11-14 22:13:26.4"); has("2460263.5", "Julian", "2023-11-15 00:00:00");
has("175928847299117063", "Discord", "2016-04-30 11:18:25.796"); has("6553F100", "32-bit big", "2023-11-14 22:13:20"); has("00F15365", "32-bit little", "2023-11-14 22:13:20");
has("c232ab00-9414-11ec-b3c8-9f6bdeced846", "version 1", "2022-02-22 19:22:22"); has("017F22E2-79B0-7CC3-98C4-DC0C0C07398F", "version 7", "2022-02-22 19:22:22"); has("01ARZ3NDEKTSV4RRFFQ69G5FAV", "ULID", "2016-07-30 23:54:10.259");
has("507f1f77bcf86cd799439011", "ObjectId", "2012-10-17 21:13:27"); has("D9070B00000001000D00080033000000", "SYSTEMTIME", "2009-11-01 13:08:51"); has("32116141225080", "SCTS", "2023-11-16 12:22:05"); has("3211614122504A", "SCTS", "2023-11-16 20:22:05");
has("-1", "Unix seconds", "1969-12-31 23:59:59"); has("2024-01-15 13:45:00-05:00", "Written", "2024-01-15 18:45:00"); has("20231114221320", "YYYYMMDD", "2023-11-14 22:13:20");
A.strictEqual(T.inZone(1700000000n * 1000000000n, "America/New_York"), "2023-11-14 17:13:20 UTC-05:00"); A.strictEqual(T.inZone(1690000000n * 1000000000n, "America/New_York"), "2023-07-22 00:26:40 UTC-04:00");
const db = new Map(T.encode(1700000000n * 1000000000n).map(r => [r.id, r.value])); A.strictEqual(db.get("cocoa_s"), "721692800"); A.strictEqual(db.get("webkit"), "13344473600000000"); A.strictEqual(db.get("unix_ms"), "1700000000000");
for (const ns of [1700000000123456789n, -5n, 978307200000000001n]) for (const r of T.encode(ns)) { const d = T.fromNumber(r.id, r.value) - ns; A((d < 0n ? -d : d) < 100000n, r.id + " round trip " + d); }
A.strictEqual(T.parseText("2023-02-30"), null); for (const j of ["", "abc", "zz", "1e999", "0x", "99999999999999999999999999999999", "--"]) T.decode(j);
console.log("timestamps ok");

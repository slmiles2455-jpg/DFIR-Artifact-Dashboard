"""Runs the desktop version's engine on test data and prints its answers. tests/parity.test.mjs compares the web version with them."""
import base64, gzip, json, os, plistlib, random, sqlite3, struct, sys, tempfile, zlib
from datetime import datetime
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
os.environ["FORENSICDESK_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, str(ROOT / "desktop"))
from desk import decoders, library_match, sqltool, seed, leapp  # noqa: E402
out = Path(sys.argv[1]); out.mkdir(exist_ok=True)

def snap(con, name, exts=("", "-wal")):  # copies while the database is open, as a phone extraction does
    for e in exts:
        (out / (name + e)).write_bytes(Path(str(out / "live.db") + e).read_bytes())

live = out / "live.db"
c = sqlite3.connect(live)
c.executescript("""pragma journal_mode=wal; pragma wal_autocheckpoint=0; create table message(rowid integer primary key autoincrement, text, date int, service text, handle_id int);
create table handle(rowid integer primary key, id text); create table odd(a,b,c,d,e); create view v as select text from message; create table "we""ird name"("a b" text) ; create table nokey(k text primary key, v) without rowid;""")
rnd = random.Random(7)
for i in range(1, 60):
    c.execute("insert into message(text,date,service,handle_id) values(?,?,?,?)", ("msg %d, \"q\"\r\nline é 😀" % i, 727000000000000000 + i * 10 ** 9, "iMessage", i % 3))
c.execute("delete from message where rowid in (5,6,7,20,59)")
c.executemany("insert into odd values(?,?,?,?,?)", [(9007199254740993, -2 ** 63, 0.1, b"\x00\xff" * 40, None), (1.0, 1e16, 1e-5, "", "nul\0in"), (123456789012345680.0, 1e22, 5e-324, "\ufeffbom", "x" * 5000), (float("inf"), -0.0, 100000.0, b"", "tab\t")])
c.execute("insert into odd(a) values(cast(x'ff41' as text))"); c.execute("insert into nokey values('a',1)"); c.commit()
c.execute("pragma wal_checkpoint(truncate)")
c.execute("delete from message where rowid=10"); c.execute("update message set text='edited' where rowid=11"); c.execute("insert into message(text) values('new in wal')"); c.commit()
snap(c, "ev.db"); c.close()
u = sqlite3.connect(out / "u16.db"); u.executescript("pragma encoding='UTF-16le'; create table t(x); insert into t values('héllo 😀'),(null),(7);"); u.close()
j = sqlite3.connect(live.with_name("live.db"), isolation_level=None); j.execute("pragma journal_mode=delete"); j.execute("pragma cache_size=1"); j.execute("pragma cache_spill=1"); j.execute("begin"); j.execute("update message set text='uncommitted '||text||hex(randomblob(900))"); snap(j, "hot.db", ("", "-journal")); j.execute("rollback"); j.close()

lib = leapp.load_bundled(ROOT / "desktop/data/library.json.gz")
qs = [dict(id=i, title=q["title"], origin=q["origin"], platform=q["platform"], target=q["target"], body=q["body"], template=q["template"]) for i, q in enumerate(lib["queries"], 1)]
sms = sqlite3.connect(out / "sms.db"); sms.executescript("""create table message(ROWID integer primary key, guid text, text text, handle_id int, service text, account text, date int, date_read int, date_delivered int, is_from_me int, is_read int, is_sent int, is_delivered int, cache_roomnames text, attributedBody blob, destination_caller_id text, subject text, date_retracted int, date_edited int, message_summary_info blob, thread_originator_guid text, reply_to_guid text, associated_message_guid text, associated_message_type int, balloon_bundle_id text, payload_data blob);
create table handle(ROWID integer primary key, id text, service text, country text, uncanonicalized_id text); create table chat(ROWID integer primary key, guid text, chat_identifier text, display_name text, service_name text, account_login text, properties blob, room_name text); create table chat_message_join(chat_id int, message_id int, message_date int); create table chat_handle_join(chat_id int, handle_id int);
create table attachment(ROWID integer primary key, guid text, filename text, mime_type text, transfer_name text, total_bytes int, created_date int); create table message_attachment_join(message_id int, attachment_id int); create table deleted_messages(ROWID integer primary key, guid text); create table sync_deleted_messages(ROWID integer primary key, guid text, recordID text);"""); sms.close()

SQL = ["select * from message order by rowid", "select * from odd", "select count(*), sum(date), avg(date) from message", "select text from v limit 3;  -- done", "delete from message", "select 1; select 2", "select 1; drop table message", "pragma table_info(message)", "pragma journal_mode", "pragma journal_mode=delete", "pragma user_version=5",
       "attach 'x.db' as y", "create table z(a)", "select nope from message", "select ''", "select null", "select load_extension('x')", "with recursive r(n) as (select 1 union all select n+1 from r where n<2500) select n from r", "select * from message where rowid=?", "vacuum", "pragma integrity_check", "select 9223372036854775807, typeof(1.5), x'00'", "", "select * from \"we\"\"ird name\"", "/* c */ select 5 as \"a,b\""]

def attempt(f):
    try:
        return f()
    except sqltool.ToolError as e:
        return {"error": str(e)}
res = {"sql": SQL, "db": {}}
for n in ("ev.db", "u16.db", "hot.db"):
    e = sqltool.Evidence(str(out / n))
    r = {"info": {k: v for k, v in e.info().items() if k != "path"}, "run": {}}
    for view in e.views:
        r["run"][view] = [attempt(lambda: {k: v for k, v in e.run(s, view).items() if k != "ms"}) for s in SQL]
        r["run"][view + "_csv"] = [attempt(lambda: e.export(s, view)) for s in SQL]
    if len(e.views) > 1:
        r["compare"] = [attempt(lambda: e.compare(s)) for s in SQL[:3]]
    r["gaps"] = [attempt(lambda: e.gaps(t, v)) for v in e.views for t in ("message", "odd", "nokey", "v")] if n != "u16.db" else []
    res["db"][n] = r; e.close()
e = sqltool.Evidence(str(out / "sms.db")); res["match"] = library_match.match(e, qs); e.close()
(out / "queries.json").write_text(json.dumps(qs))
# ---- decoders
U = plistlib.UID
arch = {"$archiver": "NSKeyedArchiver", "$version": 100000, "$top": {"root": U(1)}, "$objects": ["$null", {"$class": U(5), "NS.keys": [U(2), U(3)], "NS.objects": [U(4), U(6)]}, "when", "list", {"NS.time": 727000000.25, "$class": U(7)}, {"$classname": "NSDictionary", "$classes": ["NSDictionary"]}, {"$class": U(8), "NS.objects": [U(2), U(1), U(9), U(99)]}, {"$classname": "NSDate"}, {"$classname": "NSArray"}, {"$class": U(10), "NS.uuidbytes": bytes(range(16))}, {"$classname": "NSUUID"}]}
pl = {"10": 1, "2": -5, "big": 2 ** 63 + 5, "f": 1.0, "s": "héllo 😀", "d": datetime(2024, 1, 15, 13, 45, 0), "b": b"\x01\x02", "t": True, "n": [1, [2, {}], []], "__proto__": "x", "e": "", "amp": "a&b<c>"}
msg = b"\x08\x96\x01\x12\x07testing\x1a\x06\x08\x01\x12\x02hi" + b"\x21" + struct.pack("<d", 727000000.5) + b"\x2d" + struct.pack("<f", 1.5) + b"\x30" + b"\xff" * 9 + b"\x01" + b"\x3a\x03\xff\xfe\xfd"
blobs = [plistlib.dumps(pl, fmt=plistlib.FMT_BINARY), plistlib.dumps(pl), plistlib.dumps(arch, fmt=plistlib.FMT_BINARY), msg, gzip.compress(msg, mtime=0), zlib.compress(plistlib.dumps(pl, fmt=plistlib.FMT_BINARY)), "plain text".encode(), "wide text".encode("utf-16-le"), "wide text".encode("utf-16-be"), b"\x00", b"\xff\xff", struct.pack("<d", 727000000.0), struct.pack(">f", 0.1), bytes(range(16)), b"", bytes(range(256)) * 20, b"bplist00garbage", b"SQLite format 3\0" + b"\0" * 90, b"\0\0\0\x18ftypheic\0\0", b"\0\0\0\x18ftypisom\0\0", "naïve café\n".encode(), plistlib.dumps(pl, fmt=plistlib.FMT_BINARY)[:-9], gzip.compress(b"a" * 5000, mtime=0)[:-6]]
blobs += [rnd.randbytes(rnd.randint(1, 40)) for _ in range(300)]
res["decode"] = [{"b": base64.b64encode(b).decode(), "out": decoders.decode(b)} for b in blobs]
texts = ["48 65 6c 6c 6f", "0x48,0x65", "X'4865'", "SGVsbG8gd29ybGQ=", "SGVsbG8gd29ybGQ", "hello there", "abc", "zz", "Pz8_Pz8-", "48:65:6C"]
res["bytes"] = [{"t": t, "m": m, "out": attempt(lambda: (lambda x: [x[0].hex(), x[1]])(decoders.to_bytes(t, m))) if True else 0} for t in texts for m in ("auto", "text")]
res["repr"] = [[struct.pack(">d", v).hex(), repr(v)] for v in [0.1, 1e16, 9999999999999998.0, 1e-4, 1e-5, 123.456, 1e100, 5e-324, -2.5e-7, 1e15, 1.7976931348623157e308] + [struct.unpack(">d", rnd.randbytes(8))[0] for _ in range(2000)] if v == v]
(out / "expect.json").write_text(json.dumps(res))

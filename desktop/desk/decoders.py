"""Decoders for pasted values and BLOBs. Everything runs locally."""
import base64, binascii, gzip, plistlib, re, struct, zlib
from datetime import datetime, timedelta, timezone

MAGIC = [("SQLite database", 0, "53514c69746520666f726d6174203300"), ("Binary property list", 0, "62706c697374"), ("JPEG image", 0, "ffd8ff"),
         ("PNG image", 0, "89504e470d0a1a0a"), ("GIF image", 0, "47494638"), ("PDF document", 0, "25504446"),
         ("ZIP container (also docx, xlsx, apk, ipa)", 0, "504b0304"), ("GZIP", 0, "1f8b"), ("SQLite WAL", 0, "377f0682"), ("SQLite WAL", 0, "377f0683"),
         ("SQLite rollback journal", 0, "d9d505f920a163d7"), ("7-Zip", 0, "377abcaf271c"), ("RAR", 0, "526172211a07"), ("Windows EXE/DLL (MZ)", 0, "4d5a"),
         ("ELF binary", 0, "7f454c46"), ("Windows event log (evtx)", 0, "456c6646696c6500"), ("Windows registry hive", 0, "72656766"),
         ("Windows shortcut (LNK)", 0, "4c00000001140200"), ("OLE compound file (doc, xls, msi, jump list)", 0, "d0cf11e0a1b11ae1"),
         ("Prefetch, compressed (MAM)", 0, "4d414d"), ("Prefetch (SCCA)", 4, "53434341"), ("Apple SEGB (Biome) v2", 0, "53454742"),
         ("Apple SEGB (Biome) v1", 52, "53454742"), ("HEIC/HEIF image", 4, "66747970686569"), ("HEIF image", 4, "667479706d696631"),
         ("QuickTime movie", 4, "667479707174"), ("MP4 / ISO media", 4, "66747970"), ("RIFF (WAV, AVI, WebP)", 0, "52494646"),
         ("MP3 with ID3", 0, "494433"), ("Ogg", 0, "4f676753"), ("AMR audio", 0, "2321414d52"), ("EnCase E01", 0, "455646090d0aff00"),
         ("LZFSE compressed", 0, "62767832"), ("LevelDB table footer or other", -8, "57fb808b247547db"), ("Zstandard", 0, "28b52ffd"),
         ("Mach-O 64-bit", 0, "cffaedfe"), ("DEX (Android)", 0, "6465780a"), ("Android binary XML (ABX)", 0, "41425800"), ("XML text", 0, "3c3f786d6c")]


def identify(b):
    out = []
    for name, off, sig in MAGIC:
        s = bytes.fromhex(sig)
        if (b[off:] if off < 0 else b[off:off + len(s)]) == s and name not in out:
            out.append(name)
    if len(out) > 1 and "MP4 / ISO media" in out:  # keep the more specific brand
        out.remove("MP4 / ISO media")
    return out


def to_bytes(text, mode="auto"):
    t = text.strip()
    hexish = re.sub(r"0x|\\x|[\s:,\-]", "", t)
    if hexish[:2] in ("X'", "x'"):
        hexish = hexish[2:].rstrip("'")
    if mode in ("auto", "hex") and hexish and len(hexish) % 2 == 0 and re.fullmatch(r"[0-9a-fA-F]+", hexish):
        return bytes.fromhex(hexish), "hex"
    if mode == "hex":
        raise ValueError("That isn't valid hex.")
    b64 = re.sub(r"\s", "", t).replace("-", "+").replace("_", "/")
    if mode == "base64" or (mode == "auto" and len(b64) >= 8 and re.fullmatch(r"[A-Za-z0-9+/]+={0,2}", b64) and len(b64.rstrip("=")) % 4 != 1):
        try:
            return base64.b64decode(b64 + "=" * (-len(b64) % 4), validate=True), "base64"
        except (binascii.Error, ValueError):
            if mode == "base64":
                raise ValueError("That isn't valid Base64.")
    return text.encode("utf8"), "text"


# ---------- protobuf without a schema
def _varint(b, i):
    n = s = 0
    while True:
        if i >= len(b) or s > 63:
            raise ValueError
        c = b[i]; i += 1
        n |= (c & 127) << s
        if c < 128:
            return n, i
        s += 7


def protobuf(b, depth=0):
    """Returns a list of fields or raises ValueError. Meanings are guesses until checked against a .proto."""
    i, out = 0, []
    if not b or depth > 24:
        raise ValueError
    while i < len(b):
        key, i = _varint(b, i)
        f, w = key >> 3, key & 7
        if not 0 < f < 2 ** 29:
            raise ValueError
        if w == 0:
            v, i = _varint(b, i)
            v &= 2 ** 64 - 1
            d = {"field": f, "type": "varint", "value": str(v)}
            if v >= 2 ** 63:
                d["signed"] = str(v - 2 ** 64)
        elif w in (1, 5):
            n = 8 if w == 1 else 4
            r = b[i:i + n]; i += n
            if len(r) < n:
                raise ValueError
            d = {"field": f, "type": "fixed%d" % (n * 8), "value": str(int.from_bytes(r, "little")),
                 "float": repr(struct.unpack("<d" if n == 8 else "<f", r)[0])}
        elif w == 2:
            n, i = _varint(b, i)
            r = b[i:i + n]; i += n
            if len(r) < n:
                raise ValueError
            d = {"field": f, "type": "bytes", "length": n}
            text = None
            try:
                text = r.decode("utf8")
                if any(ord(c) < 32 and c not in "\r\n\t" for c in text):
                    text = None
            except UnicodeDecodeError:
                pass
            sub = None
            if n and (text is None or len(text) < 2 or not text.isprintable()):
                try:
                    sub = protobuf(r, depth + 1)
                except ValueError:
                    pass
            if sub:
                d.update(type="message", value=sub)
            elif text is not None:
                d.update(type="string", value=text)
            else:
                d.update(value=r.hex() if n <= 2048 else r[:2048].hex() + "…")
        else:
            raise ValueError
        out.append(d)
    return out


# ---------- property lists
def _plain(v, depth=0):
    if depth > 60:
        return "(nested too deeply)"
    if isinstance(v, dict):
        return {str(k): _plain(x, depth + 1) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_plain(x, depth + 1) for x in v]
    if isinstance(v, bytes):
        return {"(data, %d bytes)" % len(v): v[:512].hex() + ("…" if len(v) > 512 else "")}
    if isinstance(v, datetime):
        return v.isoformat() + "Z"
    if isinstance(v, plistlib.UID):
        return "UID(%d)" % v.data
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, int):
        return v if abs(v) < 2 ** 53 else str(v)
    if isinstance(v, float):
        return v if v == v and abs(v) != float("inf") else str(v)
    return str(v)


def unarchive(p):
    """Flatten an NSKeyedArchiver plist into ordinary dictionaries and lists."""
    objs = p["$objects"]

    def go(v, stack):
        if isinstance(v, plistlib.UID):
            if v.data in stack:
                return "(loops back to object %d)" % v.data
            if v.data >= len(objs):
                return "(missing object %d)" % v.data
            return go(objs[v.data], stack + (v.data,)) if len(stack) < 60 else "(nested too deeply)"
        if v == "$null" and isinstance(v, str):
            return None
        if isinstance(v, list):
            return [go(x, stack) for x in v]
        if not isinstance(v, dict):
            return v
        cls = ""
        if "$class" in v:
            c = objs[v["$class"].data]
            cls = c.get("$classname", "") if isinstance(c, dict) else ""
        if "NS.keys" in v:
            return {str(go(k, stack)): go(x, stack) for k, x in zip(v["NS.keys"], v["NS.objects"])}
        if "NS.objects" in v:
            return [go(x, stack) for x in v["NS.objects"]]
        if "NS.string" in v:
            return go(v["NS.string"], stack)
        if "NS.time" in v:
            return (datetime(2001, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=v["NS.time"])).isoformat() + "  (NS.time %r)" % v["NS.time"]
        if "NS.data" in v:
            return go(v["NS.data"], stack)
        if "NS.uuidbytes" in v:
            h = v["NS.uuidbytes"].hex().upper()
            return "-".join((h[:8], h[8:12], h[12:16], h[16:20], h[20:]))
        d = {k: go(x, stack) for k, x in v.items() if k != "$class"}
        return {"(%s)" % cls: d} if cls else d
    return {k: go(v, ()) for k, v in p["$top"].items()}


def _hexdump(b, n=4096):
    return "\n".join("%08x  %-47s  %s" % (i, b[i:i + 16].hex(" "), "".join(chr(c) if 32 <= c < 127 else "." for c in b[i:i + 16]))
                     for i in range(0, min(len(b), n), 16)) + ("\n… %d more bytes" % (len(b) - n) if len(b) > n else "")


def decode(b, depth=0):
    """Everything this BLOB could reasonably be, most specific first."""
    out = [{"name": "Size", "text": "%d bytes" % len(b)}]
    ids = identify(b)
    if ids:
        out.append({"name": "Signature", "text": ", ".join(ids)})
    if b[:6] == b"bplist" or (b.lstrip()[:5] == b"<?xml" and b"<plist" in b[:600]):
        try:
            p = plistlib.loads(b)
            if isinstance(p, dict) and p.get("$archiver") and "$objects" in p:
                try:
                    out.append({"name": "NSKeyedArchiver, unpacked", "tree": _plain(unarchive(p))})
                except Exception as e:
                    out.append({"name": "NSKeyedArchiver", "text": "Could not unpack (%s). Raw plist below." % type(e).__name__})
            out.append({"name": "Property list", "tree": _plain(p)})
        except Exception as e:
            out.append({"name": "Property list", "text": "Looks like a plist but did not parse: %s" % (e or type(e).__name__)})
    if depth < 2:
        for name, wb in (("GZIP", 31), ("zlib", 15)):
            if (wb == 31 and b[:2] == b"\x1f\x8b") or (wb == 15 and b[:1] == b"\x78"):
                try:
                    inner = zlib.decompressobj(wb).decompress(b, 32 << 20)
                    out.append({"name": name + ", decompressed", "inner": decode(inner, depth + 1)})
                except zlib.error:
                    pass
    if not ids and len(b) >= 2:
        try:
            out.append({"name": "Protobuf (no schema, field meanings are not known)", "proto": protobuf(b)})
        except ValueError:
            pass
    for enc in ("utf-8", "utf-16-le", "utf-16-be"):
        try:
            t = b.decode(enc)
        except UnicodeDecodeError:
            continue
        good = sum(c.isprintable() or c in "\r\n\t" for c in t)
        if t and good / len(t) > .95 and (enc == "utf-8" or sum(ord(c) < 0x250 for c in t) / len(t) > .8):
            out.append({"name": enc.upper() + " text", "text": t[:20000]})
    if len(b) in (1, 2, 4, 8, 16):
        rows = []
        for e, n in (("little", "LE"), ("big", "BE")):
            u = int.from_bytes(b, e)
            rows += ["%s unsigned  %d" % (n, u), "%s signed    %d" % (n, int.from_bytes(b, e, signed=True))]
            if len(b) in (4, 8):
                rows.append("%s float     %r" % (n, struct.unpack(("<" if n == "LE" else ">") + ("f" if len(b) == 4 else "d"), b)[0]))
        out.append({"name": "As a number", "text": "\n".join(rows)})
    out.append({"name": "Hex", "text": _hexdump(b)})
    return out


def luhn(s):
    d = [int(c) for c in s][::-1]
    return (sum(d[::2]) + sum(sum(divmod(x * 2, 10)) for x in d[1::2])) % 10 == 0

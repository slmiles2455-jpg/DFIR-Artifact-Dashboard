// Everything that touches evidence runs here, and this worker cuts off its own network access once SQLite has loaded.
import { t as init } from "./vendor/sqlite3.mjs";
import * as make from "./vendor/hash-wasm.mjs";
import { serve } from "./rpc.js";
import { Evidence, hashFile, hex } from "./evidence.js";
import { decode, identify, toBytes } from "./decoders.js";
let S, ev, sid = 0;
const ready = init({ print() { }, printErr() { } }).then(s => { S = s; for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "EventSource", "WebTransport", "Worker", "importScripts", "caches", "indexedDB"]) { for (let o = Object.getPrototypeOf(self); o; o = Object.getPrototypeOf(o)) delete o[k]; Object.defineProperty(self, k, { value: undefined }); } });
const at = id => { if (!ev || id !== sid) throw new Error("That database is no longer open. Open it again."); return ev; };
serve({
  async db_open({ files }) { if (ev) { ev.close(); ev = null; } ev = await Evidence.open(files, S, make); return { sid: ++sid, ...ev.info() }; },
  db_run: a => at(a.sid).run(a.sql, a.view), db_compare: a => at(a.sid).compare(a.sql), db_gaps: a => at(a.sid).gaps(a.table, a.view), db_export: a => at(a.sid).export(a.sql, a.view),
  db_match: a => at(a.sid).match(a.queries, a.view), db_capture: a => at(a.sid).capture(a.sql, a.view, a.engine),
  async db_cell(a) { const b = at(a.sid).bytes(a.row, a.col); return { hex: hex(b.slice(0, 200000)), decoded: await decode(b) }; },
  async decode_text(a) { const [b, how] = toBytes(a.text, a.mode); return { how, decoded: await decode(b) }; },
  async decode_file({ file }) { if (file.size > 64 << 20) throw new Error("That file is over 64 MB. This decoder is for plists, protobufs and other small files."); return { how: "file", decoded: await decode(new Uint8Array(await file.arrayBuffer())) }; },
  async hash_file({ file }) { return { name: file.name, size: file.size, type: identify(new Uint8Array(await file.slice(0, 64).arrayBuffer())), ...await hashFile(file, make) }; },
}, ready);

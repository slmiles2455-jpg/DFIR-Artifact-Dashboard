// What you write is kept in this browser's IndexedDB, one record per item.
const NAME = "dfir-artifact-dashboard", TABLES = ["pins", "notes", "queries", "links", "reports", "docs", "reads", "meta"];
let con;
export const open = () => con || (con = new Promise((ok, bad) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => TABLES.forEach(t => r.result.createObjectStore(t, { keyPath: "id" }));
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); con = null; }; ok(r.result); };
  r.onerror = () => { con = null; bad(new Error("This browser won't let the app store data. Private windows and some workplace settings block it.")); };
}));
const run = async (t, mode, f) => { const d = await open(); return new Promise((ok, bad) => { const x = d.transaction(t, mode, { durability: "strict" }), r = f(x.objectStore(t)); x.oncomplete = () => ok(r && r.result); x.onabort = x.onerror = () => bad(new Error(x.error && x.error.name === "QuotaExceededError" ? "This browser has no more room for the app's data." : "Could not save: " + (x.error && x.error.message))); }); };
export const all = t => run(t, "readonly", s => s.getAll());
export const get = (t, id) => run(t, "readonly", s => s.get(id));
export const put = (t, v) => run(t, "readwrite", s => s.put(v));
export const putAll = (t, vs) => run(t, "readwrite", s => { vs.forEach(v => s.put(v)); });
export const remove = (t, id) => run(t, "readwrite", s => s.delete(id));
let last = 0; // unique across tabs and always larger than any library id
export const newId = () => last = Math.max(last + 1, Date.now() * 100 + Math.floor(Math.random() * 100));

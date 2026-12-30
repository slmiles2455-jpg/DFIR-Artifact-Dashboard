// Small request/reply layer between the page and its background workers.
export function serve(api, ready) {
  self.onmessage = async e => {
    const { id, name, args } = e.data;
    try {
      await ready;
      if (!Object.hasOwn(api, name)) throw new Error("Unknown action.");
      self.postMessage({ id, ok: await api[name](args || {}) });
    } catch (x) { self.postMessage({ id, error: String(x && x.message || x) }); }
  };
}
export function connect(url) {
  const w = new Worker(url, { type: "module" }), wait = new Map(); let n = 0, dead = "";
  w.onmessage = e => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); "error" in e.data ? p[1](new Error(e.data.error)) : p[0](e.data.ok); };
  w.onerror = e => { dead = "Part of the app stopped working. Reload the page." + (e.message ? " (" + e.message + ")" : ""); for (const p of wait.values()) p[1](new Error(dead)); wait.clear(); };
  return (name, args) => new Promise((ok, bad) => { if (dead) return bad(new Error(dead)); wait.set(++n, [ok, bad]); w.postMessage({ id: n, name, args }); });
}

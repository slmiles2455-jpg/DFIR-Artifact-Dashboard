// Keeps a full copy of the app in this browser, so it opens without a connection.
const APP = "dad-app-__BUILD__", CONTENT = "dad-content-__CONTENT__", FILES = [/*FILES*/], BIN = "content.bin?v=__CONTENT__";
self.addEventListener("install", e => e.waitUntil((async () => {
  const c = await caches.open(APP); await c.addAll(FILES.map(f => new Request(f, { cache: "no-cache" }))); const d = await caches.open(CONTENT); if (!await d.match(BIN)) await d.add(BIN);
})()));
self.addEventListener("activate", e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith("dad-") && k !== APP && k !== CONTENT) await caches.delete(k); await clients.claim(); })()));
self.addEventListener("message", e => { if (e.data === "update") self.skipWaiting(); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || !u.href.startsWith(registration.scope)) return;
  e.respondWith((async () => (u.pathname.endsWith("/content.bin") ? await (await caches.open(CONTENT)).match(e.request) : await (await caches.open(APP)).match(e.request, { ignoreSearch: true })) || fetch(e.request))());
});

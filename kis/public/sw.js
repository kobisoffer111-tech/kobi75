/* מטמון של קוד האפליקציה בלבד. תשובות API לעולם לא נשמרות כאן: הנתונים שמורים מוצפנים ב-IndexedDB. */
const CACHE = "kis-shell-v1";
async function store(res) {
  const c = await caches.open(CACHE), html = await res.clone().text(), keep = new Set(["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/pdf.worker.min.mjs"]);
  for (const m of html.matchAll(/["'(\\](\/_next\/static\/[^"'\\)\s]+)/g)) keep.add(m[1]);
  await c.put("/", res.clone());
  await Promise.all([...keep].filter((u) => u !== "/").map(async (u) => {
    if (!u.startsWith("/_next/") || !(await c.match(u))) { const r = await fetch(u); if (r.ok) await c.put(u, r); }
    if (u.endsWith(".css")) { const css = await (await c.match(u)).text(); for (const m of css.matchAll(/url\(["']?([^"')]+)/g)) if (!m[1].startsWith("data:")) { const f = new URL(m[1], new URL(u, location.origin)).pathname; keep.add(f); if (!(await c.match(f))) { const r = await fetch(f); if (r.ok) await c.put(f, r); } } }
  }));
  return keep;
}
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(fetch("/", { credentials: "same-origin" }).then((r) => r.ok && store(r))); });
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith((async () => {
      try { const r = await fetch(e.request); if (r.ok && u.pathname === "/") e.waitUntil(store(r.clone()).catch(() => {})); return r; }
      catch { return (await caches.match("/")) ?? Response.error(); }
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(u.pathname); if (hit && u.pathname.startsWith("/_next/static/")) return hit;
    try { const r = await fetch(e.request); if (r.ok && u.pathname.startsWith("/_next/static/")) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then((x) => x.put(u.pathname, c))); } return r; } catch (err) { if (hit) return hit; throw err; }
  })());
});
self.addEventListener("push", (e) => { let d = {}; try { d = e.data.json(); } catch {} e.waitUntil(self.registration.showNotification(d.title || "כיס", { body: d.body || "", tag: d.tag, icon: "/icon-192.png", badge: "/icon-192.png", lang: "he", dir: "rtl" })); });
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil((async () => { const [w] = await self.clients.matchAll({ type: "window", includeUncontrolled: true }); if (w) return w.focus(); return self.clients.openWindow("/"); })()); });

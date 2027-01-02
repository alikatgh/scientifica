// Scientifica Service Worker v13 — Network-first HTML, code-split lazy chunk recovery, zero stale hash traps
const CACHE = "scientifica-web-v13";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(["/manifest.webmanifest", "/favicon.svg"])).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const oldKeys = keys.filter((k) => k !== CACHE);
      await Promise.all(oldKeys.map((k) => caches.delete(k)));
      await self.clients.claim();

      // If upgrading from an older SW cache (e.g. v2 that served stale index.html),
      // immediately reload open window clients so they load the current hashed JS bundle.
      if (oldKeys.length > 0) {
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of clients) {
          if ("navigate" in client && client.url.startsWith(self.location.origin)) {
            client.navigate(client.url).catch(() => {});
          }
        }
      }
    })()
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept sw.js itself
  if (url.pathname === "/sw.js") return;

  // Network-first with cache: "no-store" for HTML navigation so fresh deploys never serve stale index.html
  if (event.request.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith(".html")) {
    event.respondWith(
      fetch(event.request, { cache: "no-store" })
        .then((resp) => {
          if (resp.ok && resp.headers.get("content-type")?.includes("text/html")) {
            const clone = resp.clone();
            caches.open(CACHE).then((c) => c.put("/", clone)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(event.request).then((m) => m || caches.match("/")))
    );
    return;
  }

  // Immutable hashed assets (/assets/*) and fonts (/fonts/*):
  // Never cache text/html SPA fallbacks; if a stale JS/CSS hash returns text/html, self-heal the client.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          const ct = resp.headers.get("content-type") || "";
          if (resp.ok && !ct.includes("text/html")) {
            const clone = resp.clone();
            caches.open(CACHE).then((c) => c.put(event.request, clone)).catch(() => {});
            return resp;
          }
          // Missing hashed bundle fell through to SPA HTML fallback -> purge cached HTML and recover client
          if (ct.includes("text/html") && (url.pathname.endsWith(".js") || url.pathname.endsWith(".mjs") || url.pathname.endsWith(".css"))) {
            caches.open(CACHE).then((c) => c.delete("/")).catch(() => {});
            if (event.clientId) {
              self.clients.get(event.clientId).then((client) => {
                if (client && "navigate" in client) {
                  client.navigate(client.url).catch(() => {});
                }
              }).catch(() => {});
            }
            return new Response("", { status: 404, statusText: "Asset superseded by new deploy" });
          }
          return resp;
        });
      })
    );
    return;
  }
});

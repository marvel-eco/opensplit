/* SplitEco service worker: makes the app installable and opens instantly.
 * App pages and API calls always go to the network (balances must be fresh);
 * the shell's static files are cached so a reopened app paints straight away,
 * and a page load with no network falls back to the last cached copy. */
const CACHE = "spliteco-v3";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/icons/icon-192.png", "/icons/icon-512.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const path = new URL(req.url).pathname;

  // Share target: a photo shared from another app. Keep it for the page to pick up,
  // then open the app, which starts the scanner with it.
  if (req.method === "POST" && path === "/share-target") {
    e.respondWith(
      (async () => {
        try {
          const form = await req.formData();
          const file = form.get("file");
          if (file && typeof file !== "string") {
            const cache = await caches.open("spliteco-share");
            await cache.put("/shared-file", new Response(file, { headers: { "content-type": file.type || "image/jpeg", "x-name": encodeURIComponent(file.name || "shared") } }));
            return Response.redirect("/orgs?share=1", 303);
          }
        } catch {
          // fall through
        }
        return Response.redirect("/orgs", 303);
      })(),
    );
    return;
  }

  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API lives on another host: never touched

  // Fingerprinted build files and icons: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Pages: network first, last good copy when offline.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/orgs") || Response.error())),
    );
  }
});

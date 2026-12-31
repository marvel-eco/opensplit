/* SplitEco service worker: makes the app installable and opens instantly.
 * App pages and API calls always go to the network (balances must be fresh);
 * the shell's static files are cached so a reopened app paints straight away,
 * and a page load with no network falls back to the last cached copy. */
const CACHE = "spliteco-v7";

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

  // A payment link holds a secret and changes by the minute: never keep a copy.
  if (url.pathname.startsWith("/pay/")) return;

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

// Push: someone added an expense, paid you, commented. The payload is
// { title, body, url, tag } from the API (encrypted in transit).
self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: "SplitEco", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      // SplitEco is open on screen: the live channel already showed it.
      if (wins.some((w) => w.visibilityState === "visible")) return undefined;
      return self.registration.showNotification(data.title || "SplitEco", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || undefined,
      data: { url: data.url || "/orgs" },
      });
    }),
  );
});

// Tap: focus an open SplitEco window and take it there, or open one.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/orgs", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          return w.navigate(url).then((nw) => (nw || w).focus());
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

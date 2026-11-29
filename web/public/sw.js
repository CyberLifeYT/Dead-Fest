// Caches the app shell so the site opens instantly on a weak signal and shows a notice offline.
// API calls are never cached here: the live data always comes from the phone server.
const SHELL = "df-shell-v8";
const FILES = ["/", "/css/app.css", "/css/admin.css", "/js/boot.js", "/js/main.js", "/js/core.js", "/js/ui.js", "/js/screens/player.js", "/js/screens/community.js",
  "/js/screens/more.js", "/js/admin.js", "/js/fb.js",
  "/vendor/firebase-app-compat.js", "/vendor/firebase-auth-compat.js", "/vendor/firebase-firestore-compat.js", "/shared/economy.js", "/shared/catalog.js", "/shared/moderation.js", "/icon.svg", "/icon.png",
  "/fonts/chakra-petch-500.woff2", "/fonts/chakra-petch-600.woff2", "/fonts/chakra-petch-700.woff2", "/fonts/inter-400.woff2", "/fonts/jetbrains-mono-400.woff2"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Network first (always the newest code), the cached copy when the network is down or slow.
  const page = e.request.mode === "navigate" ? "/" : url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    try {
      const fresh = await Promise.race([fetch(e.request), new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 4000))]);
      if (fresh.ok) cache.put(page, fresh.clone());
      return fresh;
    } catch {
      return (await cache.match(page)) || (await cache.match(e.request)) || Response.error();
    }
  })());
});

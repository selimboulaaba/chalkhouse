// Shows offline.html when a page can't be loaded. Nothing else is cached on purpose: the game's code, its
// WebAssembly and the server have to match, so players always get the version that is deployed.

// Registered as /sw.js?v=<build id>, so every deploy saves a fresh offline.html.
const CACHE = `offline-${new URL(self.location.href).searchParams.get("v")}`;
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("offline-") && key !== CACHE) await caches.delete(key);
      // The page request starts right away instead of waiting for this worker to wake up.
      await self.registration.navigationPreload?.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(event.request));
      } catch {
        return (await caches.match(OFFLINE)) ?? Response.error();
      }
    })(),
  );
});

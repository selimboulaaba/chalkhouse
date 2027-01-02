// What works without a connection: a page that says so (offline.html), and games against the bot.
// The saved copy is only for when the network fails. Online, everything comes from the server, so players always get
// the version that is deployed.

// Registered as /sw.js?v=<build id>, so every deploy saves its own files.
const BUILD = new URL(self.location.href).searchParams.get("v");
const OFFLINE_CACHE = `offline-${BUILD}`;
const GAME_CACHE = `game-${BUILD}`;
const OFFLINE = "/offline.html";
const GAME = "/play/solo";
/** What a game loads, besides its page. */
const GAME_FILES = ["/_next/static/", "/models/", "/sounds/"];
const AT_ONCE = 4;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // The last build's game stays until this one's is complete (saveGame).
      await deleteOthers("offline-", OFFLINE_CACHE);
      // The page request starts right away instead of waiting for this worker to wake up.
      await self.registration.navigationPreload?.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode === "navigate") event.respondWith(openPage(event, url.pathname));
  else if (request.method === "GET" && url.origin === self.location.origin && GAME_FILES.some((p) => url.pathname.startsWith(p)))
    event.respondWith(fetch(request).catch(async () => (await saved(request)) ?? Response.error()));
});

// lib/offline.ts asks for this when there's nothing better to do with the connection.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "save-game") return;
  event.waitUntil(
    saveGame(event.data.files).catch(() => {
      // Offline, or no space left. The next page load asks again and carries on from here.
    }),
  );
});

/** The address of a game has its settings in the query, and Next varies pages on headers only it sends. */
const saved = (request) => caches.match(request, { ignoreSearch: true, ignoreVary: true });

async function openPage(event, path) {
  try {
    return (await event.preloadResponse) ?? (await fetch(event.request));
  } catch {
    return (path === GAME && (await saved(GAME))) || (await saved(OFFLINE)) || Response.error();
  }
}

async function deleteOthers(prefix, keep) {
  for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== keep) await caches.delete(key);
}

/** The build's own files named in a page, script or stylesheet. Scripts name the ones they load later. */
function filesIn(text) {
  const found = text.match(/(?:static|\.\.)\/(?:chunks|media|css)\/[\w.~/-]+?\.(?:js|css|woff2?|wasm)\b/g) ?? [];
  return found.map((f) => `/_next/${f.replace(/^\.\./, "static")}`);
}

/** Saves the solo game with everything it can load. The page goes in last: when it's there, the rest is too. */
async function saveGame(files) {
  const cache = await caches.open(GAME_CACHE);
  if (await cache.match(GAME)) return;
  const page = await fetch(GAME, { cache: "no-cache" });
  if (!page.ok) throw new Error(`${GAME}: ${page.status}`);

  const queue = [...new Set([...files, ...filesIn(await page.clone().text())])];
  const seen = new Set(queue);
  const save = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      // Files of the build have a hash in their name, so one from an earlier try is still right.
      let res = url.startsWith("/_next/") ? await cache.match(url) : undefined;
      if (!res) {
        res = await fetch(url);
        // Something that only looked like a file name.
        if (res.status === 404) continue;
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        await cache.put(url, res.clone());
      }
      if (!/\.(js|css)$/.test(url)) continue;
      for (const file of filesIn(await res.text())) {
        if (seen.has(file)) continue;
        seen.add(file);
        queue.push(file);
      }
    }
  };
  // In rounds: a worker that runs dry may stop just before another one finds more files.
  while (queue.length) await Promise.all(Array.from({ length: AT_ONCE }, save));

  await cache.put(GAME, page);
  await deleteOthers("game-", GAME_CACHE);
}

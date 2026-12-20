/* EHS static-file cache (service worker), 2026-12-21.
 *
 * GitHub Pages serves every file with max-age=600, so after 10 minutes each page visit
 * re-checks about 20 scripts and stylesheets with the server. Files whose URL carries a
 * version (?v=... on our pages, or a versioned name under vendor/) never change for that
 * URL, so this worker keeps them and answers from the cache.
 *
 * What it never touches: pages (HTML navigations), anything without a version, anything
 * not a GET, and every other origin (Supabase login and data, analytics). Those go to the
 * network exactly as before. No account, token or business data is ever stored here.
 *
 * Kill switch: replace this file with one that only calls self.registration.unregister()
 * and deletes caches; every open page picks it up on its next navigation.
 */
"use strict";
const CACHE = "ehs-static-v1";
const MAX_ENTRIES = 300;
const REFRESH_MS = 3600000;

function cacheable(request) {
  if (request.method !== "GET" || request.mode === "navigate") return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return false;
  const name = url.pathname.slice(scope.pathname.length);
  if (!/\.(?:js|css|svg|webp|png|woff2?)$/.test(name)) return false;
  if (/^vendor\/[^/]+-\d+\.\d+\.\d+[^/]*\.js$/.test(name)) return true;
  return url.searchParams.has("v") && /^[\w.-]{1,64}$/.test(url.searchParams.get("v"));
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("ehs-static-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (!cacheable(request)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) {
      // Safety net for a file changed without a new ?v=: an entry older than an hour is
      // refreshed in the background, so the next visit gets the server's copy.
      const age = Date.now() - Date.parse(hit.headers.get("date") || "");
      if (!(age < REFRESH_MS)) event.waitUntil(fetch(request).then(r => r.ok && r.type === "basic" ? cache.put(request, r) : null).catch(() => {}));
      return hit;
    }
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      event.waitUntil(cache.put(request, copy).then(() => trim(cache)).catch(() => {}));
    }
    return response;
  })());
});

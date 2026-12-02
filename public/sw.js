// Service worker for Orchestration Score.
//
// SW_APP_VERSION must match package.json version (guarded by a test in
// pwa-wiring.test.ts). A byte change here is what makes the browser
// install a new worker on the next load, which is what surfaces the
// update banner — a release that changes only the app bundle would
// otherwise never trigger updatefound.
const SW_APP_VERSION = "0.0.1";

const DEFAULT_CACHE_NAME = "orchestration-score-runtime";
const STABLE_PRECACHE = [
  "/",
  "/present-b1-2.musicxml",
  "/reference-p1.png",
];

let currentCacheName = DEFAULT_CACHE_NAME;
let currentPrecache = new Set(STABLE_PRECACHE);

// W3 (worker fix): a service worker is stopped when idle and restarted
// on the next fetch — module-level `let` state does NOT survive that
// restart. The R2 design passed the cache name + precache list via
// postMessage only, so after a restart the worker forgot the versioned
// cache (where the JS bundle lives) and served the bundle from the
// network, breaking offline reload (verified 2026-11-29: bundle in the
// versioned cache, offline fetch still ERR_FAILED). The setup is
// therefore persisted in a dedicated Cache Storage entry and reloaded
// at the start of every event handler.
const META_CACHE_NAME = "orchestration-score-meta";
const META_KEY = "/__pwa-setup__";
// A shared promise: several fetches can arrive while the worker is
// still reading the persisted setup, and every one of them must wait
// for the same read — a plain boolean flag would let a concurrent
// fetch proceed with the default (wrong) cache name.
let setupPromise = null;

async function loadSetup() {
  if (!setupPromise) {
    setupPromise = (async () => {
      try {
        const meta = await caches.open(META_CACHE_NAME);
        const stored = await meta.match(META_KEY);

        if (!stored) {
          return;
        }

        const data = await stored.json();

        if (typeof data.cacheName === "string" && data.cacheName) {
          currentCacheName = data.cacheName;
        }

        if (Array.isArray(data.precache)) {
          currentPrecache = normalizedPrecache(data.precache);
        }
      } catch {
        // A missing or unreadable setup entry leaves the defaults in
        // place; the next PWA_SETUP message re-saves it.
      }
    })();
  }

  await setupPromise;
}

async function saveSetup() {
  const meta = await caches.open(META_CACHE_NAME);
  await meta.put(
    META_KEY,
    new Response(
      JSON.stringify({
        cacheName: currentCacheName,
        precache: [...currentPrecache],
      }),
      { headers: { "content-type": "application/json" } },
    ),
  );
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

function normalizeSameOriginPath(value) {
  if (!isNonEmptyString(value)) {
    return null;
  }

  try {
    const url = new URL(value, self.location.origin);

    if (url.origin !== self.location.origin) {
      return null;
    }

    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function normalizedPrecache(values) {
  const paths = new Set(STABLE_PRECACHE);

  if (!Array.isArray(values)) {
    return paths;
  }

  for (const value of values) {
    const path = normalizeSameOriginPath(value);

    if (path !== null) {
      paths.add(path);
    }
  }

  return paths;
}

async function cacheMissing(cacheName, paths) {
  const cache = await caches.open(cacheName);

  await Promise.all(
    Array.from(paths, async (path) => {
      const request = new Request(path, { credentials: "same-origin" });
      const cached = await cache.match(request, { ignoreVary: true });

      if (cached) {
        return;
      }

      try {
        const response = await fetch(request);

        if (response.ok) {
          await cache.put(request, response.clone());
        }
      } catch {
        // A later setup message or runtime request can retry this URL.
      }
    }),
  );
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(currentCacheName);

  try {
    const response = await fetch(request);

    if (response.ok && new URL(request.url).origin === self.location.origin) {
      await cache.put("/", response.clone());
    }

    return response;
  } catch (error) {
    const cachedShell = await cache.match("/", { ignoreVary: true });

    if (cachedShell) {
      return cachedShell;
    }

    throw error;
  }
}

async function revalidate(cache, request) {
  try {
    const response = await fetch(request);

    if (response.ok) {
      await cache.put(request, response.clone());
    }
  } catch {
    // Keep serving the cached response until a later revalidation succeeds.
  }
}

async function cacheFirstWithRevalidate(event, request) {
  const cache = await caches.open(currentCacheName);
  const cached = await cache.match(request, { ignoreVary: true });

  if (cached) {
    event.waitUntil(revalidate(cache, request));
    return cached;
  }

  const response = await fetch(request);

  if (response.ok) {
    event.waitUntil(cache.put(request, response.clone()));
  }

  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await loadSetup();
      await cacheMissing(currentCacheName, currentPrecache);
    })(),
  );
});

self.addEventListener("message", (event) => {
  const message = event.data;

  if (!message || typeof message !== "object") {
    return;
  }

  if (message.type === "PWA_SETUP") {
    if (isNonEmptyString(message.cacheName)) {
      currentCacheName = message.cacheName;
    }

    currentPrecache = normalizedPrecache(message.precache);
    event.waitUntil(
      (async () => {
        await saveSetup();
        await cacheMissing(currentCacheName, currentPrecache);
      })(),
    );
    return;
  }

  if (message.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await loadSetup();
      const cacheNames = await caches.keys();

      await Promise.all(
        cacheNames.map((cacheName) => {
          // Keep the meta cache: it holds the persisted setup (W3).
          if (
            cacheName !== currentCacheName &&
            cacheName !== META_CACHE_NAME
          ) {
            return caches.delete(cacheName);
          }

          return Promise.resolve(false);
        }),
      );

      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  const requestPath = `${url.pathname}${url.search}`;

  event.respondWith(
    (async () => {
      // W3: reload the persisted setup — the worker may have restarted
      // since the app last posted PWA_SETUP.
      await loadSetup();
      const cache = await caches.open(currentCacheName);
      // W4: ignoreVary — the dev/preview server answers `Vary: Origin`.
      // The worker's own precache fetch sends no Origin header, but the
      // page's module-script fetch sends `Origin:` (cors mode), so a
      // plain cache.match(pageRequest) misses the stored entry even
      // though the URL is identical (verified 2026-11-29: the bundle
      // was in the cache, the offline fetch still ERR_FAILED).
      const alreadyCached = await cache.match(request, {
        ignoreVary: true,
      });

      if (currentPrecache.has(requestPath) || alreadyCached) {
        return cacheFirstWithRevalidate(event, request);
      }

      return fetch(request);
    })(),
  );
});

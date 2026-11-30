/* ---------------------------------------------------------------------------
 * Saathi service worker — hand written, no build step.
 *
 *  • Pre-caches the app shell (/, /offline + brand icons).
 *  • Navigations are network-first with a cached-shell/offline fallback.
 *  • Hashed Next.js static assets use stale-while-revalidate.
 *  • Cross-origin requests (the FastAPI backend) are never intercepted.
 *
 *  Bump CACHE_VERSION on release so clients drop the previous shell.
 * ------------------------------------------------------------------------- */

const CACHE_VERSION = "saathi-v5";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const OFFLINE_URL = "/offline";

const SHELL_ASSETS = [
  "/",
  "/offline",
  "/manifest.webmanifest",
  "/logo.svg",
  "/favicon.svg",
  "/favicon.ico",
  "/apple-touch-icon-180x180.png",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/fonts/inter-latin.woff2",
  "/fonts/noto-sans-devanagari.woff2",
  "/fonts/jetbrains-mono-latin.woff2",
  "/fonts/newsreader-latin.woff2",
];

const STATIC_FILE_PATTERN =
  /\.(?:css|js|mjs|json|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|txt|webmanifest)$/i;

/* ------------------------------------------------------------------ install */
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_ASSETS.map(async (asset) => {
          try {
            await cache.add(new Request(asset, { cache: "reload" }));
          } catch (error) {
            // A single missing asset must not abort the whole install.
            console.warn("[saathi-sw] precache skipped", asset, error);
          }
        }),
      );

      // The shell HTML references hashed Next.js chunks that are not knowable
      // at authoring time. Read each route's HTML back and pre-cache the exact
      // scripts/styles it needs so a cold offline launch renders fully.
      await Promise.all(
        ["/", "/offline"].map((route) => precacheRouteAssets(route)),
      );

      await self.skipWaiting();
    })(),
  );
});

/** Extract /_next/static asset URLs from a route's HTML and cache them. */
async function precacheRouteAssets(route) {
  try {
    const response = await fetch(new Request(route, { cache: "reload" }));
    if (!response.ok) return;
    const html = await response.clone().text();
    const cache = await caches.open(STATIC_CACHE);
    const matches = html.match(/\/_next\/static\/[^"'\s<>\\]+/g) ?? [];
    const assets = [...new Set(matches)].filter((path) => /\.(?:js|css)$/.test(path));
    await Promise.all(
      assets.map(async (path) => {
        try {
          await cache.add(new Request(path, { cache: "reload" }));
        } catch (error) {
          console.warn("[saathi-sw] static precache skipped", path, error);
        }
      }),
    );
  } catch (error) {
    console.warn("[saathi-sw] route asset scan failed", route, error);
  }
}

/* ----------------------------------------------------------------- activate */
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !key.startsWith(CACHE_VERSION)).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

/* ------------------------------------------------------------------ message */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

/* -------------------------------------------------------------------- fetch */
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Only the app origin is ours; backend calls go straight to the network.
  if (url.origin !== self.location.origin) return;

  // Never cache the service worker script itself.
  if (url.pathname === "/sw.js") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || STATIC_FILE_PATTERN.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

/* ---------------------------------------------------------------- strategies */

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;

    const shellFallback = await cache.match("/", { ignoreSearch: true });
    const offline =
      (await caches.match(OFFLINE_URL, { ignoreSearch: true })) ?? shellFallback;

    if (offline) return offline;

    return new Response(
      "<!doctype html><meta charset=utf-8><title>Offline · Saathi</title><body style='font-family:system-ui;background:#f7f6f3;color:#18181b;display:grid;place-items:center;min-height:100vh;margin:0'><div style='text-align:center'><h1 style='margin:0 0 8px'>Aap offline hain</h1><p style='color:#666460;margin:0'>Reconnect to book a doctor or check the queue.</p></div>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreSearch: false });

  const network = fetch(request)
    .then((response) => {
      if (response && response.status === 200 && response.type === "basic") {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  return cached || (await network) || Response.error();
}

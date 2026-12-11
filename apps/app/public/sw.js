// Withink PWA Service Worker
// Strategy:
//  - Navigation (HTML documents): network-first. Cached ONLY for zero-knowledge
//    accounts (the `withink-zk` hint cookie), whose server-rendered HTML has no
//    decryption key and therefore contains no journal plaintext. Legacy
//    accounts' HTML may contain decrypted content and is never cached.
//  - The shell cache is keyed by the account id; a cached document is served
//    only when the current `withink-zk` cookie names the same account. Sign-out
//    purges every cache (see `sw-cache.ts`).
//  - Static assets: cache-first (they are content-hashed / immutable).
//  - On offline navigation with no matching shell: serve offline.html.
//  - Message channel so the app can purge all caches on logout/account deletion.
const CACHE_NAME = "withink-static-v4";
const SHELL_CACHE = "withink-shell-v4";
const SHELL_PREFIX = "/__withink-shell/";
const STATIC_ASSETS = [
  "/manifest.json",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon.svg",
  "/offline.html",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch((err) => console.error("[SW] Failed to pre-cache static assets:", err))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== SHELL_CACHE)
            .map((key) => caches.delete(key))
        )
      )
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_CACHES") {
    const purge = caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))));
    if (typeof event.waitUntil === "function") {
      event.waitUntil(purge);
    }
    if (event.source && typeof event.source.postMessage === "function") {
      event.source.postMessage({ type: "CACHES_CLEARED" });
    }
  }
  if (event.data && event.data.type === "SET_ACTIVE_ACCOUNT") {
    // The app owns the account id; the worker never derives it from content.
    const set = setActiveAccount(event.data.accountId || null);
    if (typeof event.waitUntil === "function") event.waitUntil(set);
  }
});

// Web Push: notifications are rendered by the service worker so they arrive
// even when no tab is open. Tapping one focuses an existing tab or opens the
// target route.
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Withink", body: event.data ? event.data.text() : "" };
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || "Withink", {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.tag || undefined,
      data: { url: payload.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target =
    (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            if (new URL(client.url).origin !== self.location.origin) continue;
          } catch {
            continue;
          }
          if (typeof client.navigate === "function") {
            return client.navigate(target).then(() => client.focus());
          }
          return client.focus();
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(target);
        }
      })
  );
});

/** Reads a cookie value from a request's Cookie header (SW has no document). */
function readCookie(req, name) {
  const header = req.headers.get("cookie") || "";
  const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match && match[1] ? decodeURIComponent(match[1]) : null;
}

/** Cache key for one account's rendered shell at a pathname (+query). */
function shellKey(accountId, pathnameAndQuery) {
  return new Request(
    self.location.origin +
      SHELL_PREFIX +
      encodeURIComponent(accountId) +
      encodeURIComponent(pathnameAndQuery),
  );
}

const ACTIVE_ACCOUNT_KEY = "/__withink-active-account";

/**
 * The active account is announced by the app (ProfileSeeder) rather than read
 * from the Cookie header: some browsers do not expose cookies on FetchEvent
 * requests. The marker lives in Cache Storage so it survives worker restarts.
 */
async function setActiveAccount(accountId) {
  const cache = await caches.open(SHELL_CACHE);
  const marker = new Request(self.location.origin + ACTIVE_ACCOUNT_KEY);
  if (!accountId) {
    await cache.delete(marker);
    for (const request of await cache.keys()) {
      if (request.url.includes(SHELL_PREFIX)) await cache.delete(request);
    }
    return;
  }
  await cache.put(
    marker,
    new Response(accountId, { headers: { "content-type": "text/plain" } }),
  );
  // Defense in depth: a switch must not leave the previous account's shell.
  const encoded = encodeURIComponent(accountId);
  for (const request of await cache.keys()) {
    if (
      request.url.includes(SHELL_PREFIX) &&
      !request.url.includes(encoded)
    ) {
      await cache.delete(request);
    }
  }
}

async function activeAccount(req) {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(
      new Request(self.location.origin + ACTIVE_ACCOUNT_KEY),
    );
    if (hit) {
      const id = (await hit.text()).trim();
      if (id) return id;
    }
  } catch {
    // fall through to the cookie hint
  }
  return readCookie(req, "withink-zk");
}

async function cacheShell(req, response) {
  // Only ZK accounts. The server cannot decrypt their content, so this document
  // carries ciphertext/empty entry areas — never journal plaintext.
  const accountId = await activeAccount(req);
  if (!accountId || !response || response.status !== 200) return;
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return;
  try {
    const url = new URL(req.url);
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(
      shellKey(accountId, url.pathname + url.search),
      response.clone(),
    );
  } catch (err) {
    console.error("[SW] Failed to cache offline shell:", err);
  }
}

async function matchShell(req) {
  const accountId = await activeAccount(req);
  if (!accountId) return null;
  const url = new URL(req.url);
  const cache = await caches.open(SHELL_CACHE);
  // Exact URL first, then the same path without a query, then the archive and
  // dashboard as useful fallbacks for a cold start.
  const candidates = [
    url.pathname + url.search,
    url.pathname,
    "/entries",
    "/",
  ];
  for (const candidate of candidates) {
    const hit = await cache.match(shellKey(accountId, candidate));
    if (hit) return hit;
  }
  return null;
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname === "/manifest.json" ||
    url.pathname === "/icon.svg"
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only handle same-origin GET requests.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Never intercept API calls, auth endpoints, or dev HMR.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.includes("/_next/webpack-hmr")
  ) {
    return;
  }

  // Navigations: network-first. On success, cache a ZK account's shell. When
  // offline, serve that account's cached shell (cold start/refresh/relaunch);
  // otherwise the honest offline card.
  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(req)
        .then(async (response) => {
          await cacheShell(req, response);
          return response;
        })
        .catch(async () => {
          const shell = await matchShell(req);
          if (shell) return shell;
          const offline = await caches.match("/offline.html");
          return offline || Response.error();
        })
    );
    return;
  }

  // Immutable/versioned static assets: cache-first, populate cache on miss.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => {
                try {
                  cache.put(req, copy);
                } catch (err) {
                  console.error("[SW] Failed to cache asset:", err);
                }
              })
              .catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  // Everything else: network only.
});

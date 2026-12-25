/// <reference lib="webworker" />

const CACHE_VERSION = "axis-pwa-v3";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;
const DATA_CACHE = `${CACHE_VERSION}-data`;

const STATIC_ASSETS = [
  "/manifest.json",
  "/offline.html",
  "/logo.svg",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
];

const SAME_ORIGIN = self.location.origin;

// How long to wait for the network when a saved copy could be shown instead.
const PAGE_WAIT_MS = 3000;
// In-app navigation falls back to a full page load, which is more disruptive, so it waits longer.
const RSC_WAIT_MS = 8000;
const DATA_WAIT_MS = 3000;

const DAY_MS = 24 * 60 * 60 * 1000;
const STATIC_UNUSED_MS = 30 * DAY_MS;
const LAST_USED_HEADER = "x-axis-last-used";
const MAX_SAVED_NAVIGATIONS = 60;
const MAX_SAVED_DATA = 60;

/**
 * Pages opened from a saved copy: "waiting" for the network, or "updated" once a newer version is
 * saved. Kept until the page asks, because the newer version can arrive before the app has started.
 */
const savedPages = new Map();

let cleanedUp = false;

// No skipWaiting(): an update waits until the app is closed. Taking over a running app makes Safari
// drop the files the old worker was loading, and the page being opened fails.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.flatMap((key) => !key.startsWith(CACHE_VERSION) ? [caches.delete(key)] : [])
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== SAME_ORIGIN) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(event, STATIC_CACHE));
    return;
  }

  if (isNavigationLikeRequest(request, url)) {
    event.respondWith(networkFirstPage(event));
    return;
  }

  if (isCacheableDataRequest(request, url)) {
    event.respondWith(networkFirstJson(event));
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_AXIS_CACHE") {
    event.waitUntil(
      deleteAxisCaches().then(() => {
        event.source?.postMessage({ type: "AXIS_CACHE_CLEARED" });
      })
    );
    return;
  }

  if (event.data?.type === "AXIS_PAGE_STATUS") {
    const { url } = event.data;
    const state = savedPages.get(url);
    if (state === "waiting") event.source?.postMessage({ type: "AXIS_PAGE_SAVED", url });
    if (state === "updated") {
      savedPages.delete(url);
      event.source?.postMessage({ type: "AXIS_PAGE_UPDATED", url });
    }
    // Here rather than in "activate", which holds up every request until it is done.
    if (!cleanedUp) {
      cleanedUp = true;
      event.waitUntil(removeUnusedStatic().catch(() => {}));
    }
    return;
  }

  if (event.data?.type === "CLOSE_PLAN_NOTIFICATIONS") {
    const { date } = event.data;
    if (!date) return;
    event.waitUntil(
      self.registration.getNotifications().then((notifications) => {
        for (const notification of notifications) {
          const tag = notification.tag;
          if (tag?.endsWith(`:${date}`)) {
            notification.close();
          }
        }
      }).catch(() => {})
    );
  }
});

self.addEventListener("push", (event) => {
  const payload = readPushPayload(event);
  if (!payload) return;

  const title = payload.title || "Axis";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body,
      icon: payload.icon || "/icons/icon-192.svg",
      badge: payload.badge || "/icons/icon-192.svg",
      tag: payload.tag,
      data: {
        url: payload.url || "/dashboard",
      },
      timestamp: payload.timestamp || Date.now(),
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url === targetUrl);
      if (existing) return existing.focus();
      return self.clients.openWindow(targetUrl);
    })
  );
});

function readPushPayload(event) {
  if (!event.data) return null;
  try {
    return event.data.json();
  } catch {
    return {
      title: "Axis",
      body: event.data.text(),
      url: "/dashboard",
    };
  }
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.json" ||
    url.pathname === "/logo.svg" ||
    url.pathname === "/offline.html"
  );
}

function isNavigationLikeRequest(request, url) {
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/auth/")) return false;
  if (url.pathname.startsWith("/_next/image")) return false;
  if (url.pathname === "/sw.js") return false;

  return (
    request.mode === "navigate" ||
    request.headers.get("accept")?.includes("text/html") ||
    request.headers.get("rsc") === "1" ||
    url.searchParams.has("_rsc")
  );
}

function isCacheableDataRequest(request, url) {
  if (request.headers.get("accept")?.includes("text/html")) return false;

  return (
    url.pathname.startsWith("/api/strava/streams/") ||
    url.pathname === "/api/strava/zones"
  );
}

async function cacheFirst(event, cacheName) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    if (Date.now() - lastUsed(cached) > DAY_MS) event.waitUntil(putStamped(cache, request, cached.clone()));
    return cached;
  }

  const response = await fetch(request);
  if (isCacheable(response)) {
    event.waitUntil(putStamped(cache, request, response.clone()));
  }
  return response;
}

function lastUsed(response) {
  return Number(response.headers.get(LAST_USED_HEADER)) || 0;
}

async function putStamped(cache, request, response) {
  const headers = new Headers(response.headers);
  headers.set(LAST_USED_HEADER, String(Date.now()));
  await cache.put(request, new Response(response.body, { status: response.status, headers }));
}

/** Every deploy adds new app files under new names, so files nobody uses any more have to go. */
async function removeUnusedStatic() {
  const cache = await caches.open(STATIC_CACHE);
  for (const request of await cache.keys()) {
    if (!new URL(request.url).pathname.startsWith("/_next/static/")) continue;
    const response = await cache.match(request);
    if (!response) continue;
    const used = lastUsed(response);
    // Saved before dates were recorded: start counting from now.
    if (!used) await putStamped(cache, request, response);
    else if (Date.now() - used > STATIC_UNUSED_MS) await cache.delete(request);
  }
}

/** Drops the oldest entries that `matches` accepts until at most `max` are left. */
async function trimCache(cache, max, matches = () => true) {
  const requests = (await cache.keys()).filter(matches);
  await Promise.all(requests.slice(0, Math.max(0, requests.length - max)).map((request) => cache.delete(request)));
}

/** Saving can fail, for example when storage is full. The response itself is still good then. */
function trySave(cache, request, response) {
  return cache.put(request, response).then(() => true, () => false);
}

/** Resolves to null if `promise` has not settled after `ms`. Rejections pass through. */
function within(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function networkFirstJson(event) {
  const { request } = event;
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(request);

  const network = fetch(request).then(async (response) => {
    if (isCacheable(response) && await trySave(cache, request, response.clone())) {
      await trimCache(cache, MAX_SAVED_DATA);
    }
    return response;
  });
  if (!cached) return network.catch(() => Response.error());

  event.waitUntil(network.catch(() => {}));
  return (await within(network, DATA_WAIT_MS).catch(() => null)) ?? cached;
}

async function networkFirstPage(event) {
  const { request } = event;
  const cache = await caches.open(PAGE_CACHE);
  const isNavigation = request.mode === "navigate";
  const page = pageUrl(request.url);
  savedPages.delete(page);

  const network = fetch(request).then(async (response) => {
    const saved = isCacheable(response) && await trySave(cache, request, response.clone());
    if (saved && !isNavigation) await trimCache(cache, MAX_SAVED_NAVIGATIONS, isInAppNavigation);
    if (savedPages.has(page)) await finishSavedPage(page, saved);
    return response;
  });
  let pending = true;
  event.waitUntil(network.catch(() => finishSavedPage(page, false)).finally(() => { pending = false; }));

  const cached = await cache.match(request);
  if (cached) {
    const response = await within(network, isNavigation ? PAGE_WAIT_MS : RSC_WAIT_MS).catch(() => null);
    if (response) return response;
    if (pending) savedPages.set(page, "waiting");
    return cached;
  }

  if (!isNavigation && await cache.match(page)) {
    // An error makes the app load the page in full, which the saved copy above can answer.
    return (await within(network, RSC_WAIT_MS).catch(() => null)) ?? Response.error();
  }

  try {
    return await network;
  } catch {
    return (isNavigation && await caches.open(STATIC_CACHE).then((files) => files.match("/offline.html"))) || Response.error();
  }
}

function isInAppNavigation(request) {
  return new URL(request.url).searchParams.has("_rsc");
}

/** The address of the full page behind any request for it. */
function pageUrl(requestUrl) {
  const url = new URL(requestUrl);
  url.searchParams.delete("_rsc");
  return url.href;
}

async function finishSavedPage(page, updated) {
  if (!updated) {
    savedPages.delete(page);
    return;
  }
  savedPages.set(page, "updated");
  const clients = await self.clients.matchAll({ type: "window" });
  for (const client of clients) client.postMessage({ type: "AXIS_PAGE_UPDATED", url: page });
}

function isCacheable(response) {
  return response && response.ok && response.status === 200 && response.type === "basic";
}

async function deleteAxisCaches() {
  const keys = await caches.keys();
  await Promise.all(keys.flatMap((key) => key.startsWith("axis-pwa-") ? [caches.delete(key)] : []));
}

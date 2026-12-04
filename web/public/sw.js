/*
 * Lexify service worker.
 *
 * Keeps lessons a student has opened readable without a connection:
 *   - lesson pages (/{locale}/app/lesson/{id}): network first; every successful
 *     load is saved, and the saved copy is served when the network is down;
 *   - build assets (/_next/static/**): cache first, since their file names
 *     change with every build;
 *   - any other page: network only, with a static offline page as the fallback;
 *   - everything else (API calls, POSTs, other origins, RSC fetches) is left to
 *     the browser untouched.
 *
 * Signing out deletes the saved lessons (lib/offline.ts).
 */

const VERSION = "v1";
const STATIC_CACHE = `lexify-static-${VERSION}`;
const LESSON_CACHE = `lexify-lessons-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const MAX_LESSONS = 30;
const MAX_STATIC = 300;
const LESSON_PATH = /^\/[a-z]{2}\/app\/lesson\/[^/]+\/?$/;

function routeFor(request) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  if (url.pathname.startsWith("/_next/static/")) return "static";
  if (request.mode !== "navigate") return null;
  return LESSON_PATH.test(url.pathname) ? "lesson" : "page";
}

/** One cache entry per lesson: the query string and a trailing slash are ignored. */
function lessonKey(href) {
  const url = new URL(href);
  return url.origin + url.pathname.replace(/\/$/, "");
}

/** Cache keys come back in insertion order, so the oldest entries go first. */
async function trim(cache, max) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(key);
}

async function offlinePage() {
  const cache = await caches.open(STATIC_CACHE);
  return (await cache.match(OFFLINE_URL)) || new Response("Offline", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
}

async function saveLesson(key, response) {
  const cache = await caches.open(LESSON_CACHE);
  // Delete first so a re-opened lesson moves to the end and is trimmed last.
  await cache.delete(key);
  await cache.put(key, response);
  await trim(cache, MAX_LESSONS);
}

async function lesson(event) {
  const key = lessonKey(event.request.url);
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    const cache = await caches.open(LESSON_CACHE);
    return (await cache.match(key)) || offlinePage();
  }
  // Only real lesson pages: not errors, and not the redirect to the login page.
  if (response.ok && !response.redirected) event.waitUntil(saveLesson(key, response.clone()));
  return response;
}

async function page(event) {
  try {
    return await fetch(event.request);
  } catch {
    return offlinePage();
  }
}

async function asset(event) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(event.request.url);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok) {
    event.waitUntil(cache.put(event.request.url, response.clone()).then(() => trim(cache, MAX_STATIC)));
  }
  return response;
}

const handlers = { lesson, page, static: asset };

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const current = [STATIC_CACHE, LESSON_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("lexify-") && !current.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const route = routeFor(event.request);
  if (route) event.respondWith(handlers[route](event));
});

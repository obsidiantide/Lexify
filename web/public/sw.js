/*
 * Lexify service worker.
 *
 * Keeps lessons a student has opened readable without a connection, and lets
 * a running test be reloaded when the connection drops:
 *   - lesson pages (/{locale}/app/lesson/{id}): network first; every successful
 *     load is saved, and the saved copy is served when the network is down;
 *   - test pages (/{locale}/app/run/{attemptId}, /{locale}/welcome/diagnostic/{skill}):
 *     the same, in their own small cache. When the server redirects away from
 *     a test page or it is gone (the test is over), its saved copy is deleted. Answers typed
 *     after the copy was saved come back from the local draft (lib/answer-sync.ts);
 *   - build assets (/_next/static/**): cache first, since their file names
 *     change with every build;
 *   - any other page: network only, with a static offline page as the fallback;
 *   - everything else (API calls, POSTs, other origins, RSC fetches) is left to
 *     the browser untouched.
 *
 * Signing out deletes the saved lessons and tests (lib/offline.ts).
 */

const VERSION = "v1";
const STATIC_CACHE = `lexify-static-${VERSION}`;
const LESSON_CACHE = `lexify-lessons-${VERSION}`;
const TEST_CACHE = `lexify-tests-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const MAX_LESSONS = 30;
const MAX_TESTS = 5;
const MAX_STATIC = 300;
const LESSON_PATH = /^\/[a-z]{2}\/app\/lesson\/[^/]+\/?$/;
const TEST_PATH = /^\/[a-z]{2}\/(app\/run\/[^/]+|welcome\/diagnostic\/(reading|listening|writing|speaking))\/?$/;

function routeFor(request) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  if (url.pathname.startsWith("/_next/static/")) return "static";
  if (request.mode !== "navigate") return null;
  if (LESSON_PATH.test(url.pathname)) return "lesson";
  return TEST_PATH.test(url.pathname) ? "test" : "page";
}

/** One cache entry per page: the query string and a trailing slash are ignored. */
function pageKey(href) {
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

async function save(cacheName, max, key, response) {
  const cache = await caches.open(cacheName);
  // Delete first so a re-opened page moves to the end and is trimmed last.
  await cache.delete(key);
  await cache.put(key, response);
  await trim(cache, max);
}

async function forget(cacheName, key) {
  const cache = await caches.open(cacheName);
  await cache.delete(key);
}

/**
 * Network first, saved copy without a network. Only real pages are saved: not
 * errors, and not redirects (to the login page, or away from a finished test).
 * With `forgetGone`, a redirect or a 4xx also deletes the old copy, so a test
 * that is over cannot be opened offline. A server error (5xx) keeps it.
 * Navigations are fetched with redirect: "manual", so a redirect arrives as an
 * opaque response with status 0.
 */
async function savedPage(event, cacheName, max, forgetGone) {
  const key = pageKey(event.request.url);
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    const cache = await caches.open(cacheName);
    return (await cache.match(key)) || offlinePage();
  }
  if (response.ok && !response.redirected) event.waitUntil(save(cacheName, max, key, response.clone()));
  else if (forgetGone && (response.redirected || response.status < 500)) event.waitUntil(forget(cacheName, key));
  return response;
}

const lesson = (event) => savedPage(event, LESSON_CACHE, MAX_LESSONS, false);
const test = (event) => savedPage(event, TEST_CACHE, MAX_TESTS, true);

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

const handlers = { lesson, test, page, static: asset };

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const current = [STATIC_CACHE, LESSON_CACHE, TEST_CACHE];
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

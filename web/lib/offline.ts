/**
 * Browser side of offline lessons. The service worker itself is public/sw.js;
 * these helpers register it and remove what it saved.
 */

/** Prefix of the cache where public/sw.js keeps opened lessons. */
export const LESSON_CACHE_PREFIX = "lexify-lessons-";

/**
 * Registers the service worker. Production only: in development it would
 * serve stale build assets across hot reloads.
 */
export function registerServiceWorker(nav: Navigator = navigator, production = process.env.NODE_ENV === "production") {
  if (!production || !("serviceWorker" in nav)) return;
  nav.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
    // Offline reading is an extra; the site works the same without it.
  });
}

/**
 * Deletes saved lessons, so the next person on a shared device cannot read
 * them offline. Called on sign-out.
 */
export async function clearOfflineLessons(storage: CacheStorage | undefined = globalThis.caches): Promise<void> {
  if (!storage) return;
  const names = await storage.keys();
  await Promise.all(names.filter((n) => n.startsWith(LESSON_CACHE_PREFIX)).map((n) => storage.delete(n)));
}

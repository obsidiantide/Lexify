/**
 * Browser side of offline lessons. The service worker itself is public/sw.js;
 * these helpers register it and remove what it saved.
 */

/** Prefixes of the caches where public/sw.js keeps opened lessons and test pages. */
export const LESSON_CACHE_PREFIX = "lexify-lessons-";
export const TEST_CACHE_PREFIX = "lexify-tests-";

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
 * Deletes saved lessons and test pages, so the next person on a shared device
 * cannot open them offline. Called on sign-out.
 */
export async function clearOfflinePages(storage: CacheStorage | undefined = globalThis.caches): Promise<void> {
  if (!storage) return;
  const names = await storage.keys();
  const personal = (n: string) => n.startsWith(LESSON_CACHE_PREFIX) || n.startsWith(TEST_CACHE_PREFIX);
  await Promise.all(names.filter(personal).map((n) => storage.delete(n)));
}

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearOfflinePages, LESSON_CACHE_PREFIX, registerServiceWorker, TEST_CACHE_PREFIX } from "@/lib/offline";

const ORIGIN = "https://lexify.test";
const SW_SOURCE = readFileSync(fileURLToPath(new URL("../public/sw.js", import.meta.url)), "utf8");

/** In-memory Cache: keys are URL strings, kept in insertion order like the real one. */
class FakeCache {
  entries = new Map<string, Response>();
  async match(key: string | { url: string }) {
    // Like the real Cache, relative URLs resolve against the worker's origin.
    const hit = this.entries.get(new URL(typeof key === "string" ? key : key.url, ORIGIN).href);
    return hit?.clone();
  }
  async put(key: string, response: Response) {
    this.entries.set(key, response);
  }
  async add(key: string) {
    this.entries.set(new URL(key, ORIGIN).href, new Response("<h1>offline</h1>"));
  }
  async delete(key: string | { url: string }) {
    return this.entries.delete(typeof key === "string" ? key : key.url);
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }));
  }
}

class FakeCacheStorage {
  stores = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    return this.stores.get(name)!;
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
}

type Listener = (event: unknown) => void;
type FakeRequest = { url: string; method: string; mode: string };

/** Runs public/sw.js in a sandbox with fake caches and network. */
function loadWorker() {
  const listeners = new Map<string, Listener>();
  const caches = new FakeCacheStorage();
  const network = vi.fn<(req: FakeRequest) => Promise<Response>>();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };
  runInNewContext(SW_SOURCE, { self, caches, fetch: network, Response, URL, Promise });

  async function lifecycle(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await Promise.all(pending);
  }

  /** Dispatches a fetch event; returns undefined when the worker lets the browser handle it. */
  async function request(path: string, init: Partial<FakeRequest> = {}) {
    const req: FakeRequest = { url: new URL(path, ORIGIN).href, method: "GET", mode: "navigate", ...init };
    let responded: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    listeners.get("fetch")!({ request: req, respondWith: (p: Promise<Response>) => (responded = p), waitUntil: (p: Promise<unknown>) => pending.push(p) });
    const response = await responded;
    await Promise.all(pending);
    return response;
  }

  const urlsIn = (name: string) => async () => [...(caches.stores.get(name)?.entries.keys() ?? [])];
  return { caches, network, self, lifecycle, request, lessonUrls: urlsIn("lexify-lessons-v1"), testUrls: urlsIn("lexify-tests-v1") };
}

const html = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html" } });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

let sw: ReturnType<typeof loadWorker>;
beforeEach(async () => {
  sw = loadWorker();
  await sw.lifecycle("install");
});

describe("service worker routing", () => {
  it("leaves API calls, POSTs, other origins and RSC fetches to the browser", async () => {
    expect(await sw.request("/api/attempts", { mode: "cors" })).toBeUndefined();
    expect(await sw.request("/ru/app/lesson/l1", { method: "POST" })).toBeUndefined();
    expect(await sw.request("https://fonts.example.com/a.woff2", { mode: "cors" })).toBeUndefined();
    // A client-side navigation fetches the RSC payload, not a document.
    expect(await sw.request("/ru/app/lesson/l1?_rsc=abc", { mode: "cors" })).toBeUndefined();
    expect(sw.network).not.toHaveBeenCalled();
  });
});

describe("lesson pages", () => {
  it("serves the network copy and saves it, one entry per lesson", async () => {
    sw.network.mockImplementation(async () => html("lesson one"));
    const res = await sw.request("/ru/app/lesson/l1?utm_source=mail");
    expect(await res!.text()).toBe("lesson one");
    await sw.request("/ru/app/lesson/l1/");
    expect(await sw.lessonUrls()).toEqual([`${ORIGIN}/ru/app/lesson/l1`]);
  });

  it("serves the saved copy when the network is down", async () => {
    sw.network.mockResolvedValueOnce(html("lesson one"));
    await sw.request("/en/app/lesson/l1");
    sw.network.mockImplementation(offline);
    expect(await (await sw.request("/en/app/lesson/l1"))!.text()).toBe("lesson one");
  });

  it("falls back to the offline page for a lesson that was never opened", async () => {
    sw.network.mockImplementation(offline);
    expect(await (await sw.request("/en/app/lesson/l9"))!.text()).toBe("<h1>offline</h1>");
  });

  it("does not save errors or the redirect to the login page", async () => {
    sw.network.mockResolvedValueOnce(html("not found", 404));
    await sw.request("/az/app/lesson/missing");
    // requireUser() answers an anonymous visitor with a redirect, which is not "ok".
    sw.network.mockResolvedValueOnce(Response.redirect(`${ORIGIN}/az/login`, 307));
    await sw.request("/az/app/lesson/l1");
    expect(await sw.lessonUrls()).toEqual([]);
  });

  it("keeps only the 30 most recently opened lessons", async () => {
    sw.network.mockImplementation(async () => html("lesson"));
    for (let i = 1; i <= 31; i++) await sw.request(`/en/app/lesson/l${i}`);
    // Re-opening l2 makes it the newest, so l3 is the next to go.
    await sw.request("/en/app/lesson/l2");
    await sw.request("/en/app/lesson/l32");
    const urls = await sw.lessonUrls();
    expect(urls).toHaveLength(30);
    expect(urls).not.toContain(`${ORIGIN}/en/app/lesson/l1`);
    expect(urls).not.toContain(`${ORIGIN}/en/app/lesson/l3`);
    expect(urls.at(-2)).toBe(`${ORIGIN}/en/app/lesson/l2`);
  });
});

describe("test pages", () => {
  it("serves the saved copy of a running test when the network is down", async () => {
    sw.network.mockResolvedValueOnce(html("reading test"));
    await sw.request("/ru/app/run/att1");
    sw.network.mockResolvedValueOnce(html("diagnostic writing"));
    await sw.request("/ru/welcome/diagnostic/writing/");
    expect(await sw.testUrls()).toEqual([`${ORIGIN}/ru/app/run/att1`, `${ORIGIN}/ru/welcome/diagnostic/writing`]);
    // Tests have their own cache: they never push lessons out.
    expect(await sw.lessonUrls()).toEqual([]);
    sw.network.mockImplementation(offline);
    expect(await (await sw.request("/ru/app/run/att1"))!.text()).toBe("reading test");
    expect(await (await sw.request("/ru/welcome/diagnostic/writing"))!.text()).toBe("diagnostic writing");
    expect(await (await sw.request("/ru/app/run/att2"))!.text()).toBe("<h1>offline</h1>");
  });

  it("does not save the diagnostic hub or review pages", async () => {
    sw.network.mockImplementation(async () => html("page"));
    await sw.request("/ru/welcome/diagnostic");
    await sw.request("/ru/welcome/diagnostic/review/reading");
    await sw.request("/ru/app/review/att1");
    expect(await sw.testUrls()).toEqual([]);
  });

  it("deletes the saved copy once the test is over", async () => {
    sw.network.mockResolvedValueOnce(html("test"));
    await sw.request("/en/app/run/att1");
    // A submitted attempt redirects to its review; navigations see it as an opaque redirect.
    sw.network.mockResolvedValueOnce({ type: "opaqueredirect", status: 0, ok: false, redirected: false } as Response);
    await sw.request("/en/app/run/att1");
    expect(await sw.testUrls()).toEqual([]);
    sw.network.mockResolvedValueOnce(html("test"));
    await sw.request("/en/app/run/att2");
    sw.network.mockResolvedValueOnce(html("not found", 404));
    await sw.request("/en/app/run/att2");
    expect(await sw.testUrls()).toEqual([]);
  });

  it("keeps the saved copy through a server error", async () => {
    sw.network.mockResolvedValueOnce(html("test"));
    await sw.request("/en/app/run/att1");
    sw.network.mockResolvedValueOnce(html("oops", 503));
    await sw.request("/en/app/run/att1");
    expect(await sw.testUrls()).toEqual([`${ORIGIN}/en/app/run/att1`]);
  });

  it("keeps only the 5 most recently opened tests", async () => {
    sw.network.mockImplementation(async () => html("test"));
    for (let i = 1; i <= 6; i++) await sw.request(`/en/app/run/att${i}`);
    const urls = await sw.testUrls();
    expect(urls).toHaveLength(5);
    expect(urls).not.toContain(`${ORIGIN}/en/app/run/att1`);
  });
});

describe("other pages and assets", () => {
  it("does not save other pages but shows the offline page without a network", async () => {
    sw.network.mockResolvedValueOnce(html("cabinet"));
    expect(await (await sw.request("/en/app"))!.text()).toBe("cabinet");
    expect(await sw.lessonUrls()).toEqual([]);
    sw.network.mockImplementation(offline);
    expect(await (await sw.request("/en/app"))!.text()).toBe("<h1>offline</h1>");
  });

  it("serves build assets from the cache after the first load", async () => {
    sw.network.mockImplementation(async () => new Response("chunk"));
    const path = "/_next/static/chunks/app-abc123.js";
    await sw.request(path, { mode: "no-cors" });
    expect(await (await sw.request(path, { mode: "no-cors" }))!.text()).toBe("chunk");
    expect(sw.network).toHaveBeenCalledTimes(1);
  });
});

describe("install and activate", () => {
  it("precaches the offline page and takes over at once", async () => {
    const statics = await sw.caches.open("lexify-static-v1");
    expect(await statics.match(`${ORIGIN}/offline.html`)).toBeDefined();
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it("deletes caches from older versions only", async () => {
    await sw.caches.open("lexify-lessons-v0");
    await sw.caches.open("lexify-lessons-v1");
    await sw.caches.open("lexify-tests-v1");
    await sw.caches.open("someone-else");
    await sw.lifecycle("activate");
    expect((await sw.caches.keys()).sort()).toEqual(["lexify-lessons-v1", "lexify-static-v1", "lexify-tests-v1", "someone-else"]);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});

describe("browser helpers", () => {
  it("uses the same cache prefixes as the service worker", () => {
    expect(SW_SOURCE).toContain(`\`${LESSON_CACHE_PREFIX}\${VERSION}\``);
    expect(SW_SOURCE).toContain(`\`${TEST_CACHE_PREFIX}\${VERSION}\``);
  });

  it("clears saved lessons and tests on sign-out and nothing else", async () => {
    const storage = new FakeCacheStorage();
    await storage.open("lexify-lessons-v1");
    await storage.open("lexify-tests-v1");
    await storage.open("lexify-static-v1");
    await clearOfflinePages(storage as unknown as CacheStorage);
    expect(await storage.keys()).toEqual(["lexify-static-v1"]);
    await expect(clearOfflinePages(undefined)).resolves.toBeUndefined();
  });

  it("registers the worker in production only", () => {
    const register = vi.fn(async () => ({}));
    const nav = { serviceWorker: { register } } as unknown as Navigator;
    registerServiceWorker(nav, false);
    expect(register).not.toHaveBeenCalled();
    registerServiceWorker(nav, true);
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(() => registerServiceWorker({} as Navigator, true)).not.toThrow();
  });
});

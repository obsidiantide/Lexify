/**
 * The published catalogue (courses and lesson metadata) is read from Firestore
 * once and then served from the Next.js data cache until an admin edit, a
 * deploy or the five-minute safety net. Next's cache only exists inside a
 * running Next server, so here `next/cache` is a small in-memory stand-in with
 * the same contract: entries keyed by key parts, dropped by tag, a rejected
 * call is not stored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedCourses, seedLessons } from "@/content/catalog";

vi.mock("server-only", () => ({}));

const next = vi.hoisted(() => {
  const revalidatePath = vi.fn();
  const entries = new Map<string, { value: unknown; tags: string[] }>();
  const registered: { keyParts: string[]; options: { tags?: string[]; revalidate?: number | false } }[] = [];
  return {
    entries,
    registered,
    revalidatePath,
    unstable_cache<T>(fn: () => Promise<T>, keyParts: string[], options: { tags?: string[]; revalidate?: number | false }) {
      registered.push({ keyParts, options });
      const key = keyParts.join("|");
      return async () => {
        const hit = entries.get(key);
        if (hit) return hit.value as T;
        const value = await fn(); // a rejection propagates and stores nothing
        entries.set(key, { value, tags: options.tags ?? [] });
        return value;
      };
    },
    revalidateTag(tag: string) {
      for (const [key, e] of entries) if (e.tags.includes(tag)) entries.delete(key);
    },
  };
});
vi.mock("next/cache", () => next);
const { revalidatePath } = next;

type Doc = { id: string; [k: string]: unknown };
const store = vi.hoisted(() => ({
  configured: true,
  failing: false,
  reads: [] as string[],
  collections: { courses: [] as Doc[], lessons: [] as Doc[] } as Record<string, Doc[]>,
}));
vi.mock("@/server/firebase-admin", () => ({
  isFirebaseConfigured: () => store.configured,
  db: () => ({
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => {
          store.reads.push(name);
          if (store.failing) throw new Error("unavailable");
          const docs = store.collections[name].filter((d) => d[field] === value);
          return { docs: docs.map(({ id, ...data }) => ({ id, data: () => data })) };
        },
      }),
    }),
  }),
}));

const { CATALOGUE_TAG, getCourses, getLessonList, refreshCatalogue } = await import("@/server/content");

const course = (id: string, order: number, published = true): Doc => ({ id, order, published, title: { en: id } });
const lesson = (id: string, courseId: string, order: number, published = true): Doc => ({ id, courseId, order, published, skill: "reading" });

beforeEach(() => {
  next.entries.clear();
  revalidatePath.mockClear();
  store.configured = true;
  store.failing = false;
  store.reads = [];
  store.collections.courses = [course("academic", 2), course("general", 1), course("draft", 3, false)];
  store.collections.lessons = [lesson("l2", "academic", 2), lesson("l1", "academic", 1), lesson("g1", "general", 1), lesson("hidden", "academic", 3, false)];
});

describe("catalogue cache", () => {
  it("is keyed by deployment and tagged for on-demand refresh", () => {
    expect(next.registered).toHaveLength(1);
    expect(next.registered[0].keyParts).toEqual([CATALOGUE_TAG, process.env.VERCEL_DEPLOYMENT_ID ?? "local"]);
    expect(next.registered[0].options).toEqual({ tags: [CATALOGUE_TAG], revalidate: 300 });
  });

  it("reads Firestore once for any number of course and lesson lookups", async () => {
    const [courses, all, academic, general] = await Promise.all([getCourses(), getLessonList(), getLessonList("academic"), getLessonList("general")]);
    await getCourses();
    await getLessonList();

    expect(courses.map((c) => c.id)).toEqual(["general", "academic"]);
    expect(all.map((l) => l.id)).toEqual(["l1", "g1", "l2"]);
    expect(academic.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(general.map((l) => l.id)).toEqual(["g1"]);
    // Concurrent first callers may each miss; later calls never read again.
    const firstReads = store.reads.length;
    await Promise.all([getCourses(), getLessonList("academic")]);
    expect(store.reads.length).toBe(firstReads);
    expect(new Set(store.reads)).toEqual(new Set(["courses", "lessons"]));
  });

  it("serves the cached list until an admin edit refreshes it", async () => {
    await getLessonList();
    store.collections.lessons.push(lesson("l3", "academic", 4));
    expect((await getLessonList()).map((l) => l.id)).not.toContain("l3");

    refreshCatalogue();
    expect(revalidatePath).toHaveBeenCalledWith("/[locale]", "layout");
    expect((await getLessonList()).map((l) => l.id)).toContain("l3");
  });

  it("falls back to the seed catalogue on a Firestore error without caching the failure", async () => {
    store.failing = true;
    expect((await getCourses()).map((c) => c.id)).toEqual(seedCourses.filter((c) => c.published).map((c) => c.id));
    const seedList = await getLessonList();
    expect(seedList.map((l) => l.id)).toEqual(seedLessons.filter((l) => l.published).map((l) => l.id));
    expect(seedList.every((l) => !("body" in l))).toBe(true);

    store.failing = false;
    expect((await getCourses()).map((c) => c.id)).toEqual(["general", "academic"]);
  });

  it("uses the seed catalogue for an empty database or an unknown course", async () => {
    store.collections.courses = [];
    store.collections.lessons = [];
    expect(await getCourses()).toHaveLength(seedCourses.filter((c) => c.published).length);
    expect(await getLessonList("nope")).toEqual([]);
    const seededCourse = seedLessons[0].courseId;
    expect((await getLessonList(seededCourse)).every((l) => l.courseId === seededCourse)).toBe(true);
  });

  it("does not touch Firestore when it is not configured", async () => {
    store.configured = false;
    expect(await getLessonList()).toHaveLength(seedLessons.filter((l) => l.published).length);
    expect(store.reads).toEqual([]);
  });
});

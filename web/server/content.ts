import "server-only";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { cache } from "react";
import { seedCourses, seedLessons } from "@/content/catalog";
import type { Course, Lesson, LessonMeta } from "@/lib/types";
import { db, isFirebaseConfigured } from "./firebase-admin";

function stripBody(lesson: Lesson): LessonMeta {
  const meta: Partial<Lesson> = { ...lesson };
  delete meta.body;
  return meta as LessonMeta;
}

/** Cache tag of the published catalogue (courses and lesson metadata). */
export const CATALOGUE_TAG = "catalogue";

/**
 * Published courses and lesson metadata from Firestore, cached across requests.
 * The catalogue is the same for every user and changes only through the admin
 * panel (which calls `refreshCatalogue`) or a deploy, so without this every
 * cabinet page read the whole `lessons` collection again.
 * - Keyed by deployment: the Vercel cache outlives deploys, and a deploy may
 *   seed new lessons.
 * - `revalidate` is a safety net for edits made outside the admin panel
 *   (Firebase console, `npm run seed`).
 * - It throws on a Firestore error, so a failure is never cached.
 */
const cachedCatalogue = unstable_cache(
  async (): Promise<{ courses: Course[]; lessons: LessonMeta[] }> => {
    const [courses, lessons] = await Promise.all([
      db().collection("courses").where("published", "==", true).get(),
      db().collection("lessons").where("published", "==", true).get(),
    ]);
    return {
      courses: courses.docs.map((d) => ({ ...(d.data() as Course), id: d.id })).sort((a, b) => a.order - b.order),
      lessons: lessons.docs.map((d) => ({ ...(d.data() as LessonMeta), id: d.id })).sort((a, b) => a.order - b.order),
    };
  },
  [CATALOGUE_TAG, process.env.VERCEL_DEPLOYMENT_ID ?? "local"],
  { tags: [CATALOGUE_TAG], revalidate: 300 },
);

/** One cache lookup per request, however many layouts, pages and metadata ask. Null when Firestore failed. */
const firestoreCatalogue = cache(async () => {
  if (!isFirebaseConfigured()) return null;
  try {
    return await cachedCatalogue();
  } catch (err) {
    console.error("catalogue: falling back to seed catalogue", err);
    return null;
  }
});

/** After an admin edit: the next request reads the catalogue from Firestore, and cached pages render again. */
export function refreshCatalogue() {
  revalidateTag(CATALOGUE_TAG, { expire: 0 });
  revalidatePath("/[locale]", "layout");
}

/** Published courses, from Firestore when available, otherwise the seed catalogue. */
export async function getCourses(): Promise<Course[]> {
  const courses = (await firestoreCatalogue())?.courses ?? [];
  return courses.length ? courses : seedCourses.filter((c) => c.published);
}

/** Lesson list without bodies, so paid text never reaches a page that only lists lessons. */
export async function getLessonList(courseId?: string): Promise<LessonMeta[]> {
  const lessons = ((await firestoreCatalogue())?.lessons ?? []).filter((l) => !courseId || l.courseId === courseId);
  if (lessons.length) return lessons;
  return seedLessons.filter((l) => l.published && (!courseId || l.courseId === courseId)).map(stripBody);
}

/** Full lesson including its body. Callers must check access for non-free lessons. */
export async function getLesson(id: string): Promise<Lesson | null> {
  if (isFirebaseConfigured()) {
    try {
      const [meta, body] = await Promise.all([
        db().collection("lessons").doc(id).get(),
        db().collection("lessonBodies").doc(id).get(),
      ]);
      if (meta.exists) {
        return { ...(meta.data() as LessonMeta), id, body: (body.data()?.body as string) ?? "" };
      }
    } catch (err) {
      console.error("getLesson: falling back to seed catalogue", err);
    }
  }
  return seedLessons.find((l) => l.id === id) ?? null;
}

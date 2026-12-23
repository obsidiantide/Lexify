/**
 * Writing and Speaking scoring against the Firestore emulator (`npm run emulators`,
 * then `npm run test:rules`). The AI grader, the transcriber and the Storage
 * bucket are fakes that count their calls; the AI usage counter is real.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PracticeTask } from "@/lib/practice/types";
import type { SpeakingFeedback, WritingFeedback } from "@/server/ai/types";
vi.mock("server-only", () => ({}));

const gradeWriting = vi.fn<(input: { taskId: string }) => Promise<WritingFeedback>>();
const gradeSpeaking = vi.fn<() => Promise<SpeakingFeedback>>();
const transcribe = vi.fn<() => Promise<{ text: string }>>();
vi.mock("@/server/ai", () => ({
  grader: () => ({ name: "fake", gradeWriting, gradeSpeaking }),
  speechToText: () => ({ name: "fake", transcribe }),
}));

const WRITING: PracticeTask = {
  id: "lock-test-writing",
  section: "writing",
  kind: "mock",
  order: 1,
  courseIds: [],
  free: true,
  title: "Two essays",
  active: true,
  durations: { light: 60, full: 60 },
  writing: [
    { id: "task1", light: true, minWords: 150, prompt: "Describe the chart." },
    { id: "task2", light: true, minWords: 250, prompt: "Discuss both views." },
  ],
};
const SPEAKING: PracticeTask = {
  id: "lock-test-speaking",
  section: "speaking",
  kind: "exercise",
  order: 1,
  courseIds: [],
  free: true,
  title: "Part 1",
  active: true,
  durations: { light: 4, full: 4 },
  speaking: [{ part: 1, light: true, answerSeconds: 40, questions: ["Q1?", "Q2?"] }],
};
vi.mock("@/server/practice/repo", () => ({
  getPracticeTask: async (id: string) => [WRITING, SPEAKING].find((t) => t.id === id) ?? null,
  listPractice: async () => [WRITING, SPEAKING],
}));

vi.mock("@/server/firebase-admin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/firebase-admin")>()),
  bucket: () => ({ file: () => ({ download: async () => [Buffer.from("audio")] }) }),
}));

process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ??= "demo-lexify";

const { Timestamp } = await import("firebase-admin/firestore");
const { db } = await import("@/server/firebase-admin");
const { HttpError } = await import("@/server/http");
const { SCORING_LEASE_MS, rescoreAttempt, submitAttempt } = await import("@/server/attempts/engine");
const { monthKey } = await import("@/server/ai/usage");
type Attempt = import("@/server/attempts/types").Attempt;

const ESSAY = "Cities are growing quickly and many people now move from villages to find work, study and a better life for their families. ".repeat(3);

function writingFeedback(band: number): WritingFeedback {
  return {
    band,
    criteria: (["TR", "CC", "LR", "GRA"] as const).map((key) => ({ key, band, comment: "ok" })),
    strengths: [],
    tips: [],
    errors: [],
  };
}
const SPEAKING_FEEDBACK: SpeakingFeedback = {
  valid: true,
  band: 6,
  criteria: (["FC", "LR", "GRA", "P"] as const).map((key) => ({ key, band: 6, comment: "ok" })),
  strengths: [],
  tips: [],
};

/** A promise the test resolves by hand, to hold a fake AI call open. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
}

let n = 0;
async function attempt(task: PracticeTask, extra: Partial<Attempt>) {
  const uid = `lock-user-${Date.now()}-${++n}`;
  // A personal AI limit, so these tests do not depend on config/ai, which
  // tests/ai-usage.test.ts lowers to 1 while it runs in parallel on the same emulator.
  await db().doc(`users/${uid}/private/state`).set({ aiMonthlyLimit: 100 });
  const ref = db().collection("attempts").doc();
  const now = Date.now();
  await ref.set({
    uid,
    kind: "practice",
    section: task.section,
    taskId: task.id,
    mode: "full",
    status: "scoring",
    startedAt: Timestamp.fromMillis(now - 60_000),
    deadlineAt: Timestamp.fromMillis(now + 3_600_000),
    ...extra,
  } satisfies Attempt);
  return { uid, id: ref.id };
}

const writingAttempt = (extra: Partial<Attempt> = {}) => attempt(WRITING, { texts: { task1: ESSAY, task2: ESSAY }, ...extra });

async function read(id: string) {
  return (await db().collection("attempts").doc(id).get()).data() as Attempt;
}
async function aiRequests(uid: string) {
  return ((await db().collection("aiUsage").doc(`${uid}_${monthKey()}`).get()).data()?.count as number | undefined) ?? 0;
}
async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (err) {
    return err instanceof HttpError ? err.code : String(err);
  }
}

beforeEach(() => {
  for (const f of [gradeWriting, gradeSpeaking, transcribe]) f.mockReset();
  gradeWriting.mockImplementation(async ({ taskId }) => writingFeedback(taskId === "task1" ? 6 : 7));
  gradeSpeaking.mockResolvedValue(SPEAKING_FEEDBACK);
  transcribe.mockResolvedValue({ text: "I usually read books and go for long walks with my friends at the weekend in the park" });
});

afterAll(async () => {
  const { getApps, deleteApp } = await import("firebase-admin/app");
  await Promise.all(getApps().map((a) => deleteApp(a)));
});

describe("writing scoring", () => {
  it("scores both essays, weights Task 2 double and clears the lease", async () => {
    const { uid, id } = await writingAttempt();
    expect(await rescoreAttempt(uid, id, "en")).toEqual({ band: 6.5 }); // (6 + 2 × 7) / 3 = 6.67
    const a = await read(id);
    expect(a.status).toBe("submitted");
    expect(a.scoringLock).toBeUndefined();
    expect(a.writingDraft).toBeUndefined();
    expect(Object.keys(a.writing!.feedback).sort()).toEqual(["task1", "task2"]);
    expect(await aiRequests(uid)).toBe(2);
  });

  it("does not pay for the essays twice when Retry scoring races a running scorer", async () => {
    const { uid, id } = await writingAttempt();
    const g = gate();
    gradeWriting.mockImplementationOnce(async () => {
      await g.opened;
      return writingFeedback(6);
    });
    const first = rescoreAttempt(uid, id, "en");
    await until(() => gradeWriting.mock.calls.length === 1);

    expect(await codeOf(rescoreAttempt(uid, id, "en"))).toBe("scoring_in_progress");
    g.open();
    expect(await first).toEqual({ band: 6.5 });
    expect(gradeWriting).toHaveBeenCalledTimes(2);
    expect(await aiRequests(uid)).toBe(2);
  });

  it("freezes and scores once when Submit is pressed twice", async () => {
    const { uid, id } = await writingAttempt({ status: "in_progress", texts: {} });
    const g = gate();
    gradeWriting.mockImplementationOnce(async () => {
      await g.opened;
      return writingFeedback(6);
    });
    const submit = () => submitAttempt(uid, id, { texts: { task1: ESSAY, task2: ESSAY }, locale: "en" });
    const both = [codeOf(submit()), codeOf(submit())];
    // One request holds the lease and waits in the grader; the other is turned away.
    expect(await Promise.race(both)).toBe("scoring_in_progress");
    g.open();
    expect((await Promise.all(both)).sort()).toEqual(["ok", "scoring_in_progress"]);
    expect(gradeWriting).toHaveBeenCalledTimes(2);
    expect((await read(id)).band).toBe(6.5);
  });

  it("after a failure, the retry only grades the essay that has no feedback yet", async () => {
    const { uid, id } = await writingAttempt();
    gradeWriting.mockImplementationOnce(async () => writingFeedback(6)).mockRejectedValueOnce(new Error("provider down"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});

    expect(await codeOf(rescoreAttempt(uid, id, "en"))).toBe("ai_failed");
    const failed = await read(id);
    expect(failed.status).toBe("scoring");
    expect(failed.scoringError).toBe("ai_failed");
    expect(failed.scoringLock).toBeUndefined();
    expect(Object.keys(failed.writingDraft!.feedback)).toEqual(["task1"]);
    expect(await aiRequests(uid)).toBe(1); // the failed request was given back

    expect(await rescoreAttempt(uid, id, "en")).toEqual({ band: 6.5 });
    expect(gradeWriting.mock.calls.map(([input]) => input.taskId)).toEqual(["task1", "task2", "task2"]);
    const a = await read(id);
    expect(a.scoringError).toBeUndefined();
    expect(a.writingDraft).toBeUndefined();
    expect(await aiRequests(uid)).toBe(2);
  });

  it("lets a retry take over a lease left by a request that was killed", async () => {
    const live = await writingAttempt({ scoringLock: { id: "live", at: Timestamp.now() } });
    expect(await codeOf(rescoreAttempt(live.uid, live.id, "en"))).toBe("scoring_in_progress");
    expect(gradeWriting).not.toHaveBeenCalled();

    const stale = await writingAttempt({ scoringLock: { id: "dead", at: Timestamp.fromMillis(Date.now() - SCORING_LEASE_MS - 1_000) } });
    expect(await rescoreAttempt(stale.uid, stale.id, "en")).toEqual({ band: 6.5 });
  });

  it("does not overwrite the attempt after another request took the lease over", async () => {
    const { uid, id } = await writingAttempt();
    const g = gate();
    gradeWriting.mockImplementationOnce(async () => {
      await g.opened;
      return writingFeedback(6);
    });
    const slow = rescoreAttempt(uid, id, "en");
    await until(() => gradeWriting.mock.calls.length === 1);
    // Simulates a retry that took over after the slow request's lease expired.
    await db().collection("attempts").doc(id).update({ scoringLock: { id: "newer", at: Timestamp.now() } });
    g.open();

    expect(await codeOf(slow)).toBe("scoring_in_progress");
    const a = await read(id);
    expect(a.status).toBe("scoring");
    expect(a.scoringLock?.id).toBe("newer");
    expect(a.writingDraft).toBeUndefined();
    expect(gradeWriting).toHaveBeenCalledTimes(1);
  });
});

describe("speaking scoring", () => {
  const recordings = {
    "1-0": { part: 1, index: 0, question: "Q1?", path: "a", durationSec: 20, mimeType: "audio/webm" },
    "1-1": { part: 1, index: 1, question: "Q2?", path: "b", durationSec: 20, mimeType: "audio/webm" },
  };

  it("transcribes and grades once when two retries race", async () => {
    const { uid, id } = await attempt(SPEAKING, { recordings });
    const g = gate();
    gradeSpeaking.mockImplementationOnce(async () => {
      await g.opened;
      return SPEAKING_FEEDBACK;
    });
    const first = rescoreAttempt(uid, id, "en");
    await until(() => gradeSpeaking.mock.calls.length === 1);

    expect(await codeOf(rescoreAttempt(uid, id, "en"))).toBe("scoring_in_progress");
    g.open();
    expect(await first).toEqual({ band: 6, voided: false });
    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(gradeSpeaking).toHaveBeenCalledTimes(1);
    expect(await aiRequests(uid)).toBe(1);
    expect((await read(id)).scoringLock).toBeUndefined();
  });

  it("voids an attempt with too little speech and releases the lease", async () => {
    const { uid, id } = await attempt(SPEAKING, { recordings });
    transcribe.mockResolvedValue({ text: "um" });
    expect(await rescoreAttempt(uid, id, "en")).toEqual({ band: undefined, voided: true, reason: "no_speech" });
    const a = await read(id);
    expect(a.status).toBe("voided");
    expect(a.scoringLock).toBeUndefined();
    expect(gradeSpeaking).not.toHaveBeenCalled();
  });
});

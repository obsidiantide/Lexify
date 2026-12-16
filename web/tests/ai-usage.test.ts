/**
 * The monthly AI quota (`server/ai/usage.ts`) against the Firestore emulator
 * (run with the other emulator tests: `npm run emulators` in another terminal,
 * then `npm run test:rules`). Every Writing or Speaking check spends one unit,
 * so the limit has to hold even when a student submits from several tabs at once.
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-lexify";

// Imported after the environment is set: firebase-admin reads it when the module loads.
const { db } = await import("@/server/firebase-admin");
const { DEFAULT_MONTHLY_AI_LIMIT, getAiConfig, monthKey, reserveAi } = await import("@/server/ai/usage");

const run = `ai-${Date.now()}`;
let users = 0;

/** A fresh user with an optional personal limit, so tests don't share counters. */
async function user(aiMonthlyLimit?: number | null) {
  const uid = `${run}-${++users}`;
  if (aiMonthlyLimit !== undefined) await db().doc(`users/${uid}/private/state`).set({ role: "student", aiMonthlyLimit });
  return uid;
}

const usage = async (uid: string) => (await db().doc(`aiUsage/${uid}_${monthKey()}`).get()).data();

afterAll(async () => {
  await db().doc("config/ai").delete();
});

describe("monthKey", () => {
  it("names the month in UTC as YYYYMM", () => {
    expect(monthKey(new Date("2026-03-05T12:00:00Z"))).toBe("202603");
    expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("202612");
    expect(monthKey(new Date("2027-01-01T00:00:00Z"))).toBe("202701");
  });

  it("uses UTC, not the server's time zone, at the turn of a month", () => {
    // 1 May 02:00 in Baku (UTC+4) is still 30 April in UTC.
    expect(monthKey(new Date("2026-05-01T02:00:00+04:00"))).toBe("202604");
  });
});

describe("reserveAi", () => {
  it("counts each request and splits the total by skill", async () => {
    const uid = await user(5);
    await reserveAi(uid, "writing");
    await reserveAi(uid, "writing");
    await reserveAi(uid, "speaking");
    expect(await usage(uid)).toMatchObject({ uid, month: monthKey(), count: 3, writing: 2, speaking: 1 });
  });

  it("answers 429 once the personal limit is spent, without counting the refused request", async () => {
    const uid = await user(2);
    await reserveAi(uid, "writing");
    await reserveAi(uid, "speaking");
    await expect(reserveAi(uid, "writing")).rejects.toMatchObject({ status: 429, code: "ai_limit_reached" });
    expect(await usage(uid)).toMatchObject({ count: 2, writing: 1, speaking: 1 });
  });

  it("gives back the unit when the AI call fails, so the student can try again", async () => {
    const uid = await user(1);
    const first = await reserveAi(uid, "speaking");
    await expect(reserveAi(uid, "speaking")).rejects.toMatchObject({ status: 429 });
    await first.refund();
    expect(await usage(uid)).toMatchObject({ count: 0, speaking: 0 });
    await expect(reserveAi(uid, "speaking")).resolves.toBeDefined();
  });

  // Contended transactions on the emulator wait on its lock and retry with
  // backoff, which takes seconds (as in share-store.test.ts), hence the timeout.
  it("never lets parallel requests go past the limit", { timeout: 30_000 }, async () => {
    const uid = await user(2);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => reserveAi(uid, "writing")));
    const granted = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r) => r.status === "rejected");
    expect(granted).toHaveLength(2);
    expect(refused).toHaveLength(3);
    for (const r of refused) expect((r as PromiseRejectedResult).reason).toMatchObject({ status: 429 });
    expect(await usage(uid)).toMatchObject({ count: 2, writing: 2 });
  });

  it("blocks AI checks entirely for a personal limit of 0", async () => {
    const uid = await user(0);
    await expect(reserveAi(uid, "writing")).rejects.toMatchObject({ status: 429 });
    expect(await usage(uid)).toBeUndefined();
  });

  it("falls back to the site-wide limit when the personal one is cleared", async () => {
    await db().doc("config/ai").set({ monthlyLimit: 1 });
    const uid = await user(null);
    await reserveAi(uid, "writing");
    await expect(reserveAi(uid, "writing")).rejects.toMatchObject({ status: 429 });
  });

  it("lets a personal limit lift a user above the site-wide one", async () => {
    await db().doc("config/ai").set({ monthlyLimit: 1 });
    const uid = await user(3);
    for (let i = 0; i < 3; i++) await reserveAi(uid, "writing");
    await expect(reserveAi(uid, "writing")).rejects.toMatchObject({ status: 429 });
  });
});

describe("getAiConfig", () => {
  it("uses the default limit until an admin sets one", async () => {
    await db().doc("config/ai").delete();
    expect(await getAiConfig()).toEqual({ monthlyLimit: DEFAULT_MONTHLY_AI_LIMIT });
    await db().doc("config/ai").set({ monthlyLimit: 12 });
    expect(await getAiConfig()).toEqual({ monthlyLimit: 12 });
  });
});

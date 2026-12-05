/**
 * Share links against the Firestore emulator (run with the other emulator tests:
 * `npm run emulators` in another terminal, then `npm run test:rules`).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";

vi.mock("server-only", () => ({}));
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-lexify";

// Imported after the environment is set: firebase-admin reads it when the module loads.
const { db } = await import("@/server/firebase-admin");
const { getShareCard, shareAttempt, unshareAttempt } = await import("@/server/share");

const run = `share-${Date.now()}`;
const submittedAt = Timestamp.fromMillis(1_764_000_000_000);
const attempt = (id: string) => db().doc(`attempts/${run}-${id}`);

beforeAll(async () => {
  const base = { uid: "owner", kind: "practice", section: "reading", taskId: "missing-task", mode: "full", answers: { q1: "secret" } };
  await attempt("scored").set({ ...base, status: "submitted", band: 7, submittedAt });
  await attempt("race").set({ ...base, status: "submitted", band: 6, submittedAt });
  await attempt("open").set({ ...base, status: "in_progress" });
  await attempt("diag").set({ ...base, kind: "diagnostic", section: "speaking", status: "submitted", band: 5.5, submittedAt });
});

describe("sharing an attempt", () => {
  it("stores only the card snapshot and links it from the attempt", async () => {
    const { id, created } = await shareAttempt("owner", `${run}-scored`);
    expect(created).toBe(true);
    const stored = (await db().doc(`shares/${id}`).get()).data()!;
    expect(stored).toMatchObject({ section: "reading", kind: "practice", band: 7, takenAt: 1_764_000_000_000, uid: "owner", attemptId: `${run}-scored` });
    expect(stored).not.toHaveProperty("answers");
    expect((await attempt("scored").get()).get("shareId")).toBe(id);
  });

  it("returns the same link when shared again", async () => {
    const first = await shareAttempt("owner", `${run}-scored`);
    const again = await shareAttempt("owner", `${run}-scored`);
    expect(again).toEqual({ id: first.id, created: false });
  });

  it("creates one link when two requests race", async () => {
    const [a, b] = await Promise.all([shareAttempt("owner", `${run}-race`), shareAttempt("owner", `${run}-race`)]);
    expect(a.id).toBe(b.id);
    const docs = await db().collection("shares").where("attemptId", "==", `${run}-race`).get();
    expect(docs.size).toBe(1);
  });

  it("hides other people's attempts and unscored ones", async () => {
    await expect(shareAttempt("intruder", `${run}-scored`)).rejects.toMatchObject({ status: 404 });
    await expect(shareAttempt("owner", `${run}-nope`)).rejects.toMatchObject({ status: 404 });
    await expect(shareAttempt("owner", `${run}-open`)).rejects.toMatchObject({ status: 409, code: "not_scored" });
  });

  it("gives diagnostic cards no title", async () => {
    const { id } = await shareAttempt("owner", `${run}-diag`);
    expect(await getShareCard(id)).toEqual({ section: "speaking", kind: "diagnostic", band: 5.5, takenAt: 1_764_000_000_000 });
  });
});

describe("reading and removing a link", () => {
  it("serves the public card without the owner or the attempt", async () => {
    const { id } = await shareAttempt("owner", `${run}-scored`);
    const card = await getShareCard(id);
    expect(card).toEqual({ section: "reading", kind: "practice", band: 7, takenAt: 1_764_000_000_000 });
  });

  it("returns null for unknown and malformed ids", async () => {
    expect(await getShareCard("AAAAAAAAAAAAAAAA")).toBeNull();
    expect(await getShareCard("../attempts/x")).toBeNull();
  });

  it("only lets the owner stop sharing", async () => {
    const { id } = await shareAttempt("owner", `${run}-scored`);
    await expect(unshareAttempt("intruder", `${run}-scored`)).rejects.toMatchObject({ status: 404 });
    expect(await getShareCard(id)).not.toBeNull();
  });

  it("deletes the link, and a new share gets a new id", async () => {
    const { id } = await shareAttempt("owner", `${run}-scored`);
    await unshareAttempt("owner", `${run}-scored`);
    expect(await getShareCard(id)).toBeNull();
    expect((await attempt("scored").get()).get("shareId")).toBeUndefined();
    await expect(unshareAttempt("owner", `${run}-scored`)).resolves.toBeUndefined();
    const next = await shareAttempt("owner", `${run}-scored`);
    expect(next.id).not.toBe(id);
  });
});

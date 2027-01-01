import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { Timestamp } from "firebase-admin/firestore";
import { buildInsights } from "@/server/insights";
import type { AttemptWithId } from "@/server/practice/service";
import type { Skill } from "@/lib/types";

// buildInsights only calls toMillis() on timestamps, so a stub is enough.
const ts = (ms: number) => ({ toMillis: () => ms }) as Timestamp;
const DAY = 86_400_000;

let seq = 0;
/** A scored attempt submitted on `day`, with anything overridden. */
function attempt(section: Skill, band: number | undefined, day: number, over: Partial<AttemptWithId> = {}): AttemptWithId {
  seq += 1;
  return {
    id: `a${seq}`,
    uid: "u1",
    kind: "practice",
    section,
    taskId: `t${seq}`,
    mode: "full",
    status: "submitted",
    startedAt: ts(day * DAY - 3_600_000),
    deadlineAt: ts(day * DAY),
    submittedAt: ts(day * DAY),
    band,
    ...over,
  } as AttemptWithId;
}

describe("buildInsights: bands and history", () => {
  it("has no numbers for a learner without attempts", () => {
    const ins = buildInsights([]);
    expect(ins.overall).toBeNull();
    expect(ins.weakest).toBeNull();
    for (const s of Object.values(ins.skills)) {
      expect(s).toMatchObject({ current: null, diagnostic: null, history: [], practiceCount: 0, types: [], criteria: [] });
    }
  });

  it("counts only submitted attempts that have a band", () => {
    const ins = buildInsights([
      attempt("reading", 6, 1),
      attempt("reading", undefined, 2),
      attempt("reading", 9, 3, { status: "voided" }),
      attempt("reading", 9, 4, { status: "scoring" }),
      attempt("reading", 9, 5, { status: "in_progress", submittedAt: undefined }),
    ]);
    expect(ins.skills.reading.current).toBe(6);
    expect(ins.skills.reading.history).toHaveLength(1);
    expect(ins.skills.reading.practiceCount).toBe(1);
  });

  it("averages the three most recent attempts by submission time, not array order", () => {
    // userAttempts() returns newest started first; the oldest result must drop out.
    const ins = buildInsights([
      attempt("listening", 8, 5),
      attempt("listening", 4, 1),
      attempt("listening", 7, 4),
      attempt("listening", 6, 3),
    ]);
    expect(ins.skills.listening.current).toBe(7); // (6 + 7 + 8) / 3
    expect(ins.skills.listening.history.map((p) => p.band)).toEqual([4, 6, 7, 8]);
  });

  it("rounds the recent average to a half band", () => {
    const ins = buildInsights([attempt("writing", 6, 1), attempt("writing", 6, 2), attempt("writing", 6.5, 3)]);
    expect(ins.skills.writing.current).toBe(6); // 6.17
    const up = buildInsights([attempt("writing", 6, 1), attempt("writing", 6.5, 2), attempt("writing", 6.5, 3)]);
    expect(up.skills.writing.current).toBe(6.5); // 6.33
  });

  it("falls back to the start time when an attempt has no submission time", () => {
    const late = attempt("speaking", 5, 9);
    const early = attempt("speaking", 7, 2, { submittedAt: undefined });
    const ins = buildInsights([late, early]);
    expect(ins.skills.speaking.history.map((p) => p.attemptId)).toEqual([early.id, late.id]);
    expect(ins.skills.speaking.history[0].at).toBe(early.startedAt.toMillis());
  });

  it("keeps the first diagnostic band and counts practice separately", () => {
    const ins = buildInsights([
      attempt("reading", 5, 1, { kind: "diagnostic" }),
      attempt("reading", 6.5, 2),
      attempt("reading", 7, 3, { kind: "diagnostic" }),
    ]);
    expect(ins.skills.reading.diagnostic).toBe(5);
    expect(ins.skills.reading.practiceCount).toBe(1);
    expect(ins.skills.reading.history.map((p) => p.kind)).toEqual(["diagnostic", "practice", "diagnostic"]);
  });

  it("gives an overall band only once all four skills have one", () => {
    const three = [attempt("reading", 6.5, 1), attempt("listening", 6.5, 1), attempt("writing", 5, 1)];
    expect(buildInsights(three).overall).toBeNull();
    expect(buildInsights([...three, attempt("speaking", 7, 1)]).overall).toBe(6.5); // 6.25 rounds up
  });

  it("names the skill with the lowest current band as the weakest, first skill on a tie", () => {
    expect(buildInsights([attempt("speaking", 5, 1), attempt("reading", 7, 1)]).weakest).toBe("speaking");
    expect(buildInsights([attempt("writing", 6, 1), attempt("listening", 6, 1)]).weakest).toBe("listening");
  });
});

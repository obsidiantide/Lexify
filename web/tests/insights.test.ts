import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { Timestamp } from "firebase-admin/firestore";
import { buildInsights, buildTips } from "@/server/insights";
import type { AttemptWithId } from "@/server/practice/service";
import type { Skill } from "@/lib/types";
import type { SpeakingFeedback, WritingFeedback } from "@/server/ai/types";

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

const perType = (entries: Record<string, [number, number]>) => ({
  raw: 0,
  total: 0,
  scaled40: 0,
  band: 0,
  perQuestion: {},
  perType: Object.fromEntries(Object.entries(entries).map(([label, [correct, total]]) => [label, { correct, total }])),
});

type WritingKey = WritingFeedback["criteria"][number]["key"];
type SpeakingKey = SpeakingFeedback["criteria"][number]["key"];

const writingFb = (criteria: [WritingKey, number][]): WritingFeedback => ({
  band: 6,
  criteria: criteria.map(([key, band]) => ({ key, band, comment: "" })),
  strengths: [],
  tips: [],
  errors: [],
});

const speakingFb = (criteria: [SpeakingKey, number][]): SpeakingFeedback => ({
  valid: true,
  band: 6,
  criteria: criteria.map(([key, band]) => ({ key, band, comment: "" })),
  strengths: [],
  tips: [],
});

describe("buildInsights: question types and criteria", () => {
  it("sums question-type accuracy over every attempt and lists the weakest first", () => {
    const ins = buildInsights([
      attempt("reading", 6, 1, { result: perType({ "True/False/Not Given": [1, 4], "Matching headings": [3, 4] }) }),
      attempt("reading", 6, 2, { result: perType({ "True/False/Not Given": [2, 2] }) }),
      attempt("reading", 6, 3),
      attempt("reading", 6, 4),
    ]);
    // The first attempt is no longer among the recent three but still counts here.
    expect(ins.skills.reading.types).toEqual([
      { label: "True/False/Not Given", pct: 50, total: 6 },
      { label: "Matching headings", pct: 75, total: 4 },
    ]);
  });

  it("reports 0% for a question type with no questions instead of dividing by zero", () => {
    const ins = buildInsights([attempt("listening", 5, 1, { result: perType({ "Map labelling": [0, 0] }) })]);
    expect(ins.skills.listening.types).toEqual([{ label: "Map labelling", pct: 0, total: 0 }]);
  });

  it("averages Writing criteria over both tasks and merges Task Achievement into Task Response", () => {
    const ins = buildInsights([
      attempt("writing", 6, 1, {
        writing: {
          feedback: {
            task1: writingFb([["TA", 5], ["CC", 6], ["LR", 6], ["GRA", 7]]),
            task2: writingFb([["TR", 6], ["CC", 6], ["LR", 7], ["GRA", 7]]),
          },
          wordCounts: {},
        },
      }),
    ]);
    expect(ins.skills.writing.criteria).toEqual([
      { key: "TR", band: 5.5 },
      { key: "CC", band: 6 },
      { key: "LR", band: 6.5 },
      { key: "GRA", band: 7 },
    ]);
  });

  it("takes Speaking criteria from the three most recent attempts only", () => {
    const spoken = (fc: number, day: number) =>
      attempt("speaking", 6, day, {
        speaking: { feedback: speakingFb([["FC", fc], ["LR", 6], ["GRA", 6], ["P", 6]]) },
      });
    const ins = buildInsights([spoken(3, 1), spoken(7, 2), spoken(7, 3), spoken(7, 4)]);
    const fc = ins.skills.speaking.criteria.find((c) => c.key === "FC");
    expect(fc?.band).toBe(7); // the old 3 from day 1 is out of the window
    expect(ins.skills.speaking.criteria.at(-1)?.key).toBe("FC");
  });

  it("skips a Writing task without feedback", () => {
    const ins = buildInsights([
      attempt("writing", 6, 1, {
        writing: { feedback: { task2: writingFb([["TR", 6], ["CC", 6], ["LR", 6], ["GRA", 6]]) }, wordCounts: {} },
      }),
    ]);
    expect(ins.skills.writing.criteria.map((c) => c.key).sort()).toEqual(["CC", "GRA", "LR", "TR"]);
  });
});

describe("buildTips", () => {
  const lesson = (id: string) => ({ id, title: `Lesson ${id}`, done: 1, total: 5 });

  it("suggests the diagnostic to a new learner, then practice and lessons", () => {
    const tips = buildTips(buildInsights([]), { diagnosticDone: false, nextLesson: { reading: lesson("r1") } });
    expect(tips).toEqual([
      { kind: "diagnostic" },
      { kind: "practice", skill: "reading" },
      { kind: "lesson", skill: "reading", lessonId: "r1", title: "Lesson r1", done: 1, total: 5 },
      { kind: "practice", skill: "listening" },
      { kind: "practice", skill: "writing" },
    ]);
  });

  it("starts from the weakest skill and orders skills by current band, unscored ones last", () => {
    // Diagnostics only, so every skill still gets a "try practice" tip.
    const ins = buildInsights([attempt("writing", 7, 1, { kind: "diagnostic" }), attempt("speaking", 5, 1, { kind: "diagnostic" })]);
    const tips = buildTips(ins, { diagnosticDone: true, nextLesson: {} });
    expect(tips[0]).toEqual({ kind: "weakest", skill: "speaking", band: 5 });
    expect(tips.slice(1)).toEqual([
      { kind: "practice", skill: "speaking" },
      { kind: "practice", skill: "writing" },
      { kind: "practice", skill: "reading" },
      { kind: "practice", skill: "listening" },
    ]);
  });

  it("points at a weak question type only below 75% and with at least two questions", () => {
    const tipsFor = (correct: number, total: number) =>
      buildTips(buildInsights([attempt("reading", 6, 1, { result: perType({ Gaps: [correct, total] }) })]), {
        diagnosticDone: true,
        nextLesson: {},
        only: "reading",
      }).filter((t) => t.kind === "type");
    expect(tipsFor(2, 4)).toEqual([{ kind: "type", skill: "reading", label: "Gaps", pct: 50 }]);
    expect(tipsFor(3, 4)).toEqual([]); // exactly 75%
    expect(tipsFor(0, 1)).toEqual([]); // one question says little
  });

  it("names the weakest criterion of a skill", () => {
    const ins = buildInsights([
      attempt("writing", 6, 1, {
        writing: { feedback: { task2: writingFb([["TR", 6], ["CC", 5], ["LR", 6.5], ["GRA", 7]]) }, wordCounts: {} },
      }),
    ]);
    const tips = buildTips(ins, { diagnosticDone: true, nextLesson: {}, only: "writing" });
    expect(tips).toEqual([{ kind: "criterion", skill: "writing", key: "CC", band: 5 }]);
  });

  it("keeps a skill dashboard to its own skill, without the diagnostic or weakest-skill tips", () => {
    const ins = buildInsights([attempt("speaking", 4, 1)]);
    const tips = buildTips(ins, { diagnosticDone: false, nextLesson: { reading: lesson("r1"), listening: lesson("l1") }, only: "listening" });
    expect(tips).toEqual([
      { kind: "practice", skill: "listening" },
      { kind: "lesson", skill: "listening", lessonId: "l1", title: "Lesson l1", done: 1, total: 5 },
    ]);
  });

  it("shows at most five tips on the main page, the most useful first", () => {
    const nextLesson = { reading: lesson("r"), listening: lesson("l"), writing: lesson("w"), speaking: lesson("s") };
    const tips = buildTips(buildInsights([]), { diagnosticDone: false, nextLesson });
    expect(tips.map((t) => t.kind)).toEqual(["diagnostic", "practice", "lesson", "practice", "lesson"]);
  });

  it("gives a skill page a weak type and the next lesson, but no practice tip after practice", () => {
    const ins = buildInsights([
      attempt("reading", 6, 1, { kind: "diagnostic", result: perType({ Gaps: [1, 4] }) }),
      attempt("reading", 6, 2, { result: perType({ Gaps: [1, 4] }) }),
    ]);
    const tips = buildTips(ins, { diagnosticDone: true, nextLesson: { reading: lesson("r") }, only: "reading" });
    expect(tips.map((t) => t.kind)).toEqual(["type", "lesson"]);
  });
});

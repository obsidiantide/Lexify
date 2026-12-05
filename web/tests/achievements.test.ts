import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, computeAchievements, type AchievementStats } from "@/lib/achievements";

const NONE: AchievementStats = {
  lessonsDone: 0,
  testsScored: 0,
  diagnosticSkills: 0,
  skillsPractised: 0,
  bestStreak: 0,
  overallBand: null,
};
const stats = (s: Partial<AchievementStats>): AchievementStats => ({ ...NONE, ...s });
const byId = (s: Partial<AchievementStats>) => Object.fromEntries(computeAchievements(stats(s)).list.map((a) => [a.id, a]));

describe("ACHIEVEMENTS", () => {
  it("has unique ids and positive targets above the start", () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.target).toBeGreaterThan(a.start ?? 0);
  });
});

describe("computeAchievements", () => {
  it("earns nothing for a new learner and suggests the first badge", () => {
    const r = computeAchievements(NONE);
    expect(r).toMatchObject({ earned: 0, total: ACHIEVEMENTS.length });
    expect(r.list.every((a) => !a.earned && a.value === 0 && a.ratio === 0)).toBe(true);
    expect(r.next?.id).toBe(ACHIEVEMENTS[0].id);
  });

  it("earns a badge exactly at its target, not one below", () => {
    expect(byId({ bestStreak: 6 }).streak7.earned).toBe(false);
    expect(byId({ bestStreak: 7 }).streak7.earned).toBe(true);
    expect(byId({ lessonsDone: 9 }).lessons10.earned).toBe(false);
    expect(byId({ lessonsDone: 10 }).lessons10.earned).toBe(true);
  });

  it("lets one metric unlock several badges", () => {
    const a = byId({ bestStreak: 30 });
    expect(a.streak7.earned && a.streak30.earned).toBe(true);
    const b = byId({ lessonsDone: 3 });
    expect(b.firstLesson.earned).toBe(true);
    expect(b.lessons10).toMatchObject({ earned: false, value: 3, ratio: 0.3 });
  });

  it("clamps progress to the target", () => {
    expect(byId({ lessonsDone: 25 }).lessons10).toMatchObject({ value: 10, ratio: 1, earned: true });
  });

  it("treats negative, NaN and infinite numbers as no progress", () => {
    const a = byId({ lessonsDone: -3, testsScored: Number.NaN, bestStreak: Number.POSITIVE_INFINITY });
    expect(a.firstLesson).toMatchObject({ earned: false, value: 0 });
    expect(a.tests10).toMatchObject({ earned: false, value: 0 });
    expect(a.streak7).toMatchObject({ earned: false, value: 0 });
  });

  it("measures the band badge from band 4, and earns it at 7.0", () => {
    expect(byId({ overallBand: null }).scholar).toMatchObject({ earned: false, ratio: 0 });
    expect(byId({ overallBand: 3.5 }).scholar.ratio).toBe(0);
    expect(byId({ overallBand: 5.5 }).scholar).toMatchObject({ earned: false, value: 5.5, ratio: 0.5 });
    expect(byId({ overallBand: 6.5 }).scholar.earned).toBe(false);
    expect(byId({ overallBand: 7 }).scholar.earned).toBe(true);
    expect(byId({ overallBand: 8.5 }).scholar).toMatchObject({ earned: true, value: 7, ratio: 1 });
  });

  it("counts earned badges", () => {
    const r = computeAchievements(stats({ lessonsDone: 12, diagnosticSkills: 4, bestStreak: 8 }));
    expect(r.earned).toBe(4);
    expect(r.list.filter((a) => a.earned).map((a) => a.id)).toEqual(["firstLesson", "diagnostic", "streak7", "lessons10"]);
  });

  it("suggests the unearned badge closest to completion", () => {
    // Diagnostic 3/4 (0.75) beats a 5-day streak (5/7 ≈ 0.71) and 2/10 lessons.
    const r = computeAchievements(stats({ lessonsDone: 2, diagnosticSkills: 3, bestStreak: 5 }));
    expect(r.next?.id).toBe("diagnostic");
  });

  it("breaks ties in catalogue order, so the easier badge comes first", () => {
    // allRounder 2/4 and streak30 15/30 are both half-way; allRounder comes first in the catalogue.
    const r = computeAchievements(stats({ lessonsDone: 10, diagnosticSkills: 4, bestStreak: 15, skillsPractised: 2, testsScored: 3 }));
    expect(r.next?.id).toBe("allRounder");
  });

  it("has no next badge once everything is earned", () => {
    const r = computeAchievements(
      stats({ lessonsDone: 40, testsScored: 30, diagnosticSkills: 4, skillsPractised: 4, bestStreak: 45, overallBand: 7.5 }),
    );
    expect(r).toMatchObject({ earned: r.total, next: null });
  });

  it("accepts a custom catalogue", () => {
    const r = computeAchievements(stats({ testsScored: 1 }), [{ id: "tests10", metric: "testsScored", target: 1 }]);
    expect(r).toMatchObject({ earned: 1, total: 1, next: null });
  });
});

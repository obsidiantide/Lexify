/**
 * Achievement badges: milestones a learner unlocks by studying.
 *
 * Like the streak, badges are not stored anywhere. They are derived from the
 * same data on every visit to the cabinet, so they can never drift out of sync
 * with lessons and attempts. Each badge is "metric >= target"; this module only
 * decides which badges are earned, how close the learner is to the rest and
 * which one to suggest next. The rules are unit-tested (tests/achievements.test.ts).
 */

/** The numbers the badges are measured on. */
export type AchievementStats = {
  /** Lessons marked as done. */
  lessonsDone: number;
  /** Submitted tests that received a band (diagnostic and practice). */
  testsScored: number;
  /** Skills (0–4) with a diagnostic band. */
  diagnosticSkills: number;
  /** Skills (0–4) with at least one scored practice test. */
  skillsPractised: number;
  /** Longest run of consecutive study days. */
  bestStreak: number;
  /** Current overall band, or null until every skill has a band. */
  overallBand: number | null;
};

export type AchievementMetric = keyof AchievementStats;

export type AchievementId =
  | "firstLesson"
  | "lessons10"
  | "diagnostic"
  | "allRounder"
  | "tests10"
  | "streak7"
  | "streak30"
  | "scholar";

export type AchievementDef = {
  id: AchievementId;
  metric: AchievementMetric;
  target: number;
  /**
   * Where the progress bar starts (default 0). Bands start at 4 so that a
   * learner at band 5.5 is half-way to 7.0, not almost there.
   */
  start?: number;
};

/** The catalogue, in the order the cabinet shows it: easiest first. */
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "firstLesson", metric: "lessonsDone", target: 1 },
  { id: "diagnostic", metric: "diagnosticSkills", target: 4 },
  { id: "streak7", metric: "bestStreak", target: 7 },
  { id: "lessons10", metric: "lessonsDone", target: 10 },
  { id: "allRounder", metric: "skillsPractised", target: 4 },
  { id: "tests10", metric: "testsScored", target: 10 },
  { id: "streak30", metric: "bestStreak", target: 30 },
  { id: "scholar", metric: "overallBand", target: 7, start: 4 },
];

export type Achievement = AchievementDef & {
  earned: boolean;
  /** Progress towards the target, clamped to 0..target. */
  value: number;
  /** Share of the way from start to target, 0..1. */
  ratio: number;
};

export type Achievements = {
  list: Achievement[];
  earned: number;
  total: number;
  /** The unearned badge closest to completion, or null when all are earned. */
  next: Achievement | null;
};

/** Treats missing, negative and non-finite numbers as 0. */
function clean(n: number | null): number {
  return n != null && Number.isFinite(n) && n > 0 ? n : 0;
}

export function computeAchievements(stats: AchievementStats, catalogue: readonly AchievementDef[] = ACHIEVEMENTS): Achievements {
  const list = catalogue.map((def) => {
    const raw = clean(stats[def.metric]);
    const value = Math.min(raw, def.target);
    const start = def.start ?? 0;
    const ratio = def.target > start ? Math.max(0, (value - start) / (def.target - start)) : 1;
    return { ...def, earned: raw >= def.target, value, ratio };
  });
  // Closest to completion first; on a tie the catalogue order (easier badge) wins.
  let next: Achievement | null = null;
  for (const a of list) if (!a.earned && (next == null || a.ratio > next.ratio)) next = a;
  return { list, earned: list.filter((a) => a.earned).length, total: list.length, next };
}

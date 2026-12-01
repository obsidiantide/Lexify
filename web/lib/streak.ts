/**
 * Study streaks: how many calendar days in a row the learner has studied.
 *
 * A day counts as a study day when the learner finished a lesson or submitted a
 * test on it. Days are calendar days in one time zone, so a lesson at 23:30 and
 * another at 00:10 fall on two different days. Pure functions, no Firebase, so
 * the rules are unit-tested on their own (tests/streak.test.ts).
 */

/** Lexify's learners are in Azerbaijan; the server has no per-user time zone yet. */
export const STREAK_TIME_ZONE = "Asia/Baku";

/** How many recent days the cabinet shows as dots. */
export const STREAK_WEEK = 7;

const DAY_MS = 86_400_000;

export type StreakDay = {
  /** Calendar date in the streak time zone, "YYYY-MM-DD". */
  date: string;
  /** Midnight UTC of that date, for formatting a weekday label with timeZone "UTC". */
  utcMs: number;
  active: boolean;
};

export type Streak = {
  /** Consecutive study days ending today, or ending yesterday if today has no study yet. */
  current: number;
  /** Longest run of consecutive study days ever. */
  best: number;
  /** The learner has already studied today. */
  activeToday: boolean;
  /** The streak is alive but ends tonight unless the learner studies today. */
  atRisk: boolean;
  /** The last STREAK_WEEK days, oldest first, ending today. */
  week: StreakDay[];
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timeZone, f);
  }
  return f;
}

/**
 * The calendar day of a moment in a time zone, as a whole number of days since
 * 1970-01-01. Consecutive dates give consecutive numbers, also across daylight
 * saving changes, because the number comes from the date and not from the clock.
 */
export function dayNumber(ms: number, timeZone: string = STREAK_TIME_ZONE): number {
  const parts = formatter(timeZone).formatToParts(ms);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.round(Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS);
}

function isoDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The longest run of consecutive numbers in an ascending list of distinct days. */
function longestRun(days: number[]): number {
  let best = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}

/**
 * Builds the streak from the moments the learner studied (ms timestamps, any
 * order, duplicates allowed) as seen at `now`.
 *
 * Rules:
 * - several activities on one day count once;
 * - today without study does not break the streak yet: it still ends yesterday
 *   and is "at risk" until midnight, so the learner is not punished in the morning;
 * - a whole calendar day without study resets the current streak to 0;
 * - activity after `now` (a wrong clock) is ignored.
 */
export function computeStreak(activity: Iterable<number>, now: number, timeZone: string = STREAK_TIME_ZONE): Streak {
  const today = dayNumber(now, timeZone);
  const set = new Set<number>();
  for (const ms of activity) {
    if (!Number.isFinite(ms) || ms > now) continue;
    set.add(dayNumber(ms, timeZone));
  }

  const activeToday = set.has(today);
  let current = 0;
  for (let d = activeToday ? today : today - 1; set.has(d); d--) current++;

  const week = Array.from({ length: STREAK_WEEK }, (_, i) => {
    const day = today - (STREAK_WEEK - 1) + i;
    return { date: isoDate(day), utcMs: day * DAY_MS, active: set.has(day) };
  });

  return {
    current,
    best: longestRun([...set].sort((a, b) => a - b)),
    activeToday,
    atRisk: current > 0 && !activeToday,
    week,
  };
}

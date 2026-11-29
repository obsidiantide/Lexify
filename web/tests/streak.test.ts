import { describe, expect, it } from "vitest";
import { computeStreak, dayNumber, STREAK_TIME_ZONE, STREAK_WEEK } from "@/lib/streak";

/** A moment given as local wall-clock time in Baku (UTC+4, no daylight saving). */
const baku = (iso: string) => Date.parse(`${iso}+04:00`);
const NOW = baku("2026-11-29T15:00:00");

describe("dayNumber", () => {
  it("uses the calendar day in the streak time zone, not in UTC", () => {
    // 21:30 UTC on the 28th is already 01:30 on the 29th in Baku.
    expect(dayNumber(Date.parse("2026-11-28T21:30:00Z"))).toBe(dayNumber(baku("2026-11-29T12:00:00")));
    expect(dayNumber(Date.parse("2026-11-28T21:30:00Z"), "UTC")).toBe(dayNumber(baku("2026-11-28T12:00:00")));
  });
  it("splits the day at local midnight", () => {
    expect(dayNumber(baku("2026-11-29T00:10:00")) - dayNumber(baku("2026-11-28T23:50:00"))).toBe(1);
  });
  it("gives consecutive numbers across a daylight saving change", () => {
    // Europe/Berlin moved its clocks back on 2026-10-25.
    const tz = "Europe/Berlin";
    const before = dayNumber(Date.parse("2026-10-24T12:00:00Z"), tz);
    expect(dayNumber(Date.parse("2026-10-25T12:00:00Z"), tz)).toBe(before + 1);
    expect(dayNumber(Date.parse("2026-10-26T12:00:00Z"), tz)).toBe(before + 2);
  });
  it("defaults to Baku", () => {
    expect(STREAK_TIME_ZONE).toBe("Asia/Baku");
  });
});

describe("computeStreak", () => {
  it("is empty without activity", () => {
    const s = computeStreak([], NOW);
    expect(s).toMatchObject({ current: 0, best: 0, activeToday: false, atRisk: false });
    expect(s.week).toHaveLength(STREAK_WEEK);
    expect(s.week.every((d) => !d.active)).toBe(true);
  });

  it("counts consecutive days ending today", () => {
    const s = computeStreak([baku("2026-11-27T09:00:00"), baku("2026-11-28T20:00:00"), baku("2026-11-29T08:00:00")], NOW);
    expect(s).toMatchObject({ current: 3, best: 3, activeToday: true, atRisk: false });
  });

  it("counts several activities on one day once", () => {
    const s = computeStreak([baku("2026-11-29T08:00:00"), baku("2026-11-29T09:00:00"), baku("2026-11-29T14:59:00")], NOW);
    expect(s.current).toBe(1);
    expect(s.best).toBe(1);
  });

  it("keeps yesterday's streak alive but at risk until today ends", () => {
    const s = computeStreak([baku("2026-11-27T10:00:00"), baku("2026-11-28T10:00:00")], NOW);
    expect(s).toMatchObject({ current: 2, activeToday: false, atRisk: true });
  });

  it("resets after a whole day without study, but remembers the best run", () => {
    const s = computeStreak(
      [baku("2026-11-20T10:00:00"), baku("2026-11-21T10:00:00"), baku("2026-11-22T10:00:00"), baku("2026-11-23T10:00:00"), baku("2026-11-27T10:00:00")],
      NOW,
    );
    expect(s).toMatchObject({ current: 0, best: 4, atRisk: false });
  });

  it("starts again from today after a gap", () => {
    const s = computeStreak([baku("2026-11-25T10:00:00"), baku("2026-11-26T10:00:00"), baku("2026-11-29T10:00:00")], NOW);
    expect(s).toMatchObject({ current: 1, best: 2, activeToday: true });
  });

  it("accepts activity in any order", () => {
    const days = ["2026-11-29", "2026-11-26", "2026-11-28", "2026-11-27"].map((d) => baku(`${d}T10:00:00`));
    expect(computeStreak(days, NOW)).toMatchObject({ current: 4, best: 4 });
  });

  it("ignores activity after now and invalid timestamps", () => {
    const s = computeStreak([baku("2026-11-29T16:00:00"), baku("2026-11-30T10:00:00"), Number.NaN], NOW);
    expect(s).toMatchObject({ current: 0, best: 0, activeToday: false });
  });

  it("treats a lesson at 00:10 after one at 23:50 as two days", () => {
    const s = computeStreak([baku("2026-11-28T23:50:00"), baku("2026-11-29T00:10:00")], NOW);
    expect(s.current).toBe(2);
  });

  it("lists the last seven days oldest first, ending today", () => {
    const s = computeStreak([baku("2026-11-23T10:00:00"), baku("2026-11-29T10:00:00"), baku("2026-11-22T10:00:00")], NOW);
    expect(s.week.map((d) => d.date)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
    expect(s.week.map((d) => d.active)).toEqual([true, false, false, false, false, false, true]);
    expect(new Date(s.week[6].utcMs).toISOString()).toBe("2026-11-29T00:00:00.000Z");
  });

  it("follows the given time zone", () => {
    // 22:00 UTC on the 28th: still the 28th in UTC, already the 29th in Baku.
    const late = Date.parse("2026-11-28T22:00:00Z");
    const now = Date.parse("2026-11-29T10:00:00Z");
    expect(computeStreak([late], now).activeToday).toBe(true);
    expect(computeStreak([late], now, "UTC")).toMatchObject({ activeToday: false, atRisk: true, current: 1 });
  });
});

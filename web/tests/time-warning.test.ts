import { describe, expect, it } from "vitest";
import { TIME_WARNING_MINUTES, crossedTimeWarning } from "@/lib/time-warning";
import en from "@/messages/en";
import az from "@/messages/az";
import ru from "@/messages/ru";
import { fmt, plural } from "@/lib/i18n/format";

describe("crossedTimeWarning", () => {
  it("announces each milestone on the tick that reaches it", () => {
    expect(crossedTimeWarning(601, 600)).toBe(10);
    expect(crossedTimeWarning(301, 300)).toBe(5);
    expect(crossedTimeWarning(61, 60)).toBe(1);
  });

  it("stays quiet on ordinary ticks", () => {
    expect(crossedTimeWarning(602, 601)).toBeNull();
    expect(crossedTimeWarning(600, 599)).toBeNull();
    expect(crossedTimeWarning(120, 119)).toBeNull();
  });

  it("does not announce on the first tick, so a reload with 4 minutes left is silent", () => {
    expect(crossedTimeWarning(null, 600)).toBeNull();
    expect(crossedTimeWarning(null, 240)).toBeNull();
  });

  it("announces a milestone skipped over by a throttled background tab", () => {
    expect(crossedTimeWarning(605, 590)).toBe(10);
  });

  it("announces only the smallest milestone when several were skipped", () => {
    expect(crossedTimeWarning(700, 200)).toBe(5);
    expect(crossedTimeWarning(700, 30)).toBe(1);
  });

  it("leaves zero to the time-up message", () => {
    expect(crossedTimeWarning(1, 0)).toBeNull();
    expect(crossedTimeWarning(400, 0)).toBeNull();
  });

  it("ignores a clock that stood still or moved back (server time correction)", () => {
    expect(crossedTimeWarning(300, 300)).toBeNull();
    expect(crossedTimeWarning(290, 310)).toBeNull();
  });

  it("announces every milestone exactly once over a full countdown", () => {
    const heard: number[] = [];
    let previous: number | null = null;
    for (let left = 15 * 60; left >= 0; left--) {
      const w = crossedTimeWarning(previous, left);
      if (w != null) heard.push(w);
      previous = left;
    }
    expect(heard).toEqual([...TIME_WARNING_MINUTES]);
  });
});

describe("time warning messages", () => {
  const say = (locale: string, m: typeof en, n: number) => fmt(plural(locale, n, m.diag.test.timeWarning), { n });

  it("agree with the number in every locale", () => {
    expect(TIME_WARNING_MINUTES.map((n) => say("en", en, n))).toEqual(["10 minutes left", "5 minutes left", "1 minute left"]);
    expect(TIME_WARNING_MINUTES.map((n) => say("ru", ru, n))).toEqual(["Осталось 10 минут", "Осталось 5 минут", "Осталась 1 минута"]);
    expect(TIME_WARNING_MINUTES.map((n) => say("az", az, n))).toEqual(["10 dəqiqə qaldı", "5 dəqiqə qaldı", "1 dəqiqə qaldı"]);
  });
});

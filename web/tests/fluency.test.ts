import { describe, expect, it } from "vitest";
import { fillersPer100, fluencyReport, measure, paceOf, tokens } from "@/lib/speaking/fluency";

describe("tokens", () => {
  it("lower-cases, drops punctuation and keeps contractions", () => {
    expect(tokens("Well, I don’t KNOW... it's 2024!")).toEqual(["well", "i", "don't", "know", "it's", "2024"]);
  });

  it("returns nothing for an empty or silent transcript", () => {
    expect(tokens("")).toEqual([]);
    expect(tokens(" ... ")).toEqual([]);
  });
});

describe("measure", () => {
  it("counts words per minute over the whole recording", () => {
    // 30 words in 15 seconds.
    const m = measure(Array.from({ length: 30 }, (_, i) => `w${i}`).join(" "), 15);
    expect(m.words).toBe(30);
    expect(m.wordsPerMinute).toBe(120);
    expect(m.pace).toBe("steady");
  });

  it("gives no rate for a recording shorter than five seconds", () => {
    const m = measure("yes I do", 2);
    expect(m.wordsPerMinute).toBeNull();
    expect(m.pace).toBeNull();
    expect(m.words).toBe(3);
  });

  it("counts hesitation sounds and the fixed filler phrases", () => {
    const m = measure("Um, I mean, the city is, uh, you know, quite big. Erm.", 10);
    expect(m.fillers).toBe(5);
  });

  it("does not count 'like', 'kind of' or 'sort of' as fillers", () => {
    expect(measure("I like this kind of music and that sort of film", 10).fillers).toBe(0);
  });

  it("counts a word said twice in a row as a repeat", () => {
    const m = measure("I I think the the park is nice", 10);
    expect(m.repeats).toBe(2);
    expect(m.fillers).toBe(0);
  });

  it("does not count correct doubles or repeated hesitations as repeats", () => {
    const m = measure("I had had enough. He said that that was fine. Um um", 10);
    expect(m.repeats).toBe(0);
    expect(m.fillers).toBe(2);
  });

  it("treats a negative duration as zero", () => {
    expect(measure("hello", -3)).toMatchObject({ seconds: 0, wordsPerMinute: null });
  });
});

describe("paceOf", () => {
  it("puts the band edges in the steady range", () => {
    expect(paceOf(89)).toBe("slow");
    expect(paceOf(90)).toBe("steady");
    expect(paceOf(170)).toBe("steady");
    expect(paceOf(171)).toBe("fast");
    expect(paceOf(null)).toBeNull();
  });
});

describe("fluencyReport", () => {
  it("orders answers by part and question and sums them", () => {
    const report = fluencyReport([
      { part: 2, index: 0, transcript: "um I want to talk about my grandmother", durationSec: 6 },
      { part: 1, index: 1, transcript: "yes yes I do", durationSec: 3 },
      { part: 1, index: 0, transcript: "I live in Baku", durationSec: 3 },
    ]);
    expect(report.answers.map((a) => `${a.part}-${a.index}`)).toEqual(["1-0", "1-1", "2-0"]);
    expect(report.overall).toMatchObject({ words: 16, seconds: 12, fillers: 1, repeats: 1 });
  });

  it("weights the overall rate by time, not by answer", () => {
    // 10 words in 60 s and 100 words in 30 s: 110 words in 90 s is 73 wpm,
    // while the mean of the two rates (10 and 200) would be 105.
    const report = fluencyReport([
      { part: 1, index: 0, transcript: Array.from({ length: 10 }, (_, i) => `w${i}`).join(" "), durationSec: 60 },
      { part: 2, index: 0, transcript: Array.from({ length: 100 }, (_, i) => `w${i}`).join(" "), durationSec: 30 },
    ]);
    expect(report.answers.map((a) => a.wordsPerMinute)).toEqual([10, 200]);
    expect(report.overall.wordsPerMinute).toBe(73);
    expect(report.overall.pace).toBe("slow");
  });

  it("rates the attempt even when every answer is too short to rate alone", () => {
    const report = fluencyReport([
      { part: 1, index: 0, transcript: "I live in Baku now", durationSec: 3 },
      { part: 1, index: 1, transcript: "I study at a university", durationSec: 3 },
    ]);
    expect(report.answers.every((a) => a.wordsPerMinute === null)).toBe(true);
    expect(report.overall.wordsPerMinute).toBe(100);
  });

  it("handles an attempt with no answers", () => {
    expect(fluencyReport([]).overall).toEqual({ words: 0, seconds: 0, wordsPerMinute: null, pace: null, fillers: 0, repeats: 0 });
  });
});

describe("fillersPer100", () => {
  it("rounds to one decimal and is zero for no words", () => {
    expect(fillersPer100({ words: 30, fillers: 2 })).toBe(6.7);
    expect(fillersPer100({ words: 0, fillers: 0 })).toBe(0);
  });
});

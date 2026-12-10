import { describe, expect, it } from "vitest";
import { isShareId, newShareId, shareCardFrom, sharePath } from "@/lib/share";

const scored = { section: "writing", kind: "practice", status: "submitted", band: 6.5, submittedAtMs: 1_764_000_000_000 };

describe("share card snapshot", () => {
  it("copies only the public fields of a scored attempt", () => {
    expect(shareCardFrom(scored, "International tourism")).toEqual({
      card: { section: "writing", kind: "practice", band: 6.5, title: "International tourism", takenAt: 1_764_000_000_000 },
    });
  });

  it("drops extra attempt fields such as answers and the owner", () => {
    const withPrivate = { ...scored, uid: "u1", answers: { q1: "a" }, texts: { task2: "essay" } };
    const out = shareCardFrom(withPrivate);
    expect("card" in out && Object.keys(out.card).sort()).toEqual(["band", "kind", "section", "takenAt"]);
  });

  it("refuses attempts that are not finished and scored", () => {
    for (const status of ["in_progress", "scoring", "voided"]) expect(shareCardFrom({ ...scored, status })).toEqual({ error: "not_scored" });
    expect(shareCardFrom({ ...scored, band: undefined })).toEqual({ error: "not_scored" });
    expect(shareCardFrom({ ...scored, band: Number.NaN })).toEqual({ error: "not_scored" });
    expect(shareCardFrom({ ...scored, band: 9.5 })).toEqual({ error: "not_scored" });
    expect(shareCardFrom({ ...scored, band: -1 })).toEqual({ error: "not_scored" });
  });

  it("refuses unknown skills and kinds", () => {
    expect(shareCardFrom({ ...scored, section: "grammar" })).toEqual({ error: "not_scored" });
    expect(shareCardFrom({ ...scored, kind: "mock" })).toEqual({ error: "not_scored" });
  });

  it("rounds the band to a half band", () => {
    const out = shareCardFrom({ ...scored, band: 6.3 });
    expect("card" in out && out.card.band).toBe(6.5);
  });

  it("shows a title for practice only, trimmed and capped", () => {
    const diag = shareCardFrom({ ...scored, kind: "diagnostic" }, "Hidden task title");
    expect("card" in diag && diag.card.title).toBeUndefined();
    const blank = shareCardFrom(scored, "   ");
    expect("card" in blank && blank.card.title).toBeUndefined();
    const long = shareCardFrom(scored, "x".repeat(500));
    expect("card" in long && long.card.title).toHaveLength(120);
  });
});

describe("share ids", () => {
  it("are 16 url-safe characters from 96 random bits", () => {
    const id = newShareId((b) => b.fill(0xff));
    expect(id).toBe("________________");
    expect(newShareId((b) => b.fill(0xfb))).toBe("-_v7-_v7-_v7-_v7"); // "+" and "/" become "-" and "_"
    expect(isShareId(id)).toBe(true);
  });

  it("differ between calls with the real random source", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newShareId()));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(isShareId(id)).toBe(true);
  });

  it("rejects malformed ids before any lookup", () => {
    for (const bad of ["", "short", "a".repeat(17), "abc/def/ghi/jkl1", "abcdefghijklmno."]) expect(isShareId(bad)).toBe(false);
  });

  it("builds the public path", () => {
    expect(sharePath("ru", "AbCdEfGhIjKlMnOp")).toBe("/ru/share/AbCdEfGhIjKlMnOp");
  });
});

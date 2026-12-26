import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { speakingPrompt } = await import("@/server/ai/openai-compatible");

describe("speakingPrompt", () => {
  const prompt = speakingPrompt({
    feedbackLanguage: "Russian",
    answers: [
      { part: 1, question: "Where do you live?", transcript: "Um, I I live in Baku, you know, near the sea.", durationSec: 6 },
      { part: 1, question: "Do you work?", transcript: "Yes.", durationSec: 2 },
    ],
  });
  const blocks = prompt.split("\n\n");

  it("adds the measures to each answer, after its transcript", () => {
    expect(blocks[1]).toBe(
      "Answer 1 (Part 1, 6 s)\nQuestion: Where do you live?\n<transcript>Um, I I live in Baku, you know, near the sea.</transcript>\n" +
        "Measured: 11 words in 6 s, 110 words per minute, 2 fillers, 1 repeated words",
    );
  });

  it("says when an answer is too short for a rate", () => {
    expect(blocks[2]).toContain("Measured: 1 words in 2 s, too short for a rate, 0 fillers, 0 repeated words");
  });

  it("ends with the totals of the whole test", () => {
    expect(blocks.at(-1)).toBe("Whole test. Measured: 12 words in 8 s, 90 words per minute, 2 fillers, 1 repeated words");
  });

  it("keeps the feedback language first", () => {
    expect(blocks[0]).toBe("Feedback language: Russian");
  });
});

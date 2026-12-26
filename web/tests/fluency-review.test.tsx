import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { answerFluency, FluencyCard } from "@/components/review/Fluency";
import { AttemptReview } from "@/components/review/AttemptReview";
import type { DiagnosticTask } from "@/lib/diagnostic/types";
import { measure } from "@/lib/speaking/fluency";
import az from "@/messages/az";
import en from "@/messages/en";
import ru from "@/messages/ru";
import type { Attempt } from "@/server/attempts/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("FluencyCard", () => {
  it("shows the rate with its pace, fillers per 100 words and repeats", () => {
    const html = renderToStaticMarkup(<FluencyCard overall={measure("Um I I live in Baku you know near the sea", 6)} m={en} color="#000" />);
    expect(html).toContain('<section aria-labelledby="fluency-title"');
    const t = text(html);
    expect(t).toContain("Speech rate 110 words per minute A natural pace (90 to 170)");
    expect(t).toContain("Fillers 2 18.2 per 100 words");
    expect(t).toContain("Repeated words 1");
  });

  it("says when the attempt is too short to rate", () => {
    const t = text(renderToStaticMarkup(<FluencyCard overall={measure("yes", 2)} m={en} color="#000" />));
    expect(t).toContain("Speech rate Too short to measure");
    expect(t).not.toContain("natural pace");
  });

  it.each([["ru", ru], ["az", az]] as const)("is translated in %s", (_, m) => {
    const t = text(renderToStaticMarkup(<FluencyCard overall={measure("um well I think so", 10)} m={m} color="#000" />));
    expect(t).toContain(m.diag.reviewPage.fluency.title);
    expect(t).toContain(m.diag.reviewPage.fluency.pace.slow);
  });
});

describe("answerFluency", () => {
  it("describes one answer in a line", () => {
    expect(answerFluency(measure("I I live in Baku", 6), en)).toBe("50 words per minute · fillers: 0 · repeats: 1");
    expect(answerFluency(measure("Yes", 2), ru)).toBe("Слишком коротко для замера · паразиты: 0 · повторы: 0");
  });
});

describe("Speaking review page", () => {
  const recording = (index: number, transcript: string, durationSec: number) => ({
    part: 1, index, question: `Question ${index}`, path: `r/${index}`, durationSec, mimeType: "audio/webm", transcript,
  });
  const attempt = (demo: boolean): Attempt =>
    ({
      uid: "u1",
      kind: "practice",
      section: "speaking",
      taskId: "s1",
      mode: "full",
      status: "submitted",
      band: 6,
      recordings: { "1-1": recording(1, "Yes, I do, um, every day.", 4), "1-0": recording(0, "I live in Baku near the sea.", 6) },
      speaking: {
        feedback: {
          demo,
          valid: true,
          band: 6,
          criteria: (["FC", "LR", "GRA", "P"] as const).map((key) => ({ key, band: 6, comment: "ok" })),
          strengths: [],
          tips: [],
        },
      },
    }) as unknown as Attempt;
  const page = (a: Attempt) =>
    text(renderToStaticMarkup(<AttemptReview attempt={a} task={{ id: "s1" } as DiagnosticTask} m={en} back={{ href: "/", label: "Back" }} label="Practice" />));

  it("shows the measures for the attempt and under each answer, in exam order", () => {
    const t = page(attempt(false));
    expect(t).toContain("Fluency measures");
    // 13 words in 10 s overall; the second answer is too short to rate alone.
    expect(t).toContain("Speech rate 78 words per minute");
    expect(t.indexOf("Question 0")).toBeLessThan(t.indexOf("Question 1"));
    expect(t).toContain("I live in Baku near the sea. 70 words per minute · fillers: 0 · repeats: 0");
    expect(t).toContain("Yes, I do, um, every day. Too short to measure · fillers: 1 · repeats: 0");
  });

  it("hides them for demo scoring, whose transcripts are invented", () => {
    const t = page(attempt(true));
    expect(t).not.toContain("Fluency measures");
    expect(t).not.toContain("words per minute");
  });
});

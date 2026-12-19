import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/components/i18n";
import { QuestionView } from "@/components/diagnostic/QuestionView";
import { TestShell } from "@/components/diagnostic/TestShell";
import type { Question } from "@/lib/diagnostic/types";
import en from "@/messages/en";
import ru from "@/messages/ru";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }) }));

const render = (node: ReactNode, locale: "en" | "ru" = "en") =>
  renderToStaticMarkup(
    <I18nProvider locale={locale} messages={locale === "en" ? en : ru}>
      {node}
    </I18nProvider>,
  );

const question = (q: Partial<Question>): Question => ({ id: "x1", number: 7, type: "tfng", prompt: "The bridge opened in 1890.", ...q });
const view = (q: Question, value = "") => render(<QuestionView q={q} value={value} onChange={() => {}} />);

/** The text of the <tag> with this id, without inner tags (the tag must not nest itself). */
const textOf = (html: string, id: string, tag = "p") => {
  const match = html.match(new RegExp(`<${tag} id="${id}"[^>]*>(.*?)</${tag}>`));
  return match?.[1].replace(/<[^>]+>/g, "") ?? null;
};

describe("QuestionView accessible names", () => {
  it("names a TRUE/FALSE/NOT GIVEN group by its number and statement", () => {
    const html = view(question({}));
    expect(html).toContain('<fieldset id="q-x1" aria-labelledby="q-x1-prompt"');
    expect(textOf(html, "q-x1-prompt")).toBe("Question 7. The bridge opened in 1890.");
    // A legend that is not the fieldset's first child names nothing, so none is left behind.
    expect(html).not.toContain("<legend");
  });

  it("names multiple choice the same way", () => {
    const html = view(question({ type: "mcq", options: [{ value: "A", label: "Iron" }, { value: "B", label: "Stone" }] }), "B");
    expect(textOf(html, "q-x1-prompt")).toBe("Question 7. The bridge opened in 1890.");
  });

  it("shows keyboard focus on the option card, because the radio itself is visually hidden", () => {
    expect(view(question({}))).toContain("has-[:focus-visible]:outline-2");
  });

  it("gives a gap its question number as a name and the sentence as a description", () => {
    const html = view(question({ type: "gap", prompt: "Built from ______ imported from Wales." }));
    expect(html).toContain('aria-label="Question 7"');
    expect(html).toContain('aria-describedby="q-x1-prompt"');
    expect(textOf(html, "q-x1-prompt", "span")).toBe("Built from  …  imported from Wales.");
  });

  it("puts the question number into a matching question's label", () => {
    const html = view(question({ type: "match", prompt: "Who designed it?", options: [{ value: "A", label: "Brunel" }] }));
    expect(html).toMatch(/<label class="flex-1"><span class="block"><span class="sr-only">Question 7\. <\/span>Who designed it\?/);
  });

  it("hides the decorative number badge", () => {
    expect(view(question({}))).toMatch(/<span aria-hidden="true" class="[^"]*rounded-full[^"]*">7<\/span>/);
  });

  it("uses the page language", () => {
    const html = render(<QuestionView q={question({})} value="" onChange={() => {}} />, "ru");
    expect(textOf(html, "q-x1-prompt")).toBe("Вопрос 7. The bridge opened in 1890.");
  });
});

describe("TestShell timer", () => {
  const shell = (secondsLeft: number | null) =>
    render(
      <TestShell title="Reading" secondsLeft={secondsLeft} saveState="idle" onSubmit={() => {}} submitting={false} exitUrl="/en/app">
        {null}
      </TestShell>,
    );

  it("lets a screen reader read the time, not only the words 'Time left'", () => {
    const html = shell(599);
    expect(html).toMatch(/role="timer"[^>]*>.*<span class="sr-only">Time left: <\/span>09:59<\/span>/);
    expect(html).not.toContain('aria-label="Time left"');
  });

  it("has a status region ready for the minute warnings", () => {
    expect(shell(599)).toContain('<span class="sr-only" role="status"></span>');
  });
});

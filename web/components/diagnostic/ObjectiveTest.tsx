"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { useI18n } from "@/components/i18n";
import { errorText, postJson } from "@/lib/api-client";
import { browserStorage, clearDraft, sendWithRetry } from "@/lib/answer-sync";
import { questionsOf, type DiagnosticTask } from "@/lib/diagnostic/types";
import { exitFullscreen } from "@/lib/fullscreen";
import { fmt } from "@/lib/i18n/format";
import { AudioOnce } from "./AudioOnce";
import { QuestionView } from "./QuestionView";
import { TestShell, type TestUrls } from "./TestShell";
import { useAutosave, useRestoreDraft } from "./useAutosave";
import { useCountdown } from "./useCountdown";

export function ObjectiveTest({
  task,
  attemptId,
  deadline,
  serverNow,
  saved,
  urls,
}: {
  task: DiagnosticTask;
  attemptId: string;
  deadline: number;
  serverNow: number;
  saved: Record<string, string>;
  urls: TestUrls;
}) {
  const { locale, m } = useI18n();
  const t = m.diag.test;
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string>>(saved);
  const [submitting, setSubmitting] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [tab, setTab] = useState<"passage" | "questions">("passage");
  const submittedRef = useRef(false);
  const questions = useMemo(() => questionsOf(task), [task]);
  const answered = questions.filter((q) => answers[q.id]?.trim()).length;

  const saveState = useAutosave(attemptId, "answers", answers, !submitting);
  useRestoreDraft(attemptId, "answers", serverNow, setAnswers);

  const submit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      // Without a connection the submit waits and retries; the answers stay in the local draft meanwhile.
      await sendWithRetry(() => postJson("/api/attempts/submit", { attemptId, locale, answers }), {
        onRetry: () => setWaiting(true),
      });
      clearDraft(browserStorage(), attemptId);
      exitFullscreen();
      router.replace(urls.review);
    } catch (err) {
      submittedRef.current = false;
      setWaiting(false);
      setSubmitting(false);
      setError(errorText(err, m.diag.errors));
    }
  }, [answers, attemptId, locale, m.diag.errors, router, urls.review]);

  const left = useCountdown(attemptId, deadline, serverNow, () => {
    setTimeUp(true);
    submit();
  });

  const set = (id: string, v: string) => setAnswers((a) => ({ ...a, [id]: v }));
  const isReading = task.section === "reading";

  const questionList = (
    <div className="space-y-8">
      {task.groups?.map((g) => (
        <section key={g.id}>
          <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted">
            {g.questions[0].number}–{g.questions[g.questions.length - 1].number} · {g.typeLabel}
          </p>
          <p className="mb-5 rounded-xl bg-sand/70 px-4 py-3 text-sm leading-6">{g.instructions}</p>
          <div className="space-y-6">
            {g.questions.map((q) => (
              <QuestionView key={q.id} q={q} value={answers[q.id] ?? ""} onChange={(v) => set(q.id, v)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );

  return (
    <TestShell
      title={`${m.common.skills[task.section]} · ${task.title}`}
      secondsLeft={left}
      saveState={saveState}
      onSubmit={submit}
      submitting={submitting}
      unanswered={questions.length - answered}
      exitUrl={urls.exit}
    >
      {(timeUp || submitting) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-paper/80 backdrop-blur-sm">
          <p role="status" className="card flex items-center gap-3 px-6 py-4 font-semibold">
            <Loader2 className="h-5 w-5 animate-spin" /> {waiting ? t.waitingForConnection : timeUp ? t.timeUp : t.submitting}
          </p>
        </div>
      )}
      {error && <p role="alert" className="mx-auto mt-4 max-w-3xl rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{error}</p>}

      {isReading ? (
        <>
          <div className="sticky top-14 z-20 flex border-b border-line bg-surface lg:hidden">
            {(["passage", "questions"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                aria-pressed={tab === k}
                className={`flex-1 py-3 text-sm font-bold ${tab === k ? "border-b-2 border-ink text-ink" : "text-muted"}`}
              >
                {t[k]}
              </button>
            ))}
          </div>
          <div className="mx-auto grid max-w-7xl lg:grid-cols-2">
            <article className={`${tab === "passage" ? "block" : "hidden"} border-line px-4 py-6 sm:px-8 lg:block lg:h-[calc(100dvh-7.5rem)] lg:overflow-y-auto lg:border-r`}>
              {task.passages?.map((p) => (
                <div key={p.id}>
                  <h2 className="mb-4 font-display text-2xl font-semibold">{p.title}</h2>
                  <Markdown>{p.text}</Markdown>
                </div>
              ))}
            </article>
            <div className={`${tab === "questions" ? "block" : "hidden"} px-4 py-6 sm:px-8 lg:block lg:h-[calc(100dvh-7.5rem)] lg:overflow-y-auto`}>
              {questionList}
            </div>
          </div>
        </>
      ) : (
        <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6">
          {task.audio?.map((a) => (
            <AudioOnce key={a.id} src={a.url} title={a.title} storageKey={`lx-audio-${attemptId}-${a.id}`} />
          ))}
          {questionList}
        </div>
      )}

      <nav aria-label={t.questions} className="sticky bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-3 py-2 sm:px-6">
          <span className="shrink-0 text-xs font-semibold text-muted">{fmt(t.answered, { n: answered, total: questions.length })}</span>
          <div className="flex gap-1 overflow-x-auto py-1">
            {questions.map((q) => {
              const done = !!answers[q.id]?.trim();
              return (
                <button
                  key={q.id}
                  onClick={() => {
                    setTab("questions");
                    requestAnimationFrame(() => focusQuestion(q.id));
                  }}
                  aria-label={`${fmt(t.question, { n: q.number })}, ${done ? t.questionAnswered : t.questionUnanswered}`}
                  className={`h-8 w-8 shrink-0 rounded-lg text-xs font-bold ${done ? "bg-ink text-white" : "bg-sand text-ink/70"}`}
                >
                  {q.number}
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </TestShell>
  );
}

/**
 * Scrolls to a question and moves keyboard focus into it, so the next Tab or
 * arrow key answers that question instead of returning to the navigator.
 */
function focusQuestion(id: string) {
  const box = document.getElementById(`q-${id}`);
  if (!box) return;
  box.scrollIntoView({ behavior: "smooth", block: "center" });
  // In a radio group the checked option is the one that takes focus, as with the Tab key.
  const control = box.querySelector<HTMLElement>("input:checked") ?? box.querySelector<HTMLElement>("input, select");
  control?.focus({ preventScroll: true });
}

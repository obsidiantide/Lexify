import { Gauge } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { fillersPer100, type FluencyMeasures } from "@/lib/speaking/fluency";
import type { Messages } from "@/messages/en";

/** Speech rate, fillers and repeats of the whole Speaking attempt, as a definition list of three tiles. */
export function FluencyCard({ overall, m, color }: { overall: FluencyMeasures; m: Messages; color: string }) {
  const f = m.diag.reviewPage.fluency;
  const tile = "rounded-2xl border border-line bg-surface p-4 break-inside-avoid";
  const value = "mt-1 font-display text-3xl font-semibold leading-none";
  return (
    <section aria-labelledby="fluency-title" className="card p-5">
      <h2 id="fluency-title" className="flex items-center gap-2 font-bold">
        <Gauge className="h-4 w-4" aria-hidden="true" /> {f.title}
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted">{f.intro}</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className={tile}>
          <dt className="text-sm font-bold">{f.rate}</dt>
          {overall.wordsPerMinute == null ? (
            <dd className="mt-2 text-sm text-muted">{f.noRate}</dd>
          ) : (
            <>
              <dd className={value} style={{ color }}>
                {overall.wordsPerMinute} <span className="font-sans text-sm font-semibold text-muted">{f.wpm}</span>
              </dd>
              {overall.pace && <dd className="mt-2 text-sm text-muted">{f.pace[overall.pace]}</dd>}
            </>
          )}
        </div>
        <div className={tile}>
          <dt className="text-sm font-bold">{f.fillers}</dt>
          <dd className={value} style={{ color }}>{overall.fillers}</dd>
          <dd className="mt-2 text-sm text-muted">
            {fmt(f.fillersRate, { n: fillersPer100(overall) })} · {f.fillersHint}
          </dd>
        </div>
        <div className={tile}>
          <dt className="text-sm font-bold">{f.repeats}</dt>
          <dd className={value} style={{ color }}>{overall.repeats}</dd>
          <dd className="mt-2 text-sm text-muted">{f.repeatsHint}</dd>
        </div>
      </dl>
    </section>
  );
}

/** One line under an answer: its rate, fillers and repeats. */
export function answerFluency(a: FluencyMeasures, m: Messages): string {
  const f = m.diag.reviewPage.fluency;
  return fmt(f.answer, {
    rate: a.wordsPerMinute == null ? f.noRate : fmt(f.answerRate, { n: a.wordsPerMinute }),
    fillers: a.fillers,
    repeats: a.repeats,
  });
}

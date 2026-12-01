import { Flame } from "lucide-react";
import clsx from "clsx";
import type { Locale } from "@/lib/i18n/config";
import { fmt, plural } from "@/lib/i18n/format";
import type { Streak } from "@/lib/streak";
import type { Messages } from "@/messages/en";

/** Current and best study streak with the last seven days as dots. Server component. */
export function StreakCard({ streak, m, locale }: { streak: Streak; m: Messages; locale: Locale }) {
  const s = m.cabinet.streak;
  const weekday = new Intl.DateTimeFormat(locale === "az" ? "az-Latn-AZ" : locale, { weekday: "short", timeZone: "UTC" });
  const date = new Intl.DateTimeFormat(locale === "az" ? "az-Latn-AZ" : locale, { day: "numeric", month: "long", timeZone: "UTC" });
  const status = streak.activeToday ? s.activeToday : streak.atRisk ? s.atRisk : s.none;

  return (
    <section className="card flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-4">
        <span
          className={clsx(
            "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl",
            streak.current > 0 ? "bg-amber-soft text-amber-deep" : "bg-sand text-muted",
          )}
        >
          <Flame className="h-7 w-7" />
        </span>
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">{s.title}</h2>
          <p className="font-display text-3xl font-semibold">
            {streak.current} {plural(locale, streak.current, m.common.days)}
          </p>
          <p className="mt-1 text-sm text-muted">
            {status} {streak.best > 0 && fmt(s.best, { n: streak.best })}
          </p>
        </div>
      </div>

      <ol className="flex gap-2" aria-label={s.weekLabel}>
        {streak.week.map((d, i) => {
          const today = i === streak.week.length - 1;
          return (
            <li key={d.date} className="flex flex-col items-center gap-1.5">
              <span
                className={clsx(
                  "flex h-8 w-8 items-center justify-center rounded-full border",
                  d.active ? "border-amber-deep bg-amber-deep text-white" : "border-line bg-transparent text-muted",
                  today && !d.active && "border-dashed border-amber-deep",
                )}
                title={`${date.format(d.utcMs)}: ${d.active ? s.dayActive : s.dayMissed}`}
              >
                {d.active ? <Flame className="h-4 w-4" aria-hidden /> : null}
                <span className="sr-only">
                  {date.format(d.utcMs)}: {d.active ? s.dayActive : s.dayMissed}
                </span>
              </span>
              <span className={clsx("text-xs", today ? "font-bold" : "text-muted")}>{weekday.format(d.utcMs)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

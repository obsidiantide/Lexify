import { BookOpen, ClipboardCheck, Compass, Flame, Footprints, GraduationCap, Layers, Trophy, type LucideIcon } from "lucide-react";
import clsx from "clsx";
import type { Achievement, AchievementId, Achievements } from "@/lib/achievements";
import { formatBand } from "@/lib/band";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/messages/en";

const ICONS: Record<AchievementId, LucideIcon> = {
  firstLesson: Footprints,
  diagnostic: Compass,
  streak7: Flame,
  lessons10: BookOpen,
  allRounder: Layers,
  tests10: ClipboardCheck,
  streak30: Trophy,
  scholar: GraduationCap,
};

/** "3 / 7", or "5.5 / 7.0" for band badges. */
function progressLabel(a: Achievement): string {
  return a.metric === "overallBand" ? `${a.value > 0 ? formatBand(a.value) : "–"} / ${formatBand(a.target)}` : `${a.value} / ${a.target}`;
}

/** Achievement badges: earned ones in colour, the rest with progress. Server component. */
export function AchievementsCard({ achievements, m }: { achievements: Achievements; m: Messages }) {
  const t = m.cabinet.achievements;
  const { next } = achievements;

  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{t.title}</h2>
        <p className="text-sm font-semibold text-muted">{fmt(t.count, { earned: achievements.earned, total: achievements.total })}</p>
      </div>
      <p className="mt-1 text-sm text-muted">
        {next ? fmt(t.next, { title: t.items[next.id].title, progress: progressLabel(next) }) : t.allDone}
      </p>

      <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {achievements.list.map((a) => {
          const Icon = ICONS[a.id];
          const item = t.items[a.id];
          return (
            <li
              key={a.id}
              className={clsx("flex gap-3 rounded-2xl border p-4", a.earned ? "border-amber/40 bg-amber-soft" : "border-line")}
            >
              <span
                className={clsx(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  a.earned ? "bg-amber-deep text-white" : "bg-sand text-muted",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className={clsx("font-semibold", !a.earned && "text-muted")}>{item.title}</p>
                <p className="text-xs text-muted">{item.desc}</p>
                {a.earned ? (
                  <p className="mt-2 text-xs font-bold text-amber-deep">{t.earned}</p>
                ) : (
                  <div className="mt-2">
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-sand"
                      role="progressbar"
                      aria-label={item.title}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(a.ratio * 100)}
                    >
                      <div className="h-full rounded-full bg-amber-deep" style={{ width: `${a.ratio * 100}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted">{progressLabel(a)}</p>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

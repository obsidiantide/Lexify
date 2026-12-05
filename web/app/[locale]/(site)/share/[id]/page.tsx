import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { BandRing } from "@/components/charts/BandRing";
import { SkillIcon } from "@/components/SkillIcon";
import { formatBand, skillColor } from "@/lib/band";
import { isLocale } from "@/lib/i18n/config";
import { fmt, formatDate } from "@/lib/i18n/format";
import { getMessages } from "@/lib/i18n/messages";
import { loadShare } from "./data";

/** Read on every request: a link the student stops sharing must disappear at once. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[locale]/share/[id]">): Promise<Metadata> {
  const { locale, id } = await params;
  const card = isLocale(locale) ? await loadShare(id) : null;
  if (!isLocale(locale) || !card) return { robots: { index: false } };
  const m = await getMessages(locale);
  const skill = m.common.skills[card.section];
  const title = fmt(m.share.pageTitle, { skill, band: formatBand(card.band) });
  const description = fmt(m.share.pageText, { skill });
  // Personal results are for the people a link is sent to, not for search engines.
  return { title, description, robots: { index: false, follow: false }, openGraph: { title, description }, twitter: { card: "summary_large_image", title, description } };
}

/** Public page behind a share link: the card snapshot and an invitation to take the diagnostic. */
export default async function SharePage({ params }: PageProps<"/[locale]/share/[id]">) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const card = await loadShare(id);
  if (!card) notFound();
  const m = await getMessages(locale);
  const c = skillColor[card.section];
  const skill = m.common.skills[card.section];

  return (
    <div className="container-page max-w-2xl py-12 sm:py-16">
      <div className="card flex flex-col items-center gap-5 p-8 text-center">
        <p className="flex items-center gap-2 text-sm font-bold" style={{ color: c.fg }}>
          <SkillIcon skill={card.section} className="h-4 w-4" /> {skill} · {m.share.kinds[card.kind]}
        </p>
        <BandRing band={card.band} color={c.fg} label={m.common.band} size={160} />
        <h1 className="font-display text-3xl font-semibold tracking-tight">{fmt(m.share.pageTitle, { skill, band: formatBand(card.band) })}</h1>
        {card.title && <p className="font-semibold">{card.title}</p>}
        <p className="text-sm text-muted">{fmt(m.share.taken, { date: formatDate(locale, card.takenAt) })}</p>
      </div>
      <div className="mt-8 text-center">
        <h2 className="font-display text-2xl font-semibold">{m.share.ctaTitle}</h2>
        <p className="mt-2 text-muted">{m.share.ctaText}</p>
        <Link href={`/${locale}/welcome/diagnostic`} className="btn-primary mt-5 inline-flex items-center gap-2">
          {m.share.cta} <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

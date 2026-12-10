import { ImageResponse } from "next/og";
import { formatBand } from "@/lib/band";
import { defaultLocale, isLocale } from "@/lib/i18n/config";
import { fmt, formatDate } from "@/lib/i18n/format";
import { getMessages } from "@/lib/i18n/messages";
import type { Skill } from "@/lib/types";
import { ogFonts } from "@/server/og-fonts";
import { loadShare } from "./data";

export const alt = "Lexify IELTS result";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

/** The same colours as --color-{skill} in globals.css; the image renderer has no CSS variables. */
const skillHex: Record<Skill, string> = { reading: "#2f7d6d", listening: "#6b5bd6", writing: "#d0603a", speaking: "#2e7fc1" };

/** The card social networks show for a share link: skill, band, test and date on the brand background. */
export default async function ShareImage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: raw, id } = await params;
  const locale = isLocale(raw) ? raw : defaultLocale;
  const [m, card] = await Promise.all([getMessages(locale), loadShare(id)]);
  const color = card ? skillHex[card.section] : "#f2a33a";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#0f1b3d", color: "#fff", fontFamily: "Manrope" }}>
        <span style={{ fontSize: 40, fontWeight: 700 }}>Lexify</span>
        {card ? (
          <div style={{ display: "flex", alignItems: "center", gap: 56 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 260, height: 260, borderRadius: 999, border: `18px solid ${color}`, fontSize: 104, fontWeight: 700 }}>
              {formatBand(card.band)}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 680 }}>
              <span style={{ fontSize: 30, fontWeight: 700, color, letterSpacing: 2 }}>{`IELTS ${m.common.skills[card.section].toUpperCase()} · ${m.share.kinds[card.kind].toUpperCase()}`}</span>
              {/* The ring already shows the band, so the headline names the test. */}
              <span style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.1 }}>{card.title ?? `IELTS ${m.common.skills[card.section]}`}</span>
              <span style={{ fontSize: 26, fontWeight: 500, opacity: 0.6 }}>{fmt(m.share.taken, { date: formatDate(locale, card.takenAt) })}</span>
            </div>
          </div>
        ) : (
          <span style={{ fontSize: 72, fontWeight: 700 }}>{m.meta.ogTagline}</span>
        )}
        <span style={{ fontSize: 28, fontWeight: 500, opacity: 0.75 }}>{m.share.ctaTitle} {m.share.cta} →</span>
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}

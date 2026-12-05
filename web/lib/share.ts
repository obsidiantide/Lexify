import { SKILLS, type Skill } from "@/lib/types";

/**
 * Share cards: a student can publish one scored test result at a public,
 * unguessable link that shows a small card (skill, band, test, date) and an
 * Open Graph image for social networks. The card is a snapshot copied out of
 * the attempt, so answers, essays, feedback and the student's identity never
 * reach the public page.
 */

/** shares/{id}: written and read by the server only. */
export type ShareCard = {
  section: Skill;
  kind: "diagnostic" | "practice";
  /** Half-band score, 0–9. */
  band: number;
  /** Practice test title; diagnostic attempts have none. */
  title?: string;
  /** When the test was submitted, epoch milliseconds. */
  takenAt: number;
};

/** The attempt fields a card is built from (the Firestore timestamp is converted by the caller). */
export type ShareSource = {
  section: string;
  kind: string;
  status: string;
  band?: number;
  submittedAtMs?: number;
};

/**
 * Builds the public snapshot of an attempt, or explains why it cannot be shared.
 * Only finished, scored attempts qualify: no in-progress, scoring or voided tests.
 */
export function shareCardFrom(a: ShareSource, title?: string): { card: ShareCard } | { error: "not_scored" } {
  const band = a.band;
  if (a.status !== "submitted" || typeof band !== "number" || !Number.isFinite(band) || band < 0 || band > 9) return { error: "not_scored" };
  if (!(SKILLS as readonly string[]).includes(a.section) || (a.kind !== "diagnostic" && a.kind !== "practice")) return { error: "not_scored" };
  const card: ShareCard = { section: a.section as Skill, kind: a.kind, band: Math.round(band * 2) / 2, takenAt: a.submittedAtMs ?? Date.now() };
  const t = a.kind === "practice" ? title?.trim().slice(0, 120) : undefined;
  if (t) card.title = t;
  return { card };
}

/** 16 base64url characters = 96 random bits: links cannot be guessed or enumerated. */
const ID_LENGTH = 16;
const ID_RE = /^[A-Za-z0-9_-]{16}$/;

export function newShareId(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  const bytes = random(new Uint8Array((ID_LENGTH * 3) / 4));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_");
}

/** Rejects malformed ids before any database read. */
export function isShareId(value: string): boolean {
  return ID_RE.test(value);
}

export function sharePath(locale: string, id: string): string {
  return `/${locale}/share/${id}`;
}

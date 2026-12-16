/**
 * The pure rules behind checkout and refunds: promo code checks, discounts,
 * access dates and the refund window. Nothing here reads Firestore or the
 * clock, so every rule can be unit-tested with plain numbers
 * (tests/payment-rules.test.ts); service.ts applies them inside transactions.
 */
import type { PromoCode } from "./types";

export const DAY = 86_400_000;
export const REFUND_DAYS = 7;
/** How long an admin's refund approval holds the order before another attempt may take over. */
export const REFUND_LOCK_MS = 5 * 60_000;

export type PromoProblem = "promo_invalid" | "promo_expired" | "promo_used_up" | "promo_not_applicable" | "promo_already_used";

/**
 * Why this code can't be used, or null if it can. Checked in this order, so
 * the user sees the most basic problem first (a typo before "already used").
 */
export function promoProblem(
  p: Pick<PromoCode, "active" | "maxUses" | "uses" | "courseIds"> | undefined,
  ctx: { courseId: string; alreadyUsed: boolean; now: number; expiresAt: number | null },
): PromoProblem | null {
  if (!p || !p.active) return "promo_invalid";
  if (ctx.expiresAt != null && ctx.expiresAt < ctx.now) return "promo_expired";
  if (p.maxUses != null && (p.uses ?? 0) >= p.maxUses) return "promo_used_up";
  if (p.courseIds?.length && !p.courseIds.includes(ctx.courseId)) return "promo_not_applicable";
  if (ctx.alreadyUsed) return "promo_already_used";
  return null;
}

/**
 * Discount in AZN, rounded to whole qəpik. A percentage wins over a fixed
 * amount, a percentage is clamped to 0–100, and the discount never exceeds
 * the list price or goes below zero, so the price stays between 0 and the list price.
 */
export function promoDiscountAmount(p: Pick<PromoCode, "percentOff" | "amountOff">, listPrice: number): number {
  const raw = p.percentOff ? (listPrice * Math.min(100, Math.max(0, p.percentOff))) / 100 : (p.amountOff ?? 0);
  return Math.max(0, Math.min(listPrice, Math.round(raw * 100) / 100));
}

/** Price after the discount, rounded to qəpik. */
export function priceAfterDiscount(listPrice: number, discount: number): number {
  return Math.max(0, Math.round((listPrice - discount) * 100) / 100);
}

/**
 * New end of access after buying `days`. Days are added to the current end
 * when access is still running, otherwise they start now, so renewing early
 * never loses days and renewing late never back-dates them.
 */
export function extendedUntil(currentUntil: number | null, days: number, now: number): number {
  return Math.max(now, currentUntil ?? 0) + days * DAY;
}

/** True when buying `days` would push access further than `maxAheadDays` from now. */
export function exceedsAheadLimit(currentUntil: number | null, days: number, now: number, maxAheadDays: number): boolean {
  return extendedUntil(currentUntil, days, now) > now + maxAheadDays * DAY;
}

/** End of access after refunding an order of `days`: the bought days are taken back, but never into the past. */
export function untilAfterRefund(currentUntil: number, days: number, now: number): number {
  return Math.max(now, currentUntil - days * DAY);
}

/** A user may ask for a refund of a paid, non-free order within REFUND_DAYS of paying. */
export function isRefundable(order: { status: string; amount: number; paidAt: number | null }, now: number): boolean {
  return order.status === "paid" && order.amount > 0 && order.paidAt != null && now - order.paidAt <= REFUND_DAYS * DAY;
}

/** An approval in progress holds the order until the lock is older than REFUND_LOCK_MS. */
export function refundLockHeld(lockedAt: number | null, now: number): boolean {
  return lockedAt != null && now - lockedAt < REFUND_LOCK_MS;
}

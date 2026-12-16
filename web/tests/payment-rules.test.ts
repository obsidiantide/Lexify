import { describe, expect, it } from "vitest";
import { CUSTOM_MAX_DAYS, CUSTOM_MIN_DAYS, PLANS, customPrice, formatAzn, perDayPrice } from "@/lib/pricing";
import {
  DAY,
  REFUND_DAYS,
  REFUND_LOCK_MS,
  exceedsAheadLimit,
  extendedUntil,
  isRefundable,
  priceAfterDiscount,
  promoDiscountAmount,
  promoProblem,
  refundLockHeld,
  untilAfterRefund,
} from "@/server/payments/rules";

const NOW = Date.UTC(2026, 11, 8, 12);

describe("plan prices", () => {
  it("prices a custom period of a plan's length exactly like the plan", () => {
    for (const plan of Object.values(PLANS)) expect(customPrice(plan.days)).toBe(plan.price);
  });

  it("never charges less for more days, and never more per day", () => {
    for (let d = CUSTOM_MIN_DAYS + 1; d <= CUSTOM_MAX_DAYS; d++) {
      expect(customPrice(d)).toBeGreaterThanOrEqual(customPrice(d - 1));
      expect(perDayPrice(d)).toBeLessThanOrEqual(perDayPrice(d - 1));
    }
  });

  it("clamps the per-day price outside the custom range", () => {
    expect(perDayPrice(1)).toBe(perDayPrice(CUSTOM_MIN_DAYS));
    expect(perDayPrice(1000)).toBe(perDayPrice(CUSTOM_MAX_DAYS));
    expect(customPrice(CUSTOM_MAX_DAYS)).toBe(146); // 365 × 0.40
  });

  it("formats whole and fractional amounts", () => {
    expect(formatAzn(24)).toBe("24 AZN");
    expect(formatAzn(19.2)).toBe("19.20 AZN");
  });
});

describe("promo codes", () => {
  const code = { active: true, maxUses: null, uses: 0, courseIds: [] as string[] };
  const ctx = { courseId: "ielts", alreadyUsed: false, now: NOW, expiresAt: null };

  it("accepts a valid code", () => {
    expect(promoProblem(code, ctx)).toBeNull();
    expect(promoProblem({ ...code, courseIds: ["ielts"], maxUses: 5, uses: 4 }, { ...ctx, expiresAt: NOW + 1 })).toBeNull();
  });

  it("names the first problem it finds", () => {
    expect(promoProblem(undefined, ctx)).toBe("promo_invalid");
    expect(promoProblem({ ...code, active: false }, { ...ctx, alreadyUsed: true })).toBe("promo_invalid");
    expect(promoProblem(code, { ...ctx, expiresAt: NOW - 1 })).toBe("promo_expired");
    expect(promoProblem({ ...code, maxUses: 3, uses: 3 }, ctx)).toBe("promo_used_up");
    expect(promoProblem({ ...code, courseIds: ["general"] }, ctx)).toBe("promo_not_applicable");
    expect(promoProblem(code, { ...ctx, alreadyUsed: true })).toBe("promo_already_used");
  });

  it("computes percentage and fixed discounts in qəpik", () => {
    expect(promoDiscountAmount({ percentOff: 20, amountOff: null }, 24)).toBe(4.8);
    expect(promoDiscountAmount({ percentOff: 33, amountOff: null }, 9)).toBe(2.97);
    expect(promoDiscountAmount({ percentOff: null, amountOff: 5 }, 24)).toBe(5);
    expect(priceAfterDiscount(24, 4.8)).toBe(19.2);
  });

  it("keeps the price between zero and the list price", () => {
    expect(promoDiscountAmount({ percentOff: 150, amountOff: null }, 24)).toBe(24);
    expect(promoDiscountAmount({ percentOff: null, amountOff: 100 }, 24)).toBe(24);
    expect(promoDiscountAmount({ percentOff: null, amountOff: -5 }, 24)).toBe(0);
    expect(promoDiscountAmount({ percentOff: null, amountOff: null }, 24)).toBe(0);
    expect(priceAfterDiscount(24, 24)).toBe(0);
  });
});

describe("access dates", () => {
  it("adds days to running access and starts expired access from now", () => {
    expect(extendedUntil(null, 30, NOW)).toBe(NOW + 30 * DAY);
    expect(extendedUntil(NOW + 10 * DAY, 30, NOW)).toBe(NOW + 40 * DAY);
    expect(extendedUntil(NOW - 10 * DAY, 30, NOW)).toBe(NOW + 30 * DAY);
  });

  it("refuses to sell access too far ahead", () => {
    expect(exceedsAheadLimit(null, 365, NOW, 400)).toBe(false);
    expect(exceedsAheadLimit(NOW + 300 * DAY, 90, NOW, 400)).toBe(false);
    expect(exceedsAheadLimit(NOW + 311 * DAY, 90, NOW, 400)).toBe(true);
  });

  it("takes refunded days back, but not into the past", () => {
    expect(untilAfterRefund(NOW + 40 * DAY, 30, NOW)).toBe(NOW + 10 * DAY);
    expect(untilAfterRefund(NOW + 20 * DAY, 30, NOW)).toBe(NOW);
  });
});

describe("refunds", () => {
  const paid = { status: "paid", amount: 24, paidAt: NOW };

  it("allows a refund request within the refund window only", () => {
    expect(isRefundable(paid, NOW + REFUND_DAYS * DAY)).toBe(true);
    expect(isRefundable(paid, NOW + REFUND_DAYS * DAY + 1)).toBe(false);
  });

  it("does not refund free, unpaid or already handled orders", () => {
    expect(isRefundable({ ...paid, amount: 0 }, NOW)).toBe(false);
    expect(isRefundable({ ...paid, paidAt: null }, NOW)).toBe(false);
    expect(isRefundable({ ...paid, status: "refund_requested" }, NOW)).toBe(false);
  });

  it("holds an approval lock for a few minutes only", () => {
    expect(refundLockHeld(null, NOW)).toBe(false);
    expect(refundLockHeld(NOW - 1000, NOW)).toBe(true);
    expect(refundLockHeld(NOW - REFUND_LOCK_MS, NOW)).toBe(false);
  });
});

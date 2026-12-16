/**
 * Refund approval against the Firestore emulator (`npm run emulators`, then
 * `npm run test:rules`). The payment provider is a fake that counts refunds.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const refund = vi.fn<(orderId: string) => Promise<void>>();
vi.mock("@/server/payments/providers", () => ({
  providerById: (id: string) => (id === "fake" ? { id, refund } : null),
  activeProvider: () => null,
}));

process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ??= "demo-lexify";

const { Timestamp } = await import("firebase-admin/firestore");
const { db } = await import("@/server/firebase-admin");
const { approveRefund, rejectRefund } = await import("@/server/payments/service");
const { DAY } = await import("@/server/payments/rules");

const COURSE = "ielts-refund-test";
let n = 0;

async function paidOrder(opts: { amount?: number; days?: number; accessDays?: number } = {}) {
  const uid = `refund-user-${Date.now()}-${++n}`;
  const days = opts.days ?? 30;
  const orderRef = db().collection("orders").doc();
  const until = Date.now() + (opts.accessDays ?? 40) * DAY;
  await db().doc(`users/${uid}/private/state`).set({ role: "student", access: { [COURSE]: { until: Timestamp.fromMillis(until), orderId: orderRef.id } } });
  await orderRef.set({
    uid,
    email: null,
    courseId: COURSE,
    plan: "month",
    days,
    currency: "AZN",
    listPrice: 24,
    discount: 0,
    amount: opts.amount ?? 24,
    promoCode: null,
    provider: "fake",
    providerRef: "fake-1",
    status: "refund_requested",
    locale: "en",
    createdAt: Timestamp.now(),
    paidAt: Timestamp.now(),
  });
  return { uid, orderId: orderRef.id, until };
}

async function read(uid: string, orderId: string) {
  const [order, state] = await Promise.all([db().collection("orders").doc(orderId).get(), db().doc(`users/${uid}/private/state`).get()]);
  return { order: order.data()!, until: (state.data()!.access[COURSE].until as FirebaseFirestore.Timestamp).toMillis() };
}

beforeEach(() => {
  refund.mockReset();
  refund.mockResolvedValue(undefined);
});

afterAll(async () => {
  const { getApps, deleteApp } = await import("firebase-admin/app");
  await Promise.all(getApps().map((a) => deleteApp(a)));
});

describe("approveRefund", () => {
  it("refunds through the provider and takes the bought days back", async () => {
    const { uid, orderId, until } = await paidOrder();
    await approveRefund(orderId, "ok");
    const r = await read(uid, orderId);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(r.order.status).toBe("refunded");
    expect(r.order.refundLockedAt).toBeUndefined();
    expect(r.until).toBe(until - 30 * DAY);
  });

  it("sends the money back once when two approvals race", async () => {
    const { uid, orderId, until } = await paidOrder();
    let release!: () => void;
    refund.mockImplementationOnce(() => new Promise<void>((res) => (release = res)));

    const first = approveRefund(orderId, "first");
    await vi.waitFor(() => expect(refund).toHaveBeenCalledTimes(1));
    await expect(approveRefund(orderId, "second")).rejects.toMatchObject({ code: "refund_in_progress" });
    await expect(rejectRefund(orderId, "no")).rejects.toMatchObject({ code: "refund_in_progress" });
    release();
    await first;

    await expect(approveRefund(orderId, "third")).rejects.toMatchObject({ code: "refund_not_allowed" });
    const r = await read(uid, orderId);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(r.order.status).toBe("refunded");
    expect(r.until).toBe(until - 30 * DAY);
  });

  it("leaves the order as it was when the provider refuses, so it can be retried", async () => {
    const { uid, orderId, until } = await paidOrder();
    refund.mockRejectedValueOnce(new Error("provider down"));
    await expect(approveRefund(orderId, "try")).rejects.toThrow("provider down");

    let r = await read(uid, orderId);
    expect(r.order.status).toBe("refund_requested");
    expect(r.order.refundLockedAt).toBeUndefined();
    expect(r.until).toBe(until);

    await approveRefund(orderId, "retry");
    r = await read(uid, orderId);
    expect(refund).toHaveBeenCalledTimes(2);
    expect(r.order.status).toBe("refunded");
  });

  it("lets a stale lock from a crashed approval be taken over", async () => {
    const { orderId } = await paidOrder();
    await db().collection("orders").doc(orderId).update({ refundLockedAt: Timestamp.fromMillis(Date.now() - 10 * 60_000) });
    await approveRefund(orderId, "after crash");
    expect(refund).toHaveBeenCalledTimes(1);
  });

  it("closes a free order without calling the provider", async () => {
    const { uid, orderId } = await paidOrder({ amount: 0, days: 30, accessDays: 10 });
    await approveRefund(orderId, "free");
    const r = await read(uid, orderId);
    expect(refund).not.toHaveBeenCalled();
    expect(r.order.status).toBe("refunded");
    expect(r.until).toBeGreaterThanOrEqual(Date.now() - 60_000); // never moved into the past
    expect(r.until).toBeLessThanOrEqual(Date.now());
  });
});

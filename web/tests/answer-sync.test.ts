import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import {
  clearAllDrafts,
  clearDraft,
  CLOCK_PREFIX,
  DRAFT_PREFIX,
  draftKey,
  draftToRestore,
  isNetworkError,
  isTransient,
  loadDraft,
  markDraftSynced,
  readDraft,
  rememberClockOffset,
  retryDelay,
  sameValues,
  saveDraft,
  sendWithRetry,
  waitOrOnline,
  withDraft,
  type DraftStorage,
} from "@/lib/answer-sync";

/** In-memory Web Storage, insertion-ordered like the real one. */
class MemoryStorage implements DraftStorage {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

describe("local drafts", () => {
  it("round-trips the answers of one attempt", () => {
    const s = new MemoryStorage();
    saveDraft(s, "a1", "answers", { q1: "B", q2: "" }, 1000);
    expect(loadDraft(s, "a1", "answers")).toEqual({ q1: "B", q2: "" });
    expect(JSON.parse(s.getItem(draftKey("a1"))!)).toMatchObject({ v: 1, field: "answers", at: 1000 });
    expect(loadDraft(s, "a2", "answers")).toBeNull();
  });

  it("ignores a draft for the other field, a newer format or broken JSON", () => {
    const s = new MemoryStorage();
    saveDraft(s, "a1", "texts", { task2: "Essay" });
    expect(loadDraft(s, "a1", "answers")).toBeNull();
    s.setItem(draftKey("a2"), JSON.stringify({ v: 2, field: "answers", values: {} }));
    expect(loadDraft(s, "a2", "answers")).toBeNull();
    s.setItem(draftKey("a3"), "{not json");
    expect(loadDraft(s, "a3", "answers")).toBeNull();
    s.setItem(draftKey("a4"), JSON.stringify({ v: 1, field: "answers", values: { q1: 5 } }));
    expect(loadDraft(s, "a4", "answers")).toBeNull();
  });

  it("works without storage and survives a full quota", () => {
    expect(() => saveDraft(undefined, "a1", "answers", { q1: "A" })).not.toThrow();
    expect(loadDraft(undefined, "a1", "answers")).toBeNull();
    const full = new MemoryStorage();
    full.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(() => saveDraft(full, "a1", "answers", { q1: "A" })).not.toThrow();
  });

  it("marks the draft synced after a save only if nothing newer was typed meanwhile", () => {
    const s = new MemoryStorage();
    saveDraft(s, "a1", "answers", { q1: "A", q2: "C" }, 1000);
    markDraftSynced(s, "a1", "answers", { q1: "A" });
    expect(loadDraft(s, "a1", "answers")).toEqual({ q1: "A", q2: "C" });
    markDraftSynced(s, "a1", "answers", { q2: "C", q1: "A" });
    // The server has it now, but the values stay for an offline reload, with the time of the change.
    expect(loadDraft(s, "a1", "answers")).toBeNull();
    expect(readDraft(s, "a1", "answers")).toEqual({ values: { q1: "A", q2: "C" }, at: 1000, synced: true });
    // The next change is unsynced again.
    saveDraft(s, "a1", "answers", { q1: "B", q2: "C" }, 2000);
    expect(readDraft(s, "a1", "answers")).toMatchObject({ at: 2000, synced: false });
  });

  it("reads drafts saved before the synced flag existed as unsynced", () => {
    const s = new MemoryStorage();
    s.setItem(draftKey("a1"), JSON.stringify({ v: 1, field: "answers", values: { q1: "A" }, at: 5 }));
    expect(readDraft(s, "a1", "answers")).toEqual({ values: { q1: "A" }, at: 5, synced: false });
    expect(loadDraft(s, "a1", "answers")).toEqual({ q1: "A" });
  });

  it("clears one attempt, or every draft on sign-out without touching other keys", () => {
    const s = new MemoryStorage();
    saveDraft(s, "a1", "answers", { q1: "A" });
    saveDraft(s, "a2", "texts", { task1: "x" });
    saveDraft(s, "a3", "answers", { q1: "B" });
    rememberClockOffset(s, "a1", 0);
    rememberClockOffset(s, "a2", 0);
    s.setItem("lx-audio-a1-p1", "ended");
    clearDraft(s, "a1");
    expect(loadDraft(s, "a1", "answers")).toBeNull();
    expect(s.getItem(CLOCK_PREFIX + "a1")).toBeNull();
    clearAllDrafts(s);
    expect([...s.map.keys()]).toEqual(["lx-audio-a1-p1"]);
    expect([...s.map.keys()].some((k) => k.startsWith(DRAFT_PREFIX) || k.startsWith(CLOCK_PREFIX))).toBe(false);
    expect(() => clearAllDrafts(undefined)).not.toThrow();
  });

  it("puts the unsynced draft on top of the server answers", () => {
    expect(withDraft({ q1: "A", q2: "B" }, { q2: "D", q3: "" })).toEqual({ q1: "A", q2: "D", q3: "" });
    const saved = { q1: "A" };
    expect(withDraft(saved, null)).toBe(saved);
  });

  it("restores an unsynced draft over any page", () => {
    const draft = { values: { q1: "A" }, at: 1000, synced: false };
    expect(draftToRestore(draft, 5000, 0)).toEqual({ q1: "A" });
    expect(draftToRestore(null, 5000, 0)).toBeNull();
  });

  it("restores a synced draft only over a page older than the draft", () => {
    // Page saved for offline use at server time 10 000; answers synced at device time 20 000.
    const draft = { values: { q1: "A", q2: "B" }, at: 20_000, synced: true };
    expect(draftToRestore(draft, 10_000, 0)).toEqual({ q1: "A", q2: "B" });
    // A page rendered after that change already has it (and maybe newer answers from another device).
    expect(draftToRestore(draft, 25_000, 0)).toBeNull();
    // Times are compared in server time: the device clock is 10 s behind the server.
    expect(draftToRestore(draft, 25_000, 10_000)).toEqual({ q1: "A", q2: "B" });
  });

  it("compares answer sets regardless of key order", () => {
    expect(sameValues({ a: "1", b: "2" }, { b: "2", a: "1" })).toBe(true);
    expect(sameValues({ a: "1" }, { a: "1", b: "" })).toBe(false);
    expect(sameValues({ a: "1" }, { a: "2" })).toBe(false);
  });
});

describe("timer clock offset", () => {
  it("keeps the largest offset seen, since an offline copy of the page can only make it smaller", () => {
    const s = new MemoryStorage();
    // Fresh page: the device clock is 3 s behind the server.
    expect(rememberClockOffset(s, "a1", 3000)).toBe(3000);
    // Offline copy rendered 10 min ago: measured offset is 10 min too small.
    expect(rememberClockOffset(s, "a1", 3000 - 600_000)).toBe(3000);
    // A later fresh page with a slightly larger measurement wins.
    expect(rememberClockOffset(s, "a1", 3200)).toBe(3200);
    // Each attempt has its own offset.
    expect(rememberClockOffset(s, "a2", -500)).toBe(-500);
  });

  it("works without storage or with a broken entry", () => {
    expect(rememberClockOffset(undefined, "a1", 42)).toBe(42);
    const s = new MemoryStorage();
    s.setItem(CLOCK_PREFIX + "a1", "garbage");
    expect(rememberClockOffset(s, "a1", 7)).toBe(7);
    const full = new MemoryStorage();
    full.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(rememberClockOffset(full, "a1", 9)).toBe(9);
  });
});

describe("retry policy", () => {
  it("doubles the wait from 2 s and caps it at 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map((n) => retryDelay(n))).toEqual([0, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    expect(retryDelay(3, 100, 1000)).toBe(400);
  });

  it("retries network failures and brief server trouble, not client errors", () => {
    const offline = new TypeError("Failed to fetch");
    expect(isNetworkError(offline)).toBe(true);
    expect(isTransient(offline)).toBe(true);
    expect(isNetworkError(new ApiError(503, "generic"))).toBe(false);
    expect(isTransient(new ApiError(503, "generic"))).toBe(true);
    expect(isTransient(new ApiError(429, "rate_limited"))).toBe(true);
    expect(isTransient(new ApiError(409, "time_over"))).toBe(false);
    expect(isTransient(new ApiError(401, "unauthorized"))).toBe(false);
  });
});

describe("sendWithRetry", () => {
  const noWait = () => Promise.resolve();

  it("returns the first success and reports each retry with its backoff", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue({ band: 6.5 });
    const waits: number[] = [];
    const retries: number[] = [];
    const result = await sendWithRetry(send, { wait: async (ms) => void waits.push(ms), onRetry: (n) => retries.push(n) });
    expect(result).toEqual({ band: 6.5 });
    expect(send).toHaveBeenCalledTimes(3);
    expect(retries).toEqual([1, 2]);
    expect(waits).toEqual([2000, 4000]);
  });

  it("does not repeat a request the server answered with an error", async () => {
    const err = new ApiError(502, "ai_unavailable");
    const send = vi.fn().mockRejectedValue(err);
    await expect(sendWithRetry(send, { wait: noWait })).rejects.toBe(err);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("gives up after maxAttempts and throws the last error", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("offline"));
    await expect(sendWithRetry(send, { wait: noWait, maxAttempts: 3 })).rejects.toThrow("offline");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("can use another retry rule", async () => {
    const send = vi.fn().mockRejectedValueOnce(new ApiError(503, "generic")).mockResolvedValue("ok");
    await expect(sendWithRetry(send, { wait: noWait, retryable: isTransient })).resolves.toBe("ok");
  });
});

describe("waitOrOnline", () => {
  it("resolves when the timer ends", async () => {
    vi.useFakeTimers();
    try {
      const target = new EventTarget();
      let done = false;
      const p = waitOrOnline(5000, target).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(4999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await p;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves early when the connection returns and stops listening", async () => {
    vi.useFakeTimers();
    try {
      const target = new EventTarget();
      const remove = vi.spyOn(target, "removeEventListener");
      const p = waitOrOnline(30_000, target);
      target.dispatchEvent(new Event("online"));
      await p;
      expect(remove).toHaveBeenCalledWith("online", expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Keeps test answers safe when the connection drops during a timed test.
 *
 * Every change is first written to a local draft (localStorage), then
 * autosaved to the server. The draft is removed once the server has the same
 * answers, so a draft that is still there always holds changes the server has
 * not seen: when the test page opens again, the draft wins over the server
 * copy. Failed saves are retried with exponential backoff and right away when
 * the browser reports that it is back online.
 *
 * Everything here is plain functions over a Storage-like object, so the rules
 * are unit-tested without a browser (tests/answer-sync.test.ts).
 */

import { ApiError } from "./api-client";

/** Objective tests (Reading, Listening) save `answers`, Writing saves `texts`. */
export type DraftField = "answers" | "texts";
export type Values = Record<string, string>;

/** The part of the Web Storage API the drafts need. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export const DRAFT_PREFIX = "lx-draft-";

type StoredDraft = { v: 1; field: DraftField; values: Values; at: number };

export function draftKey(attemptId: string): string {
  return DRAFT_PREFIX + attemptId;
}

/**
 * localStorage when it can be used. Safari in private mode and blocked
 * cookies make it throw; the test then simply runs without local drafts.
 */
export function browserStorage(): DraftStorage | undefined {
  try {
    const s = globalThis.localStorage;
    if (!s) return undefined;
    s.getItem(DRAFT_PREFIX);
    return s;
  } catch {
    return undefined;
  }
}

function isValues(x: unknown): x is Values {
  return !!x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every((v) => typeof v === "string");
}

/** Writes the current answers. A full storage quota is ignored: the server autosave still runs. */
export function saveDraft(storage: DraftStorage | undefined, attemptId: string, field: DraftField, values: Values, now = Date.now()): void {
  if (!storage) return;
  const draft: StoredDraft = { v: 1, field, values, at: now };
  try {
    storage.setItem(draftKey(attemptId), JSON.stringify(draft));
  } catch {
    // QuotaExceededError: nothing else to do.
  }
}

/** The unsynced answers for this attempt, or null if there are none or the entry is unreadable. */
export function loadDraft(storage: DraftStorage | undefined, attemptId: string, field: DraftField): Values | null {
  const raw = storage?.getItem(draftKey(attemptId));
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<StoredDraft>;
    if (d.v !== 1 || d.field !== field || !isValues(d.values)) return null;
    return d.values;
  } catch {
    return null;
  }
}

export function clearDraft(storage: DraftStorage | undefined, attemptId: string): void {
  storage?.removeItem(draftKey(attemptId));
}

/**
 * Removes the draft only if it still holds exactly `synced`. If the student
 * typed more while the save was in flight, the newer draft stays.
 */
export function clearDraftIfSynced(storage: DraftStorage | undefined, attemptId: string, field: DraftField, synced: Values): void {
  const current = loadDraft(storage, attemptId, field);
  if (current && sameValues(current, synced)) clearDraft(storage, attemptId);
}

/** Removes every draft on this device. Called on sign-out, like the offline lessons. */
export function clearAllDrafts(storage: DraftStorage | undefined = browserStorage()): void {
  if (!storage) return;
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(DRAFT_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => storage.removeItem(k));
}

/** Server answers with the local draft on top: the draft only exists if it is newer. */
export function withDraft(saved: Values, draft: Values | null): Values {
  return draft ? { ...saved, ...draft } : saved;
}

export function sameValues(a: Values, b: Values): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
}

/**
 * Wait before retry number `failures` (1, 2, 3, ...): 2 s, 4 s, 8 s, 16 s,
 * then 30 s at most. Doubling keeps a dead connection from being hammered;
 * the cap keeps the gap short enough for a timed test.
 */
export function retryDelay(failures: number, baseMs = 2000, maxMs = 30_000): number {
  if (failures < 1) return 0;
  return Math.min(maxMs, baseMs * 2 ** (failures - 1));
}

/** The request never got an answer: offline, DNS, connection reset. */
export function isNetworkError(err: unknown): boolean {
  return !(err instanceof ApiError);
}

/**
 * Worth retrying an autosave: no answer, or the server was briefly unable to
 * answer (5xx, 429). A 4xx such as "time_over" will not change on retry.
 */
export function isTransient(err: unknown): boolean {
  if (isNetworkError(err)) return true;
  const { status } = err as ApiError;
  return status >= 500 || status === 429;
}

/**
 * Sends `send` until it succeeds, a non-retryable error comes back or
 * `maxAttempts` is reached. Between tries it calls `wait`, which in the
 * browser also ends early when the connection returns (see waitOrOnline).
 * Used for the final submit, which is safe to repeat: the server returns the
 * existing result for an attempt that is already submitted.
 */
export async function sendWithRetry<T>(
  send: () => Promise<T>,
  opts: {
    retryable?: (err: unknown) => boolean;
    wait?: (ms: number) => Promise<void>;
    onRetry?: (failures: number) => void;
    maxAttempts?: number;
  } = {},
): Promise<T> {
  const { retryable = isNetworkError, wait = waitOrOnline, onRetry, maxAttempts = 8 } = opts;
  for (let failures = 0; ; ) {
    try {
      return await send();
    } catch (err) {
      failures++;
      if (!retryable(err) || failures >= maxAttempts) throw err;
      onRetry?.(failures);
      await wait(retryDelay(failures));
    }
  }
}

/** Resolves after `ms`, or as soon as the browser fires "online". */
export function waitOrOnline(ms: number, target: Pick<EventTarget, "addEventListener" | "removeEventListener"> | undefined = globalThis.window): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      target?.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    target?.addEventListener("online", done);
  });
}

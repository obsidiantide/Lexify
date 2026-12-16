"use client";

import { useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/api-client";
import {
  browserStorage,
  draftToRestore,
  isTransient,
  markDraftSynced,
  readDraft,
  rememberClockOffset,
  retryDelay,
  saveDraft,
  withDraft,
  type DraftField,
  type Values,
} from "@/lib/answer-sync";
import type { SaveState } from "./TestShell";

/** Pause after the last keystroke before saving to the server. */
const DEBOUNCE_MS = 1200;

/**
 * Saves `values` to the server a moment after they stop changing.
 *
 * Each change is also kept in a local draft, marked as synced once the server
 * confirms it, a failed save is retried with backoff (2 s, 4 s, ... 30 s) and immediately
 * when the browser comes back online. See lib/answer-sync.ts.
 */
export function useAutosave(attemptId: string, field: DraftField, values: Values, enabled: boolean) {
  const [state, setState] = useState<SaveState>("idle");
  const [failures, setFailures] = useState(0);
  const [wake, setWake] = useState(0);
  const json = JSON.stringify(values);
  const last = useRef(json);

  // Local copy of every change the server has not confirmed yet.
  useEffect(() => {
    if (json !== last.current) saveDraft(browserStorage(), attemptId, field, JSON.parse(json));
  }, [attemptId, field, json]);

  useEffect(() => {
    const onOnline = () => {
      setFailures(0);
      setWake((n) => n + 1);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    if (!enabled || json === last.current) return;
    const id = setTimeout(
      async () => {
        setState("saving");
        try {
          const synced = JSON.parse(json) as Values;
          await postJson("/api/attempts/save", { attemptId, [field]: synced });
          last.current = json;
          markDraftSynced(browserStorage(), attemptId, field, synced);
          setFailures(0);
          setState("saved");
        } catch (err) {
          setState("error");
          // A 4xx (time over, already submitted) will not change on retry.
          if (isTransient(err)) setFailures((f) => f + 1);
        }
      },
      failures === 0 ? DEBOUNCE_MS : retryDelay(failures),
    );
    return () => clearTimeout(id);
  }, [attemptId, field, json, enabled, failures, wake]);

  return state;
}

/**
 * Calls `apply` once after mount with answers from this device that the page
 * does not show: ones that never reached the server (lost connection, closed
 * tab), or ones typed after this page was saved for offline use. `renderedAt`
 * is the server time in the page. Runs after hydration because the
 * server-rendered page cannot read localStorage.
 */
export function useRestoreDraft(attemptId: string, field: DraftField, renderedAt: number, apply: (merge: (current: Values) => Values) => void) {
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });
  useEffect(() => {
    const storage = browserStorage();
    const offset = rememberClockOffset(storage, attemptId, renderedAt - Date.now());
    const draft = draftToRestore(readDraft(storage, attemptId, field), renderedAt, offset);
    if (draft) applyRef.current((current) => withDraft(current, draft));
  }, [attemptId, field, renderedAt]);
}

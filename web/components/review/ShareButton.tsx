"use client";

import { useState } from "react";
import { Check, Link2, Share2 } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { sharePath } from "@/lib/share";

type Labels = { button: string; copied: string; stop: string; hint: string; failed: string };

async function call(method: "POST" | "DELETE", attemptId: string) {
  const res = await fetch("/api/attempts/share", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ attemptId }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "generic");
  return data as { id?: string };
}

/**
 * Creates a public link to this result. Uses the system share sheet where
 * there is one (phones), otherwise copies the link. The owner can stop sharing.
 */
export function ShareButton({ attemptId, locale, initialId, labels }: { attemptId: string; locale: string; initialId?: string; labels: Labels }) {
  const [id, setId] = useState(initialId);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function share() {
    setBusy(true);
    setNote(null);
    try {
      const shareId = id ?? (await call("POST", attemptId)).id!;
      setId(shareId);
      const url = new URL(sharePath(locale, shareId), window.location.origin).toString();
      if (typeof navigator.share === "function") {
        // Closing the share sheet rejects with AbortError: not a failure.
        await navigator.share({ url }).catch((e: unknown) => {
          if (!(e instanceof DOMException && e.name === "AbortError")) throw e;
        });
      } else {
        await navigator.clipboard.writeText(url);
        setNote(labels.copied);
      }
    } catch {
      setNote(labels.failed);
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    setNote(null);
    try {
      await call("DELETE", attemptId);
      setId(undefined);
    } catch {
      setNote(labels.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="no-print flex flex-col items-end gap-1 text-right">
      <div className="flex items-center gap-2">
        <button onClick={share} disabled={busy} className="btn-ghost" title={labels.hint}>
          {note === labels.copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />} {labels.button}
        </button>
        {id && (
          <button onClick={stop} disabled={busy} className="btn-ghost text-muted">
            <Link2 className="h-4 w-4" /> {labels.stop}
          </button>
        )}
      </div>
      {note && <p className="text-xs text-muted" role="status">{note}</p>}
    </div>
  );
}

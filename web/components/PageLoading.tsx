"use client";

import { useI18n } from "@/components/i18n";

/**
 * Placeholder shown by `loading.tsx` while a server page reads its data.
 * The grey blocks are hidden from screen readers; a polite status says "Loading…" once instead.
 * `heading` adds a title bar for pages whose layout has no title of its own.
 */
export function PageLoading({ heading = true, cards = 3 }: { heading?: boolean; cards?: number }) {
  const { m } = useI18n();
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{m.common.loading}</span>
      <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
        {heading && (
          <div className="space-y-2">
            <div className="h-9 w-64 max-w-full rounded-lg bg-sand" />
            <div className="h-4 w-80 max-w-full rounded bg-sand" />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: cards }, (_, i) => (
            <div key={i} className="card h-36 p-5">
              <div className="h-4 w-1/2 rounded bg-sand" />
              <div className="mt-4 h-3 w-5/6 rounded bg-sand" />
              <div className="mt-2 h-3 w-2/3 rounded bg-sand" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

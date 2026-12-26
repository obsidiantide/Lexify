"use client";

import { RouteError } from "@/components/RouteError";

/** Shown instead of the bare Next.js error screen when a page under a locale fails to render. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} />;
}

"use client";

import { useI18n } from "@/components/i18n";
import { RouteError } from "@/components/RouteError";

/**
 * Catches a failed cabinet page inside the cabinet frame: the sidebar and the
 * other sections stay usable, and "Try again" fetches only this page again.
 */
export default function CabinetError({ error, retry }: { error: unknown; retry: () => void }) {
  const { locale, m } = useI18n();
  return <RouteError error={error} retry={retry} variant="panel" homeHref={`/${locale}/app`} homeLabel={m.cabinet.nav.overview} />;
}

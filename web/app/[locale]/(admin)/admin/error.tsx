"use client";

import { useAdminI18n } from "@/components/admin/AdminI18n";
import { useI18n } from "@/components/i18n";
import { RouteError } from "@/components/RouteError";

/** A failed admin page shows inside the admin frame, with a way back to the admin overview instead of the public site. */
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  const { locale } = useI18n();
  const a = useAdminI18n();
  return <RouteError error={error} retry={retry} variant="panel" homeHref={`/${locale}/admin`} homeLabel={a.nav.overview} />;
}

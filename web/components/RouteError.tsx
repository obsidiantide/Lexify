"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { useI18n } from "@/components/i18n";
import { errorDigest } from "@/lib/route-error";

type Props = {
  error: unknown;
  /** Next.js `retry`: fetches the failed segment from the server again and re-renders it. */
  retry: () => void;
  /**
   * `page` fills the screen (no layout around it); `panel` sits inside a layout
   * that stays on screen, such as the cabinet or the admin, so its navigation keeps working.
   */
  variant?: "page" | "panel";
  /** Where the second button leads; the home page by default. */
  homeHref?: string;
  homeLabel?: string;
};

/** The fallback of the `error.tsx` boundaries: says what happened, offers to try again and a way out. */
export function RouteError({ error, retry, variant = "page", homeHref, homeLabel }: Props) {
  const { locale, m } = useI18n();
  const digest = errorDigest(error);
  useEffect(() => {
    console.error(error);
  }, [error]);

  const body = (
    <>
      <h1 className={variant === "page" ? "mt-10 font-display text-3xl font-semibold" : "font-display text-2xl font-semibold"}>{m.serverError.title}</h1>
      <p className="mt-2 max-w-md text-muted">{m.serverError.text}</p>
      <div className={`mt-6 flex flex-wrap gap-3 ${variant === "page" ? "justify-center" : ""}`}>
        {/* `retry`, not `reset`: reset only re-renders the payload that already failed, so a server error would come straight back. */}
        <button type="button" onClick={() => retry()} className={variant === "page" ? "btn-primary btn-lg" : "btn-primary"}>
          {m.serverError.retry}
        </button>
        <Link href={homeHref ?? `/${locale}`} className={variant === "page" ? "btn-ghost btn-lg" : "btn-ghost"}>
          {homeLabel ?? m.serverError.home}
        </Link>
      </div>
      {digest && <p className="mt-6 text-xs text-muted">{digest}</p>}
    </>
  );

  if (variant === "panel") {
    return (
      <div role="alert" className="card max-w-xl p-6 sm:p-8">
        {body}
      </div>
    );
  }
  return (
    <div role="alert" className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <Logo />
      {body}
    </div>
  );
}

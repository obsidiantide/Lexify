import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/[locale]/error";
import { I18nProvider } from "@/components/i18n";
import { RouteError } from "@/components/RouteError";
import { errorDigest } from "@/lib/route-error";
import az from "@/messages/az";
import en from "@/messages/en";
import ru from "@/messages/ru";

const all = { az, en, ru } as const;
const render = (node: ReactNode, locale: keyof typeof all = "en") =>
  renderToStaticMarkup(
    <I18nProvider locale={locale} messages={all[locale]}>
      {node}
    </I18nProvider>,
  );

const serverError = (digest?: unknown) => Object.assign(new Error("An error occurred in the Server Components render."), { digest });

describe("errorDigest", () => {
  it("returns the digest of a Server Component error", () => {
    expect(errorDigest(serverError("1234567890"))).toBe("1234567890");
  });

  it("ignores values that are not errors, because a Client Component may throw anything", () => {
    expect(errorDigest("boom")).toBeNull();
    expect(errorDigest({ digest: "abc" })).toBeNull();
    expect(errorDigest(null)).toBeNull();
  });

  it("ignores a missing, empty or non-string digest", () => {
    expect(errorDigest(new Error("x"))).toBeNull();
    expect(errorDigest(serverError("  "))).toBeNull();
    expect(errorDigest(serverError(42))).toBeNull();
  });
});

describe("RouteError", () => {
  it("is announced as an alert and offers to try again and to go home", () => {
    const html = render(<RouteError error={serverError("d1")} retry={() => {}} />);
    expect(html).toMatch(/^<div role="alert"/);
    expect(html).toContain(`<h1 class="mt-10 font-display text-3xl font-semibold">${en.serverError.title}</h1>`);
    expect(html).toContain(`<button type="button" class="btn-primary btn-lg">${en.serverError.retry}</button>`);
    expect(html).toContain(`href="/en"`);
    expect(html).toContain(">d1</p>");
  });

  it("never shows the error message itself, only the digest", () => {
    const html = render(<RouteError error={new Error("FIRESTORE_SECRET leaked")} retry={() => {}} />);
    expect(html).not.toContain("FIRESTORE_SECRET");
  });

  it("as a panel leaves out the logo and full-screen frame and can point elsewhere", () => {
    const html = render(<RouteError error="x" retry={() => {}} variant="panel" homeHref="/ru/app" homeLabel="Back" />, "ru");
    expect(html).toMatch(/^<div role="alert" class="card /);
    expect(html).not.toContain("min-h-dvh");
    expect(html).toContain(`>${ru.serverError.title}</h1>`);
    expect(html).toContain('href="/ru/app"');
    expect(html).toContain(">Back</a>");
  });

  it.each(Object.keys(all) as (keyof typeof all)[])("has its texts in %s", (locale) => {
    const html = render(<RouteError error="x" retry={() => {}} />, locale);
    for (const text of [all[locale].serverError.title, all[locale].serverError.retry, all[locale].serverError.home]) {
      expect(text.trim()).not.toBe("");
      expect(html).toContain(text.replace(/'/g, "&#x27;"));
    }
  });
});

describe("locale error page", () => {
  it("hands Next.js `retry` to the button, so a failed server render is fetched again", () => {
    const retry = vi.fn();
    const reset = vi.fn();
    const props = { error: serverError("d"), retry, reset } as Parameters<typeof ErrorPage>[0];
    const element = ErrorPage(props) as ReactElement<{ retry: () => void }>;
    expect(element.type).toBe(RouteError);
    expect(element.props.retry).toBe(retry);
  });
});

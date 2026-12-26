import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CabinetError from "@/app/[locale]/(app)/app/error";
import CabinetLoading from "@/app/[locale]/(app)/app/loading";
import SkillLoading from "@/app/[locale]/(app)/app/[skill]/loading";
import AdminError from "@/app/[locale]/(admin)/admin/error";
import AdminLoading from "@/app/[locale]/(admin)/admin/loading";
import { AdminI18nProvider } from "@/components/admin/AdminI18n";
import { I18nProvider } from "@/components/i18n";
import { PageLoading } from "@/components/PageLoading";
import adminAz from "@/messages/admin/az";
import az from "@/messages/az";
import en from "@/messages/en";
import ru from "@/messages/ru";

// The boundaries are thin wrappers, so what matters is what they hand to RouteError.
// Its own markup is covered by tests/route-error.test.tsx.
const seen: Record<string, unknown>[] = [];
vi.mock("@/components/RouteError", () => ({
  RouteError: (props: Record<string, unknown>) => {
    seen.push(props);
    return null;
  },
}));

const all = { az, en, ru } as const;
const render = (node: ReactNode, locale: keyof typeof all = "en") =>
  renderToStaticMarkup(
    <I18nProvider locale={locale} messages={all[locale]}>
      {node}
    </I18nProvider>,
  );

beforeEach(() => {
  seen.length = 0;
});

describe("PageLoading", () => {
  it("says Loading once to screen readers and hides the grey blocks", () => {
    const html = render(<PageLoading />);
    expect(html).toMatch(/^<div role="status" aria-live="polite" aria-busy="true"><span class="sr-only">Loading…<\/span><div aria-hidden="true"/);
  });

  it("does not pulse for people who asked for reduced motion", () => {
    const html = render(<PageLoading />);
    expect(html).toContain("motion-safe:animate-pulse");
    expect(html).not.toMatch(/[" ]animate-pulse/);
  });

  it.each(Object.keys(all) as (keyof typeof all)[])("has its label in %s", (locale) => {
    expect(all[locale].common.loading.trim()).not.toBe("");
    expect(render(<PageLoading />, locale)).toContain(`<span class="sr-only">${all[locale].common.loading}</span>`);
  });

  it("draws the requested number of cards, with or without a title bar", () => {
    const cards = (html: string) => html.match(/class="card /g)?.length ?? 0;
    expect(cards(render(<PageLoading cards={2} />))).toBe(2);
    expect(render(<PageLoading heading={false} />)).not.toContain("h-9");
    expect(render(<PageLoading />)).toContain("h-9");
  });
});

describe("cabinet boundaries", () => {
  it("the cabinet waits with a title bar, a skill tab without one (the skill layout shows the title)", () => {
    expect(render(<CabinetLoading />)).toContain("h-9");
    expect(render(<SkillLoading />)).not.toContain("h-9");
  });

  it("shows a failed cabinet page as a panel with Next.js retry and a way back to the overview", () => {
    const retry = vi.fn();
    const error = new Error("x");
    render(<CabinetError error={error} retry={retry} />, "ru");
    expect(seen).toEqual([{ error, retry, variant: "panel", homeHref: "/ru/app", homeLabel: ru.cabinet.nav.overview }]);
  });
});

describe("admin boundaries", () => {
  it("waits with the shared placeholder", () => {
    expect(render(<AdminLoading />)).toMatch(/^<div role="status"/);
  });

  it("shows a failed admin page as a panel that leads back to the admin overview", () => {
    const retry = vi.fn();
    const error = new Error("x");
    render(
      <AdminI18nProvider messages={adminAz}>
        <AdminError error={error} retry={retry} />
      </AdminI18nProvider>,
      "az",
    );
    expect(seen).toEqual([{ error, retry, variant: "panel", homeHref: "/az/admin", homeLabel: adminAz.nav.overview }]);
  });
});

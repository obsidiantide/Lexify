/**
 * The request guard every API route goes through (`server/http.ts`): the
 * same-origin check for writes, JSON body validation, uniform error responses
 * and the signed-in / verified / admin checks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import type { SessionUser } from "@/server/session";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ user: null as SessionUser | null, calls: [] as unknown[] }));
vi.mock("@/server/session", () => ({
  getSessionUser: async (opts: unknown) => {
    session.calls.push(opts);
    return session.user;
  },
}));

const { HttpError, assertSameOrigin, needAdmin, needUser, readJson, route } = await import("@/server/http");

function request(method: string, headers: Record<string, string> = {}, body?: string) {
  return new NextRequest("https://lexify.az/api/test", { method, headers: { host: "lexify.az", ...headers }, body });
}

const student: SessionUser = { uid: "u1", email: "s@lexify.az", displayName: "S", emailVerified: true, isAdmin: false };

beforeEach(() => {
  session.user = null;
  session.calls = [];
});

describe("assertSameOrigin", () => {
  it("accepts a request from the site itself", () => {
    expect(() => assertSameOrigin(request("POST", { origin: "https://lexify.az" }))).not.toThrow();
  });

  it("accepts a request without an Origin header (same-origin GETs, server-to-server calls)", () => {
    expect(() => assertSameOrigin(request("POST"))).not.toThrow();
  });

  it("compares with the forwarded host when a proxy sets it", () => {
    const req = request("POST", { origin: "https://lexify.az", host: "internal:3000", "x-forwarded-host": "lexify.az" });
    expect(() => assertSameOrigin(req)).not.toThrow();
  });

  it("rejects another site with 403", () => {
    expect(() => assertSameOrigin(request("POST", { origin: "https://evil.example" }))).toThrow(
      expect.objectContaining({ status: 403, code: "bad_origin" }),
    );
  });

  it("treats a different port or a look-alike subdomain as another site", () => {
    for (const origin of ["https://lexify.az:8443", "https://lexify.az.evil.example", "https://evil.lexify.az"]) {
      expect(() => assertSameOrigin(request("POST", { origin }))).toThrow(expect.objectContaining({ code: "bad_origin" }));
    }
  });

  // Browsers send `Origin: null` from sandboxed iframes, data: URLs and some
  // cross-site redirects. That is never our own page, so it is a 403, not a crash.
  it("rejects an opaque or malformed origin with 403", () => {
    for (const origin of ["null", "not a url"]) {
      expect(() => assertSameOrigin(request("POST", { origin }))).toThrow(expect.objectContaining({ status: 403, code: "bad_origin" }));
    }
  });
});

describe("readJson", () => {
  const Body = z.object({ name: z.string().min(1), count: z.number().int().max(10) });

  it("returns the parsed body", async () => {
    await expect(readJson(request("POST", {}, JSON.stringify({ name: "a", count: 3 })), Body)).resolves.toEqual({ name: "a", count: 3 });
  });

  it("drops fields the schema does not know", async () => {
    const parsed = await readJson(request("POST", {}, JSON.stringify({ name: "a", count: 1, role: "admin" })), Body);
    expect(parsed).not.toHaveProperty("role");
  });

  it("answers 400 invalid_json for a body that is not JSON", async () => {
    await expect(readJson(request("POST", {}, "{oops"), Body)).rejects.toMatchObject({ status: 400, code: "invalid_json" });
    await expect(readJson(request("POST"), Body)).rejects.toMatchObject({ status: 400, code: "invalid_json" });
  });

  it("answers 400 invalid_input with the first problem for a body that breaks the schema", async () => {
    const err = await readJson(request("POST", {}, JSON.stringify({ name: "", count: 99 })), Body).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 400, code: "invalid_input" });
    expect(err.message).not.toBe("invalid_input");
  });
});

describe("route", () => {
  const ok = route(async () => Response.json({ ok: true }));

  it("passes a same-origin write through", async () => {
    const res = await ok(request("POST", { origin: "https://lexify.az" }), {});
    expect(res.status).toBe(200);
  });

  it("does not check the origin of GET requests", async () => {
    const res = await ok(request("GET", { origin: "https://evil.example" }), {});
    expect(res.status).toBe(200);
  });

  it("blocks a cross-site write before the handler runs", async () => {
    const handler = vi.fn(async () => Response.json({ ok: true }));
    const res = await route(handler)(request("DELETE", { origin: "https://evil.example" }), {});
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "bad_origin", message: "bad_origin" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers an opaque origin with 403, not a server error", async () => {
    const res = await ok(request("POST", { origin: "null" }), {});
    expect(res.status).toBe(403);
  });

  it("turns an HttpError into its status and code", async () => {
    const res = await route(async () => {
      throw new HttpError(429, "ai_limit_reached");
    })(request("GET"), {});
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "ai_limit_reached", message: "ai_limit_reached" });
  });

  it("hides the details of an unexpected error behind a 500", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await route(async () => {
      throw new Error("Firestore said: secret internals");
    })(request("GET"), {});
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("passes the route context to the handler", async () => {
    const res = await route(async (_req, ctx: { params: Promise<{ id: string }> }) => Response.json(await ctx.params))(
      request("GET"),
      { params: Promise.resolve({ id: "a1" }) },
    );
    expect(await res.json()).toEqual({ id: "a1" });
  });
});

describe("needUser and needAdmin", () => {
  it("answers 401 for a guest", async () => {
    await expect(needUser()).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
  });

  it("answers 403 for an unverified email unless the route allows it", async () => {
    session.user = { ...student, emailVerified: false };
    await expect(needUser()).rejects.toMatchObject({ status: 403, code: "email_not_verified" });
    await expect(needUser({ verified: false })).resolves.toMatchObject({ uid: "u1" });
  });

  it("checks revocation by default, so blocked accounts are refused", async () => {
    session.user = student;
    await needUser();
    await needUser({ checkRevoked: false });
    expect(session.calls).toEqual([{ checkRevoked: true }, { checkRevoked: false }]);
  });

  it("lets only the admin claim into admin routes, always checking revocation", async () => {
    session.user = student;
    await expect(needAdmin()).rejects.toMatchObject({ status: 403, code: "forbidden" });
    session.user = { ...student, isAdmin: true };
    await expect(needAdmin()).resolves.toMatchObject({ isAdmin: true });
    expect(session.calls.every((c) => (c as { checkRevoked: boolean }).checkRevoked)).toBe(true);
  });

  it("does not make an unverified admin an admin", async () => {
    session.user = { ...student, isAdmin: true, emailVerified: false };
    await expect(needAdmin()).rejects.toMatchObject({ code: "email_not_verified" });
  });
});

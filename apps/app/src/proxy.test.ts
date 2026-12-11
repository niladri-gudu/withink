import type { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { proxy } from "./proxy";

/**
 * Regression: "logout reload loop from middleware guest-route redirect"
 * (df36693). The proxy used to bounce guest routes to the dashboard whenever a
 * session *cookie* was present. A stale cookie (valid presence, dead session)
 * made /login → / → /login forever. Guest routes must never be redirected on
 * cookie presence alone.
 */

function request(pathname: string, cookie?: string): NextRequest {
  const url = new URL(pathname, "http://localhost:3000");
  return {
    url: url.toString(),
    nextUrl: url,
    cookies: {
      get: (name: string) =>
        cookie && name === "better-auth.session_token"
          ? { value: cookie }
          : undefined,
    },
  } as unknown as NextRequest;
}

describe("proxy routing", () => {
  it("does not redirect a guest route carrying a stale session cookie", async () => {
    const response = await proxy(request("/login", "stale-token"));

    // The historical loop: a redirect to "/" here made /login unreachable for
    // users whose server session had expired but whose cookie had not.
    expect(response.status).not.toBe(307);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("does not redirect any guest route on cookie presence", async () => {
    for (const route of ["/register", "/forgot-password", "/recover"]) {
      const response = await proxy(request(route, "stale-token"));
      expect(response.headers.get("location"), route).toBeNull();
    }
  });

  it("sends an unauthenticated protected route to /login with a callback", async () => {
    const response = await proxy(request("/entries"));

    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("callbackURL")).toBe("/entries");
  });

  it("gates the memory route optimistically", async () => {
    const response = await proxy(request("/memory"));

    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("callbackURL")).toBe("/memory");
  });

  it("allows a protected route through when a session cookie is present", async () => {
    for (const route of [
      "/",
      "/entries/2026-12-10",
      "/settings",
      "/notebooks",
      "/memory",
    ]) {
      const response = await proxy(request(route, "live-token"));
      expect(response.headers.get("x-middleware-next"), route).toBe("1");
    }
  });

  it("lets an unauthenticated guest route through without a redirect", async () => {
    // Only PROTECTED_ROUTES are gated; everything else falls through to the
    // page's own session check.
    const response = await proxy(request("/register"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

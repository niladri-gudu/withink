import { describe, expect, it } from "vitest";

import { clearSessionCookies } from "./auth-client";

const SESSION_COOKIES = [
  "better-auth.session_token",
  "better-auth.session_data",
  "__Secure-better-auth.session_token",
  "__Secure-better-auth.session_data",
];

/**
 * Regression: "logout reload loop from middleware guest-route redirect"
 * (df36693). signOut() is authoritative, but a cookie that lingers without a
 * server session used to bounce /login ↔ /. clearSessionCookies() is the
 * client-side belt-and-suspenders purge.
 */
describe("clearSessionCookies", () => {
  it("removes every Better Auth session cookie", () => {
    // jsdom refuses to set `__Secure-` cookies over http, so presence is only
    // asserted for the plain names; all four must be absent afterwards.
    const settable = SESSION_COOKIES.filter((n) => !n.startsWith("__Secure-"));
    for (const name of settable) {
      document.cookie = `${name}=stale-value; Path=/`;
    }
    for (const name of settable) {
      expect(document.cookie).toContain(`${name}=stale-value`);
    }

    clearSessionCookies();

    for (const name of SESSION_COOKIES) {
      expect(document.cookie).not.toContain(`${name}=stale-value`);
      expect(document.cookie).not.toContain(`${name}=`);
    }
  });

  it("leaves unrelated cookies untouched", () => {
    document.cookie = "withink-theme=dark; Path=/";
    document.cookie = "better-auth.session_token=stale; Path=/";

    clearSessionCookies();

    expect(document.cookie).toContain("withink-theme=dark");
    expect(document.cookie).not.toContain("better-auth.session_token=stale");
  });

  it("is safe to call when no session cookie exists", () => {
    expect(() => clearSessionCookies()).not.toThrow();
    // idempotent
    expect(() => clearSessionCookies()).not.toThrow();
  });
});

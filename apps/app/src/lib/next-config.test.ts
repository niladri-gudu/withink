import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

/**
 * Regression: the CSP was tightened and then re-broken twice —
 * `8803351` lost the Google Fonts whitelist (text rendered in a fallback face)
 * and `b86702d` shipped without `worker-src`/`child-src` blob (the service
 * worker and TipTap/editor workers failed to start). HSTS must be prod-only so
 * local http dev is reachable.
 *
 * These assert the *policy*, so a future edit that drops a required origin or
 * directive fails here before it reaches a browser.
 */

async function headersFor(isProd: "true" | "false") {
  const previous = process.env.IS_PROD;
  process.env.IS_PROD = isProd;
  try {
    const groups = await nextConfig.headers!();
    const headers = groups[0]!.headers;
    const csp = headers.find((h) => h.key === "Content-Security-Policy")?.value;
    expect(csp, "CSP header must exist").toBeTruthy();
    return { csp: csp!, headers };
  } finally {
    if (previous === undefined) delete process.env.IS_PROD;
    else process.env.IS_PROD = previous;
  }
}

describe("security headers (I8: the app boots under CSP)", () => {
  it("allows the Google Fonts origins (8803351)", async () => {
    const { csp } = await headersFor("true");
    expect(csp).toContain(
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    );
    expect(csp).toContain("font-src 'self' data: https://fonts.gstatic.com");
    // The preconnect/stylesheet fetch is a connect, not only a style.
    expect(csp).toContain("connect-src");
    expect(csp.split("connect-src")[1]).toContain(
      "https://fonts.googleapis.com",
    );
  });

  it("allows blob workers for the service worker and editor bridge (b86702d)", async () => {
    const { csp } = await headersFor("true");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("child-src 'self' blob:");
  });

  it("keeps the hardening directives that are easy to regress", async () => {
    const { csp } = await headersFor("true");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("script-src-attr 'none'");
  });

  it("does not permit eval in production but does in dev for HMR", async () => {
    expect((await headersFor("true")).csp).not.toContain("'unsafe-eval'");
    expect((await headersFor("false")).csp).toContain("'unsafe-eval'");
  });

  it("sends HSTS only in production", async () => {
    const prod = await headersFor("true");
    const hsts = prod.headers.find(
      (h) => h.key === "Strict-Transport-Security",
    );
    expect(hsts?.value).toBe("max-age=31536000; includeSubDomains; preload");

    const dev = await headersFor("false");
    expect(
      dev.headers.find((h) => h.key === "Strict-Transport-Security"),
    ).toBeUndefined();
  });

  it("never allows the dev websocket origins in production", async () => {
    expect((await headersFor("true")).csp).not.toContain(" ws:");
    expect((await headersFor("true")).csp).not.toContain(" wss:");
    expect((await headersFor("false")).csp).toContain("ws: wss:");
  });
});

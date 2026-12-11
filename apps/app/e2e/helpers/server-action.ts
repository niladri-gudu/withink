import type { APIRequestContext, Page, Route } from "@playwright/test";

/**
 * Capture and replay a Next.js Server Action request.
 *
 * A few security properties live *only* on the server action (for example, the
 * recovery action's `getRequestSession()` check and its CAS proof binding). The
 * UI cannot express "replay this exact call without a session", so these
 * helpers capture the real request the browser sends and replay it verbatim —
 * with or without the session cookie — to test the server boundary itself.
 *
 * The captured body contains only client-side ciphertext, a SHA-256 recovery
 * code hash and a derived unlock proof — never the plaintext Recovery Key or
 * journal content. Nothing here logs request bodies.
 */

const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

export interface CapturedServerAction {
  url: string;
  headers: Record<string, string>;
  body: Buffer;
}

function isActionPost(request: {
  method(): string;
  url(): string;
  headers(): Record<string, string | undefined>;
}): boolean {
  return (
    request.method() === "POST" &&
    request.url().startsWith(BASE_URL) &&
    Boolean(request.headers()["next-action"])
  );
}

/**
 * Runs `trigger` and captures the first Server Action POST it sends.
 *
 * With `abort`, the request is stopped before it reaches the server (used to
 * capture a *valid* recovery payload while leaving the account unbound).
 */
export async function captureServerActionDuring(
  page: Page,
  trigger: () => Promise<void>,
  options: { abort?: boolean } = {},
): Promise<CapturedServerAction> {
  let captured: CapturedServerAction | null = null;
  let resolveCapture!: (value: CapturedServerAction) => void;
  const capturePromise = new Promise<CapturedServerAction>((resolve) => {
    resolveCapture = resolve;
  });

  const handler = async (route: Route) => {
    const request = route.request();
    if (!captured && isActionPost(request)) {
      const body = request.postDataBuffer();
      if (body) {
        captured = {
          url: request.url(),
          headers: { ...request.headers() },
          body,
        };
        resolveCapture(captured);
        if (options.abort) {
          await route.abort().catch(() => {});
          return;
        }
      }
    }
    await route.continue().catch(() => {});
  };

  await page.route("**/*", handler);
  try {
    await trigger();
    return await capturePromise;
  } finally {
    await page.unroute("**/*", handler).catch(() => {});
  }
}

/**
 * Replays a captured action through an API request context. Pass the page's
 * `request` for an authenticated replay, or a fresh context's request for an
 * unauthenticated one. Cookies are intentionally left to the context so the
 * caller controls authentication.
 */
export async function replayServerAction(
  request: APIRequestContext,
  action: CapturedServerAction,
): Promise<number> {
  const headers: Record<string, string> = { ...action.headers };
  // The context owns cookie handling; a copied cookie header can conflict.
  delete headers.cookie;
  delete headers["content-length"];
  headers.origin = BASE_URL;
  headers.referer = `${BASE_URL}/`;

  const response = await request.post(action.url, {
    headers,
    data: action.body,
    failOnStatusCode: false,
  });
  return response.status();
}

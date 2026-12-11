import "server-only";

import { Resend } from "resend";

import { env } from "@/config/env";

const realResend = new Resend(env.RESEND_API_KEY);

/**
 * Test-only transport suppression.
 *
 * The Playwright harness sets `NEXT_TEST_DISABLE_EMAIL=1` so signup and
 * verification do not make outbound Resend calls (which would hang the run on
 * a synthetic key). It has no effect unless that flag is explicitly set, so it
 * can never alter real accounts or production email in any deployed env.
 */
const EMAIL_SUPPRESSED =
  process.env.NEXT_TEST_DISABLE_EMAIL === "1" &&
  process.env.IS_PROD !== "true";

export const resend = (
  EMAIL_SUPPRESSED
    ? {
        emails: {
          send: async () => ({
            data: { id: "e2e-suppressed" },
            error: null,
          }),
        },
      }
    : realResend
) as unknown as Resend;

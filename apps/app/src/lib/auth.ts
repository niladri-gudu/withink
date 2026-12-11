import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { nextCookies } from "better-auth/next-js";
import { bearer } from "better-auth/plugins/bearer";

import { env } from "@/config/env";
import { logger } from "@/server/logger";
import { ResetPassword } from "@/features/auth/components/emails/reset-password";
import { VerifyEmail } from "@/features/auth/components/emails/verify-email";
import { WelcomeEmail } from "@/features/auth/components/emails/welcome-email";
import { SessionCapService } from "@/features/billing/services/session-cap-service";

import { client, DB_NAME } from "./db";
import { resend } from "./email";
import { expoOriginPlugin } from "./expo-auth-plugin";

// Test-only switches are honoured only outside production. Even if the env
// vars leaked into a production deployment, the limiter and session cache stay
// on.
const TEST_BYPASS = !env.IS_PROD;

export const auth = betterAuth({
  database: mongodbAdapter(client.db(DB_NAME), { client }),

  // Better Auth's endpoint rate limiter is correct for production. The
  // isolated Playwright harness creates many synthetic accounts in one run,
  // so it disables this limiter (and only this limiter) via env. Customer
  // recovery/password limiters in the app are untouched.
  rateLimit: {
    enabled: !(
      TEST_BYPASS && process.env.NEXT_TEST_DISABLE_AUTH_RATE_LIMIT === "1"
    ),
  },

  session: {
    // Signed session payload in a cookie: skips the Mongo session lookup on
    // every request and navigation. Kept deliberately short so sign-out,
    // SessionCapService kicks, and revokeSessionsOnPasswordReset propagate to
    // other tabs within a minute. Tests disable it to stay on the DB path.
    cookieCache: {
      enabled: !(
        TEST_BYPASS && process.env.NEXT_TEST_DISABLE_SESSION_CACHE === "1"
      ),
      maxAge: 60,
    },
  },

  trustedOrigins: env.IS_PROD
    ? ["https://withink.me", "https://app.withink.me", "withink://"]
    : [
        "http://localhost:3000",
        // Isolated Playwright E2E server (never used in production).
        "http://localhost:3100",
        "https://dev.withink.me",
        "withink://",
      ],

  advanced: {
    crossSubDomainCookies: {
      enabled: env.IS_PROD,
      domain: "withink.me",
    },
  },

  databaseHooks: {
    session: {
      create: {
        // Device soft-kick (Gate #3): enforce the plan's concurrent-session
        // cap after each new sign-in. Best-effort — never blocks auth.
        after: async (session) => {
          await SessionCapService.enforceOnSessionCreate(
            session.userId,
            session.token,
          );
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          if (user.emailVerified) {
            try {
              await resend.emails.send({
                from: env.EMAIL_FROM,
                to: user.email,
                subject: "Your diary is ready · withink.",
                react: WelcomeEmail({
                  userFirstname:
                    (user.name || "friend").split(" ")[0] || "friend",
                  baseUrl: env.BETTER_AUTH_URL,
                }),
                text:
                  `Hi ${(user.name || "friend").split(" ")[0] || "friend"},\n\n` +
                  "Welcome to withink — a private, quiet space designed for " +
                  "your mind to breathe. Your diary is ready.\n\n" +
                  `Start writing: ${env.BETTER_AUTH_URL}/dashboard\n`,
              });
            } catch (error) {
              logger.error(
                "[Better Auth Database Hook] Welcome email failed",
                error as Error,
                { email: user.email },
              );
            }
          }
        },
      },
    },
  },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: env.IS_PROD,
    autoSignIn: false,
    // A password reset is a recovery signal: any session that existed before
    // it (including a hijacked one) must not survive.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      try {
        await resend.emails.send({
          from: env.EMAIL_FROM,
          to: user.email,
          subject: "Reset your password · withink.",
          react: ResetPassword({ name: user.name || "friend", url }),
          text:
            `Hey ${user.name || "friend"},\n\n` +
            "We received a request to get you back into your diary. " +
            `Choose a new password:\n${url}\n\n` +
            "This link expires in 1 hour. If you didn't request this, " +
            "you can safely ignore it — your diary is untouched.\n",
        });
      } catch (error) {
        logger.error(
          "[Better Auth sendResetPassword] Failed to send reset password email",
          error as Error,
          { email: user.email },
        );
      }
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      try {
        const verificationUrl = new URL(url);
        verificationUrl.searchParams.set("callbackURL", "/verified");

        await resend.emails.send({
          from: env.EMAIL_FROM,
          to: user.email,
          subject: "Confirm your email · withink.",
          react: VerifyEmail({
            name: user.name || "friend",
            url: verificationUrl.toString(),
          }),
          text:
            `Hey ${user.name || "friend"},\n\n` +
            "Verify your email address to start journaling:\n" +
            `${verificationUrl.toString()}\n\n` +
            "This link expires in 24 hours.\n",
        });
      } catch (error) {
        logger.error(
          "[Better Auth sendVerificationEmail] Failed to send verification email",
          error as Error,
          { email: user.email },
        );
      }
    },
    afterEmailVerification: async (user) => {
      try {
        await resend.emails.send({
          from: env.EMAIL_FROM,
          to: user.email,
          subject: "Your diary is ready · withink.",
          react: WelcomeEmail({
            userFirstname: (user.name || "friend").split(" ")[0] || "friend",
            baseUrl: env.BETTER_AUTH_URL,
          }),
          text:
            `Hi ${(user.name || "friend").split(" ")[0] || "friend"},\n\n` +
            "Welcome to withink — a private, quiet space designed for " +
            "your mind to breathe. Your diary is ready.\n\n" +
            `Start writing: ${env.BETTER_AUTH_URL}/dashboard\n`,
        });
        logger.info(
          "Welcome email sent successfully after email verification",
          { email: user.email },
        );
      } catch (error) {
        logger.error(
          "[Better Auth afterEmailVerification] Welcome email failed",
          error as Error,
          { email: user.email },
        );
      }
    },
  },

  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      prompt: "select_account",
    },
  },

  plugins: [
    // Expo sends `expo-origin` instead of `Origin`; copy it before the CSRF
    // check so cookie-bearing native requests (sign-out) are accepted.
    expoOriginPlugin(),
    // Native clients (Expo) have no cookie jar; they send the session token as
    // `Authorization: Bearer <token>`. The web keeps using cookies unchanged.
    bearer(),
    // nextCookies() must stay last so it can attach Set-Cookie headers.
    nextCookies(),
  ],
  trustHost: true,
});

export type Session = typeof auth.$Infer.Session;

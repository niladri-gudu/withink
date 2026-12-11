"use server";

import { z } from "zod";

import { LIMITS } from "@/constants/limits";
import { env } from "@/config/env";
import {
  EntitlementsService,
  resolvePlanFromAccount,
} from "@/features/billing/services/entitlements-service";
import {
  PLAN_PRODUCTS,
  type ResolvedPlan,
} from "@/features/billing/config/plans";
import { BillingAccountRepository } from "@/features/billing/repositories/billing-account-repository";
import {
  BillingNotConfiguredError,
  DodoService,
} from "@/features/billing/services/dodo-service";
import { SessionCapService } from "@/features/billing/services/session-cap-service";
import { getRequestSession } from "@/lib/request-cache";
import { handleError } from "@/server/errors";
import { logger } from "@/server/logger";
import { rateLimit } from "@/server/rate-limit";

export type BillingActionResult = {
  success: boolean;
  url?: string;
  error?: string;
};

const productKeySchema = z.enum([
  "plus-monthly",
  "plus-yearly",
  "pro-monthly",
  "pro-yearly",
] as const);

/**
 * Current plan state for the settings card. Dates are ISO strings so the
 * value crosses the server/client boundary without serialization surprises.
 */
export interface BillingSummary {
  plan: ResolvedPlan;
  status: "active" | "canceled" | "past_due" | null;
  interval: "monthly" | "yearly" | null;
  currentPeriodEnd: string | null;
  /** Whether a Dodo customer-portal link can be opened for this account. */
  hasPortal: boolean;
}

function settingsReturnUrl(): string {
  return `${env.BETTER_AUTH_URL}/settings`;
}

/**
 * Creates a hosted Dodo checkout session and returns its redirect URL.
 * Authenticated + rate-limited; the product id never comes from the client —
 * only the product key, which is resolved server-side from env.
 */
export async function createCheckoutAction(
  input: unknown,
): Promise<BillingActionResult> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "You must be signed in." };
    }
    const userId = session.user.id;

    const parsed = productKeySchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: "Unknown plan selected." };
    }

    // Creating checkout sessions hits a paid third-party API — cap abuse.
    const limit = await rateLimit(`checkout:${userId}`, {
      limit: LIMITS.BILLING.CHECKOUT_RATE_LIMIT_MAX,
      windowSeconds: LIMITS.BILLING.CHECKOUT_RATE_LIMIT_WINDOW_SECONDS,
    });
    if (!limit.success) {
      return {
        success: false,
        error: "Too many attempts. Please try again later.",
      };
    }

    // Never let an existing subscriber buy at or below their current tier:
    // that silently downgrades a Pro user or creates a second subscription
    // (double charge). Upgrades are allowed; changes are made in the portal.
    const PLAN_RANK: Record<ResolvedPlan, number> = {
      free: 0,
      plus: 1,
      pro: 2,
    };
    const requestedPlan = PLAN_PRODUCTS[parsed.data].plan;
    const account = await BillingAccountRepository.getByUserId(userId);
    const currentPlan = resolvePlanFromAccount(account);
    if (PLAN_RANK[requestedPlan] <= PLAN_RANK[currentPlan]) {
      return {
        success: false,
        error:
          currentPlan === "free"
            ? "That plan is already active."
            : `You're already on ${currentPlan === "pro" ? "Pro" : "Plus"}. Use the billing portal to change your plan.`,
      };
    }

    const url = await DodoService.createCheckoutSession({
      productKey: parsed.data,
      userId,
      email: session.user.email,
      name: session.user.name || "Writer",
      returnUrl: settingsReturnUrl(),
    });

    return { success: true, url };
  } catch (error) {
    if (error instanceof BillingNotConfiguredError) {
      return { success: false, error: error.message };
    }
    const appError = handleError(error);
    logger.error(
      "Checkout creation failed",
      error instanceof Error ? error : undefined,
    );
    return { success: false, error: appError.safeMessage };
  }
}

/** Opens the Dodo customer portal (manage card, cancel, invoices). */
export async function openCustomerPortalAction(): Promise<BillingActionResult> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "You must be signed in." };
    }

    const account = await BillingAccountRepository.getByUserId(
      session.user.id,
    );
    if (!account?.dodoCustomerId) {
      return {
        success: false,
        error: "No subscription found to manage yet.",
      };
    }

    const url = await DodoService.createCustomerPortalSession(
      account.dodoCustomerId,
      settingsReturnUrl(),
    );

    return { success: true, url };
  } catch (error) {
    if (error instanceof BillingNotConfiguredError) {
      return { success: false, error: error.message };
    }
    const appError = handleError(error);
    logger.error(
      "Customer portal session failed",
      error instanceof Error ? error : undefined,
    );
    return { success: false, error: appError.safeMessage };
  }
}

/**
 * Plan state for the settings card. Reads through the entitlements cache, so
 * it stays cheap enough to render on every settings visit.
 */
export async function getBillingSummaryAction(): Promise<
  BillingActionResult & { summary?: BillingSummary }
> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "You must be signed in." };
    }

    const userId = session.user.id;
    const account = await BillingAccountRepository.getByUserId(userId);

    return {
      success: true,
      summary: {
        plan: account
          ? resolvePlanFromAccount(account)
          : "free",
        status: account?.status ?? null,
        interval: account?.interval ?? null,
        currentPeriodEnd: account?.currentPeriodEnd
          ? new Date(account.currentPeriodEnd).toISOString()
          : null,
        hasPortal: !!account?.dodoCustomerId,
      },
    };
  } catch (error) {
    const appError = handleError(error);
    logger.error(
      "Billing summary failed",
      error instanceof Error ? error : undefined,
    );
    return { success: false, error: appError.safeMessage };
  }
}

export type PlanSnapshot = {
  plan: ResolvedPlan;
  backfillDays: number;
  notebookLimit: number;
  maxConcurrentSessions: number;
};

/**
 * Local-first plan snapshot. Navigation routes render from the on-device
 * profile; this action refreshes it in the background so plan limits never
 * need to sit on the first-paint path.
 */
export async function getPlanSnapshotAction(): Promise<{
  success: boolean;
  data?: PlanSnapshot;
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) return { success: false, error: "Unauthorized" };

    const entitlements = await EntitlementsService.getEntitlements(
      session.user.id,
    );
    return {
      success: true,
      data: {
        plan: entitlements.plan,
        backfillDays: entitlements.backfillDays,
        notebookLimit: entitlements.notebookLimit,
        maxConcurrentSessions: entitlements.maxConcurrentSessions,
      },
    };
  } catch (error) {
    const appError = handleError(error);
    return { success: false, error: appError.safeMessage };
  }
}

export type DeviceCountResult = {
  success: boolean;
  count?: number;
  error?: string;
};

/**
 * Live signed-in device count for the Settings "Sync & backup" card. The
 * count only informs copy; it never authorizes anything — the soft-kick in
 * `SessionCapService` remains the enforcement point.
 */
export async function getActiveDeviceCountAction(): Promise<DeviceCountResult> {
  try {
    const session = await getRequestSession();
    if (!session) return { success: false, error: "Unauthorized" };

    const count = await SessionCapService.countActiveSessions(session.user.id);
    return { success: true, count };
  } catch (error) {
    const appError = handleError(error);
    return { success: false, error: appError.safeMessage };
  }
}

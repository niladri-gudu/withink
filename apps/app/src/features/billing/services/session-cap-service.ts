import "server-only";

import { env } from "@/config/env";
import { client, DB_NAME } from "@/lib/db";
import { resend } from "@/lib/email";
import { logger } from "@/server/logger";

import { SessionCapNotice } from "../components/emails/session-cap-notice";
import { EntitlementsService } from "./entitlements-service";

/**
 * Device soft-kick (Gate #3): enforces the plan's concurrent-session cap
 * (Free 1 · Plus 3 · Pro/Lifetime unlimited) after each new sign-in.
 *
 * The newest session is the one just created, so deleting the OLDEST active
 * sessions never locks the person who just signed in out — it signs their
 * older devices out instead. Best-effort by contract: any failure here is
 * logged and swallowed so authentication can never be blocked by billing.
 */
type SoftKickReason = "sign-in" | "plan-change";

export class SessionCapService {
  static async enforceOnSessionCreate(
    userId: string,
    currentToken?: string,
  ): Promise<void> {
    await this.enforce(userId, { currentToken, reason: "sign-in" });
  }

  /**
   * Re-applies the cap after a plan change (e.g. a downgrade to Free). The
   * session-create hook only runs on sign-in, so without this a downgraded
   * account would keep its extra devices until each one signs in again.
   */
  static async enforceForUser(userId: string): Promise<void> {
    await this.enforce(userId, { reason: "plan-change" });
  }

  /** Live (unexpired) sessions for the account; 0 when the read fails. */
  static async countActiveSessions(userId: string): Promise<number> {
    try {
      const db = client.db(DB_NAME);
      return await db.collection("session").countDocuments({
        userId,
        expiresAt: { $gt: new Date() },
      });
    } catch (error) {
      logger.warn(
        "[Billing] Active session count failed",
        undefined,
        error as Error,
      );
      return 0;
    }
  }

  private static async enforce(
    userId: string,
    options: { currentToken?: string; reason: SoftKickReason },
  ): Promise<void> {
    try {
      const { maxConcurrentSessions } =
        await EntitlementsService.getEntitlements(userId);
      // Infinity = unlimited devices (Pro/Lifetime) — nothing to do.
      if (!Number.isFinite(maxConcurrentSessions)) return;

      // Better Auth's mongodb adapter persists sessions and users in flat
      // collections ("session", "user"). Raw client here (not Mongoose) —
      // these are auth-owned documents, not app-domain models.
      const db = client.db(DB_NAME);
      const sessions = db.collection("session");

      // Only live sessions count: expired rows must not inflate the total
      // into evicting a real device.
      const count = await this.countActiveSessions(userId);
      const excess = count - maxConcurrentSessions;
      if (excess <= 0) return;

      // Never evict the session that just signed in, even if its timestamp
      // ties with an older one.
      const activeFilter: Record<string, unknown> = {
        userId,
        expiresAt: { $gt: new Date() },
      };
      if (options.currentToken) {
        activeFilter.token = { $ne: options.currentToken };
      }

      const oldest = await sessions
        .find(activeFilter)
        .sort({ createdAt: 1, _id: 1 })
        .limit(excess)
        .project({ _id: 1 })
        .toArray();

      const result = await sessions.deleteMany({
        _id: { $in: oldest.map((doc) => doc._id) },
      });

      if (result.deletedCount > 0) {
        logger.info("Soft-kicked oldest sessions (device cap)", {
          userId,
          deleted: result.deletedCount,
          cap: maxConcurrentSessions,
          reason: options.reason,
        });
        await this.sendCourtesyEmail(userId, options.reason);
      }
    } catch (error) {
      logger.warn(
        "[Billing] Device soft-kick skipped",
        undefined,
        error as Error,
      );
    }
  }

  /**
   * Best-effort notice so a kicked device is never a mystery ("why was I
   * signed out?"). A failed email must never surface — the enforcement
   * itself already succeeded.
   */
  private static async sendCourtesyEmail(
    userId: string,
    reason: SoftKickReason,
  ): Promise<void> {
    try {
      const user = await client
        .db(DB_NAME)
        .collection("user")
        .findOne({ id: userId }, { projection: { email: 1, name: 1 } });
      if (!user?.email) return;

      const name = user.name || "friend";
      const isSignIn = reason === "sign-in";
      await resend.emails.send({
        from: env.EMAIL_FROM,
        to: user.email,
        subject: isSignIn
          ? "New device signed in · withink."
          : "Your device limit changed · withink.",
        ...(isSignIn
          ? {
              react: SessionCapNotice({
                name,
                baseUrl: env.BETTER_AUTH_URL,
              }),
            }
          : {}),
        text: isSignIn
          ? `${name},\n\n` +
            "You just signed in on a new device, so your oldest signed-in " +
            "device has been signed out of withink.\n\n" +
            `You can sign back in on that device anytime: ${env.BETTER_AUTH_URL}\n`
          : `${name},\n\n` +
            "Your plan now allows fewer signed-in devices, so your oldest " +
            "signed-in device has been signed out of withink.\n\n" +
            `You can sign back in on that device anytime, or upgrade for more devices: ${env.BETTER_AUTH_URL}\n`,
      });
    } catch (error) {
      logger.warn(
        "[Billing] Courtesy sign-out email failed",
        undefined,
        error as Error,
      );
    }
  }
}

"use server";

import { randomInt, timingSafeEqual } from "node:crypto";

import { env } from "@/config/env";
import { resend } from "@/lib/email";
import { getCachedValue, redis, setCachedValue } from "@/lib/redis";
import { getRequestSession } from "@/lib/request-cache";
import { handleError } from "@/server/errors";
import { logger } from "@/server/logger";
import { rateLimit } from "@/server/rate-limit";

import { MasterKeyProofCode } from "../components/emails/master-key-proof-code";
import {
  hashMasterKeyProof,
  MASTER_KEY_PROOF_HEX,
} from "../lib/master-key-proof";
import { EncryptionSettingsRepository } from "../repositories/encryption-settings-repository";

const PROOF_CODE_TTL_SECONDS = 900; // 15 minutes

function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Tells the client whether a legacy zero-knowledge account still needs the
 * one-time email-code binding. Never returns the hash itself.
 */
export async function masterKeyProofBindingRequiredAction(): Promise<{
  success: boolean;
  required?: boolean;
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (!settings?.isClientEncrypted) {
      return { success: true, required: false };
    }

    return { success: true, required: !settings.masterKeyProofHash };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

/**
 * Emails a 6-digit verification code used to bind the master-key proof for
 * legacy zero-knowledge accounts. The email channel proves mailbox ownership;
 * the proof itself can only be produced by someone holding the master key.
 */
export async function requestMasterKeyProofEmailAction(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    // 3 emails per 15 minutes per user: enough to retry, useless for bombing.
    const limit = await rateLimit(`encryption:proof-email:${session.user.id}`, {
      limit: 3,
      windowSeconds: 900,
      failClosed: true,
    });
    if (!limit.success) {
      return {
        success: false,
        error: limit.degraded
          ? "Verification is temporarily unavailable. Please try again in a moment."
          : "Too many requests. Please try again later.",
      };
    }

    if (!redis) {
      return {
        success: false,
        error: "Failed to send the email. Please try again later.",
      };
    }

    const code = randomInt(100000, 1000000).toString();
    await setCachedValue(
      `encryption:proof-code:${session.user.id}`,
      code,
      PROOF_CODE_TTL_SECONDS,
    );

    try {
      await resend.emails.send({
        from: env.EMAIL_FROM,
        to: session.user.email,
        subject: "Verification code · withink.",
        react: MasterKeyProofCode({ name: session.user.name, code }),
        text:
          `Hey ${session.user.name},\n\n` +
          "Use this verification code to finish the one-time security upgrade " +
          "for your diary:\n\n" +
          `${code}\n\n` +
          "This code expires in 15 minutes. If you didn't request this, " +
          "nothing changes — your diary stays exactly as it was.\n",
      });
      logger.info("Master-key proof email sent", { email: session.user.email });
      return { success: true };
    } catch (error) {
      logger.error("Failed to send master-key proof email", error as Error, {
        email: session.user.email,
      });
      return {
        success: false,
        error: "Failed to send the email. Please try again later.",
      };
    }
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

/**
 * One-time migration for accounts that enabled zero-knowledge encryption
 * before proof binding existed. Verifies an email code (proof of mailbox
 * ownership) and binds the client-derived master-key proof.
 */
export async function bindMasterKeyProofWithCodeAction(
  code: string,
  proof: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const limit = await rateLimit(`encryption:bind-proof:${session.user.id}`, {
      limit: 5,
      windowSeconds: 900,
      failClosed: true,
    });
    if (!limit.success) {
      return {
        success: false,
        error: limit.degraded
          ? "Verification is temporarily unavailable. Please try again in a moment."
          : "Too many attempts. Please try again in 15 minutes.",
      };
    }

    if (typeof proof !== "string" || !MASTER_KEY_PROOF_HEX.test(proof)) {
      return { success: false, error: "Invalid unlock proof." };
    }
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
      return {
        success: false,
        error: "Enter the 6-digit code from your email.",
      };
    }

    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (!settings) {
      return {
        success: false,
        error: "Zero-knowledge encryption is not enabled for this diary.",
      };
    }
    if (settings.masterKeyProofHash) {
      return { success: false, error: "Unlock proof is already bound." };
    }

    if (!redis) {
      return { success: false, error: "Invalid or expired code." };
    }

    const cacheKey = `encryption:proof-code:${session.user.id}`;
    const storedCode = await getCachedValue<string>(cacheKey);
    if (
      !storedCode ||
      !timingSafeStringEqual(String(storedCode), String(code))
    ) {
      return { success: false, error: "Invalid or expired code." };
    }

    await EncryptionSettingsRepository.bindMasterKeyProofIfAbsent(
      session.user.id,
      hashMasterKeyProof(proof),
    );

    try {
      await redis.del(cacheKey);
    } catch {
      // The code expires on its own.
    }

    return { success: true };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

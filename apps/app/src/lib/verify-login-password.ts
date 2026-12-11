import "server-only";

import { auth } from "@/lib/auth";
import { logger } from "@/server/logger";

/**
 * Verifies the user's account (login) password via Better Auth. Used for
 * step-up authentication before destructive operations such as account
 * deletion. Never throws: a failed verification or lookup returns false.
 */
export async function verifyLoginPassword(
  email: string,
  password: string,
): Promise<boolean> {
  try {
    const result = await auth.api.signInEmail({
      body: {
        email,
        password,
      },
    });
    return !!result;
  } catch (err) {
    logger.error("Failed password verification", err as Error, { email });
    return false;
  }
}

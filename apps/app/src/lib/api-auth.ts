import "server-only";

import { headers } from "next/headers";

/**
 * Request authentication helpers shared by route handlers and the Server
 * Actions they mirror.
 */
export async function isBearerRequest(): Promise<boolean> {
  const headerStore = await headers();
  return (
    headerStore.get("authorization")?.toLowerCase().startsWith("bearer ") ??
    false
  );
}

import type { MasterKey } from './crypto';

export interface UnsyncedEditGuard {
  /** Reads the encrypted pending-write queue for the active account. */
  readQueue: () => Promise<{ key: string; value: string }[]>;
  /** The in-memory master key, or null while locked. */
  key: MasterKey | null;
  /** Pushes queued edits to the cloud. */
  flush: (key: MasterKey) => Promise<unknown>;
}

/**
 * Refuses to sign out while encrypted edits are still waiting for the cloud.
 *
 * Mobile sign-out used to clear the SQLite cache — including its encrypted
 * sync queue — unconditionally, silently discarding anything written offline.
 * This mirrors the web guard: attempt a flush, then refuse if anything is
 * still queued (offline, transient failure, or an unresolved conflict) so the
 * writing survives until it can be synced or resolved.
 *
 * Extracted from the provider so the policy is testable without React Native.
 */
export async function assertNoUnsyncedEdits(
  guard: UnsyncedEditGuard,
): Promise<void> {
  // Fail closed: an unreadable queue is "unknown", not "empty". Signing out
  // and clearing the cache on a read error could silently discard edits, so
  // let the error abort sign-out and surface to the caller.
  const queued = await guard.readQueue();
  if (queued.length === 0) return;

  if (!guard.key) {
    throw new Error(
      'Unlock your diary to save pending edits before signing out.',
    );
  }

  await guard.flush(guard.key);

  const remaining = await guard.readQueue();
  if (remaining.length > 0) {
    throw new Error(
      'Some edits have not reached the cloud yet. Reconnect (or resolve conflicts) and try again before signing out.',
    );
  }
}

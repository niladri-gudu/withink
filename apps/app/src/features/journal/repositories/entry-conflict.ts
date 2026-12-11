import "server-only";

import { BusinessRuleError } from "@/server/errors";

/**
 * Why an entry write was rejected. `conflict` means a newer revision exists;
 * `deleted` means a deletion tombstone exists (or the entry was purged while
 * the client still believed it lived). Both require pulling the server state
 * and resolving explicitly — never last-write-wins.
 */
export type EntryConflictCode = "conflict" | "deleted";

/**
 * Thrown by a write that would clobber newer data or resurrect a deleted
 * entry. Carries the current server revision so the client can preserve both
 * versions and offer an explicit resolution.
 */
export class EntryConflictError extends BusinessRuleError {
  constructor(
    readonly code: EntryConflictCode,
    readonly serverRev: number | null,
    message: string,
  ) {
    super(message);
  }
}

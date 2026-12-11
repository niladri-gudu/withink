import "server-only";

import { createHash } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { env } from "@/config/env";
import { logger } from "@/server/logger";

/**
 * Runtime writer for the durable, independent deletion log.
 *
 * The log lives in a DEDICATED object-storage bucket (`DELETION_LOG_BUCKET`),
 * never the media bucket and never MongoDB: a database restore must not be able
 * to roll back deletion history. Each event is an immutable, create-only object
 * whose key is derived deterministically from the event, so an idempotent retry
 * (or a crash-then-backfill) collapses onto the same object instead of
 * duplicating it. This module intentionally exposes NO delete/overwrite path —
 * the app runtime cannot erase historical deletion events.
 *
 * Objects are written with `IfNoneMatch: "*"`. A `412 Precondition Failed`
 * means the event already exists (a safe duplicate). The credentials the app
 * uses should be scoped to PutObject only; least-privilege policy is documented
 * in `internal-docs/runbooks/RUNBOOK_E_ACCOUNT_DELETION_AND_BACKUP_RETENTION.md`.
 *
 * The canonical schema/fold logic lives in
 * `apps/app/scripts/backup/deletion-log-lib.mjs`; `computeEventId` and
 * `eventObjectKey` are mirrored here and pinned by the same golden vector in
 * that module's tests. No journal plaintext, ciphertext, Recovery Key or master
 * key ever enters an event — only opaque ids, ISO dates and timestamps.
 *
 * When `DELETION_LOG_BUCKET` is unset the writer is DISABLED: deletion still
 * succeeds (a user's deletion request must never fail because logging is
 * unconfigured), but recovery must then be reported PARTIAL. The export tool
 * fails closed when history is unavailable.
 */

export const DELETION_LOG_SCHEMA_VERSION = 1;

export type DeletionEventKind =
  "account.deleted" | "entry.deleted" | "entry.restored";

export interface DeletionEvent {
  schemaVersion: number;
  kind: DeletionEventKind;
  userId: string;
  date?: string;
  occurredAt: string;
  recordedAt: string;
  eventId: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_.:-]+$/;

/**
 * Deterministic event id. MUST stay byte-identical to
 * `computeEventId` in `scripts/backup/deletion-log-lib.mjs` — the golden
 * vector test pins both.
 */
export function computeEventId(input: {
  kind: string;
  userId: string;
  date?: string;
  occurredAt: string;
}): string {
  const material = [
    DELETION_LOG_SCHEMA_VERSION,
    input.kind,
    input.userId,
    input.date ?? "",
    input.occurredAt,
  ].join("\n");
  return createHash("sha256").update(material).digest("hex");
}

/** Immutable object key. MUST match `eventObjectKey` in the CLI library. */
export function eventObjectKey(event: DeletionEvent): string {
  const resource = event.date ?? "_";
  return `v${DELETION_LOG_SCHEMA_VERSION}/${event.kind}/${event.userId}/${resource}/${event.eventId}.json`;
}

function buildEvent(input: {
  kind: DeletionEventKind;
  userId: string;
  date?: string;
  occurredAt: string;
  recordedAt?: string;
}): DeletionEvent {
  if (!SAFE_ID_RE.test(input.userId)) {
    throw new Error("deletion-log: unsafe userId");
  }
  if (input.kind !== "account.deleted") {
    if (!ISO_DATE_RE.test(input.date ?? "")) {
      throw new Error("deletion-log: entry events require a YYYY-MM-DD date");
    }
  } else if (input.date) {
    throw new Error("deletion-log: account events must not carry a date");
  }

  return {
    schemaVersion: DELETION_LOG_SCHEMA_VERSION,
    kind: input.kind,
    userId: input.userId,
    ...(input.kind === "account.deleted" ? {} : { date: input.date }),
    occurredAt: input.occurredAt,
    recordedAt: input.recordedAt ?? input.occurredAt,
    eventId: computeEventId(input),
  };
}

export function isDeletionLogEnabled(): boolean {
  return Boolean(env.DELETION_LOG_BUCKET);
}

let client: S3Client | null = null;

function getClient(): S3Client {
  if (client) return client;
  const accountId = env.DELETION_LOG_ACCOUNT_ID ?? env.R2_ACCOUNT_ID;
  const accessKeyId = env.DELETION_LOG_ACCESS_KEY_ID ?? env.R2_ACCESS_KEY_ID;
  const secretAccessKey =
    env.DELETION_LOG_SECRET_ACCESS_KEY ?? env.R2_SECRET_ACCESS_KEY;
  client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return client;
}

function isPreconditionFailure(error: unknown): boolean {
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate?.name === "PreconditionFailed" ||
    candidate?.name === "ConditionalRequestConflict" ||
    candidate?.$metadata?.httpStatusCode === 412 ||
    candidate?.$metadata?.httpStatusCode === 409
  );
}

export type DeletionLogResult =
  "recorded" | "duplicate" | "disabled" | "failed";

/**
 * Append one event, best-effort. NEVER throws: a deletion must succeed even if
 * the log is down, and the caller (delete/restore path) must not be failed by
 * observability. A "failed"/"disabled" result means recovery is PARTIAL, which
 * the export/reconcile tooling surfaces explicitly.
 */
export async function recordDeletionEventSafely(input: {
  kind: DeletionEventKind;
  userId: string;
  date?: string;
  occurredAt: string;
}): Promise<DeletionLogResult> {
  if (!isDeletionLogEnabled()) return "disabled";

  let event: DeletionEvent;
  try {
    event = buildEvent(input);
  } catch (error) {
    logger.warn(
      "Deletion log event rejected",
      { kind: input.kind },
      error as Error,
    );
    return "failed";
  }

  try {
    await getClient().send(
      new PutObjectCommand({
        Bucket: env.DELETION_LOG_BUCKET,
        Key: eventObjectKey(event),
        Body: JSON.stringify(event),
        ContentType: "application/json",
        // Create-only: refuse to overwrite an existing event.
        IfNoneMatch: "*",
      }),
    );
    return "recorded";
  } catch (error) {
    if (isPreconditionFailure(error)) return "duplicate";
    // Never log the body or credentials — only the event kind.
    logger.warn(
      "Deletion log write failed",
      { kind: input.kind },
      error as Error,
    );
    return "failed";
  }
}

/** Record an account deletion. Call BEFORE destroying data (write-ahead). */
export function recordAccountDeletion(
  userId: string,
  occurredAt: string,
): Promise<DeletionLogResult> {
  return recordDeletionEventSafely({
    kind: "account.deleted",
    userId,
    occurredAt,
  });
}

/** Record an entry deletion (tombstone created). */
export function recordEntryDeletion(
  userId: string,
  date: string,
  occurredAt: string,
): Promise<DeletionLogResult> {
  return recordDeletionEventSafely({
    kind: "entry.deleted",
    userId,
    date,
    occurredAt,
  });
}

/** Record an entry restoration so a later DR fold does not resurrect it. */
export function recordEntryRestore(
  userId: string,
  date: string,
  occurredAt: string,
): Promise<DeletionLogResult> {
  return recordDeletionEventSafely({
    kind: "entry.restored",
    userId,
    date,
    occurredAt,
  });
}

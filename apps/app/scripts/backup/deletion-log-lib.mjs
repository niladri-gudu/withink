/**
 * Pure logic for the durable, independently-persisted deletion log.
 *
 * Why this exists
 * ---------------
 * A database backup taken at T0 cannot know about an account or entry deleted at
 * T1. Restoring the backup blindly resurrects data the user asked to delete.
 * A MongoDB collection is NOT an independent log: restoring the same Mongo
 * snapshot rolls the log back too. The log therefore lives in object storage
 * (a dedicated bucket/prefix with write-only credentials), as immutable,
 * create-only objects. The app runtime can append but cannot overwrite or
 * delete history.
 *
 * Event model
 * -----------
 * Every deletion AND restoration is recorded, never "net state". Export folds
 * the events in timestamp order so an entry that was deleted and then restored
 * is correctly treated as live, and an out-of-order or retried write cannot
 * flip the outcome. The event id is deterministic, so a retried write collapses
 * to the same object key (create-only PUT -> duplicate) instead of duplicating
 * history.
 *
 * No journal plaintext, ciphertext, Recovery Key, or master key ever enters an
 * event. Only opaque account ids, ISO entry dates, event kinds and timestamps.
 *
 * NOTE: `apps/app/src/server/deletion-log.ts` mirrors `computeEventId` and
 * `eventObjectKey` for the Next runtime. Both are pinned by the same golden
 * vector in the tests, so a drift in either implementation fails a test.
 */

import { createHash } from "node:crypto";

export const DELETION_LOG_SCHEMA_VERSION = 1;

/** Event kinds. `entry.restored` is required so a later DR fold does not
 * resurrect a deletion that the user deliberately undid. */
export const EVENT_KINDS = Object.freeze([
  "account.deleted",
  "entry.deleted",
  "entry.restored",
]);

export const ENTRY_KINDS = Object.freeze(["entry.deleted", "entry.restored"]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_.:-]+$/;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
/** Default freshness window for a writer-health checkpoint, in minutes. */
export const DEFAULT_CHECKPOINT_MAX_AGE_MINUTES = 60;

function parseIso(value) {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function isEntryKind(kind) {
  return ENTRY_KINDS.includes(kind);
}

/**
 * Deterministic event id. Retries of the same logical action (same kind,
 * account, date and occurredAt) collapse to one id, so a create-only PUT is
 * idempotent. `occurredAt` is the action timestamp supplied by the caller — the
 * tombstone timestamp — not the write time, which lets a crash-then-backfill
 * produce the same id a synchronous write would have.
 */
export function computeEventId({ kind, userId, date, occurredAt }) {
  const material = [
    DELETION_LOG_SCHEMA_VERSION,
    kind,
    userId,
    date ?? "",
    occurredAt,
  ].join("\n");
  return createHash("sha256").update(material).digest("hex");
}

/** Immutable object key for an event. Account ids are validated, never raw. */
export function eventObjectKey(event) {
  const resource = event.date ?? "_";
  return `v${DELETION_LOG_SCHEMA_VERSION}/${event.kind}/${event.userId}/${resource}/${event.eventId}.json`;
}

/**
 * Build a normalized event. Returns `{ ok, errors, event }` rather than
 * throwing so a caller can refuse safely. `recordedAt` defaults to
 * `occurredAt` when omitted (a synchronous write happens at action time).
 */
export function buildEvent(input, { now = Date.now() } = {}) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["event must be an object"], event: null };
  }

  const kind = input.kind;
  if (!EVENT_KINDS.includes(kind)) errors.push(`unsupported kind: ${kind}`);

  const userId = input.userId;
  if (typeof userId !== "string" || !SAFE_ID_RE.test(userId)) {
    errors.push("userId must be a stable, key-safe identifier");
  }

  const occurredAt = input.occurredAt;
  const occurredMs = parseIso(occurredAt);
  if (occurredMs === null) {
    errors.push("occurredAt must be an ISO-8601 timestamp");
  } else if (occurredMs > now + FUTURE_TOLERANCE_MS) {
    errors.push("occurredAt is in the future");
  }

  const recordedAt = input.recordedAt ?? occurredAt;
  if (parseIso(recordedAt) === null) {
    errors.push("recordedAt must be an ISO-8601 timestamp");
  }

  let date = input.date;
  if (isEntryKind(kind)) {
    if (!ISO_DATE_RE.test(date ?? "")) errors.push("date must be YYYY-MM-DD");
  } else if (date !== undefined && date !== null && date !== "") {
    // Account events must not carry an entry date; reject to keep the key
    // layout and fold unambiguous.
    errors.push("account events must not include a date");
    date = undefined;
  } else {
    date = undefined;
  }

  if (errors.length > 0) return { ok: false, errors, event: null };

  const eventId = computeEventId({ kind, userId, date, occurredAt });
  if (input.eventId !== undefined && input.eventId !== eventId) {
    return {
      ok: false,
      errors: ["eventId does not match the event content"],
      event: null,
    };
  }

  return {
    ok: true,
    errors: [],
    event: {
      schemaVersion: DELETION_LOG_SCHEMA_VERSION,
      kind,
      userId,
      ...(date ? { date } : {}),
      occurredAt,
      recordedAt,
      eventId,
    },
  };
}

/** Parse a stored object body (string|Buffer) into a validated event. */
export function parseEvent(raw, options = {}) {
  let parsed;
  try {
    const text = typeof raw === "string" ? raw : raw.toString("utf8");
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["event is not valid JSON"], event: null };
  }
  if (parsed?.schemaVersion !== DELETION_LOG_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`unsupported schemaVersion: ${parsed?.schemaVersion}`],
      event: null,
    };
  }
  return buildEvent(parsed, options);
}

/**
 * Partition parsed events into accepted / duplicates / malformed / conflicts.
 *
 * - duplicate: same eventId, identical content (idempotent retry)
 * - conflict: same eventId, different content (a corrupt or tampered write)
 *
 * `malformed` entries carry `{ key, errors }` and make an export incomplete.
 */
export function dedupeEvents(parsedEvents) {
  const accepted = new Map();
  const duplicates = [];
  const conflicts = [];
  const malformed = [];

  for (const item of parsedEvents) {
    if (!item.ok) {
      malformed.push({ key: item.key, errors: item.errors });
      continue;
    }
    const event = item.event;
    const existing = accepted.get(event.eventId);
    if (!existing) {
      accepted.set(event.eventId, event);
      continue;
    }
    if (
      existing.kind === event.kind &&
      existing.userId === event.userId &&
      (existing.date ?? "") === (event.date ?? "") &&
      existing.occurredAt === event.occurredAt
    ) {
      duplicates.push(event.eventId);
    } else {
      conflicts.push(event.eventId);
    }
  }

  return {
    events: [...accepted.values()],
    duplicates,
    conflicts,
    malformed,
  };
}

function compareEvents(a, b) {
  const byOccurred = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
  if (byOccurred !== 0) return byOccurred;
  const byRecorded = Date.parse(a.recordedAt) - Date.parse(b.recordedAt);
  if (byRecorded !== 0) return byRecorded;
  return a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
}

/**
 * Fold the append-only event stream into the current deletion state.
 *
 * Entries: the latest event (by occurredAt, then recordedAt, then id) wins —
 * `entry.deleted` means deleted, `entry.restored` means live. This is what makes
 * out-of-order writes and delete->restore sequences correct.
 *
 * Accounts: deletion is terminal, so the earliest `account.deleted` is the
 * authoritative deletion time.
 */
export function foldDeletionState(events) {
  const sorted = [...events].sort(compareEvents);
  const accounts = new Map();
  const entries = new Map();

  for (const event of sorted) {
    if (event.kind === "account.deleted") {
      if (!accounts.has(event.userId)) {
        accounts.set(event.userId, {
          userId: event.userId,
          deletedAt: event.occurredAt,
        });
      }
      continue;
    }
    const key = `${event.userId}\0${event.date}`;
    entries.set(key, {
      userId: event.userId,
      date: event.date,
      deleted: event.kind === "entry.deleted",
      deletedAt: event.occurredAt,
    });
  }

  const deletedAccounts = [...accounts.values()].sort((a, b) =>
    a.userId < b.userId ? -1 : 1,
  );
  const deletedEntries = [...entries.values()]
    .filter((entry) => entry.deleted)
    .map(({ userId, date, deletedAt }) => ({ userId, date, deletedAt }))
    .sort((a, b) =>
      a.userId === b.userId
        ? a.date < b.date
          ? -1
          : 1
        : a.userId < b.userId
          ? -1
          : 1,
    );

  return { deletedAccounts, deletedEntries };
}

/**
 * Build the recovery manifest consumed by `reconcile-deletions.mjs`. Shape
 * matches `deletions-lib.mjs` `validateDeletionManifest` (version 1) so the
 * existing reconcile/replay path is reused unchanged.
 */
export function buildManifest(
  events,
  { generatedAt = new Date().toISOString() } = {},
) {
  const { deletedAccounts, deletedEntries } = foldDeletionState(events);
  return {
    version: 1,
    generatedAt,
    accounts: deletedAccounts,
    entries: deletedEntries,
  };
}

/** A writer-health checkpoint: "the log is complete through `coveredThrough`". */
export function validateCheckpoint(raw, { now = Date.now() } = {}) {
  if (!raw || typeof raw !== "object") {
    return {
      ok: false,
      errors: ["checkpoint must be an object"],
      checkpoint: null,
    };
  }
  const errors = [];
  if (raw.schemaVersion !== DELETION_LOG_SCHEMA_VERSION) {
    errors.push(`unsupported schemaVersion: ${raw.schemaVersion}`);
  }
  const coveredMs = parseIso(raw.coveredThrough);
  if (coveredMs === null) {
    errors.push("coveredThrough must be an ISO-8601 timestamp");
  } else if (coveredMs > now + FUTURE_TOLERANCE_MS) {
    errors.push("coveredThrough is in the future");
  }
  if (errors.length > 0) return { ok: false, errors, checkpoint: null };
  return {
    ok: true,
    errors: [],
    checkpoint: {
      schemaVersion: DELETION_LOG_SCHEMA_VERSION,
      coveredThrough: raw.coveredThrough,
      writtenAt: raw.writtenAt ?? raw.coveredThrough,
    },
  };
}

/**
 * Decide whether the deletion history required for the recovery window is
 * available. Fail-closed: absent, stale or malformed checkpoints, malformed
 * events, or event-id conflicts all yield `complete: false`, which makes an
 * export PARTIAL rather than silently claiming no-resurrection protection.
 */
export function evaluateCompleteness({
  checkpoints = [],
  generatedAt,
  now = Date.now(),
  maxAgeMinutes = DEFAULT_CHECKPOINT_MAX_AGE_MINUTES,
  malformed = [],
  conflicts = [],
} = {}) {
  const generatedMs = parseIso(generatedAt) ?? now;
  const reasons = [];

  if (malformed.length > 0) {
    reasons.push(`${malformed.length} malformed event(s)`);
  }
  if (conflicts.length > 0) {
    reasons.push(`${conflicts.length} conflicting event id(s)`);
  }

  let latestCovered = null;
  for (const raw of checkpoints) {
    const result = validateCheckpoint(raw, { now });
    if (!result.ok) {
      reasons.push(`invalid checkpoint: ${result.errors.join(", ")}`);
      continue;
    }
    const coveredMs = Date.parse(result.checkpoint.coveredThrough);
    if (latestCovered === null || coveredMs > latestCovered) {
      latestCovered = coveredMs;
    }
  }

  if (latestCovered === null) {
    reasons.push("no writer-health checkpoint recorded");
  } else {
    const ageMinutes = (generatedMs - latestCovered) / 60_000;
    if (ageMinutes > maxAgeMinutes) {
      reasons.push(
        `latest checkpoint covers only through ${new Date(latestCovered).toISOString()} ` +
          `(${Math.round(ageMinutes)}m before export; window is ${maxAgeMinutes}m)`,
      );
    }
  }

  return {
    complete: reasons.length === 0,
    latestCoveredThrough:
      latestCovered === null ? null : new Date(latestCovered).toISOString(),
    maxAgeMinutes,
    reasons,
  };
}

/** Secret-free summary for logs/status output. */
export function summarizeDeletionLog({
  events,
  duplicates,
  conflicts,
  malformed,
  completeness,
}) {
  return {
    schemaVersion: DELETION_LOG_SCHEMA_VERSION,
    events: events.length,
    duplicates: duplicates.length,
    conflicts: conflicts.length,
    malformed: malformed.length,
    complete: completeness.complete,
    latestCoveredThrough: completeness.latestCoveredThrough,
    reasons: completeness.reasons,
  };
}
